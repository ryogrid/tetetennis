# GAME_DESIGN — 3D Tennis Game : tetetennis

> **Scope of this document.** Sections 1–13 describe the game **as it is actually
> implemented** today, with parameters taken from the source of truth (the MoonBit
> logic layer under `logic/` and the JS render/sound layer under `src/`). A short
> source pointer (e.g. `logic/physics/constants.mbt`) follows the figures that come
> from a specific file. **Appendix A** is now just a short history note: the richer
> design it once listed as "future" has all been implemented and folded into the body.

## 1. Concept

A physically-grounded 3D tennis game played in the browser: one human vs. the CPU,
with real ball flight (aerodynamic drag + Magnus lift) and surface-dependent bounces.
The emphasis is on positioning and shot quality rather than twitch reflexes — *where*
and *how high* you meet the ball matters more than mashing a button.

## 2. Architecture

The game is split into two layers (see `design_docs/refactor-moonbit-layers.md`):

- **Game-logic layer — MoonBit (`logic/`)**, compiled to a JS ES module via
  `moon build --target js`. It owns all state and simulation: ball physics, bounce,
  stroke/serve models, scoring, the CPU AI, and the point/rally/menu state machines.
- **Render/sound layer — JavaScript + Three.js (`src/`)**, bundled by Vite. It draws
  the court, plays Web Audio, renders the DOM HUD/menus, reads input, and exposes a
  flat FFI API the logic layer drives.

**Determinism.** All randomness flows through a seeded RNG (`logic/rng/`,
mulberry32 + Box–Muller gauss) rather than `Math.random`, so a given seed and input
stream reproduce a match exactly. Physics is bit-exact between the native and JS
backends (`moon test --target js`).

## 3. Rules & Match Settings

A simplified but faithful subset of real tennis (`logic/rules/rules.mbt`).

- **Points**: 0 → 15 → 30 → 40 → Game. 40–40 is **Deuce**, then **Advantage → Game**
  (traditional advantage scoring; no No-Ad).
- **Match**: a single set of selectable length (**2 / 4 / 6 games**, default 6;
  `Match.target_games`). First to *target* games with a 2-game lead; at *target–target* a
  **tiebreak** is played (first to **7 points, win by 2**).
- **Serve right** alternates every game; the human serves first.
- **Serve side**: Deuce (right) when the game's point count is even, Ad (left) when
  odd. The serve must land in the diagonally opposite service box. **Two faults =
  double fault** (point lost).
- **Lets**: if a serve clips the net but still lands in the correct box, it is a
  **let and is replayed** (`game.js.mbt:let_serve`) — i.e. traditional lets, not
  "play-on".
- **No court changes**: the human always occupies the near (+z) side; the CPU the
  far (−z) side.
- **In/Out**: a point is lost if a struck ball's first bounce is outside the singles
  court, or if it fails to cross the net (bounces on the hitter's own side). A second
  bounce on the receiver's side ends the point. On-the-line is **in** — judged with a
  grace equal to the ball radius (`line_grace = 0.033 m`).

## 4. Court & Surfaces

Court geometry (SI units, Y-up, net plane at z = 0; `logic/physics/constants.mbt`):

| Quantity | Value |
|---|---|
| Court half-length (baseline) | 11.885 m |
| Singles half-width | 4.115 m |
| Doubles half-width | 5.485 m |
| Service line (from net) | 6.40 m |
| Net height — centre / post | 0.914 m / 1.07 m |

Three surfaces set the bounce. `ey` is the vertical restitution at the ITF drop-test
impact speed; `μ` is the sliding-friction coefficient applied as a Coulomb impulse:

| Surface | `ey` | `μ` | Feel |
|---|---|---|---|
| **Clay** | 0.81 | 0.80 | slow, high bounce; topspin kicks, slices check |
| **Hard** | 0.75 | 0.56 | medium pace, true bounce |
| **Grass** | 0.66 | 0.38 | fast, low; slices skid, big serves dominate |

Restitution falls with impact speed
(`eyEff = ey · clamp(1 − 0.012·(|vy_in| − 7.1), 0.65, 1)`), so hard-hit balls rebound
proportionally lower — a non-rigid-ball effect anchored to the ITF test.

## 5. Ball Physics

Per-frame flight integrates gravity, aerodynamic drag, and Magnus lift at a fixed
`dt = 1/240 s` (`logic/physics/`):

| Quantity | Value |
|---|---|
| Gravity `g` | 9.81 m/s² |
| Ball mass / radius | 0.057 kg / 0.033 m |
| Air density `ρ` | 1.21 kg/m³ |
| Drag coefficient `Cd` | 0.55 |
| Max lift coefficient `Cl_max` | 0.40 |
| Spin-decay time constant `τ` | 7.0 s |

**Global pace.** Every shot's base launch speed is scaled by `pace = 0.64` (slower balls
leave more time to read and position). A runtime `pace_factor` multiplies
this; it is **0.85 while the Assist axis is On/Full** (§8) and 1.0 otherwise, so the
effective pace is `eff_pace = 0.64 × pace_factor`.

