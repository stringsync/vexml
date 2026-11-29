### The rule

Keep timpani barlines separate from the percussion section while joining all percussion staves and lines with continuous barlines. See Behind Bars p. 534.

### The test case

`percussion-section-brackets.musicxml` renders a Timpani stave outside a percussion `<part-group>` with `<group-barline>yes</group-barline>` spanning a two-stave Marimba and a single-line Snare Drum.

- Measure 1. The right barline breaks in the gap between Timpani and Marimba while running continuously across Marimba and Snare Drum.

### Renderers

- Behind Bars: agrees, separates Timpani barlines from the continuous percussion barlines
- MuseScore: agrees, separates Timpani barlines from Marimba (breaking before the single-line Snare stave)
- Verovio: agrees, separates Timpani barlines from the continuous Marimba and Snare percussion barline
- OSMD: differs, separates Timpani barlines from Marimba but breaks the barline between Marimba and Snare

### Checks

1. Does the measure-1 barline break between Timpani and Marimba while connecting Marimba’s staves and Snare Drum continuously?
   Crop: measure 1, part 2, 10 above, 18 below
   Book: p. 534, 0.30 0.20 0.19 0.16
