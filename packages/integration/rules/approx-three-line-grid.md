### The rule

On a three-line approximate-pitch grid (`<staff-lines>3</staff-lines>`), draw ordinary noteheads and chords on and between the three lines to show low, medium, and high approximate registers, with stems, beams, accents, and rests. See Behind Bars p. 642.

### The test case

`approx-pitch-lines.musicxml` part 3, measure 1: a three-line stave with two beamed eighth notes (`G4`, `B4`), a three-note chord (`G4` + `B4` + `D5`), an accented high quarter (`D5`), and a quarter rest.

### Renderers

- Behind Bars: agrees, draws ordinary noteheads and chords across the three-line grid with stems, beams, and accents
- MuseScore: agrees, draws the beamed eighths, three-note chord, accented high quarter, and rest across the three-line grid
- Verovio: agrees, draws the beamed eighths, three-note chord, accented high quarter, and rest across the three-line grid
- OSMD: agrees, draws the beamed eighths, three-note chord, accented high quarter, and rest across the three-line grid

### Checks

1. Are the ordinary noteheads and three-note chord positioned across the three-line grid with stems, beam, accent, and rest cleanly drawn?
   Crop: measure 1, part 3, 5 above, 3 below
   Book: p. 642, 0.08 0.18 0.38 0.10
