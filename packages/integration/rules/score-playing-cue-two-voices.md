### The rule

When a playing cue appears on a stave whose instrument is simultaneously playing, notate the cue in small (cue-sized) notes on the same stave with separate opposing stem directions, retaining the cue's dynamics and explanatory label. See Behind Bars p. 498.

### The test case

`score-playing-cue.musicxml` sets two 4/4 measures in treble clef with Voice 1 cue-sized notes (`<cue/>`, `<type size="cue">`) and `Play cue if Alto Fl. absent` + `pp` above, and Voice 2 full-sized sustained notes with `pp` below.

- Measure 1. Cue quarter notes draw smaller with upward stems, while full-sized half notes stem downward.
- Measure 2. Cue half notes draw smaller above a full-sized whole note.

### Renderers

- Behind Bars: agrees, draws playing-cue notes at cue size with upward stems opposing the full-sized playing voice's downward stems, with cue label and dynamics for both voices
- MuseScore: agrees, draws cue notes smaller with upward stems opposing the playing voice's downward stems, with cue label and both `pp` dynamics above and below
- Verovio: agrees, draws cue notes smaller with upward stems opposing the playing voice's downward stems, with cue label and both `pp` dynamics above and below
- OSMD: differs, draws cue notes smaller with opposing stems and cue label, but omits the upper cue `pp` dynamic

### Checks

1. Are the playing-cue notes drawn at cue size with upward stems opposing the full-sized playing voice's downward stems, with cue label and dynamics clear?
   Crop: measure 1, 8 above, 8 below
   Book: p. 498, 0.08 0.61 0.80 0.18
