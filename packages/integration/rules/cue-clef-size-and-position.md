### The rule

Draw a cue clef at mid-system clef size (about two-thirds of a full-sized clef), retaining the player’s full-sized clef at the start of the stave and placing the cue clef after opening key/time signatures (without printing a cautionary cue clef at the end of the preceding system) or after leading rests right before the cue notes. See Behind Bars pp. 573–574.

### The test case

`part-cue-notation.musicxml` System 2 opens Measure 5 with a new key and 3/4 time signature followed by `<clef additional="yes" size="cue">` (bass clef) for a Bassoon cue, reinstates treble clef for Measure 6, and places a mid-bar cue bass clef after a leading quarter rest in Measure 7.

- Measure 5. The Flute’s full-sized treble clef should remain at the start of System 2 with the small cue bass clef placed after the key and time signatures (and no cautionary cue clef at the end of System 1).
- Measure 7. The small cue bass clef sits after the leading quarter rest, immediately before the cue notes.

### Renderers

- Behind Bars: agrees, retains the player’s full-sized opening clef and draws the small cue clef after the opening signatures and after leading rests
- MuseScore: agrees, retains the player’s full-sized opening treble clef, draws the small cue bass clef after the opening signatures, and draws the mid-bar cue bass clef small after the leading rest
- Verovio: agrees, retains the player’s full-sized opening treble clef, draws the small cue bass clef after the opening signatures, and draws the mid-bar cue bass clef small after the leading rest
- OSMD: differs, replaces the opening treble clef with a full-sized bass clef (though the mid-bar cue bass clef is small after the leading rest)

### Checks

1. Does Measure 5 retain the player’s full-sized treble clef at the start of the stave and draw the cue bass clef small after the key and time signatures without a cautionary cue clef on the previous system?
   Crop: measure 5, 5 above, 4 below
   Book: p. 573, 0.13 0.80 0.77 0.14
2. Does Measure 7 draw the mid-bar cue bass clef small after the leading quarter rest, clear of the following cue note?
   Crop: measure 7, 5 above, 4 below
   Book: p. 573, 0.42 0.87 0.25 0.08
