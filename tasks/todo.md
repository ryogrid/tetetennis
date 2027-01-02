# 3D Tennis Game — Todo

Plan: /home/ryo/.claude/plans/3d-1-mighty-ember.md

- [x] M0 Scaffold: package.json, index.html, main.js loop, lit scene
- [x] M1 Court + ball physics (flight/bounce/net) + shadow blob + landing ring + chase camera
- [x] M2 Human player: rig, movement, swing/contact quality/aim, shot solver, hit+bounce SFX
- [x] M3 CPU AI: interception + utility shot picker
- [x] M4 Rules: match.js scoring + vitest, serve/faults/lets, point state machine, HUD
- [x] M5 Menus: char select (player & opponent), surface select, 5 characters wired in
- [x] M6 Polish: crowd/call SFX, serve speed toast, stands/fog, results screen, tuning
- [x] Verify: npm test, npm run build, headless physics sanity script, browser e2e

## Review

Implemented per plan with these notable deviations/findings:

1. **Spin-serve lateral drift** (found by `scripts/rally-check.mjs`): the 2D
   shot solver cannot see vertical-axis (side) spin, so kick/slice serves
   drifted out of the box (2nd-serve in-rate 57–73%). Fixed with a one-pass
   correction in `src/game/serve.js`: simulate the 3D landing once, shift the
   aim by the observed drift, re-solve. In-rates rose to 80–96%.
2. **Grass restitution** tuned 0.70 → 0.66 so slices stay below 0.7 m apex
   (plan's "felt difference" goal).
3. **Error model** strengthened (σx 0.25→0.30, σz 0.45→0.55, mishit threshold
   q<0.3) after rally-check showed stretched shots were 95% in.
4. **Camera** needed two iterations (verified via Playwright screenshots) so
   the near player is fully framed; final: rally cam y=6.8 z=+7.5 looking at
   (ball.x·0.3, 0.2, 3.0), serve cam y=3.2 z=+4.2.
5. Test infra beyond plan: `scripts/rally-check.mjs` (gameplay in-rates) and
   `scripts/e2e-check.mjs` + helpers (Playwright browser smoke: menus → match
   → points scored → scoreboard → Esc; match-end → results screen).

Verification status: vitest 8/8 pass, physics checks all pass, rally checks
all pass, e2e smoke passes with zero page errors, `vite build` clean.

## Touch controls (2nd task)

- [x] input.js: setVirtualKey + pointerdown counts as first input (audio)
- [x] ui.js: touch overlay (8-way slideable D-pad left, FLAT/TOP/SLICE arc +
      SERVE right, toggle + quit top-right), localStorage persistence,
      default ON for coarse pointers, menu tap delegation
- [x] game.js: menu confirm logic extracted, shared by keyboard and tap
- [x] index.html: viewport/touch hardening (no zoom, no callout)
- [x] README.md: touch controls section
- [x] Verify: scripts/touch-check.mjs (12 checks, mobile emulation) +
      keyboard e2e regression + vitest + build all pass

Lesson applied: synthetic pointer events lack active pointers, so
setPointerCapture must be try/catch-wrapped (also more robust on quirky
browsers).

## FPV + realism update (3rd task)

Plan: /home/ryo/.claude/plans/3d-1-mighty-ember.md

- [x] camera.js: first-person view from the player's eyes (serve = fixed
      forward, rally = clamped ball tracking); main.js FOV 55→70; hide own rig
- [x] ui.js + game.js: toss-height gauge during the human serve
- [x] physics tuning: surface ey/mu, stroke/serve quality scaling, shot-type
      contrast; extended physics-check assertions
- [x] ball.js: VISUAL_R 0.075 → 0.05
- [x] sweet-spot "stand here" marker via predictHitPoint
- [x] serve aim: continuous lateral + depth from D-pad at the hit instant
- [x] Verify: vitest, physcheck, rally-check, fpv-check, e2e, touch, build
- [x] README.md update

### Review

- FPV implemented as planned; one addition beyond the plan: a screen-space
  **move hint arrow** (`#movehint`, driven from frameUpdate via g.sweetPos).
  Screenshots showed the floor sweet-spot decal often sits BEHIND the FPV
  camera (deep balls are met behind the baseline), so a court decal alone is
  invisible exactly when needed.
- fpv-check lesson: serve-direction A/B must be compared within the same
  court side — courtSide alternates per point exactly like a naive left/right
  alternation, so world-frame vel.x means cancel out. The check now picks the
  missing direction for whichever side comes up.
