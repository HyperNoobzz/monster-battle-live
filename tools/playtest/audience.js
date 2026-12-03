// The simulated audience: seeded randomness, what viewers type, the personas, and the
// bot's own model of the game state that viewers should have produced (who is on which
// team, likes per team, which commands got past the 2s cooldown).

function makeRng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  const next = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    range: (lo, hi) => lo + next() * (hi - lo),
    pick: arr => arr[Math.floor(next() * arr.length)],
    chance: p => next() < p,
  };
}

/* ---------------- what viewers type ---------------- */
// Every variant here is one the game documents (or normalizes) as that command.
const SAY = {
  joinR: ['1', '1', '1', 'ronaldo', 'cr7', 'red', 'merah', '#1', '１', '1 dong', 'Ronaldo!!', '​1'],
  joinB: ['2', '2', '2', 'messi', 'lm10', 'blue', 'biru', '#2', '２', '2 gas', 'MESSI 🐐'],
  attack: ['A', 'A', 'A', 'a', 'attack', 'serang', 'A gas!!', 'a🔥', 'Ａ', '​A', 'atk', 'A﻿'],
  defend: ['D', 'D', 'd', 'defend', 'tahan', 'def', 'Ｄ'],
  heal: ['H', 'H', 'h', 'heal', 'sembuh', 'Ｈ'],
  // Not commands (first word is not a command word).
  chatter: ['hi', 'wkwk', 'gas', '🔥🔥🔥', 'mantap', 'هجوم يا أبطال', '加油！', 'すごい', 'lol', 'GOAT?', 'Ab', 'AAA', '10', '22', 'who wins?'],
};
const SONG_TITLES = ['Tak Ingin Usai', 'perfect ed sheeran', 'bergema sampai selamanya', 'shape of you', 'Komang', 'Sial', 'APT.', 'Die With A Smile'];
const SONG_PREFIX = ['!req', '!req', '!REQ', '!lagu', '!song', '!request'];

// Hostile / unusual input. None of it may contain NaN, undefined, null or [object, so any
// of those words on screen is the game's own doing.
const NASTY = {
  names: [
    '<img src=x onerror=window.__pwned=1>', '"><svg onload=window.__pwned=2>', '</div><b id=pwnb>bold</b>',
    "Robert'); DROP TABLE fans;--", '${window.__pwned=7}', 'javascript:window.__pwned=8',
    '😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘', 'محمد الأسطورة', '王小明的超级长名字测试用户', 'Ｆｕｌｌ　Ｗｉｄｔｈ　Ｎａｍｅ',
    'zero​width‍name⁠', 'W'.repeat(40), 'ab'.repeat(20), '   ', '', '‮evil RTL override', 'Zalgo Z̷̢̛a̸l̴g̵o̶',
  ],
  comments: [
    '<img src=x onerror=window.__pwned=3>', '"><b id=pwnb>x</b>', '<script data-pwn>window.__pwned=4</script>',
    '🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣🤣', 'مرحبا بالجميع', '你好世界', 'Ｈｅｌｌｏ', '​​​', ' ', 'x'.repeat(300),
  ],
  giftNames: ['<img src=x onerror=window.__pwned=5>', 'Rose"><b id=pwnb>x</b>', '🌹'.repeat(10), 'هدية', ''],
  giftImages: ['https://p16-webcast.tiktokcdn.com/x.png" onerror="window.__pwned=6', "https://p16-webcast.tiktokcdn.com/y.png'onerror='window.__pwned=9", 'javascript:window.__pwned=10'],
  songs: ['<img src=x onerror=window.__pwned=11>', '"><b id=pwnb>x</b>', 'Ｆｕｌｌ ｗｉｄｔｈ 曲', 'أغنية جميلة', '🎵🎶🎵'],
};

const GIFTS = {
  small: [{ name: 'Rose', coins: 1, type: 1 }, { name: 'TikTok', coins: 1, type: 1 }, { name: 'GG', coins: 1, type: 1 }, { name: 'Finger Heart', coins: 5, type: 1 }],
  big: [{ name: 'Doughnut', coins: 30, type: 0 }, { name: 'Confetti', coins: 100, type: 0 }, { name: 'Hand Hearts', coins: 100, type: 0 }, { name: 'Money Gun', coins: 500, type: 0 }],
};
const giftImage = name => `https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/${encodeURIComponent(name || 'gift')}~tplv-obj.png`;

/* ---------------- personas ---------------- */
// act(v, ctx) runs one step for viewer v and returns the delay (ms) to its next step,
// or null when the viewer is done. ctx offers: say, gift, like, share, follow, request,
// later(ms, fn) and rng.
const join = (v, ctx, k) => ctx.say(v, ctx.rng.pick(k === 'R' ? SAY.joinR : SAY.joinB), k === 'R' ? 'joinR' : 'joinB');
const firstStep = (v, ctx, joinFirst) => { if (joinFirst) { v.side = ctx.rng.chance(0.5) ? 'R' : 'B'; return join(v, ctx, v.side); } };
const cmd = (v, ctx, kind) => ctx.say(v, ctx.rng.pick(SAY[kind]), kind);

