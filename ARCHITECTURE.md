# vexml Architecture and Wiring Map

Offline-first pipeline and dependency-wiring reference for navigating and troubleshooting `vexml` without AI. All paths are relative to `vexml/`.

## Vertical-Slice Walkthroughs

- [01: Static Rendering vs. Live Editing](docs/walkthroughs/01-rendering-and-live-editing.md): static `render()` (MusicXML / `.mxl` / `MDocument` / `ScoreSnapshot`, progressive drawing, split-font retry, `@stringsync/vexml/paint` tile adoption) vs. `renderLive()` (`MDocument.history`, `LiveEngraver` incremental system splicing, `LiveRenders` undo/redo cache), exact files, and failure modes.

---

## 1. Pipeline Overview

```d2
direction: right

entries: Composition Roots {
  render: "render() / renderLive()\n(packages/vexml/render.ts)"
  headless: "createSnapshot()\n(packages/vexml/create-snapshot.ts)"
  paint: "paint()\n(packages/vexml/paint.ts)"
  timeline: "readTimeline()\n(packages/vexml/read-timeline.ts)"
}

ingest: Input & Reading {
  parser: "DefaultScoreParser\n(MusicXML / .mxl / MDocument)"
  reader: "ScoreReader + Gaps\n(cached node facts + GapInserter)"
  snap_read: "SnapshotReader\n(version/config check + PaintDecoder)"
}

engrave: "Layout & Engraving (ScoreEngraver)" {
  layout: "LayoutPlanner\n(WholeLayoutPlan / LazyLayoutPlan / PagePlanner)"
  draw: "ScoreDrawer -> SystemDraw -> DrawPass\n(translators, builders, CollisionResolver, SpillResolver)"
  live: "LiveEngraver\n(incremental dirty-system splice + PaintTranslator)"
}

output: Recording & Display {
  plist: "PaintList + PaintOp[]\n(RecordingCanvasContext + Ink)"
  stage: "Stage -> TiledSurface\n(ScoreBox, ManagedLayer, ScrollController, Fold)"
  rec: "ScoreRecording / TextOutliner\n(ScoreSnapshot JSON)"
}

handle: Score & Interaction {
  score: "Score\n(ElementIndex, DefaultHitTester, DefaultDecorations)"
  seq: "Sequence / Timeline\n(CursorController, Playhead, VoiceScheduler)"
  edit: "EditingSession + EditingController\n(LiveRenders, SelectionOverlay, EditingNavigator)"
}

entries.render -> ingest.parser: text / .mxl / MDocument
entries.render -> ingest.snap_read: ScoreSnapshot
entries.headless -> ingest.parser: text / .mxl / MDocument
entries.timeline -> ingest.parser: text / .mxl / MDocument
entries.paint -> output.stage: "SnapshotPainter -> TiledSurface (tiles adopted by render)"

ingest.parser -> ingest.reader
ingest.reader -> engrave.layout: standard / panoramic / paged
ingest.reader -> handle.seq: "readTimeline() skips layout & draw"
engrave.layout -> engrave.draw
engrave.draw -> engrave.live: "renderLive() captures per-system snapshots"
engrave.draw -> output.plist: ops + RawGeometry
engrave.live -> output.plist: spliced ops + RawGeometry

output.plist -> output.stage: "Stage.engrave()"
output.plist -> output.rec: "score.snapshot() / createSnapshot()"
ingest.snap_read -> output.stage: "decoded ops (skip layout & draw)"
ingest.snap_read -> handle.score: "ElementFactory.build() + SequenceFactory.restore()"

output.stage -> handle.score: Host + Viewport
output.plist -> handle.score: ElementFactory + SequenceFactory
handle.edit -> engrave.live: "MDocument.history change -> LiveRenders"
```

---

## 2. Package and Subpath Map

### Workspace Packages (`packages/`)

| Package | Role | Primary Entry Point |
| --- | --- | --- |
| `packages/vexml` | Public npm library `@stringsync/vexml` (engraving, tiled canvas stage, playback timeline, live editing, snapshots) | `packages/vexml/index.ts`, `render.ts`, `headless.ts`, `paint.ts`, `playback.ts` |
| `packages/vex` | `bin/vex` workspace CLI (dev playground, Docker integration tests, `render`, `slice`, `fix`, `readme`) | `packages/vex/index.ts` |
| `packages/renderer` | Headless browser rendering harness comparing vexml with reference renderers (OSMD, alphaTab) | `packages/renderer/index.ts` |
| `packages/integration` | MusicXML fixture suite (`__data__/`), screenshot baselines (`__screenshots__/`), and `COVERAGE.md` | `packages/integration/` |
| `packages/benchmarks` | Complete-score render timing and visual lint audit (`manifest.json`) | `packages/benchmarks/README.md` |
| `packages/site` | Interactive playground and docs site (`vexml.dev`) | `packages/site/` |
| `packages/book` | *Behind Bars* engraving reference tooling | `packages/book/index.ts` |

