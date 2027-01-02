# Source of the human figures

The bodies of the players (`figure.bin`, `skin.webp`) and of the spectators (`src/court/people.js`) are made from
the base mesh of MakeHuman.

- **Source**: MakeHuman Community, https://github.com/makehumancommunity/makehuman
- **What was used**: the base mesh (`makehuman/data/3dobjs/base.obj`), shape targets for an athletic man
  (`data/targets/macrodetails`, `data/targets/armslegs`), the joints and weights of the default rig (`data/rigs`)
- **Licence**: CC0 1.0 (public domain). MakeHuman's `LICENSE.ASSETS.md` puts its core assets under it, and what is
  made with them.
- None of MakeHuman's program code is used or included.

Everything else is made here by `scripts/figure/`: the proportions, the cut and the fall of the clothes, the painted
skin, the hair, the shoes and the racket. No other model, texture or motion file is in the game.
