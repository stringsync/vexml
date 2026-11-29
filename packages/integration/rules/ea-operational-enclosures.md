### The rule

Frame sequential operational numerals and rehearsal letters in distinct enclosure shapes (squares, circles, diamonds, and rectangles), placed above the triggering performer's stave clear of dynamics and notes. See Behind Bars p. 598.

### The test case

`ea-operational-marks.musicxml` places a square-enclosed rehearsal letter `A`, a circled numeral `1`, a diamond-enclosed numeral `2`, and a rectangular `Seq. 1` label above four measures of a treble stave.

- Measures 1–4. Each operational mark renders inside its specified enclosure shape cleanly above the stave with no overlap against notes or stems.

### Renderers

- Behind Bars: agrees, frames rehearsal letters, track numbers, program changes, and sequence labels in distinct shapes above the stave
- MuseScore: agrees, frames square `A`, circled `1`, and rectangular `Seq. 1` above the stave (omits the diamond enclosure on `2`)
- Verovio: agrees, frames all four shapes including circled `1` and diamond `2` cleanly above the stave
- OSMD: unavailable, omits `<words enclosure="...">` shapes and frames only `<rehearsal>`

### Checks

1. Is the circled numeral `1` enclosed in a circle cleanly above measure 2?
   Crop: measure 2, 10 above, 4 below
   Book: p. 598, 0.12 0.51 0.78 0.15
2. Is the diamond-enclosed numeral `2` enclosed in a diamond cleanly above measure 3?
   Crop: measure 3, 10 above, 4 below
   Book: p. 606, 0.48 0.27 0.20 0.07
