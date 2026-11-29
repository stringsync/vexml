### The rule

Cancel an existing time signature with an `X` placed on the stave for an unmeasured (`senza misura`) bar or section, and restate the time signature when metred music resumes (even when it matches the previous metre). See Behind Bars pp. 611–612.

### The test case

`free-unmeasured.musicxml` isolates unmeasured-bar and free-rhythm notation across measures.

- Measures 1–3. Measure 1 opens in `2/4` with a half note and a thin double barline (`light-light`); measure 2 declares `<time><senza-misura>X</senza-misura></time>` with `senza misura` above and five quarter notes ending in a thin double barline; measure 3 restates `<time><beats>2</beats><beat-type>4</beat-type></time>` with `a tempo` above.

### Renderers

- Behind Bars: agrees, draws an `X` on the stave to cancel `2/4` at the start of the `senza misura` bar and restates `2/4` when `a tempo` resumes
- MuseScore: unavailable, omits the `X` symbol for `<senza-misura>X</senza-misura>` (restates `2/4` in measure 3)
- Verovio: unavailable, omits the `X` symbol for `<senza-misura>X</senza-misura>` (restates `2/4` in measure 3)
- OSMD: unavailable, does not support `<senza-misura>X</senza-misura>` and prints `4/4` instead (restates `2/4` in measure 3)

### Checks

1. Does measure 2 draw an `X` on the stave in the time-signature position to cancel `2/4`?
   Agreement: book-only
   Crop: measure 2, 5 above, 4 below
   Book: p. 611, 0.24 0.52 0.21 0.14

2. Does measure 3 restate the `2/4` time signature when metred music resumes?
   Agreement: unanimous
   Crop: measure 3, 5 above, 4 below
   Book: p. 611, 0.46 0.52 0.10 0.14
