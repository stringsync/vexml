### The rule

In an orchestral reduction, draw unplayable or out-of-reach orchestral material on the piano staves as cue-sized notes noticeably smaller than the full-sized reduction notes. See Behind Bars pp. 550, 552.

### The test case

`reduction-cue-notes.musicxml` places a two-staff piano reduction with cue-sized (`<cue/>`) countermelody notes in voice 2 of the right hand (measure 1) and out-of-reach cue-sized low bass notes in voice 4 of the left hand (measure 2).

- Measure 1. Cue-sized quarter notes in the right hand render noticeably smaller than the full-sized half notes above them.
- Measure 2. Out-of-reach cue-sized low bass half notes render noticeably smaller than the full-sized left-hand chords above them.

### Renderers

- Behind Bars: agrees, draws added cue material and out-of-reach pitches on the piano staves at cue size
- MuseScore: agrees, draws cue-sized notes clearly smaller than full-sized notes in both hands
- Verovio: agrees, draws cue-sized notes clearly smaller than full-sized notes in both hands
- OSMD: agrees, draws cue-sized notes clearly smaller than full-sized notes in both hands

### Checks

1. Do the cue-sized notes in both piano staves render noticeably smaller than the full-sized reduction notes?
   Crop: measure 1, part 1, 8 above, 22 below
   Book: p. 550, 0.08 0.28 0.80 0.17