## 6. Shot System

### 6.1 Shot types

Five shot types exist (`logic/shots/shots.mbt`, `ShotType`). Each defines a speed
multiplier and a launch-angle band `(speed_mul, θ_min°, θ_max°)`:

| Type | speed_mul | θ band | Role |
|---|---|---|---|
| **Flat** | 1.00 | 0°–16° | fastest, lowest line; finishing shot, highest net/out risk |
| **Topspin** | 0.85 | 10°–32° | arcs over the net and dips; reliable rally staple |
| **Slice** | 0.76 | 1°–16° | slow floater, stays low and skids; buys time |
| **Lob** | 1.00 | 28°–55° | high, deep defensive ball |
| **Drop** | — | 26°–50° | slowest; a backspin touch that floats just over the net and dies short, to pull a baseline-hugger forward |

The human selects **Flat / Topspin / Slice / Drop / Lob** directly. A lob is also
auto-substituted as a forced defensive ball when the player is
*stretched* (reaching at the edge of range) and not already slicing
(`shots.mbt`, `cq.stretched && typ != Slice → Lob`). The CPU may also produce lobs.

Spin RPM is stat- and quality-scaled: Flat `300 + 400·q`; Topspin
`(2200 + 2600·spn/100)·(0.5 + 0.5·q)`; Slice `−(1500 + 1800·slc/100)·(0.5 + 0.5·q)`;
Lob a light `500`; Drop a heavy backspin `−slice_rpm·(0.55 + 0.45·q)·0.9`. Slice also
gets a touch of vertical-axis spin so it drifts toward the contact side. Drop and Lob
use an absolute touch speed (Drop `(12 + 4·slc/100)·eff_pace`, the slowest stroke;
Lob `(15 + 4·pow/100)·eff_pace`) rather than the flat-speed model, and Drop targets a
short `~2.2 m` past the net instead of the rally depth floor.

### 6.2 Input & the charge / Perfect-Hit mechanic

Rally strokes are **hold-to-charge** (`logic/game/game.js.mbt:update_human_charge`,
`src/input.js`):

- **Keyboard**: move with the Arrow keys; **hold** **Z/J = Flat, X/K = Topspin,
  C/L = Slice, V = Drop, S = Lob** to build charge, and **release** to swing; **Space** tosses/serves.
- **Touch**: an analog thumbstick (left) to move; **hold** the single **SHOT** button
  (right) to charge and release to hit — the shot type is chosen **at random** at the
  start of each charge.

**Charge.** While a shot key is held, charge `c` builds 0→`charge_max = 1.25` over
`charge_time = 0.8 s`. The launch speed is multiplied by `power = 1.0 + 0.25·c` —
**charge is a bonus, not a tax**: a no-charge tap is a **full, reliable shot** (1.0×,
the same baseline the CPU uses, so it clears the net and lands in), and holding longer
gives progressively more power (up to 1.3125× at max charge) with no penalty.
After contact, movement is nearly halted (`stiff_factor = 0.12`) for
`stiff_dur = 0.35 s` (post-impact stiffness).

**Release & Perfect Hit.** Releasing fires the swing, which makes contact in the existing
forgiving window (`swing_contact_t = 0.18 s ± swing_window = 0.09 s`; the CPU is exact).
If the contact lands in the core (quality `q ≥ 0.90`), it is a **Perfect Hit**: speed
×1.08, spin ×1.12, and aim error ×0.6, plus a gold cue and a bell (`sfxPerfect`). A
**Safety Hit** auto-fires if you hold too long and the ball is about to escape (it has
passed you horizontally, or dropped below `safety_drop_y = 0.7 m` while no longer closing
faster than `safety_approach_rate = 3 m/s`) — it forgoes the Perfect bonus but keeps the
rally alive. Releasing with the ball out of reach **whiffs** (a `0.25 s` cooldown).

