# Walkthrough 01: Static Rendering vs. Live Editing

How `render()` turns MusicXML, `.mxl`, an `MDocument`, or a cached `ScoreSnapshot` into an interactive tiled-canvas `Score`, and how `renderLive()` keeps a single `Score` synchronized in place with an editor-owned `MDocument.history`. All paths are relative to `vexml/`.

## Big-Picture Flow

```d2
direction: right

caller: Caller {
  static_in: "render(string | Blob | MDocument | ScoreSnapshot, div, config)"
  live_in: "renderLive(MDocument, div, config)"
  edit_ops: "EditingSession / MDocument.history\n(edit, undo, redo)"
}

root: "Composition Root (packages/vexml/render.ts)" {
  check: "resolveConfig() + SnapshotReader.check() / Gaps.check()\n(throws before touching container)"
  stage: Stage + TiledSurface + CanvasPaintProbe
  renderer: ScoreRenderer
}

static_path: "Static Path (ScoreRenderer.render)" {
  snap: "SnapshotReader.read() -> PaintDecoder\n(skips parse, layout, draw; adopts paint() tiles)"
  doc: DefaultScoreParser -> DefaultImageLoader -> GlyphCollector retry
  prog: "ScoreEngraver.beginProgressive()\n(standard layout: drawFirstScreen + BrowserIdleScheduler)"
  whole: "ScoreEngraver.engrave()\n(LayoutPlanner -> ScoreDrawer -> PaintList)"
}

live_path: "Live Path (ScoreRenderer.renderLive)" {
  init: "LiveEngraver.engraveFull()\n(whole score; captures LiveEngraveState per system)"
  cache: "LiveRenders (LRU <= 64 steps, <= 500k unique ops)\nkeyed by MHistoryChange.stepId"
  inc: "LiveEngraver.engraveUpdate()\n(dirty measures -> drawSingleSystem -> PaintTranslator splice)"
  fallback: "Fallback to finishFullStandard() / engraveFull()\n(structure, boundary, break, or cross-system seam changed)"
}

out: Live Stage & Score Handle {
  engrave: "Stage.engrave(Engraving) + setFold/clearFold\n(same DOM, scroll holds, no flash)"
  score: "Score\n(ElementIndex, Sequence, CursorController, EditingController)"
}

caller.static_in -> root.check
caller.live_in -> root.check
root.check -> root.stage -> root.renderer

root.renderer -> static_path.snap: ScoreSnapshot
root.renderer -> static_path.doc: string / Blob / MDocument
static_path.doc -> static_path.prog: "config.progressive && standard"
static_path.doc -> static_path.whole: otherwise
static_path.snap -> out.engrave
static_path.prog -> out.engrave
static_path.whole -> out.engrave

root.renderer -> live_path.init: initial render
live_path.init -> live_path.cache -> out.engrave
caller.edit_ops -> live_path.cache: "document.history 'change'"
live_path.cache -> out.engrave: "cache hit (undo/redo: tile repaint only)"
live_path.cache -> live_path.inc: "cache miss (fresh ScoreEngraver)"
live_path.inc -> live_path.fallback: guard fails
live_path.inc -> out.engrave: spliced ops
live_path.fallback -> out.engrave: full ops
out.engrave -> out.score
```

---

## 1. Static `render()` Hop-by-Hop

Entry point: `render()` in `packages/vexml/render.ts`.

1. **Validate before touching the DOM** (`packages/vexml/render.ts`):
   - `resolveConfig(config)` (`packages/vexml/config.ts`) merges partial caller options over `DEFAULT_CONFIG`.
   - Constructs `ScoreReader(new DynamicGlyphs())` and `Gaps(resolved.gaps, new GapInserter(reader))`.
   - If `SnapshotReader.isSnapshot(input)` (`packages/vexml/snapshot-reader.ts`), runs `new SnapshotReader(resolved).check(input)` to validate `format`, `SNAPSHOT_VERSION`, and non-gap engraving config (`snapshotConfig`). Throws `SnapshotMismatchError` before `Stage` touches `container`.
   - Otherwise runs `gaps.check(input)` (`packages/vexml/gaps.ts`), rejecting positioned gaps on an `MDocument` (never mutated) and named-measure gaps on string/Blob input.
