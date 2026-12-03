// Everything that touches the game page: selectors, network stubs (YouTube, CDN images,
// fonts), the in-page probe that records HP / round / banner / toast / song changes,
// and the periodic snapshot. Selectors live in one place so DOM changes need one edit.

const SEL = {
  stage: '#stage',
  scoreR: '#scoreR',
  scoreB: '#scoreB',
  scoreboard: '#scoreboard',
  round: '#roundTag',        // "RONDE 2 · 1:12" (Indonesian) or "ROUND 2 · 1:12": round word, then the number
  hpBox: { R: '#hpR', B: '#hpB' },
  hpNum: '.hpnum',          // "hp/max", inside the HP box
  shield: '.sh',            // "🛡 n" or empty
  team: '.team',            // "NAME · N fans"
  likes: '.lk',             // "❤ n/100"
  power: '.pw',
  mvp: '.mvp',
  msg: '#msg',
  toasts: '#toasts',
  thanks: '#thanks',        // gift thank-yous of 30+ coins (pill / ribbon), one at a time
  fx: '#fx',
  banner: '#banner',
  inter: '#inter',          // intermission after the KO banner (round top 3, countdown)
  follow: '#follow',        // follow thank-you ribbon
  leaderboard: '#paneTop',  // "TOP HARI INI" / "TOP TODAY" card (takes turns with "more ways")
  speed: '#speed',
  songNow: '#mNow',
  songBy: '#mBy',
  songNext: '#mNext',
  commentLog: '#commentLog',
  settingsPanel: '#sim',
};

// 1x1 transparent PNG for gift pictures, avatars and song covers (the old one was half-opaque
// blue, which drew blue squares in the gift guide and looked like a game glitch).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==', 'base64');

// Fake YouTube IFrame API. "good": plays each video for `songSeconds` and reports
// playing / ended like YouTube does; ids starting with BLOCKED fail with error 150.
// "stuck": never fires state events and leaves loaded videos cued until playVideo().
function fakeYouTube(kind, songSeconds) {
  const good = `
    window.YT = { Player: function (id, opts) {
      const self = this, ev = opts.events || {}, len = ${songSeconds};
      let st = -1, vid = null, startedAt = 0, elapsed = 0, endTimer = null;
      const el = document.getElementById(id), f = document.createElement('iframe'); el.replaceWith(f); f.id = id;
      const now = () => performance.now() / 1000;
      const finish = () => { st = 0; elapsed = len; ev.onStateChange && ev.onStateChange({ data: 0 }); };
      const start = () => { st = 1; startedAt = now() - elapsed; clearTimeout(endTimer);
        endTimer = setTimeout(finish, (len - elapsed) * 1000); ev.onStateChange && ev.onStateChange({ data: 1 }); };
      self.setVolume = () => {};
      self.loadVideoById = v => { clearTimeout(endTimer); vid = String(v); elapsed = 0; st = 3;
        setTimeout(() => { if (vid !== String(v)) return;
          if (vid.startsWith('BLOCKED')) ev.onError && ev.onError({ data: 150 }); else start(); }, 120); };
      self.playVideo = () => { if (vid && st !== 1 && st !== 0 && !vid.startsWith('BLOCKED')) start(); };
      self.pauseVideo = () => { if (st === 1) { elapsed = now() - startedAt; clearTimeout(endTimer); st = 2; } };
      self.stopVideo = () => { clearTimeout(endTimer); st = 5; vid = null; elapsed = 0; };
      self.getPlayerState = () => st;
      self.getDuration = () => vid && !vid.startsWith('BLOCKED') ? len : 0;
      self.getCurrentTime = () => st === 1 ? Math.min(len, now() - startedAt) : elapsed;
      setTimeout(() => ev.onReady && ev.onReady(), 50);
    } };
    setTimeout(() => window.onYouTubeIframeAPIReady(), 10);`;
  const stuck = `
    window.YT = { Player: function (id, opts) {
      const self = this, len = ${songSeconds}; let st = -1, t = 0, vid = null, startedAt = 0;
      const el = document.getElementById(id), f = document.createElement('iframe'); el.replaceWith(f); f.id = id;
      self.setVolume = () => {}; self.stopVideo = () => { st = 5; };
      self.loadVideoById = v => { vid = v; t = 0; st = 5; };
      self.playVideo = () => { if (st !== 1) { st = 1; startedAt = performance.now() - t * 1000; } };
      self.pauseVideo = () => { st = 2; };
      self.getDuration = () => vid ? len : 0;
      self.getCurrentTime = () => { if (st === 1) { t = (performance.now() - startedAt) / 1000; if (t >= len) { t = len; st = 0; } } return t; };
      self.getPlayerState = () => { self.getCurrentTime(); return st; };
      setTimeout(() => opts.events.onReady(), 50);
    } };
    setTimeout(() => window.onYouTubeIframeAPIReady(), 10);`;
  return kind === 'stuck' ? stuck : good;
}

