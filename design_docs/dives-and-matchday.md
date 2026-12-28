# Dives and Matchday: the Last Metre, and a Court with People on It

Status: reviewed by two agents (30 findings, §10), implemented, code reviewed by a third (10 findings). Results are in §11.

Third round of work on how the game feels, after `rally-feel.md` (contact words, walls, racket sound, tempo) and
`view-and-presence.md` (sunny court, closer view, replays, handling).

## 1. Goal and constraints

A point should be more thrilling to play, the match more like one that is really being held, and the game easier to handle.

1. **Realism does not go down**, and goes up where it can.
2. **Difficulty does not go down without need.** What a player gains is a chance that costs something, the CPU gets the same,
   and the effect on points won is measured on every level (§8).
3. **Rendering stays affordable**: at most 3 more draw calls and 2 % more triangles in a rally. No new shadow rendering.

## 2. Findings

**What Virtua Tennis / Power Smash has and this game does not.** The two rounds before took its low camera, large players and short
dead time. What is left is its best known picture: **a player throws himself at a ball that is already past, gets it back, and
has to be on his feet again before the answer comes.** A guide to VT3 describes both sides of it: opponents dive for well placed shots and
send up a lob; the one who made them dive should use it, and whoever dives at everything pays for it. Both earlier documents
listed dives as "real and thrilling, but a project of its own". This is that project.

**Where points are lost here.** Share of all points that end with a clean winner of the CPU passing the player 2.34 (the ordinary reach) to 3.4 m away.
Three scripted players that differ only in when they plant their feet and press (12 matches of 220 s each):

| pressed ... before the ball arrives | Normal | Hard |
|---|---|---|
| 0.9 s | 20 % | 29 % |
| 0.5 s | 4 % | 9 % |
| 0.35 s | 3 % | 3 % |

Two things follow. Pressing too early roots the player to the spot; that is the game's central decision and stays. And whoever keeps running does
get to most balls, but **a stroke on the run brakes the run to 45 %**, so a sprint that would have got there ends in `MISS TOO FAR` with
a player who gently waves at the ball. A real player would leave the ground.

**What is missing around the court.**

- **Nobody works at this match.** 1500 spectators look at a court without umpire, ball kids or a bench.
- **The server stands like a post** for one to two seconds, and has no ball in the hand until it is suddenly in the air. The bouncing of the
  ball in a silent stadium, the best known sound of tennis apart from the hit, is missing. It would also be drowned: the crowd only goes quiet at the toss.
- **The crowd does not know the score.** Before a match point it murmurs a little louder, that is all.
- **A match begins with a cut** from a menu to the first serve.
- **The game forgets how it was played.** Difficulty, CPU style and set length go back to their defaults with every visit.

## 3. D1. The dive

### 3.1 For the player

- **No new button.** Tap a stroke at full run. If the swing alone would not get there but a dive will, the player dives.
- **It needs the run.** Whoever stands still, or planted the feet long ago, has no momentum and gets hardly further than usual. Holding the button never
  starts a dive.
- A dashed ring round the reach circle, and a short rising sound, say "tap now and you get it with a dive": dim = in a moment, bright = now.
  The tap itself takes off, not the letting go: a finger stays down for some 80 ms, and by then most of these balls are gone. A tap in the dim ring dives as soon as that is possible.
- What comes back is a block, not a drive: a floating slice, or a lob if LOB is chosen, the classic way to buy time. Left and right
  can be aimed; charge adds nothing.
- Then the player is **on the ground**: no movement for 1.2 s after the contact, half speed until 1.6 s. The other side has an open court.
- The top line says `DIVING SAVE`; the stands react. A point won after a dive is worth a replay that shows the dive.
- **When the CPU dives**, the open side is marked at once, as it is for a CPU caught out wide.

### 3.2 Rules (`logic/shots/dive.mbt`, pure; `logic/game` calls it)

The ball is flown ahead with the same step the rally uses, up to its second bounce or the wall, twice: when the button goes down on the run (the ring asks the
same question every frame), and when a loaded stroke is let go.