A **charge bar** (`host_charge`) shows the build-up as a fraction of `charge_max`; longer
charge = more power with no downside. The CPU charges a little when it attacks (never on Easy);
**Assist=Full** auto-charges and auto-releases at the sweet spot.

**Charge enhancements** (scaled by `cc = clamp(charge, 0, 1)`)
amplify each shot's identity (`shots.mbt`):

- **Topspin** — spin ×`(1 + 0.6·cc)` and the cross-court target widens ×`(1 + 0.7·cc)`
  (clamped to the sideline). A **short-angle attack** triggers when the contact is high
  (≥1 m), angled (aiming sideways), and not jammed (incoming `< 22 m/s`): the landing is
  pulled toward the service line by up to `5.5·cc m` (floored at 4 m from the net) and the
  ball is driven lower and faster — a sharp dipping winner.
- **Lob** (chosen by the human) — the height asked for is `lob_height + lob_height_charge·cc`
  (5 to 8 m; drag takes about a tenth off) and the target moves up to `lob_depth_charge = 1.4 m`
  deeper. Contact quality decides how much of that comes off (`lob_apex`): a poor contact leaves
  the ball at `lob_height_poor = 3.2 m`, `lob_depth_poor = 5.5 m` past the net. At full stretch it is
  never lower than the forced lob. The CPU's lobs keep their fixed arc.
- **Slice** — backspin ×`(1 + 0.6·cc)` and the target extends up to `2·cc m` deeper toward
  the baseline, pinning the opponent back.

### 6.3 Contact quality (core mechanic)

Where you meet the ball determines shot quality `q ∈ [0,1]`, the product of three factors
(`shots.mbt:contact_quality`); `q` also gates the **Perfect Hit** (§6.2, `q ≥ 0.90`). The
ideal contact is the ball at **waist height (0.85 m)**, an **arm-plus-racket length to the
side (0.65 m)** (`constants.mbt:ideal_contact_h/_r`):

- **`q_dist`** — distance from that ideal side-offset. A flat "1.0" band runs from
  0.30 m out to **0.90 m** (0.65 + 0.25), then falls off to the reach limit; jamming the
  ball against the body (closer than 0.30 m) caps quality below 1.
- **`q_height`** — penalty for meeting the ball away from waist height (tolerance band
  ±0.30 m, then a falloff capped at 0.55).
- **`q_speed`** — fast incoming balls are harder: `clamp(1 − (v_in − 18)/55, 0.65, 1)`.
  Above ~18 m/s of incoming pace, poor posture starts to bite.

Reach scales with the `rea` stat — `(1.25 + 0.25·rea/100)·1.5`, i.e. **≈ 2.08–2.21 m**
across the roster (theoretical 1.875–2.25 m); the human gets +0.2 m grace.
A **whiff** (no contact, ball plays on) occurs when the ball is out of reach
(`d > reach`) or above the overhead limit (`h > 1.15 + reach`).

Two of the human's shots reach further (`shots.mbt:reach_extra`; the CPU is never eased):

- **Slice**: `slice_reach_extra = 0.35 m` more, for getting a far ball back.
- **Smash**: `smash_reach_extra = 0.6 m` more, sideways and up, so only a good lob clears a
  player at the net.

The extra reach is a last resort: while the ball is still coming into the ordinary reach, the
swing waits for it (`attempt_contact`, `can_wait`). The reach circle and sphere keep showing
the ordinary reach.

A **flat groundstroke** then waives `flat_forgive = 65 %` of its remaining quality loss:
it has no spin to bring a loose contact down, so it gets the widest hitting zone. The human's
**slice** waives `slice_forgive = 50 %`: it is the low-risk shot from a bad position.

Low `q` widens the error model: lateral/depth aim noise and a small speed/spin jitter
all scale with `(1 + 2.2·(1 − q))`, so "hitting hard from a bad position" sprays the
ball. This is the central risk/reward dial.

**Hit effect.** When the human's racket meets the ball (strokes, volleys, smashes and
serves), a short burst appears at the ball (`host_hit_fx` → `src/entities/hit-effect.js`).
One index sums up how good the shot was (`shots.mbt:shot_index`):

```
contact = (q − 0.2) / 0.8            (0..1; the human's q is never below 0.2)
index   = contact × (0.6 + 0.4 × charge)      (halved on a mishit)
```