// Route every outside request: nothing leaves the machine.
async function installRoutes(page, { player, songSeconds }) {
  const external = new Map();
  await page.route(url => !/^https?:\/\/127\.0\.0\.1[:/]/.test(url.toString()) && !/^(data|blob):/.test(url.toString()), route => {
    const url = route.request().url();
    if (url.startsWith('https://www.youtube.com/iframe_api'))
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: fakeYouTube(player, songSeconds) });
    if (/^https:\/\/(i\.ytimg\.com|p\d+-webcast\.tiktokcdn\.com|[^/]*tiktokcdn[^/]*)\//.test(url))
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    const host = (url.match(/^\w+:\/\/([^/]+)/) || [])[1] || url;
    external.set(host, (external.get(host) || 0) + 1);
    return route.abort();
  });
  return external;
}

// In-page probe: records every change of HP/shield, round, score, banner, toasts and the
// now-playing song with a timestamp (Date.now, same clock as the bot), so the bot can
// judge reactions at a finer grain than its 500ms snapshots. Read-only: it never calls
// game code.
function installProbe(SEL) {
  if (window.__bot) return true;
  const q = (s, root) => (root || document).querySelector(s);
  const text = (s, root) => { const el = q(s, root); return el ? el.textContent : null; };
  const B = window.__bot = { log: [], drain() { const l = this.log; this.log = []; return l; } };
  const push = e => { e.t = Date.now(); B.log.push(e); if (B.log.length > 20000) B.log.splice(0, 5000); };
  const watch = (el, fn, opts) => { if (!el) return; new MutationObserver(fn).observe(el, opts || { childList: true, subtree: true, characterData: true }); fn(); };
  for (const k of ['R', 'B']) {
    const box = q(SEL.hpBox[k]); let last = '';
    watch(box, () => {
      const e = { kind: 'hp', team: k, hp: text(SEL.hpNum, box), sh: text(SEL.shield, box) };
      const key = e.hp + '|' + e.sh; if (key !== last) { last = key; push(e); }
    });
  }
  let lastRound = null;
  watch(q(SEL.round), () => { const r = text(SEL.round); if (r !== lastRound) { lastRound = r; push({ kind: 'round', text: r }); } });
  let lastScore = null;
  watch(q(SEL.scoreboard), () => {
    const s = [text(SEL.scoreR), text(SEL.scoreB)].join('|');
    if (s !== lastScore) { lastScore = s; push({ kind: 'score', R: text(SEL.scoreR), B: text(SEL.scoreB) }); }
  });
  for (const [kind, sel] of [['banner', SEL.banner], ['inter', SEL.inter]]) {
    const el = q(sel); let lastShown = null;
    watch(el, () => {
      const shown = !!el && el.classList.contains('show');
      if (shown !== lastShown) { lastShown = shown; push({ kind, shown, text: el ? el.textContent : '' }); }
    }, { attributes: true, attributeFilter: ['class'] });
  }
  // Toasts: gift thank-yous carry the class "gift", greetings the class "greet" (with a data-gid).
  const toasts = q(SEL.toasts);
  if (toasts) new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
    push({ kind: 'toast', text: n.textContent, gift: n.classList.contains('gift') });
    if (n.dataset && n.dataset.gid) push({ kind: 'greet', gid: n.dataset.gid, where: 'toast', text: n.textContent });
  }))).observe(toasts, { childList: true });
  // Greetings in the message bar: <span class="greet" data-gid="n">.
  const msg = q(SEL.msg); let lastGid = null;
  if (msg) new MutationObserver(() => { const g = msg.querySelector('.greet[data-gid]'); const id = g && g.dataset.gid;
    if (id && id !== lastGid) { lastGid = id; push({ kind: 'greet', gid: id, where: 'msg', text: g.textContent }); } }).observe(msg, { childList: true, subtree: true });
  // Gifts of 30+ coins are thanked in their own channel (#thanks), not with a toast.
  const thanks = q(SEL.thanks);
  if (thanks) new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => push({ kind: 'thanks', text: n.textContent })))).observe(thanks, { childList: true });
  let lastSong = null;
  watch(q(SEL.songNow), () => { const s = text(SEL.songNow); if (s !== lastSong) { lastSong = s; push({ kind: 'song', now: s, by: text(SEL.songBy) }); } });
  return true;
}

