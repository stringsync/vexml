### The rule

In an orchestral reduction, draw a cue stave above the piano grand staff at cue size (about three-quarters full size) and exclude it from the margin piano brace. See Behind Bars pp. 549–550.

### The test case

`reduction-cue-stave.musicxml` places a Flute cue stave (`<staff-size>75</staff-size>`) above a two-staff Piano grand staff.

- Measure 1. The Flute cue stave renders at ~75% height above the piano staves, and the margin piano brace spans only the two piano staves.

### Renderers

- Behind Bars: agrees, draws the cue stave smaller above the piano grand staff and excludes it from the piano brace
- MuseScore: agrees, draws the cue stave at 75% size outside the margin piano brace
- Verovio: agrees, draws the cue stave at 75% size outside the margin piano brace
- OSMD: differs, draws the cue stave at full size while keeping it outside the piano brace

### Checks

1. Is the cue stave drawn smaller (~75%) above the piano grand staff and excluded from the margin piano brace?
   Crop: measure 1, part 2, 16 above, 18 below
   Book: p. 550, 0.08 0.46 0.80 0.23
