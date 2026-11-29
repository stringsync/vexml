### The rule

Align simultaneous chords across staves by their normal-side noteheads so displaced adjacent seconds fall outside the alignment without breaking vertical alignment with other parts. See Behind Bars pp. 490–491.

### The test case

`prep-vertical-alignment.musicxml` pairs a braced piano part with a cello stave across two measures: measure 1 has a down-stem half-note second (G4 and A4) in the treble stave, an up-stem half-note second (E3 and F3) in the bass stave, and a half note (C3) in the cello; measure 2 repeats the layout with whole-note seconds (D5 and E5, G3 and A3) against a cello whole note (C3).

- Measures 1–2: the normal-side noteheads of both piano staves should align vertically with the cello notehead while the displaced second noteheads sit outside that column.

### Renderers

- Behind Bars: agrees, aligns the normal-side noteheads of simultaneous seconds with the third part while displaced heads fall outside
- MuseScore: agrees, aligns the treble down-stem normal right head and bass up-stem normal left head vertically with the cello notehead
- Verovio: agrees, aligns the treble down-stem normal right head and bass up-stem normal left head vertically with the cello notehead
- OSMD: agrees, aligns the treble down-stem normal right head and bass up-stem normal left head vertically with the cello notehead

### Checks

1. Do the normal-side noteheads of the stemmed and whole-note seconds align vertically with the cello notehead across measures 1 and 2?
   Crop: measure 1, part 1, 4 above, 30 below
   Book: p. 491, 0.25 0.22 0.32 0.16
