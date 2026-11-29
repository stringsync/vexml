### The rule

In a wind band score, join each instrumental family with its own square margin bracket and continuous family barlines, breaking interior barlines between families. See Behind Bars pp. 541–543.

### The test case

`band-family-brackets.musicxml` places two woodwind staves (Flute and Clarinet in Bb) and two brass staves (Horn in F and Trumpet in Bb) in separate `<part-group>` elements, each with `<group-symbol>bracket</group-symbol>` and `<group-barline>yes</group-barline>`.

- Measure 1. Left margin shows separate square brackets for woodwinds and brass; the barline after measure 1 spans each family continuously and breaks between Clarinet and Horn.

### Renderers

- Behind Bars: agrees, brackets each instrumental family separately with continuous family barlines broken between families
- MuseScore: agrees, draws separate square brackets and continuous family barlines broken between families
- Verovio: agrees, draws separate square brackets and continuous family barlines broken between families
- OSMD: agrees, draws separate square brackets and continuous family barlines broken between families

### Checks

1. Are woodwinds and brass joined by separate square margin brackets with continuous barlines within each family and a break between families?
   Crop: measure 1, part 2, 12 above, 22 below
   Book: p. 542, 0.08 0.36 0.45 0.25
