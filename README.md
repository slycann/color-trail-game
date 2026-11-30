# Color Trail

A 3D web game: your ball rolls down a curvy road three lanes wide. Rows of colored balls come at you at a steady beat. Steer into the ball that matches **your** color. Every 15 balls you roll over a color pad and get a new color, so the target keeps changing.

Works in any modern browser: Mac, iPhone and iPad, with keyboard, mouse, touch or an Xbox controller. You pick where you're playing on the start screen.

**Play it:** https://slycann.github.io/color-trail-game/ (works offline after the first visit).

Two modes: **Easy** (the classic game) and **Hard** (faster after every ball you hit). Each has a **global leaderboard**: make its top 10 and you enter your 3-letter initials.

## Run it

```bash
npm install
npm run dev        # http://localhost:5174
```

To try it on an iPhone or iPad on the same Wi-Fi, open the "Network" address Vite prints (e.g. `http://192.168.x.x:5174`).

## Check it

```bash
npm test           # unit tests: row planner, scoring/lives/power-ups, controller mapping, leaderboard checks
npm run build      # typecheck + production build into dist/
```

## Controls

| Where | Move | Jump | Start / Pause |
|---|---|---|---|
| Keyboard | ← → (or A / D), one lane per press | ↑, W or Space | Space or Enter, Esc or P |
| Mouse | Ball follows the pointer (middle of the screen, split in thirds) | Click | Click Play, Esc |
| iPhone / iPad | Tap left or right half; dragging sideways keeps moving | Jump button (shows while you have jumps) | Tap Play, ⏸ button |
| Xbox controller | D-pad, left-stick flick or LB / RB | A, Y or D-pad up | A, Menu button (B = back) |

The keyboard and a connected controller always work, whatever mode you picked.

## Gameplay

- **Easy or Hard:** after Play, a popup asks which mode (the last one you played is picked first; ← → or the D-pad to choose, Enter or A to start, or tap/click one). "Play again" and "Restart" replay the same mode.
  - Easy is the classic game.
  - Hard adds 0.25 m/s for every ball you hit, on top of the normal ramp, up to 34 m/s. A wrong ball, even one a Shield blocks, drops you back to normal speed (what Easy would be going at that point). The HUD shows how much faster than normal you are ("🔥 Hard · +42% speed"). Power-up rows and jumps keep your speed but don't add to it. Settings are in `CONFIG.hard`.
- 3 lives. A wrong color costs one, and a match scores 10 × combo (x2 at 10 in a row, x3 at 25, x4 at 50).
- Rows are 10 m apart. The ball starts at about 10 m/s (roughly one row a second) and speeds up gradually toward 28 m/s. A new level comes every 50 rows. A 4th color arrives at row 40 and a 5th at row 100.
- Every row has exactly one ball of your color.
- **Color pads:** your color only changes when you roll over one. A pad is a glowing strip across all three lanes, under an arch. One comes after every 15 balls, with a short empty stretch before and after it. The color chip at the top shows what's coming ("Red → Green").
- The road rolls over hills and dips as it curves.
- **Power-ups** stand in about 1 row in 6 or 7, in place of a wrong-color ball, so you choose between your color and the power-up. Rolling over one is safe and keeps your combo, but that row scores no points. They're shown on the start screen:
  - Rainbow: any color counts for the next 5 rows
  - Shield: blocks your next wrong ball (you keep your heart and your combo)
  - Slow-mo: the road slows down by 40% for 5 seconds
  - Heart: gives back a lost heart (max 3), or +50 points if you're full
  - Jump: 3 jumps (hold up to 5). A jump hops over the next row: safe, keeps your combo, no points.
  - Jackpot: a ball in a gold ring with "10×" over it. For the next ball only, your color becomes the one it shows. Hit it for 10× points; your own color counts as wrong for that one ball. Then your color comes back.
  - Turbo: 30% faster for 6 seconds, and matches score double
  - Magnet: for 6 rows, the ball of your color rolls into your lane (a power-up in your lane stays put, so you can still choose it)

- **Leaderboard:** Easy and Hard have separate boards. If your score makes that mode's top 10, the game-over screen asks for your initials. Type them on a keyboard (Enter saves, Esc skips), use ▲ ▼ with the mouse, tap a letter on a phone to bring up the keyboard, or on a controller use the D-pad (up/down change the letter, left/right move) and A to save. The game remembers your initials for next time. The board is on the start screen and after every game, with Easy / Hard tabs (← → or the D-pad switches).

Every number lives in `src/config.ts` for tuning: speeds, spacing, odds, curves and camera.

## Where things live

- `src/game/rows.ts` plans each row, color pad and power-up. It guarantees exactly one ball you can match, and it's pure logic, so it's tested.
- `src/game/rules.ts` handles scoring, lives, combo, power-up timers and the speed ramp. Also pure and tested.
- `src/game/session.ts` is the main loop: spawning rows, handling hits, phases (menu → countdown → playing ⇄ paused → game over).
- `src/world/` holds the 3D side:
  - the road path and meshes (`track.ts`)
  - renderer, sky, fog, scenery and chase camera (`scene.ts`)
  - balls, color pads, power-ups and particles (`actors.ts`)
