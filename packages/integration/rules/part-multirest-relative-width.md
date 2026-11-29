### The rule

When horizontal space allows, proportion successive multiple-rest bar widths according to their bar counts (longer rest counts wider than shorter ones) rather than drawing every multiple-rest bar at the same fixed width. See Behind Bars p. 565.

### The test case

`part-multirest.musicxml` System 2 places a 12-bar multiple rest (Measure 27) beside a 3-bar multiple rest (Measure 39) and a 2-bar multiple rest (Measure 42).

- Measures 27 and 39. Compare the horizontal note-area width of the 12-bar rest against the 3-bar rest on the same system.

### Renderers

- Behind Bars: agrees, draws the longer multiple-rest bar noticeably wider than shorter ones when space allows
- MuseScore: agrees, draws the 12-bar rest noticeably wider than the 3-bar rest on the same system
- Verovio: unavailable, does not map swallowed multi-rest measure indices in the strip
- OSMD: differs, draws consecutive multiple-rest bars at roughly equal fixed width

### Checks

1. Is the 12-bar multiple rest drawn noticeably wider than the 3-bar multiple rest on the same system?
   Crop: measure 27, 6 above, 2 below
   Book: p. 565, 0.36 0.54 0.40 0.08
