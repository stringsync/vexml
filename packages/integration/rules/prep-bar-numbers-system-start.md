### The rule

Place bar numbers at the start of each system above the top stave, numbering the first complete bar as bar 1 (omitting any pickup measure and bar 1 itself) without framing boxes when rehearsal figures are used, so players can orient themselves at system starts without cluttering the opening bar. See Behind Bars p. 484.

### The test case

`prep-bar-numbers.musicxml` opens with an implicit quarter-note pickup (`number="0" implicit="yes"`) followed by five complete 4/4 measures, with a system break before measure 4 (`<print new-system="yes"/>`).

- System 1 (measures 0–3): neither the implicit pickup nor measure 1 should carry a printed bar number.
- System 2 (measures 4–5): measure 4 should carry a plain bar number above the top stave at the start of the system.

### Renderers

- Behind Bars: agrees, places system-start bar numbers above the top stave and omits pickup and bar 1
- MuseScore: agrees, omits bar numbers on the implicit pickup and bar 1
- Verovio: agrees, omits bar numbers on the implicit pickup and bar 1
- OSMD: differs, prints bar number 1 at the barline after the pickup as well as bar 4 at system 2

### Checks

1. Are the implicit pickup and bar 1 left unnumbered on system 1 while bar 4 is numbered above the stave at the start of system 2?
   Crop: measure 1, part 1, 20 spaces, 6 above, 22 below
