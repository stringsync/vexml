### The rule

Join interior barlines through each bracketed instrumental section and through braced parts while breaking them between sections and around braced parts, and join all staves at the left edge with a continuous systemic barline. See Behind Bars pp. 518–519, 521.

### The test case

`score-section-barlines.musicxml` renders a five-part orchestral excerpt with a bracketed Woodwind pair (Flute, Oboe), an ungrouped braced Piano, and a bracketed String pair (Violin, Cello).

- Measure 1. Left margin shows the continuous systemic barline joining all staves; the measure 1–2 barline runs through Woodwinds, Piano, and Strings individually while breaking between sections.

### Renderers

- Behind Bars: agrees, joins barlines within bracketed sections and braced parts, breaks them between sections, and draws a full-height systemic left barline
- MuseScore: agrees, joins barlines within Woodwinds, Piano, and Strings, breaks them between sections, and draws the full-height systemic left barline
- Verovio: agrees, joins barlines within Woodwinds, Piano, and Strings, breaks them between sections, and draws the full-height systemic left barline
- OSMD: agrees, joins barlines within Woodwinds, Piano, and Strings, breaks them between sections, and draws the full-height systemic left barline

### Checks

1. Do interior barlines run continuously within Woodwinds, Piano, and Strings while breaking between them, with a single continuous systemic barline joining all staves at the left edge?
   Crop: measure 1, part 3, 24 above, 28 below
   Book: p. 515, 0.13 0.70 0.18 0.22
