### The rule

Draw crossed noteheads (`<notehead>x</notehead>`) at their written positions on and outside a five-line stave to show approximate pitch, including chords, beams, and accents. See Behind Bars pp. 640–641.

### The test case

`approx-pitch-stave.musicxml` measure 2: crossed noteheads (`<notehead>x</notehead>`) with `(approx. pitches)` above, showing two beamed eighths (`G4`, `D5`), a crossed-notehead chord (`A4` + `E5`), a high accented crossed note (`A5`), and a low accented crossed note (`B3`).

### Renderers

- Behind Bars: agrees, draws crossed noteheads on and outside the stave with stems, beams, chords, and accents
- MuseScore: agrees, draws all six crossed (`x`) noteheads at their written heights including the chord, beam, ledger lines, and accents
- Verovio: agrees, draws all six crossed (`x`) noteheads at their written heights including the chord, beam, ledger lines, and accents
- OSMD: agrees, draws all six crossed (`x`) noteheads at their written heights including the chord, beam, ledger lines, and accents

### Checks

1. Are all crossed (`x`) noteheads drawn at their written heights on and outside the stave, including the two-note chord, beam, and accents?
   Crop: measure 2, 5 above, 5 below
   Book: p. 641, 0.13 0.21 0.74 0.08
