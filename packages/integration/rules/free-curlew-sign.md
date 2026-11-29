### The rule

Place Britten’s Curlew sign (`<fermata>curlew</fermata>`) above a sustained note or rest to indicate that its duration may be longer or shorter than written until a co-ordination signal arrives. See Behind Bars p. 612.

### The test case

`free-unmeasured.musicxml` isolates unmeasured-bar and free-rhythm notation across measures.

- Measures 4–5. Measure 4 holds a whole note C5 with `<notations><fermata>curlew</fermata></notations>` and measure 5 holds a whole-bar rest with `<notations><fermata>curlew</fermata></notations>`, neither specifying a `type` attribute.

### Renderers

- Behind Bars: agrees, places Britten’s Curlew sign upright above the stave centred over sustained notes and over whole-bar rests
- MuseScore: agrees, draws Britten’s Curlew sign upright above the stave centred over both the whole note and the whole-bar rest
- Verovio: unavailable, does not implement `<fermata>curlew</fermata>` and falls back to a normal fermata
- OSMD: unavailable, does not implement `<fermata>curlew</fermata>` and falls back to a normal fermata

### Checks

1. Does Britten’s Curlew sign sit upright above the stave, centred over the sustained whole note in measure 4?
   Crop: measure 4, 5 above, 4 below
   Book: p. 612, 0.26 0.69 0.20 0.08

2. Does Britten’s Curlew sign sit upright above the stave, centred over the whole-bar rest in measure 5?
   Crop: measure 5, 5 above, 4 below
   Book: p. 612, 0.36 0.87 0.12 0.06
