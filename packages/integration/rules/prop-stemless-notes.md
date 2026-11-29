### The rule

Draw stemless black noteheads (`<stem>none</stem>`) cleanly on the stave without stems, preserving slurs, staccato dots, accents, and dynamics. See Behind Bars p. 631.

### The test case

`proportional-stemless.musicxml` measure 1: four stemless quarter notes (`G4`, `B4`, `D5`, `A4`) with `<stem>none</stem>`, a slur over the first two notes, staccato on the third, accent and staccato on the fourth, `pp` below, and `hold until next note` above.

### Renderers

- Behind Bars: agrees, draws stemless black noteheads with slurs, staccato dots, accents, and dynamics
- MuseScore: agrees, draws four stemless black noteheads with slur, staccato dots, accent, and `pp`
- Verovio: agrees, draws four stemless black noteheads with slur, staccato dots, accent, and `pp`
- OSMD: agrees, draws four stemless black noteheads with slur, staccato dots, accent, and `pp`

### Checks

1. Are all four quarter notes drawn without stems, with the slur, staccato dots, and accent cleanly placed?
   Crop: measure 1, 5 above, 5 below
   Book: p. 631, 0.12 0.34 0.78 0.08
