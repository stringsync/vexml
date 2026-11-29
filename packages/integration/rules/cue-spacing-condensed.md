### The rule

Close up horizontal note spacing within a cue passage in proportion to the reduced note size so the cue visually contrasts with full-sized notation. See Behind Bars p. 569.

### The test case

`part-cue-notation.musicxml` places identical rhythms in cue size (Measure 1) and full size (Measure 2) on the same system.

- Measures 1–2. Compare the horizontal note-area spacing of Measure 1’s cue notes against Measure 2’s full-sized notes.

### Renderers

- Behind Bars: agrees, condenses horizontal spacing inside cue passages
- MuseScore: differs, spaces cue notes at standard rhythmic width matching full-sized bars
- Verovio: differs, spaces cue notes at standard rhythmic width matching full-sized bars
- OSMD: differs, spaces cue notes at standard rhythmic width matching full-sized bars
- Digital consensus: spaces cue notes at standard rhythmic width matching full-sized bars rather than condensing them

### Checks

1. Are Measure 1’s cue notes spaced cleanly at standard rhythmic width comparable to Measure 2’s full-sized rhythm (matching digital consensus)?
   Crop: measure 1, 5 above, 4 below
   Book: p. 571, 0.19 0.70 0.62 0.06
