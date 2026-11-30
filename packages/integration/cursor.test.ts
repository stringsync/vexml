import { describe, expect, it } from 'bun:test';
import type { VexmlContext } from '@vexml/renderer';
import { testing } from './setup';

// A leading 5s gap and a 2s gap between the two measures, as in measures_gap.png.
const GLIDE_GAPS = [
	{
		beforeMeasureIndex: 0,
		durationMs: 5000,
		label: 'What are pitches?',
		minWidth: 250,
	},
	{ beforeMeasureIndex: 1, durationMs: 2000 },
];

describe('cursor', () => {
	// cue_notes.musicxml M1 holds C5, a <cue/> D5, an E5 sized as a cue that still sounds, and
	// F5. The <cue/> note makes no sound, so it never gets a step.
	it.concurrent('a cue note has no step but a sized-cue note keeps its own', async () => {
		const { result } = await testing.eval(
			'cue_notes.musicxml',
			{},
			({ score }) =>
				score
					.getSequence()
					.getSteps()
					.filter((step) => step.measureIndex === 0)
					.flatMap((step) => step.active.map((n) => n.getPitch())),
		);
		expect(result).toEqual(['C/5', 'E/5', 'F/5']);
	});

	// M5's piano triplets share a column with ordinary bass notes/rests. Each
	// onset must advance to the right, and its midpoint must glide toward the
	// next onset instead of falling back to the barline.
	it.concurrent('Mozart An Chloe M5 interpolates between successive notes', async () => {
		const { result } = await testing.eval(
			'score_mozart_an_chloe.musicxml',
			{},
			({ score }) => {
				const seq = score.getSequence();
				// The opening pickup precedes printed measure 1.
				const steps = seq.getSteps().filter((step) => step.measureIndex === 5);
				return steps.slice(0, -1).map((step, i) => {
					const nextX = steps[i + 1]?.x ?? NaN;
					const midX =
						seq.positionAt((step.startMs + step.endMs) / 2)?.x ?? NaN;
					return {
						advancesRight: nextX > step.x,
						glidesToNext: step.glideToX === nextX,
						midpointInterpolates: Math.abs(midX - (step.x + nextX) / 2) < 0.005,
					};
				});
			},
		);
		expect(result).toEqual(
			Array(9).fill({
				advancesRight: true,
				glidesToNext: true,
				midpointInterpolates: true,
			}),
		);
	});

	// A playback cursor end to end, the way a caller reaches it: render, add a cursor, attach the
	// built-in bar view, and seek. Proves the timeline builds from a real score and the bar lands on the
	// engraving at the sought time. The timeline/cursor/view logic is unit-tested in packages/vexml; this is the
	// integration screenshot.
	it.concurrent('a playback cursor draws its bar on the score at the sought time', async () => {
		const { image } = await testing.eval(
			'arpeggio.musicxml',
			{},
			({ score }) => {
				const cursor = score.createCursor();
				cursor.sync(score.createPlayhead({ color: '#2962ff', widthPx: 3 }));
				// Seek 40% through the piece: a deterministic spot independent of the note count.
				cursor.seekMs(score.getDurationMs() * 0.4);
			},
		);
		expect(image).toMatchScreenshot('cursor_bar.png');
	});

	// Gap measures (config.gaps) in the two-whole-note fixture, as in measures_gap.png: a leading
	// 5s edge gap, M1, a 2s gap, M2. Each gap's playhead glides across its own box only, then jumps
	// to the next measure's first onset, the way it jumps at a line break: the leading gap's never
	// crosses M1's clef and 4/4, the middle gap's never crosses the barline and the space before
	// M2's note. A point over M1's clef and 4/4 maps to M1's start, where the playhead lands.
	it.concurrent('a gap playhead glides only across its own box', async () => {
		const { result } = await testing.eval(
			'measures_two.musicxml',
			{ gaps: GLIDE_GAPS },
			({ score }) => {
				const seq = score.getSequence();
				const boxes = score.getElements().measureBoxes();
				const closeTo = (a: number, b: number) => Math.abs(a - b) < 0.005;
				return score.getGaps().map((gap) => {
					const box = boxes.find((b) => b.getIndex() === gap.measureIndex);
					const next = seq.getStep(
						seq.getFirstStepOfMeasure(gap.measureIndex + 1) ?? -1,
					);
					const left = box?.rect.x ?? NaN;
					const right = box?.rect.right ?? NaN;
					const width = box?.rect.w ?? NaN;
					const nextX = next?.x ?? NaN;
					const nextMs = next?.startMs ?? NaN;
					const y = (box?.rect.y ?? NaN) + (box?.rect.h ?? NaN) / 2;
					const midX = seq.positionAt((gap.startMs + gap.endMs) / 2)?.x ?? NaN;
					const endX = seq.positionAt(gap.endMs)?.x ?? NaN;
					// Between the gap's right edge and the next onset: signatures or a barline.
					const jumpMs =
						score.getTimeAt({ x: (right + nextX) / 2, y })?.ms ?? NaN;
					// A quarter of the way into the box maps back to a quarter of the gap's time.
					const quarterMs =
						score.getTimeAt({ x: left + width / 4, y })?.ms ?? NaN;
					const quarterOfGapMs = gap.startMs + (gap.endMs - gap.startMs) / 4;
					return {
						// The next onset sits past the gap's box, so there is a jump to make.
						nextOnsetPastBox: nextX > right,
						glidesAcrossBox: closeTo(midX, (left + right) / 2),
						endsAtNextOnset: closeTo(endX, nextX),
						jumpsToNextOnset: closeTo(jumpMs, nextMs),
						mapsQuarterOfBox: closeTo(quarterMs, quarterOfGapMs),
					};
				});
			},
		);
		expect(result).toEqual(
			Array(2).fill({
				nextOnsetPastBox: true,
				glidesAcrossBox: true,
				endsAtNextOnset: true,
				jumpsToNextOnset: true,
				mapsQuarterOfBox: true,
			}),
		);
	});

	// The playhead halfway through the leading gap of measures_gap.png: a blue bar in the middle of
	// the 250px box, under the centered "What are pitches?" label, not over M1's clef or 4/4.
	it.concurrent('a playhead mid leading gap sits mid box', async () => {
		const { image } = await testing.eval(
			'measures_two.musicxml',
			{ gaps: GLIDE_GAPS },
			({ score }) => {
				const cursor = score.createCursor();
				cursor.sync(score.createPlayhead({ color: '#2962ff', widthPx: 3 }));
				cursor.seekMs(2500);
			},
		);
		expect(image).toMatchScreenshot('cursor_gap.png');
	});

	// Coloring the highlighted notes of a tied tab chord must not stamp phantom blips on the tab
	// staff. A tie-stop string re-uses the struck note's fret, so guitar convention omits its
	// number: its tab Note carries no glyph. Seek 30% in, into the eighth-note re-articulation of
	// the tied chord (strings 1 & 2), then color everything the cursor highlights: the drawn frets
	// recolor, and the two number-less tied strings draw nothing (no filled-ellipse blip).
	it.concurrent('a tied tab chord colors its drawn frets but not the number-less tied strings', async () => {
		const { image } = await testing.eval(
			'aloof_measure_2.musicxml',
			{},
			({ score }) => {
				const cursor = score.createCursor();
				cursor.sync(score.createPlayhead({ color: '#2962ff', widthPx: 3 }));
				cursor.events.on('change', (e) => {
					e.highlighted.forEach((n) => {
						n.color.on('#155dfc');
					});
				});
				cursor.seekMs(score.getDurationMs() * 0.3);
			},
		);
		expect(image).toMatchScreenshot('cursor_tab_tie.png');
	});

	// A chord diagram (a <harmony> <frame>) floats well above the stave, but the playback bar must not
	// reach up to it: the bar should span only the stave region (here a treble + 6-line TAB grand
	// staff) as if the diagram weren't there. Seek 40% in (mid first measure) so the bar lands
	// between notes.
	it.concurrent('the playback bar spans the stave, not up to a chord diagram', async () => {
		const { image } = await testing.eval(
			'chord_diagram_tab.musicxml',
			{},
			({ score }) => {
				const cursor = score.createCursor();
				cursor.sync(score.createPlayhead({ color: '#2962ff', widthPx: 3 }));
				cursor.seekMs(score.getDurationMs() * 0.4);
			},
		);
		expect(image).toMatchScreenshot('cursor_chord_diagram.png');
	});

	// Grace notes start on cursor steps of their own, as Note targets with real engraved geometry so
	// the player can sound and light them. graceNoteStats walks the cursor over every onset and
	// aggregates the grace notes each step starts.
	it.concurrent('grace notes resolve to targets with real geometry off their host onsets', async () => {
		const { result: graces } = await testing.eval(
			'grace_notes.musicxml',
			{},
			graceNoteStats,
		);
		// The fixture puts a grace before several notes; each must resolve with a sounding pitch and a
		// real, non-degenerate notehead box (not the near-origin bogus group box).
		expect(graces.count).toBeGreaterThan(0);
		expect(graces.missingPitch).toBe(0);
		expect(graces.minW).toBeGreaterThan(0);
		expect(graces.minX).toBeGreaterThan(10);
	});

	// A tab grace note must also be a real target so it colors in step with its notation grace: its
	// fret (TabPosition) carries the engraved glyph the color overlay recolors.
	it.concurrent('tab grace notes resolve to fret targets with real geometry', async () => {
		const { result: graces } = await testing.eval(
			'tab_grace.musicxml',
			{},
			graceNoteStats,
		);
		// Each grace resolves to a target whose fret glyph (TabPosition) is laid out at a real x.
		expect(graces.count).toBeGreaterThan(0);
		expect(graces.missingFret).toBe(0);
		expect(graces.minW).toBeGreaterThan(0);
		expect(graces.minX).toBeGreaterThan(10);
	});

	// A grace note plays in its own step, so the playhead lights it as it passes over the grace
	// rather than as the anchor arrives. Unannotated graces are 65 ms flicks (0.13 beats at the
	// default 120 BPM), never more than half their note. grace_notes M1 is four C5 quarters, each
	// after one or two plain graces on the beat. M11 honors steal-time-following="25" (0.25 beats
	// from the first C5) and steal-time-previous="50" (0.5 beats from the end of that C5, ahead of
	// the second C5). M12's make-time="1" (0.5 beats at divisions=2) inserts its duration into the
	// bar: everything from its beat on waits for it (V1's C5 and rest, V2's second E4), and V2's
	// first E4 holds through it. Every bar sits left of the next one's.
	it.concurrent('a grace note plays in its own step as a fast flick', async () => {
		const { result } = await testing.eval(
			'grace_notes.musicxml',
			{},
			({ score }) => {
				const steps = score.getSequence().getSteps();
				const measure = (index: number) => {
					const inMeasure = steps.filter((step) => step.measureIndex === index);
					const start = inMeasure[0]?.startBeat ?? 0;
					return inMeasure.map((step) => ({
						beat: Math.round((step.startBeat - start) * 1000) / 1000,
						x: step.x,
						active: step.active.map((n) => n.getPitch()).sort(),
					}));
				};
				return { m1: measure(0), m11: measure(10), m12: measure(11) };
			},
		);

		const timing = (steps: typeof result.m1) =>
			steps.map(({ beat, active }) => ({ beat, active }));
		expect(timing(result.m1)).toEqual([
			{ beat: 0, active: ['D/5'] },
			{ beat: 0.13, active: ['C/5'] },
			{ beat: 1, active: ['D/5'] },
			{ beat: 1.13, active: ['C/5'] },
			{ beat: 2, active: ['E/5'] },
			{ beat: 2.13, active: ['D/5'] },
			{ beat: 2.26, active: ['C/5'] },
			{ beat: 3, active: ['D/5'] },
			{ beat: 3.13, active: ['C/5'] },
		]);
		expect(timing(result.m11)).toEqual([
			{ beat: 0, active: ['D/5'] },
			{ beat: 0.25, active: ['C/5'] },
			{ beat: 0.5, active: ['D/5'] },
			{ beat: 1, active: ['C/5'] },
			{ beat: 2, active: [null] },
		]);
		expect(timing(result.m12)).toEqual([
			{ beat: 0, active: ['C/5', 'E/4'] },
			{ beat: 1, active: ['D/5', 'E/4'] },
			{ beat: 1.5, active: ['C/5', 'E/4'] },
			{ beat: 2.5, active: ['E/4', null] },
		]);
		const xsOf = (steps: typeof result.m1) => steps.map((step) => step.x);
		expect([xsOf(result.m1), xsOf(result.m11), xsOf(result.m12)]).toEqual([
			[...xsOf(result.m1)].sort((a, b) => a - b),
			[...xsOf(result.m11)].sort((a, b) => a - b),
			[...xsOf(result.m12)].sort((a, b) => a - b),
		]);
	});

	// After-graces close out the note they follow: grace_after M25's trailing G5/A5 pair has no
	// note left to lead, so it steals the last two flicks (0.13 beats each) of the second E5 half,
	// sounding just before the barline where it is drawn. In the G5/A5/A5 cluster before that E5,
	// G5 steals 20% (0.4 beats) from the first E5's end, A5 steals 20% (0.4 beats) from the second
	// E5's start, and the unannotated A5 takes a 65 ms flick (0.13 beats) before the second E5.
	it.concurrent('after-graces sound at the end of the note they follow', async () => {
		const { result } = await testing.eval(
			'grace_after.musicxml',
			{},
			({ score }) =>
				score
					.getSequence()
					.getSteps()
					.map((step) => ({
						beat: Math.round(step.startBeat * 1000) / 1000,
						x: step.x,
						active: step.active.map((n) => n.getPitch()),
					})),
		);

		expect(result.map(({ beat, active }) => ({ beat, active }))).toEqual([
			{ beat: 0, active: ['E/5'] },
			{ beat: 1.6, active: ['G/5'] },
			{ beat: 2, active: ['A/5'] },
			{ beat: 2.4, active: ['A/5'] },
			{ beat: 2.53, active: ['E/5'] },
			{ beat: 3.74, active: ['G/5'] },
			{ beat: 3.87, active: ['A/5'] },
		]);
		const xs = result.map((step) => step.x);
		expect(xs).toEqual([...xs].sort((a, b) => a - b));
	});

	// A grace chord sounds as one: grace_chord's D5/F5 and B4/D5 grace chords each strike
	// together in a single flick (0.13 beats) on the beat, before the C5 and the A4/C5 chord they
	// lead, rather than rolling through their pitches one flick at a time.
	it.concurrent('a grace chord sounds its pitches together', async () => {
		const { result } = await testing.eval(
			'grace_chord.musicxml',
			{},
			({ score }) =>
				score
					.getSequence()
					.getSteps()
					.map((step) => ({
						beat: Math.round(step.startBeat * 1000) / 1000,
						active: step.active.map((n) => n.getPitch()).sort(),
					})),
		);

		expect(result).toEqual([
			{ beat: 0, active: ['C/5'] },
			{ beat: 1, active: ['D/5', 'F/5'] },
			{ beat: 1.13, active: ['C/5'] },
			{ beat: 2, active: ['B/4', 'D/5'] },
			{ beat: 2.13, active: ['A/4', 'C/5'] },
		]);
	});

	// A tie must not re-attack the note: the tied-to onset sustains the sounding pitch rather than
	// re-striking it. Walk every step transition of a score that ties two half notes within a bar
	// (M1), a whole note across the barline (M2->M3), and two half notes with a redundant accidental
	// (M4). At each tied continuation the pitch is `sustained` with nothing `started`; the one place
	// the same pitch repeats WITHOUT a tie (M1's C5 into M2's fresh C5) is the control that DOES
	// re-attack. Exercises the real parse -> tiedFrom resolution -> classify path end to end.
	it.concurrent('a tie sustains the note instead of re-attacking it', async () => {
		const { result } = await testing.eval('tie.musicxml', {}, ({ score }) => {
			const seq = score.getSequence();
			const pitches = (notes: ReadonlyArray<{ getPitch(): string | null }>) =>
				notes.map((n) => n.getPitch()).sort();
			const transitions = seq
				.getSteps()
				.slice(1)
				.map((step) => {
					const t = seq.classify(step.index - 1, step.index);
					return {
						started: pitches(t.started),
						sustained: pitches(t.sustained),
						stopped: pitches(t.stopped),
					};
				});
			return { length: seq.length, transitions };
		});

		// Onsets: M1 C5, M1 C5 (tie stop), M2 C5, M3 C5 (tie stop), M4 F#5, M4 F#5 (tie stop).
		expect(result.length).toBe(6);
		expect(result.transitions).toEqual([
			// M1: tied C5 -> C5, sustained, not re-attacked.
			{ started: [], sustained: ['C/5'], stopped: [] },
			// M1 -> M2: same pitch but NOT tied, so it genuinely re-attacks (control).
			{ started: ['C/5'], sustained: [], stopped: ['C/5'] },
			// M2 -> M3: tie across the barline, sustained.
			{ started: [], sustained: ['C/5'], stopped: [] },
			// M3 -> M4: different pitch, C5 releases and F#5 attacks.
			{ started: ['F#/5'], sustained: [], stopped: ['C/5'] },
			// M4: tied F#5 -> F#5, sustained.
			{ started: [], sustained: ['F#/5'], stopped: [] },
		]);
	});

	// A tied chord must light every member of the whole tie group while any of it sounds: mdom pairs
	// a chord's ties by shared number, so the timeline re-resolves each to its same-pitch member. Seek
	// into the 2nd (tied-to) chord; all four noteheads (both chords, C5 + E5 each) must be highlighted,
	// and nothing once playback is done.
	it.concurrent('a tied chord highlights every member of the tie group', async () => {
		const { result } = await testing.eval(
			'tie_chord_dyad.musicxml',
			{},
			({ score }) => {
				const cursor = score.createCursor();
				const pitches = () =>
					cursor
						.getHighlightedElements()
						.map((n) => n.getPitch())
						.sort();
				const dur = score.getDurationMs();
				cursor.seekMs(dur * 0.375); // within M1's 2nd chord (ascending C5/E5)
				const ascending = pitches();
				cursor.seekMs(dur * 0.875); // within M2's 2nd chord (descending A4/F4)
				const descending = pitches();
				cursor.seekMs(dur); // done
				return { ascending, descending, whenDone: pitches().length };
			},
		);
		expect(result.ascending).toEqual(['C/5', 'C/5', 'E/5', 'E/5']);
		expect(result.descending).toEqual(['A/4', 'A/4', 'F/4', 'F/4']);
		expect(result.whenDone).toBe(0);
	});

	// Repeats and voltas expand the timeline: the score's eleven measures play as sixteen steps
	// in jump order, not straight through. Proves the barlines the renderer draws (repeat dots
	// and "1."/"2."/"3." brackets) and the order playback takes are read from the same
	// <barline>s, in particular that the two-measure first ending plays through before the
	// back-jump rather than jumping from its first measure, and that a three-ending block takes
	// each ending once across three passes. One whole note per measure, so one step per measure.
	it.concurrent('repeats and endings expand the playback order', async () => {
		const { result } = await testing.eval(
			'repeats.musicxml',
			{},
			({ score }) => {
				const seq = score.getSequence();
				return {
					order: seq.getSteps().map((step) => step.measureIndex),
					measureCount: seq.getMeasureCount(),
					// A repeated measure's cursor lands on its first pass, not its last.
					firstStepOfM2: seq.getFirstStepOfMeasure(1),
				};
			},
		);

		// |: M1 M2 :| twice, then M3 into the two-measure 1st ending (M4 M5) and back to M3,
		// skipping the whole exhausted ending into the 2nd (M6), then out to M7. M8 then opens a
		// three-ending block: each pass replays M8 and takes the next ending (M9, M10, M11), and
		// the last one has no back-jump so the block ends there. M12 opens a fourth block with two
		// endings: M13, then back to M12 and out through the two-measure 2nd ending (M14 M15).
		// M16 opens a fifth block the same shape: M17, back to M16, out through M18.
		// M19 opens a sixth: its one ending (M20, closed with discontinue) plays once, then M19
		// again and out to M21, the ending skipped. M22 and M23 append a pair of unnumbered endings
		// with no forward repeat of their own, so each falls back to the preceding repeat starts.
		// M8, M13 and M15 are the measures holding two notes rather than a whole note, so each of
		// their passes contributes two steps; M17 and M18 hold four quarters, so four each.
		expect(result.order).toEqual([
			0, 1, 0, 1, 2, 3, 4, 2, 5, 6, 7, 7, 8, 7, 7, 9, 7, 7, 10, 11, 12, 12, 11,
			13, 14, 14, 15, 16, 16, 16, 16, 15, 17, 17, 17, 17, 18, 19, 18, 20, 21,
			15, 16, 16, 16, 16, 15, 17, 17, 17, 17, 18, 19, 18, 20, 22, 11, 12, 12,
			11, 13, 14, 14, 15, 16, 16, 16, 16, 15, 17, 17, 17, 17, 18, 19, 18, 20,
			21, 15, 16, 16, 16, 16, 15, 17, 17, 17, 17, 18, 19, 18, 20,
		]);
		// Document order is unchanged: only playback expands.
		expect(result.measureCount).toBe(23);
		expect(result.firstStepOfM2).toBe(1);
	});

	// <repeat times="5"> plays a block five times, not the two a bare repeat sign means. The render
	// prints "Play 5 times" over the closing barline (repeats_multiple_times.png); this is the other
	// half of the same attribute. The block must actually expand to five passes, or the label
	// promises something playback doesn't do. Five measures, one whole rest each, so one step per
	// measure.
	it.concurrent('a repeat with times="5" plays its block five times', async () => {
		const { result } = await testing.eval(
			'repeats_multiple_times.musicxml',
			{},
			({ score }) =>
				score
					.getSequence()
					.getSteps()
					.map((step) => step.measureIndex),
		);

		// M1, then |: M2 M3 :| five times over, then out to M4 M5.
		expect(result).toEqual([0, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 3, 4]);
	});

	// A repeat block nested inside another, each closing with its own 1st/2nd endings
	// (repeats_nested.png draws the brackets). M3-M6 are four consecutive ending measures with no
	// plain measure between them, so the only thing separating the outer volta group from the inner
	// one is the numbering restarting at 1 on M5: read it as one four-ending group and the outer
	// repeat never jumps back to M1. One whole note per measure, so one step per measure.
	it.concurrent('a nested repeat block replays whole on each outer pass', async () => {
		const { result } = await testing.eval(
			'repeats_nested.musicxml',
			{},
			({ score }) =>
				score
					.getSequence()
					.getSteps()
					.map((step) => step.measureIndex),
		);

		// Outer pass 1: M1, then the inner block |: M2 :| with M3 (1st ending) back to M2, then M4
		// (2nd ending), then the outer 1st ending M5, which jumps back to M1. Outer pass 2 replays
		// the inner block in full (the inner endings re-arm), skips the exhausted M5 and closes on
		// the outer 2nd ending M6.
		expect(result).toEqual([0, 1, 2, 1, 3, 4, 0, 1, 2, 1, 3, 5]);
	});

	// A hidden note (print-object="no") draws no notehead, so vexflow never places one: its box
	// reads x 0, the page edge. An onset takes its leftmost note's x, so a beat holding a hidden
	// note used to start the playhead at the start of the line, then rush back to the next onset.
	// invisible_notes.png hides treble notes on beats the bass prints: every onset must sit inside
	// its own measure's box and advance right along its system.
	it.concurrent('a hidden note leaves its onset where the printed notes are', async () => {
		const { result } = await testing.eval(
			'invisible_notes.musicxml',
			{},
			({ score }) => {
				const boxes = score.getElements().measureBoxes();
				const steps = score.getSequence().getSteps();
				return steps.map((step, i) => {
					const box = boxes.find((b) => b.getIndex() === step.measureIndex);
					const next = steps[i + 1];
					return {
						inBox: !!box && step.x > box.rect.x && step.x < box.rect.right,
						advancesRight:
							next?.systemRect.y !== step.systemRect.y || next.x > step.x,
					};
				});
			},
		);
		expect(result.length).toBeGreaterThan(0);
		expect(result).toEqual(
			Array(result.length).fill({ inBox: true, advancesRight: true }),
		);
	});

	// A voice that stops before its measure ends (legal, and common in real exports: M1's voice 1 is
	// one quarter with no trailing rest) has no onset at the note's end, so nothing seeds a step
	// boundary there and the quarter used to ring until the next measure's onset. The end itself
	// seeds a step: C5 releases at beat 1 while the whole note under it keeps sounding.
	it.concurrent('a voice that ends before its measure does stops sounding there', async () => {
		const { result } = await testing.eval(
			'voice_short.musicxml',
			{},
			({ score }) =>
				score
					.getSequence()
					.getSteps()
					.map((step) => ({
						startBeat: step.startBeat,
						active: step.active.map((n) => n.getPitch()).sort(),
					})),
		);

		expect(result).toEqual([
			{ startBeat: 0, active: ['C/5', 'E/3'] },
			{ startBeat: 1, active: ['E/3'] },
			{ startBeat: 4, active: ['G/4'] },
		]);
	});
});

// Runs in the page via toString(), so it must stay self-contained: no closing over test
// scope, and a test's fn cannot call it (that would be a closure). Only pass it AS the fn.

/** Walk the cursor over every onset and aggregate every grace note a step starts. */
function graceNoteStats({ score }: VexmlContext) {
	const cursor = score.createCursor();
	const found: Array<{
		pitch: string | null;
		hasFret: boolean;
		x: number;
		w: number;
	}> = [];
	cursor.events.on('change', (e) => {
		for (const g of e.started) {
			if (g.isGrace()) {
				found.push({
					pitch: g.getPitch(),
					hasFret: g.getTabPosition() !== null,
					x: g.rect.x,
					w: g.rect.w,
				});
			}
		}
	});
	for (const step of score.getSequence().getSteps()) {
		cursor.seekMs(step.startMs);
	}
	return {
		count: found.length,
		minX: Math.min(...found.map((g) => g.x)),
		minW: Math.min(...found.map((g) => g.w)),
		missingPitch: found.filter((g) => g.pitch === null).length,
		missingFret: found.filter((g) => !g.hasFret).length,
	};
}