The hitting point leads: a clean hit without charge gives 0.6, with a full charge 1.0, and
charge cannot make a poor hit look good. For a serve, `contact` comes from the accuracy of
the power meter and `charge` is its power. The colour runs continuously from blue (0)
through pale yellow (0.45), yellow (0.62) and orange (0.8) to red (1), at about half opacity
so that the ball and the court stay visible; the size only goes
from 85 % to 115 %. The index is feedback, it does not feed back into the shot.

### 6.4 Shot placement & aim

A per-type default landing depth (Flat 6.5 m, Topspin 8.0 m, Slice/Lob 5.5 m, pulled
slightly shorter at low `q`) is offset by the movement keys held at contact
(`shots.mbt`):

- **Left/Right** (A/D, or aim direction): up to **±2.8 m** laterally.
- **Deep/Short** (W/S): up to **±2.4 m** in depth.
- The target depth is clamped to the court (≈ 4.5–11.2 m from the net before error),
  and aim error can still push a line-seeking ball out — aiming the lines is riskier.

### 6.5 Mishit, fast-ball jam & counter

Two effects produce a weak return (`shots.mbt`):

- **Posture mishit** — on *poor contact* (`q < 0.3`), with probability **0.35** (0.15 with
  Assist on), the return is slowed (×0.55), spin-stripped (×0.3) and yaw-skewed.
- **Fast-ball jam** — incoming pace above `jam_threshold = 26 m/s` jams the return,
  scaled by **shot-type weakness** (Slice 0.35 → Flat 0.60 → Topspin 1.00 → touch 1.30),
  reduced by **charge prep** (`×(1 − 0.7·cc)`) and good **posture** (`×(0.5 + 0.5·(1 − q))`).
  A high `jam` slows the ball (×`(1 − 0.55·jam)`), kills spin, lofts it up and lands it
  short — a sitter (flagged a mishit above `jam = 0.3`). So a full topspin swing breaks
  down against pace while a **slice block** handles it; charging early tames the jam.

**Counter / redirect.** Conversely, a *clean* hit off pace comes back faster: a
`counter_gain` of **0.30** (Flat/Slice) or **0.12** (Topspin) × the excess pace × `(1 − jam)`
× `q` is added to the launch speed — you borrow the opponent's pace. Normal rally speeds
(≤ ~26 m/s) trigger neither effect.

### 6.6 Smash

Hitting **Flat** at a high contact (**≥ 1.7 m**) in the **forecourt** (within
`smash_forecourt = 8.5 m` of the net) becomes a **Smash** (`shots.mbt`): the launch speed
jumps to `smash_speed(pow) = (42 + 10·pow/100)·eff_pace` and is only lightly
quality-dependent (`×(0.8 + 0.2·q)`), with a flat/downward launch band (−14°…2°) to slam
the ball down — charge still adds up to +25 %. It is the finisher for high bounces and
short lobs; the same high ball at the baseline is just a weak high flat. `Stroke.smash`
drives a "SMASH!" cue.

### 6.7 Volley (net play)

**Any stroke** taken **out of the air** (the ball has not bounced, `ms.bounces == 0`)
within `volley_forecourt = 7 m` of the net is a **Volley** (`shots.mbt:is_volley`
→ `compute_stroke`; Lob and Drop keep their own arc): a punch with **restrained power**
(×`volley_speed_mul` 0.9, a little more from above the shoulder; charge is neutralised),
**backspin** (`volley_backspin_rpm` 2000, ×1.4 with Slice) that holds it on a straight, low
line, and **much tighter aim** (error ×0.4). It skids off the court: met between 0.6 and 1.1 m
it comes up to 0.45-0.6 m, where it used to come up to 1.3-1.7 m (flat) or 0.9 m (slice).

Digging that ball out is hard. After the bounce of a volley, contact below `volley_low_h`
0.75 m loses quality, up to `volley_low_loss` 50 % at 0.25 m (half of that for the human with
assist on). It applies to both sides. A high forecourt flat still prefers the Smash (§6.6).

### 6.8 Dive

A last resort for a ball that running on and swinging will not get (`logic/shots/dive.mbt`, pure rules;
`logic/game` moves the body). Design and measurements: `dives-and-matchday.md`.

