### The rule

Render rehearsal letters and figures in conspicuous bold non-italic type framed in a box or circle above the system, centred over or flush-left with the opening barline of the measure, so players can spot rehearsal points immediately without confusing them with bar numbers. See Behind Bars pp. 484–485.

### The test case

`prep-rehearsal-marks.musicxml` has three 4/4 measures: measure 2 carries a default `<rehearsal>A</rehearsal>` with no explicit enclosure or placement, and measure 3 carries `<rehearsal enclosure="circle">12</rehearsal>`.

- Measures 2–3: each rehearsal mark should appear bold and non-italic, framed in a box (default) or circle above the stave at its opening barline.

### Renderers

- Behind Bars: agrees, draws bold non-italic rehearsal marks framed in boxes or circles above the system at the opening barline
- MuseScore: agrees, frames `A` in a box and `12` in a circle in bold non-italic type above their opening barlines
- Verovio: agrees, frames `A` in a box and `12` in a circle in bold non-italic type above their opening barlines
- OSMD: agrees, frames bold non-italic rehearsal marks above the stave at their opening barlines

### Checks

1. Are both rehearsal marks drawn in bold non-italic type framed above the stave at the opening barline of measures 2 and 3?
   Crop: measure 2, part 1, 24 spaces, 8 above, 4 below
   Book: p. 485, 0.12 0.82 0.23 0.08
