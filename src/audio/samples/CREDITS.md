# Hit-sound samples (optional)

The game's audio is synthesized (`src/sound/synth.js`) around one bundled racket hit
(`src/sound/CREDIT.md`), so it stays offline-capable. Hits are shaped per shot type and
strength, placed by contact position, with the echo of the court.

`src/audio.js` also has an **optional sample-loading hook** (`loadSamples`). If you want
to use recorded racket-impact samples instead of the synth, drop them here and add a
manifest — the loader will pick them up, and if anything is missing it silently falls
back to the synth.

## How to enable

1. Add audio files in this directory, e.g. `flat.mp3`, `topspin.mp3`, `slice.mp3`,
   `lob.mp3`, `drop.mp3`, `serve.mp3`.
2. Add `manifest.json` mapping shot type → filename:

   ```json
   { "flat": "flat.mp3", "topspin": "topspin.mp3", "slice": "slice.mp3",
     "lob": "lob.mp3", "drop": "drop.mp3", "serve": "serve.mp3" }
   ```

3. Ensure the files are served under `audio/samples/` (Vite copies `public/`; for a
   bundled build, place the files + manifest under `public/audio/samples/`).

Loaded samples are played through the same panner and echo as the rendered hits, with a
pitch jitter per hit.

## Credits

No samples are bundled. If you add your own, record their source and licence here
(e.g. Sound Effect Lab — "Hitting with a Tennis Racket").
