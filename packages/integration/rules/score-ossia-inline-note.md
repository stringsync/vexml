### The rule

Notate a simple ossia alternative pitch as a cue-sized notehead in round brackets on the same stem as the preferred pitch. See Behind Bars p. 497.

### The test case

`score-ossia-inline.musicxml` sets two 4/4 bass-clef measures where half notes carry an alternative cue-sized `<chord/>` notehead with `parentheses="yes"` on the same stem.

- Measure 1, beat 3. Main C4 half note shares a stem with a cue-sized parenthesized E3 alternative notehead.
- Measure 2, beat 1. Main B3 half note shares a stem with a cue-sized parenthesized D3 alternative notehead.

### Renderers

- Behind Bars: agrees, draws the ossia pitch as a small cue-sized notehead in round brackets on the same stem as the preferred pitch
- MuseScore: agrees, draws the ossia pitch as a cue-sized notehead in round brackets on the same stem
- Verovio: agrees, draws the ossia pitch as a cue-sized notehead in round brackets on the same stem
- OSMD: differs, draws the ossia pitch at full notehead size without brackets

### Checks

1. Is the alternative ossia pitch drawn as a smaller notehead in round brackets on the same stem as the preferred pitch?
   Crop: measure 1, 6 above, 6 below
   Book: p. 497, 0.21 0.23 0.56 0.09
