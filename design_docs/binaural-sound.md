# Sound with a place

The wish: with earphones or headphones, a sound should come from where it happens and be as loud as it would be
there, as in a binaural recording. Front, back, left and right matter; height is a bonus. There is no need to find out
whether headphones are in use. If the browser is too slow, MoonBit compiled to WASM could do the work.

## 1. Before

One stereo panner per sound (left and right loudness only), a mild loss with distance (half at 24 m), one echo per end of the
court, and a stereo crowd. The listening point was fixed behind the baseline. A panner cannot say front or back, and
with headphones everything sits inside the head on a line between the ears.

## 2. What makes a place

- **Time and loudness between the ears** say left or right: up to about 0.6 ms and 15 dB in the highs.
- **The shape of the ear** colours a sound by its direction. That is the only sign of front and back for a head that stands still.
- **The answers of the walls** put a sound outside the head, and their share tells how far away it is.

## 3. Decisions

| Question | Decision | Why |
| --- | --- | --- |
| Where are the ears? | At the player's head, looking down the court | The camera stands behind the back wall: nothing could ever come from behind. Left and right agree with the picture in all three views, because they all look down the court. |
| And in a replay? | At the replay camera, turning with it | One is a spectator there. |
| Browser's own `PannerNode` (HRTF)? | No | Its ears differ from browser to browser, it cannot be checked in Node, and in the WebKitGTK used for testing it stayed silent. |
| Ears | Measured: MIT KEMAR, 72 directions at 3 heights, 42 KB | Free to use with citation. |
| WASM? | Not needed | The browser's `ConvolverNode` is native code already (§6). |
| A setting? | No | On loudspeakers it stays a normal stereo picture. |

### Front and back

With ears that are not one's own, front and back are easily confused. Boosting and cutting bands of the measured
responses brought up to 66 % fewer confusions in a study with 32 listeners
([So et al., Human Factors 2011](https://research.polyu.edu.hk/en/publications/effects-of-spectral-manipulation-on-nonindividualized-head-relate/)), so the table makes the front/back difference twice as large as measured, by at most 6 dB for one direction, and
alike for both ears (`BOLD` in `scripts/hrtf/build-kemar.py`).

### Loudness

In the open a sound loses 6 dB with each doubling of the distance, 27 dB from the player to the opponent. The opponent's
hit is a cue to play by, so the loss is milder: half at 10 m (`CARRY`), half at 16 m for hits, 25 m for the walls and a falling body.

The delay of sound itself (70 ms from the far baseline) is left out for the same reason: it would only make the game feel late.

### Walls and crowd

- Each hit, bounce and wall sound also comes back once from each of the four walls, from its mirror image: right direction, right delay. Behind that is
  the short dark tail that comes from everywhere; the ears agree on its lows and not on its highs.
- The spectators are rendered as eight blocks (far stand, side stands from the far end to behind the player). Each block is heard
  from its own direction, which follows the player and the replay camera, and the stand one runs to grows louder.

## 4. How it runs

```
one-shot -> air filter -> gain -+-> loudness by distance -> ears (convolver for this direction) -> out
                                +-> 4 x (delay, gain) -> standing speaker of that direction -+
                                +-> tail of the stadium                                      |
crowd, 8 channels -> loudness by block ---------------------> standing speaker --------------+-> out
```

Directions are 5 degrees apart for one-shots and 15 for the standing speakers. `kemar.bin` is fetched at the first key press; until it
is there, or if it fails, sounds are only panned left and right.

## 5. Limits

- No head tracking: turning one's own head turns the court along.
- Nobody has the ears of a dummy head. Some listeners will still hear "ahead" as "behind" or inside the head.
- Under the head the table ends at 30 degrees; feet are heard in the middle and low.

## 6. Results

Measured, not heard: nobody has listened to it yet.

| From | Left ear later than right | Left softer than right (1.5-8 kHz) | Right ear at 3-5 kHz |
| --- | --- | --- | --- |
| 0 (ahead) | 0 us | 0 dB | +2.4 dB |
| 30 | 250 us | 9.6 dB | +7.0 dB |
| 90 (right) | 625 us | 11.6 dB | +0.4 dB |
| 150 | 271 us | 4.6 dB | -3.1 dB |
| 180 (behind) | 0 us | 0 dB | -3.8 dB |

`npm run sound:check` prints this table and fails if left/right, front/back, distance or reflections go wrong.

- **Levels** against the old mix, rendered offline with the real `src/audio.js`: own hit, far hit, serve, net, walls and crowd within about
  2 dB in sum over both ears (a bounce just behind the player 3 dB softer, since it is no longer at the listening point). The own hit
  is 8 dB louder at the ear on its side; before it was 2 dB.
- **Load** in WebKitGTK on one 2.3 GHz server core: the murmur alone takes 6 % of the audio thread (before 1 %), a busy rally with
  12 sounds a second 17 % (before 6 %). Starting a sound takes the main thread about 0.5 ms. No need for WASM.
- **In the game**: a match with a replay played by a script in WebKitGTK, no errors; the ears follow the player, go to the replay camera and come back.

**Not checked**: how it sounds to a person with headphones; Chrome, Firefox and Safari; a real phone.
