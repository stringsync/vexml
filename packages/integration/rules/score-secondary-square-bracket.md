### The rule

Use a thin right-angled square bracket (`<group-symbol>square</group-symbol>`) as a secondary bracket inside an outer curved section bracket to join like instruments or divided string staves. See Behind Bars p. 518.

### The test case

`score-secondary-square-bracket.musicxml` renders a three-stave divided Violin I section with an outer `<group-symbol>bracket</group-symbol>` spanning all three staves and an inner `<group-symbol>square</group-symbol>` joining the two lower `div.` staves.

- Measure 1. Left margin shows the outer curved section bracket spanning all three staves and the inner secondary square bracket joining staves 2 and 3.

### Renderers

- Behind Bars: agrees, draws a thin right-angled square secondary bracket inside the outer curved beam-thickness section bracket
- MuseScore: agrees, draws a thin right-angled square bracket joining the two lower divided staves inside the outer curved bracket
- Verovio: differs, draws only the outer curved bracket and omits the inner square secondary bracket
- OSMD: agrees, draws a thin right-angled square bracket joining the two lower divided staves inside the outer curved bracket

### Checks

1. Does a thin right-angled square secondary bracket join the two lower divided Violin I staves inside the outer curved section bracket?
   Crop: measure 1, part 2, 12 above, 14 below
   Book: p. 518, 0.14 0.45 0.24 0.18
