### The rule

Draw a pair of thick diagonal system dividers midway between consecutive orchestral systems on a page when `<system-dividers>` is declared, protruding into the margin. See Behind Bars p. 521.

### The test case

`score-system-dividers.musicxml` renders a two-part, two-system string excerpt declaring `<left-divider print-object="yes"/>` and `<right-divider print-object="yes"/>` in `<defaults><system-layout><system-dividers>`.

- Measure 1–2. System break between measures 1 and 2 with both left and right system dividers enabled.

### Renderers

- Behind Bars: agrees, draws pairs of thick diagonal strokes midway between consecutive systems at the left and right margins
- MuseScore: agrees, draws pairs of thick diagonal strokes midway between consecutive systems at both left and right margins
- Verovio: unavailable, omits `<system-dividers>`
- OSMD: unavailable, omits `<system-dividers>`

### Checks

1. Do pairs of thick diagonal system dividers appear midway between the two systems at the left and right margins?
   Crop: measure 1, part 2, 4 above, 22 below
   Book: p. 521, 0.13 0.42 0.74 0.14
