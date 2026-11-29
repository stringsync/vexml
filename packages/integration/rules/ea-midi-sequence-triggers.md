### The rule

Place framed MIDI sequence activation labels (`Seq. 4`, `Seq. 5`) above the stave aligned precisely at their trigger point (including mid-bar over divided rests), clear of notes, beams, and accents. See Behind Bars p. 602.

### The test case

`ea-midi-sequence.musicxml` places a boxed `Seq. 4` label above beat 3's accented chord in measure 1 and a boxed `Seq. 5` label above beat 2's divided quarter rest in measure 2 of a grand-staff `Elec. keybd.` part.

- Measures 1–2. `Seq. 4` sits boxed above beat 3 clear of the chord and accent, and `Seq. 5` sits boxed above beat 2's quarter rest.

### Renderers

- Behind Bars: agrees, aligns framed sequence labels above their exact activation beat including over divided rests
- MuseScore: agrees, aligns boxed `Seq. 4` over beat 3's accented chord and boxed `Seq. 5` over beat 2's divided rest
- Verovio: agrees, aligns boxed `Seq. 4` over beat 3's accented chord and boxed `Seq. 5` over beat 2's divided rest
- OSMD: unavailable, omits rectangular enclosures on `<words>` while aligning plain `Seq. 4` and `Seq. 5` above their beats

### Checks

1. Is boxed `Seq. 4` aligned above beat 3's accented chord in measure 1 with no collisions?
   Crop: measure 1, part 1, staff 1, 10 above, 16 below
   Book: p. 602, 0.08 0.56 0.80 0.14
2. Is boxed `Seq. 5` aligned above beat 2's divided quarter rest in measure 2?
   Crop: measure 2, part 1, staff 1, 10 above, 16 below
   Book: p. 602, 0.08 0.56 0.80 0.14
