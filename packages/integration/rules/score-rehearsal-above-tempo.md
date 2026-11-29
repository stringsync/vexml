### The rule

Place rehearsal marks and first-/second-time ending brackets above tempo indications when they coincide at the same barline. See Behind Bars p. 520.

### The test case

`score-rehearsal-tempo.musicxml` renders a single-stave excerpt with rehearsal mark `A` and tempo `Allegro` at measure 1, and a first-time ending bracket with tempo `Più mosso` at measure 2.

- Measure 1. Rehearsal mark `A` and tempo `Allegro` coincide at beat 1.
- Measure 2. First-time ending bracket and tempo `Più mosso` coincide at beat 1.

### Renderers

- Behind Bars: agrees, places rehearsal marks and first-/second-time ending brackets above tempo indications
- MuseScore: agrees, places the first-time ending bracket above `Più mosso` and sets rehearsal `A` and `Allegro` side by side on one line
- Verovio: agrees, places the first-time ending bracket above `Più mosso` and sets rehearsal `A` and `Allegro` side by side on one line
- OSMD: agrees, places both rehearsal `A` above `Allegro` and the first-time ending bracket above `Più mosso`

### Checks

1. Does rehearsal mark `A` sit above the tempo indication `Allegro` in measure 1?
   Crop: measure 1, 10 above, 4 below
2. Does the first-time ending bracket sit above the tempo indication `Più mosso` in measure 2?
   Crop: measure 2, 10 above, 4 below
