### The rule

In a divided string orchestra where each section occupies multiple staves, join each section’s staves with its own margin bracket and continuous barlines while breaking barlines between sections. See Behind Bars pp. 534–536.

### The test case

`divided-strings-layout.musicxml` renders two divided violin sections (Violins I a/b and Violins II a/b), each in its own bracketed `<part-group>` with `<group-barline>yes</group-barline>`.

- Measure 1. Each two-stave section carries its own margin bracket and continuous interior barline, with no barline crossing the gap between Violins I and Violins II.

### Renderers

- Behind Bars: agrees, brackets Violins I and Violins II separately with continuous barlines inside each section and a clear gap between sections
- MuseScore: agrees, brackets Violins I and Violins II separately with continuous barlines inside each section and a clear gap between sections
- Verovio: agrees, brackets Violins I and Violins II separately with continuous barlines inside each section and a clear gap between sections
- OSMD: agrees, brackets Violins I and Violins II separately with continuous barlines inside each section and a clear gap between sections

### Checks

1. Do Violins I and Violins II each have their own margin bracket and continuous barline with the gap between sections left clear?
   Crop: measure 1, part 2, 10 above, 20 below
   Book: p. 535, 0.57 0.18 0.25 0.20
