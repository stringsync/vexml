### The rule

In instrumental parts, repeat barlines and first- and second-time ending brackets still appear around multi-bar rests, with the volta brackets sitting cleanly above the multi-bar rest numerals and the backward repeat barline closing the first-time multi-bar rest. See Behind Bars p. 579.

### The test case

`part-volta-multirest.musicxml` opens with a forward repeat over a 4-bar multi-rest (measures 1–4), followed by a 2-bar first-time ending multi-rest ending in a backward repeat barline (measures 5–6), a 2-bar second-time ending multi-rest (measures 7–8), and a playing entry at measure 9.

- Measures 1–8. Both volta brackets sit above the `2` multi-rest numerals without collision, and the backward repeat barline closes the first-time multi-bar rest between `1.` and `2.`.

### Renderers

- Behind Bars: agrees, volta brackets sit above the multi-rest numerals and the backward repeat barline closes the first-time multi-bar rest
- MuseScore: agrees, volta brackets sit above the multi-rest numerals and the backward repeat barline closes the first-time multi-bar rest
- Verovio: agrees, volta brackets sit above the multi-rest numerals and the backward repeat barline closes the first-time multi-bar rest
- OSMD: agrees, volta brackets sit above the multi-rest numerals and the backward repeat barline closes the first-time multi-bar rest

### Checks

1. Do the `1.` and `2.` volta brackets sit cleanly above the multi-bar rest numerals, and does the backward repeat barline appear at the end of the first-time multi-bar rest?
   Crop: measure 1, 50 spaces, 5 above, 2 below
   Book: p. 579, 0.13 0.69 0.79 0.06