- `src/input/` has the four control schemes. The controller reader is pure and tested.
- `src/ui/` covers the menus, HUD, banners, initials entry and leaderboard screen.
- `src/leaderboard.ts` talks to the leaderboard server, and `src/telemetry.ts` sends the anonymous play stats. `leaderboard/` is that server (see below).
- `src/audio/sfx.ts` makes the sound effects in the browser, with no audio files.
- `public/` holds the web-app manifest, the offline service worker and icons (`npm run icons` re-renders the PNGs from `icon.svg`).

## Publishing

`.github/workflows/deploy.yml` tests, builds and publishes to GitHub Pages on every push to `main`. In the repo's settings, Pages must be set to "GitHub Actions".

Once it's live:

- **Mac, Safari:** File → Add to Dock.
- **Mac, Chrome:** use the install icon in the address bar.
- **iPhone / iPad, Safari:** Share → Add to Home Screen.

It works offline after the first visit.

## Server: leaderboard and play stats

The scores and play stats live in a small server on Cloudflare (free plan): a Worker in `leaderboard/src/index.ts` with a D1 (SQLite) database. The live address is in `src/leaderboard.ts` (`LIVE_URL`).

### Leaderboard


- `GET /scores?difficulty=easy|hard` returns that board's top 10. `POST /scores` saves `{initials, difficulty, score, rows, bestCombo, seconds}` and returns its rank on that board. A missing difficulty means Easy, so older copies of the game keep working.
- Only the live game's site (`ALLOWED_ORIGIN` in `leaderboard/wrangler.toml`) and local dev addresses may use it from a browser.
- Each network can save 8 scores per 10 minutes. IP addresses are never stored, only a daily hash.
- Initials must be three letters A to Z, and a short list of rude words is refused (`leaderboard/src/validate.ts`, shared with the game so it can warn while you type).
- Scores the game couldn't produce (too many points per row, too many rows per second: 4 in Easy, 5 in Hard) are refused. The game runs on the player's device, so a determined cheater could still fake a score. If one shows up, delete it (below).

### Play stats dashboard

The game sends anonymous stats to `POST /events` (`src/telemetry.ts`, checked by `leaderboard/src/events.ts`):

- **When the game opens:** device type (phone, tablet, computer), browser, OS, whether it's the installed app, the site that linked to it (domain only), load time and whether 3D works. The server adds the country from Cloudflare.
- **When a run ends** (lost, quit, restarted or page closed): mode, controls, score, rows, best combo, seconds, top speed, average frame rate, power-ups taken, Jackpots hit, jumps used, and whether it made a top 10.
- **JavaScript errors** from the game's own code (up to 5 per visit).

No names, IP addresses, cookies or lasting IDs are stored. Players are told apart within a day by a hash of IP, browser and date, so "players" means one device per day. Nothing is sent when the browser has Global Privacy Control or Do Not Track on, from automated browsers, or from `npm run dev` (unless it points at a local server). Rows older than 180 days are deleted every night (a cron trigger in `wrangler.toml`).

**The dashboard** is at `<server address>/stats`: players and runs per day, Easy vs Hard, controls, devices, browsers, OS, countries, referrers, score spread, run length, how runs end, Hard top speed, power-ups, frame rate by device and errors, for the last 7, 30 or 90 days. It asks for a password, which the server keeps as a secret named `STATS_KEY` (at least 4 characters). After 10 wrong passwords from one place in an hour, sign-ins from there are refused until the hour is up, so a short password can't be found by trying them all. Set or change it yourself (it prompts without showing what you type):

```bash
cd leaderboard && npx wrangler secret put STATS_KEY
```

For local testing, put `STATS_KEY=...` in `leaderboard/.dev.vars` (git-ignored).

### Running and deploying

**Run it locally** (no Cloudflare account needed):

```bash
cd leaderboard && npm install && npm run db:migrate:local && npm run dev    # http://127.0.0.1:8787
```

Then start the game against it from the project folder:

```bash
VITE_LEADERBOARD_URL=http://127.0.0.1:8787 npm run dev
```

**Database changes** are SQL files in `leaderboard/migrations/`, applied in order. Wrangler remembers which ones each database already has:

```bash
cd leaderboard && npm run db:migrate:remote
```

**Deploy changes to the server.** Wrangler signs in with an API token saved in `leaderboard/.env` (`CLOUDFLARE_API_TOKEN=...`). Git ignores that file; never commit it.

```bash
cd leaderboard && npm run deploy
```

**See or remove entries** in the live database:

```bash
cd leaderboard && npx wrangler d1 execute color-trail-scores --remote --command "SELECT id, initials, score, rows_passed, created_at FROM scores ORDER BY score DESC LIMIT 20"
```

```bash
cd leaderboard && npx wrangler d1 execute color-trail-scores --remote --command "DELETE FROM scores WHERE id = 123"
```
