### The rule

On a two-line approximate-pitch stave (`<staff-lines>2</staff-lines>`), draw ordinary noteheads below, on, between, and above the two lines to show approximate pitch within a register band, with stems, beams, accents, and rests. See Behind Bars p. 641.

### The test case

`approx-pitch-lines.musicxml` part 2, measure 1: a two-line stave with `high / low` above, four beamed eighth notes (`G4`, `B4`, `D5`, `C5`), an accented quarter (`E5`), and a quarter rest.

### Renderers

- Behind Bars: agrees, draws ordinary noteheads on, between, and around the two-line band with stems, beams, accents, and rests
- MuseScore: agrees, draws ordinary noteheads below, on, between, and above the two lines with stems, beam, accent, and rest
- Verovio: agrees, draws ordinary noteheads on, between, and above the two lines with stems, beam, accent, and rest
- OSMD: agrees, draws ordinary noteheads below, on, between, and above the two lines with stems, beam, accent, and rest

### Checks

1. Are the ordinary noteheads positioned across and around the two-line band with stems, beam, accent, and rest cleanly drawn?
   Crop: measure 1, part 2, 5 above, 3 below
   Book: p. 641, 0.54 0.72 0.32 0.10