- **Take-off**: a press on the run, at any moment of the last 0.5 s (`dive_by_press`), for a ball that a tap or a stroke loaded on the
  spot would not get; or while the dashed ring shows. The player then runs the last steps to the ball by himself and dives as soon as
  it is near enough. Also: letting go of a loaded stroke within a moment of running. It takes the speed of the run along, so
  standing players gain nothing. Not for a ball that was within reach before, or that is going out.
- **Contact** 0.16-0.40 s later, with a fixed low quality (`dive_quality` 0.35): a floating slice, or a lob with LOB.
- **Price**: `dive_down` 1.2 s on the ground, then half speed for 0.4 s.
- The CPU dives by the same rules, on Easy 50 %, Normal 80 %, Hard 95 % of the time.
- `dives`: 0 off, 1 human, 2 CPU, 3 both (default). With 0 match reports are as before dives existed.

## 7. Serve

### 7.1 Serve types

Three serves (`logic/shots/serve.mbt`, `ServeType`), each `(speed_mul, θ_min°, θ_max°)`:

| Type | speed_mul | θ band | Tactics |
|---|---|---|---|
| **Flat** | 1.00 | −6°–4° | fastest, lowest margin; primary 1st-serve weapon |
| **Slice** | 0.84 | −4°–6° | bends the receiver wide to open the court, stays low |
| **Kick** | 0.64 | 2°–14° | high net clearance, high bounce; the safe 2nd serve |

Serve type is chosen at the hit (the human picks it with the key; the CPU plans Flat/Slice/Kick on
1st serve, Kick on 2nd). The launch speed comes from the **power meter** value `p`:
`serve_power_speed(srv, p) · type_mul`, with
`serve_power_speed = (42 + 36·p)·(0.82 + 0.36·srv/100)·eff_pace` (`constants.mbt`). The shot
solver caps a flat serve at roughly **~47–50 m/s** so it still lands in the box — a clear
jump over the old toss model and, with the new jam (§6.5), very hard to return cold.

**Slice.** It spins about three axes (`serve_slice_*` in `logic/tuning`): 3500 rpm of side spin
bend the flight, 2200 rpm about the line of flight make the bounce break the same way (a ball that
only turns about the vertical axis grips nothing sideways), and 800 rpm of backspin keep it low.
At 105-135 km/h it leaves its first line by about 0.9-1.0 m before the bounce, turns 12-15 degrees in all,
and is about 2.5 m off that line at the far baseline. The start is turned the other way until the
simulated flight comes down on the target, so the bend costs no accuracy.

**Motion.** `SERVES` in `src/entities/player/motions.js` has one per type. *Flat*: straight up and
through the ball, the palm turns out, down past the hip of the free arm. *Kick*: under a ball that is over
the head, deeper knees and arched back, up across the ball with the chest still sideways, out to the
racket side. *Slice*: upright, round the outside of the ball edge first, on across the body. The
toss is the same; the key that tosses picks the motion, and if the serve is then hit as another
type the player slides over to that one (`serveAs`).

**Playing hand.** The human can be left-handed (HAND row, `Game::sel_left`, kept in
`localStorage` as `playingHand`). The logic mirrors which side is the forehand, the toss and the
slice, and the CPU looks for the backhand on the other side (`Ai::foe_hand`); the player on screen is
the mirror image. The CPU is always right-handed.

### 7.2 Serve control — the power meter

Serving uses an **oscillating power meter** (`game.js.mbt`, `host_gauge "power"`):

1. After being placed, the server may shift laterally within the serve side for angle.
2. Press **Space** to toss. A horizontal meter then **oscillates 0 → 1 → 0** with period
   `serve_meter_period = 1.2 s`.
3. Press a serve key (**Z/X/C** = flat/kick/slice) to **lock** the meter value `p` and hit.
   - **Sweet spot** `p ∈ [0.70, 0.88]` — fast *and* accurate (full `acc = 1`).
   - **Below** 0.70 — speed and accuracy scale down together (safe but slow).
   - **Overpower** `p > 0.88` — still fast but accuracy collapses
     (`acc → 0.35`), so faults spike.
4. After serving, movement is briefly locked (post-serve recovery), longer for harder
   serves — fast wide serves leave you out of position.

### 7.3 Faults

A serve missing the box is a **fault**; the first fault drops you to a 2nd serve, a
second fault is a **double fault** and loses the point.

## 8. Assist System

A player-side **Assist axis**, decoupled from CPU difficulty and chosen at the title
(`logic/assist/`, default **On**):

