### The rule

Write notes of free duration within a defined time-span as stemless black noteheads (`<stem>none</stem>` on quarter notes). See Behind Bars p. 628.

### The test case

`free-unmeasured.musicxml` isolates unmeasured-bar and free-rhythm notation across measures.

- Measure 6. An unmeasured bar (`<senza-misura/>`) containing four quarter notes (F4, A4, C5, G4) each carrying `<stem>none</stem>` under `freely`.

### Renderers

- Behind Bars: agrees, writes free-duration notes as stemless black noteheads
- MuseScore: agrees, draws all four quarter notes as filled black noteheads at their written pitches with no stems
- Verovio: agrees, draws all four quarter notes as filled black noteheads at their written pitches with no stems
- OSMD: agrees, draws all four quarter notes as filled black noteheads at their written pitches with no stems

### Checks

1. Do all four free-duration notes in measure 6 render as filled black noteheads at their written pitches with no stems?
   Crop: measure 6, 5 above, 4 below
