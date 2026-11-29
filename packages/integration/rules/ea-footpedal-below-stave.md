### The rule

Place footpedal trigger numerals and brief verbal descriptions below the performer's stave, keeping them clear of dynamics and hairpins. See Behind Bars p. 598.

### The test case

`ea-footpedal.musicxml` places `p`, a crescendo hairpin, and `mp` below a two-measure flute stave alongside below-stave circled footpedal triggers `1` (`change reverb.`) and `2` (`stop reverb.`).

- Measures 1–2. Both circled footpedal numerals and their verbal descriptions sit cleanly below the stave without colliding with the dynamics, hairpin, or each other.

### Renderers

- Behind Bars: agrees, places circled footpedal trigger numerals and short descriptions below the stave clear of dynamics and hairpins
- MuseScore: agrees, places circled `1` and `change reverb.` cleanly below the stave clear of `p` and the crescendo hairpin
- Verovio: agrees, places circled `1` and `change reverb.` below the stave clear of `p` and the crescendo hairpin
- OSMD: unavailable, omits circle enclosures on `<words>` and crowds the below-stave labels together

### Checks

1. Are the circled footpedal numerals and verbal descriptions placed cleanly below the stave without colliding with `p`, `mp`, or the crescendo hairpin?
   Crop: measure 1, 4 above, 14 below
   Book: p. 598, 0.12 0.51 0.78 0.15
