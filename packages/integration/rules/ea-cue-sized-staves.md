### The rule

Draw pre-recorded, live-processed, or delay-line electronic staves (and sounding-pitch cue staves above a trigger keyboard) at cue size (about 75% of full size) so the acoustic performer's line stands out. See Behind Bars pp. 597, 602–603.

### The test case

`ea-cue-staves.musicxml` places a cue-sized (`<staff-size>75</staff-size>`) `Sounding` stave above a full-sized `Elec. keybd.` stave and a cue-sized (`<staff-size>75</staff-size>`) `Delay` stave below it.

- Measure 1. Both the upper `Sounding` stave and lower `Delay` stave render at 75% of the full-sized keyboard stave's height, with proportionally scaled clefs, time signatures, and notes.

### Renderers

- Behind Bars: agrees, draws cue-sized electronic and sounding staves noticeably smaller than the full-sized performer stave
- MuseScore: agrees, draws both `Sounding` and `Delay` staves at 75% size flanking the full-sized `Elec. keybd.` stave
- Verovio: agrees, draws both `Sounding` and `Delay` staves at 75% size flanking the full-sized `Elec. keybd.` stave
- OSMD: unavailable, ignores `<staff-size>` and draws all three staves at full size

### Checks

1. Are the `Sounding` and `Delay` staves drawn noticeably smaller (~75%) than the full-sized `Elec. keybd.` stave between them?
   Crop: measure 1, part 2, 14 above, 14 below
   Book: p. 602, 0.08 0.15 0.80 0.14
