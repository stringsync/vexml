### The rule

In a cue bar carrying a full-sized whole-bar rest alongside cue notes, keep the whole-bar rest full-sized and displaced clear of the cue notes, with cue stems reversed away from the stave (or consistent within one cue) so the cue and rest do not collide. See Behind Bars pp. 570–571.

### The test case

`part-cue-notation.musicxml` Measure 3 places cue eighth and quarter notes in voice 1 (no explicit stem directions) alongside a full-sized whole-bar rest (`<rest measure="yes"/>`) in voice 2 (no explicit display pitch).

- Measure 3. Voice 1’s cue notes take consistent upward stems away from the stave while voice 2’s full-sized whole-bar rest sits displaced below the cue notes without colliding.

### Renderers

- Behind Bars: agrees, draws cue notes with stems away from the stave and a full-sized whole-bar rest displaced cleanly below
- MuseScore: agrees, draws cue notes with stems away from the stave and a full-sized whole-bar rest displaced cleanly below
- Verovio: agrees, draws cue notes with stems away from the stave and a full-sized whole-bar rest displaced cleanly below
- OSMD: agrees, draws cue notes with stems away from the stave and a full-sized whole-bar rest displaced cleanly below

### Checks

1. Does Measure 3 keep the whole-bar rest full-sized and displaced cleanly clear of the cue notes and stems?
   Crop: measure 3, 6 above, 4 below
   Book: p. 571, 0.13 0.34 0.78 0.09
