// Invariant checks. The runner feeds snapshots (every ~500ms) and the in-page change log;
// the checker records violations { type, t, phase, details } and asks the runner for a
// screenshot of the first few of each type.

const LIMITS = {
  fxChildren: 60,
  toastChildren: 6,
  attackReactMs: 1500,      // an accepted A must move the opponent's HP or shield within this
  bannerMaxMs: 8000,
  interMaxMs: 9000,         // the intermission after the banner lasts about 5s
  greetGapMs: 3900,         // greetings ("👋 Halo …") at most one per 4s (bar and toasts together)
  stuckRoundMs: 60000,      // no HP/round change for this long while viewers attack
  songStartMs: 5000,        // a request on an idle player is playing within this
  songSlackMs: 6000,        // a song may stay on "now playing" for its length plus this
  blockedLingerMs: 4000,    // a blocked video may show as "now playing" this long while the next candidate loads
  consistencyMs: 1200,      // fans/likes may lag the bot's model this long
  screenshotsPerType: 3,
  examplesPerType: 8,
};
const BAD_WORDS = /NaN|undefined|null|\[object |Infinity/; // case-sensitive; the bot never sends these words
// English the game shows only in English mode: seen on the stage in Indonesian mode = an
// untranslated string. (Gift names, move names, song titles and the bot's viewer names never contain these.)
const ENGLISH_LEFTOVERS = /\b(joined|switched to|was placed|used [A-Z]|wins round|WINS!|is knocked out|ROUND \d|OVERTIME|Thank you|Thanks |defended|healed|No hits yet|requested by|more queued|MORE WAYS|TOP TODAY|Comment |New here|Next round)/;

const parseHp = s => { const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(s || ''); return m ? { hp: +m[1], max: +m[2] } : null; };
const parseShield = s => { const m = /(\d+)/.exec(s || ''); return m ? +m[1] : 0; };
const parseFans = s => { const m = /(\d+)\s*fans/i.exec(s || '') || /(\d+)/.exec(s || ''); return m ? +m[1] : null; };
const parseRatio = s => { const m = /(\d+)\s*\/\s*(\d+)/.exec(s || ''); return m ? { n: +m[1], of: +m[2] } : null; };
const parseRound = s => { const m = /^\s*[^\d\s]+\s+(\d+)/.exec(s || ''); return m ? +m[1] : null; }; // "RONDE 2 · 1:12" / "ROUND 2 · 1:12"
const parseInt0 = s => { const m = /(\d+)/.exec(s || ''); return m ? +m[1] : null; };
const other = k => (k === 'R' ? 'B' : 'R');
const TOKEN = /\[r(\d+)\]/;

class Checker {
  constructor({ phase, songSeconds, startedAt, player = 'good' }) {
    this.phaseOf = phase;               // () => current phase name
    this.player = player;
    this.songSeconds = songSeconds;
    this.violations = [];
    this.byType = new Map();
    this.onScreenshot = null;           // (violation) => path promise, set by the runner
    this.episodes = new Map();          // condition key -> since (ms) for "must hold within X" checks
    this.hp = { R: [], B: [] };         // [{ t, hp, max, sh }]
    this.rounds = [{ t: startedAt, round: 1, phase: phase() }];
    this.banner = { shownAt: null, flagged: false, intervals: [] }; // intervals: [{ from, to }] (banner and intermission)
    this.inter = { shownAt: null, flagged: false, count: 0 };
    this.greets = [];                   // [{ t, where, text }] greetings shown (message bar or toast)
    this.firstZero = null;              // team whose HP first hit 0 this round
    this.revives = [];                  // times a knocked-out player got HP back (see ko-revived)
    this.lastProgress = startedAt;
    this.lastAttackSent = 0;
    this.stuckFlagged = false;
    this.probes = [];                   // pending A -> HP checks
    this.latency = { clean: [], all: [] };
    this.probeStats = { sent: 0, ok: 0, failed: 0, skipped: 0 };
    this.toasts = [];
    this.thanks = [];                   // pills / ribbons in #thanks (gifts of 30+ coins)
    this.songs = { log: [], requests: new Map(), current: null, since: 0 };
    this.lastSnap = null;
  }

  violate(type, details, extra = {}) {
    const v = { type, t: Date.now(), phase: this.phaseOf(), details, ...extra };
    const g = this.byType.get(type) || { type, count: 0, examples: [], screenshots: [] };
    g.count++;
    this.byType.set(type, g);
    this.violations.push(v);
    if (g.examples.length < LIMITS.examplesPerType) g.examples.push(v);
    if (g.count <= LIMITS.screenshotsPerType && this.onScreenshot) {
      this.onScreenshot(v).then(p => { if (p) { v.screenshot = p; g.screenshots.push(p); } }).catch(() => {});
    }
    return v;
  }
  // A condition that must clear within `ms`: report once per episode.
  episode(key, bad, ms, report) {
    const now = Date.now();
    if (!bad) { this.episodes.delete(key); return; }
    let e = this.episodes.get(key);
    if (!e) this.episodes.set(key, e = { since: now, reported: false });
    if (!e.reported && now - e.since >= ms) { e.reported = true; report(now - e.since); }
  }

  /* ---------- page signals ---------- */
  pageError(msg) { this.violate('page-error', msg); }
  consoleError(msg) { this.violate('console-error', msg); }
  gameWarning(msg) { this.violate('game-watchdog', msg); }

  /* ---------- change log from the in-page probe ---------- */
  ingest(log) {
    for (const e of log) {
      if (e.kind === 'hp') this.onHp(e);
      else if (e.kind === 'round') this.onRound(e);
      else if (e.kind === 'score') this.onScore(e);
      else if (e.kind === 'banner' || e.kind === 'inter') this.onBanner(e);
      else if (e.kind === 'greet') this.onGreet(e);
      else if (e.kind === 'toast') this.toasts.push({ t: e.t, text: e.text, gift: !!e.gift });
      else if (e.kind === 'thanks') this.thanks.push({ t: e.t, text: e.text });
      else if (e.kind === 'song') this.onSong(e);
    }
  }
  onHp(e) {
    const p = parseHp(e.hp);
    if (!p) return; // reported by the snapshot check
    const line = this.hp[e.team], prev = line[line.length - 1];
    const rec = { t: e.t, hp: p.hp, max: p.max, sh: parseShield(e.sh) };
    line.push(rec);
    if (line.length > 4000) line.splice(0, 1000);
    this.lastProgress = Math.max(this.lastProgress, e.t);
    if (rec.hp === 0 && !this.firstZero) this.firstZero = { team: e.team, t: e.t };
    // A knocked-out player must stay down until the next round (new round = new max HP).
    if (prev && prev.hp === 0 && rec.hp > 0 && rec.max === prev.max) {
      const roundSoon = this.rounds.some(r => Math.abs(r.t - e.t) < 300);
      if (!roundSoon && this.firstZero && this.firstZero.team === e.team) this.firstZero = null;
      if (!roundSoon) this.revives.push(e.t);
      if (!roundSoon) this.violate('ko-revived', `${e.team} went from 0/${prev.max} back to ${rec.hp}/${rec.max} without a new round (heal/share during the knockout?)`);
    }
  }
  onRound(e) {
    const r = parseRound(e.text);
    if (r == null) return;
    const last = this.rounds[this.rounds.length - 1];
    if (r === last.round) return;
    this.rounds.push({ t: e.t, round: r, phase: this.phaseOf() });
    this.lastProgress = Math.max(this.lastProgress, e.t);
    this.firstZero = null;
    if (r !== last.round + 1) this.violate('round-jump', `round went ${last.round} -> ${r}`);
  }
  onScore(e) {
    const prev = this.lastScore || { R: 0, B: 0 }, now = { R: parseInt0(e.R) || 0, B: parseInt0(e.B) || 0 };
    this.lastScore = now;
    for (const k of ['R', 'B']) {
      if (now[k] !== prev[k] + 1) continue;
      const fz = this.firstZero;
      if (!fz) this.violate('win-without-ko', `${k} scored a win but no player showed 0 HP this round`);
      else if (fz.team === k) this.violate('wrong-winner', `${k} was knocked out first (${new Date(fz.t).toISOString().slice(11, 23)}) but ${k} got the win`);
    }
  }
  // The KO banner and the intermission after it: each must go away in time; attacks sent
  // while either shows are not judged (comment attacks are ignored until the next round).
  onBanner(e) {
    const b = this.banner, st = e.kind === 'inter' ? this.inter : b;
    if (e.shown) { st.shownAt = e.t; st.flagged = false; if (e.kind === 'inter') st.count++; b.intervals.push({ from: e.t, to: Infinity, kind: e.kind }); }
    else { st.shownAt = null; const last = [...b.intervals].reverse().find(i => i.kind === e.kind); if (last && last.to === Infinity) last.to = e.t; }
    if (b.intervals.length > 200) b.intervals.splice(0, 100);
  }
  // Greetings are rate-limited: at most one every 4s, wherever they show.
  onGreet(e) {
    const prev = this.greets[this.greets.length - 1];
    this.greets.push({ t: e.t, where: e.where, text: e.text });
    if (this.greets.length > 500) this.greets.splice(0, 250);
    if (prev && e.t - prev.t < LIMITS.greetGapMs) this.violate('greet-rate', `greetings ${e.t - prev.t}ms apart: "${prev.text.slice(0, 50)}" then "${(e.text || '').slice(0, 50)}"`);
  }
  onSong(e) {
    const now = (e.now || '').trim(), m = TOKEN.exec(now);
    this.songs.log.push({ t: e.t, now, token: m ? +m[1] : null });
    this.songs.current = m ? +m[1] : null;
    this.songs.since = e.t;
    if (m) {
      const req = this.songs.requests.get(+m[1]);
      if (req && !req.playedAt) req.playedAt = e.t;
      if (req && req.expect === 'ignored') this.violate('song-should-not-play', `request [r${m[1]}] (${req.kind}) became "now playing": ${now.slice(0, 80)}`);
    }
  }

  /* ---------- the bot's own actions ---------- */
  attackSent(probe) { // { t, team, user, sure, clean }
    this.lastAttackSent = probe.t;
    if (!probe.sure) return;
    this.probeStats.sent++;
    this.probes.push(probe);
  }
  giftSent(t) { this.lastAttackSent = t; }
  songRequested(req) { this.songs.requests.set(req.token, req); }

  /* ---------- periodic snapshot ---------- */
  onSnapshot(s, model) {
    this.ingest(s.log);
    const now = s.t;
    this.lastSnap = s;

    if (s.pwned != null) this.episode('xss', true, 0, () => this.violate('xss', `window.__pwned = ${s.pwned}`));
    if (s.injected > 0) this.episode('xss-dom', true, 0, () => this.violate('xss', `${s.injected} injected element(s) found in the page`));

    const hp = {};
    for (const k of ['R', 'B']) {
      hp[k] = parseHp(s[k].hp);
      const bad = !hp[k] || hp[k].max <= 0 || hp[k].hp > hp[k].max;
      this.episode('hp-' + k, bad, 0, () => this.violate('hp-text', `${k} HP shows "${s[k].hp}"`));
    }
    const badWord = BAD_WORDS.exec(s.stageText) || BAD_WORDS.exec(s.commentLog || '');
    this.episode('badword', !!badWord, 0, () => {
      const src = BAD_WORDS.exec(s.stageText) ? s.stageText : s.commentLog, i = src.indexOf(badWord[0]);
      this.violate('bad-text', `"${badWord[0]}" on screen: …${src.slice(Math.max(0, i - 60), i + 40).replace(/\s+/g, ' ')}…`);
    });

    const round = parseRound(s.round), wins = (parseInt0(s.scoreR) || 0) + (parseInt0(s.scoreB) || 0);
    this.episode('score', !s.bannerShown && !s.interShown && round != null && wins !== round - 1, 600,
      () => this.violate('score-round', `wins ${s.scoreR}+${s.scoreB}=${wins} but ${s.round} (expected wins = round-1)`));

    // Fans per team vs the bot's model (only while every placement is known).
    if (!model.unknown) {
      const fans = { R: parseFans(s.R.team), B: parseFans(s.B.team) };
      const bad = fans.R !== model.counts.R || fans.B !== model.counts.B;
      this.episode('fans', bad, LIMITS.consistencyMs, ms => this.violate('fans-mismatch',
        `page shows ${fans.R} / ${fans.B} fans, bot expects ${model.counts.R} / ${model.counts.B} (for ${ms}ms)`));
    }
    if (model.likesKnown) for (const k of ['R', 'B']) {
      const lk = parseRatio(s[k].likes);
      const bad = !lk || lk.n !== model.likes[k] % lk.of;
      this.episode('likes-' + k, bad, LIMITS.consistencyMs, ms => this.violate('likes-mismatch',
        `${k} likes show "${s[k].likes}", bot sent ${model.likes[k]} likes to ${k} (expected ${lk ? model.likes[k] % lk.of : '?'}) for ${ms}ms`));
    }

    this.episode('fx', s.fxCount >= LIMITS.fxChildren, 0, () => this.violate('fx-overflow', `#fx has ${s.fxCount} children`));
    this.episode('toasts', s.toastCount >= LIMITS.toastChildren, 0, () => this.violate('toast-overflow', `#toasts has ${s.toastCount} children`));

    if (this.banner.shownAt && !this.banner.flagged && now - this.banner.shownAt > LIMITS.bannerMaxMs) {
      this.banner.flagged = true;
      this.violate('banner-stuck', `KO banner showing for ${now - this.banner.shownAt}ms`);
    }
    if (this.inter.shownAt && !this.inter.flagged && now - this.inter.shownAt > LIMITS.interMaxMs) {
      this.inter.flagged = true;
      this.violate('inter-stuck', `intermission showing for ${now - this.inter.shownAt}ms`);
    }
    // The session leaderboard counts viewers only, never the CPU opponent.
    this.episode('lb-cpu', /CPU|🤖/.test(s.leaderboard || ''), 0, () => this.violate('lb-cpu', `leaderboard shows the CPU: ${(s.leaderboard || '').slice(0, 80)}`));
    // Indonesian mode: no English left on the stage.
    const eng = s.lang === 'id' && ENGLISH_LEFTOVERS.exec(s.stageText);
    this.episode('i18n', !!eng, 0, () => { const i = s.stageText.indexOf(eng[0]);
      this.violate('i18n-english', `English "${eng[0]}" on the Indonesian screen: …${s.stageText.slice(Math.max(0, i - 50), i + 40).replace(/\s+/g, ' ')}…`); });

    const attacking = now - this.lastAttackSent < 10000;
    if (attacking && now - this.lastProgress > LIMITS.stuckRoundMs) {
      if (!this.stuckFlagged) { this.stuckFlagged = true; this.violate('round-stuck', `no HP or round change for ${Math.round((now - this.lastProgress) / 1000)}s while viewers attack (${s.R.hp} vs ${s.B.hp}, ${s.round})`); }
    } else if (now - this.lastProgress < LIMITS.stuckRoundMs) this.stuckFlagged = false;

    this.checkProbes(now);
    this.checkSongs(s, now);
  }

  /* ---------- A -> opponent HP/shield reaction ---------- */
  checkProbes(now) {
    const due = this.probes.filter(p => now > p.t + LIMITS.attackReactMs + 600);
    this.probes = this.probes.filter(p => !due.includes(p));
    for (const p of due) {
      const opp = other(p.team), from = p.t - 300, to = p.t + LIMITS.attackReactMs;
      const inWin = line => line.filter(r => r.t >= from && r.t <= to);
      const before = line => [...line].reverse().find(r => r.t < p.t);
      // Not judgeable around a knockout, a round change or the KO banner.
      const zero = ['R', 'B'].some(k => { const b = before(this.hp[k]); return (b && b.hp === 0) || inWin(this.hp[k]).some(r => r.hp === 0); });
      const roundChange = this.rounds.some(r => r.t >= from && r.t <= to + 300);
      // After a ko-revived the game's KO flag can stay set for a while and ignore attacks;
      // that is reported as ko-revived, not again here.
      const revived = this.revives.some(t => t <= to && p.t - t < 10000);
      const banner = this.bannerDuring(from, to);
      const line = this.hp[opp], base = before(line);
      const after = line.filter(r => r.t > p.t && r.t <= to);
      if (zero || roundChange || banner || revived || !base) { this.probeStats.skipped++; continue; }
      let prev = base, hit = null, healed = false;
      for (const r of after) {
        if (r.hp < prev.hp || r.sh < prev.sh) { hit = hit || r; }
        if (r.hp > prev.hp) healed = true;
        prev = r;
      }
      if (hit) {
        this.probeStats.ok++;
        const ms = hit.t - p.t;
        this.latency.all.push(ms);
        if (p.clean()) this.latency.clean.push(ms);
      } else if (healed) this.probeStats.skipped++; // a heal in the same instant can hide the hit
      else {
        this.probeStats.failed++;
        this.violate('attack-no-effect', `${p.user} (team ${p.team}) sent "${p.text}" at ${new Date(p.t).toISOString().slice(11, 23)}; ${opp} stayed at ${base.hp}/${base.max} shield ${base.sh} for ${LIMITS.attackReactMs}ms`);
      }
    }
  }
  bannerDuring(from, to) {
    return this.banner.intervals.some(i => i.from <= to && i.to >= from);
  }

  /* ---------- songs ---------- */
  checkSongs(s, now) {
    const sec = this.songSeconds * 1000;
    // A request made while nothing was playing must be playing within 5s.
    for (const req of this.songs.requests.values()) {
      if (req.expect !== 'play' || req.checkedStart || !req.idleAtSend) continue;
      if (req.playedAt) { req.checkedStart = true; if (req.playedAt - req.t > LIMITS.songStartMs) this.violate('song-slow-start', `[r${req.token}] took ${req.playedAt - req.t}ms to start`); }
      else if (now - req.t > LIMITS.songStartMs) { req.checkedStart = true; this.violate('song-not-started', `[r${req.token}] "${req.q}" requested on an idle player is not playing after ${LIMITS.songStartMs}ms (now: ${s.songNow.slice(0, 60)})`); }
    }
    // The same song must not stay on "now playing" much longer than its length.
    // The "stuck" fake player never reports errors, so a blocked video just plays there: the game
    // cannot tell, and only the ordinary song length limit applies.
    const cur = this.songs.current;
    if (cur != null) {
      const req = this.songs.requests.get(cur), age = now - this.songs.since;
      const blocked = req && req.kind === 'blocked' && this.player !== 'stuck';
      const limit = blocked ? LIMITS.blockedLingerMs : sec + LIMITS.songSlackMs;
      this.episode('song-' + cur + '-' + this.songs.since, age > limit, 0,
        () => this.violate(blocked ? 'blocked-song-lingers' : 'song-stuck', `[r${cur}] has been "now playing" for ${age}ms (song length ${sec}ms)${s.songNext ? '; up next: ' + s.songNext.replace(/\s+/g, ' ').slice(0, 60) : ''}`));
    }
    // Ignored requests must not show up in "up next" either.
    for (const m of (s.songNext || '').matchAll(/\[r(\d+)\]/g)) {
      const req = this.songs.requests.get(+m[1]);
      if (req && req.expect === 'ignored' && !req.flagged) { req.flagged = true; this.violate('song-should-not-play', `[r${m[1]}] (${req.kind}) shows in "up next"`); }
    }
  }

  /* ---------- end of run ---------- */
  finish({ giftsSent }) {
    this.checkProbes(Infinity);
    for (const req of this.songs.requests.values()) {
      if (req.expect === 'play' && !req.playedAt) this.violate('song-never-played', `[r${req.token}] "${req.q}" (${req.kind}) by ${req.user} at ${new Date(req.t).toISOString().slice(11, 19)} never became "now playing"`);
    }
    const { toasts, pills, total } = this.thankCount();
    if (total !== giftsSent) this.violate('gift-accounting', `bot sent ${giftsSent} gifts (streaks counted once), game thanked ${total} (${toasts} toasts under 30 coins, ${pills} pills/ribbons)`);
  }
  // Gift thank-yous seen so far: gold toasts (< 30 coins) plus pills / ribbons in #thanks.
  thankCount() {
    const toasts = this.toasts.filter(t => t.gift).length, pills = this.thanks.length; // any language
    return { toasts, pills, total: toasts + pills };
  }
  summary() {
    const pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
    const stats = a => ({ n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), max: a.length ? Math.max(...a) : null });
    const roundLengths = {};
    for (let i = 1; i < this.rounds.length; i++) {
      const r = this.rounds[i], ph = r.phase;
      (roundLengths[ph] = roundLengths[ph] || []).push(Math.round((r.t - this.rounds[i - 1].t) / 1000));
    }
    return {
      latency: { clean: stats(this.latency.clean), all: stats(this.latency.all) },
      engagement: { intermissions: this.inter.count, greetings: this.greets.length, greetingsAsToast: this.greets.filter(g => g.where === 'toast').length },
      probes: this.probeStats,
      rounds: { completed: this.rounds.length - 1, lengthsSecByPhase: roundLengths },
      songs: {
        requested: this.songs.requests.size,
        played: [...this.songs.requests.values()].filter(r => r.playedAt).length,
        playedByKind: [...this.songs.requests.values()].filter(r => r.playedAt).reduce((o, r) => (o[r.kind] = (o[r.kind] || 0) + 1, o), {}),
        byKind: [...this.songs.requests.values()].reduce((o, r) => (o[r.kind] = (o[r.kind] || 0) + 1, o), {}),
      },
      groups: [...this.byType.values()].sort((a, b) => b.count - a.count),
    };
  }
}

module.exports = { Checker, LIMITS, parseHp, parseFans, parseRatio, TOKEN };
