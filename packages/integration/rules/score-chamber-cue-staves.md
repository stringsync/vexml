### The rule

In a chamber score doubling as a keyboard playing score, draw the non-keyboard staves at cue size (about three-quarters full size) above the full-size braced keyboard staves and restate tempo markings above the keyboard. See Behind Bars pp. 520, 523.

### The test case

`score-chamber-cue-staves.musicxml` renders a piano trio with 75% cue-sized Violin and Cello staves (`<staff-size>75</staff-size>`) above full-size braced Piano staves, with `Allegro` above both Violin and Piano.

- Measure 1. Violin and Cello staves appear at 75% size above full-size Piano staves with `Allegro` restated above Piano.

### Renderers

- Behind Bars: agrees, draws non-keyboard chamber staves at three-quarters size above full-size keyboard staves with tempo restated above the keyboard
- MuseScore: agrees, draws Violin and Cello at 75% size above full-size braced Piano with `Allegro` restated above the Piano
- Verovio: agrees, draws Violin and Cello at 75% size above full-size braced Piano with `Allegro` restated above the Piano
- OSMD: differs, draws all staves at full size and omits the restated `Allegro` above the Piano

### Checks

1. Do the Violin and Cello staves render at 75% cue size above the full-size braced Piano staves with `Allegro` restated above the Piano?
   Crop: measure 1, part 2, 16 above, 26 below
   Book: p. 515, 0.39 0.35 0.22 0.19
