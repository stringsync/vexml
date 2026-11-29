### The rule

A cue stave above a player's stave is drawn at reduced cue size, joined to the player's stave at the start of the system by a systemic barline and across coinciding measures by continuous barlines. See Behind Bars p. 576.

### The test case

`part-cue-stave-layout.musicxml` places a `<staff-type>cue</staff-type>` stave above a full-size player stave inside a `<part-group>` with `<group-barline>yes</group-barline>`.

- Measures 1–3. The cue stave has visibly smaller stave-line spacing than the player stave below it, with a systemic barline at the left and continuous barlines joining both staves at each coinciding barline.

### Renderers

- Behind Bars: agrees, cue stave drawn smaller above the player's stave with systemic and coinciding barlines joining them
- MuseScore: agrees, cue stave drawn smaller above the player's stave with systemic and coinciding barlines joining them
- Verovio: agrees, cue stave drawn smaller above the player's stave with systemic and coinciding barlines joining them
- OSMD: differs, draws cue stave at full size without joining barlines between the staves

### Checks

1. Is the cue stave drawn smaller than the player's stave below it, joined by a systemic barline at the start and continuous barlines at each coinciding measure?
   Crop: measure 1, 3 above, 15 below
   Book: p. 576, 0.08 0.24 0.80 0.14