- Physics targets landed: flat-drive retention grass 0.80 / hard 0.67 /
  clay 0.63, bounce apex clay 0.98 > hard 0.86 > grass 0.59; stretched
  contact (q=0.45) is 16% slower and ~0.7 m shorter than clean (q=0.91).

## Smarter CPU + difficulty levels (4th task)

Plan: /home/ryo/.claude/plans/3d-1-mighty-ember.md

- [x] physics/ball.js: sampleHitPoints (candidate contacts between bounces)
- [x] ai.js: reachability-aware interception, periodic re-prediction with
      shrinking error, whiff retry, reaction delay, DIFFICULTIES table
- [x] entities/player.js: optional speedMul; game.js passes it for the CPU
- [x] ui.js + game.js: difficulty select screen (easy/normal/hard)
- [x] scripts/ai-check.mjs: headless CPU return-rate harness
- [x] update e2e/touch/fpv scripts for the extra menu step
- [x] Verify: vitest, physcheck, rally, ai-check, e2e, touch, fpv, build
- [x] README.md update

### Review

- The decisive "棒立ち" bug found by the new harness: any trajectory re-read
  AFTER the ball's first bounce made `predictLanding` return the (always
  out-of-court) SECOND bounce, so `landingOut` flipped true and the CPU
  "let it go". Fixed by passing `bounced: g.rally.bounces > 0` through ctx;
  out-ball judgment now only applies pre-bounce, and `sampleHitPoints` starts
  sampling immediately when already bounced. Contact rates went 33–42% →
  93–100% (mixed balls).
- ai-check results: mixed contact easy/normal/hard = 93/99/100%;
  corner-pressing returnIn = 62/98/97% — easy is beatable, hard is relentless.
  Hard's returnIn can sit ~1-3 pts under normal under pressure because its
  lower choiceNoise picks riskier corner targets — intended personality, so
  the ordering assertion uses contact rate.
- In-browser: CPU on hard returned 6/6 human serves (was: mostly aces).

## Shot contrast + strafe camera + movement physics (5th task)

Plan: /home/ryo/.claude/plans/3d-1-mighty-ember.md

- [x] shots.js/constants.js: distinct flat/topspin/slice regimes
      (speed, spin, theta band, depth) + physics-check contrast assertions
- [x] ball.js PREDICT_DT 1/240→1/120, shotSolver bisection 14→11
- [x] camera.js: eye-relative look targets (no yaw while strafing)
- [x] player.js: constant-force accel/brake movement; runAccel retune
- [x] ai.js: kinematic arrival estimate; ai-check movement mirror
- [x] e2e-check: velocity ramp + diagonal movement assertions
- [x] Verify all suites + build; README update

### Review

- Final type regimes (POW≈72, q=1, hard court): flat 21.2 m/s arrival /
  1.55 m arc / 0.68 m bounce; topspin 17.7 / 2.21 / 1.16 (kick); slice
  15.3 / low / 0.64 and only 10.8 m/s through the bounce. Slice needed two
  iterations: speedMul 0.55 + theta≤18 made it a moonball that bounced as
  high as topspin — flatter band (1–10°) + 0.62 speed + 9.0 m depth fixed it.
- Strafe verified by camera-quaternion probe: yaw drift while moving 2 m
  sideways is ~0.001 (pre-serve) / ~0.01 (rally, from the small ball-offset),
  vs ~0.08 before. Look targets are all eye-relative now.
- Movement: constant-force accel (9–15 m/s²) with 1.8x braking; e2e asserts
  the ramp (1.4 → 7.3 m/s over 0.5 s) and diagonal up+left motion. The AI
  arrival estimate switched to rest-to-distance kinematics so the CPU plans
  around its own acceleration; ai-check mirrors the new integrator.
- Easy difficulty under corner pressure dropped to ~30% returns (slower
  accel hurts the weakest setting most) — accepted: pressing corners SHOULD
  beat easy; its mixed-ball rate stays 87%.

## Bounce deceleration verification (6th task)

User asked to add mu-driven horizontal deceleration at the bounce if missing.
**Already modeled** in src/physics/bounce.js (Coulomb friction impulse:
slide dv_h = mu*Jn, grip dv_h = (2/5)*slip). Work done:

- [x] physics-check: new block asserts horizontal speed drops for every
      shot x surface (9 combos) and the loss orders clay > hard > grass
      (flat drive: -7.6 / -5.5 / -3.5 m/s)
- [x] bounce.js doc comment + README physics note (no behavior change)
- [x] All suites re-run green; build clean

## Trajectory trail (7th task)

