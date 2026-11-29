### The rule

Divide multiple-rest bars at a rehearsal mark, time-signature change, tempo change, pause bar, or G.P. bar, keeping bar-count numerals above the stave clear of rehearsal marks and tempo text without dropping tempo directions on multiple-rest bars. See Behind Bars p. 565.

### The test case

`part-multirest.musicxml` System 2 places a 12-bar rest, a 3-bar rest opening at rehearsal mark `A`, a 2-bar rest opening at a `3/4` time-signature change and `ritard.` tempo direction, a single `G.P.` bar, and an entry bar.

- Measures 27–45 (System 2). Rehearsal mark `A` and tempo direction `ritard.` both render cleanly above the divided multiple rests without colliding with the bar-count numerals.

### Renderers

- Behind Bars: agrees, draws rehearsal marks and tempo text cleanly above divided multiple rests
- MuseScore: agrees, draws rehearsal mark `A`, `ritard.`, and `G.P.` cleanly above divided multiple rests
- Verovio: unavailable, does not map swallowed multi-rest measure indices in the strip
- OSMD: agrees, draws rehearsal mark `A`, `ritard.`, and `G.P.` cleanly above divided multiple rests

### Checks

1. Are both the rehearsal mark `A` and the `ritard.` tempo text drawn cleanly above the divided multiple rests without colliding with the bar-count numerals?
   Crop: measure 39, 7 above, 2 below
   Book: p. 565, 0.36 0.35 0.47 0.27
