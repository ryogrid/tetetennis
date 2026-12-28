# View and Presence: a Sunny Court, Seen Up Close

Status: reviewed by two agents (30 findings, §9), implemented, code reviewed by a third (12 findings). Results are in §10.

Second round of work on how the game feels, after `rally-feel.md` (contact words, walls, racket sound, tempo).

## 1. Goal and constraints

A point should be more thrilling to play, the stadium more real, and the game easier to *read and handle*.

1. **Realism does not go down**, and goes up where it can.
2. **Difficulty does not go down without need.** Ball physics, contact quality, reach, timing windows, assist and the
   CPU are not touched; match reports stay byte-identical. What gets easier is seeing the ball and moving as intended.
3. **Rendering stays affordable**: at most 3 more draw calls and 1 % more triangles in a rally.

Required by the owner, whatever else is chosen: **a clear sunny sky instead of black, and a somewhat brighter venue to
match (§3). No new shadow rendering.**

## 2. Findings

### 2.1 Other tennis games

| Game | Worth taking | Worth avoiding |
|---|---|---|
| Virtua Tennis / Power Smash | Controls that are "fluid but responsive". Large players in front of a sunlit stadium, seen from low behind the court. | VT4: the player "glides", "lacks weight"; crowds without atmosphere; super shots that stop the flow. |
| TopSpin 2K25 | Every swing explains itself (done in the last round). | Lifeless crowds, the same cut scenes again and again. |

### 2.2 This game before the change

- **The sky is black** and the stands are charcoal, over a court lit by the sun.
- **The players are tiny.** The default view is 9.5 m up with a 70 degree lens: on a 540 px picture the player is 51 px tall,
  the opponent 21 px. The modelled players, their strokes, the racket and the ball can hardly be seen.
- **The key guide covers the player.** The permanent help box lies over the player and the ball at contact.
- **On an upright phone the player stands behind the thumbs.**
- **Replays show no strokes.** Only positions are recorded, so both players glide while the ball turns round by itself.
  Playback at half speed shows each recorded frame twice.
- **Nothing happens between points.** The celebration is a few pixels tall, and the loser does not react.
- **Both players wear the same green.**
- **Players start and stop at once** (deliberate: constant speed answers better), but the body does not show it.
- **The stick has one speed.** A slight push runs at full speed, so small corrections overshoot. The README says otherwise.
- **No gamepad**, although one is rumbled if connected.
- **Uneven motion on many screens.** The game steps 240 times a second. At 90 Hz a frame gets 2 or 3 steps, so the
  ball's speed on the picture changes by 27 % from frame to frame; at 144 Hz by 41 %.

## 3. Sky and light (required)

- **Sky** (`src/court/sky.js`): a dome with one 2048x256 texture, painted once per lighting mood in about 0.1 s. Blue from 3
  degrees above the horizon, a pale band below that, a glow round the sun, and a layer of clouds that draws together towards the
  horizon. No clouds below 6 degrees, where the ball is seen. The rows are bunched near the horizon. Static, drawn after the
  stadium, so only the visible part costs fill.
- **Light, day**: sun 2.0 (was 1.1), slightly warm; sky light 1.35 (was 0.55), bluish from above, grey from below. The
  sun's existing shadow stays as it is; none is added. The black fog is gone.
- **Stands** in light concrete with blue boards instead of charcoal. Court and far wall stay blue and clearly darker than the
  ball; the crowd behind the ball stays dimmer.
- **A ball in front of the sky** gets a thin dark edge that fades in at the camera's height: yellow on pale blue has next to no contrast.
- **Dusk and night** get skies of their own; night keeps its light.
- **Texts at the top** sit on a dark pill.

## 4. View

### V1. A television camera as the default

| 540 px high, wide | before (stays as "high") | court view |
|---|---|---|
| height, distance behind the player, lens | 9.5 m, 7.5 m, 70 degrees | 6 m, 8 m, 50 degrees |
| player / opponent | 51 / 21 px | 103 / 32 px |
| % of the picture's height per metre of depth: near / net / far baseline | 4.95 / 1.41 / 0.62 | 5.75 / 1.44 / 0.61 |
| ... per metre across at the far baseline | 2.2 | 3.3 |

