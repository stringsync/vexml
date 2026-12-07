---
name: vexml
description: Render MusicXML sheet music in the browser with @stringsync/vexml. Use when installing vexml, rendering a .musicxml or .mxl file into a DOM element, sizing or scaling a score, choosing a layout or overflow mode, printing pages to PNG, customizing fonts and colors, driving a playback cursor or playhead, timing a score with readTimeline, inserting gap measures for media sync, drawing on canvas layers, markers or a loupe over the score, listening to pointer events on notes, editing notes with EditingSession, or caching and server-rendering snapshots.
---

# vexml

`@stringsync/vexml` renders MusicXML to a `<div>` in the browser. Playground: https://vexml.dev

## Install

```sh
npm install @stringsync/vexml
```

## Render

```ts
import { render } from '@stringsync/vexml';

const res = await fetch('song.musicxml'); // or .mxl
const musicXML = await res.text();        // or .blob() for .mxl
const score = await render(musicXML, element);
```

`render(source, element, config?)` accepts a MusicXML string (`.musicxml`, `.xml`), an
`.mxl` Blob, or an mdom `MDocument`, and resolves to a `Score`. Any format mdom parses works
through the document: for Guitar Pro 7/8 `.gp`,
`render(await new GuitarProParser().parseFromBlob(file), element)` with `GuitarProParser`
from `@stringsync/mdom`. Call `score.dispose()` when the score is
removed; it releases layers and event subscriptions.

### Progressive rendering

`progressive: true` shows the first screen of a long score first: `render` resolves once the
systems filling the visible part of the container (or `scrollContainer`) are drawn, and the
rest draw in idle slices, top to bottom. The pixels are the same once complete. The `Score`
is complete from the start: parts, measures, durations and the playback timeline. The
layout is planned as the systems draw, so the systems not yet drawn are a forecast: how
many there are, which measures each holds and their geometry (each `System`, `MeasureBox`
and note rect, each step's `x` and `systemRect`) can change after every `draw` event until
the event names the system, from when it is exact; `getSystems()` reads the current count.
A pointer over an undrawn system hits nothing. A cursor moved onto such a system draws
through it synchronously first, so cursors and `follow()` are always exact.
`score.isComplete()` and `score.whenComplete()` tell when the whole score is drawn; await
the latter before reading geometry across the score. `score.snapshot()` draws the rest
first. A panoramic or paged layout, a layout following the document (`documentLayout`) or
widening on overflow, and a snapshot, draw whole and report complete at once. A system
found wider than the page after the first screen widens the page from then on (the header
is drawn again across it; systems already drawn keep their draw). Disposing the score
cancels the slices left.

```ts
const score = await render(musicXML, element, { progressive: true });
score.events.on('draw', (e) => e.systems.forEach((s) => refreshOverlay(s)));
score.events.on('complete', () => enableExport());
```

## Sizing and centering

The score scales to fit its container and centers itself with no CSS; resizing the
container re-scales instantly. `layout.referenceWidth` sets the width the score is
engraved at (default 816px, 8.5in).

Override with the `.vexml-canvas` class:

```css
.vexml-canvas { width: 600px; height: auto; }
```

Capping the container turns it into a scroll box: `width`/`maxWidth` scrolls
horizontally (pair with `layout: { type: 'panoramic' }` for a single row),
`height`/`maxHeight` scrolls vertically. `score.setMaxHeight(px | null)` changes the cap
later without a rerender.

For sticky signatures, panoramic scaling, page printing or overflow, read [Layout](references/layout.md).

For font loading, color configuration and theme changes, read [Appearance](references/appearance.md).

## Events

`score.events.on(type, handler)` returns an unsubscribe function; call it when done.
Types: `pointermove`, `pointerdown`, `pointerup`, `click` (each `{ target, point, native }`),
`hover` (fires once per change of element under the pointer, including while scrolling;
never for touch), `scroll`, `resize`, and for a progressive render (see Render) `draw`
(`{ systems: number[] }`, the systems a slice drew) and `complete`. `target` is null on empty space; narrow it with
`instanceof` (`Note`, `TabPosition`, `MeasureBox`, ...), since its `type` string doesn't
narrow in TypeScript. `point` is in score space. Notes expose `halo` and `color` toggles:
`.on(cssColor)` / `.off()`.

```ts
import { Note } from '@stringsync/vexml';

let previous: Note | null = null;

score.events.on('hover', (e) => {
  const current = e.target instanceof Note ? e.target : null;
  if (current !== previous) {
    previous?.halo.off();
    current?.halo.on('rgba(41, 98, 255, 0.35)');
    previous = current;
  }
});
```

For playback, gap measures or timing before rendering, read [Playback](references/playback.md).

For canvas layers, markers and the loupe, read [Overlays](references/overlays.md).

## Editing

For editing sessions, selection, navigation and drag handling, read [Editing](references/editing.md).

## Snapshots

For caching, restoring or server-rendering scores, read [Snapshots](references/snapshots.md).

## Cleanup

```ts
layer.dispose();
score.dispose();
```
