## Playback

`score.createCursor()` is a headless position on the playback timeline (repeats and voltas
unrolled, tempo from the score). Step it, seek it, and attach visuals and scrolling:

```ts
const cursor = score.createCursor();
cursor.sync(score.createPlayhead({ color: '#e11d48', widthPx: 2 })); // a moving bar
cursor.follow(); // scroll the bar into view when it leaves; pass { behavior: 'smooth' } as 2nd arg

cursor.events.on('change', (e) => {
  // e.timeMs, e.timeBeats, e.position (score-space box), e.done
  // e.started / e.sustained / e.stopped / e.active: notes, for driving audio
  // e.highlighted: active plus notes tied into them, for coloring
});

const tick = () => {
  cursor.seekMs(audio.currentTime * 1000); // or next(), previous(), seekBeats(b)
  if (!cursor.isDone()) requestAnimationFrame(tick);
};
```

`sync` and `follow` return a Resource; dispose it to detach. A `visibility` event fires
when the bar crosses the viewport edge. Implement `CursorView` (`render(event)`, `dispose()`)
for a custom visual. Disposing the score disposes its cursors. In a progressive render,
moving a cursor onto a system not yet drawn draws through it first, so its position and
`isFullyVisible()` are exact.

Time follows the marks a player would. A `rit.`, `rall.` or `accel.` glides to the end of its
dashed line, or to the next tempo mark or the end of the score when one is within eight
measures, and lands on that mark's tempo when it lies the same way; otherwise it reaches 75% (or
133%) of the tempo it left. With nothing near to end it, it lasts two measures and the tempo
returns. "a tempo" and "Tempo I" restore the earlier tempo. A `<metronome>` or `<sound tempo>` in
the same direction wins over the words. A fermata holds its note or rest for 1.25 to 2.5 times
its written length by shape (1.75 for the plain one), in every part, so steps, cursors, seeking,
`readTimeline` and pedal times all include the hold; a fermata note's `gate` never repeats it.
Beats stay as written.

Timing queries on the score: `getDurationMs()`, `getDurationBeats()`,
`getMeasureIndexAtMs(ms)`, `getSequence()` (steps, `getPedalEvents()`, and `beatsToMs`, for scheduling audio
yourself), and `getTimeAt({ x, y })`, which maps a score-space point (e.g. a click's
`e.point`) to `{ ms, beat, stepMs, stepIndex }`, or null on empty space.