- **Off** — classic balance.
- **On** (default) — slows the ball (`pace_factor = 0.85`, a "slow-mo approach" feel),
  and widens the human's forgiving bands: the `q_dist` outer band grows to 0.65 + 0.40 m,
  the height tolerance to ±0.45 m, the `q_speed` floor rises to 0.80, and the mishit
  chance halves (0.35 → 0.15).
- **Full** — On, plus auto-swing and gentle positioning magnetism toward the ideal
  contact spot.

The CPU is **never** eased by Assist.

## 9. AI

### 9.1 Behaviour (`logic/ai/ai.mbt`)

- The AI moves to the ball's **predicted landing point** after a reaction delay, then
  returns to a home position near the centre of its baseline when not hitting.
- It **re-reads** the prediction periodically with an error that **shrinks as the ball
  nears**, so it converges on the real landing spot.
- **Letting outs pass** (`out_letgo_prob`): if the predicted landing is past a line, the AI
  lets it go with a probability that depends on how far out it is and on difficulty — a
  **clear out** (>0.6 m past the line) is let go ~95 % of the time, a **borderline** out is
  judged better at higher difficulty (Hard 0.92 vs Easy 0.35), and an in ball is always
  played. So a strong CPU wins the point on your out balls; a weak one chases them.
- **Serve-return positioning** (`return_shift_factor`): the CPU receiver shifts toward the
  served box, more sharply at higher difficulty (Hard 1.7× vs Easy 1.05× the box-centre
  offset).
- **Net rush**: on a short, slow ball (`should_rush_net`), behind an approach shot, or now
  and then behind its first serve, the AI comes in, waits at `z = -4.6` and **volleys**:
  near the net `sample_hit_points` also offers it the ball before the bounce.
- **Playing style** (`Play` in `logic/ai/tactics.mbt`, chosen on the setup screen): the baseliner
  never rushes and volleys only when a short ball has left it at the net; the all-rounder is the
  net rush described above; the serve-and-volleyer hits every first serve flat, follows it in, does
  so behind about half of its second serves, and approaches on every attacking ball inside 11 m.
  Stats, speed, errors and reactions are the same for all three.
- **Waiting** (`waiting_spot`): it covers the angles from your side of the court, leans
  towards your favourite reply, drops back after a scramble, and at lower levels recovers
  only part of the way.

#### Choosing a ball (`logic/ai/tactics.mbt`)

1. **Read the situation** (`read_phase`): on the run (*Defend*), hurried but close
   (*Rushed*), in a neutral rally (*Build*), with time or a short ball (*Attack*), or taking
   it out of the air (*AtNet*). A weaker player sometimes misreads it.
2. **Follow or start a combination** (`patterns`): crosscourt until the line is open, slice
   then speed up, one corner then behind you, height then a drop then over your head,
   approach the weak wing and finish at the net. Being put on the run ends the plan.
3. **Score every type and target** and draw from the scores (`choose_stroke`): how natural the
   shot is in that situation, the space you leave, the ball behind you when you are already
   running, your weaker wing, the plan's next step, today's taste, and a dislike of hitting
   the same ball again and again. If you come in it lobs or passes; if you camp deep it
   drops. If you move a lot after it has decided, it may change its mind.
4. **Add charge** when attacking, and vary the pace when not.

It **remembers** (`Mind`): how often each of your wings fails and whether you go crosscourt or
down the line (old news fades), what it served last, and the score. A big point tightens a
nervous player's swing and aim; a lead makes a good one bolder. Each match it draws a
slightly different taste, so two matches do not feel alike.

**Serves** mix flat, slice and kick, avoid the same spot over and over, look for your weaker
wing, sometimes take pace off, and are not tossed at a fixed beat.

### 9.2 Difficulty

Difficulty changes **only the CPU brain**, never the character's stats. Two tables: how
well it executes (`ai.mbt:difficulties`) and how it thinks (`tactics.mbt:skill_by_id`).

| | `pos_err` | `jitter` | `react` (s) | `speed_mul` | `serve_q` | `choice_noise` |
|---|---|---|---|---|---|---|
| **Easy** | 2.0 | 2.0 | 0.55 | 0.70 | -0.10 | 0.20 |
| **Normal** | 1.0 | 1.0 | 0.22 | 1.0 | 0.0 | 0.15 |
| **Hard** | 0.35 | 0.5 | 0.06 | 1.10 | 0.08 | 0.10 |

