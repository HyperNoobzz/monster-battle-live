#!/usr/bin/env node
// Playtest bot for GOAT Battle Live: a simulated TikTok LIVE audience plays the real game
// end to end and checks invariants, so bugs show up without a human watching.
//
//   NODE_PATH="$(npm root -g)" node tools/playtest-bot.js [--minutes 3] [--seed 42] [--fast]
//       [--viewers 50] [--only attacker,gifter] [--player good|stuck] [--hp 1000] [--headed]
//
// It starts the real bridge in-process, opens the game in Chromium, and feeds TikTok-shaped
// events into the bridge's TikTok connection object, so every event goes through the same
// path as on a real LIVE (connector event -> bridge -> WebSocket -> game). Results go to
// playtest-report/<timestamp>/ (report.md, report.json, screenshots). Exit code 1 if any
// invariant was violated. See tools/README.md.

const path = require('path');
const fs = require('fs');
const net = require('net');
const { execSync } = require('child_process');
const { createBridge } = require('../bridge/bridge');
const { SEL, installRoutes, installProbe, installLowHp, snapshot } = require('./playtest/page');
const { makeRng, SONG_TITLES, SONG_PREFIX, NASTY, PERSONAS, newViewer, Model } = require('./playtest/audience');
const { Checker, parseFans } = require('./playtest/checks');
const { writeReport, printSummary } = require('./playtest/report');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const SNAPSHOT_MS = 500, HEAP_SAMPLE_MS = 10000, HEAP_LIMIT_MB = 30, DOM_NODE_GROWTH_LIMIT = 3000;

/* ---------------- options ---------------- */
function parseArgs(argv) {
  const o = { minutes: null, seed: null, viewers: 50, headed: false, fast: false, only: null, player: 'good', hp: null, songSeconds: null, out: 'playtest-report', appDir: null, shotEvery: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], val = () => argv[++i];
    if (a === '--minutes') o.minutes = Number(val());
    else if (a === '--seed') o.seed = Number(val());
    else if (a === '--viewers') o.viewers = Number(val());
    else if (a === '--headed') o.headed = true;
    else if (a === '--fast') o.fast = true;
    else if (a === '--only') o.only = val().split(',').map(s => s.trim()).filter(Boolean);
    else if (a === '--player') o.player = val();
    else if (a === '--hp') o.hp = Number(val());
    else if (a === '--song-seconds') o.songSeconds = Number(val());
    else if (a === '--out') o.out = val();
    else if (a === '--shot-every') o.shotEvery = Number(val()); // also take a screenshot every n seconds (for visual review)
    else if (a === '--app-dir') o.appDir = path.resolve(val()); // serve another index.html (to test the bot itself)
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 13).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }
    else throw new Error('unknown option ' + a);
  }
  if (o.minutes == null) o.minutes = o.fast ? 1 : 3;
  if (o.seed == null || Number.isNaN(o.seed)) o.seed = Date.now() % 1000000;
  if (o.hp == null) o.hp = o.fast ? 300 : 1000;
  if (o.songSeconds == null) o.songSeconds = o.fast ? 4 : 8;
  for (const p of o.only || []) if (!PERSONAS[p]) throw new Error(`unknown persona "${p}" (have: ${Object.keys(PERSONAS).join(', ')})`);
  if (!['good', 'stuck'].includes(o.player)) throw new Error('--player must be good or stuck');
  return o;
}

// Audience size over the run: empty, tiny, small, a burst, then tiny again.
function phasePlan(o) {
  const total = o.minutes * 60000, scale = o.fast ? 1 / 3 : 1;
  const empty = Math.min(30000 * scale, total * 0.2), burst = Math.min(o.fast ? 15000 : 20000, total * 0.25);
  const rest = Math.max(0, total - empty - burst);
  const smallLo = Math.max(2, Math.round(o.viewers / 10)), smallHi = Math.max(smallLo, Math.round(o.viewers / 5));
  return [
    { name: 'empty', ms: empty, size: [0, 0] },
    { name: 'tiny', ms: rest * 0.25, size: [1, 2] },
    { name: 'small', ms: rest * 0.5, size: [smallLo, smallHi] },
    { name: 'burst', ms: burst, size: [o.viewers, o.viewers] },
    { name: 'tail', ms: rest * 0.25, size: [1, 2] },
  ];
}