| | |
|---|---|
| Needed | on the run: running on at full speed the way the stick points, and swinging then, would not get there either. On letting go: that swing would not. Any place on the way counts, so nobody dives for a ball that he would run past |
| Not after sleeping | the ball has not been in reach since the opponent's stroke. **A ball that was there to be hit is not saved by a dive** |
| When | contact 0.16-0.40 s ahead, at 0.1-1.5 m height, at least 1 m from the net; not for a ball that is about to land out |
| How far | the body has to come within 1.9 m of the ball (arm, racket and a stretched trunk). It flies at most `v t + (3 + 1.4 v) t^2`, never more than 3.6 m; `v` = the speed towards the ball when the button was pressed, fading to nothing over 0.4 s of standing |
| Where | the body stays inside the players' area and 1.9 m from the net |
| Quality | fixed, after all allowances: 0.35 for a contact 0.20-0.32 s ahead, 0.27 at the ends of the window. An ordinary stroke at the edge of the reach has 0.2-0.45 |
| Not | on the return of serve, where the player has 25 % more reach already |

From a standstill that is no more than the ordinary reach; at full run up to 1.8 m more than a stroke on the run.

### 3.3 The CPU dives too

By the same rules and at the same price, on the run or in place of a swing that will not get there: Easy tries 50 % of the time, Normal 80 %, Hard 95 %, decided once per
ball. It does not do so for a ball that it judges out. On Hard it hardly ever needs to: this is for the pictures on Easy and Normal, not a counterweight.

### 3.4 Motion

A new host call tells the animator direction, contact point and time. A state of its own replaces run cycle, feet, split step, preparation and lean:
a push off, the body stretched out level with the racket arm in front, contact, landing on chest and forearms, a short slide, then up over one knee.
It is written once, facing the way of the dive, and turned to it; the way is limited to 110 degrees from the net. The strings are put on the ball by the
same matching step as every stroke. Cheers and hanging heads wait until the player is up. `motion:check` gets dives all round: nothing below
the court, joints within their limits, strings on the ball at contact.

Sound: the thud of a body and a short scrape (synthesised), which carries from the far end, and the stands after the save. The camera gives a small jolt.

### 3.5 Why this is not "easier"

The save is weak and the player is out of the game for more than a second. Targets, with some 2500 points per case: points won by a scripted player who uses dives
change by no more than 3 percentage points on any level; one who stands still and presses all the time gains nothing; two thirds of the points after a save are lost.
The knobs, in this order: longest flight, time on the ground, quality.

The tuning parameter `dives` switches it: 0 off (reports byte-identical to master), 1 human only, 2 CPU only, 3 both (default).

*(What starts a dive and when the ring shows was changed after the first day of play: see §12.)*

## 4. M1. People on the court

- **An umpire** on a high chair beside the net, two benches with bags, **four ball kids**: two crouching at the net, two in the far corners.
- **No line judges.** The far wall is where ball and opponent are read, and hard-court tours call the lines electronically now, as this game does.
- Their heads follow the ball, nobody claps. They use the spectators' shader: one more draw call for the crouching figure; the umpire is one more
  seated spectator, and chair, benches and the dark patches that keep them on the ground are part of the stands' mesh.
- All in dark blue, so that the ball stays readable in front of them, and at |x| >= 8 m, outside the players' run. A close-up looks from the middle of the court outwards.

## 5. M2. Before the serve

- **The stands quieten down** once the players are in place, half way to the silence of the toss.
- **The server has the ball in the hand and bounces it** three times, then holds it. Free hand and ball
  move together; each bounce is heard. A picture only: the ball of the logic, the replay and the minimap know nothing of it. The toss can come
  at any time; the ball then goes over to it within 0.1 s.
- **The crowd claps in time before a big point**, faster and faster, for 3 s at most, never into the toss, and then it is silent: before the first match point, and the first break point of a
  game. Not again after every deuce. The spectators' hands follow the same beat. Covered by the crowd setting.

## 6. M3. Walking on

The first match of a visit begins high in a corner of the stadium and comes down in 3.5 s to the place behind the player, without a cut, while
a strip shows the level, the CPU's style and the length of the set. The match waits, and so does the server with bouncing the ball. Any key, tap or pad button skips it and does nothing else. Not in practice, not with reduced motion.
The automatic picture quality does not measure during it.

