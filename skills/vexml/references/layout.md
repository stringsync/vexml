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
