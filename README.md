# tetetennis

A browser 3D tennis game. One-set match, you vs the CPU or another person, with physically-based
ball flight (drag + Magnus effect) on a fixed hard court, with walls behind the
players that the ball comes back from.

The game is split into two layers:

- **Game-logic layer — [MoonBit](https://www.moonbitlang.com/)**, compiled to a
  JavaScript ES module (`moon build --target js`). It owns all state and the
  simulation (ball flight, bounce, shot solver, contact/serve models, scoring,
  CPU AI, the point/rally/menu state machines) and is unit-tested with
  `moon test`. Lives under `logic/`.
- **Render/sound layer — JavaScript + Three.js**, bundled by Vite. It handles
  rendering, Web Audio, the DOM HUD/menus, touch/keyboard input and the PWA
  shell, exposing a flat API the logic layer drives via FFI. Lives under `src/`.

The previous all-JavaScript implementation (the codebase before the MoonBit
refactoring) is preserved on the **`old_master0613`** branch for reference; the
refactor itself is documented in `design_docs/refactor-moonbit-layers.md`.

## Run

```bash
npm install
npm run dev      # open the printed URL
```

## Install (PWA)

The game is an installable Progressive Web App: open the deployed site and
use your browser's **Install** / **Add to Home Screen** action to run it
full-screen, landscape, with its own icon. After the first online visit a
service worker caches the app, so it **plays fully offline** (all graphics
are procedural and the audio is synthesized around one bundled racket hit, so there are
no extra downloads).

The app icons are drawn procedurally, not stored as art; the generated PNGs and
manifest icons live in `public/` (the generator script lives on the
`old_master0613` branch).

## Game modes

The home screen offers these modes:

- **Match** — a scored singles set against the CPU. Choose the difficulty, the
  CPU's playing style, set length, assist level and the **hand you play with** (right by
  default, or left; also in practice), then start. All of it is kept for next time. The style changes what
  the CPU decides, not how well it runs or hits:
  - **Baseliner** trades strokes from the baseline and never comes in by choice.
  - **All-Rounder** (default) comes to the net when it sees a chance.
  - **Serve & Volley** hits its first serve flat and dashes to the net behind it.
- **Practice** — the CPU acts as a ball machine: it feeds you balls on your terms and
  **no points are counted**, so you can groove a return. You choose whether it
  feeds a **stroke or a serve**, the **shot type**
  (strokes: flat / topspin / slice / lob / drop; serves: flat / slice / kick), and — for
  stroke feeds — the **depth** (shallow forecourt / deep backcourt / random). Feeds vary
  side-to-side so you have to move. Esc → Quit returns to the home screen. See
  [`design/practice-mode/practice-mode.md`](design/practice-mode/practice-mode.md).
