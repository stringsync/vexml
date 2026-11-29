### The rule

In an orchestral reduction, cue unplayed instruments of indefinite pitch as cue-sized rhythms on a single-line cue stave placed outside the piano grand staff and excluded from the piano brace. See Behind Bars p. 553.

### The test case

`reduction-perc-cue.musicxml` places a two-staff Piano grand staff above a single-line percussion cue stave (`<staff-lines>1</staff-lines>`, `<staff-size>75</staff-size>`) carrying cue-sized unpitched rhythms.

- Measure 1. The single-line percussion cue stave sits below the piano grand staff outside the margin piano brace, carrying cue-sized unpitched noteheads.

### Renderers

- Behind Bars: agrees, draws cue-sized rhythms on a single line outside the piano system and brace
- MuseScore: agrees, draws the single-line cue stave below the braced piano grand staff with cue-sized unpitched notes
- Verovio: agrees, draws the single-line cue stave below the braced piano grand staff with cue-sized unpitched notes
- OSMD: agrees, draws the single-line cue stave below the braced piano grand staff with cue-sized unpitched notes

### Checks

1. Does the single-line percussion cue stave sit cleanly below the piano grand staff outside the piano brace, carrying cue-sized unpitched notes?
   Crop: measure 1, part 1, 8 above, 30 below
   Book: p. 553, 0.11 0.455 0.50 0.165