- [x] physics/ball.js: predictTrajectory (sampled path + bounceT)
- [x] entities/ball.js: InstancedMesh dot trail (yellow pre-bounce /
      cyan post-bounce, capacity 64), exposed as trailMarker
- [x] game.js: shown per ballStamp with the sweet-spot lifecycle, window
      bounceT-0.45s -> 2nd bounce, human side only
- [x] Checks: physics-check sampling sanity, fpv-check trail assertion +
      24-fpv-trail.png (34 dots, reads well in FPV), all suites green
- [x] touch-check D-pad hold 400->700 ms (flaky once: accel ramp made the
      0.2 m threshold marginal)
- [x] README "Reading the screen" updated

## Realism pass (8th task)

Plan: /home/ryo/.claude/plans/3d-1-mighty-ember.md

- [x] 1. Speed-dependent bounce restitution (ITF-anchored ey, eyEff falls
      with impact speed) + physics-check drop-test/COR assertions + retune
- [x] 4. Stroke shape contrast (topspin dips / slice floats): spin maps up,
      clMax 0.40, slice speed 0.68; shape-metric assertions
- [x] 5. Serves: handedness-fixed side spin (slice curves to receiver's
      right), kick dips after net; AI 1st=flat/sometimes slice, 2nd=kick
- [x] 3. Waist-height sweet spot (radial arm+racket band), marker/AI stand
      offset, trail ideal-point highlight
- [x] 2. CPU motion readability: thicker rig, undamped stride + arm swing,
      amplified swing/serve keyframes, ready stance, serveAnim cancel fix
- [x] Verify: physcheck, vitest, rally, ai-check, fpv (+joint probes), e2e,
      touch, build; README + review notes

### Review

- **Bounce height**: ey was constant per surface; real balls lose
  proportionally more energy on faster impacts. Now
  `eyEff = ey * clamp(1 - 0.012*(|vyIn| - 7.1), 0.65, 1)` with ITF-anchored
  surface values (clay .81 / hard .75 / grass .66). ITF drop test asserted
  (2.54 m -> 1.33 m on hard); fast flat drives bounce ~15-20% lower than
  before (hard flat-drive apex 0.86 -> 0.80, clay topspin 1.44 -> 1.37).
- **Trajectory shapes**: spin maps raised (topspin 2200+2600, slice
  1500+1800 rpm), clMax 0.40, slice speedMul 0.62 -> 0.68. New physics-check
  block proves the Magnus effect directly: the same launch without spin
  lands 7.1 m deeper than the topspin ball, and 4.8 m shorter than the
  slice (backspin "stretches" the flight). Topspin descends 22deg vs flat
  14deg.
- **Serve types**: the side-spin sign was per-box, so the slice curve
  FLIPPED direction between deuce/ad. Now handedness-fixed (spin.y > 0):
  curves to the receiver's right from both ends (latDev +0.83 m, asserted
  both for CPU and human serves). Kick: 3200+1600 rpm, theta 2-14deg,
  speedMul 0.64 -> clears the net 1.14 m vs flat 0.33 m and dives 23 vs
  13 deg. AI: 1st = flat (slice 15-35% by style), 2nd = always kick.
- **Sweet spot**: ideal contact = waist height (0.85 m) at an arm+racket
  radial band (0.3-0.9 m, side-agnostic); cramped contacts near the body
  penalized, vertical cap from body+arm+racket. The stand-here marker and
  the AI's stand position now offset to the forehand side so contact lands
  in the band. Trail gets a 2.2x orange dot at the post-bounce waist-height
  point (asserted in fpv-check via instance colors).
- **CPU motion**: animations existed but were illegible (~30 px rig, 1 px
  limbs, 80 ms pose low-pass halving the 3 Hz stride). Fixed by thickening
  limbs (~1.4x), an athletic ready stance, amplified swing/serve keyframes
  (lunge, knee load, deeper trophy), and applying the stride additively
  AFTER the smoothing (filter state moved to a side table `_sm`).
  fpv-check now asserts stride >0.35 rad and swing turn >0.8 rad on the
  live rig. Bug found during the rewrite: smoothed-height init read its own
  undefined value -> NaN hips (rig invisible); also a lingering serve
  follow-through could block startSwing for up to 1.4 s — now cancelled.
- All suites green: vitest 8/8, physcheck, rally, ai-check, fpv, e2e,
  touch, build. AI contact rates unchanged on normal/hard (99/100 mixed);
  easy dropped to 84% mixed / 28% pressing (lateral stand offset costs the
  slowest setting most) — accepted, easy should be beatable.

