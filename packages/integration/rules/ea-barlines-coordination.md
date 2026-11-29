### The rule

Draw barlines through an electronic stave when co-ordination with metrical acoustic parts is required, and omit interior barlines (`<bar-style>none</bar-style>`) from an independent electronic stave alongside a barred acoustic part. See Behind Bars pp. 599–600.

### The test case

`ea-barlines.musicxml` pairs a three-measure barred Violin stave with a single-line `Electronics` stave whose interior right barlines on measures 1 and 2 carry `<bar-style>none</bar-style>`.

- Measures 1–3. The Violin stave displays normal barlines between measures 1–2 and 2–3, while the independent `Electronics` stave omits those interior barlines.

### Renderers

- Behind Bars: agrees, omits interior barlines on an independent electronic stave while keeping barlines on the acoustic stave
- MuseScore: agrees, keeps Violin's interior barlines while omitting interior barlines on the independent `Electronics` stave
- Verovio: differs, draws interior barlines on the `Electronics` stave despite `<bar-style>none</bar-style>`
- OSMD: differs, omits interior barlines on both Violin and `Electronics` when only `Electronics` sets `<bar-style>none</bar-style>`

### Checks

1. Does the Violin stave keep its interior barlines while the independent `Electronics` stave omits them?
   Crop: measure 2, part 1, 4 above, 18 below