### `@stringsync/vexml` Exported Subpaths (`packages/vexml/package.json`)

| Subpath | File | Isolation Invariant |
| --- | --- | --- |
| `@stringsync/vexml` | `packages/vexml/index.ts` | Main browser entry (`render`, `renderLive`, `readTimeline`, `Score`, `EditingSession`, elements, overlays). |
| `@stringsync/vexml/headless` | `packages/vexml/headless.ts` | Server-side `createSnapshot()` (Node/Bun, no DOM). Kept separate because `HeadlessFonts` reads font files from disk. |
| `@stringsync/vexml/paint` | `packages/vexml/paint.ts` | Minimal pre-hydration `paint()` (`SnapshotPainter`). Holds **no** parser, layout, or VexFlow: only replays snapshot ops onto tiles that `render(snapshot)` later adopts. |
| `@stringsync/vexml/playback` | `packages/vexml/playback.ts` | `VoiceScheduler`, `midi-math`, and expression types. Kept free of `@stringsync/mdom`, VexFlow, layout, and `core/time` imports. |
| `@stringsync/vexml/css` | `packages/vexml/css/vexml.css` | Base stage/container styles. |
| `@stringsync/vexml/fonts/*` | `packages/vexml/assets/fonts/` | Split Bravura fonts (`BravuraCommon.woff2` on `BRAVURA_COMMON_RANGE`, full `Bravura.woff2` on `BRAVURA_REST_RANGE`). |

---

## 3. `packages/vexml/` Stage-by-Stage File Map

`packages/vexml/` is a flat directory (~489 files including tests). Use this index to jump straight to the stage you need.

### Stage 1: Composition Roots, Config & Entry Points
- **Browser rendering:** `render.ts` (`render`, `renderLive`), `index.ts` (public exports)
- **Headless / paint / timing roots:** `headless.ts`, `create-snapshot.ts`, `paint.ts`, `snapshot-painter.ts`, `painted-score.ts`, `playback.ts`, `read-timeline.ts`, `insert-gaps.ts`
- **Config & constants:** `config.ts` (`resolveConfig`, `DEFAULT_CONFIG`), `constants.ts`, `bravura-url.ts`
- **Test composition root:** `render-harness.ts` (`renderedScore`, `liveRenderedScore` onto `FakeStage`)

### Stage 2: Parsing, Document Reading & Gaps
- **Parsing:** `score-parser.ts`, `default-score-parser.ts` (MusicXML string / `.mxl` Blob -> `@stringsync/mdom` `MDocument`, or pass-through for an existing `MDocument`)
- **Document reading & facts:** `score-reader.ts` (cached per-node readers for beams, lyrics, dynamics, tempo, layout, jumps), `dynamic-glyphs.ts`, `mnote-facts.ts`, `inferred-accidentals.ts`, `theoretical-key.ts`, `document-layout.ts`, `appearance.ts`, `measure-scan.ts`, `measure-sequence-iterator.ts`, `smufl.ts`, `font-families.ts`, `font-scale.ts`, `loaded-images.ts`
- **Gap measures:** `gaps.ts`, `gap-inserter.ts`

### Stage 3: Layout Planning & Formatting
- **Planner & plans:** `layout-planner.ts` (logarithmic note-width measurement, line breaking, stave spacing), `layout-plan.ts`, `whole-layout-plan.ts`, `lazy-layout-plan.ts` (progressive lookahead + forecast), `page-planner.ts`, `page-walk.ts`, `header-plan.ts`, `measure-number-plan.ts`
- **Staves & formatting:** `stave-plan.ts`, `stave-factory.ts`, `aligned-formatter.ts`, `system-formatter.ts`, `barline-widths.ts`

