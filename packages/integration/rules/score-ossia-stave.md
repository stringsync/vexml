### The rule

For longer ossia passages, draw a cue-sized stave (about 75% size) above the main stave only for the measures containing alternative material, with dynamics and performance marks allocated to both staves. See Behind Bars p. 497.

### The test case

`score-ossia-stave.musicxml` sets a two-part score with Part 1 marked `<staff-type>ossia</staff-type>` above Part 2 (Cello).

- Measure 1. Both staves play; the ossia stave renders at 75% size above the main stave with `ossia` and `mf`.
- Measure 2. The ossia part has a whole-bar rest and its stave lines are hidden while the main stave continues.
- Measure 3. The ossia stave reappears at 75% size with notes and `p`.

### Renderers

- Behind Bars: agrees, draws a cue-sized ossia stave above the main stave only for active measures (omitting stave lines and rests in silent interior measures) with dynamics on both lines
- MuseScore: differs, draws the ossia stave at 75% size with dynamics on both lines, but keeps stave lines and a whole-bar rest visible in the empty interior measure
- Verovio: differs, draws the ossia stave at 75% size with dynamics on both lines, but keeps stave lines and a whole-bar rest visible in the empty interior measure
- OSMD: differs, draws the ossia stave at full size and keeps stave lines and a whole-bar rest visible in the empty interior measure

### Checks

1. Is the ossia stave drawn smaller above the main stave in measures 1 and 3 and hidden (with no floating rest) in the empty interior measure 2?
   Crop: measure 1, part 1, 120 spaces, 8 above, 22 below
   Book: p. 497, 0.14 0.70 0.72 0.12
