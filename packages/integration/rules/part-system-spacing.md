### The rule

Leave sufficient vertical space between systems in an instrumental part so dynamics, articulations, and tempo or expression markings never collide with ledger lines or markings on the adjacent system. See Behind Bars p. 558.

### The test case

`part-system-spacing.musicxml` places two systems of a violin part (`<print new-system="yes"/>` at measure 3): system 1 carries low notes with accents, hairpins, `mf`, `sf`, and `rit.` below the stave, and system 2 opens with `a tempo` above high ledger-line notes (D6 to G6) under a slur.

- Measure 1 & Measure 3. The `mf` dynamic below system 1 and `a tempo` above system 2 must have clear vertical separation with no touching or ambiguity.

### Renderers

- Behind Bars: agrees, requires ample vertical space between systems so below-stave markings never crowd above-stave markings on the next system
- MuseScore: agrees, separates system 1's `mf` cleanly from system 2's `a tempo` with generous vertical whitespace
- Verovio: agrees, leaves generous vertical separation between adjacent systems
- OSMD: agrees, separates system 1's `mf` cleanly from system 2's `a tempo` with clear vertical whitespace

### Checks

1. Is there clear vertical separation between system 1's below-stave markings (`mf`, accents, hairpins) and system 2's above-stave `a tempo` and high ledger-line notes?
   Crop: measure 1, part 1, 6 above, 28 below
   Book: p. 558, 0.08 0.26 0.80 0.14