### Stage 4: Translators, Builders & Collision / Spill Resolution
- **Core translators:** `voice-translator.ts`, `tab-voice-translator.ts`, `chord-translator.ts`, `notation-translator.ts`, `duration-translator.ts`, `signature-translator.ts`, `barline-translator.ts`
- **Stave, voice & beam builders:** `stave-builder.ts`, `voice-builder.ts`, `beam-builder.ts`, `cross-staff-beam.ts`, `spaced-beam.ts`, `feathered-beam.ts`, `tuplet-builder.ts`, `tremolo-builder.ts`, `bowed-tremolo.ts`, `stave-tremolo.ts`, `vexml-stave-note.ts`, `vexml-grace-note.ts`, `after-grace-group.ts`, `detailed-stave.ts`, `document-tab-stave.ts`, `connector-drawer.ts`, `measure-style-drawer.ts`, `repeat-wing-drawer.ts`, `vexml-overrides.ts`
- **Spanners & markings:** `spanner-builder.ts`, `spanner-resolver.ts`, `slur-builder.ts`, `slur-curve-factory.ts`, `slur-obstacles.ts`, `slur-nesting.ts`, `slur-shape.ts`, `slur-bow.ts`, `tie-builder.ts`, `tie-obstacles.ts`, `tie-specs.ts`, `dashed-tie.ts`, `wedge-builder.ts`, `hairpin.ts`, `pedal-builder.ts`, `pedal-line.ts`, `glissando-builder.ts`, `slide-builder.ts`, `hammer-pull-builder.ts`, `wavy-line-builder.ts`, `ottava-bracket.ts`, `trill-line.ts`, `ending-volta.ts`, `bend-curve.ts`, `tab-bend.ts`, `tab-curve.ts`, `tab-slide-line.ts`, `crisp-curve.ts`, `crisp-tab-slide.ts`, `notation-slide.ts`, `single-slide.ts`
- **Placement, collision & spill:** `direction-placer.ts`, `part-directions.ts`, `lyric-placer.ts`, `lyric-hyphens.ts`, `lyric-melismas.ts`, `voice-articulation-placer.ts`, `collision-resolver.ts`, `spill-tracker.ts`, `spill-resolver.ts`, `voice-note-offset.ts`, `chord-accidental-overlap.ts`, `three-voice-offset.ts`, `unison-head.ts`, `unison-accidental.ts`, `altered-unison-note.ts`, `voice-altered-unison.ts`, `lower-voice-dot.ts`, `middle-line-stem.ts`, `chord-dot.ts`, `chord-parenthesis.ts`
- **Specialized glyphs & annotations:** `chord-diagram-glyph.ts`, `accordion-registration-glyph.ts`, `fermata-glyphs.ts`, `metronome-glyph.ts`, `notehead-glyphs.ts`, `percussion-glyphs.ts`, `woodwind-hole.ts`, `fingering-annotation.ts`, `footnote-annotation.ts`, `lyric-annotation.ts`, `lyric-extend-annotation.ts`, `string-number-annotation.ts`, `technical-annotation.ts`, `technical-arrow.ts`, `technical-mark.ts`, `stave-articulation.ts`, `stave-ornament.ts`, `notehead-articulation.ts`, `notehead-text.ts`, `formatted-text.ts`, `text-enclosure.ts`, `label-spans.ts`, `cancelling-key-signature.ts`, `custom-key-signature.ts`, `staff-key-signature.ts`, `before-barline-cancel.ts`, `extended-time-signature.ts`, `group-time-signature.ts`, `group-time-placeholder.ts`, `mid-key-note.ts`, `mid-time-note.ts`, `attributed-clef-note.ts`, `cue-clef.ts`, `cue-note.ts`, `non-arpeggio-bracket.ts`, `unbroken-arpeggio.ts`, `pause-mark.ts`, `buzz-roll.ts`, `rest-parenthesis.ts`, `flag-stem.ts`, `stem-width.ts`

### Stage 5: Engraving Orchestration, Progressive & Live Engraving
- **Pipeline orchestrators:** `score-renderer.ts` (fonts, images, parse, engrave/restore, `Score` assembly), `score-engraver.ts` (`engrave`, `engraveLive`, `beginProgressive`), `score-drawer.ts`, `system-draw.ts` (system-by-system draw, spill/top-overflow rewind, page settling), `draw-pass.ts` (single-system VexFlow draw into `PaintList` + `GeometryCollector`)
- **Live & progressive:** `live-engraver.ts` (incremental dirty-measure re-measure + dirty-system splice), `live-renders.ts` (`MDocument.history` subscription + LRU/op-budget cache), `score-render.ts`, `progressive-engraving.ts`, `progressive-recording.ts`, `provisional-geometry.ts`, `complete-drawing.ts`, `drawing.ts`, `idle-scheduler.ts`, `browser-idle-scheduler.ts`
- **Geometry & sticky fold:** `geometry-collector.ts`, `fold.ts`, `signature-fold.ts`, `recorded-fold.ts`