Each `Note` (and any `Playable` element) exposes `getExpression()` (`NoteExpression`: `velocity`, `gate`, `onsetDelayMs`,
`attack`, `pitchCurve`, `pitchStepped`, `vibrato`, `letRing`, and `techniques`) covering bends,
slides, glissandos, scoops/plops/doits/falloffs, hammer-ons, pull-offs, taps, vibrato, palm
mutes, dead/ghost notes, harmonics, let-ring, standard articulations, dynamics/hairpins,
arpeggios (one roll across a part's staves unless `number` or `unbroken="no"` separates them),
and fermatas. The same expressions survive `Score.snapshot()` and appear on every
`TimelineNote` from `readTimeline`, including tied bend holds and releases on tab-only scores.

### Shared playback scheduler and bend math (`@stringsync/vexml/playback`)

Import from `@stringsync/vexml/playback` when driving audio or exporting MIDI, keeping parser, layout, and vexflow out of playback-only bundles:

```ts
import {
  combinePitchCurves,
  evalPitchCurve,
  hasPitchModulation,
  requiredBendRange,
  samplePitchCurve,
  VoiceScheduler,
} from '@stringsync/vexml/playback';
```

- `VoiceScheduler` schedules attacks, releases, grace notes, arpeggio rolls, gate cutoffs, playback rate scaling, and damper/soft/sostenuto pedals against any `PlaybackTarget`. Return a `PlaybackVoice` with an optional `modulate(expression)` hook from `target.play(...)` and pass continuation timing to `scheduler.sustain(active, sustained, { spanMs, rate })` so tied bend holds and releases bend continuously without re-striking.
- Pitch-bend helpers: `hasPitchModulation` checks whether a note needs pitch modulation, `requiredBendRange` computes the RPN 0,0 sensitivity in semitones across a part, `combinePitchCurves` stitches tied-note curves into one normalized curve for merged note spans, `samplePitchCurve` produces time-stamped automation samples with signed/unsigned 14-bit MIDI encodings, and `evalPitchCurve`, `evalVibrato`, `parsePitchToMidi`, `semitonesToPitchBend14`, and `semitonesToPitchWheel14` handle per-frame evaluation.

## Gap measures

A gap is a non-musical measure that occupies a fixed playback time regardless of tempo,
for syncing notation to media where the music pauses. By default (`appearance: 'hatch'`),
mid-score gaps preserve the continuous staff lines (softened behind a 45° diagonal hairline
hatch, keeping clefs and barlines crisp) while edge gaps before bar 1 or after the final
barline render as matching solid-border hatched blocks, with borderless haloed sans
typography. During playback, `score.createPlayhead()` keeps the full per-system-height vertical
caret inside gaps paired with a configurable soft accent sweep wash (`gapMode: 'caret-wash'`,
`gapWash: true`, with no bottom rail), and also supports `'caret'`, `'fill'`, `'rail'`, and
`'highlight'` modes (switchable live via `playhead.setGapMode()` and `playhead.setGapWash()`); custom
`CursorView` implementations can read `event.gap` (`{ measureIndex, rect, radius, progress }`).

```ts
const score = await render(musicXML, element, {
  gapStyle: {
    appearance: 'hatch',           // 'hatch' (default) | 'veil' | 'card' | 'pill' | 'legacy'
    showDuration: true,            // false shows a quiet pause mark on unlabeled gaps
    staffOpacity: 0.24,            // 0–1 opacity for softened staves behind 'hatch' / 'veil'
    hatch: {                       // or false to disable hatch lines
      pattern: 'diagonal',         // 'diagonal' ('/') | 'reverse' ('\') | 'cross' ('×')
      spacing: 8,                  // line pitch in px (minimum 2)
      lineWidth: 1,                // stroke width in px
      color: undefined,            // CSS color (default: score text ink)
      opacity: 0.1,                // 0–1 opacity
    },
  },
  gaps: [
    {
      beforeMeasureIndex: 0,       // a source-document measure index
      durationMs: 8000,            // plays for exactly 8s (auto-formatted as 0:08)
      label: 'Chord breakdown',    // optional wrapped label (up to 2 lines)
      sublabel: '0:08',            // optional secondary line (defaults to durationMs; '' hides)
      appearance: 'hatch',         // optional per-gap override of gapStyle.appearance
      showDuration: true,          // optional per-gap override of gapStyle.showDuration
      minWidth: 120,               // optional inner width floor in px (default 68 / 86 multi-staff)
      style: { borderRadius: 5 },  // optional fill, border, hatch, staffOpacity, fontSize (px), fontColor
    },
  ],
});
const playhead = score.createPlayhead({ gapWash: true });
playhead.setGapWash(false);        // toggle the soft elapsed sweep wash behind the gap caret
playhead.setGapMode('fill');       // switch live between 'caret-wash' (default) | 'caret' | 'fill' | 'rail' | 'highlight'
```

Place a gap with `beforeMeasureIndex` (document order; plays on every pass of a repeat)
or `beforeBarIndex` (playback order, repeats and voltas unrolled, gaps not counted; a bar
inside a repeat throws). An `MDocument` is never edited by `render`: insert the gap
measures with `insertGaps(document, positions)` (inside `document.history.edit` when an
`EditingSession` is on) and pass `gaps: [{ measure, durationMs }]` naming them.

`score.getGaps()` returns `{ measureIndex, label, startMs, endMs }` per gap in the order
passed. Playback treats a gap like any other measure.

### Timing before rendering

`readTimeline(source, config?)` parses (or reuses an `MDocument`), places gaps like `render`,
and times the score with no layout or drawing, in tens of ms on a long score. Use it to
size gaps to a recording, then render once:

```ts
import { insertGaps, readTimeline, render } from '@stringsync/vexml';

const timeline = await readTimeline(document);
const bars = timeline.getBars(); // [{ measureIndex, startMs, endMs }] per pass, repeats unrolled
const [intro, outro] = insertGaps(document, [{ beforeBarIndex: 0 }, { beforeBarIndex: bars.length }]);
await render(document, element, {
  gaps: [{ measure: intro, durationMs: leadInMs }, { measure: outro, durationMs: closingMs }],
});
```

A timeline also has `getDurationMs()`, `getDurationBeats()`, `beatsToMs(beats)` and
`getGaps()`, matching the rendered score for the same document and gaps.

`getSteps()` lists every step in playback order, repeats unrolled, as
`{ startMs, endMs, started, sustained }`: the pitched notes (`{ pitch: "E/4", partId, expression }`) each
attacks at its start or holds through it (a tied-in note is held, not struck), and
`getPedalEvents()` lists unrolled sustain/soft/sostenuto pedal changes. That is
enough to synthesize a score on a server with no DOM.

### Written measures and repeated steps

`score.getMeasureCount()` counts written measures, including configured gaps.
`getMeasureIndexAtMs()` and `getMeasureIndexAtBeats()` return the written
index currently playing. Use the sequence for conversions in either direction
(`beatsToMs`, `msToBeats`) and to locate a step by beats or milliseconds.
`getFirstStepOfNote`, `getFirstStepOfMeasure` and `getStepRangeOfMeasure`
refer to the first occurrence. To stay near the current repeat pass, use
`getNoteNearMs(timeMs, { note })` or ask for a preferred voice.

Read the cursor's current state with `getTimeMs()`, `getTimeBeats()`, `getIndex()`,
`getActiveElements()` and `getHighlightedElements()`. Call `scrollIntoView()` for a
one-time scroll or `cancelScroll()` to stop it. A playhead's `setWidthPx()`, `setGapMode()`, `setGapWash()`, and `setVisible()` change its presentation without moving the cursor.
