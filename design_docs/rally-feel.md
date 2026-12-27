# Rally Feel: Exhilaration, Presence and Playability

Status: reviewed by two agents (30 findings, §10), then implemented. Results are in §11.

## 1. Goal and constraints

Make a point more thrilling to win, the stadium more present, and the game easier to
*read and handle* on a phone or a keyboard.

Three constraints come before any idea in this document:

1. **Realism does not go down**, and goes up where it can. Nothing here lets the ball or a
   player do what real ones cannot.
2. **Difficulty does not go down without need.** "Easier to play" means the player knows what
   to do and why the last shot went wrong. It does not mean the game forgives more.
   Shot physics, contact quality, reach, error model, assist and CPU stay as they are. Better
   information will still help people win more; that is the intended kind of easier.
3. **Rendering stays affordable.** The scenery grew in the last change; this one may not add
   more than about 2 % to the triangles, and at most 3 draw calls.

Two items are required whatever else is chosen: walls behind the players, as at the US and
Australian Open, that answer a ball with a thud as loud as it was fast (§4), and a racket
sound that cracks and rings (§5).

## 2. Findings

### 2.1 What other tennis games teach

| Game | Worth taking | Worth avoiding |
|---|---|---|
| Virtua Tennis / Power Smash | Commit early for a stronger shot, then the direction aims (we already do this). Short dead time, so the next point starts almost at once. | VT4 was criticised for weak racket sounds, crowds without atmosphere, players who glide without weight, positioning that forgives too much, and super shots that break the flow. |
| TopSpin 2K25 | A meter that tells how the release was, so a miss teaches something. | - |
| Top Spin 4 | - | Inputs that seem not to register: the player cannot tell a missed input from a missed ball. |

So: feedback on contact, tempo, sound and crowd are where the feel is won. Super shots,
slow-motion specials and more forgiveness are where it is lost.

### 2.2 What this game does today

- **A bad contact shows a number (0-100) and nothing else.** The player cannot tell whether to
  release later, step in or let the ball drop. A swing that misses says nothing at all.
- **Two seconds pass after every point** and cannot be shortened. A replay (about 5.5 s after a
  break or a rally of 8 strokes, up to 18 s for the final reel) cannot be skipped either, and
  the 2 s only start counting when it is over.
- **The ball looks equally fast at 12 and at 45 m/s**: its streak is always 1.5 m long.
- **The best moment is quiet.** An unreturned serve is not called an ace. The ball flies on
  through the stands. The crowd murmurs *louder* while the ball is in play, and a CPU double fault
  earns the same applause as a 14-stroke rally.
- **A long first serve vanishes at its bounce.** The players jump to their places at once.
- **Phones get less than keyboards**: the first-run card explains only keys, the drop shot
  cannot be selected, the suggested shot is not marked, and serving does not vibrate. On a
  landscape phone the minimap covers the shot buttons, and the contact gauge and the Hawk-Eye
  inset lie under the left thumb.
- **The suggested shot is always "slice"**: it is derived from the height of the first hittable point,
  which is about 0.4 m by definition.
- **Switching to another app** leaves the rally running when the player comes back.
- **A smash reaches 0.8 m beyond the sphere** that shows the reach near the net, so the
  player lets go balls that could be smashed.
- Balls crossing the plane of the future walls (scripted human, 587 points): behind a
  player at 0.0-3.3 m height, normal speed 3-30 m/s, median 14-20 m/s; at the sides mostly
  2-5 m/s.

### 2.3 Sound references

No recording of a professional match could be obtained for analysis in this environment, so
the targets come from published measurements only:

- The string bed of a racket rings at about 580-600 Hz, with overtones at about 940-1000,
  1300 and 1400-1580 Hz; the frame bends at about 150 and 410 Hz (Russell, Penn State;
  Cross, Sydney).
- Serve sound gets quieter with spin (r = -0.88) and spin comes with less speed (IJRSS):
  flat and fast is loud and bright, spin is duller.
- Listeners judge louder strokes as harder ones (Canal-Bruland et al. 2018; PLOS One 2019).
- A stadium adds what a bare court lacks: reflections from walls at known distances.

ITF guidance puts the backstop at least 6.40 m behind the baseline.

## 3. Playability

### P1. Say what was wrong with the contact

One word with the shot name, from the cause that cost the most. `q` is the quality before the
human lift and before what a flat or slice forgives.

| Label | When, first match wins |
|---|---|
| `PERFECT` | the existing perfect hit, if q >= 0.90; below that no word, since a flat or slice forgives a lot |
| `HELD TOO LONG` | the automatic swing had to save the shot |
| `FRAME` | the ball was hit with the frame (the existing mishit) |
| (nothing) | q >= 0.75: a sound contact needs no lecture |
| `EARLY` / `LATE` | the distance cost most, and the ball's path passes within good distance: released before / after its closest point |
| `STRETCHED` | the distance cost most, and the path itself was too far away |
| `HIGH` / `LOW` | the height cost most |
| `FAST BALL` | the incoming pace cost most |

