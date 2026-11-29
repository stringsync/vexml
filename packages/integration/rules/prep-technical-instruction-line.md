### The rule

Place technical instructions above the stave in conspicuous non-bold text and extend a duration-specific instruction with a dashed continuation line ending in a downward end bracket, so the player sees clearly where the technique starts and ends. See Behind Bars pp. 492–493.

### The test case

`prep-technical-instructions.musicxml` places `<words>sul G</words>` with a dashed `<bracket type="start" line-type="dashed" line-end="none"/>` at measure 1 beat 1 (no explicit placement), continuing through measure 2 where `<bracket type="stop" line-end="down"/>` ends it with a downward hook.

- Measures 1–2: `sul G` should appear above the stave in non-bold text, followed by a dashed continuation line with a downward end hook clear of the word and notes.

### Renderers

- Behind Bars: agrees, places `sul G` above the stave in non-bold text followed inline by a dashed continuation line with a downward end bracket
- MuseScore: differs, places unplaced `sul G` below the stave with an inline dashed continuation line
- Verovio: differs, places unplaced `sul G` below the stave in italic with a short isolated dash
- OSMD: differs, places unplaced `sul G` below the stave in roman type and omits the dashed continuation bracket

### Checks

1. Does `sul G` sit above the stave in non-bold text with its dashed continuation line and downward end hook clear of the text and stave?
   Crop: measure 1, part 1, 90 spaces, 8 above, 4 below
   Book: p. 493, 0.40 0.46 0.20 0.035