(`pos_err` = read accuracy, `jitter` = swing-timing variance, `react` = reaction delay,
`speed_mul` = foot speed, `serve_q` = serve-toss quality offset, `choice_noise` = randomness
of a shot choice.)

| | plays combinations | reads the situation | uses your weaknesses | charge | recovers | goes to net | nerves |
|---|---|---|---|---|---|---|---|
| **Easy** | 10 % | 55 % | never | none | half way | rarely | tight |
| **Normal** | 40 % | 85 % | half | a little | mostly | sometimes | some |
| **Hard** | 75 % | always | fully | more | fully | often | hardly any |

### 9.3 Characters / personas

Five personas (`logic/shots/characters.mbt`), each with eight 0–100 stats
**pow / spn / slc / srv / spd / ctl / rea / net** (power, spin, slice, serve, speed,
control, reaction, net-tendency). The CPU plays with the same physics, a shot-selection
bias from its `style`, and a net-rush threshold from `net`. The JS UI shows these stats on
the persona cards.

| Persona | Archetype | pow | spn | slc | srv | spd | ctl | rea | net |
|---|---|---|---|---|---|---|---|---|---|
| **Boom** | Big Server | 85 | 45 | 50 | 96 | 55 | 58 | 88 | 55 |
| **Rojo** | Spin Grinder | 74 | 96 | 55 | 62 | 82 | 70 | 60 | 22 |
| **Dash** | Counterpuncher | 55 | 65 | 60 | 50 | 96 | 88 | 55 | 35 |
| **Sly** | Slice Specialist | 60 | 38 | 95 | 74 | 72 | 80 | 70 | 58 |
| **Ace** | All-Rounder | 74 | 72 | 70 | 74 | 74 | 74 | 70 | 45 |

## 10. Camera & Visual Hints

Three views (`src/camera.js`), changed with `B` and remembered: **court** (default; 6 m up, 8 m behind the
player, 50 degree lens; higher on an upright phone), **high** (9.5 m up) and **eye level**. While the ball is dead the
picture may cut to the winner of the point or show a replay with the recorded poses. See `view-and-presence.md`, also for the sky,
the light and the gamepad. Ball and players are drawn between the last two of the 240 steps per second, so motion is even at any
refresh rate. Several on-court aids are rendered (`src/entities/ball.js`, `src/render-host.js`, `src/ui.js`):

- **Yellow landing ring** — where the incoming ball will first bounce.
- **Trajectory dots** — the incoming path: **yellow** down to the bounce, **cyan** for
  the arc after it, with a **big orange dot** at the waist-height point of the arc (the
  ideal place to meet the ball).
- **Cyan sweet-spot ring** — the spot to stand for a clean contact.
- **Convergence / countdown ring** — shrinks as the ball approaches and turns **green**
  when your timing is right ("hit now").
- **Reach circle** — a circle on the court that is **blue** normally and turns **pink**
  (with a rising tone) when the ball enters your striking range.
- **Reach sphere** — within ~8 m of the net the same range is also drawn as a translucent
  sphere around the player (centre 1.15 m up, radius = reach; a smash gets 0.8 m further than
  that, §6.3), in the circle's colours, so
  a ball that is too high can be told from a swing that is early or late.
- **Dashed ring** round the reach circle (`host_dive_cue`) — the best possible run would not get to this ball, a dive does, and there is
  time left to press (`ring_lead` 0.45 s).
- **Open-court highlight** (`host_open_court`, `open_court_enabled`) — a translucent green
  patch on the side the CPU has vacated while you're on strike, marking where a winner is.
- **Move-hint arrow** — points toward the sweet spot (turns into a green ◎ when you're on
  it), since it can sit behind the camera.
- **Gauges** — vertical **toss** and **height** gauges and a **timing** meter during the
  serve/strike, with coloured sweet-spot bands, plus a **charge bar** that fills while a
  stroke is held, filling smoothly — longer charge = more power (§6.2).

## 11. UI

DOM-based, drawn by `src/ui.js`:

- **Title flow**: select **Difficulty**, **Surface** (Clay/Grass/Hard), **Persona**
  (radar-chart cards), **Set length** (2/4/6 games), **Assist** level and playing **hand**, then start.
- **Scoreboard**: games, points, both player/opponent names, a 2nd-serve indicator, and
  a tiebreak indicator.
- **In-game HUD**: a permanent compact **control guide** on the screen edge, the serve/
  strike **gauges**, and a **point-resolution banner** (e.g. "FAULT", "DOUBLE FAULT",
  "LET").