## PWA (9th task)

Make the app an installable, offline-capable Progressive Web App.

- [x] public/manifest.webmanifest: name/short_name, fullscreen + landscape,
      theme/background #0d0d14, relative start_url/scope "." (base-agnostic),
      192/512 + maskable-512 icons
- [x] public/sw.js: zero-dependency runtime caching — network-first for
      navigations (app shell), cache-first for hashed assets/icons; versioned
      cache cleaned on activate; skipWaiting + clients.claim
- [x] scripts/gen-icons.mjs (npm run icons): draws the tennis-ball mark on a
      canvas and writes the PNGs — keeps the repo asset-free in spirit
- [x] src/pwa.js: registers the SW at `${BASE_URL}sw.js` (works at "/" and
      "/tetetennis/"); PROD-gated so it never interferes with dev HMR
- [x] index.html: manifest link, theme-color, apple-touch-icon + iOS
      standalone metas, viewport-fit=cover (all relative hrefs)
- [x] scripts/pwa-check.mjs: manifest/SW/offline-reload smoke against the
      production build at the GitHub Pages base path
- [x] README: Install (PWA) section + dev commands

### Review

- **Approach**: hand-rolled (no vite-plugin-pwa) to match the project's
  zero-runtime-dep, asset-free style and avoid churning the lockfile that
  CI's `npm ci` depends on. Workbox would have pulled ~dozens of transitive
  deps for what a 40-line runtime-caching worker does here.
- **Base path was the crux**: the site deploys under `/tetetennis/` (base
  injected at build time). Solved with manifest-relative URLs (`start_url`,
  `scope`, icon `src` all `"."`/relative) and `import.meta.env.BASE_URL`
  for SW registration, so the identical code works at the dev root and the
  Pages subpath. Verified both builds.
- **Hashed assets**: runtime caching (not a precache manifest) means new
  deploys' content-hashed filenames are fetched fresh and cached on the
  next online visit — no stale-asset trap, no build-time manifest to keep
  in sync.
- pwa-check (10 assertions) confirms manifest parses + resolves under the
  base, all icons 200, the SW reaches "activated" with the base scope, and
  a **fully-offline reload still renders the game** (app + canvas). e2e and
  touch still report zero page errors with the SW registration added.
- CI needs no change: icons are committed and `public/` is copied by the
  build; the PWA ships in the existing deploy artifact.

## Global pace reduction (10th task)

Plan: /home/ryo/.claude/plans/3d-1-mighty-ember.md