async function streakGift(v, ctx, g, n, nasty) {
  const name = nasty ? ctx.rng.pick(NASTY.giftNames) : g.name;
  const image = nasty && ctx.rng.chance(0.5) ? ctx.rng.pick(NASTY.giftImages) : giftImage(g.name);
  if (g.type !== 1) return ctx.gift(v, { name, coins: g.coins, type: g.type, image, repeatCount: n, repeatEnd: 1 });
  // TikTok streak: repeatEnd 0 for each tap, then one final event with repeatEnd 1.
  for (let i = 1; i <= n; i++) {
    const at = (i - 1) * ctx.rng.int(120, 300);
    ctx.later(at, () => ctx.gift(v, { name, coins: g.coins, type: 1, image, repeatCount: i, repeatEnd: 0 }));
  }
  ctx.later(n * 300 + 200, () => ctx.gift(v, { name, coins: g.coins, type: 1, image, repeatCount: n, repeatEnd: 1 }));
}

const PERSONAS = {
  lurker: { weight: 14, act: async (v, ctx) => { await ctx.like(v, ctx.rng.int(1, 15)); return ctx.rng.int(1500, 5000); } },
  joiner: { weight: 10, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, true); return ctx.rng.int(2000, 6000); }
    if (ctx.rng.chance(0.5)) await ctx.say(v, ctx.rng.pick(SAY.chatter), 'chatter'); else await cmd(v, ctx, 'attack');
    return ctx.rng.int(5000, 15000);
  } },
  attacker: { weight: 16, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, true); return ctx.rng.int(1000, 3000); }
    await cmd(v, ctx, 'attack'); return ctx.rng.int(3000, 8000);
  } },
  spammer: { weight: 6, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, ctx.rng.chance(0.7)); return ctx.rng.int(300, 1000); }
    await cmd(v, ctx, 'attack'); return ctx.rng.int(400, 1500);
  } },
  defender: { weight: 8, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, true); return ctx.rng.int(1000, 3000); }
    const r = ctx.rng.next();
    await cmd(v, ctx, r < 0.45 ? 'defend' : r < 0.85 ? 'heal' : 'attack');
    return ctx.rng.int(3000, 6000);
  } },
  gifter: { weight: 7, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, ctx.rng.chance(0.8)); return ctx.rng.int(1000, 4000); }
    const g = ctx.rng.pick(GIFTS.small);
    await streakGift(v, ctx, g, ctx.rng.chance(0.4) ? 1 : ctx.rng.int(2, 15), false);
    return ctx.rng.int(5000, 14000);
  } },
  biggifter: { weight: 3, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, ctx.rng.chance(0.6)); return ctx.rng.int(2000, 6000); }
    await streakGift(v, ctx, ctx.rng.pick(GIFTS.big), ctx.rng.chance(0.8) ? 1 : ctx.rng.int(2, 3), false);
    return ctx.rng.int(15000, 40000);
  } },
  sharer: { weight: 4, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, ctx.rng.chance(0.5)); return ctx.rng.int(1000, 5000); }
    await ctx.share(v); return ctx.rng.int(8000, 40000);
  } },
  follower: { weight: 4, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, ctx.rng.chance(0.5)); return ctx.rng.int(2000, 8000); }
    if (v.steps === 2 || ctx.rng.chance(0.05)) await ctx.follow(v); // TikTok sometimes repeats follows
    else await cmd(v, ctx, 'attack');
    return ctx.rng.int(4000, 10000);
  } },
  requester: { weight: 5, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, ctx.rng.chance(0.5)); return ctx.rng.int(1000, 6000); }
    const r = ctx.rng.next();
    const kind = r < 0.65 ? 'normal' : r < 0.8 ? 'notfound' : 'blocked';
    await ctx.request(v, kind);
    if (ctx.rng.chance(0.15)) ctx.later(ctx.rng.int(3000, 8000), () => ctx.request(v, 'tooSoon'));
    return ctx.rng.int(35000, 70000);
  } },
  latejoiner: { weight: 5, act: async (v, ctx) => {
    v.steps++;
    if (!v.joinAt) v.joinAt = ctx.now() + ctx.rng.int(15000, 40000);
    if (!v.side && ctx.now() < v.joinAt) { if (ctx.rng.chance(0.5)) await ctx.say(v, ctx.rng.pick(SAY.chatter), 'chatter'); return ctx.rng.int(3000, 8000); }
    if (!v.side) { v.side = ctx.rng.chance(0.5) ? 'R' : 'B'; await join(v, ctx, v.side); return ctx.rng.int(1000, 3000); }
    await cmd(v, ctx, 'attack'); return ctx.rng.int(3000, 8000);
  } },
  switcher: { weight: 4, act: async (v, ctx) => {
    if (!v.steps++) { await firstStep(v, ctx, true); v.switchAt = ctx.now() + ctx.rng.int(10000, 25000); return ctx.rng.int(1000, 3000); }
    if (ctx.now() >= v.switchAt) { v.side = v.side === 'R' ? 'B' : 'R'; v.switchAt = ctx.now() + ctx.rng.int(10000, 25000); await join(v, ctx, v.side); return ctx.rng.int(1000, 2500); }
    await cmd(v, ctx, 'attack'); return ctx.rng.int(3000, 7000);
  } },
  nojoin: { weight: 6, act: async (v, ctx) => {
    v.steps++; await cmd(v, ctx, ctx.rng.chance(0.8) ? 'attack' : ctx.rng.pick(['defend', 'heal'])); return ctx.rng.int(3000, 8000);
  } },
  nasty: { weight: 5, nasty: true, act: async (v, ctx) => {
    if (!v.steps++) { v.side = ctx.rng.chance(0.5) ? 'R' : 'B'; await ctx.say(v, v.side === 'R' ? '１' : '２', v.side === 'R' ? 'joinR' : 'joinB'); return ctx.rng.int(1000, 3000); }
    const r = ctx.rng.next();
    if (r < 0.35) await ctx.say(v, ctx.rng.pick(NASTY.comments), 'chatter');
    else if (r < 0.6) await ctx.say(v, ctx.rng.pick(['Ａ', '​A', 'a🔥', 'A﻿', 'Ａ ｇａｓ']), 'attack');
    else if (r < 0.8) await streakGift(v, ctx, ctx.rng.pick([...GIFTS.small, GIFTS.big[0]]), ctx.rng.int(1, 4), true);
    else if (ctx.now() - (v.lastReq || -1e9) > 35000) { v.lastReq = ctx.now(); await ctx.request(v, 'nasty'); }
    else await ctx.like(v, ctx.rng.int(1, 30));
    return ctx.rng.int(2500, 7000);
  } },
};

