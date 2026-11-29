### The rule

In a brass band score, give each percussion player a separate stave or single line, and bracket and bar timpani and percussion staves together to separate them from the brass section. See Behind Bars pp. 546–547.

### The test case

`brass-band-percussion.musicxml` places an ungrouped Bass Trombone stave above a `<part-group>` (`<group-symbol>bracket</group-symbol>`, `<group-barline>yes</group-barline>`) containing a 5-line Timpani stave and a 1-line unpitched Percussion stave.

- Measure 1. Left margin brackets Timpani and Percussion together while leaving Bass Trombone unbracketed above; the barline after measure 1 connects Timpani and Percussion and breaks below Bass Trombone.

### Renderers

- Behind Bars: agrees, brackets and bars timpani and percussion staves together separately from the brass section
- MuseScore: agrees, brackets and bars timpani and single-line percussion together with a barline break below brass
- Verovio: agrees, brackets and bars timpani and single-line percussion together with a barline break below brass
- OSMD: agrees, brackets and bars timpani and single-line percussion together with a barline break below brass

### Checks

1. Are the timpani and single-line percussion staves bracketed and barred together, separate from the brass stave above?
   Crop: measure 1, part 2, 18 above, 18 below
   Book: p. 547, 0.45 0.72 0.48 0.24