- [x] constants.js: PACE = 0.8 applied to maxFlatSpeed + serveFlatSpeed
- [x] shots.js: flat/slice thetaMax 13, slice speedMul 0.76, lob x PACE
      (so the solver doesn't re-inflate the slowed speeds)
- [x] physics-check: no-reinflation assertions + re-measure all
      speed-dependent numbers
- [x] ai.js: difficulty retune against the slower ball (unplanned, see below)
- [x] Verify: physcheck, vitest, rally, ai-check, e2e, touch, fpv, build
- [x] README figures + review notes

### Review

- Pace landed as planned: flat stroke 33.4 -> 26.7 m/s (flight 0.83 ->
  1.06 s), topspin 28.4 -> 22.7 (0.96 -> 1.25 s), slice -> 20.3 (1.12 ->
  1.27 s; ~20 m/s is the physical floor to carry 20+ m), flat serve
  effective 48.4 -> 44 (158 km/h). A new physics-check block pins that the
  solver does NOT re-inflate the paced speeds (the bracket fallback had
  silently undone 0.8x for flat and slice until the theta bands were
  widened to 13 deg).
- Slower flight + unchanged spin shifted two physical regimes, and the
  checks were reframed to match: (1) flat drives now land near the GRIP
  threshold where friction loss saturates, so clay ~= hard for flat pace —
  the mu ordering is asserted on the slice (still sliding: -7.4/-5.0/-3.2);
  (2) a max-rpm topspin OVERSPINS at contact and kicks forward (+0.2 m/s)
  — asserted as intended behavior. Type speed contrast asserted on 3D
  arrival speed (horizontal-only compressed: topspin trades horizontal for
  vertical in its steeper dive).
- **Unplanned but necessary**: the slower ball handed the CPU free time —
  easy's pressing contact jumped 28% -> 93%, erasing the difficulty gap.
  DIFFICULTIES retuned against the new pace (react 0.55/0.22/0.06,
  easy speedMul 0.82 -> 0.70): easy now 90% mixed / 43% pressing, normal
  and hard 95-100% — ordering and the >10 pt pressing gap restored.
  Player movement itself untouched, per the request.
- All suites green: physcheck, vitest 8/8, rally, ai-check, e2e, touch,
  fpv, build. README pace note + re-measured figures.

## Realistic player model and motions

- [x] Replace the capsule figure with one sculpted, skinned body
- [x] Re-author ready, forehand, backhand, volleys, smash, serve and running
- [x] Strings meet the ball, feet planted, joints within human limits
- [x] `npm run motion:check` (headless, 575 scenarios)

### Review

- Gameplay parameters are unchanged; height, leg and arm lengths still come from
  reach / serve contact height. The drawn racket went from about 1.05 m to a
  real 0.69 m; the body now steps and lunges to cover the difference.
- The logic can hit a return up to ~3 m in front of the player. No human pose
  reaches that, so the racket still visibly misses those.

## Flat drive, net volleys, reach sphere

- [x] Flat groundstroke: wider hitting zone, more pace, stays in from forward contacts
- [x] Any stroke before the bounce near the net is a volley
- [x] Reach sphere around the player near the net
- [x] Verified in the MoonBit simulator before the values were applied

### Review

- Root cause of "flat is too strict": the drive solver kept full pace whatever the
  contact, so a charged flat from z = 6 m at waist height landed in 6 % of the time (0 %
  from 5 m and closer, 100 % for topspin). `flat_speed_mul` was also never applied.
- Contact sweep after the change (ideal width, 8 depths x 7 heights below 2 m, 3 charges):
  every flat groundstroke cell is at 95 % or more.
- Human-path matches, scripted player hitting one shot type, points in which it hit a
  stroke, normal difficulty: flat 13 % -> 37 % won, topspin 34 % -> 33 %. (Correction: the
  easy / hard runs of that study were normal ones, because the script set the wrong menu
  row. Repeated: easy flat 34 % -> 68 % against topspin 60 % -> 57 %, hard flat 8 % -> 27 %
  against topspin 20 % -> 21 %. The conclusion stands.) 1.15 / 1.25 / 1.35 / 1.45 were compared; 1.45 is the first that beats topspin.
- CPU vs CPU, flat only against topspin only: 28 % -> 47 % of points. The serve was slowed
  for this study (`serve_speed_min/max` 14/22): at the default pace 86 % of points
  end on the serve, so the match runner says little about strokes.
- Goldens regenerated: strokes and volleys changed on purpose.

## Realistic sound effects

- [x] Hits, bounces, net, footsteps: render modelled impacts instead of tones and plain noise
- [x] Footsteps from the feet of the run cycle; landings after jumps; squeaks when braking
- [x] Net: tape and mesh sound different and follow the ball's speed
- [x] Applause, crowd voices, murmur, grunt, toss
- [x] `npm run sound:check`

### Review

- The recorded hit was slowed to 0.86x and low-passed at 2.5 kHz, which removed its crack; it
  now plays at natural pitch, starts on the strike (6 ms earlier) and stops before the
  second knock in the file.
- Footsteps used to play every 0.85 m whatever the feet did, and jumps had no landing.
- `host_sfx_hit` / `host_sfx_bounce` now pass the court position, and `host_sfx_net` is new.
  Output only: the simulation is unchanged.
- Judged by measurement (spectrum, length, level against the old sounds), not by ear.

## A CPU that plays like a person

- [x] Measure what the CPU hits at each level
- [x] Situation, combinations, memory of the opponent, nerves, pace (`logic/ai/tactics.mbt`)
- [x] Volleys, approach shots, serve and volley; varied serves
- [x] Each level thinks differently; its strength stays about where it was
- [x] Values tried in the simulator before they were kept

### Review

- Before: 77 / 91 / 98 % of the CPU's strokes were topspin (easy / normal / hard), at one of
  four corner targets, chosen shot by shot. The better the level, the more monotonous.
- After, same scripted opponent: topspin 40 / 48 / 49 %, slice 24 / 27 / 33 %, flat 27 / 21 / 17 %,
  plus lobs and drops. Rallies on normal went from 2.3 to 2.7 strokes per point.
- Strength, points won by a scripted human mixing its shots, before -> after:
  easy 71 -> 77 %, normal 34 -> 35 %, hard 23 -> 24 %.
- Camping deep on normal used to be met with a drop 52 % of the time; now it is 17-21 %, so
  camping is punished less (human 28 -> about 40 %).
- The scripted human is crude (it always recovers to the centre and aims at random), so how
  the new CPU feels to a person is for a person to judge.
- Goldens regenerated: the CPU plays differently on purpose.

## Hit effect, and safer aiming with the direction keys

- [x] One index from the hitting point and the charge; burst at the ball, blue to red
- [x] The human's nine aiming targets moved inside the lines
- [x] Out rate per direction measured in the simulator before and after
- [x] The CPU's aiming left as it was

### Review

- Even clean contacts aimed left, right or at a corner flew out 13-17 % of the time, because
  the targets were 0.75-0.9 m from the lines and the scatter is about as wide. Side targets
  are now 1.6 m inside, the back row 1.9 m, the back corners 2.7 m.
- Clean contacts: left / right 13-14 -> 4 %, back 18 -> 5 %, back corners 16-17 -> 4-5 %.
  All contacts: 28 -> 18-19 %, 22 -> 14 %, 29-30 -> 19 %. Poor contacts still fly out often
  (corners 51 -> 41-43 %): that penalty was left alone on purpose.
- 1.45 / 1.6 / 1.75 m were compared for the sides; beyond 1.6 the out rate hardly moved while
  the ball came closer to the middle.
- Scripted matches (30 per level): the human's unforced errors fell by about 25-35 %, points
  won stayed within 3 points on easy, normal and hard, since safer balls are also easier
  for the CPU to answer.
- CPU against CPU: all 27 goldens identical. The human golden was regenerated.
- The effect was checked with a software rendering, not in a real browser.

## Slice, hit effect, volley and smash

- [x] Slice: more forgiving contact, 0.35 m more reach, reach display unchanged
- [x] Hit effect: about half as opaque, slightly smaller and shorter
- [x] Volley: backspin, straight line, low bounce, awkward to return
- [x] Smash: 0.6 m more reach, with a higher jump
- [x] Values tried in the simulator before they were kept

### Review

- Slices in court by distance to the ball (assist on, 16 and 24 m/s): 1.7 m 74 -> 86 %,
  2.0 m 68 -> 80 %, 2.2 m 50 -> 75 %, 2.4 and 2.6 m 0 -> 70 %. A scripted human who only
  slices makes 18-24 % fewer errors.
- Volleys met at 0.6-1.1 m bounce to 0.45-0.6 m, from 1.3-1.7 m (flat) and 0.9 m (slice). The
  CPU meets them at 0.56 m instead of 0.90 m on normal, and its errors on the reply go from
  15 to 23 % (hard: 20 to 24 %).
- Balls that passed over a player at the net and still landed in were all lobs. The CPU
  lobs about one ball in five there on normal. Share of those lobs that clear the reach and
  land in: 3.5 m from the net 23 -> 1 % (normal), 19 -> 1 % (hard); 2 m from the net
  58 -> 13 % (normal). A good lob over someone close to the net still works.
- The slice and smash changes are for the human only. The volley is the same for both sides.
- Points won by the scripted human stay within about 4 points on every level.
- The reach circle and sphere still show the ordinary reach, so a smash now gets 0.8 m beyond
  the sphere (it was 0.2 m).
- Not seen in a real browser.

## A more realistic net, ball, court surface and crowd

- [x] Net: mesh, headband, centre strap, cable, posts with winch; top edge = physics height
- [x] Ball: felt with fuzz, and the real seam curve
- [x] Court: grain of the sanded paint, scuffs, ball marks, dulled areas where players stand
- [x] Crowd: seated 3D people that breathe, follow the ball and clap
- [x] Rendering load compared before and after, and automatic quality steps

### Review

- Checked in a real browser engine (WebKitGTK) with a software renderer, at 960x540:
  rally 70 -> 94 ms, net camera 71 -> 100 ms, bird's-eye 54 -> 93 ms per frame. Triangles
  180k -> 356k (rally), draw calls 39 -> 30, textures 5 -> 9.
  A software renderer has no GPU, so only the ratio means something, and even that is not
  what a phone or a PC will show. Real devices were not measured.
- First version: 423k triangles. Detailed people only in the front rows of the side stands,
  simpler seats and shared vertices brought it down.
- `src/quality.js` steps down when the median frame takes over 1/45 s: resolution and simple
  people first, then resolution only. If nothing helps (30 Hz display), it goes back up.
- No growth in geometries, textures or programs over repeated matches.
- The game logic was not touched.

## Rally feel: walls, racket sound, exhilaration, presence, playability

Design, review findings, numbers and what was not checked: `design_docs/rally-feel.md`.

- [x] Design document, reviewed by two agents before the code was written
- [x] Walls behind and beside the court, with a thud as loud as the ball is fast
- [x] Racket sound: crack, ring, echo from the stands, quality audible
- [x] Contact note, shorter waits, skippable replays, better suggested shot
- [x] Phone: drop shot, suggested shot, landscape and portrait layout, pause in the background
- [x] ACE, pace of your own shot, camera kick, streak by speed, crowd that hushes and roars
- [x] Difficulty and rendering load compared before and after
- [x] Finished code read by a third agent, findings fixed

### Review

- `run_match.mjs` set the wrong setup rows, so all 27 CPU goldens were easy matches. Corrected and
  regenerated (they are now on hard). The surface and character names in the files no longer make a
  difference, so there are three distinct matches among them.

## CPU playing styles

- [x] Baseliner, all-rounder (default) and serve-and-volleyer on the setup screen
- [x] Only decisions differ; a test compares stats, speed, errors and serve quality
- [x] All-rounder identical to the CPU before (all goldens and 300 scripted matches unchanged)
- [x] Styles compared on every level
- [x] Setup screen checked on a desktop and a phone layout; START fits again on a landscape phone

### Review

Scripted human, 100 matches of 240 s per cell; points won by the CPU are +-1.3-1.9 points (95 %).

| | | points with the CPU at the net | first serve flat | points won by the CPU |
|---|---|---|---|---|
| Easy | Baseliner | 0.1 % | 68 % | 20.3 % |
| | All-rounder | 1.2 % | 66 % | 20.8 % |
| | Serve & Volley | 53 % | 100 % | 16.0 % |
| Normal | Baseliner | 0.6 % | 64 % | 64.4 % |
| | All-rounder | 7.2 % | 63 % | 64.3 % |
| | Serve & Volley | 47 % | 100 % | 67.3 % |
| Hard | Baseliner | 1.1 % | 62 % | 75.9 % |
| | All-rounder | 14 % | 64 % | 73.6 % |
| | Serve & Volley | 50 % | 100 % | 78.2 % |

- Against an all-rounder CPU of the same level (easy / normal / hard) the baseliner won 50 / 48 / 47 %
  of the points, the serve-and-volleyer 51 / 52 / 54 %.
- Behind a first serve that came back, the serve-and-volleyer reached the net in 100 / 100 / 81 % of the
  points; the rest ended before it got there.
- Coming in on every ball it had time for, the serve-and-volleyer won about 8 points more than the
  others on normal and hard. It now comes in on attacking balls only, which leaves 3-5.
- The baseliner is at the net in a few points because it ran down a short ball there.

## Serves, playing hand and racket

- [x] Slice serve bends in the air and off the bounce, to the server's left (right for a left-hander)
- [x] A motion each for the flat, kick and slice serve
- [x] HAND row on the setup screen: right (default) or left, for matches and practice
- [x] Racket rebuilt to real measurements, blue frame

### Review

- The slice did not bend at all before: `solve_shot` takes a `y_spin_rad_s` and ignores it, so the side
  spin asked for never reached the ball. The serve now sets the spin itself. (Rally slices pass the same
  ignored value; left as it is.)
- Slice serve at about 123 km/h, 42 serves: 0 degrees of turn before, 13 now; 0.9 m of bend by the bounce;
  2.4-2.5 m off the first line at the far baseline; none in the net, none out.
- Points won by the CPU against a scripted human, before / after / after with a left-hander (each about
  800-1000 points, +-3): easy 21 / 21 / 21 %, normal 64 / 65 / 66 %, hard 75 / 75 / 75 %. When the human
  serves nothing but slices: 24 / 26 / 23, 70 / 67 / 67, 79 / 80 / 78 %.
- The racket is 0.689 m long; 3108 triangles; the whole scene has 3 % more triangles and 2 more draw calls.

## Lob button

- [x] S on the keyboard, LOB in the touch picker (used once, like DROP)
- [x] Height and depth follow the charge; a bad contact leaves the lob low and short
- [x] A lifting motion of its own, forehand and backhand, also for the CPU's lobs

### Review

- 40 lobs from the baseline each, assist on; height (m) / depth past the net (m) / in: clean contact
  4.4 / 8.4 / 40 without a charge, 5.7 / 9.0 / 38 half charged, 6.9 / 9.7 / 37 fully; at the edge of the
  reach 3.4 / 6.6 / 33, 3.8 / 6.8 / 33, 4.2 / 6.9 / 33.
- Scripted human against the serve-and-volleyer (400-700 points, +-4), lob or topspin whenever it is at
  the net: normal 58 / 42 % of the points won (quick hits), 53 / 49 % (half charged); hard 46 / 31 and 37 / 34 %.
- Nothing but lobs is no better than nothing but slices: hard 54 / 54 %, against the all-rounder.
- The CPU decides and hits as before: all goldens unchanged.

## View and presence (sunny court, second UX round)

Design: `design_docs/view-and-presence.md`

- [x] Sky dome per lighting mood, brighter light and stands
- [x] Court view as the default (wide and upright), three views remembered
- [x] Replays from recorded poses, close-ups of the winner, the loser's reaction
- [x] Body lean, stick walk, gamepad, even motion at any refresh rate
- [x] Key guide out of the way, CPU in red
- [x] `npm run presentation:check`

## Dives and matchday (third UX round)

Design, review and results: `design_docs/dives-and-matchday.md`

- [x] Diving saves for the player (tap at full run in the dashed ring) and for the CPU, by the same rules
- [x] Umpire, ball kids and benches; the server bounces the ball; clapping in time before big points
- [x] Opening shot for the first match of a visit; the match setup is remembered
- [x] Replay of a point won after a dive, slower at the dive
- [x] Points won by scripted players: within 2.4 points of before on every level (2100-5300 points per case)
- [x] Tests: rules of the dive, every tap in the bright ring dives, 330 dives in `npm run motion:check`

## Dives that a person can use

- [x] The ring only shows if no run gets there and there is time left to press
- [x] A press on the run in the last half second dives when a swing cannot get the ball, with or without the ring
- [x] Measured with a human-like scripted player (`design_docs/dives-and-matchday.md`, section 12)

## Sound with a place (headphones)

Design and results: `design_docs/binaural-sound.md`

- [x] The ears are at the player's head; hits, bounces, steps, net and walls come from their direction and distance
- [x] First answers of the four walls and eight blocks of spectators, each from its own direction
- [x] Replays are heard from where they are seen
- [x] `npm run sound:check` measures left/right, front/back, distance and reflections
- [ ] Listening with headphones (not possible here)

## Fist pump and face

- [x] The winner pumps the racket arm's fist, twice for a point and three times for a game; the left arm hangs
- [x] No more cut to the winner after a point (picture, setting and pause rules removed)
- [x] A face of European build (`src/entities/player/head.js`): smaller eyes with lids, high narrow nose, thin lips, clear jaw and brows
- [x] `npm run motion:check` also watches both hands of a glad player

## Online matches

Design and results: `design_docs/online-match.md`

- [x] Rooms with a code on Convex, one box for each side (`convex/rooms.js`)
- [x] A line that uses the direct connection and falls back to Convex, also during a match (`src/net/`)
- [x] The other person in the place of the CPU; the side that the ball flies to judges it (`logic/game/online.js.mbt`)
- [x] Mode **Online**, code screen, pause, lost line, rematch
- [x] `npm run online:check`: 24 matches over eight simulated networks, no difference between the two sides
- [ ] A match over a real Convex deployment and between two networks (not possible here)

## A running body goes up and down

- [x] Measured: 5 to 12 cm, but highest over the foot that carries (a runner is lowest there), with jumps of several cm within a frame at full speed
- [x] A thrown body's arc while both feet are off, a give and push of the leg between; longer and fewer steps, each foot down for about 0.95 m
- [x] Then from 7 to 24 cm at full speed (14 cm at 4 m/s): on the screen the lifelike 7 cm still looked like gliding. Chosen from a video of 7, 17 and 24 cm
- [x] The end of a run and a turn no longer drop the body at once
- [x] The place the ball is met from, the rings, the reach sphere and the hits are as before: they never followed the body
- [x] `npm run motion:check` watches the way of the body at 4, 6 and 8 m/s

## More lifelike players, stadium and cameras

Design and results: `design_docs/realistic-visuals.md`

- [x] A human body with clothes that hang and swing, in place of the sculpted one (`scripts/figure/`, `src/entities/player/figure.js`)
- [x] Spectators, umpire and ball kids with human proportions, at no more triangles than before
- [x] Light: a stronger sun against a dimmer sky, a tone curve, the sky mirrored in skin and racket; trees, town and lamp masts around the stands
- [x] Between points the camera drifts towards the winner; replays cut to a low camera beside the court for the stroke that won
- [x] Ball, aids and the camera in play as before: 152,000 calls of the game compared one by one, colours and contrast of every aid measured
- [x] `motion:check`, `presentation:check`, `sound:check`, `online:check`
- [ ] Frame rate on real phones and graphics cards (not possible here)
