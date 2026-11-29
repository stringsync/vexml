### The rule

Join electronic staves with a margin bracket (even a single electronic stave may take a square bracket to stand out), using a curly brace for staves of like material and a square bracket (with sub-brackets where needed) for different timbres or textures. See Behind Bars p. 597.

### The test case

`ea-brackets.musicxml` places an unbracketed percussion stave (`Perc.`) above a single-stave electronic part (`Playback`) wrapped in its own `<part-group>` square bracket, followed by a three-stave electronic group (`Birdsong`, `Metal I`, `Metal II`) joined by an outer square bracket with an inner `<group-symbol>square</group-symbol>` sub-bracket on `Metal I` and `Metal II`.

- Measure 1. `Playback` carries a complete single-stave square bracket at the left margin, `Birdsong` through `Metal II` share an outer square bracket spanning all three staves, and `Metal I` and `Metal II` carry a distinct inner sub-bracket.

### Renderers

- Behind Bars: agrees, draws a complete single-stave square bracket on `Playback` and an outer bracket with an inner sub-bracket on grouped electronic staves
- MuseScore: agrees, draws the grouped electronic brackets and sub-bracket cleanly on the electronic staves
- Verovio: agrees, draws the single-stave bracket on `Playback` and the outer bracket spanning `Birdsong` through `Metal II`
- OSMD: differs, draws the outer bracket spanning `Birdsong` through `Metal II` but omits the single-stave bracket and inner sub-bracket

### Checks

1. Does `Playback` have a complete single-stave square bracket, and do `Birdsong` through `Metal II` have an outer bracket spanning all three staves with an inner sub-bracket on `Metal I` and `Metal II`?
   Crop: measure 1, part 2, 10 above, 30 below
   Book: p. 597, 0.12 0.34 0.80 0.33
