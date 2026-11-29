### The rule

Where room allows, place expression marks below the stave after dynamics; when a hairpin immediately follows a dynamic, align the hairpin with the dynamic and place the expression mark below; when space below is limited, move expression marks above the stave after technical instructions; on braced parts (keyboard and harp), place shared expression marks between the staves after dynamics. See Behind Bars p. 495.

### The test case

`score-expression-marks.musicxml` pairs a Violin stave (Part 1) with a grand-staff Piano (Part 2).

- Measure 1 (Part 1). A dynamic `f`, `espress.` expression mark, and `< >` hairpins sit below the stave; `espress.` clears the dynamic and hairpin line.
- Measure 2 (Part 1). Technical text `con sord.` and expression mark `dolce` sit above the stave without colliding.
- Measure 1 (Part 2). Piano `p` and `cantabile` sit between the two staves.

### Renderers

- Behind Bars: agrees, aligns `f` horizontally with the following `< >` hairpin and places `espress.` below; places `con sord.` and `dolce` above; places piano expression marks between staves
- MuseScore: differs, places `f espress.` together on one horizontal line before the `< >` hairpin
- Verovio: agrees, aligns `f` horizontally with the following `< >` hairpin and places `espress.` below; places piano `p` and `cantabile` between staves
- OSMD: agrees, aligns `f` horizontally with the following `< >` hairpin and places `espress.` below; places piano `p` and `cantabile` between staves

### Checks

1. Does `espress.` sit cleanly below the aligned `f` and hairpin, do `con sord.` and `dolce` stack cleanly above measure 2, and does `cantabile` sit between the piano staves?
   Crop: measure 1, part 1, 8 above, 10 below
   Book: p. 495, 0.18 0.45 0.65 0.10
