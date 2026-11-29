### The rule

Differentiate independent-repetition signs from ordinary repeat barlines using curved wings (`<repeat winged="curved"/>`) extending above and below the repeat barlines. See Behind Bars p. 623.

### The test case

`free-unmeasured.musicxml` isolates unmeasured-bar and free-rhythm notation across measures.

- Measure 7. A single treble stave containing four beamed eighth notes enclosed by forward and backward repeat barlines carrying `winged="curved"`.

### Renderers

- Behind Bars: agrees, draws curved end notches extending above and below both the opening and closing repeat barlines
- MuseScore: unavailable, ignores `winged="curved"` and draws plain repeat barlines
- Verovio: unavailable, ignores `winged="curved"` and draws plain repeat barlines
- OSMD: unavailable, ignores `winged="curved"` and draws plain repeat barlines

### Checks

1. Do both the forward and backward repeat barlines in measure 7 carry curved wings extending above the top stave line and below the bottom stave line?
   Crop: measure 7, 5 above, 4 below
   Book: p. 623, 0.37 0.27 0.12 0.08
