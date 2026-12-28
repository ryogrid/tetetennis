# Source of the racket-hit sound sample

Attribution and usage terms for the audio file used for the ball-hit / serve sound.

## Source

- **Site**: Soundeffect Lab (Kokoa Onko Labo) — https://soundeffect-lab.info/
- **Material**: "Hitting with a tennis racket 1" (Daily life [3] https://soundeffect-lab.info/sound/various/various3.html)
  - `tennis-racket1.mp3` — "Hitting with a tennis racket 1"
- **Terms of use**: https://soundeffect-lab.info/agreement/

## Usage conditions (as of 2026-06-15)

- **Free to use** for individuals, companies, and public institutions alike (**free for commercial use**).
- **Credit is optional** (this file is kept as a record).
- **Modification is allowed** (in this work the first strike is cut out, filtered and
  mixed with synthesized layers at start-up, then played with pitch / volume / pan changes).
- **Redistribution is prohibited.** Redistributing the sound-effect file itself, and
  "content in which the sound effect plays an essential role" (soundboard / sampler apps,
  playing only the sound effects, etc.) is not allowed.
  → This work **embeds** the sound effect into a game (UI / ball-hit sounds), which does
  not constitute redistribution.
- **Direct linking (hotlinking) is prohibited** → at runtime we do not reference the
  Soundeffect Lab URL; the file is **self-hosted** in this directory.
- **Use as AI-training data and Content ID registration are prohibited.**

# Source of the ear responses (`kemar.bin`)

What the two ears of a dummy head hear from 216 directions, made by
`scripts/hrtf/build-kemar.py` from:

- **Data**: Bill Gardner and Keith Martin, "HRTF Measurements of a KEMAR Dummy-Head
  Microphone", MIT Media Lab Perceptual Computing Technical Report #280, May 1994 —
  https://sound.media.mit.edu/resources/KEMAR/hrtfdoc.txt (normal pinna, taken from the copy in
  libmysofa, `MIT_KEMAR_normal_pinna.sofa`)
- **Terms**: "This data is Copyright 1994 by the MIT Media Laboratory. It is provided free
  with no restrictions on use, provided the authors are cited when the data is used in any
  research or commercial application."
- **Changed**: equalised, front and back made more different, shortened to minimum phase
  and an arrival time, heights -30, 0 and 30 degrees only.
