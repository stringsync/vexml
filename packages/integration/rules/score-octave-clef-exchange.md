### The rule

When exchanging between a written-pitch instrument and an octave-transposing instrument, place the octave-transposing clef immediately before a mid-system entry and give a cautionary ordinary clef at the end of a system before a new-system entry. See Behind Bars p. 507.

### The test case

`score-octave-clef-exchange.musicxml` sets four 4/4 measures across two systems (forced system break at measure 4).

- Measure 2. After a half rest, a mid-system treble-8va clef (`<clef-octave-change>1</clef-octave-change>`) appears before the `Piccolo` entry.
- Measure 3–4. After `to Flute` and a rest bar, a cautionary ordinary treble clef appears at the end of system 1 before the ordinary treble clef opens system 2.

### Renderers

- Behind Bars: agrees, draws the mid-system treble-8va clef before the Piccolo entry and a cautionary ordinary treble clef at the end of measure 3 before the Flute entry on system 2
- MuseScore: agrees, draws the mid-system treble-8va clef before the Piccolo entry and a cautionary ordinary treble clef at the end of measure 3 before system 2
- Verovio: agrees, draws the mid-system treble-8va clef before the Piccolo entry and a cautionary ordinary treble clef at the end of measure 3 before system 2
- OSMD: agrees, draws the mid-system treble-8va clef before the Piccolo entry and a cautionary ordinary treble clef at the end of measure 3 before system 2

### Checks

1. Does the mid-system treble-8va clef sit before the Piccolo entry in measure 2, and does a cautionary ordinary treble clef appear at the end of measure 3 before system 2?
   Crop: measure 2, 6 above, 6 below
   Book: p. 507, 0.12 0.38 0.79 0.09