Early and late are measured **along the ball's path**, not in front of or behind the player: the offset
from player to ball is split along and across the ball's horizontal velocity. If the quality at the
distance *across* alone is already poor, better timing would not have helped.

A swing that meets nothing shows `MISS` with `EARLY`, `LATE` or `TOO FAR`, but only if the ball was
playable during the whole swing. Letting a ball go that lands out is not a miss. A press and
release while a serve is still on its way to the bounce, which does nothing today and says nothing, shows `EARLY`.

The label is a pure function in `logic/shots` and changes nothing about the shot.

### P2. Shorter waits

- Any shot key, Enter or the SHOT button ends the pause after a point once 0.7 s have passed.
  Without input it stays at 2.0 s. The press is used up: it cannot also toss the ball. The point that ends the match
  keeps its full pause, so a quick tap does not skip the statistics.
- The same keys skip a replay (never a clip that is being recorded) and go on to the next point. A replay
  counts as the pause. It starts 0.8 s after the point, so the wall, the crowd and the celebration are seen first.
- Replays are recorded at a fixed 60 frames per second. On a 120 Hz screen they used to run at a quarter of the speed.

### P3. Phones on a par with keyboards

- First-run card in terms of stick and SHOT; vibration on the player's own serve.
- `DROP` at the left end of the shot picker while rallying. It is used once and then falls back to the previous
  shot, or one drop shot would turn every later stroke into one.
- In portrait the picker sits higher, so that the fourth button does not lie over the stick.
- A landscape layout: minimap scaled to the free height and moved away from the thumbs, contact number
  folded into the shot line at the top, Hawk-Eye inset next to the score.
- The game pauses, and falls silent, when the app goes to the background.

### P4. Suggest the right shot

Slice for a ball that stays low (its arc after the bounce peaks under 0.65 m), flat for a short ball that sits up (bounce
inside the service line, peak over 1.0 m), topspin otherwise. Marked on the phone's picker with a dot above the button,
since green already means "selected".

### P5. The reach shown is the smash's reach, for a smash

While a ball that can be smashed is up near the net *and the flat shot is chosen*, the reach sphere and the pink cue
use the smash reach. The circle for ground strokes and the slice's extra reach stay as they are (the latter on request).

## 4. Walls

### 4.1 Geometry

| | position | height |
|---|---|---|
| Behind each baseline | \|z\| = 18.7 m (6.8 m of run-back) | 3.0 m |
| Beside the court | \|x\| = 10.1 m (existing stands) | 1.24 m |

The four planes form a closed box. The longest reach in the game (a sliced return of serve from \|z\| = 16) is
3.2 m, which could in theory touch a ball behind the wall; in 3400 simulated points no ball was hit beyond \|z\| = 16.8
or \|x\| = 8.7. "No hit beyond a wall" is therefore a check, not an assumption.

### 4.2 Physics (`logic/physics/walls.mbt`)

`hit_walls` runs after `step_ball` in the rally **and after the point is over**, where 11-52 % of the impacts happen.
Predictions, the shot solver and the CPU keep calling `step_ball` alone, so nothing changes in how shots are computed or
read. The rebound is the Coulomb grip/slide contact of the ground, generalised to any normal, with restitution
0.60 at 7 m/s falling with speed the way `effective_ey` does (0.43 at 30 m/s; a padded board gives back less than a hard court)
and friction 0.5. A ball over the top is caught when it comes down to the seats; it makes no dust, bounce sound or
Hawk-Eye there.

### 4.3 Rules

A wall is a permanent fixture: the ball is dead there. After a good bounce the hitter wins the point; before any bounce
the ball was out (a serve: fault). A ball that clears a wall cannot come back either, so the verdict is the same and
falls as it crosses. The winner is always the one the old rule finds; only the moment is earlier.

After a fault or a let the ball now flies on for up to 0.8 s before the players return to their places, so that a
long serve reaches the wall. The time is taken off the CPU's own pause before its serve; a press ends it early.

### 4.4 Sound

`renderWall(power)`: a padded wooden board.

- Board modes at 70-190 Hz (60-90 ms) are the "don". Body modes at about 250, 380 and 520 Hz (35-50 ms) and a felt
  slap up to 1.5 kHz carry it on a phone speaker: with everything below 350 Hz removed, it is at most 9 dB quieter.
