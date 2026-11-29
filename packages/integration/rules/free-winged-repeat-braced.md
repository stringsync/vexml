### The rule

In a braced part, join independent-repetition repeat barlines or curved-wing brackets across both staves, with the curved wings above the upper stave and below the lower stave. See Behind Bars p. 623.

### The test case

`free-winged-repeat.musicxml` isolates a braced two-stave piano part with curved-wing repeat barlines.

- Measure 1. A braced grand staff (treble and bass clefs) in `2/4` enclosed by forward and backward repeat barlines carrying `winged="curved"`, followed by a normal measure 2.

### Renderers

- Behind Bars: agrees, joins the repeat barlines across both braced staves with curved wings above the upper stave and below the lower stave
- MuseScore: unavailable, ignores `winged="curved"` and draws plain repeat barlines across the braced staves
- Verovio: unavailable, ignores `winged="curved"` and draws plain repeat barlines across the braced staves
- OSMD: unavailable, ignores `winged="curved"` and draws plain repeat barlines across the braced staves

### Checks

1. Do the curved-wing repeat barlines join both staves of the braced piano part, with curved wings above the upper stave and below the lower stave?
   Crop: measure 1, 5 above, 18 below
   Book: p. 623, 0.47 0.69 0.44 0.12