// Low-HP mode (--hp below 1000). Damage is a share of max HP, so the Base HP setting alone no
// longer shortens rounds; instead each player starts every round at `frac` of max HP (through
// the game's debug hook), so a round needs about `frac` of the usual hits. The round tag
// changes inside nextRound(), and the observer runs before the game's next step.
function installLowHp([SEL, frac]) {
  const dbg = window.monsterBattle && window.monsterBattle.debug;
  if (!dbg || !(frac < 1) || window.__botLowHp) return false;
  window.__botLowHp = true;
  const trim = () => { const s = dbg.state(); for (const k of ['R', 'B']) if (s.hp[k] > 0 && s.hp[k] === s.maxHp[k]) dbg.setHp(k, Math.max(1, Math.round(s.maxHp[k] * frac))); };
  const el = document.querySelector(SEL.round), num = () => (/^\s*\S+\s+(\d+)/.exec(el.textContent) || [])[1]; // "<round word> <n> · clock", any language
  let last = num();
  new MutationObserver(() => { const r = num(); if (r !== last) { last = r; trim(); } }).observe(el, { childList: true, subtree: true, characterData: true });
  trim();
  return true;
}

// One read of everything the invariants need, done atomically in the page.
function snapshot(SEL) {
  const q = (s, root) => (root || document).querySelector(s);
  const text = (s, root) => { const el = q(s, root); return el ? el.textContent : null; };
  const team = k => {
    const box = q(SEL.hpBox[k]);
    return { hp: text(SEL.hpNum, box), sh: text(SEL.shield, box), team: text(SEL.team, box), likes: text(SEL.likes, box), power: text(SEL.power, box) };
  };
  const banner = q(SEL.banner), inter = q(SEL.inter);
  const speed = q(SEL.speed);
  const stage = q(SEL.stage);
  return {
    t: Date.now(),
    R: team('R'), B: team('B'),
    scoreR: text(SEL.scoreR), scoreB: text(SEL.scoreB), round: text(SEL.round),
    bannerShown: !!banner && (banner.classList.contains('show') || Number(getComputedStyle(banner).opacity) > 0.5),
    // the intermission follows the banner: the winner already has the point, the round number changes after it
    interShown: !!inter && (inter.classList.contains('show') || Number(getComputedStyle(inter).opacity) > 0.5),
    leaderboard: text(SEL.leaderboard),
    lang: window.monsterBattle && window.monsterBattle.debug.lang ? window.monsterBattle.debug.lang() : null,
    fxCount: q(SEL.fx) ? q(SEL.fx).children.length : 0,
    toastCount: q(SEL.toasts) ? q(SEL.toasts).children.length : 0,
    queueBusy: !!speed && getComputedStyle(speed).display !== 'none',
    stageText: stage ? stage.innerText : '',
    songNow: text(SEL.songNow), songBy: text(SEL.songBy), songNext: q(SEL.songNext) ? q(SEL.songNext).innerText : '',
    commentLog: text(SEL.commentLog),
    pwned: window.__pwned === undefined ? null : String(window.__pwned),
    injected: document.querySelectorAll('img[src="x"], #pwnb, script[data-pwn], svg[onload], [onmouseover]').length,
    domNodes: document.getElementsByTagName('*').length,
    log: window.__bot ? window.__bot.drain() : [],
  };
}

module.exports = { SEL, installRoutes, installProbe, installLowHp, snapshot };
