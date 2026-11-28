# Color Trail

A 3D web game: your ball rolls down a curvy road three lanes wide. Rows of colored balls come at you at a steady beat. Steer into the ball that matches **your** color. Every 15 balls you roll over a color pad and get a new color, so the target keeps changing.

Works in any modern browser: Mac, iPhone and iPad, with keyboard, mouse, touch or an Xbox controller. You pick where you're playing on the start screen.

**Play it:** https://slycann.github.io/color-trail-game/ (works offline after the first visit).

## Run it

```bash
npm install
npm run dev        # http://localhost:5174
```

To try it on an iPhone or iPad on the same Wi-Fi, open the "Network" address Vite prints (e.g. `http://192.168.x.x:5174`).

## Check it

```bash
npm test           # unit tests: row planner, scoring/lives/power-ups, controller mapping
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
- `src/ui/` covers the menus, HUD and banners.
- `src/audio/sfx.ts` makes the sound effects in the browser, with no audio files.
- `public/` holds the web-app manifest, the offline service worker and icons (`npm run icons` re-renders the PNGs from `icon.svg`).

## Publishing

`.github/workflows/deploy.yml` tests, builds and publishes to GitHub Pages on every push to `main`. In the repo's settings, Pages must be set to "GitHub Actions".

Once it's live:

- **Mac, Safari:** File → Add to Dock.
- **Mac, Chrome:** use the install icon in the address bar.
- **iPhone / iPad, Safari:** Share → Add to Home Screen.

It works offline after the first visit.
