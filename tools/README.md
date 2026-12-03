# Playtest bot

`tools/playtest-bot.js` plays the real game with a simulated TikTok LIVE audience and checks
invariants while it plays. Any broken invariant is a *violation*; the bot exits with code 1
if there was at least one.

```
NODE_PATH="$(npm root -g)" node tools/playtest-bot.js              # 3 minutes, random seed
NODE_PATH="$(npm root -g)" node tools/playtest-bot.js --seed 42    # reproducible audience
NODE_PATH="$(npm root -g)" node tools/playtest-bot.js --fast       # 1 minute, --hp 300 (more rounds), 4s songs
npm run playtest -- --seed 42 --only attacker,nasty
```

Playwright is not a dependency of the app (CI builds it with `npm ci`). The bot uses a
local `playwright` if there is one, otherwise the global install (`npm root -g`); setting
`NODE_PATH` as above also works. Chromium must be installed for Playwright.

## Options

| Option | Default | |
|---|---|---|
| `--minutes <n>` | 3 (1 with `--fast`) | Length of the audience schedule (a drain of up to 60s follows) |
| `--seed <n>` | time-based | Seeds the audience (who arrives, what they type, when). The game's own randomness (crits, tie-breaks) is not seeded |
| `--viewers <n>` | 50 | Burst size; the "small" phase is a fifth to a tenth of it |
| `--fast` | off | Shorter phases, `--hp 300` (more rounds), 4s songs |
| `--only <a,b>` | all | Only these personas |
| `--player good\|stuck` | good | Fake YouTube player: `good` reports playing/ended; `stuck` never fires events (tests the watchdog) |
| `--hp <n>` | 1000 (300 fast) | Base HP setting for the game. Damage is a share of max HP, so below 1000 the bot also starts each player at n/1000 of max HP every round (via `monsterBattle.debug.setHp`): `--hp 150` needs about 15% of the usual hits, so many knockouts |
| `--song-seconds <n>` | 8 (4 fast) | Length of each fake song |
| `--headed` | off | Show the browser |
| `--shot-every <s>` | off | Also save a screenshot every s seconds to `shots/` (for looking at the layout under load) |
| `--out <dir>` | `playtest-report` | Where reports go |
| `--app-dir <dir>` | repo root | Serve `index.html` from another folder (to test the bot against a modified game) |

## How it works

1. Starts the real bridge (`bridge/bridge.js`) in-process on a free port with a stub YouTube
   search, and calls `connect()` (the TikTok connection itself fails offline, which is fine).
2. Opens `http://127.0.0.1:<port>/?ws=ws://127.0.0.1:<port>` in Chromium. YouTube's
   iframe API is replaced by a fake player, CDN images by a 1px PNG, fonts by empty CSS;
   every other outside request is blocked.
3. Feeds TikTok v3-shaped events (`chat`, `gift`, `like`, `share`, `follow`, `member`) into
   `bridge._conn()`, so each event takes the same path as on a real LIVE.
4. Audience phases: empty (30s) → tiny (1–2) → small (5–10) → burst (50 for 20s) → tiny.
   Personas: `lurker`, `joiner`, `attacker`, `spammer`, `defender`, `gifter` (streaks with
   `repeatEnd` 0…0,1), `biggifter` (30–500 coins), `sharer`, `follower`, `requester` (found,
   not found, blocked, too soon), `latejoiner`, `switcher`, `nojoin`, `nasty` (HTML/JS
   injection, RTL, CJK, emoji, full-width, zero-width, 40-char and empty names). One viewer in
   ten of the other personas also gets a nasty name.
5. The bot keeps its own model of the game (who is on which team, likes per team, which
   commands passed the 2s cooldown). When the game must break a tie at random, the bot reads
   the fan counts to learn the side.
6. Every 500ms it takes a snapshot of the page and checks the invariants below. An in-page
   observer timestamps every HP, round, score, banner, toast and song change, so reactions are
   timed to the millisecond. Memory is read through CDP every 10s.

