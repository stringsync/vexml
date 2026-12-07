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

Timing queries on the score: `getDurationMs()`, `getDurationBeats()`,
`getMeasureIndexAtMs(ms)`, `getSequence()` (steps, `getPedalEvents()`, and `beatsToMs`, for scheduling audio
yourself), and `getTimeAt({ x, y })`, which maps a score-space point (e.g. a click's
`e.point`) to `{ ms, beat, stepMs, stepIndex }`, or null on empty space.

Each `Note` (and any `Playable` element) exposes `getExpression()` (`NoteExpression`: `velocity`, `gate`, `onsetDelayMs`,
`attack`, `pitchCurve`, `pitchStepped`, `vibrato`, `letRing`, and `techniques`) covering bends,
slides, glissandos, scoops/plops/doits/falloffs, hammer-ons, pull-offs, taps, vibrato, palm
mutes, dead/ghost notes, harmonics, let-ring, standard articulations, dynamics/hairpins,
arpeggios, and fermatas. The same expressions survive `Score.snapshot()` and appear on every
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

A gap is a non-musical measure: an empty stretch of stave with an optional label and
fill that occupies a fixed playback time regardless of tempo. Use gaps to sync notation
to media where the music pauses.

```ts
const score = await render(musicXML, element, {
  gaps: [
    {
      beforeMeasureIndex: 0,      // a source-document measure index
      durationMs: 8000,           // plays for exactly 8s
      label: 'What are pitches?', // optional centered text
      minWidth: 250,              // optional width floor in px
      style: { fill: 'rgba(255, 255, 255, 0.65)' }, // optional overlay
    },
  ],
});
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
one-time scroll or `cancelScroll()` to stop it. A playhead's `setWidthPx()` and
`setVisible()` change its presentation without moving the cursor.