## 7. H1. Remembered

Difficulty, CPU style and set length are kept for the next visit, like the playing hand and the view.

## 8. Verification

- `dives` = 0: 27 CPU reports and the human tape byte-identical to master.
- Dives on, some 2500 points per case, against the same scripted players without: a runner who taps late, one who plants early, and a statue that never runs. Points won, strokes
  per point, dives, how many saves land in, how many of those points are won.
- Unit tests for the rules of §3.2; `motion:check` for the motion; `presentation:check` for the ritual and the opening shot.
- Real browser engine: dive to both sides, forward and at the net, in all views and in a replay; people in all views; opening shot; both layouts.
- Load: ms, draw calls and triangles against master.

## 9. Considered and not adopted

| Idea | Why not |
|---|---|
| A dive that starts by itself while the button is held | A reward for standing still: a statue at the centre would cover 47-53 % of the CPU's balls instead of 24-34 %. |
| Running on while the button is held, or taking back an early press | Easier, and planting the feet at the right moment is what the game is about. |
| A stamina bar that dives use up | Realistic, but one more thing to watch; the time on the ground is price enough. |
| A dive button | One more key, and on a phone no room for it. |
| Slow motion on a dive in play | Breaks the flow. In the replay it does no harm. |
| A tour with rounds and rankings | A reason to come back, not a better point; a project of its own. |
| Spoken scores by the umpire | A synthetic voice cannot be judged by ear here. |
| Balls hitting the umpire's chair | Rare; the ball is nearly always dead there. |

## 10. Review

Two agents reviewed the draft against the code, one for logic and difficulty, one for experience, animation and cost. What changed because of it:

| Finding | Change |
|---|---|
| "3 of 10 points are lost by a metre" came from a scripted player who pressed 0.9 s early | §2 restated with three players |
| A dive from a standstill, starting by itself, makes "stand and hold" a strategy | needs the run; only on letting go (§3.2) |
| Measured against a standing player it would have replaced strokes on the run that work today | needed only if the braked swing misses (§3.2) |
| Reach, speed and time contradicted each other; the ring promised balls that could not be got | one formula for all (§3.2) |
| A dive gave a better ball than an ordinary stretch | quality fixed after all allowances (§3.2) |
| 0.95 s on the ground is no price: the CPU takes 1.7 s to answer | 1.2 s, then half speed until 1.6 s |
| Lobs, drop shots, balls already past, return of serve, net and side limits, balls going out | rules for each (§3.2, §3.3) |
| The CPU's brain would have swung lying down and rolled the dice 240 times a second | once per ball, counted as a swing (§3.3) |
| Feet have no height in the pose format; the run cycle, split step and cheers would have moved a lying body | a state of its own (§3.4) |
| The CPU on the ground is 40 x 5 pixels | open side marked, thud that carries (§3.1) |
| A save was not worth a replay | it is (§3.1) |
| Pink against orange differs little | a dashed ring instead of a colour (§3.1) |
| Line judges stand where the ball is read | dropped (§4) |
| The crowd is not quiet before the toss; clapping at every advantage tires | half hush; at most once a game (§5) |
| The opening shot would have tossed the ball, shown the void outside and lowered the picture quality | waits, stays inside, not measured, once per visit (§6) |

## 11. Results

**Same game without dives.** With `dives` = 0 the 27 CPU reports and the human tape are byte-identical to master.

**Difficulty.** Points won by scripted players against the CPU, dives off / on for both sides, in % (2100 to 5300 points per case, +-1.2 to 1.9):

| Player | Easy | Normal | Hard |
|---|---|---|---|
| runs, starts 0.25-0.5 s after the CPU's stroke | 60.5 / 60.8 | 26.6 / 25.9 | 23.0 / 25.0 |
| runs, starts late (0.45-0.7 s) | 63.0 / 62.4 | 28.0 / 27.5 | 24.5 / 26.9 |
| plants the feet 0.9 s early | 64.6 / 64.0 | 23.7 / 22.8 | 20.7 / 20.4 |
| never moves | 54.6 / 54.5 | 23.1 / 22.8 | 17.1 / 17.1 |

