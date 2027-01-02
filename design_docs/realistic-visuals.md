# More lifelike players, stadium and cameras

Goal: everything that is seen becomes more realistic, with https://agitennis.online/ as the yardstick. Two things stay as
they are: how the ball flies, and the visual aids that make the game playable.

## 1. What the reference does better

Seen in a match on clay in the morning light, from its high and its low camera, and in its menu pictures of a grass court by
day and a hard court at night. (Its other courts in motion and its playing mode were not seen.)

- **People**: real anatomy, clothes that are separate pieces with folds and a hem, hair that is not a cap, shoes with laces.
- **Light**: one strong sun with long soft shadows against a dimmer sky, muted colours, haze towards the horizon.
- **Place**: a skyline, trees and lamp masts behind the stands, dirt and shade at the foot of the walls, people who work there.
- **Camera**: a television lens; between the points the picture drifts down to low angles beside the court.

None of its models, textures, motions or code is used here.

## 2. Players

The body used to be sculpted from distance fields when the game started. It now comes from a file that is built offline:

    git clone --depth 1 https://github.com/makehumancommunity/makehuman
    pip install numpy scipy pillow
    python3 scripts/figure/build.py path/to/makehuman     # players: src/entities/player/figure.bin, skin.webp
    python3 scripts/figure/crowd.py path/to/makehuman     # spectators: src/court/people.js

Run both again after a change of `metrics.js` or of the bind pose in `body-model.js`.

| Step | File | What it does |
|---|---|---|
| Shape | `mh.py`, `pose.py` | MakeHuman's base mesh (CC0) with an athlete's shape targets, moved into the game's bind pose and limb lengths. Standing height is unchanged |
| Hands | `grip.py` | Bends the fingers until they close round the handle; the free hand is relaxed |
| Clothes | `garments.py`, `cloth.py` | Cuts shirt and shorts from the clothes helper of the base mesh and lets them hang on the body (projective dynamics) |
| Skin | `skin.py` | Paints a 1024 px texture by where on the body a point lies: blood under the skin, beard shadow, lids, lips |
| Shoes, racket | `parts.mjs`, `racket.js`, `sdf-mesh.js` | As before, from distance fields; the blue racket is the same |
| Triangles | `thin.py` | Quadric error simplification. The coarse version uses the same vertices, so it costs an index and nothing else |

In the game (`figure.js`):

- **Skinning with dual quaternions.** A shoulder or forearm that twists keeps its girth. Each bone's quaternion is given the
  sign nearest to the bone it hangs from; without that, cloth between two bones turned more than half round tore open.
- **Cloth lags.** Loose ends follow the body through a damped spring (at most 5 cm), on top of the skinning.
- **Materials**: physically based, with the sky as their environment; warm shadow edges on the skin; hair in nine layers.
- **Cost**: a player smaller than 130 pixels, and every shadow, is drawn with the coarse triangles.

Two proportions changed, because the old ones were not human: the hips are at 52 % of the height (49 % before), the upper arm
is 0.16 of the reach (0.18). One pose of the dive was opened a little, since longer legs folded the knee too far.
The motions are otherwise the ones that were there, including the 24 cm of the run.

## 3. Stadium and light

- **Spectators, umpire and ball kids** have human proportions; 559 triangles near, 125 far. Hands lie folded or on the knees.
- **Around the stands** (`scenery.js`): trees, a hazy town and four lamp masts. At dusk and at night windows are lit.
- **Light** (`court.js`): the sun is 30 % stronger and the sky 22 % weaker, which gives form without making the court darker.
  A tone curve keeps everything up to 55 % as it is and rolls off the highlights. The venue stays sunny and bright.
- **Shade** under the furniture and along the walls is painted on. Only players, ball and net cast a real shadow, as before;
  the shadow map is the same size on a smaller area, so edges are finer.

## 4. Cameras

- **In play nothing changed**, in all three views.
- **Between points** (`between.js`): 0.45 s after the call the picture starts to drift towards the winner. The next point cuts
  back to the usual place before it is set up. Not at eye level, not at the end of the match, not with reduced motion.
- **Replays** (`replay-camera.js`): the known view from the stand, and for the stroke that won the point a low camera beside
  the court, 4 m in front of the player.

The cut to a close-up of the winner that was taken out earlier is not back: the drift is a wide picture and never arrives.

## 5. Ball and aids are the same

Nothing under `logic/` changed, and the logic reads nothing back from the picture. Measured against the version before, with the
same random numbers:

- **Calls**: everything the game tells the renderer about ball, players, markers and aids, over 3 matches of 90 s in the court
  view and 45 s each in the other two: 152,314 calls, no difference.
- **Camera**: every frame with the ball in play, in all three views: no difference.
- **Aids** are drawn outside the tone curve, in the colours they had. Contrast against what is behind them, before and after
  (ratio of luminance, averaged over the same moments):

| Aid | before | after |   | Aid | before | after |
|---|---|---|---|---|---|---|
| Hit hoops | 2.20 | 2.18 | | Predicted path | 2.63 | 2.74 |
| Reach circle | 1.20 | 1.22 | | Trail behind the ball | 1.38 | 1.38 |
| Reach circle, ball in reach | 1.15 | 1.18 | | Landing ring | 1.43 | 1.45 |
| Reach sphere | 1.24 | 1.27 | | Stand-here ring | 1.44 | 1.30 |
| Open court | 1.27 | 1.29 | | Ball shadow | 1.53 | 1.45 |
| Ladder lines | 1.22 | 1.24 | | | | |

The stand-here ring covered few pixels in these moments; its colour is the same.

- **The ball** is as bright as it was (`ball` in `LIGHT_MOODS`). Contrast by day, before and after: court 2.3 / 2.3, apron
  4.4 / 4.5, far wall 5.4 / 6.0, far stand 3.1 / 3.1, above the far stand 2.5 / 2.8, high in the sky 1.6 / 1.9.

## 6. Cost

Court view, 960 x 540, software rendering:

| | triangles | draw calls | ms per frame |
|---|---|---|---|
| before | 488,000 | 41 | 296 |
| after | 318,000 | 55 | 251 |
| before, detail low | 423,000 | 41 | 305 |
| after, detail low | 207,000 | 55 | 248 |

The figure is a download of 1.2 MB, which begins while the menu is open. Painting the surroundings takes 0.1 to 0.2 s at start-up.

## 7. Not checked

- Real phones and graphics cards: everything was measured with software rendering.
- Firefox and Safari.
