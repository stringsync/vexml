### The rule

Draw a cue stave at about three-quarters of full stave size, placed above the player’s full-sized stave so it stays clear of the player’s dynamics below. See Behind Bars p. 575.

### The test case

`part-cue-stave-size.musicxml` gives a Horn part two staves where Staff 1 has `<staff-type>cue</staff-type>` (with no explicit `<staff-size>`) above full-sized Staff 2 carrying played notes and below-stave dynamics (`p`, `mf`).

- Measures 1–2. Staff 1 renders at 75% of Staff 2’s stave height, positioned cleanly above Staff 2 with the player’s dynamics below Staff 2.

### Renderers

- Behind Bars: agrees, draws a cue stave at about three-quarters full size above the player’s stave clear of dynamics
- MuseScore: agrees, draws a cue stave at about three-quarters full size above the player’s stave clear of dynamics
- Verovio: agrees, draws a cue stave at about three-quarters full size above the player’s stave clear of dynamics
- OSMD: agrees, draws a cue stave at about three-quarters full size above the player’s stave clear of dynamics

### Checks

1. Is Staff 1 drawn at about three-quarters the size of Staff 2, cleanly above Staff 2 with the player’s dynamics below?
   Crop: measure 1, 5 above, 22 below
