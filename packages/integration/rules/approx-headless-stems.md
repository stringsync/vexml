### The rule

For approximate pitch on a five-line stave, draw headless stems (`<notehead>none</notehead>`) with the headless end placed at each note's approximate staff height, cleanly joined to beams, flags, duration dots, and accents. See Behind Bars p. 640.

### The test case

`approx-pitch-stave.musicxml` measure 1: headless notes (`<notehead>none</notehead>`) across varying staff heights, including four beamed 16ths (`A4`, `C5`, `G4`, `D5`), a flagged eighth (`F4`) and eighth rest, a dotted eighth + 16th (`B4`, `E5`), and an accented quarter (`A4`).

### Renderers

- Behind Bars: agrees, draws bare stems without noteheads at varying heights joined to beams, flags, dots, and accents
- MuseScore: agrees, draws bare stems without noteheads at varying heights joined to beams, flag, and accent (omits the dot on the headless dotted eighth)
- Verovio: agrees, draws bare stems without noteheads at varying heights joined to beams, flag, duration dot, and accent
- OSMD: differs, omits stems and flags on `<notehead>none</notehead>` notes, drawing only the bare beams and rest

### Checks

1. Are the stems drawn without noteheads at their varying approximate pitch heights, cleanly joined to the beams, flag, duration dot, and accent?
   Crop: measure 1, 5 above, 5 below
   Book: p. 640, 0.13 0.47 0.74 0.08