2. **Build the `Stage` and `ScoreRenderer`** (`renderer()` in `packages/vexml/render.ts`):
   - Derives `fit = layout.type !== 'panoramic' && width == null && maxWidth == null` (scale down to fit narrower containers and center; panoramic or capped-width layouts keep intrinsic width and scroll).
   - Creates `Stage` (`packages/vexml/stage.ts`), which attaches `.vexml-canvas` (`ScoreBox`), a `TiledSurface` (`TILE_SIZE`, `TILE_BUDGET`), a `CanvasPaintProbe`, and a `ResizeObserver`.
   - Wires `DefaultFontLoader` (split Bravura on `BRAVURA_COMMON_RANGE` and `BRAVURA_REST_RANGE`), `DefaultScoreParser`, `ScoreEngraver.create(...)`, `ElementFactory`, `SequenceFactory`, `BrowserIdleScheduler`, and `DefaultImageLoader` into `ScoreRenderer` (`packages/vexml/score-renderer.ts`).
3. **Config check & font boot** (`ScoreRenderer.render()` in `packages/vexml/score-renderer.ts`):
   - `engraver.check()` validates `minLastSystemFill`, font `url`/`faces` mutual exclusion and `unicodeRange`, `pixelRatio`, and panoramic/paged dimensions.
   - Starts `fontLoader.load(stage.container, config.fonts)` to apply font CSS vars on the container and set VexFlow's global glyph fonts.
4. **Branch A: `ScoreSnapshot` fast path** (`ScoreRenderer.render()` -> `restore()`):
   - Decodes any embedded data-URI images via `imageLoader.loadDataUris(input.paint.images)`.
   - `SnapshotReader.read(input, decodedImages)` decodes `PaintOp[]` via `PaintDecoder` (`packages/vexml/paint-decoder.ts`), builds `RecordedFold` if panoramic, and attaches `SnapshotFingerprint.of(input)` to the `Engraving`.
   - If `input.outlines` is present (server-outlined via `createSnapshot()` / `TextOutliner`), skips waiting on `fonts` (`fonts.catch(() => {})`) because text paints as vector paths. Otherwise awaits `fonts` and `fontLoader.ensure(textOf(engraving))`.
   - `stage.engrave(engraving)` adopts pre-painted tiles left in the container by `@stringsync/vexml/paint` (`SnapshotPainter`) when the `ScoreBox.paintKey(fingerprint, dpr, ink)` matches (zero repaint).
   - `ElementFactory.build()` and `SequenceFactory.restore()` rebuild the hit-test `ElementIndex` and playback `Sequence` from snapshot data (no `MDocument` nodes). Returns `Score` backed by `StoredSnapshot`.
5. **Branch B: Document / MusicXML / `.mxl` path** (`ScoreRenderer.render()` -> `engrave()`):
   - Awaits `fonts`, then wraps `stage.probe` in `GlyphCollector` (`packages/vexml/glyph-collector.ts`) to record every `(font, text)` measured during layout and draw.
   - `DefaultScoreParser.parse(input)` produces an `MDocument`; `DefaultImageLoader.load()` loads any `<image>` directions referenced by `engraver.imageSourcesOf(document.score)`.
   - **Whole engraving (`ScoreEngraver.engrave()` in `packages/vexml/score-engraver.ts`):**
     1. `configuredGaps.resolve(document)` locates or inserts gap measures.
     2. `new ProbeTextCanvas(probe).install()` routes VexFlow's text measurements through `probe`.
     3. `LayoutPlanner.plan()` (`packages/vexml/layout-planner.ts`) computes logarithmic note widths, line breaks, and stave offsets.
     4. `ScoreDrawer.draw()` (`packages/vexml/score-drawer.ts`) drives `SystemDraw` (`packages/vexml/system-draw.ts`) -> `DrawPass` (`packages/vexml/draw-pass.ts`), recording VexFlow calls into `PaintList` via `RecordingCanvasContext` and collecting hit boxes in `GeometryCollector`. If a system overflows above or spills between staves (`SpillTracker` / `SpillResolver`), `SystemDraw` rewinds only that system in `PaintList` and redraws it with the extra clearance.
     5. `assembleEngraved()` builds `ElementIndex`, `Sequence`, `GapInfo[]`, and `ScoreRecording`.
   - **Progressive engraving (`config.progressive && layout.type === 'standard'`):**
     - `ScoreEngraver.beginProgressive()` plans systems 0–1 via `LazyLayoutPlan`, forecasts the rest with `ProvisionalGeometry`, builds placeable elements and timeline immediately, draws the first screen (`progressive.drawFirstScreen(stage)`), and schedules remaining systems via `BrowserIdleScheduler` (`ProgressiveEngraving.start()`), emitting `draw` events on `Score`.
   - **Split-font retry:** If `fontLoader.ensure(collector.samples())` had to fetch a new `unicode-range` face (e.g., rare Bravura glyphs), `stage.probe.forget()` clears stale measurements and `ScoreRenderer` runs `engrave()` a second time from a fresh parse with the face resident.
   - `finish()` calls `stage.engrave()` + `stage.setFold()` and returns `Score`.

