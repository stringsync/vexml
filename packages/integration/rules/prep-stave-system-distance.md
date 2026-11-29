### The rule

Keep staves at least one stave height apart so notation does not look cramped, and separate adjacent systems by more than the widest intra-system stave distance so the eye distinguishes systems clearly. See Behind Bars pp. 488–489.

### The test case

`prep-stave-system-distance.musicxml` is a four-measure braced piano score split into two systems (`<print new-system="yes"/>` on measure 3) with dynamics between the staves on both systems.

- Systems 1–2: the treble and bass staves within each system should sit at least one stave height (4 spaces) apart, and the gap between systems 1 and 2 should exceed the intra-system stave gap.

### Renderers

- Behind Bars: agrees, spaces braced staves at least one stave height apart and leaves a wider gap between systems than within a system
- MuseScore: agrees, spaces braced staves well over one stave height apart with a wider gap between systems
- Verovio: agrees, spaces braced staves at least one stave height apart with a wider gap between systems
- OSMD: agrees, spaces braced staves at least one stave height apart with a clearly wider gap between systems

### Checks

1. Are the braced piano staves at least one stave height apart, with a noticeably wider gap between systems 1 and 2 than between the staves of each system?
   Crop: measure 1, part 1, 4 above, 36 below
   Book: p. 489, 0.12 0.10 0.38 0.16