## Invariants

| Violation | Meaning |
|---|---|
| `page-error`, `console-error` | Uncaught exception or `console.error` (blocked outside requests are ignored) |
| `game-watchdog` | The game's own "KO flag stuck" / "queue watchdog" warning fired |
| `xss` | `window.__pwned` set, or an injected element is in the DOM |
| `hp-text` | HP is not `hp/max`, or hp > max |
| `bad-text` | `NaN`, `undefined`, `null`, `[object`, `Infinity` visible on the stage or in the comment log |
| `i18n-missing` | A text key exists in only one of the game's languages (checked once at the start) |
| `i18n-english` | English game text (e.g. "joined", "ROUND 2", "Thank you") on the stage while the game is in Indonesian |
| `score-round` | wins R + B ≠ round − 1 (outside the KO banner and the intermission) |
| `fans-mismatch`, `likes-mismatch` | Fan counts / like counters differ from the bot's model for over 1.2s |
| `placement-missing` | A viewer acted without joining but no team got a new fan |
| `attack-no-effect` | An accepted `A` did not lower the opponent's HP or shield within 1.5s (not judged around knockouts, the banner and intermission, round changes, or when a heal lands at the same moment) |
| `round-stuck` | No HP or round change for 60s while viewers attack |
| `banner-stuck`, `inter-stuck` | KO banner visible for more than 8s / the intermission after it for more than 9s |
| `greet-rate` | Two greetings ("👋 Halo …", message bar or toast) less than 3.9s apart |
| `lb-cpu` | The session leaderboard ("TOP HARI INI") shows the CPU |
| `ko-revived` | A player at 0 HP got HP back without a new round |
| `wrong-winner`, `win-without-ko` | The team knocked out first got the win / a win without a 0 HP |
| `round-jump` | Round number skipped |
| `fx-overflow`, `toast-overflow` | `#fx` ≥ 60 or `#toasts` ≥ 6 children |
| `song-not-started`, `song-slow-start` | A request on an idle player was not "now playing" within 5s |
| `song-stuck`, `blocked-song-lingers` | A song stayed on "now playing" longer than its length + 6s (blocked: 4s; with `--player stuck` blocked videos play like any other, since that player reports no errors) |
| `song-should-not-play` | A too-soon or not-found request showed in "now playing" / "up next" |
| `song-never-played` | An accepted request never played (checked after the drain) |
| `gift-accounting` | Gift thank-yous (toasts with class `gift` under 30 coins plus pills/ribbons in `#thanks`, any language) ≠ gifts sent (streaks count once). Gifts sent during the intermission land next round and must be thanked too; the report counts them |
| `heap-growth`, `dom-growth` | JS heap grew > 30MB or DOM nodes > 3000 between start and end (after GC) |

Limits are in `LIMITS` at the top of `tools/playtest/checks.js`.

## Output

`playtest-report/<timestamp>-seed<seed>/`: `report.md` (violations grouped by type with
counts, first occurrences and screenshots; A→HP latency p50/p95; round lengths per phase;
songs; memory; audience), `report.json` (everything, plus the last bridge log lines) and
`shots/` (first 3 screenshots per violation type). `playtest-report/` is gitignored.

## Files

| File | |
|---|---|
| `tools/playtest-bot.js` | CLI, bridge + browser setup, the audience scheduler, sampling, drain |
| `tools/playtest/page.js` | Selectors (one place), network stubs, fake YouTube player, in-page probe, snapshot |
| `tools/playtest/audience.js` | Seeded RNG, what viewers type, hostile inputs, personas, the bot's game model |
| `tools/playtest/checks.js` | Invariants and limits |
| `tools/playtest/report.js` | report.md / report.json / console summary |

To add a persona, add an entry to `PERSONAS` in `audience.js` (`act(v, ctx)` returns the
delay to the viewer's next step). To add an invariant, add a check in `Checker.onSnapshot`
or `Checker.ingest` and a row above. If the page's DOM changes, update `SEL` in `page.js`.