- Loudness follows the speed along the wall's normal: gain = 0.06 + 0.95 (v / 28)^1.15, silent below 1 m/s. Wall buffers
  are normalised to equal *energy*, not equal peak, so no jump appears between strengths or variants.
- A milder distance law than for other sounds, 1 / (1 + d / 60): a big board carries. The winner's thud at the far end
  must not be drowned by the ball the player missed.
- The crowd and the call wait 0.3 s after an impact, and the "out" tone is a single short one.

### 4.5 Look

Deep blue panels, a light line at the foot, two dim word marks (the game's own name, no real brands) away from the centre,
where the ball is read against the wall. The far stand is raised to sit on top of the wall, and the side stands run on to the corners.
The near wall consists of single planes facing the court, so a camera behind it sees through, with a dark
backdrop behind it for the replay camera and a little light of its own, since it faces away from the sun. A puff of
felt dust marks the impact, for players who have the sound off.

## 5. Racket sound

The target is a sharp crack, a ringing string bed and a stadium that answers.

- **Crack**: a 1-2 ms broadband burst around 2-5 kHz, growing with power; topspin and slice get less of it.
- **Ring**: string modes at their measured ratios with a longer decay *and* more level, measured on what is actually heard,
  the synthesis with the bundled recording laid over it: at 60-90 ms no more than about 20 dB below the first 10 ms.
- **Quality is audible**: a clean contact has more crack, a longer ring and more echo; a poor one is duller, shorter
  and has more frame in it. The perfect hit is the fullest version of that sound, and its arcade bell drops to a hint.
- **Answer**: one echo per end of the court, from the geometry. For a hit at the listener's end: near wall 35 ms, sides
  60 ms, far wall 185 ms, far stand 210 ms. For the far end the extra paths are short: 20, 33 and 36 ms.
- **Level**: hits rise about 4 dB against the rest, half of it by lowering the rest. No compressor (it would flatten the best
  shots, pump the crowd and add delay); a fixed soft clip that is linear up to 0.8 catches rare overlaps.

## 6. Exhilaration

- **E1 Kick.** On the player's own contact the camera recoils by up to 1 degree and settles in
  0.2 s, scaled by shot quality and pace. Off with reduced motion.
- **E2 Streak by speed.** The streak behind the ball is as long as the ball flies in 80 ms, at least 0.9 m
  and at most 3.4 m, like the blur a camera records. The ball is drawn at least 3 pixels across, growing up to three times for it.
- **E3 Pace of your own shot.** The label becomes `FLAT · 118 km/h`, as serves already show.
- **E4 ACE.** A good serve the receiver never touches is called, for either side, and counted in the statistics (not in practice).
- **E5 Small celebrations.** The existing small fist pump follows a winner, an ace or a long rally won.

## 7. Presence

- **A1 Hush and roar.** The crowd bed falls to 40 % while a point is played and rises when it ends.
  Silence is what makes the ball loud. One function owns the bed's level (setting, tension, hush, rally).
- **A2 Crowd that follows the play.** From the 6th stroke on each stroke lifts the bed a little. A stretched ball that comes back,
  a net cord in a rally and a ball on the line may draw a gasp, not every time and at least 4 s apart. Applause depends on how the point
  ended: little after a double fault, more after a winner, most after a long rally. It fades when the next serve is prepared.
- **A3 The crowd setting covers the whole crowd**, not only its murmur.

## 8. Considered and not adopted

| Idea | Why not |
|---|---|
| Movement while charging | Changes difficulty, and a direction held during a charge is already the aim. |
| Snap to the ideal spot, wider contact bands | Lowers difficulty; "too forgiving" is a known criticism. |
| Super shots, focus gauge, slow-motion winners | Not realistic, breaks the flow. |
| Hit-stop | Time does not stop in tennis; the kick and the sound carry the weight. |
| Dive saves | Real and thrilling, but needs new motions and changes reach; a project of its own. |
| Coloured landing ring (in / out) | Takes a judgement away from the player. |
| Synthetic voice for "Out!" | Cannot be judged by ear here; a bad voice is worse than the beep. |
| Press and hold a picker button to charge that shot on a phone | Promising, but it changes what a tap does; needs trying by hand. |
| A shuddering wall panel | The puff and the sound are enough. |
| Faster balls | Changes the balance of every level. |

## 9. Verification

- **Same game underneath**: with the walls switched off (`walls` = 0 in the tuning registry) and no skip input, the match
  reports must be byte-identical to the build before this change, for easy, normal and hard and for the human tape. The
  27 CPU goldens turned out to be three matches on Easy, because the runner's menu rows were out of date; that is
  corrected first, so the reports really cover the levels.
- **Walls**: unit tests for restitution, spin, fly-over and corners. In play: no hit beyond a wall plane.
- **Difficulty**: scripted human against each level before and after: points won, own errors, winners, rally length, with
  95 % intervals. It cannot read labels, so it covers the walls only.
- **Sound**: `npm run sound:check` extended to the wall (energy x gain rises steadily from 2 to 28 m/s, full band and
  above 350 Hz, across the strength limits and all variants) and to the ring; no clipping when sounds overlap.
- **Pictures** of the far wall, the replay view, the bird's-eye view and the phone layout in a real browser engine.
- **Load**: ms per frame, triangles and draw calls for three cameras before and after.

## 10. Review

Two agents reviewed the draft against the code, one for logic, rules and difficulty, one for experience, sound and
rendering. What changed because of it:

| Finding | Change |
|---|---|
| Walls "in live play only" would have dropped a third to a half of the impacts | also after the point (§4.2) |
| A long serve vanishes at its bounce, so the loudest wall hits never happen | the ball flies on after a fault (§4.3) |
| No rule for a ball that clears a wall | verdict as it crosses (§4.3) |
| "In front / behind" gives wrong advice for 14-23 % of off-centre hits | measured along the ball's path (P1) |
| "Clean" could only have praised holding too long; no neutral range; frame hits unexplained | new label table (P1) |
| `MISS` would fire when nothing was missed | conditions added (P1) |
| The suggested shot is always slice | fixed at the source (P4) |
| The thud's energy below 190 Hz is lost on a phone; peak scaling breaks loudness against speed | body modes, equal energy (§4.4) |
| The far thud is the quietest and is masked by crowd and beeps | own distance law, delayed crowd (§4.4) |
| A compressor would flatten the best shots | soft clip instead (§5) |
| The check measured a hit nobody hears; contact quality was inaudible | measured on the mix; quality in the sound (§5) |
| Echo delays were right for one end only | one echo per end (§5) |
| New texts and buttons on a phone layout that already overlaps | landscape layout (P3) |
| Kick invisible at 0.35 degrees; streak shorter than today for most balls | 1 degree; 80 ms, 0.9 m minimum (§6) |
| "Every 4th stroke" gasps sound mechanical; the crowd setting only covered the murmur | events with chance and a gap (§7) |
| Side stands end before the wall; a solid near wall blocks the broadcast camera | corners closed, one-sided near wall (§4.5) |
| The goldens test three easy matches | runner corrected, all levels compared (§9) |

Not taken over: holding a picker button to charge, and a shuddering wall (§8).

## 11. Results

**Same game underneath.** With `walls` = 0 the reports of 12 CPU matches (3 levels, 4 seeds) and of the human tape are
byte-identical to the build before.

**Difficulty.** A scripted human that charges, picks shots at random and is off by a random distance and time, 40 matches of
220 s per level; 95 % intervals are about +-3 points:

| | points won before | after | own errors in rallies before | after | strokes per point |
|---|---|---|---|---|---|
| Easy | 79 % of 1108 | 80 % of 1180 | 21 % | 19 % | 1.4 -> 1.4 |
| Normal | 35 % of 865 | 38 % of 917 | 25 % | 28 % | 3.2 -> 3.2 |
| Hard | 25 % of 905 | 25 % of 956 | 29 % | 33 % | 2.9 -> 3.0 |

**Walls.** 0.9-1.0 impacts per point on every level, up to 31.6 m/s, and no hit beyond a wall
(furthest \|z\| 17.0 m, \|x\| 8.8 m).

**Sound.** The mix was rendered offline and measured, not judged by ear. Hits are 2-3 dB louder, their echo
0.3 s later is about 9 dB louder, and a poor contact keeps its old level and loses the echo. The thud rises steadily with
speed: far wall -39 dB at 4 m/s, -27 dB at 18 m/s (as loud as the opponent's stroke), -23 dB at 28 m/s. A serve,
the hardest thud, applause and cheers at the same instant peak at 0.73 of full scale.

**Load** (WebKitGTK, software renderer, 960x540, mean of two runs, before -> after): rally 110 -> 107 ms, net 110 -> 108 ms,
bird's-eye 108 -> 99 ms per frame. One more draw call, -0.6 to +0.7 % triangles, one more texture. Only the ratio means
anything; no real device was measured.

**Code review.** A third agent read the finished code and reported 10 findings. Fixed: the MISS note was wiped by the point
message; a pause right after a big point froze its replay; the final reel could end before the match point (now the best
three clips); `DROP` over the stick in portrait; an ace got thin applause; no hush in stroke practice; ball size in replays;
the murmur stayed off after the crowd setting went to Off and back; stale comments. The missing word on a merely forgiven perfect hit is
intended (P1).

**Not checked**: how the sounds feel to a listener, a real phone, vibration, and a real GPU.
