### The rule

When two parts share one stave and both require technical instructions, place upper-part instructions (and *divisi*) above the stave and lower-part instructions below, with each part’s dynamics positioned between the stave and its instructions. See Behind Bars p. 493.

### The test case

`prep-two-part-instructions.musicxml` writes two voices on a single cello bass stave in measure 1: voice 1 (stems up) carries `div., con sord.` and `pp` above the stave, while voice 2 (stems down) carries `p` and `pizz.` below the stave.

- Measure 1: `pp` should sit between the stave and `div., con sord.` above, and `p` should sit between the stave and `pizz.` below, with no collisions.

### Renderers

- Behind Bars: agrees, places upper instructions above `pp` above the stave and lower instructions below `p` below the stave
- MuseScore: agrees, stacks `div., con sord.` above `pp` above the stave and `pizz.` below `p` below the stave
- Verovio: agrees, stacks `div., con sord.` above `pp` above the stave and `pizz.` below `p` below the stave
- OSMD: differs, places `div., con sord.` above the stave but drops `pp` below the stave beside `p` and `pizz.`

### Checks

1. Are `div., con sord.` stacked above `pp` above the stave and `pizz.` stacked below `p` below the stave, with dynamics closest to the stave?
   Crop: measure 1, part 1, 10 above, 10 below
   Book: p. 493, 0.13 0.82 0.78 0.14
