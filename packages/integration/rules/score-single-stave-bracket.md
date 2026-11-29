### The rule

Give an instrumental section of only one stave a square margin bracket in an orchestral score when declared by `<part-group><group-symbol>bracket</group-symbol>`. See Behind Bars p. 516.

### The test case

`score-single-stave-bracket.musicxml` renders a three-part orchestral excerpt with a single-stave Flute section wrapped in `<part-group><group-symbol>bracket</group-symbol>` above a two-stave Violin I and Violin II bracketed section.

- Measure 1. Left margin shows the single-stave Flute section above the two-stave Violin section.

### Renderers

- Behind Bars: agrees, places a square margin bracket beside a single-stave instrumental section
- MuseScore: agrees, draws a square margin bracket beside the single-stave Flute part
- Verovio: differs, merges Flute and the Violin staves into one continuous bracket
- OSMD: differs, omits the bracket on the single-stave Flute part and only brackets Violin I and Violin II

### Checks

1. Does a square margin bracket appear beside the single-stave Flute section just like the two-stave Violin section below it?
   Crop: measure 1, part 1, 4 above, 22 below
   Book: p. 521, 0.14 0.42 0.25 0.06