### Stage 6: Paint Recording, Tiled Stage & Snapshots
- **Paint recording & replay:** `paint-list.ts`, `paint-op.ts`, `paint-context.ts`, `paint-state.ts`, `recording-canvas-context.ts`, `paint-replayer.ts`, `paint-translator.ts`, `paint-encoder.ts`, `paint-decoder.ts`, `paint-sink.ts`, `affine.ts`, `ink.ts`, `glyph-color-overrides.ts`
- **Text measurement & fonts/images:** `paint-probe.ts`, `canvas-paint-probe.ts`, `probe-text-canvas.ts`, `blank-text-canvas-preload.ts`, `glyph-collector.ts`, `font-loader.ts`, `default-font-loader.ts`, `font-samples.ts`, `css-font.ts`, `default-image-loader.ts`
- **DOM stage & tiled canvases:** `stage.ts`, `host.ts`, `viewport.ts`, `score-box.ts`, `tiled-surface.ts`, `tiled-layer.ts`, `tile-grid.ts`, `tile-budget.ts`, `layer.ts`, `layer-host.ts`, `managed-layer.ts`, `lazy-layer.ts`, `marker.ts`, `managed-marker.ts`, `loupe.ts`, `loupe-placement.ts`, `managed-loupe.ts`, `scroll-controller.ts`, `scroll-host.ts`, `scroller.ts`, `page-painter.ts`
- **Snapshots & font outlining:** `score-recording.ts`, `score-snapshot.ts`, `snapshot-source.ts`, `snapshot-reader.ts`, `snapshot-config.ts`, `snapshot-fingerprint.ts`, `snapshot-mismatch-error.ts`, `stored-snapshot.ts`, `text-outliner.ts`, `outline-fonts.ts`, `outline-face.ts`, `headless-fonts.ts`

### Stage 7: Score Handle, Elements, Playback & Editing
- **Score & hit-testable elements:** `score.ts`, `element-factory.ts`, `element-index.ts`, `element-model.ts`, `element-placer.ts`, `element.ts`, `part.ts`, `system.ts`, `page.ts`, `measure.ts`, `measure-box.ts`, `stave.ts`, `voice.ts`, `note.ts`, `tab-position.ts`, `barline.ts`, `chord-diagram.ts`, `marking.ts`, `default-hit-tester.ts`, `hit-tester.ts`, `default-decorations.ts`, `default-decoration.ts`, `decoration.ts`, `decoration-style.ts`, `color-style.ts`, `halo-style.ts`, `toggle.ts`, `voice-filter.ts`, `events.ts`, `chord-note-order.ts`
- **Playback timeline & cursor:** `sequence-factory.ts`, `sequence.ts`, `timeline.ts`, `tempo-map.ts`, `tempo-planner.ts`, `tempo-words.ts`, `fermata-hold.ts`, `swing-warp.ts`, `expression-resolver.ts`, `playback-expression.ts`, `sounding-notes.ts`, `cursor-controller.ts`, `cursor-host.ts`, `cursor-host-adapter.ts`, `cursor-position.ts`, `cursor-view.ts`, `playhead.ts`, `voice-scheduler.ts`, `midi-math.ts`
- **Live editing:** `editing-session.ts`, `editing-controller.ts`, `editing-navigator.ts`, `editing-caret.ts`, `editing-bindings.ts`, `default-editing-bindings.ts`, `editing-layout.ts`, `score-editing-layout.ts`, `editing-view.ts`, `selection-overlay.ts`, `vertical-drag-target.ts`, `vertical-drag-overlay.ts`, `musical-range.ts`, `pitch-edit.ts`, `tab-position-edit.ts`

---

## 4. Composition Roots and Concrete vs. Noop / Fake Wiring

When Cmd+Click lands on an interface in `packages/vexml/`, check these composition roots first:
- **Browser `render()` / `renderLive()`:** `packages/vexml/render.ts` (`renderer()`, `ScoreEngraver.create()`)
- **Headless server snapshots:** `packages/vexml/create-snapshot.ts` (`createSnapshot()`)
- **Pre-hydration snapshot paint:** `packages/vexml/snapshot-painter.ts` (`SnapshotPainter.paint()`)
- **Timing-only (no layout/draw):** `packages/vexml/read-timeline.ts` (`readTimeline()`)
- **DOM-free unit tests:** `packages/vexml/render-harness.ts` (`renderedScore()`, `liveRenderedScore()`)

