# ⚽ GOAT Battle Live

**An interactive TikTok LIVE game.** Viewers pick a side in the comments (RONALDO or MESSI), then attack, defend and heal by commenting. Gifts trigger bigger moves, and viewers can request songs with `!req`.

Built for a small, new LIVE: everything on screen is in **Indonesian** by default (English in ⚙), every viewer who drops in is greeted by name, regulars are welcomed back, and combos, comebacks and a between-rounds break give people reasons to stay and type.

<p align="center">
  <img src="docs/screenshot.png" alt="GOAT Battle Live: scoreboard, two cartoon strikers on a football pitch, controls strip, tips and gift cards" width="360">
</p>

## Download

| Windows | Mac (Apple M1–M4) | Mac (Intel) |
|:---:|:---:|:---:|
| [**MonsterBattleLive-portable.exe**](https://github.com/HyperNoobzz/monster-battle-live/releases/latest/download/MonsterBattleLive-portable.exe) | [**MonsterBattleLive-mac-arm64.zip**](https://github.com/HyperNoobzz/monster-battle-live/releases/latest/download/MonsterBattleLive-mac-arm64.zip) | [**MonsterBattleLive-mac-x64.zip**](https://github.com/HyperNoobzz/monster-battle-live/releases/latest/download/MonsterBattleLive-mac-x64.zip) |

These links always point to the newest version. All versions are on the [Releases page](https://github.com/HyperNoobzz/monster-battle-live/releases).

---

## 🇮🇩 Cara cepat

1. **Unduh** aplikasi di atas.
   - Windows: klik dua kali file `.exe`. Kalau muncul "Windows protected your PC", klik **More info**, lalu **Run anyway**.
   - Mac: klik dua kali file `.zip`, lalu seret **Monster Battle Live** ke **Applications**. Saat pertama dibuka, buka **System Settings → Privacy & Security** dan klik **Open Anyway**.
2. **Mulai LIVE** di TikTok LIVE Studio.
3. Di game, tekan **S** (atau menu **Game → Settings & Simulator**), ketik **username TikTok** kamu, lalu klik **Go live**. Pojok atas berubah jadi `LIVE @username`.
4. Tekan **S** lagi untuk menutup panel. Di LIVE Studio, tambahkan **Window Capture** dan pilih jendela **Monster Battle Live**.
5. Pastikan **audio komputer** ikut masuk ke live supaya lagu dari `!req` terdengar oleh penonton.

> ⚠️ **Hak cipta musik:** lagu komersial (rekaman asli) yang diputar di LIVE bisa membuat LIVE di-*mute*, diberi peringatan, atau dihentikan oleh TikTok. Akun baru dan akun kecil paling berisiko. Request lagu **aktif secara bawaan**; kalau akunmu masih baru, matikan dulu di ⚙ → **Allow !req song requests**, atau pastikan kamu boleh memutar lagu tersebut.

**Perintah untuk penonton:** `1` atau `2` untuk gabung tim · `A` atau `tendang` · `D` atau `tahan` (perisai) · `H` atau `pulih` (pulihkan HP) · `!req judul lagu` untuk request lagu.

**Semua tulisan di layar sudah berbahasa Indonesia** ("Ketik 1 = gabung RONALDO", "RONDE 2 · 1:12", "RONALDO MENANG!"). Mau bahasa Inggris? Buka ⚙ (tombol **S**) → **Language / Bahasa** → English. Penonton yang masuk disapa otomatis ("👋 Halo Rizky! Ketik 1 atau 2 untuk ikut main"), yang follow dapat pita "❤️ TERIMA KASIH SUDAH FOLLOW", dan penonton setia disambut lagi di live berikutnya ("🔥 Rizky (MVP ×4) kembali!").

---

## How viewers play

| Comment | Effect |
|---|---|
| `1` · `ronaldo` · `cr7` · `red` · `merah` | Join team **RONALDO** |
| `2` · `messi` · `lm10` · `blue` · `biru` | Join team **MESSI** |
| `A` · `attack` · `serang` · `tendang` · `tendangan` · `kick` | Kick the ball at the other player (see *Balance* below: a KO takes 11 hits with one player per team) |
| `D` · `defend` · `tahan` · `perisai` | Add a shield 🛡 to your player (0.8 × one comment hit, e.g. 7.3% of max HP in a 1 v 1; halved for each repeat by the same viewer within 10 s; at most 25%) |
| `H` · `heal` · `sembuh` · `pulih` · `pulihkan` | Restore 0.6 × one comment hit of your player's HP (5.5% of max HP in a 1 v 1) |
| `!req <song title>` | Request a song (also `!lagu`, `!song`, `!request`) |

- Viewers who attack, like or gift without joining are placed on the smaller team. Commenting `1` or `2` again switches teams.
- Each viewer can use a command once every 2 seconds (adjustable). Comments that arrive together become one team volley.
- Comment attacks land immediately, about 0.25 s after the comment reaches the game, even while gift animations are playing.
- Every **30** commands from a team charge a **⚡ POWER move** (10% of the enemy's max HP).
- Every **100 likes** per team = a free attack (3%). A **follow** = a free attack (6%), once per viewer per session. A **share** heals 4% (once per viewer per 30 s, at most 2 share heals waiting per team).
- Critical hits deal ×2. A knockout wins the round, crowns the team's top damage dealer as **👑 MVP**, and both players come back with a higher level next round.
- **🔥 COMEBACK:** a team more than 40 points of HP % behind the other deals ×1.5 damage (viewers' attacks only, not the CPU's).
- After the winner banner comes a **~5 s break** over the pitch: the round's top 3 damage dealers, the score and a *Ronde berikutnya 5…1* countdown. New viewers can join during it (the break names them).
- Nothing lands during a knockout or the break: comment attacks are ignored, attacks still in the air and gifts or likes sent meanwhile land at the start of the next round, and heals, shields and POWER wait.

### Balance, round clock and CPU

Built for small LIVEs (0–10 viewers): a round should end in about 60–90 seconds whatever the audience.

- **Everything is a share of max HP**, so every round plays the same; the level and HP number grow only for show (+25% per level). Each page load starts a new session at round 1, 0–0.
- **Hits to KO** are set at the start of each round from the viewers who did anything in the last 2 minutes: 11 comment hits for one active player on the bigger team, 13 more for each extra player, at most 120 (1 v 1 = 11, 2 v 2 = 24, 5 v 5 = 63). A crowd that arrives mid-round raises it. With each viewer commenting every 4–8 s (80% `A`, 10% `D`, 10% `H`), rounds took 65–103 s (1 viewer vs the CPU), 67–104 s (1 v 1), 71–95 s (2 v 2) and 69–89 s (5 v 5) in simulation; with `A` only, 50–80 s.
- **Round clock** in the scoreboard (`RONDE 2 · 1:12`, in English `ROUND 2 · 1:12`; 90 s by default). At 0 it shows **PERPANJANGAN** (OVERTIME) and all damage is ×2 until a knockout. It pauses while nobody is on a team.
- **🤖 CPU opponent:** after 10 s without a comment, gift, like, share or follow, the CPU plays both sides gently (a light hit every 2–4 s, sometimes a shield or a breather), so rounds still end every 2–3 minutes. If only one team has active viewers, the CPU plays the other team (about one hit every 3 s, never critical, never POWER) so a lone viewer has an opponent. When both teams have active viewers, the CPU stops. CPU lines are tagged 🤖 CPU and its damage never counts for MVP. Turn it off with **CPU opponent when quiet** in ⚙.

### Keeping viewers around

- **Greetings:** a viewer who enters the LIVE is greeted in the message bar ("👋 Halo Rizky! Ketik 1 atau 2 untuk ikut main"). At most one greeting every 4 s; people who arrive in between are greeted together ("👋 Halo Rizky, Ana +5!"). Greetings wait while battle lines are fresh, and after 6 s of waiting go to a small toast instead.
- **Regulars:** the game remembers viewers on this computer (name, MVPs, total damage, last seen; the 500 most recent; desktop app: in `game-data.json` in the app's data folder, web version: the browser's local storage, `mb_viewers`). A viewer who did damage in an earlier stream (last seen more than 30 minutes ago, so reloading the game mid-stream doesn't count) is welcomed back: "🔥 Rizky (MVP ×4) kembali!".
- **Follow:** a big pink ribbon "❤️ TERIMA KASIH SUDAH FOLLOW, Rizky!" with a jingle, plus the follow's free hit. Both only once per viewer per session: TikTok sometimes repeats follows, and TikFinity reports one follow twice (`social` and `follow`).
- **🏆 TOP HARI INI:** the session's top 3 damage dealers (with 👑 MVP counts) take turns with the *Cara lain* card every 10 s, in the same spot. The CPU is never listed.
- **Hype:** *COMBO ×12!* next to a player when its team keeps hitting (hits within 3 s of each other; the number grows); *⚠ HP KRITIS!* on an HP box under 20% (with a heartbeat when it is hit); *🎯 tinggal 1 hit lagi untuk KO!* when one more comment hit would finish the round; *🔥 COMEBACK* and *⚡ POWER SIAP* (power bar at 90%) next to the player; critical hits are announced for comment volleys too.
- **Idle lines** alternate the join call-to-action with concrete goals ("Tim RONALDO butuh 12 hit lagi!", "MESSI tertinggal — ayo comeback!") and tips.
- **Sounds** (all synthesized, no audio files; off with *Sound effects*): crowd roar on a knockout, goal horn on ULTRA gifts, referee whistle at round start, follow jingle, heartbeat at critical HP.

### Gifts

A gift makes the sender's player attack right away. Bigger gifts trigger bigger moves. What counts is the **total value of the gift event** (coins each × count), so a Rose ×20 streak hits like one 20-coin gift:

| Total coins | Move | Example |
|---|---|---|
| 1–4 coins | Quick hit | Rose |
| 5–29 coins | Special move | Finger Heart, Rose ×5 |
| 30–99 coins | Power move (screen shake) | Doughnut, Rose ×30 |
| 100+ coins | ULTIMATE (flash + shake) | Confetti |

Gift damage is a share of the other player's max HP, from the gift event's total coins: 1 coin 3%, 5 coins 8%, 30 coins 20%, 100+ coins 40% (in between, it scales smoothly; Rose ×20 = 20 coins ≈ 17%), at most 60% per gift. *Gift strength* in ⚙ multiplies it (default 1.0). The sender's name shows in gold with the gift's picture, count and total coins, and their damage counts toward MVP. Gift combos (for example Rose ×5) are counted once, when the combo ends.

The **Gifts** card shows each gift's picture, coins, effect and damage (for example `−40% HP`). The pictures are TikTok's own gift images: each one is learned the first time someone sends that gift, and remembered on that computer. Until then an emoji stands in (🌹 💗 🍩 🎉). Turn the card off with **Show gift guide on screen** in ⚙.

### Song requests (`!req`)

> ⚠️ **Copyright warning, especially for new accounts.** Song requests are **on by default**. Commercial recordings played on a TikTok LIVE can get the LIVE muted, a warning (strike) on the account, or the LIVE ended. New and small accounts are the most at risk. If your account is new, turn **Allow !req song requests** off in ⚙ until you know the songs are cleared for your LIVE.

The game searches YouTube for the title and plays **the audio only**. The **Now playing** strip shows the cover, title, who requested it, how many songs are queued and a progress bar; it is hidden while no song plays or waits.

- One request per viewer every 30 s, at most 2 waiting per viewer, 15 in the queue.
- Videos shorter than 30 s or longer than 10 min are skipped. If a video can't be played outside YouTube, or keeps buffering for 20 s, the next search result is tried.
- If YouTube's player can't be loaded, the game keeps retrying (2 s, 4 s, 8 s … up to 1 min) and plays the waiting songs once it loads.
- ⚙ panel: **Skip song**, **Pause / play**, **Clear queue**, **Music volume**, **Allow !req song requests**.
- The YouTube player runs hidden in the background. YouTube's terms ask for its player to be visible, so YouTube could stop playback in this mode at some point.

---

## Going live

### Built-in TikTok connection
Type your TikTok username in ⚙ and press **Go live**. The game connects to the LIVE of that account, whichever device the LIVE runs on. Viewers only see the game if the game window is what you broadcast (for example a Window Capture in TikTok LIVE Studio).

- The app remembers the username: next time it starts, it connects to that account by itself. Until it is connected, the hint is in the ⚙ panel and the window's title bar; the captured stage shows no "simulator" text.
- `WAITING FOR LIVE`: the account isn't live yet. The game checks every 10 seconds and connects by itself.
- Each attempt is limited to 25 seconds; the status line shows the attempt number and any error. An attempt that answers after that, or after **Stop**, is closed and ignored.
- `LIVE ENDED` stays on screen after a LIVE ends while the game keeps checking for the next one.

### Using TikFinity instead
If you run **TikFinity Desktop** on the same computer, open ⚙ and press **Use TikFinity**. The game reads TikFinity's local event feed (`ws://localhost:21213/`). The header shows `LIVE · TIKFINITY` once the first comment, like or gift arrives. Press **Stop using TikFinity** to switch back.

### Mac: "damaged" message
If macOS says the app "is damaged" (copies downloaded before v1.1.4), run this once in Terminal, then open the app again:
```
xattr -cr "/Applications/Monster Battle Live.app"
```

### Where the app keeps its data
Settings, the username, the viewer memory and the learned gift pictures are saved in `game-data.json` in the app's data folder (Windows: `%APPDATA%\Monster Battle Live`, Mac: `~/Library/Application Support/Monster Battle Live`), so nothing is lost when the app has to use another local port (it tries 8080, 8081, 8082, 8090 and 18080, then any free port). A damaged file is renamed to `game-data.json.corrupt-…` and the app starts with default settings.

### App window
The **Window** menu has *Always on top*, *Full screen* (F11) and sizes up to 1080×1920. Open the ⚙ panel with the **S** key or **Game → Settings & Simulator**; press **S** again to close it. The app has no ⚙ button, so nothing of the panel is captured once it is closed.

---

## Settings (⚙ panel)

| Setting | Default | What it does |
|---|---|---|
| RED / BLUE player name | RONALDO / MESSI | Names shown everywhere on screen |
| Base HP | 1000 | HP number in round 1 (+25% per level; for show only, since all damage is a % of max HP) |
| Gift strength | 1.0 | Multiplies gift damage (0.1–5) |
| Likes per free attack | 100 | |
| Commands per POWER move | 30 | |
| Comment cooldown (sec) | 2 | How often one viewer can use A / D / H |
| Round time (sec) | 90 | Round clock; OVERTIME (damage ×2) after it. 0 turns the clock off |
| CPU opponent when quiet | on | 🤖 CPU plays when the LIVE is quiet or one team has nobody active |
| Show gift guide on screen | on | The Gifts card |
| Show TikTok screen zones | off | Setup helper: marks where TikTok's own UI covers the stream on phones |
| Allow !req song requests | on | |
| Music volume | 60 | |
| Sound effects | on | |
| Language / Bahasa | Indonesia | Language of everything on the stage (Indonesian or English). The ⚙ panel itself stays in English |

The panel also has simulator buttons (fake viewers, comments, gifts, likes, song requests) to try everything without going live.

## Screen layout

The 9:16 screen (540×960 points, captured at 1080×1920) is laid out around TikTok's phone view, where TikTok draws its own UI over the stream and a phone shows the stream at about 0.72× of these points. Text is never smaller than 12 points in the pixel font or 14 points in the body font (13 for small secondary text).

| Area | Position (points) | What is there |
|---|---|---|
| Top | y 0–110 | Logo and connection status only; TikTok shows the host name and viewer count here |
| Scoreboard | y 118–158 | Team names, scores, round |
| Battle message | y 162–216 | What just happened, at most two lines |
| Pitch | y 222–552 | Both players with their HP boxes (team, level, fans active in the last 5 minutes, HP, ❤ likes and ⚡ power meters, top damage dealer; *⚠ HP KRITIS!* under 20%). A team with no fans shows *Ketik 1/2 · gabung* next to its player; once it has fans, that spot shows *COMBO*, *COMEBACK* and *POWER SIAP*. Big moments share one strip between the two HP boxes (y 342–381), one at a time, so they never cover an HP box: a follow gets a pink ribbon, a gift of 30+ coins a thank-you bar with the gift's picture (100+ coins: full-width gold ribbon); when many gifts wait, the oldest waiting bar becomes a small gold note so every gift is still thanked. After a knockout the banner, then the break (top 3, score, countdown) cover the pitch. Joins, shields, heals and small gifts appear as small notes on the right, just above RED's HP box. *⚡ HYPE* at the top shows when many actions are queued |
| Controls strip | y 556–588 | Comment **1** / **2** to join, **A** / **D** / **H** |
| Right column | x 372–534, y 596–860 | *Cara lain* (power, likes, share, songs), taking turns every 10 s with *TOP HARI INI* (session top 3), and the *Gift* card; TikTok leaves this area free |
| Lower left | y 596–650 | Compact *Now playing* strip, only while a song plays or is queued; TikTok's comments appear over this area |

Turn on **Show TikTok screen zones** in ⚙ to see the covered areas while setting up.

---

## Web version and bridge

`index.html` also runs in a browser.
1. **Simulator only:** open `index.html`, press **S** and use the buttons.
2. **With TikTok LIVE** (Node.js 18+):
   ```
   cd bridge
   npm install
   node bridge.js YOUR_TIKTOK_USERNAME
   ```
   Then open `http://localhost:8080/`. The bridge serves the game (and its `fonts/`) and relays comments, gifts, likes, shares and song searches. Song requests need this `http://localhost:8080/` address. Only the game page (opened from disk or from `localhost` / `127.0.0.1`) may connect to the bridge; other websites are refused.
3. In OBS or TikTok LIVE Studio, add a Browser Source with `http://localhost:8080/?clean` at 1080×1920 (`?clean` hides the ⚙ button; press **S** in the page to open the panel).

## Development

```
npm install
npm start            # run the desktop app
npm run dist:win     # Windows .exe in dist/
npm run dist:mac     # macOS .app in dist/ (on a Mac)
```

| Path | What it is |
|---|---|
| `index.html` | The whole game: layout, characters (drawn in code), battle logic, gift guide, song player, simulator |
| `fonts/` | Press Start 2P and Nunito (Latin + Latin Extended, woff2) with their SIL Open Font License files; the game needs no font download. The web version must keep `fonts/` next to `index.html` |
| `bridge/bridge.js` | Local server: serves the game over HTTP, connects to TikTok LIVE, searches YouTube |
| `desktop/` | Electron app (window, menu, preload) |
| `.github/workflows/build-apps.yml` | Builds the Windows and Mac apps and publishes a release on every push to `main` |
| `tools/playtest-bot.js` | Playtest bot (see below) |

### Playtest bot

A simulated LIVE audience (lurkers, attackers, spammers, gifters, song requesters, hostile input…) plays the real game through the bridge in headless Chromium and checks invariants: HP and score consistency, fan counts, attack reaction time, stuck rounds and banners, song queue progress, XSS, memory. It needs Playwright with Chromium (not an app dependency):

```
NODE_PATH="$(npm root -g)" npm run playtest -- --seed 42     # 3 minutes; --fast for 1 minute
```

The report goes to `playtest-report/<timestamp>/report.md`; the exit code is 1 if anything broke. Options and the list of checks: [tools/README.md](tools/README.md).

## Notes

- **Characters:** original chibi drawings made in code, with no photos, club crests or brand logos. The names refer to real people. If TikTok ever flags that, change them in ⚙.
- **Music copyright:** song requests are on by default, and commercial songs played on a TikTok LIVE can get the LIVE muted, a warning on the account, or the LIVE ended; new accounts are the most at risk. Turn **Allow !req song requests** off in ⚙ on a new account, or as soon as TikTok warns you.
- **TikTok connection:** uses the unofficial [TikTok-Live-Connector](https://github.com/zerodytrash/TikTok-Live-Connector) library, which signs requests through the Euler Stream service. TikTok can change things that break it; TikFinity is the fallback.
