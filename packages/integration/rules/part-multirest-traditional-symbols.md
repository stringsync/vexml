### The rule

When traditional-style multiple rests (`use-symbols="yes"`) are requested, combine vertical and horizontal rest symbols for 2 to 9 bars and switch to a centred horizontal beam for 10 or more bars, with the bar-count numeral centred above the stave. See Behind Bars p. 564.

### The test case

`part-multirest.musicxml` follows the opening 4-bar H-bar with `<multiple-rest use-symbols="yes">` runs of 2, 4, 6, and 10 bars on System 1.

- Measures 5, 7, 11, 17 (bars 2–5 of System 1). Traditional rest symbols for 2, 4, and 6 bars, switching to a centred horizontal H-bar for 10 bars.

### Renderers

- Behind Bars: agrees, uses traditional rest symbols for 2–9 bars and switches to a centred horizontal H-bar for 10 bars
- MuseScore: unavailable, ignores `use-symbols="yes"` and draws horizontal H-bars for every count
- Verovio: differs, draws traditional vertical rest bars for 2–9 bars and also draws 4+4+2 vertical bars for 10 instead of an H-bar
- OSMD: unavailable, ignores `use-symbols="yes"` and draws horizontal H-bars for every count

### Checks

1. Do the 2-, 4-, and 6-bar traditional rests draw traditional rest symbols while the 10-bar rest switches to a centred horizontal H-bar?
   Crop: measure 1, 105 spaces, 6 above, 2 below
   Book: p. 564, 0.11 0.82 0.77 0.07