| Interface / Role | Browser (`render.ts`) | Headless (`create-snapshot.ts`) | Noop / Test Double |
| --- | --- | --- | --- |
| `RenderStage` / `Host` / `Viewport` | `Stage` (`stage.ts`) | `DetachedViewport` (`detached-viewport.ts`, no DOM) | `FakeStage` (`fake-stage.ts`), `ProgressiveFakeStage` (`progressive-fake-stage.ts`), `FakeHost`, `FakeViewport` |
| `FontLoader` | `DefaultFontLoader` (`default-font-loader.ts`, split Bravura) | `HeadlessFonts` (`headless-fonts.ts`, disk/bytes + `FontRegistry`) | `NoopFontLoader` (`noop-font-loader.ts`), `RecordingFontLoader` (`recording-font-loader.ts`) |
| `ImageLoader` | `DefaultImageLoader` (`default-image-loader.ts`) | `LoadedImages.EMPTY` (default in `ScoreEngraver.engrave`) | `NoopImageLoader` (`noop-image-loader.ts`, default in `ScoreRenderer`) |
| `ScoreParser` | `DefaultScoreParser` (`default-score-parser.ts`) | `DefaultScoreParser` | `FakeScoreParser` (`fake-score-parser.ts`) |
| `PaintProbe` | `CanvasPaintProbe` (owned by `Stage`, wrapped by `GlyphCollector` on pass 1) | `CanvasPaintProbe` over caller's `SnapshotCanvas` | `FakePaintProbe` (`fake-paint-probe.ts`) |
| `IdleScheduler` | `BrowserIdleScheduler` (`browser-idle-scheduler.ts`) | Not used (whole engrave) | `FakeIdleScheduler` (`fake-idle-scheduler.ts`) |
| `Decorations` | `DefaultDecorations` (`default-decorations.ts`) | `{ color: InertDecoration, halo: InertDecoration }` (`inert-decoration.ts`) | `FakeDecorations`, `FakeDecoration` |
| `SnapshotSource` | `ScoreRecording`, `ProgressiveRecording`, or `StoredSnapshot` | `ScoreRecording` -> `TextOutliner.outline()` | `null` (hand-built test `Score`) |
| `Drawing` | `ProgressiveEngraving` (progressive standard) or `CompleteDrawing` | Not used | `FakeDrawing` (`fake-drawing.ts`) |
| `EditingView` | `SelectionOverlay` (wired by `Score.createEditingController`) | Not used | `NoopEditingView` (`noop-editing-view.ts`), `FakeEditingView` |
| `HitTester` | `DefaultHitTester` (inside `ElementIndex`) | Not used | `FakeHitTester` (`fake-hit-tester.ts`) |
| `LiveHistory` / `LiveStage` | `MDocument.history` / `Stage` | Not used | `FakeLiveHistory` (`fake-live-history.ts`), `FakeLiveStage` (`fake-live-stage.ts`), `FakeHistory` |
| `PlaybackTarget` / `PlaybackTimer` | Caller-supplied audio/MIDI engine | Not used | `FakePlaybackTarget`, `FakeHardwarePlaybackTarget`, `FakePlaybackTimer` |

---

## 5. Key Architectural Invariants

- **One `VoiceTranslator` shared between layout and draw:** `ScoreEngraver.create()` passes the exact same `VoiceTranslator` instance to `LayoutPlanner` and `ScoreDrawer` so measured note widths match drawn widths.
- **Fresh `ScoreReader` per live engraving:** `ScoreReader` caches per-node reads (`NoteReads`, etc.). `renderLive()` passes an `engravers` factory that builds a fresh `ScoreReader`, `Gaps`, and `ScoreEngraver` on every edit so mutated nodes are never read from stale caches.
- **Caller-owned `MDocument` is never mutated:** `render()`, `renderLive()`, `readTimeline()`, and `createSnapshot()` never edit a caller's `MDocument`. `Gaps.check()` rejects positioned `config.gaps` on `MDocument` input (callers must call `insertGaps()` in a history edit first).
- **Per-system rewind, not multi-pass whole-score redraw:** `SystemDraw` draws each system once, measures top overflow and stave spill (`SpillTracker` / `SpillResolver`), and rewinds only that system in `PaintList` if it needs more room. Local clearance routes through `CollisionResolver`.
- **Editing ownership boundary:** `@stringsync/mdom` owns history and rollback; the caller owns `EditingSession` and `MDocument`; `Score` owns `EditingController` and its listeners/view. Selection, navigation, and drag previews stay outside document history.
- **Container ownership:** `Stage.byContainer` (`WeakMap<HTMLDivElement, Stage>`) ensures at most one `Stage` owns a container's inline styles at a time, unwinding prior stages cleanly on re-render.