function loadPlaywright() {
  try { return require('playwright'); } catch (e) { /* fall through to the global install */ }
  const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
  return require(path.join(root, 'playwright'));
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

// Stand-in for the bridge's YouTube search. Titles echo the query, so the request token
// "[rN]" shows up in "now playing". Some results are blocked videos, as on real YouTube.
function stubSearch(rng) {
  return async q => {
    await sleep(rng.int(20, 200));
    if (/notfound/i.test(q)) return [];
    const id = String(q).replace(/\W/g, '_').slice(0, 30);
    if (/blocked video/i.test(q)) return [1, 2, 3].map(i => ({ id: `BLOCKED_${i}_${id}`, title: `${q} (official video ${i})`, author: 'Label', seconds: 200 }));
    const ok = { id: 'OK_' + id, title: `${q} (lyrics)`, author: 'Lyrics', seconds: 200 };
    return rng.chance(0.5) ? [{ id: 'BLOCKED_' + id, title: `${q} (official video)`, author: 'Label', seconds: 200 }, ok] : [ok];
  };
}

/* ---------------- the audience ---------------- */
class Audience {
  constructor({ bridge, page, checker, model, rng, opts, lastSnap }) {
    Object.assign(this, { bridge, page, checker, model, rng, opts, lastSnap });
    this.viewers = [];                // present now
    this.everyone = [];
    this.tasks = [];                  // [{ at, run, force }]
    this.sent = { total: 0, byType: {}, giftsFinal: 0, dropped: 0, giftsInBreak: 0, joinsInBreak: 0 };
    this.damage = { R: [], B: [] };   // when each team sent something that hurts the other team
    this.songSeq = 0;
    this.lastReq = new Map();         // viewer key -> { t, sure } of the last song request the game may have taken
    this.stopped = false;
    const pool = Object.keys(PERSONAS).filter(p => !opts.only || opts.only.includes(p));
    this.pool = pool.flatMap(p => Array(PERSONAS[p].weight).fill(p));
    this.ctx = this.makeCtx();
  }

  /* --- sending events through the bridge's TikTok connection --- */
  emit(type, v, payload) {
    const c = this.bridge._conn();
    if (!c) { this.sent.dropped++; return false; }
    c.emit(type, { user: { ...v.user }, ...payload });
    this.sent.total++;
    this.sent.byType[type] = (this.sent.byType[type] || 0) + 1;
    return true;
  }
  readFans() {
    return this.page.evaluate(S => [S.hpBox.R, S.hpBox.B].map(b => { const el = document.querySelector(b + ' ' + S.team); return el ? el.textContent : ''; }), SEL)
      .then(([r, b]) => ({ R: parseFans(r), B: parseFans(b) }));
  }
  // The game puts a viewer who acts without joining on the smaller team, or a random one
  // on a tie. On a tie, read the page to learn which side it picked.
  async place(v) {
    const m = this.model;
    if (m.placed(v.key)) return m.team.get(v.key);
    const side = m.autoSide();
    if (side) { m.setTeam(v.key, side); return side; }
    const want = m.total() + 1, t0 = Date.now();
    while (Date.now() - t0 < 1500) {
      const f = await this.readFans().catch(() => ({}));
      if (f.R + f.B === want) { const k = f.R > m.counts.R ? 'R' : 'B'; m.setTeam(v.key, k); return k; }
      await sleep(15);
    }
    m.setTeam(v.key, '?');
    this.checker.violate('placement-missing', `${v.key} acted without joining while teams were tied; fan total did not reach ${want} within 1.5s`);
    return '?';
  }
  hurt(team, kind, t) { if (team === 'R' || team === 'B') { this.damage[team].push({ t, kind }); if (this.damage[team].length > 2000) this.damage[team].splice(0, 1000); } }

  makeCtx() {
    const A = this, m = this.model, rng = this.rng;
    return {
      rng,
      now: () => Date.now(),
      later: (ms, fn) => A.tasks.push({ at: Date.now() + ms, run: fn, force: true }),
      async say(v, text, intent) {
        const now = Date.now();
        if (intent === 'joinR' || intent === 'joinB') { if (A.lastSnap().interShown) A.sent.joinsInBreak++; A.emit('chat', v, { content: text }); m.setTeam(v.key, intent === 'joinR' ? 'R' : 'B'); return; }
        if (!['attack', 'defend', 'heal'].includes(intent)) { A.emit('chat', v, { content: text }); return; }
        const accepted = m.command(v.key, now);
        const wasPlaced = m.placed(v.key);
        const busy = A.lastSnap().queueBusy;
        A.emit('chat', v, { content: text });
        const team = wasPlaced ? m.team.get(v.key) : await A.place(v);
        if (intent !== 'attack' || accepted === 'no') return;
        A.hurt(team, 'A', now);
        A.checker.attackSent({
          t: now, team, user: v.key, text, sure: accepted === 'yes' && (team === 'R' || team === 'B'),
          clean: () => !busy && !A.damage[team].some(d => d.t !== now && (d.kind === 'A' ? Math.abs(d.t - now) < 1500 : d.t > now - 6000 && d.t < now + 1500)),
        });
      },
      async gift(v, g) {
        const final = g.type !== 1 || g.repeatEnd === 1;
        A.emit('gift', v, { gift: { name: g.name, diamondCount: g.coins, type: g.type, image: { urlList: [g.image] } }, repeatCount: g.repeatCount, repeatEnd: g.repeatEnd });
        if (!final) return;
        A.sent.giftsFinal++;
        if (A.lastSnap().interShown) A.sent.giftsInBreak++; // must land next round and still be thanked
        const team = await A.place(v);
        A.hurt(team, 'gift', Date.now()); A.checker.giftSent(Date.now());
      },
      async like(v, count) {
        A.emit('like', v, { count, total: 0 });
        const team = await A.place(v);
        if (team !== 'R' && team !== 'B') { m.likesKnown = false; return; }
        const goal = 100, before = m.likes[team];
        m.likes[team] += count;
        if (Math.floor(m.likes[team] / goal) > Math.floor(before / goal)) A.hurt(team, 'like', Date.now()); // a free attack
      },
      async share(v) { A.emit('share', v, {}); await A.place(v); },
      // The game gives the ribbon and the free hit once per viewer per session; a repeated
      // follow does nothing (not even a team placement).
      async follow(v) {
        A.emit('follow', v, {});
        if (v.followed) return;
        v.followed = true;
        A.hurt(await A.place(v), 'follow', Date.now());
      },
      async request(v, kind) {
        const token = ++A.songSeq, now = Date.now();
        const title = kind === 'notfound' ? 'notfound zzqx' : kind === 'blocked' ? 'blocked video ' + rng.pick(SONG_TITLES) : kind === 'nasty' ? rng.pick(NASTY.songs) : rng.pick(SONG_TITLES);
        const q = `[r${token}] ${title}`;
        // The game takes one request per viewer per 30s, at most 2 waiting per viewer and
        // 15 in the queue; only predict an outcome when it is certain.
        const reqs = [...A.checker.songs.requests.values()];
        const last = A.lastReq.get(v.key);                                // { t, sure }
        const coolingDown = last && last.sure && now - last.t < 30000 - 500;
        const free = !last || now - last.t > 30000 + 500;
        const snap = A.lastSnap();
        const queued = ((snap.songNext || '').match(/\[r\d+\]/g) || []).length + Number((/\+(\d+) more/.exec(snap.songNext || '') || [])[1] || 0);
        const mine = reqs.filter(r => r.user === v.key && r.expect !== 'ignored' && !r.playedAt).length;
        const roomInQueue = mine < 2 && queued < 12;
        let expect = 'unknown';
        if (kind === 'tooSoon' && coolingDown) expect = 'ignored';
        else if (kind === 'notfound' && free && roomInQueue) expect = 'ignored'; // accepted, but nothing to play
        else if ((kind === 'normal' || kind === 'nasty') && free && roomInQueue) expect = 'play';
        if (free) A.lastReq.set(v.key, { t: now, sure: roomInQueue });
        else if (!coolingDown) A.lastReq.set(v.key, { t: now, sure: false });
        const recent = reqs.some(r => r.expect !== 'ignored' && now - r.t < 3000);
        const idleAtSend = !snap.songBy && !(snap.songNext || '').trim() && !recent;
        A.checker.songRequested({ token, t: now, user: v.key, kind, q, expect, idleAtSend });
        A.emit('chat', v, { content: `${rng.pick(SONG_PREFIX)} ${q}` });
      },
    };
  }

  /* --- arrivals, departures and the task loop --- */
  arrive() {
    const v = newViewer(this.rng, this.rng.pick(this.pool));
    this.viewers.push(v); this.everyone.push(v);
    this.emit('member', v, {});
    this.tasks.push({ at: Date.now() + this.rng.int(200, 2500), run: () => this.step(v) });
  }
  leave() { const v = this.viewers.splice(this.rng.int(0, this.viewers.length - 1), 1)[0]; if (v) v.gone = true; }
  async step(v) {
    if (v.gone) return;
    const delay = await PERSONAS[v.persona].act(v, this.ctx);
    if (delay != null && !v.gone) this.tasks.push({ at: Date.now() + delay, run: () => this.step(v) });
  }
  async runTasks() {
    const now = Date.now();
    const due = this.tasks.filter(t => t.at <= now).sort((a, b) => a.at - b.at);
    if (!due.length) return;
    this.tasks = this.tasks.filter(t => t.at > now);
    for (const t of due) {
      if (this.stopped && !t.force) continue;
      try { await t.run(); } catch (e) { console.error('[bot] task failed:', e && e.stack || e); }
    }
  }
  // Keep the audience size inside the phase's range.
  async play(phases, onPhase) {
    for (const ph of phases) {
      onPhase(ph);
      const end = Date.now() + ph.ms;
      let target = this.rng.int(ph.size[0], ph.size[1]), retarget = Date.now() + 15000;
      while (Date.now() < end) {
        if (Date.now() > retarget) { target = this.rng.int(ph.size[0], ph.size[1]); retarget = Date.now() + 15000; }
        const step = ph.name === 'burst' || this.viewers.length - target > 5 ? 5 : 1;
        for (let i = 0; i < step && this.viewers.length < target; i++) this.arrive();
        for (let i = 0; i < step && this.viewers.length > target; i++) this.leave();
        await this.runTasks();
        await sleep(this.rng.int(30, 80));
      }
    }
    this.stopped = true;
    for (const v of this.viewers) v.gone = true;
    // let gift streaks that are under way finish
    const until = Date.now() + 6000;
    while (this.tasks.some(t => t.force) && Date.now() < until) { await this.runTasks(); await sleep(50); }
  }
}

/* ---------------- main ---------------- */
async function main(opts) {
  const { chromium } = loadPlaywright();
  const rng = makeRng(opts.seed), searchRng = makeRng(opts.seed * 7 + 1);
  const port = await freePort();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.resolve(opts.out, `${stamp}-seed${opts.seed}${opts.fast ? '-fast' : ''}`);
  const shotDir = path.join(outDir, 'shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const bridgeLog = [];
  const bridge = createBridge({ port, appDir: opts.appDir || path.join(__dirname, '..'), search: stubSearch(searchRng), log: m => { bridgeLog.push(m); if (bridgeLog.length > 200) bridgeLog.shift(); } });
  bridge.connect('playtest_bot');
  for (let i = 0; i < 200 && !bridge._conn(); i++) await sleep(50);
  if (!bridge._conn()) throw new Error('bridge did not create a TikTok connection object');

  const browser = await chromium.launch({ headless: !opts.headed });
  const context = await browser.newContext({ viewport: { width: 540, height: 960 } });
  await context.addInitScript(s => { try { localStorage.setItem('mb_settings', JSON.stringify(s)); } catch (e) {} }, { baseHp: opts.hp });
  const page = await context.newPage();
  const externalRequests = await installRoutes(page, { player: opts.player, songSeconds: opts.songSeconds });

  const phases = phasePlan(opts);
  let phase = 'setup';
  const startedAt = Date.now();
  const checker = new Checker({ phase: () => phase, songSeconds: opts.songSeconds, startedAt, player: opts.player });
  let shotN = 0, shotChain = Promise.resolve();
  checker.onScreenshot = v => (shotChain = shotChain.then(async () => {
    const file = path.join(shotDir, `${String(++shotN).padStart(3, '0')}-${v.type}.png`);
    await page.screenshot({ path: file, timeout: 5000 });
    return file;
  }).catch(() => null));

  const IGNORED_CONSOLE = [/Failed to load resource/i, /WebSocket connection to 'ws:\/\/[^']*:1\//, /fonts\.(googleapis|gstatic)/];
  page.on('pageerror', e => checker.pageError(String(e && e.stack || e).slice(0, 600)));
  page.on('console', msg => {
    const text = msg.text();
    if (msg.type() === 'error' && !IGNORED_CONSOLE.some(r => r.test(text))) checker.consoleError(text.slice(0, 600));
    if (msg.type() === 'warning' && /KO flag stuck|queue watchdog/i.test(text)) checker.gameWarning(text);
  });

  await page.goto(`http://127.0.0.1:${port}/?ws=ws://127.0.0.1:${port}`);
  await page.waitForSelector(SEL.round);
  await page.evaluate(installProbe, SEL);
  if (opts.hp < 1000 && !(await page.evaluate(installLowHp, [SEL, opts.hp / 1000]))) throw new Error('--hp below 1000 needs window.monsterBattle.debug.setHp in the game');

  // Make sure events flow end to end before the run: a hello comment must reach the
  // ⚙ panel's comment log.
  const model = new Model();
  let lastSnap = { queueBusy: false, songBy: '', songNext: '', interShown: false };
  const audience = new Audience({ bridge, page, checker, model, rng, opts, lastSnap: () => lastSnap });
  await page.keyboard.press('s');
  const hello = { key: 'pt_hello', user: { id: '1', displayId: 'pt_hello', nickname: 'Playtest' } };
  let linked = false;
  for (let i = 0; i < 60 && !linked; i++) {
    audience.emit('chat', hello, { content: 'playtest hello' });
    await sleep(250);
    linked = await page.evaluate(s => (document.querySelector(s) || {}).textContent.includes('playtest hello'), SEL.commentLog).catch(() => false);
  }
  await page.keyboard.press('s');
  if (!linked) throw new Error('events sent to the bridge never reached the game page');
  // Every on-screen text must exist in both languages.
  const missing = await page.evaluate(() => { const d = window.monsterBattle.debug; return d.i18nMissing ? d.i18nMissing() : []; });
  if (missing.length) checker.violate('i18n-missing', `texts missing in one language: ${missing.join(', ')}`);

  // Sampling: snapshot + invariants every 500ms, memory every 10s.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async gc => {
    if (gc) await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    const { metrics } = await cdp.send('Performance.getMetrics');
    return Object.fromEntries(metrics.filter(m => ['JSHeapUsedSize', 'Nodes', 'JSEventListeners'].includes(m.name)).map(m => [m.name, m.value]));
  };
  const heap = { samples: [], baseline: null, peak: null, end: null };
  let sampling = true;
  const sampler = (async () => {
    let nextHeap = Date.now() + HEAP_SAMPLE_MS;
    while (sampling) {
      const t0 = Date.now();
      try {
        lastSnap = await page.evaluate(snapshot, SEL);
        checker.onSnapshot(lastSnap, model);
        if (Date.now() >= nextHeap) {
          nextHeap = Date.now() + HEAP_SAMPLE_MS;
          const m = await metrics(!heap.baseline);
          if (!heap.baseline) heap.baseline = m;
          heap.samples.push({ t: Date.now(), phase, ...m });
          if (!heap.peak || m.JSHeapUsedSize > heap.peak.JSHeapUsedSize) heap.peak = m;
        }
      } catch (e) { if (sampling) console.error('[bot] sample failed:', e.message); }
      await sleep(Math.max(0, SNAPSHOT_MS - (Date.now() - t0)));
    }
  })();
  // The streamer opens the ⚙ panel now and then (renders the comment log with viewer input).
  // Optional periodic screenshots (shots/t<seconds>-<phase>.png) to look for visual glitches.
  const shotTimer = opts.shotEvery > 0 && setInterval(() => {
    const file = path.join(shotDir, `t${String(Math.round((Date.now() - startedAt) / 1000)).padStart(4, '0')}-${phase}.png`);
    shotChain = shotChain.then(() => page.screenshot({ path: file, timeout: 5000 })).catch(() => {});
  }, opts.shotEvery * 1000);
  const panelTimer = setInterval(() => { page.keyboard.press('s').then(() => sleep(4000)).then(() => page.keyboard.press('s')).catch(() => {}); }, 45000);

  console.log(`[bot] seed ${opts.seed}: ${phases.map(p => `${p.name} ${Math.round(p.ms / 1000)}s`).join(' → ')} (game on port ${port})`);
  await audience.play(phases, ph => { phase = ph.name; console.log(`[bot] ${((Date.now() - startedAt) / 1000).toFixed(0).padStart(4)}s phase ${ph.name}`); });
  clearInterval(panelTimer);
  if (shotTimer) clearInterval(shotTimer);

  // Drain: no new events; wait until gifts are all thanked and the song queue is done.
  phase = 'drain';
  const drainEnd = Date.now() + 60000;
  await sleep(3000);
  while (Date.now() < drainEnd) {
    const thanks = checker.thankCount().total;
    if (thanks >= audience.sent.giftsFinal && !lastSnap.songBy && !(lastSnap.songNext || '').trim()) break;
    await sleep(500);
  }
  await sleep(1000);
  sampling = false;
  await sampler;
  heap.end = await metrics(true).catch(() => null);
  checker.finish({ giftsSent: audience.sent.giftsFinal });
  if (heap.baseline && heap.end) {
    const grow = heap.end.JSHeapUsedSize - heap.baseline.JSHeapUsedSize;
    if (grow > HEAP_LIMIT_MB * 1048576) checker.violate('heap-growth', `JS heap grew ${(grow / 1048576).toFixed(1)}MB over the run (after GC)`);
    const nodes = heap.end.Nodes - heap.baseline.Nodes;
    if (nodes > DOM_NODE_GROWTH_LIMIT) checker.violate('dom-growth', `DOM node count grew by ${nodes} (${heap.baseline.Nodes} -> ${heap.end.Nodes})`);
  }
  await shotChain;

  const stats = checker.summary();
  const byPersona = {};
  for (const v of audience.everyone) byPersona[v.persona] = (byPersona[v.persona] || 0) + 1;
  const report = {
    options: opts, startedAt: new Date(startedAt).toISOString(), durationMs: Date.now() - startedAt,
    phases: phases.map(p => ({ name: p.name, ms: Math.round(p.ms), size: p.size })),
    result: { violations: checker.violations.length, types: stats.groups.length },
    violations: stats.groups.map(g => ({ type: g.type, count: g.count, screenshots: g.screenshots, examples: g.examples })),
    stats: { latency: stats.latency, probes: stats.probes, rounds: stats.rounds, songs: stats.songs, engagement: stats.engagement },
    heap,
    audience: { viewers: audience.everyone.length, events: audience.sent.total, byType: audience.sent.byType, giftsFinal: audience.sent.giftsFinal, dropped: audience.sent.dropped, giftsInBreak: audience.sent.giftsInBreak, joinsInBreak: audience.sent.joinsInBreak, byPersona },
    model: { fans: model.counts, likes: model.likes, unknownPlacements: model.unknown },
    externalRequests: Object.fromEntries(externalRequests),
    bridgeLog: bridgeLog.slice(-30),
  };
  writeReport(report, outDir);
  printSummary(report, outDir);

  await browser.close().catch(() => {});
  bridge.close();
  return checker.violations.length ? 1 : 0;
}

if (require.main === module) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  main(opts).then(code => process.exit(code), e => { console.error('[bot] failed:', e && e.stack || e); process.exit(2); });
}

module.exports = { parseArgs, phasePlan };