| 412x880, upright | before | court view |
|---|---|---|
| height, distance, lens | 9.5 m, 7.5 m, 70 degrees | 8 m, 7.6 m, 69 degrees |
| player / opponent | 83 / 34 px | 87 / 38 px |
| depth near / net / far | 4.95 / 1.41 / 0.62 | 4.24 / 1.29 / 0.58 |
| the player's feet | 91 % down, behind the thumbs | 72 % down, above them |

On a wide picture depth reads as well as before and everything is 1.5 to 2 times larger, so the same pace also looks faster. Upright,
the gain is the place of the player and the sky; it costs 6 to 14 % of the depth.

- The camera makes 72 % (upright 85 %) of the player's sideways run, so a run is seen as a run. The gaze follows
  from the place, so a run never swings the picture.
- **A ball over the player's head**: the camera gives way by 3 m, so that the landing ring comes into the picture before the player
  has run back.
- **Tension**: the lens closes by up to 3 degrees, slowly, on a big point. Off with reduced motion.
- `B` / VIEW goes round: court, high, eye level. The choice is remembered. The "Broadcast cam" setting is gone.
- The CPU wears red, the player green, with the same colours beside the names on the scoreboard.

### V2. The guide steps aside

The key guide is narrower, hides while the ball is in play and stays away after the first game; `H` brings it back. The serve meter
is below the feet (upright: above the toss), and the Hawk-Eye inset under the score, off the shot bar. The HUD keeps clear of a notch.

## 5. Between points

- **P1. Replays with the real strokes.** 60 times a second the pose of every bone of both players is recorded with the ball, about
  1.1 MB for 7 s. Playback blends between rows, so half speed is smooth, and never across a cut. The hits, bounces, net and wall
  are heard again, softer. The camera stands behind one end, off to the side, with both players in the picture, and turns slowly.
  The match reel keeps the three best clips.
