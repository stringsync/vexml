### The rule

When two or more percussion players are notated on single-line staves joined by a continuous barline, extend the barlines beyond the outside single lines rather than stopping flush with the top and bottom lines. See Behind Bars p. 534.

### The test case

`percussion-single-line-barlines.musicxml` renders three single-line percussion parts joined by a `<part-group>` with `<group-symbol>bracket</group-symbol>` and `<group-barline>yes</group-barline>`.

- Measure 1. The continuous barline between measures 1 and 2 extends above the top single line and below the bottom single line.

### Renderers

- Behind Bars: agrees, extends the continuous barline visibly above the top single line and below the bottom single line
- MuseScore: agrees, extends the barlines visibly above the top single line and below the bottom single line
- Verovio: agrees, extends single-line percussion barlines visibly beyond the outside single lines
- OSMD: agrees, extends the barlines visibly above the top single line and below the bottom single line (drawn per stave)

### Checks

1. Does the continuous barline joining the three single-line percussion parts extend clearly above the top line and below the bottom line?
   Crop: measure 1, part 2, 10 above, 10 below
   Book: p. 534, 0.11 0.50 0.35 0.17
