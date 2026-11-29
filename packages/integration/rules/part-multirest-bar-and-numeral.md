### The rule

Draw a multiple-rest bar as an extended horizontal beam centred on the middle stave-line with vertical end notches reaching the adjacent stave-lines, and place the bold bar-count numeral centred above the stave. See Behind Bars pp. 564–565.

### The test case

`part-multirest.musicxml` opens with a 4-bar multiple rest (`<multiple-rest>4</multiple-rest>`) on a 5-line treble stave in 4/4.

- Measure 1. A 4-bar multiple rest draws the centred horizontal H-bar with vertical end notches and the bold numeral `4` centred above the stave.

### Renderers

- Behind Bars: agrees, draws the centred horizontal H-bar with vertical end notches and bold numeral above the stave
- MuseScore: agrees, draws the centred horizontal H-bar with vertical end notches and bold numeral `4` centred above the stave
- Verovio: differs, draws a traditional vertical 4-bar rest symbol instead of the horizontal H-bar
- OSMD: agrees, draws the centred horizontal H-bar with vertical end notches and bold numeral `4` centred above the stave

### Checks

1. Does the 4-bar multiple rest draw a centred horizontal H-bar with vertical end notches and the bold numeral `4` centred above the stave?
   Crop: measure 1, 5 above, 2 below
   Book: p. 565, 0.36 0.30 0.47 0.06