- **P2. A look at the winner** (removed on 2026-12-28 at the owner's wish: the picture now stays with the match). After a game, an ace, or the player's winner in a rally of 6 or more strokes, the picture cuts to the
  winner from 0.7 s after the point to the end of the usual pause. Never twice running, never where a replay follows. The pause does
  not get longer; a press skips it. It has its own setting and is off with reduced motion.
- **P3. The loser reacts.** Head and shoulders drop, the racket hangs. A stroke still going on is finished first, and all of it ends
  when the next point is set up.

## 6. Handling

- **H1. Weight in the body, not in the controls.** The logic keeps its instant start and stop. The animator leans the body with the
  *change* of speed: into a start, back and down into a stop, inwards into a turn, gone within 0.3 s and during strokes.
- **H2. The stick has a walk.** Below 60 % tilt the human's speed follows the tilt, from 30 % on; above it is the full run as
  before. Keys and the CPU are unchanged. Aim is unchanged: it was always proportional to the tilt.
- **H3. Gamepad** (`src/gamepad.js`). Left stick or cross: move and aim. A flat, B topspin, X slice, Y lob, right shoulder drop; hold
  and release as on the keyboard. Start pauses, Back changes the view. In menus the cross chooses and A goes on. It is
  turned into the keyboard's key codes, so nothing behind it knows the difference. A button held across a change of screen
  counts only after it was let go. The shot bar and the guide show the pad's buttons while it is in use.
- **H4. Even motion at any refresh rate.** The picture shows ball and players between the last two steps, by the time left over
  (at most 4.2 ms behind). Presentation only.

## 7. Considered and not adopted

| Idea | Why not |
|---|---|
| Acceleration in the logic | More real, but the constant speed was chosen for its response, and it would change the balance of every level. H1 shows the weight instead. |
| Dive saves | Changes reach; needs its own balance work. |
| Slow motion or hit-stop on winners | Breaks the flow; a known criticism of VT4. |
| Tilting up after a high ball | Pushes the feet and the landing ring out of the picture just when they are needed. |
| Fading the player's body in front of the ball | Contact is beside the body; it would flicker and hide the stroke. |
| Haze, moving clouds, lens flare, new shadows | Cost without gain; the owner does not want new shadows. |
| Removing the aids (rings, dots) for realism | They are what makes the game readable for beginners. |

## 8. Verification

- CPU goldens (27 reports) and the human tape byte-identical to master.
- `npm run presentation:check`: replay rows and cuts, the gamepad's edges and screens, evenness of motion at 60 to 144 Hz.
- `npm run motion:check` with lean and reactions; `npm run sound:check`.
- Share of frames with the ball or the landing ring outside the picture, measured with the real camera on scripted play.
- A real browser engine (WebKitGTK, software renderer) for every view, mood, layout, close-up, replay and a simulated gamepad.
- Milliseconds, draw calls and triangles against master.

## 9. Review

Two agents reviewed the draft against the code, one for logic, input and difficulty, one for experience, camera and rendering cost.
What changed because of it:

| Finding | Change |
|---|---|
| The first upright camera (11 m) made the player smaller and showed no sky | lower camera, feet above the thumbs by tilt and lens (V1) |
| The default view showed a thin, whitish strip of sky | 50 degree lens; blue from 3 degrees up; no clouds low down (§3) |
| Yellow ball on pale sky: contrast 1.0 to 1.3 | dark edge (§3) |
| Tilt for high balls, body fade, haze: more harm than good | dropped (§7) |
| The landing ring of a lob over a net player is outside the picture | the camera gives way (V1) |
| Both players look identical | red shirt for the CPU (V1) |
| Close-ups after every winner would tire; the celebration was over before the cut | rarer, started at the cut, own setting (P2) |
| Celebrations were refused during a swing or serve | queued until it is over (P3) |
| A low side camera for replays: in the stand, 95 degrees of pan per second | behind the end, turning at most 0.5 rad/s (P1) |
| Replays would have shown the aids, run the animator and drawn across cuts | one switch for television pictures; bones played back directly; cut marks (P1) |
| Carrying positions forward overshoots racket and court, and shakes while paused | between the last two steps instead (H4) |
| Reading the tilt in the shared movement code would slow the CPU | only for the human (H2) |
| Pad: held buttons across screens, A skipping the results, drift, disconnect | rules in H3 |
| Serve meter and guide over the server | moved (V2) |
| Hit kick 1.6 times stronger through the longer lens | scaled by the lens |

Not taken over: serve speed on the far wall (it is already on the screen), a crowd that stands up (needs new figures).

The code review led to 12 fixes, among them: reactions running on into the next point after a replay, a close-up that
flashed for one frame when the pause was skipped, the settings panel over its own button on a notched phone, sounds noted without a
recorder running, and a pad falling asleep pausing a keyboard player.

## 10. Results

**Same game underneath.** The 27 CPU reports and the human tape are byte-identical to master.

**Seen.** Ball outside the picture before the player's stroke: 0 % on a wide picture in both views; upright 3 to 4 % of the last half
second in both. Landing ring outside the picture while playing at the net: wide 62 -> 44 %, upright 69 -> about 40 %.

**Even motion.** Change of the ball's speed from frame to frame: 75 Hz 12 -> 1 %, 90 Hz 27 -> 1 %, 144 Hz 41 -> 0.4 %, 60 and 120 Hz
unchanged at about 1 %.

**Contrast of the lit ball**: court 5.4, far wall 9, crowd 9, apron 6; sky 1.3 to 2.2 before the dark edge.

**Load** (software renderer, 960x540, two runs): 119 -> 118 ms per frame; one more draw call, 1.3 % fewer triangles; high view 118 ms.
Only the ratio means anything; no real device was measured.

**Not checked**: a real phone (speed, notch, sky painting time), a real gamepad, how the replay sounds feel to a listener.
