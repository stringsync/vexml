## Sticky clef and key

A panoramic score can keep its clefs and key signatures in view while it scrolls
sideways. Once the opening clefs and keys have scrolled wholly out of view, a strip
holding the staff lines, braces, clefs and keys stays pinned at the scroll box's left
edge, as if the page were folded over there. It switches to the new clef or key when a
change scrolls under it; the time signature is not repeated.

```ts
await render(musicXML, element, {
  layout: { type: 'panoramic', stickySignatures: true },
  maxWidth: 800, // or scroll in your own box via scrollContainer
});
```

The fold covers the container's full height, padding included, and its paper takes
`backgroundColor` or else the nearest painted background behind the score. The cursor
scrolls to the right of the fold, and pointer events on it hit nothing. Restyle it with
CSS variables on the container or any ancestor:

```css
.score {
  --vexml-fold-background: #fffdf5;
  --vexml-fold-shadow: linear-gradient(to right, rgba(0, 0, 0, 0.25), transparent);
  --vexml-fold-shadow-width: 20px;
}
```

## Scaling a panoramic line

A panoramic line can be shown smaller or larger than it is engraved. Scale it with the layout
rather than with CSS `zoom` or a `transform` on an ancestor, which vexml can't see: its canvases
are painted at the shown size, and layers, markers, decorations, the cursor, element rects and
the sticky fold all follow.

```ts
await render(musicXML, element, {
  scrollContainer: scroller,
  layout: { type: 'panoramic', stickySignatures: true, fitHeight: 126 }, // or scale: 0.45
});
```

`scale` is CSS px per score px. `fitHeight` fits the line into a strip that many CSS px tall
instead: the staves sit in the middle of the strip, and the line is scaled until whatever
reaches furthest above or below them touches its edge, so the blank margin around the line is
cropped off rather than shrinking the music.

## Printing pages

A `paged` layout fits systems onto fixed-size pages (never splitting a system) and stacks
them on screen. Each page has its own canvas, so it prints sharp at any `pixelRatio`.
Letter is 816x1056 CSS px, A4 794x1123.

```ts
const score = await render(musicXML, element, {
  layout: { type: 'paged', pageWidth: 816, pageHeight: 1056, margin: 48 },
  pixelRatio: 3, // print resolution, independent of window.devicePixelRatio
  backgroundColor: '#ffffff',
});
const pngs = await Promise.all(score.getPages().map((page) => page.toBlob('image/png')));
```

`page.toBlob()` is the page with margins on opaque paper (`backgroundColor`, else the
background behind the score, else white), without layers, markers or cursors.
`page.toCanvas()` returns the canvas, e.g. for a PDF library. The element may be hidden
(`visibility: hidden`, off screen) but must be in the document. `getPages()` is empty for
other layouts.

To paint an arbitrary score-space `Rect` onto a caller-owned 2D canvas on any layout (such
as an off-screen upcoming system in `standard` or `progressive` mode), transform the canvas
context into score space and call `score.paintRegion(ctx, region, { scale })`. On progressive
renders this engraves intersecting systems first, defaults `scale` to the stage pixel ratio,
honors active voice focus and ink colors, and throws after `score.dispose()`.

## When a line won't fit

A MusicXML file may carry its own line breaks laid out for a different page. When a
line needs more room than the reference width, `layout.overflow` decides what gives:

```ts
await render(musicXML, element, {
  layout: { type: 'standard', overflow: 'widen' },
});
```

| mode | result |
| --- | --- |
| `'wrap'` (default) | the line is broken in two; every system fits the reference width |
| `'allow'` | the line keeps its measures and runs past the reference width; the page grows |
| `'widen'` | the reference width grows until every line fits; the score engraves wider and renders smaller |

Reach for `'widen'` to get the engraving the file describes. Set
`layout.honorSystemBreaks: false` to ignore the document's breaks and wrap on width alone.

## Reproduce the source engraving

On standard and paged scores, `layout.documentLayout` controls how much of
the MusicXML engraving vexml uses. Its default, `'ignore'`, applies vexml's
spacing. Use `'follow'` to read the source page width, margins, staff and system
distances, measure widths and supported note and marking positions. Distances
may grow to clear the ink. Use `'strict'` to keep supplied distances and widths
even if neighboring objects overlap. Missing positions still use the renderer's
defaults. `honorSystemBreaks` separately controls the written line breaks.
In standard layout set `honorPageLayout: false` to ignore imported page dimensions and margins while following measure and staff layout.

## Adjust density and line endings

| Setting | When to change it |
| --- | --- |
| `noteSpacing` (36) | Increase the overall space per note. |
| `softmaxFactor` (10) | Change how that space is divided between longer and shorter values. |
| `systemSpacing` | Set vertical space between stacked systems in pixels. |
| `maxSystemFill` (0.9) | Lower the threshold to break near-full lines earlier. |
| `minLastSystemFill` (0.75) | Justify the last line only once it fills this fraction of the reference width. |
| `stretchSingleSystem` (true) | Turn off to let a short incipit use the last-line rule. |

A fixed `width` or `height` creates a scroll box; `maxWidth` and `maxHeight`
cap it only on overflow. When an ancestor owns scrolling, pass that element as
`scrollContainer` so cursor visibility, follow and scroll events use the right box.

In paged layout, following the document also reads page dimensions, margins,
top-system distance and explicit page breaks. With automatic layout a written
page break can begin a system without forcing a new page. Material wider than
a fixed page is clipped at its edge.
