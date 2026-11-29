### The rule

On a single-line approximate-pitch stave (`<staff-lines>1</staff-lines>`), draw ordinary noteheads below, on, and above the line to indicate approximate register around the middle of a range, with stems, beams, and rests. See Behind Bars p. 641.

### The test case

`approx-pitch-lines.musicxml` part 1, measure 1: a single-line stave with ordinary noteheads placed below (`G4`), on (`B4`), and above (`D5`, `E5`) the line, beamed eighths, a quarter note, and a quarter rest.

### Renderers

- Behind Bars: agrees, draws ordinary noteheads below, on, and above the single line with stems, beams, and rest
- MuseScore: agrees, draws ordinary noteheads below, on, and above the single line with stems, beam, and rest
- Verovio: agrees, draws ordinary noteheads below, on, and above the single line with stems, beam, and rest
- OSMD: agrees, draws ordinary noteheads below, on, and above the single line with stems, beam, and rest

### Checks

1. Are the ordinary noteheads positioned below, on, and above the single stave line with stems, beam, and rest cleanly aligned?
   Crop: measure 1, part 1, 5 above, 2 below
   Book: p. 641, 0.14 0.72 0.34 0.08
