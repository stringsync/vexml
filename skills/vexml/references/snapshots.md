## Snapshots

`score.snapshot()` records a rendered score as JSON-safe data; `render(snapshot, element, config)`
rebuilds it without parsing, layout or drawing (roughly 10x faster on a long score). Cache it,
and fall back on `SnapshotMismatchError`, thrown before the element is touched when the
snapshot's version or engraving config differs from yours:

```ts
try {
  score = await render(JSON.parse(cached), element, config);
} catch (e) {
  if (!(e instanceof SnapshotMismatchError)) throw e;
  score = await render(musicXML, element, config);
}
```

The snapshot records the config that shapes engraving (layout, spacing, numbering, tab and
notation toggles, part labels, font families) and `SNAPSHOT_VERSION`; the error's `reason` is
`'version'`, `'config'` or `'format'`. Width, height, `pixelRatio`, `backgroundColor` and font
colors aren't recorded, so one snapshot serves light and dark themes. It keeps the gaps it was
rendered with and ignores `config.gaps`.

A snapshot score has no document: `getSources()` is empty and `createEditingController` throws.
Everything else (playback, cursors, events, layers, pages, the sticky fold) works.

Four entry points, each for a different place code runs; don't mix them up:

- `@stringsync/vexml`: the browser app. `render`, the Score and everything else.
- `@stringsync/vexml/playback`: shared `VoiceScheduler`, `NoteExpression` types/defaults, and MIDI pitch-bend/vibrato math (`evalPitchCurve`, `combinePitchCurves`, `samplePitchCurve`, `requiredBendRange`, `hasPitchModulation`). Free of mdom, vexflow, layout, and `core/time`.
- `@stringsync/vexml/headless`: Bun or Node only, never the browser. `createSnapshot(input,
  canvas, { config, fonts, fontRegistry })` engraves a snapshot with no DOM. It reads font files
  from disk and uses fontkit (a dependency, imported only here). The caller installs a canvas
  library and passes `createCanvas(1, 1)` and `GlobalFonts` from `@napi-rs/canvas`. Its
  snapshots carry glyph outlines, so they draw (and `render` of them returns) before fonts load.
- `@stringsync/vexml/paint`: a small page script ahead of the app (about 8 KB, no parser,
  vexflow or fontkit). `paint(snapshot, element, config)` draws a snapshot; a later
  `render(snapshot, element, config)` from the main entry adopts the painted canvases without
  a repaint. It throws `SnapshotMismatchError` for another snapshot version, and returns a
  `PaintedScore` whose `dispose()` clears the element for a fallback render. Pass the config
  you render with. Don't import the main entry in that script, or it is no longer small.

A headless snapshot can sit a few px off a browser engraving (canvas libraries measure text
slightly differently); `render` shows it as the server engraved it.

### Generate and display a server snapshot

```ts
// Server
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { createSnapshot } from '@stringsync/vexml/headless';

const snapshot = await createSnapshot(musicXML, createCanvas(1, 1), {
  fontRegistry: GlobalFonts,
});
const json = JSON.stringify(snapshot);
```

Send the JSON to the client. In the small initial script, import `paint` from
`@stringsync/vexml/paint` and call `paint(snapshot, element, config)`. When the
app loads, pass the same snapshot, element and config to `render` to adopt the
canvases and attach interactions.