- **Pause** (`host_show_pause`): **Esc** during a match opens a Resume/Quit modal and
  **physically pauses** the simulation (`fixed_update` early-returns while `paused`).
  Resume (Esc/P) returns to play; Quit needs a confirming second click (Q).
- **Match end**: Win/Loss, the final games score and the **difficulty**, a **stats table**
  (Winners, Unforced errors, Double faults, 1st-serve %, Net points won, Avg rally length,
  Distance run — both players; `game.js.mbt:stats_string` → `host_show_results`), a
  **Rematch** button (or **R**) that restarts with the same settings, and a prompt back to
  the menu.

The stats are accumulated through the match in a `MatchStats` record on `MatchState`,
instrumented at the point-ending sites (`record_winner`/`record_error`, double faults,
first-serve in/out, per-frame running distance, per-point net-point outcomes and rally
length).

## 12. Audio

Sounds are **rendered at start-up** into short buffers by `src/sound/synth.js` (plain
arithmetic, no Web Audio, so `npm run sound:check` can render and measure them in Node)
and played by `src/audio.js`. The only audio file is one bundled racket hit; beside it is
`kemar.bin`, the measured response of a dummy head's ears.

- **Impacts are modelled, not beeped**: a short contact force drives the resonances of what
  touches (strings, frame, ball shell, net cable, sole), plus the noise of felt, grit or
  cords. A harder hit has a steeper force, so it is brighter and not only louder. Each
  sound exists at three strengths in 2-6 variants, and the same one never plays twice in a row.
- **Hit**: string bed + frame + felt, shaped per shot type (spin shots brush, touch shots
  are soft), with the recorded hit laid under it at its natural pitch. A **mishit** rings
  the frame; a **Perfect Hit** adds a bell (`sfxPerfect`).
- **Bounce**: a hollow "pock" per surface. **Net**: a dry slap and cable shiver on the tape,
  or a soft thump and rustling cords in the mesh (`host_sfx_net(speed, tape, x)`).
- **Feet**: `animator.touchdowns` reports each foot arriving on the court, so steps follow
  the run cycle, and jumps (split step, serve, smash) get a **landing** scaled by the fall.
  Braking or turning hard squeaks on a hard court.
- **Place**: every sound of the court is heard as by somebody standing where the player stands
  (`src/sound/space.js`): with headphones it comes from ahead, beside or behind, the four walls
  answer from where they are, and the far side is softer, duller and has more echo. Reasons and
  numbers: `design_docs/binaural-sound.md`.
- **Crowd**: murmur, applause made of single claps, and groan / ooh / cheer from many voices.
- **Matchday**: the server's ball on the court before the toss, a body landing after a dive, and spectators clapping in
  time before the first break point of a game and the first match point.
- **Game cues** (out, fault, menu, reach alert, perfect bell) stay simple tones on purpose.
- **Optional samples**: recorded racket hits in `audio/samples/` (with a manifest) replace
  the rendered ones (see `src/audio/samples/CREDITS.md`).

## 13. Strategic Design Intent (summary)

1. **Placement** — combine the shot types with left/right/deep/short aim to move the
   opponent and open the court.
2. **Risk management** — the quality system means "hitting hard from bad posture"
   self-destructs; constantly weigh aiming the lines vs. returning safely.
3. **AI vulnerability** — because the CPU honestly runs to the predicted landing point,
   moving it side-to-side and wrong-footing it work as winning tactics.
4. **Hitting point** — player position + swing timing is what governs shot quality; it is
   the heart of the game.

---

## Appendix A — History

This appendix previously listed the richer design that had not yet been built. **Those
features are now all implemented** and documented in the body above — the Drop shot (§6.1),
the charge / Perfect-Hit / Safety / Whiff mechanic and its topspin/slice
enhancements (§6.2), Smash (§6.6) and Volley (§6.7), the fast-ball jam + counter model
(§6.5), the oscillating serve power meter (§7), the smarter AI — net-rush + net-tendency
stat, serve-return positioning, probabilistic out-tolerance, and the lob/drop tactical
rules (§9), match-stats tracking + the expanded match-end screen with Rematch and the
difficulty readout (§11), radar charts, the set-length selector, the open-court highlight
(§10), the pause modal, and the 5-layer audio engine with IR reverb and a sample hook
(§12). The full pre-implementation design history remains in git (branch `enhance-0615`).
