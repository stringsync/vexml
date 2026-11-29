### The rule

When a cue stave appears above a player's stave, tempo indications and rehearsal marks sit above the cue stave rather than between the cue stave and the player's stave. See Behind Bars p. 576.

### The test case

`part-cue-stave-layout.musicxml` places a boxed rehearsal mark `A` at measure 2 and a bold tempo marking `Più mosso` at measure 3 on the cue stave above the player's stave.

- Measures 2–3. Both the rehearsal mark `A` and the tempo marking `Più mosso` appear cleanly above the top line of the cue stave.

### Renderers

- Behind Bars: agrees, rehearsal mark and tempo text sit above the cue stave
- MuseScore: agrees, rehearsal mark and tempo text sit above the cue stave
- Verovio: agrees, rehearsal mark and tempo text sit above the cue stave
- OSMD: agrees, rehearsal mark and tempo text sit above the cue stave

### Checks

1. Do the rehearsal mark `A` and tempo marking `Più mosso` sit cleanly above the cue stave rather than between the staves?
   Crop: measure 2, 30 spaces, 5 above, 10 below
   Book: p. 577, 0.12 0.17 0.80 0.14
