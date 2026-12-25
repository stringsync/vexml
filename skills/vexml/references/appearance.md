## Fonts

Font `family`, `url` and `faces` URLs are interpolated into a `<style>` rule and CSS variables, so
never pass raw untrusted input.

```ts
await render(musicXML, element, {
  fonts: {
    // noteheads, clefs, rests, accidentals; default Bravura
    notation: { family: 'Petaluma', url: '/fonts/petaluma.woff2' },
    // part names, lyrics, titles, directions; default Source Sans 3 from Google Fonts.
    // A family with no url must already be on the page.
    text: { family: 'Inter', url: '/fonts/inter.woff2' },
  },
});
```

A notation font other than Bravura needs a `url` (or the app's own `@font-face`); vexml
bundles no other music font.

Bravura ships as two woff2 files: `@stringsync/vexml/fonts/bravura-common.woff2` (about
33 kB) holds the glyphs most scores draw (noteheads, rests, flags, clefs, accidentals, time
signature digits, dynamics, articulations, repeats, tuplets), and
`@stringsync/vexml/fonts/bravura.woff2` (about 247 kB) is the whole face. With no notation
`url` vexml loads them itself through `new URL(..., import.meta.url)`, which Vite, Rollup
and webpack 5 emit as hashed assets: the common file on `BRAVURA_COMMON_RANGE`, the whole
face behind it on `BRAVURA_REST_RANGE`, so a score that draws only common glyphs never
fetches the large file. Layout waits for every glyph a score draws, so a score never paints
with fallback glyphs, and a rare one (an ornament, say) fetches the whole face first.

To cache the files apart from the code and preload them, pass their URLs as `faces` with
the exported ranges, and preload the common file, which nearly every score needs:

```ts
import { BRAVURA_COMMON_RANGE, BRAVURA_REST_RANGE } from '@stringsync/vexml';
import bravuraCommon from '@stringsync/vexml/fonts/bravura-common.woff2?url'; // Vite
import bravura from '@stringsync/vexml/fonts/bravura.woff2?url';

await render(musicXML, element, {
  fonts: {
    notation: {
      family: 'Bravura',
      faces: [
        { url: bravuraCommon, unicodeRange: BRAVURA_COMMON_RANGE },
        { url: bravura, unicodeRange: BRAVURA_REST_RANGE },
      ],
    },
  },
});
// <link rel="preload" href={bravuraCommon} as="font" type="font/woff2" crossorigin>
```

Preload the whole face too only when the app's scores often use rare glyphs: a preload is
fetched whether a score needs it or not. To load the whole face as one file instead, pass
`url: bravura`.

Any font can be split the same way: `faces` in place of `url` (giving both throws), one
`@font-face` per file, every file a score's glyphs need loaded before it draws, so the score
matches the one drawn with the whole face. Give the files ranges that don't overlap: where
two cover a glyph, the browser takes it from the one defined last, fetching that file.

## Colors

`fonts.notation.color` tints engraved glyphs (noteheads, stems, staves, clefs),
`fonts.text.color` the text vexml types (part labels, measure numbers, chord symbols),
and `backgroundColor` paints the container. Each takes any CSS color string.

```ts
await render(musicXML, element, {
  backgroundColor: '#fce4ec',
  fonts: {
    notation: { color: '#1d4ed8' },
    text: { color: '#c2410c' },
  },
});
```

Leave `family` out to recolor a default face, which vexml still loads. A `family` without
a `url` is assumed already on the page (a system font or your own `@font-face`).

## Titles, credits and numbering

Enable `showHeader` for the first page's credits, or title and creator metadata
when credits are absent. It defaults off and panoramic layout omits the heading.
`showPartLabels` independently adds the instrument names beside the first system.
MusicXML can supply images in page credits and directions, including assets
packaged in an MXL archive. Pass the archive as a Blob to retain its resources.

`measureNumbering` defaults to `'document'`, which uses system starts when the
source gives no preference. Override with `'none'`, `'system'`, `'every'`,
`'every-2'` or `'every-3'`. The interval modes also label each system start.
Enable `documentFonts` to honor document text faces for words and lyrics; unavailable
faces fall back to the text font. The notation font still supplies the music glyphs.

## Notation, tab and analysis

Paired notation and tablature are both visible by default. Disable `showTabs` or
`showNotation` to omit that staff type, including parts made entirely of it.
For a standalone tab staff, `tabStemPlacement: 'above'` or `'below'` adds rhythmic
stems and flags; the default `'none'` leaves bare frets. `showTabSlideText` adds
the slide label independently of the slide line, and `showTabHammerPullText`
prints `"H"` / `"P"` labels above the tab staff for explicit `<hammer-on>` and
`<pull-off>` markings while keeping plain `<slur>` arcs unlabeled.

Harmony analysis, chord frames, cross-staff beams, tuplets, percussion, guitar bends
and other notation come from the input. Check the element and attribute rows for
a specific notation before promising a rendering. The coverage table records
drawn, intentionally ignored and missing elements and names the supporting fixtures.
[MusicXML coverage](https://github.com/stringsync/vexml/blob/master/packages/integration/COVERAGE.md)

`render` installs the default styles. For a static stylesheet import
`@stringsync/vexml/css`. The two Bravura font subpaths above are available for
asset bundling or preloading.
