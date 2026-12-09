# vexml

Render sheet music in the browser. **Try it at https://vexml.dev.**

```sh
npm install @stringsync/vexml
```

```ts
import { render } from '@stringsync/vexml';

const score = await render(musicXML, document.getElementById('score'));
```

Building with a coding agent? Add the vexml skill, then ask your agent for what you want:

```sh
npx skills add stringsync/vexml@vexml
```

The skill is a task-oriented integration guide, also readable at [`skills/vexml/SKILL.md`](https://github.com/stringsync/vexml/blob/master/skills/vexml/SKILL.md).

## Engraving with Behind Bars

<a href="https://behindbarsnotation.co.uk/"><img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/behind-bars.jpg" width="180" alt="Cover of Behind Bars by Elaine Gould"></a>

vexml follows engraving rules from Elaine Gould’s *Behind Bars: The Definitive Guide to Music Notation*. These guide decisions such as stem direction, beam placement and the clearance between a slur and the accidentals inside its arc.

## Features

- **Engraving** · [Notation and tablature](#notation-and-tablature) · [Cross-staff notation](#cross-staff-notation) · [Rhythmic tablature](#rhythmic-tablature) · [Harmony analysis](#harmony-analysis) · [Score headers and embedded images](#score-headers-and-embedded-images)
- **Layout and appearance** · [Layouts and printing](#layouts-and-printing) · [Sticky clef and key](#sticky-clef-and-key) · [Fonts and colors](#fonts-and-colors) · [Progressive rendering](#progressive-rendering)
- **Interaction** · [Pointer events](#pointer-events) · [Editing](#editing) · [Voice focus](#voice-focus) · [Layers, markers and loupe](#layers-markers-and-loupe)
- **Playback and caching** · [Playback cursor](#playback-cursor) · [Gap measures](#gap-measures) · [Timing and expressive playback](#timing-and-expressive-playback) · [Snapshots](#snapshots)

### Notation and tablature

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/notation.png" width="600" alt="Two measures of Amazing Grace with lyrics, chord diagrams, guitar notation and tab">

Standard notation, guitar tab, lyrics, chord symbols and diagrams, repeats and voltas. The
score scales to fit its container.

vexml engraves an [mdom](https://www.npmjs.com/package/@stringsync/mdom) document, so it
reads whatever mdom does: MusicXML text (`.musicxml`, `.xml`), a compressed `.mxl` Blob, or
a document mdom parsed from another format, such as Guitar Pro (`.gp`).

```ts
import { GuitarProParser } from '@stringsync/mdom';

const document = await new GuitarProParser().parseFromBlob(gpFile);
await render(document, element);
```

### Cross-staff notation

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/changelog/media/v2.0.0-cross-staff-stems.png" width="520" alt="A beamed passage shared between two staves">

Keyboard parts can share a beam across staves. Other supported notation includes tuplets, grace notes, tremolos, pedal lines, glissandos, percussion and guitar techniques. Look up a particular MusicXML element or attribute for its support status and a matching score fixture. [MusicXML coverage](https://github.com/stringsync/vexml/blob/master/packages/integration/COVERAGE.md)

### Rhythmic tablature

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/packages/integration/__screenshots__/tab_notation_durations_stems_above.png" width="560" alt="Rhythm stems above the fret numbers">

Choose notation, tab, or both. For tab alone, stems and flags can carry the rhythm above or below the frets.

```ts
await render(musicXML, element, { showNotation: false, tabStemPlacement: 'above' });
```

### Harmony analysis

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/changelog/media/v1.13.0-harmony-analysis.png" width="550" alt="Roman numerals and functional harmony beneath the staff">

Roman numerals and functional harmony come from the score, alongside chord names, fretboard diagrams and figured bass.

### Score headers and embedded images

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/changelog/media/v1.13.0-header.png" width="550" alt="Title and creator credits above the opening system">

Use the title and creator metadata or the written first-page credits. Scores can also carry artwork in credits and performance directions, including images embedded in a compressed MXL file.

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/packages/integration/__screenshots__/direction_images.png" width="550" alt="Image directions placed alongside the music">

```ts
await render(musicXML, element, {
  showHeader: true, showPartLabels: true, measureNumbering: 'every-2',
});
```

### Playback cursor

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/playback.gif" alt="A playback bar sweeping two measures while sounding notes turn red">

A cursor walks the timeline with repeats and voltas unrolled, reporting which notes start,
sustain and stop, so you can drive audio or light up notes.

```ts
import type { Note } from '@stringsync/vexml';

const cursor = score.createCursor();
cursor.sync(score.createPlayhead());
let lit: readonly Note[] = [];
cursor.events.on('change', ({ highlighted }) => {
  for (const note of lit) note.color.off();
  for (const note of highlighted) note.color.on('red');
  lit = highlighted;
});
cursor.seekMs(audio.currentTime * 1000);
```

### Pointer events

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/events.gif" alt="A halo following the pointer from note to note">

Notes, measures, frets and markings such as slurs and hairpins are hit-testable. Events report what's under the pointer, and
notes can be colored or haloed.

```ts
import { Note } from '@stringsync/vexml';

score.events.on('click', (e) => {
  if (e.target instanceof Note) e.target.halo.on('rgba(41, 98, 255, 0.35)');
});
```

Use `score.getElements().allAt(point)` for overlapping targets or `within(rect)`
for an enclosed selection. `score.getTimeAt(point)` maps a score-space point to
beats and milliseconds. [Score inspection](https://github.com/stringsync/vexml/blob/master/skills/vexml/references/score-inspection.md)

### Editing

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/editing.gif" alt="A selection stepping through notes, extending, then the selected notes moving up to G">

`EditingSession` adds keyboard and pointer selection with undo and redo over an editable
document.

```ts
import { EditingSession, renderLive } from '@stringsync/vexml';

const score = await renderLive(document, element);
const editor = new EditingSession(document);
score.createEditingController(editor);
editor.move('next');
editor.setPitch({ step: 'G', octave: 5 });
```

Select measures, barlines or markings, place a step-entry caret, or drag a
contiguous musical range across systems. A live score follows edits, undo and
redo while preserving cursor time and scroll position. [Editing guide](https://github.com/stringsync/vexml/blob/master/skills/vexml/references/editing.md)

### Voice focus

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/changelog/media/v1.16.0-voice-dimming.png" width="550" alt="One voice at full ink while the surrounding voice fades">

Keep the voice a reader is following at full strength. Target one voice or choose one per staff. Clear the focus with `score.setVoiceFocus(null)`.

```ts
score.setVoiceFocus({ partId: 'P1', staff: 1, voiceId: '1', opacity: 0.28 });
```

### Sticky clef and key

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/sticky.png" width="450" alt="A single-line score scrolled sideways with its clefs and key pinned at the left edge">

A single scrolling line keeps its clefs and key signatures pinned at the left edge,
switching when a change scrolls under them.

```ts
await render(musicXML, element, {
  layout: { type: 'panoramic', stickySignatures: true },
  width: 420,
});
```

### Fonts and colors

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/style.png" width="600" alt="A score engraved in Petaluma with light ink on a dark background">

Swap the music font (Bravura by default) and the text font, and recolor notation, text and
background for any theme.

```ts
await render(musicXML, element, {
  backgroundColor: '#0f172a',
  fonts: {
    notation: { family: 'Petaluma', url: '/fonts/petaluma.woff2', color: '#e2e8f0' },
    text: { family: 'Inter', url: '/fonts/inter.woff2', color: '#fbbf24' },
  },
});
```

A large font can be split across files by `unicode-range` (`faces` in place of `url`): vexml
fetches only the files a score's glyphs need, and waits for them before it draws. The
default Bravura is split so: most scores fetch only its common glyphs
(`@stringsync/vexml/fonts/bravura-common.woff2`, about 33 kB, on `BRAVURA_COMMON_RANGE`),
and a rare glyph fetches the whole face (`@stringsync/vexml/fonts/bravura.woff2`, on
`BRAVURA_REST_RANGE`). Preload the common file to start it with the page.

### Gap measures

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/gaps.png" width="600" alt="A labeled Intro gap before the first measure">

Insert empty, labeled measures that last a fixed time, to line the score up with a video or
recording that pauses between passages.

```ts
await render(musicXML, element, {
  gaps: [{ beforeMeasureIndex: 0, durationMs: 8000, label: 'Intro' }],
});
```

### Layouts and printing

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/packages/integration/__screenshots__/pages_bach_air_1.png" width="380" alt="First exported page of Bach’s Air with systems inside the page margins">

Fit the container, scroll one long line, or lay the score out on fixed-size pages and
export each page as a PNG for print.

```ts
const score = await render(musicXML, element, {
  layout: { type: 'paged', pageWidth: 816, pageHeight: 1056, margin: 48 },
});
const pngs = await Promise.all(score.getPages().map((page) => page.toBlob()));
```

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/packages/integration/__screenshots__/document_lyric_positions.png" width="540" alt="Lyrics following the document baselines with extra clearance near low notes">

For imported page and staff spacing, use `layout.documentLayout: 'follow'`.
Use `'strict'` when supplied positions must line up exactly, even where the ink
overlaps. Choose `overflow` separately to wrap, allow a line to overrun, or widen
the reference page. [Layout guide](https://github.com/stringsync/vexml/blob/master/skills/vexml/references/layout.md)

### Layers, markers and loupe

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/overlays.png" width="560" alt="A tinted measure and marked note with a magnified view">


Draw your own annotations in front of or behind the engraving on a 2D canvas that stays
aligned with the score.

```ts
const layer = score.addLayer('content', -1);
const measure = score.getParts()[0].getMeasures()[0];
const { x, y, w, h } = measure.rect;
layer.ctx.fillStyle = 'rgba(83, 132, 202, 0.18)';
layer.ctx.fillRect(x, y, w, h);
```

For a moving loop region, use `createMarker()`. For touch editing, use
`createLoupe()` to magnify the music beside the drag. Both take score-space
coordinates. [Overlay examples](https://github.com/stringsync/vexml/blob/master/skills/vexml/references/overlays.md)

### Timing and expressive playback

Read playback timing before drawing anything. Bars are in playback order, including
repeat passes. Steps distinguish attacks from sustained notes. Expressions carry
velocity, articulation, bends and vibrato; pedal events have their own timeline.

```ts
import { readTimeline } from '@stringsync/vexml';

const timeline = await readTimeline(musicXML);
const bars = timeline.getBars();
const pedals = timeline.getPedalEvents();
```

For audio or hardware MIDI, the playback entry point provides a voice scheduler
and pitch-bend helpers. [Playback guide](https://github.com/stringsync/vexml/blob/master/skills/vexml/references/playback.md)

### Snapshots

Cache a rendered score as JSON and render it again roughly 10x faster, make snapshots on a
server, or paint one with an 8 KB script before your app loads.

```ts
const snapshot = score.snapshot();
score.dispose();
const restored = await render(snapshot, element);
```

Use `@stringsync/vexml/headless` to create a snapshot in Node or Bun. The small
`@stringsync/vexml/paint` entry can display it before the main browser app loads.
Use the same engraving config when restoring. A snapshot supports interaction
and playback; live document editing requires the original document. [Snapshot guide](https://github.com/stringsync/vexml/blob/master/skills/vexml/references/snapshots.md)

### Progressive rendering

<img src="https://raw.githubusercontent.com/stringsync/vexml/master/.github/readme/progressive.gif" width="420" alt="The first rows of a score at initial render and after the remaining systems draw">

Show the first screen of a long score at once and draw the rest while the page is idle.
The score's timeline and measures are complete from the start; the systems not yet drawn
are a forecast until `draw` events name them as they land.

```ts
const score = await render(musicXML, element, { progressive: true });
score.events.on('draw', (e) => console.log('drawn systems', e.systems));
await score.whenComplete();
```

## Development

Pull requests are welcome; see [CONTRIBUTING.md](https://github.com/stringsync/vexml/blob/master/CONTRIBUTING.md) for how they land, and [ARCHITECTURE.md](ARCHITECTURE.md) for the rendering pipeline map and live-editing walkthrough.

Needs [bun](https://bun.sh) and [docker](https://docs.docker.com/desktop/). The library is
[`packages/vexml`](https://github.com/stringsync/vexml/tree/master/packages/vexml); the rest of the repo builds, tests and demos it.

```sh
./bin/vex dev                              # run the playground
./bin/vex test                             # run the test suite
./bin/vex fix                              # format, lint, typecheck, and vet
./bin/vex render --input song.musicxml     # render a MusicXML file to a PNG
```

`./bin/vex readme` records the browser interaction examples in this README (it needs ImageMagick).

The optional [complete-score audit](https://github.com/stringsync/vexml/blob/master/packages/benchmarks/README.md) records
render timings and visual lint findings without adding to the main test suite.
Its scores are available in the playground's example picker under **Complete score**.
