# Inspect a score and focus a voice

## Navigate by music or by page

Start with `score.getParts()` for the written music. Each part holds measures, each
measure has staves and voices, and voices contain notes. For a visual row use
`score.getSystems()` instead. A `MeasureBox` spans the parts at one written
measure index on that row. This distinction matters for a piano-and-voice score:
a measure selected in the vocal part and a highlight across the whole score have
different bounds. Use `score.getPages()` for paged layout.

`score.getElements()` indexes notes, measures, measure boxes, barlines, markings,
tab positions, chord diagrams, parts and systems. Read `element.getSources()` for the
underlying mdom nodes. Snapshot elements have no document sources. After a live
score's `render` event, resolve the elements again from the new index.

## Inspect or select what the user points at

Score events supply a point in **score pixels**. Use that point with the element
index, a marker, a content layer or `getTimeAt`. Use `element.getBoundingClientRect()`
for a tooltip positioned in browser viewport coordinates. A page scroll or a
panoramic scale changes the relationship between these spaces.

```ts
score.events.on('contextmenu', ({ point, native }) => {
  native.preventDefault();
  const hits = score.getElements().allAt(point);
  const time = score.getTimeAt(point);
  console.log(hits.map((element) => element.type), time?.ms);
});
```

`at` returns the top hit or null, `allAt` returns the overlapping hits in stacking
order, `within` requires full enclosure, and `intersecting` includes partial overlap.
For seeking, `getTimeAt` returns interpolated milliseconds and beats as well as the
step start and index, or null outside a playable range. In a progressive render
use the geometry of systems named by `draw`, or await `score.whenComplete()`.

A `Marking` represents items such as lyrics, dynamics, tempo marks, slurs and
hairpins. Use `getKind()`, `getStaff()` and `getMeasure()` to identify the target.
`getCurve()` exposes the cubic for a slur and `getWedge()` the two arms of a
hairpin. Hits follow the strokes so a note under a slur is still selectable.
Narrow targets with `isHighlightable` or `isPlayable` before applying shared
decoration or playback behavior. Use `color.off()` and `halo.off()` to clear them.

## Keep the active voice legible

```ts
score.setVoiceFocus({
  partId: 'P1',
  voices: [{ staff: 1, voiceId: '1' }, { staff: 2, voiceId: '2' }],
  opacity: 0.3,
});
```

Use the part and voice IDs from the document. Staff numbers start at one.
For a single voice pass `{ partId, staff, voiceId }`. Omitting the part
widens the scope across parts; omitting the staff applies it across staves.
The selected voices retain full ink while other voices in scope dim
(default opacity 0.28). This changes the painting; playback and document
history continue independently. Read `getVoiceFocus()` or clear with
`setVoiceFocus(null)`.

## Read an element

| Starting point | What to read |
| --- | --- |
| Part or system | A part has a document ID, label and measures. A system has an index and measure boxes. Use `box.getMeasures()` to recover the per-part measures in that column. |
| Stave or voice | A stave supplies staff line Y positions, bounds, key accidentals and the note-start X after signatures. A voice has a string ID, 1-based stave and written notes, including rests and grace notes. |
| Note | Use `isRest()`, `isGrace()`, `getGraceNotes()`, `getChordSiblings({ includeSelf: true })`, `getPitch()`, `getDurationBeats()` and `getExpression()` according to the job. `rect` is the interaction box; `getInkRect()` reads the ink bounds. |
| Fret or chord frame | Follow `note.getTabPosition()` to its fret when present; a `TabPosition` supplies string, fret and associated note. A `ChordDiagram` exposes its title and frame. |
| Page | `getIndex()` is the zero-based page index. `getPageNumber()` is the explicit source label or null. Use `getSystems()` for the page's rows. |
