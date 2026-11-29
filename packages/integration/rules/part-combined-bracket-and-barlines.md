### The rule

A combined-instrument part brackets and bars through its staves at each measure, placing tempo and rehearsal marks once above the top stave, dynamics below each stave, technical instructions and multi-bar rest numerals above each stave, and cues on the upper stave only. See Behind Bars p. 583.

### The test case

`part-combined-layout.musicxml` combines two instruments in a bracketed, barred-through `<part-group>` across five measures.

- Measure 1: `Allegro` above the top stave and `mf` below each stave.
- Measures 2–3: 2-bar multi-rest with numeral `2` above each stave.
- Measure 4: `non vib.` above each stave and `pp` below each stave.
- Measure 5: rehearsal mark `A` above the top stave and cue notes labelled `Hn.` on the upper stave over a whole-bar rest on the lower stave.

### Renderers

- Behind Bars: agrees, bracketed and barred through, tempo and rehearsal above top stave, dynamics below each stave, technical text and multi-rest numerals above each stave, cue on upper stave
- MuseScore: agrees, bracketed and barred through, tempo and rehearsal above top stave, dynamics below each stave, technical text and multi-rest numerals above each stave, cue on upper stave
- Verovio: agrees, bracketed and barred through, tempo and rehearsal above top stave, dynamics below each stave, technical text and multi-rest numerals above each stave, cue on upper stave
- OSMD: agrees, bracketed and barred through, tempo and rehearsal above top stave, dynamics below each stave, technical text and multi-rest numerals above each stave, cue on upper stave

### Checks

1. Are both staves bracketed and barred through, with `Allegro` and `A` above the top stave, dynamics below each stave, `2` and `non vib.` above each stave, and cue notes on the upper stave only?
   Crop: measure 1, 50 spaces, 5 above, 16 below
   Book: p. 583, 0.12 0.68 0.80 0.14
