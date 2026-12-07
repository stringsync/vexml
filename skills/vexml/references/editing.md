## Editing

`EditingSession` keeps a selection on an mdom document and exposes its history.
Render that same document with `renderLive` and attach a controller for keyboard
navigation, click/drag selection, highlighting and focus scrolling. For gaps, insert the measures in the document first and configure them by identity, as described in [Playback](playback.md).

```ts
import { MDOMParser, MusicXMLSerializer } from '@stringsync/mdom';
import { EditingSession, renderLive } from '@stringsync/vexml';

const document = new MDOMParser().parseFromString(musicXML);
const editor = new EditingSession(document);
const score = await renderLive(document, element);
const editing = score.createEditingController(editor);
const cursor = score.createCursor();

editor.move('next');                    // select the first written note
editor.move('next', { extend: true });  // extend within its voice
editor.history.edit('Add staccato', () => {
  for (const note of editor.getSelection()) {
    if (!note.articulations.includes('staccato')) note.addArticulation('staccato');
  }
});
editor.setPitch({ step: 'F', octave: 5 }); // one undo step for the group
editor.setTabPosition({
  string: 5,
  fret: 3,
  pitch: { step: 'C', octave: 3 },
});

// Every edit, undo and redo is shown on the same score before the call returns:
// the controller and cursor follow, and the scroll position holds.
score.events.on('render', ({ stepId, cached }) => {
  // Let go of notes held from the old render; cursor and controller changes follow.
  // cached: undo/redo back to a step shown before, with no engraving
});

score.dispose(); // disposes the controller and cursor, not the session
const xml = new MusicXMLSerializer().serializeToString(document);
```

Rules that keep an editor correct:

