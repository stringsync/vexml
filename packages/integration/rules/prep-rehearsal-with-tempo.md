### The rule

When a rehearsal mark coincides with a tempo indication at a barline, keep the rehearsal mark closest to the barline with the tempo following it horizontally (or stack the rehearsal mark above the tempo), never placing the rehearsal mark after the tempo over a later beat. See Behind Bars pp. 485–486.

### The test case

`prep-rehearsal-tempo.musicxml` places both `<rehearsal>A</rehearsal>` and `<words font-weight="bold">Meno mosso</words>` (with `<sound tempo="72"/>`) at beat 1 of measure 2 with no explicit coordinates.

- Measure 2: the framed `A` should sit at the barline ahead of or stacked above `Meno mosso` with no overlap, never pushed to the right of the tempo text.

### Renderers

- Behind Bars: agrees, places the rehearsal mark at the barline ahead of `meno mosso` (a) or stacked above it (b), never after the tempo
- MuseScore: agrees, places boxed `A` at the barline with `Meno mosso` following it horizontally
- Verovio: agrees, stacks boxed `A` directly above `Meno mosso` at the barline
- OSMD: agrees, stacks boxed `A` directly above `Meno mosso` at the barline

### Checks

1. Does rehearsal mark `A` sit at the barline ahead of or above `Meno mosso` without overlapping or shifting after the tempo?
   Crop: measure 2, part 1, 10 above, 4 below
   Book: p. 485, 0.12 0.82 0.52 0.09