---

## 2. `renderLive()` Hop-by-Hop

Entry point: `renderLive(document, container, config)` in `packages/vexml/render.ts`.

1. **Initial whole engraving** (`ScoreRenderer.renderLive()` in `packages/vexml/score-renderer.ts`):
   - Validates `gaps.check(document)`, `engraver.check()`, loads fonts and embedded images, and creates one shared `DefaultDecorations(stage)`.
   - Calls `ScoreEngraver.engraveLive()` -> `LiveEngraver.engraveFull()` (`packages/vexml/live-engraver.ts`). Always engraves whole (`config.progressive` is ignored).
   - For `standard` layout, `finishFullStandard()` calls `ScoreDrawer.drawCaptured()` and stores a `LiveEngraveState` containing:
     - Structural fingerprint (`partIds`, `visibleStaves`, `measureCount`, `inferredAccidentals`),
     - Per-measure measured widths (`measuredAreas`),
     - Per-measure boundary signatures (`boundarySignatures` covering measure number/width, `<attributes>`, `<print>`, `<barline>`, and first-measure tempo),
     - `ScoreLayout` and `CapturedScoreDraw` (per-system `SettledSystemSnapshot` with isolated `PaintOp[]` and raw geometry).
   - Runs the same `GlyphCollector` split-font retry on the caller's `document` (no reparse), then calls `stage.engrave()` + `stage.setFold()`.
2. **History subscription & LRU cache** (`LiveRenders` in `packages/vexml/live-renders.ts`):
   - Subscribes to `document.history.events.on('change', (change) => follow(change))`.
   - Caches `LiveRender` objects keyed by `change.stepId` up to `LIVE_RENDER_CAPACITY = 64` steps and `LIVE_RENDER_OP_BUDGET = 500_000` unique `PaintOp`s (shared unchanged system `opChunks` are counted once across cached renders).
   - Because `@stringsync/mdom`'s `MHistory` restores the exact original node instances on undo/redo, a cached `LiveRender`'s elements still point to live document nodes.
3. **Handling an edit, undo, or redo** (`LiveRenders.follow()`):
   - **Cache hit (undo / redo):** Skips layout and engraving completely, repainting the cached `Engraving` onto the same `Stage`.
   - **Cache miss (new edit):** Invokes the `engravers()` factory from `render.ts` to create a **fresh `ScoreReader`, `Gaps`, and `ScoreEngraver`**, then calls `ScoreEngraver.engraveLive(..., { previous, change })` -> `LiveEngraver.engraveUpdate()`:
     1. **Fast-path guards:** Falls back to `engraveFull()` if layout is not `standard`, `change.wholeScore` is true, `affectedMeasures` is empty/out-of-range, `matchesStructure()` fails, or any dirty measure's `measureBoundarySignature()` changed.
     2. **Incremental re-measure & line-break check:** Re-runs `LayoutPlanner.plan()` with `LayoutMeasureCache { reuse: previous.measuredAreas, dirty: dirtyMeasures }` so only edited measures are re-measured. `findDirtySystems()` checks that system breaks (`systemIndex`) did not shift; if any break moved, falls back to `finishFullStandard()`.
     3. **Cross-system seam check:** Falls back to `finishFullStandard()` if any dirty system (or its predecessor) has `reachesPast`, open lyrics, or open figured bass across the system seam.
     4. **System splicing (`spliceSystems()`):** Calls `ScoreDrawer.drawSingleSystem()` only on dirty systems (seeding `prevSystem` bottom/staves/dynamics and `nextElementId` so element IDs never collide). Clean downstream systems are shifted vertically via `PaintTranslator` (`packages/vexml/paint-translator.ts`) if a dirty system's height changed. Any newly introduced boundary span or changed outgoing dynamics aborts splicing and falls back to `finishFullStandard()`.
     5. `assembleStandardDraw()` crops and concatenates header, system, and footer `PaintOp[]` and geometry into the new `DrawResult`.