- A `renderLive` score follows `document.history` itself: don't rerender on
  `documentchange`. It keeps up to `LIVE_RENDER_CAPACITY` (64) step renders for undo
  and redo within an op budget, re-engraves only affected systems on local edits that
  preserve system breaks (`progressive` is ignored), and keeps cursors (at their time)
  and controllers (at the session's selection) across each swap. Elements read before a
  `render` event belong to the old render: let go of them in its listener (colors are
  already off), and the cursor's and controller's `change` events that follow it
  report the new one. With
  `render(document)` instead, rerender from `documentchange` (after `undo()` and
  `redo()` too), serialize async renders so an old result cannot replace a newer edit,
  and make a new controller per render. Selection changes refresh the controller
  without a rerender.
- Creating a session enables mdom history: every later document mutation, by any
  consumer, must run inside `editor.history.edit(label, () => { ... })`. Transactions
  are synchronous and atomic. Read `history.canUndo`, `canRedo`, `undoLabel` and
  `redoLabel` for controls.
- Use one controller per score. Options: `selection: { color, focusColor, caretColor,
  caretWidth }`, `follow`, `allowDeselect`, `bindings`, `view`; set `selection`,
  `keyboard`, `pointer` or `follow` to `false` to disable one. `editing.execute(command)`
  lets buttons issue commands and `editing.setEnabled(false)` suspends input and visuals
  while keeping the session.
- Enable vertical note and rest dragging with `verticalDrag: true` on `createEditingController`.
  Subscribe to `editing.events.on('verticaldrag', listener)` for each snapped position and
  `editing.events.on('verticaldragcommit', listener)` for a nonzero move on release. Both receive the
  source mdom note and a signed `staffSteps` offset from the origin (positive moves up). Notes
  include the written `pitch` step and octave. Rests include a 1-based `line` counted from the
  bottom, with two staff steps per line. Use one history edit in the commit callback. The
  controller leaves the edit, key signature and accidental handling to the host.
- Without a controller, use `select(note)`, `selectNotes(notes)` or
  `selectElements(...)` and listen for `selectionchange` and `voicechange`.
- Select structures with `selectMeasure(measure)` and
  `selectMeasure(measure, { extend: true })`; extension keeps a fixed anchor and a
  contiguous range in one part, including empty measures and reversal across the anchor.
  `selectBarline({ measure, location, barline })` selects a left, right or middle barline;
  pass `barline: null` for an implicit ordinary barline. An explicit mdom barline at that
  location is retained automatically when the argument is null.
- Note selections, structural selections and the step-entry caret are mutually exclusive.
  `getFocus()` and `getSelection()` remain note-only; use `getStructuralFocus()`,
  `getStructuralAnchor()`, `getSelectedMeasures()` and `getSelectedBarline()` for structural
  targets. All emit `selectionchange`, and selecting never mutates the document or creates
  history.
- The controller resolves structural targets against each render: `presentation.measures`
  (per-part `Measure` elements), `presentation.barline` (a drawn `Barline`, or null) and
  `presentation.structuralFocus`. The default overlay shades a measure range one band per
  system, shades a selected barline, outlines the structural focus, and follows it into
  view. A new controller over the same session redraws them from the new render.
- Place a step-entry caret with `setCaret({ part, measure, voice, staff, onset })`; `onset`
  is quarter-note beats from the measure start, and the measure may be empty. Read the
  current document target with `getCaret()`, move its onset with `moveCaret(onset)`, and
  clear it with `clearCaret()`. These emit `caretchange`, never `documentchange`, and create
  no undo step. The default controller draws a 2px staff-height caret and follows it into
  view. Escape and empty-staff clicks clear it only when `allowDeselect` permits; disabling
  the controller hides but retains it. A detached measure hides the caret until undo
  restores it, and each new controller resolves it against that render's geometry.
- `setPitch` supports ordinary pitched notes only; rests, unpitched, tied notes and
  string/fret assignments are rejected before the group changes.
- `setTabPosition({ string, fret, pitch })` changes pitch and fingering together as one
  undo step. The caller supplies the pitch spelling. Rests, unpitched and tied notes are
  rejected before the group changes; empty and unchanged selections return `false`.
- Dispose the session when its consumer goes away, then `document.history.dispose()`
  when discarding the document. Reparsing requires a new session.

- Use `editor.history.edit(label, () => { /* mutate editor.document */ })` for any
  other mdom operation; it may touch any part of the document regardless of selection.
  No-op transactions emit no `documentchange` and keep redo.
- Removed notes and structural targets drop out of the selection; undo restores them.
  Keep the document and history usable after a render error so users can undo.
- The host supplies the container's accessible name, any live selection announcements,
  and whether selection should seek or pause playback.

Default keys: left/right move between chords in the active voice, up/down through
chord members and neighboring voices, Shift (arrows or click) extends a range within
one part and voice, Command/Ctrl-click toggles a note, drag selects enclosed notes and
frets (Command/Ctrl-drag adds; touch drag keeps native scrolling), Escape or a
background click clears, Command/Ctrl+Z undoes and Shift redoes.

Measures and barlines: a click on a part's staff space (an empty bar, or between notes)
selects that part's measure, and a click on a drawn barline selects it; either replaces a
note selection or caret, and a note click replaces them in turn. Shift-click extends a
measure range in the clicked part from the structural anchor, or from the focused note's
bar, forwards or backwards across systems; a bar in another part starts a new range.
Barlines select one at a time. With a measure focused, left/right step through the part's
bars (empty ones included) and Shift extends or shrinks the range; up/down move to the same
bar in the neighboring part. With a barline focused, left/right step through the part's
barlines in written order and up/down change part. Escape clears.

## Marking selection and drag modes

A selected marking has its own document target. Call `getSelectedMarking()` for
its kind, measure, staff and source; `getFocus()` is for notes. To select a marking
from a rendered element on the same document:

```ts
score.events.on('click', ({ target }) => {
  if (!(target instanceof Marking)) return;
  const [source] = target.getSources();
  const [measure] = target.getMeasure().getSources();
  if (source && measure) {
    editor.selectMarking({ source, measure, kind: target.getKind(), staff: target.getStaff() });
  }
});
```

Import `Marking` from `@stringsync/vexml`. Hold document nodes across edits
and resolve their geometry from the current render. Use `dragSelection: 'musical-range'` for a contiguous time range across systems or the default `'marquee'` to enclose notes geometrically. Set `dimInactiveVoices: true` to follow the session’s active voice; `dimOpacity` sets the remaining ink strength. Customize desktop hover with `hover: { color, haloColor }`, and click-to-clear with `toggleOnClick`.

For a voice picker, enumerate `editor.getVoices()`, read `getActiveVoice()` and
pass the selected entry to the controller’s `selectVoice()`. Toggle dimming later
with `setDimInactiveVoices()`. For a custom toolbar or view, read
`getPresentation()`, call `execute(command)`, or translate a host key event with
`handleKey(key)`. Implement `EditingBindings.resolve(key)` to replace the
default command mapping. `scrollIntoView()` brings the current focus back on screen.

To build a selection without a controller, `canExtendTo(note)` checks the range,
`toggle(note)` changes membership, and `clearSelection()` clears it.
`getSelectedElements(score.getElements())` resolves selected document notes
against the current geometry. `editor.undo()` and `editor.redo()` step history.
