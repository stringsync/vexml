### The rule

A percussion playing score joins its player staves (including single-line and five-line staves) with a margin bracket and continuous barlines across the system so system breaks are clear. See Behind Bars p. 588.

### The test case

`part-percussion-playing-score.musicxml` groups three players (two single-line unpitched percussion staves above one five-line pitched stave) in a `<part-group>` with `<group-symbol>bracket</group-symbol>` and `<group-barline>yes</group-barline>`.

- Measures 1–3. A single margin bracket spans from the first player's stave to the third player's stave, and barlines run continuously through all three staves.

### Renderers

- Behind Bars: agrees, margin bracket and continuous barlines join all player staves in the playing score
- MuseScore: agrees, margin bracket and continuous barlines join all three player staves
- Verovio: agrees, margin bracket and continuous barlines join all three player staves
- OSMD: agrees, margin bracket and continuous barlines join all three player staves

### Checks

1. Do the margin bracket and barlines span continuously across all three player staves (both single-line staves and the five-line stave)?
   Crop: measure 1, part 3, 20 spaces, 18 above, 3 below
   Book: p. 588, 0.08 0.695 0.80 0.11