let viewerSeq = 0;
function newViewer(rng, persona) {
  const n = ++viewerSeq;
  const nasty = PERSONAS[persona].nasty || rng.chance(0.1);
  const nickname = nasty ? rng.pick(NASTY.names) : rng.pick(['Ana', 'Budi', 'Cici', 'Dodo', 'Eka', 'Fajar', 'Gita', 'Hana', 'Indra', 'Joko', 'Kiki', 'Lala', 'Mira', 'Nino']) + (rng.chance(0.6) ? rng.int(1, 999) : '');
  const user = { id: String(7000000000 + n), nickname };
  if (!rng.chance(0.05)) user.displayId = 'pt_' + persona.slice(0, 4) + '_' + n; // a few viewers only have a numeric id
  return { n, key: user.displayId || user.id, user, persona, steps: 0, side: null, gone: false };
}

/* ---------------- the bot's model of the game ---------------- */
const COOLDOWN_MS = 2000, COOLDOWN_SLACK_MS = 500; // slack covers delivery jitter while the page is busy
class Model {
  constructor() {
    this.team = new Map();          // viewer key -> 'R' | 'B' | '?' (placed, side unknown)
    this.counts = { R: 0, B: 0 };
    this.likes = { R: 0, B: 0 };    // total likes per team (the page shows likes % per-attack goal)
    this.likesKnown = true;         // false once a like went to a viewer whose side is unknown
    this.cmd = new Map();           // viewer key -> { lastPossible, lastSure } accepted-command times
    this.unknown = 0;
  }
  placed(key) { return this.team.has(key); }
  total() { return this.counts.R + this.counts.B; }
  // Where the game will auto-place an unplaced viewer, or null on a tie (the game flips a coin).
  autoSide() { const { R, B } = this.counts; return R === B ? null : R < B ? 'R' : 'B'; }
  setTeam(key, k) {
    const old = this.team.get(key);
    if (old === k) return;
    if (old === 'R' || old === 'B') this.counts[old]--;
    this.team.set(key, k);
    if (k === 'R' || k === 'B') this.counts[k]++;
    if (k === '?') this.unknown++;
  }
  // Did the game accept this A/D/H, given the per-viewer cooldown? 'yes' | 'no' | 'maybe'.
  command(key, now) {
    const c = this.cmd.get(key) || {};
    let res;
    if (c.lastPossible == null || now - c.lastPossible >= COOLDOWN_MS + COOLDOWN_SLACK_MS) res = 'yes';
    else if (c.lastSure != null && now - c.lastSure < COOLDOWN_MS - COOLDOWN_SLACK_MS) res = 'no';
    else res = 'maybe';
    if (res === 'yes') { c.lastSure = now; c.lastPossible = now; }
    if (res === 'maybe') c.lastPossible = now;
    this.cmd.set(key, c);
    return res;
  }
}

module.exports = { makeRng, SAY, NASTY, SONG_TITLES, SONG_PREFIX, PERSONAS, newViewer, Model };