Rallies of the late runner get longer: 4.44 -> 5.09 strokes on Normal, 4.43 -> 4.91 on Hard. That player dives in 10 to 15 % of the points on these levels;
three quarters of the saves land in, and 12 to 17 % of those points are won. On Easy the CPU saves itself now and then; on Normal and Hard it is rarely
passed by these players, so it rarely dives.

**What changed on the way.** The first version compared a dive with what the swing would do from the present speed. The ring then lit up at the start of every run, and players who
followed it lost points. A test that taps for as long as a finger does found that a dive on letting go came too late for more than half of the taps; now the press takes
off, and all of them dive (`presentation:check`).

**Code review** (10 findings): the player was nearly rooted for another 0.35 s after getting up; the reel at the end of a match could be cut off; replays of points whose dive was
long over; dives switched off in stroke practice; a dive or the bouncing ball going on behind the pause menu; the bouncing used up during the opening shot. All fixed. One was kept: a tap in
the dim ring is forgotten if running on gets there after all.

**Load** (software renderer, 960x540, two runs): 101 and 107 -> 112 and 110 ms per frame; 1 to 5 more draw calls depending on what is in the picture, 0.3 to 0.8 % more triangles.
Only the ratio means anything; no real device was measured.

**Not checked**: how a dive feels to a human player; the new sounds by ear; a real phone or gamepad.

## 12. After the first day of play: the ring and the moment of the press

The owner played it and reported two things: the ring and its sound also appear for balls that plain running gets in time, and a dive needs too exact a press.
The scripted players of §8 had not shown either, because they run in a straight line and press within one frame. A player more like a person (starts late, reads the
ball imprecisely, changes direction every 0.1-0.25 s, hesitates, reacts to the ring after 0.3 s and taps for 80 ms) showed both at once: in 40 % to 70 % of the rings a
better run would have been in time, half of the rings were gone after 0.05 s, and of about 170 rings hardly one led to a dive.

**Causes.** The ring asked "does running on *the way the stick points right now* get there?", so every step in another direction lit it. And the press only counted while the ring was on.

**Now:**

- **The ring** asks whether the *best* run, whichever way, gets there. It shows only if even that misses by 0.1 m, and only with at least 0.45 s left until the last possible contact. It is rare now, mostly for
  short balls and wide winners, and it means it.
- **The press does not need the ring.** Press a stroke on the run in the last 0.5 s: if a tap, or a stroke loaded on the spot, cannot get this ball and a dive can, it is a dive. The player takes the last steps to the ball by
  himself and dives when it is near enough. A ball that a swing on the run gets is still hit with that swing.
- Unchanged: it needs a run (or one that ended less than 0.15 s ago), not away from the ball; standing players gain nothing; quality, time on the ground and the CPU.

**Measured.** Tap 0.2-0.5 s before a ball well outside the circle: 26 dives from 28 taps, all taps at any moment of a ring dive (`presentation:check`). The human-like player saw 172 rings in 1413 points before and 4 in 1383 now.

Points won in %, no dives / now (1600 to 3800 points per case, +-1.3 to 2.3):

| Player | Easy | Normal | Hard |
|---|---|---|---|
| like a person | 61.1 / 61.2 | 35.2 / 35.2 | 26.8 / 27.6 |
| like a person, slower | 56.7 / 57.0 | 27.8 / 27.5 | 20.1 / 20.3 |
| runs, normal start | 60.7 / 60.2 | 26.6 / 26.0 | 23.0 / 24.4 |
| runs, late start | 63.0 / 62.2 | 28.0 / 29.7 | 24.3 / 27.5 |
| plants the feet early | 64.6 / 66.9 | 23.8 / 25.5 | 20.6 / 24.7 |
| never moves | 54.6 / 54.4 | 23.1 / 22.9 | 16.9 / 16.8 |

Who plants the feet too early gains most, 2 to 4 points: these were certain misses, and are weak saves now. (Measured with the earliest contact at 0.12 s; it was set to 0.133 s afterwards.)