- **Online** — a match against another person. One of you chooses **Make a code** and tells the code to the other, who
  chooses **Enter a code**. The match begins at once. It is only there if the site was built for it, see
  [Online matches](#online-matches).

## How to play

### Keyboard

| Action | Keys |
|---|---|
| Move | Arrow keys — you strafe facing forward; diagonals combine (e.g. up+left). You start and stop at once |
| Stroke | Press Z/J (flat), X/K (topspin), C/L (slice), V (drop), S (lob) to hit — **no charge needed for a solid shot**. **Hold** to charge for extra pace (a bonus on top), and release in the sweet spot for a **Perfect Hit**. Longer charge = more power with no downside |
| Dive | Press a stroke **while running** at a ball that is out of reach, at any moment of the last half second. A ball that an ordinary stroke gets is hit as usual |
| Serve | Space to toss, then Z/X/C (flat / kick / slice) when the **power meter** is in the green band; overpowering it is fast but wild |
| Aim | hold a direction **at the moment you release** — works for strokes and serves (left/right = sides, up = deep, down = short) |
| Camera | **B** goes round three views: **court** (behind and above you, like television; default), **high** (bird's-eye) and **eye level**. The choice is remembered |
| Help | **H** shows or hides the key guide |
| Pause | Esc opens a Resume/Quit pause menu (P or Esc resumes) |
| Menus | Arrows + Enter, Esc = back |

### Gamepad

Any standard pad works in the browser as soon as you press a button on it:

| Action | Pad |
|---|---|
| Move and aim | Left stick (push a little to walk) or the cross |
| Strokes | Hold and release **A** flat, **B** topspin, **X** slice, **Y** lob, **RB** drop |
| Serve | A, B or X to toss, and again when the power meter is in the green band |
| View / pause | Back / Start |
| Menus | Cross or stick to choose, A or Start to go on; Y on the results for a rematch |

### Touch / on-screen controls

The game is playable on phones and tablets (hold the device in landscape
with both hands):

- Menus: tap an option row or a button to select it.
- On the court, an on-screen pad appears:
  - **Left thumb** — analog stick (bottom-left): drag to move; it works like a
    console thumbstick — push further to move faster, and the knob springs back
    to centre when you let go. Hold a direction while swinging to aim.
  - **Right thumb** — one **SHOT** button (bottom-right): it tosses and serves,
    and hits your strokes during a rally. **Hold** it to charge and **release** to
    hit. Pick the shot above it (LOB / DROP / FLAT / TOP / SLICE); a dot marks the suggested one,
    and LOB and DROP are used once and then go back to the shot before.
  - **Top-right**: `🎥` changes the camera view (same as the **B** key),
    `⌨` / `🎮` toggles the on-screen controls on/off (the choice is
    remembered), `✕` quits to the menu.

### Reading the screen

- The camera sits behind and above your player, facing the court. You wear green, the CPU red.
- The first match of a visit opens with a short look round the stadium; any key or tap skips it.
- Big points are replayed in slow motion. This can be turned off in the settings (⚙).
- **Yellow ring** — where the incoming ball will land.
- **Trajectory dots** — the incoming ball's predicted path from just before
  the bounce: yellow dots down to the bounce, cyan dots for the arc after
  it, so you can read where the ball is going before it gets there. The
  **big orange dot** marks the waist-height point of the arc — the ideal
  place to meet the ball.
- **Cyan ring + arrow** — where to stand for a clean contact: the ring marks
  the spot on the court, the on-screen arrow points the way (it turns into a
  green ◎ when you are on the spot).
- **Charge bar** — while you hold a stroke, a bar fills smoothly; longer charge =
  more power with no downside. Release in the sweet spot for a Perfect Hit.
- **Hit effect** — a burst at the ball when you hit it. Red and yellow mean a good shot
  (clean hitting point, long charge), blue a poor one.
- **Serve power meter** (during your serve) — a horizontal meter oscillates;
  hit when it is in the green band for a fast, accurate serve. Overpowering it
  serves harder but sprays.
- **Contact note** — after your stroke the top line shows the shot and its pace, and under it
  what cost you most: `EARLY`, `LATE`, `STRETCHED`, `HIGH`, `LOW`, `FAST BALL`, `FRAME` or
  `HELD TOO LONG`. A swing at nothing shows `MISS` with the reason.
- **Dashed ring** (with a short rising sound) — however well you run, you will not get to this ball, but a **dive** will:
  press a stroke while it shows. You take the last steps and dive by yourself. What comes back is a floating
  slice (or a lob, with LOB chosen), and then you lie on the ground for a good second. The CPU dives by the same rules.
- **Between points** — a shot key, Enter or SHOT goes on to the next point, and skips a replay.
- **Open-court highlight** — a translucent patch marks the side the CPU has
  vacated; aim there for a winner.

- Shot quality depends on your position: the ideal contact is the ball at
  **waist height, an arm-plus-racket length to your side** (forehand or
  backhand). Stretching for it or getting jammed against the body produces
  weak, short, error-prone balls.
- A **blue circle** on the court shows your horizontal reach area. It turns
  **pink** and a subtle rising tone plays when the incoming ball enters your
  striking range — a quick cue that it's time to swing.
- Near the net a **reach sphere** also surrounds your player, in the same colours.
  With the flat shot chosen it grows by the extra reach of a **smash** while a ball you can smash is up.
  If it was well above, it was a good lob; otherwise the swing was early or late.
- Near the net, any stroke that takes the ball **before it bounces** is a volley,
  whichever shot key is held. It carries backspin, flies straight and stays low after
  the bounce, so it is awkward to hit back.
- A **slice** reaches a little further than the circle and forgives a poor hitting point:
  use it to get back a ball you could not drive.
- Serve power/accuracy depends on locking the power meter in the green band.

## Shot types

- **Flat** — clearly the fastest ball, on a low line with a skidding bounce, and
  the most forgiving of an off-centre hit. A low or forward contact is rolled over
  the net with a little topspin and less pace instead of sailing long.
- **Topspin** — slower off the racket but arcs high over the net and dips
  sharply (Magnus effect: the same launch without spin would fly ~2.8 m
  deeper), then kicks up off the bounce.
- **Slice** — clearly slower floater whose backspin carries it on a
  straighter, stretched line (~3.1 m deeper than the same launch without
  spin); it stays low and robs the bounce of pace, especially on grass.
- **Drop** — the slowest stroke: a backspin touch that floats just over the net
  and dies short, to pull a baseline-hugging opponent forward.
- **Lob** — over the head of an opponent at the net, or to win time. A clean one goes
  up about 4.4 m, and the longer you charge the higher and deeper it goes (about 7 m at
  full charge). Badly timed, it comes up low and short, where it can be put away. When
  you're stretched out of position any other stroke but a slice turns into a defensive
  lob by itself. Against a net-rusher the CPU lobs too.

Holding a stroke **charges** it (more power, plus shot-specific extras: topspin
gains a sharp short-angle attack, slice digs deeper). A **Perfect Hit** (release
in the sweet spot) adds a little speed, spin and accuracy. Fast incoming balls
can **jam** a full swing into a weak sitter — block them with slice or charge
early — while a clean flat/slice **counters** the pace back faster.

Ball pace is globally scaled (`pace` in `logic/physics/constants.mbt`, 0.64) to
80 % of the original speed — rallies leave plenty of time to position.

Serves: **flat** is the cannonball; **kick** clears the net high and dives
into the box (the safe second serve); **slice** bends to a right-hander's left (a
left-hander's right) in the air and breaks further the same way off the bounce, staying
low. Each has a motion of its own. The CPU serves like a player: mostly flat first
serves mixed with slice and the odd kick, safer kicks and slices on the second.

## Online matches

The two browsers meet through [Convex](https://www.convex.dev/) and then talk to each other directly (WebRTC). Where that is
not possible, the match goes through Convex. How it works: [`design_docs/online-match.md`](design_docs/online-match.md).

To switch it on for the site on GitHub Pages:

1. Make an account and a project on [dashboard.convex.dev](https://dashboard.convex.dev). The free plan is enough.
2. Open the project's **production** deployment, go to its settings, and under **Deploy keys** choose **Generate a deploy key**
   (permission `deployment:deploy`).
3. On GitHub, under **Settings → Secrets and variables → Actions**, make a repository secret `CONVEX_DEPLOY_KEY` with that key. It
   is a password: put it nowhere else.
4. Run the workflow **Deploy to GitHub Pages**. It sends the functions in `convex/` to Convex and builds the site with the address of the deployment.

Without the secret the site is built as before, without the online mode. To try it on your own computer, run `npx convex dev` once: it asks for the
project and writes `VITE_CONVEX_URL` to `.env.local`, which `npm run dev` reads.

`npm run online:check` plays matches between two copies of the game over a simulated network and compares both sides.

## Court

Matches now play on a fixed **hard court**. Bounces are physical: vertical
restitution plus a Coulomb friction impulse. The restitution is anchored to the
ITF ball test (a 2.54 m drop on hard court rebounds ~1.35-1.47 m) and — because
a tennis ball is not rigid — falls with impact speed, so hard-hit balls rebound
proportionally lower. Flat and slice balls lose horizontal speed at the bounce,
and a heavily overspun topspin ball can even kick forward — all verified by
`moon test` (the physics checks are ported into `logic/physics`).

The umpire, the ball kids and the benches (`src/court/officials.js`) are part of the same picture as the
spectators and have no effect on play. The court, net, ball and spectators are generated in code too (`src/court/`,
`src/entities/ball.js`), with no model or picture files. The net's top edge follows the
height the physics uses. To keep it cheap, everything that can share a draw call does, the
spectators move in the vertex shader, and only those near the camera are detailed.
If frames still take too long, the game lowers its resolution and simplifies the
spectators by itself; **Detail** in the settings (Auto / High / Low) overrides that.

## Player Model

Both sides use the same all-round player tuning. The gameplay parameters are the
existing balanced stat line previously used for the ACE character, but that
proper name is no longer surfaced in the UI.

The visible player is a human figure built offline: `scripts/figure/build.py` takes the
CC0 base mesh of MakeHuman, gives it the limb lengths of the reach / serve-contact
parameters, hangs a shirt and shorts on it with a small cloth simulation, and writes
`figure.bin` and `skin.webp` (sources and licence: `src/entities/player/CREDIT.md`).
The game moves it in code (no motion files): `src/entities/player/` blends
hand-authored strokes on a phase axis whose 1 is the hit, and solves arms and
legs so the strings meet the ball the logic hits and planted feet stay put. It is
purely cosmetic and never read back by the logic. Build the figure again after a change of
`metrics.js` or of the bind pose; `design_docs/realistic-visuals.md` explains how. `npm run motion:check` runs
every stroke headless and checks contact, foot sliding and joint limits.

## Difficulty

Pick **Easy / Normal / Hard** on the setup screen. Difficulty changes only the
CPU's brain — reaction time, read accuracy, swing timing, serve toss quality, how often it dives, a
touch of foot speed and, above all, how it thinks — never the player model stats.
Easy hits down the middle, misjudges some balls and tightens up on big points.
Normal plays combinations now and then and starts to notice your weaker side.
Hard builds points, goes for the wing that fails you, covers your favourite
reply and follows good approaches to the net.

## Development

Requires the [MoonBit toolchain](https://www.moonbitlang.com/download)
(`moon`) on your `PATH` in addition to Node.

```bash
moon test               # logic-layer tests on the native backend (fast)
moon test --target js   # same tests on the JS backend (bit-exact physics parity)
moon build --target js --release   # compile the logic layer to JS

npm run dev             # dev server (the `predev` hook compiles the logic first)
npm run build           # production build (the `prebuild` hook compiles the logic)
npm run preview         # preview the production build
```

The build is **hybrid**: `moon` compiles the MoonBit logic to
`_build/js/release/build/logic/game/game.js` (an ES module), and Vite bundles
the web app importing it. The `predev`/`prebuild` npm hooks run `moon build`
automatically, so `npm run dev` / `npm run build` are all you normally need.

CI (`.github/workflows/test.yml`) installs MoonBit, runs `moon test` on both
backends, then `moon build` + the Vite build.

All graphics are procedural. Sound effects are synthesized (`src/sound/synth.js`)
around one bundled racket hit; `npm run sound:check` renders and checks them, and
`node scripts/sound-check.mjs --wav DIR` writes them out to listen to. With headphones
they come from their place around the player (`src/sound/space.js`), through the ears of
the MIT KEMAR dummy head (Gardner and Martin, 1994; see `src/sound/CREDIT.md`).
