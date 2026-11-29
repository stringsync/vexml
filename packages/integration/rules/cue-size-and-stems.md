### The rule

Draw cue notes and all symbols belonging to the cue (rests, accidentals, articulations) noticeably smaller than full-sized notation (about three-quarters full size), with cue stem lengths of 2–2½ stave-spaces and ledger lines spaced at full-sized stave intervals. See Behind Bars p. 569.

### The test case

`part-cue-notation.musicxml` places an identical rhythm (eighth rest, eighth F♯5 with staccato, eighth A5, eighth C6 on two ledger lines, quarter B4, quarter D4) as cue notation in Measure 1 and full-sized notation in Measure 2.

- Measures 1–2. Cue noteheads, rest, sharp, and staccato draw noticeably smaller than their full-sized counterparts, cue stems are shorter (~2–2½ stave-spaces), and C6’s cue ledger lines align at full stave-space intervals.

### Renderers

- Behind Bars: agrees, draws cue notes, rests, and accidentals smaller with shorter stems and full-interval ledger lines
- MuseScore: agrees, draws cue notes, rests, and accidentals smaller with shorter stems and full-interval ledger lines
- Verovio: agrees, draws cue notes, rests, and accidentals smaller with shorter stems and full-interval ledger lines
- OSMD: agrees, draws cue notes, rests, and accidentals smaller with shorter stems and full-interval ledger lines

### Checks

1. Are Measure 1’s cue notes, rest, accidental, and stems drawn noticeably smaller than Measure 2’s full-sized equivalents while keeping full-interval ledger lines on C6?
   Crop: measure 1, 5 above, 4 below
   Book: p. 570, 0.11 0.21 0.77 0.10