4. **Synchronous swap in place** (`LiveRenders.follow()` -> `Score`):
   - Runs **synchronously inside the `document.history` notification**, so the rendered score matches the document the moment `edit()`, `undo()`, or `redo()` returns.
   - Clears stale decorations (`decorations.clear()`, `stage.setGlyphColors('selection', [])`), calls `stage.engrave()` and `setFold()`/`clearFold()` without tearing down the DOM (scroll position holds, no blank flash), and dispatches `render` (`{ render, stepId, cached }`).
   - `Score` updates its active `ElementIndex`, `Sequence`, `GapInfo[]`, `Page[]`, and `SnapshotSource`; attached `CursorController` and `EditingController` instances re-resolve against the new render automatically.

---

## 3. Concrete vs. Fake / Headless Wiring

| Role | Browser (`render.ts`) | Headless (`create-snapshot.ts`) | Unit Tests (`render-harness.ts`) |
| --- | --- | --- | --- |
| Stage / Viewport | `Stage` (`TiledSurface` + DOM) | `DetachedViewport` | `FakeStage` / `FakeLiveStage` |
| Text probe | `CanvasPaintProbe` (wrapped by `GlyphCollector` on pass 1) | `CanvasPaintProbe` over caller's `SnapshotCanvas` | `FakePaintProbe` / `CanvasPaintProbe` |
| Fonts | `DefaultFontLoader` (split Bravura) | `HeadlessFonts` (`FontRegistry`) | `RecordingFontLoader` / `NoopFontLoader` |
| Images | `DefaultImageLoader` | `LoadedImages.EMPTY` | `NoopImageLoader` |
| Idle scheduling | `BrowserIdleScheduler` | N/A | `FakeIdleScheduler` |
| History (`renderLive`) | `MDocument.history` | N/A | `MDocument.history` / `FakeLiveHistory` |

---

## 4. Key Invariants & Failure Modes

- **`SnapshotMismatchError` before DOM mutation:** `SnapshotReader.check()` throws (`reason: 'format' | 'version' | 'config'`) before `Stage` touches `container`, so callers can catch it and fall back to `render(musicXML, container, config)` in the same div. `config.gaps` is intentionally ignored when restoring a snapshot because gaps were baked in when it was recorded.
- **Positioned gaps rejected on `MDocument`:** `Gaps.check()` throws if `config.gaps` contains positioned gaps when the input is an `MDocument`, because vexml never mutates caller-owned documents. Call `insertGaps()` (`packages/vexml/insert-gaps.ts`) in a history edit before rendering.
- **Out-of-band `MDocument` edits are invisible to `renderLive()`:** `LiveRenders` only subscribes to `document.history.events`. Mutating `MDocument` nodes directly without going through `document.history` leaves the rendered score and `LiveRenders` cache out of sync.
- **Reusing a `ScoreEngraver` across edits reads stale data:** `ScoreReader` caches per-node reads; `renderLive()` must always construct a fresh `ScoreReader` + `ScoreEngraver` per engraving pass.
- **Elements, `Timeline`, and `Page` handles expire on `render` events:** In `renderLive()`, objects read from `Score` before a `render` event belong to the replaced render. Always re-read from `Score` (or let `CursorController` / `EditingController` follow swaps).
- **Split-font double pass:** When a `unicode-range`-split font loads an additional chunk after pass 1 (`GlyphCollector`), `Stage.probe.forget()` must clear cached glyph metrics before pass 2; otherwise layout reuses fallback-font widths.
- **Incremental splice fallback is always safe:** Any structural change, system-break shift, cross-system lyric/figured-bass/spanner seam, or non-`standard` layout falls back to a full engrave (`engraveFull` / `finishFullStandard`) without corrupting element IDs or geometry.
