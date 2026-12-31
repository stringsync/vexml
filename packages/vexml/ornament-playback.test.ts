import { describe, expect, it } from 'bun:test';
import { MDOMParser, type MDocument } from '@stringsync/mdom';
import type { Resource } from 'core/disposable';
import { ExpressionResolver } from './expression-resolver';
import { FakePlayableNote } from './fake-playable-note';
import { FakePlaybackTarget } from './fake-playback-target';
import {
	expandOrnament,
	MORDENT_STEP_MS,
	TRILL_STEP_MS,
	TURN_STEP_MS,
} from './ornament-playback';
import {
	DEFAULT_NOTE_EXPRESSION,
	isDefaultExpression,
	type NoteExpression,
	type OrnamentPlayback,
} from './playback-expression';
import { readTimeline } from './read-timeline';
import { renderedScore } from './render-harness';
import {
	type PlaybackTarget,
	type PlaybackTimer,
	type PlaybackVoice,
	type VoiceExpression,
	VoiceScheduler,
} from './voice-scheduler';

const ORNAMENTS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><notations><ornaments><tremolo type="single">3</tremolo></ornaments></notations></note></measure>
<measure number="2"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><notations><ornaments><trill-mark/></ornaments></notations></note></measure>
<measure number="3"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><notations><ornaments><mordent/></ornaments></notations></note></measure>
<measure number="4"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><notations><ornaments><turn/></ornaments></notations></note></measure>
</part></score-partwise>`;

describe('ornament playback expansion', () => {
	describe('ornaments.musicxml end-to-end and cursor stability', () => {
		it('expands bar 1 tremolo, bar 2 trill, bar 3 mordent, and bar 4 turn in readTimeline()', async () => {
			const timeline = await readTimeline(ORNAMENTS_XML);
			expect(timeline.getDurationMs()).toBe(8000);
			expect(timeline.getBars()).toEqual([
				{ measureIndex: 0, startMs: 0, endMs: 2000 },
				{ measureIndex: 1, startMs: 2000, endMs: 4000 },
				{ measureIndex: 2, startMs: 4000, endMs: 6000 },
				{ measureIndex: 3, startMs: 6000, endMs: 8000 },
			]);

			const steps = timeline.getSteps();
			const bar1 = steps.filter((s) => s.startMs >= 0 && s.startMs < 2000);
			const bar2 = steps.filter((s) => s.startMs >= 2000 && s.startMs < 4000);
			const bar3 = steps.filter((s) => s.startMs >= 4000 && s.startMs < 6000);
			const bar4 = steps.filter((s) => s.startMs >= 6000 && s.startMs < 8000);

			expect(bar1).toHaveLength(32);
			expect(
				bar1.every((s) => s.started.map((n) => n.pitch).join(',') === 'C/4'),
			).toBe(true);
			expect((bar1[0]?.endMs ?? 0) - (bar1[0]?.startMs ?? 0)).toBeCloseTo(
				62.5,
				6,
			);

			const expectedTrillCount = Math.round(2000 / TRILL_STEP_MS);
			expect(bar2).toHaveLength(expectedTrillCount);
			expect(bar2.map((s) => s.started[0]?.pitch)).toEqual(
				Array.from({ length: expectedTrillCount }, (_, i) =>
					i % 2 === 0 ? 'C/4' : 'D/4',
				),
			);

			expect(
				bar3.map((s) => ({
					startMs: s.startMs,
					endMs: s.endMs,
					pitches: s.started.map((n) => n.pitch),
				})),
			).toEqual([
				{ startMs: 4000, endMs: 4000 + MORDENT_STEP_MS, pitches: ['C/4'] },
				{
					startMs: 4000 + MORDENT_STEP_MS,
					endMs: 4000 + MORDENT_STEP_MS * 2,
					pitches: ['B/3'],
				},
				{ startMs: 4000 + MORDENT_STEP_MS * 2, endMs: 6000, pitches: ['C/4'] },
			]);

			expect(
				bar4.map((s) => ({
					startMs: s.startMs,
					endMs: s.endMs,
					pitches: s.started.map((n) => n.pitch),
				})),
			).toEqual([
				{ startMs: 6000, endMs: 6000 + TURN_STEP_MS, pitches: ['D/4'] },
				{
					startMs: 6000 + TURN_STEP_MS,
					endMs: 6000 + TURN_STEP_MS * 2,
					pitches: ['C/4'],
				},
				{
					startMs: 6000 + TURN_STEP_MS * 2,
					endMs: 6000 + TURN_STEP_MS * 3,
					pitches: ['B/3'],
				},
				{ startMs: 6000 + TURN_STEP_MS * 3, endMs: 8000, pitches: ['C/4'] },
			]);
		});

		it('keeps rendered Score cursor steps anchored to the 4 written notes while VoiceScheduler expands all ornaments', async () => {
			const { score } = await renderedScore(parse(ORNAMENTS_XML));
			const seq = score.getSequence();
			const cursorSteps = seq.getSteps();

			expect(cursorSteps).toHaveLength(4);
			expect(cursorSteps.map((s) => [s.startMs, s.endMs])).toEqual([
				[0, 2000],
				[2000, 4000],
				[4000, 6000],
				[6000, 8000],
			]);
			expect(
				cursorSteps.map((s) => s.active[0]?.getExpression().ornament?.kind),
			).toEqual(['tremolo', 'trill', 'mordent', 'turn']);

			const clock = new VirtualPlaybackTimer();
			const log: Array<{ timeMs: number; pitch: string }> = [];
			const target = recordingTarget(clock, log);
			const scheduler = new VoiceScheduler(target, clock);

			for (const step of cursorSteps) {
				clock.advanceTo(step.startMs);
				const transition = seq.classify(
					step.index === 0 ? null : step.index - 1,
					step.index,
				);
				for (const note of transition.stopped) {
					scheduler.release(note);
				}
				for (const note of transition.started) {
					scheduler.attack(note, { spanMs: step.endMs - step.startMs });
				}
			}
			clock.advanceTo(8000);
			scheduler.releaseAll();

			const timeline = await readTimeline(ORNAMENTS_XML);
			const expectedEvents = timeline.getSteps().flatMap((step) =>
				step.started.map((n) => ({
					timeMs: Math.round(step.startMs * 100) / 100,
					pitch: n.pitch,
				})),
			);
			const actualEvents = log.map((e) => ({
				timeMs: Math.round(e.timeMs * 100) / 100,
				pitch: e.pitch,
			}));
			expect(actualEvents).toEqual(expectedEvents);
		});
	});

	describe('single-note and two-note tremolos', () => {
		it('expands 1/2/3-slash and unmeasured single-note tremolos, 8th-note base beams, and dotted/tuplet values', async () => {
			const xml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('C', 4, {
							dur: 4,
							type: 'half',
							notations:
								'<ornaments><tremolo type="single">1</tremolo></ornaments>',
						}) +
						noteXml('D', 4, {
							dur: 4,
							type: 'half',
							notations:
								'<ornaments><tremolo type="single">2</tremolo></ornaments>',
						}),
					{ divisions: 2 },
				) +
					measure(
						2,
						noteXml('E', 4, {
							dur: 1,
							type: 'eighth',
							notations:
								'<ornaments><tremolo type="single">1</tremolo></ornaments>',
						}) +
							noteXml('F', 4, {
								dur: 3,
								type: 'quarter',
								extra: '<dot/>',
								notations:
									'<ornaments><tremolo type="single">1</tremolo></ornaments>',
							}) +
							noteXml('G', 4, {
								dur: 4,
								type: 'half',
								notations:
									'<ornaments><tremolo type="unmeasured"/></ornaments>',
							}),
					),
			);

			const timeline = await readTimeline(xml);
			const steps = timeline.getSteps();

			const m1C = steps.filter((s) => s.startMs < 1000);
			const m1D = steps.filter((s) => s.startMs >= 1000 && s.startMs < 2000);
			expect(m1C).toHaveLength(4);
			expect(m1D).toHaveLength(8);

			const m2E = steps.filter((s) => s.startMs >= 2000 && s.startMs < 2250);
			expect(m2E).toHaveLength(2);
			const m2F = steps.filter((s) => s.startMs >= 2250 && s.startMs < 3000);
			expect(m2F).toHaveLength(3);
			const m2G = steps.filter((s) => s.startMs >= 3000 && s.startMs < 4000);
			expect(m2G).toHaveLength(20);

			const tripletXml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('A', 4, {
							dur: 4,
							type: 'half',
							extra:
								'<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>',
							notations:
								'<ornaments><tremolo type="single">1</tremolo></ornaments>',
						}),
					{ divisions: 3, beats: 4 },
				),
			);
			expect((await readTimeline(tripletXml)).getSteps()).toHaveLength(4);
		});

		it('expands two-note <tremolo type="start|stop"> with even counts, odd seam continuity, beam folding, and chords', async () => {
			const evenXml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('C', 5, {
							dur: 2,
							type: 'half',
							extra:
								'<time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification><beam number="1">begin</beam>',
							notations:
								'<ornaments><tremolo type="start">2</tremolo></ornaments>',
						}) +
						noteXml('E', 5, {
							dur: 2,
							type: 'half',
							extra:
								'<time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification><beam number="1">end</beam>',
							notations:
								'<ornaments><tremolo type="stop">2</tremolo></ornaments>',
						}),
					{ divisions: 2, beats: 2 },
				),
			);
			const evenSteps = (await readTimeline(evenXml)).getSteps();
			expect(evenSteps).toHaveLength(16);
			expect(evenSteps.map((s) => s.started[0]?.pitch)).toEqual(
				Array.from({ length: 16 }, (_, i) => (i % 2 === 0 ? 'C/5' : 'E/5')),
			);

			const oddXml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('C', 5, {
							dur: 3,
							type: 'quarter',
							extra: '<dot/>',
							notations:
								'<ornaments><tremolo type="start">1</tremolo></ornaments>',
						}) +
						noteXml('E', 5, {
							dur: 3,
							type: 'quarter',
							extra: '<dot/>',
							notations:
								'<ornaments><tremolo type="stop">1</tremolo></ornaments>',
						}),
					{ divisions: 2, beats: 3 },
				),
			);
			const oddSteps = (await readTimeline(oddXml)).getSteps();
			expect(oddSteps).toHaveLength(6);
			expect(oddSteps.map((s) => s.started[0]?.pitch)).toEqual([
				'C/5',
				'E/5',
				'C/5',
				'E/5',
				'C/5',
				'E/5',
			]);

			const chordXml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('C', 5, {
							dur: 2,
							type: 'quarter',
							notations:
								'<ornaments><tremolo type="start">1</tremolo></ornaments>',
						}) +
						noteXml('G', 5, { dur: 2, type: 'quarter', chord: true }) +
						noteXml('E', 5, {
							dur: 2,
							type: 'quarter',
							notations:
								'<ornaments><tremolo type="stop">1</tremolo></ornaments>',
						}) +
						noteXml('A', 5, { dur: 2, type: 'quarter', chord: true }),
					{ divisions: 2, beats: 2 },
				),
			);
			const chordSteps = (await readTimeline(chordXml)).getSteps();
			expect(chordSteps).toHaveLength(4);
			expect(
				chordSteps.map((s) => s.started.map((n) => n.pitch).sort()),
			).toEqual([
				['C/5', 'G/5'],
				['A/5', 'E/5'],
				['C/5', 'G/5'],
				['A/5', 'E/5'],
			]);
		});
	});

	describe('auxiliary pitch resolution (key signatures, carried accidentals, accidental-marks, transposition)', () => {
		it('resolves trill, mordent, and turn neighbors from traditional and non-traditional key signatures', async () => {
			const gMajor = scoreXml(
				measure(
					1,
					'<sound tempo="60"/>' +
						noteXml('E', 4, {
							dur: 4,
							type: 'whole',
							notations: '<ornaments><trill-mark/></ornaments>',
						}),
					{ fifths: 1 },
				),
			);
			const gTrill = exprs(parse(gMajor))[0]?.ornament;
			expect(gTrill?.kind).toBe('trill');
			expect(gTrill?.upperPitch).toBe('F#/4');

			const fMajor = scoreXml(
				measure(
					1,
					'<sound tempo="60"/>' +
						noteXml('C', 4, {
							dur: 4,
							type: 'whole',
							notations: '<ornaments><mordent/></ornaments>',
						}),
					{ fifths: -1 },
				),
			);
			const fMordent = exprs(parse(fMajor))[0]?.ornament;
			expect(fMordent?.kind).toBe('mordent');
			expect(fMordent?.lowerPitch).toBe('Bb/3');

			const customKeyXml = scoreXml(
				`<measure number="1">
					<attributes><divisions>1</divisions><key><key-step>D</key-step><key-alter>1</key-alter></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
					${noteXml('C', 4, { dur: 4, type: 'whole', notations: '<ornaments><trill-mark/></ornaments>' })}
				</measure>`,
			);
			expect(exprs(parse(customKeyXml))[0]?.ornament?.upperPitch).toBe('D#/4');
		});

		it('carries measure accidentals in chronological beat order and resets across barlines', () => {
			const xml = scoreXml(
				measure(
					1,
					noteXml('D', 4, { dur: 1, type: 'quarter', alter: 1, voice: '1' }) +
						noteXml('C', 4, {
							dur: 1,
							type: 'quarter',
							voice: '1',
							notations: '<ornaments><trill-mark/></ornaments>',
						}) +
						noteXml('F', 4, { dur: 1, type: 'quarter', alter: 1, voice: '1' }) +
						noteXml('D', 4, { dur: 1, type: 'quarter', voice: '1' }) +
						'<backup><duration>4</duration></backup>' +
						noteXml('E', 4, {
							dur: 2,
							type: 'half',
							voice: '2',
							notations: '<ornaments><trill-mark/></ornaments>',
						}),
					{ divisions: 1 },
				) +
					measure(
						2,
						noteXml('C', 4, {
							dur: 4,
							type: 'whole',
							notations: '<ornaments><trill-mark/></ornaments>',
						}),
					),
			);
			const doc = parse(xml);
			const m1 = exprs(doc, 0);
			const m2 = exprs(doc, 1);

			expect(m1[1]?.ornament?.upperPitch).toBe('D#/4');
			expect(m1[4]?.ornament?.upperPitch).toBe('F/4');
			expect(m2[0]?.ornament?.upperPitch).toBe('D/4');
		});

		it('honors qualifying <accidental-mark> overrides for trills, mordents, and dual-accidental turns', async () => {
			const xml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('E', 4, {
							dur: 1,
							type: 'quarter',
							notations:
								'<ornaments><trill-mark/><accidental-mark>natural</accidental-mark></ornaments>',
						}) +
						noteXml('C', 4, {
							dur: 1,
							type: 'quarter',
							notations:
								'<ornaments><mordent/><accidental-mark>flat</accidental-mark></ornaments>',
						}) +
						noteXml('C', 4, {
							dur: 1,
							type: 'quarter',
							notations:
								'<ornaments><inverted-mordent/><accidental-mark>sharp</accidental-mark></ornaments>',
						}) +
						noteXml('C', 4, {
							dur: 1,
							type: 'quarter',
							notations:
								'<ornaments><turn/><accidental-mark>flat</accidental-mark><accidental-mark>sharp</accidental-mark></ornaments>',
						}),
					{ fifths: 1 },
				) +
					measure(
						2,
						noteXml('D', 4, {
							dur: 2,
							type: 'half',
							notations:
								'<ornaments><delayed-inverted-turn/><accidental-mark placement="below">sharp</accidental-mark><accidental-mark placement="above">flat</accidental-mark></ornaments>',
						}) +
							noteXml('C', 4, {
								dur: 2,
								type: 'half',
								notations: '<ornaments><turn slash="yes"/></ornaments>',
							}),
					),
			);

			const doc = parse(xml);
			const m1 = exprs(doc, 0);
			const m2 = exprs(doc, 1);

			expect(m1[0]?.ornament?.upperPitch).toBe('F/4');
			expect(m1[1]?.ornament?.lowerPitch).toBe('Bb/3');
			expect(m1[2]?.ornament?.upperPitch).toBe('D#/4');
			expect(m1[3]?.ornament?.upperPitch).toBe('Db/4');
			expect(m1[3]?.ornament?.lowerPitch).toBe('B#/3');

			expect(m2[0]?.ornament?.kind).toBe('delayed-inverted-turn');
			expect(m2[0]?.ornament?.upperPitch).toBe('Eb/4');
			expect(m2[0]?.ornament?.lowerPitch).toBe('C#/4');
			expect(m2[1]?.ornament?.kind).toBe('inverted-turn');

			const timeline = await readTimeline(xml);
			const m2Delayed = timeline
				.getSteps()
				.filter((s) => s.startMs >= 2000 && s.startMs < 3000);
			expect(m2Delayed.map((s) => s.started[0]?.pitch)).toEqual([
				'D/4',
				'C#/4',
				'D/4',
				'Eb/4',
				'D/4',
			]);
			expect((m2Delayed[0]?.endMs ?? 0) - (m2Delayed[0]?.startMs ?? 0)).toBe(
				500,
			);
		});

		it('transposes auxiliary ornament pitches to sounding pitch for transposing instruments', async () => {
			const xml = scoreXml(
				`<measure number="1">
					<attributes>
						<divisions>1</divisions>
						<key><fifths>2</fifths></key>
						<time><beats>4</beats><beat-type>4</beat-type></time>
						<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>
					</attributes>
					<sound tempo="120"/>
					${noteXml('B', 4, { dur: 4, type: 'whole', notations: '<ornaments><trill-mark/></ornaments>' })}
				</measure>`,
			);
			const timeline = await readTimeline(xml);
			const pitches = new Set(
				timeline.getSteps().flatMap((s) => s.started.map((n) => n.pitch)),
			);
			expect([...pitches].sort()).toEqual(['A/4', 'B/4']);
		});

		it('honors trill start-note="upper", trill-step="half", explicit beats, and long mordents', async () => {
			const xml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('C', 4, {
							dur: 2,
							type: 'half',
							notations:
								'<ornaments><trill-mark start-note="upper" trill-step="half" beats="4"/></ornaments>',
						}) +
						noteXml('C', 4, {
							dur: 2,
							type: 'half',
							notations: '<ornaments><mordent long="yes"/></ornaments>',
						}),
				),
			);
			const timeline = await readTimeline(xml);
			const steps = timeline.getSteps();
			const trillSteps = steps.filter((s) => s.startMs < 1000);
			const mordentSteps = steps.filter((s) => s.startMs >= 1000);

			expect(trillSteps.map((s) => s.started[0]?.pitch)).toEqual([
				'Db/4',
				'C/4',
				'Db/4',
				'C/4',
			]);
			expect(mordentSteps.map((s) => s.started[0]?.pitch)).toEqual([
				'C/4',
				'B/3',
				'C/4',
				'B/3',
				'C/4',
			]);
		});
	});

	describe('tied trill continuations and wavy-line disambiguation', () => {
		it('continues a tied trill across barlines without spurious vibrato or repeated seam pitches', async () => {
			const xml = scoreXml(
				measure(
					1,
					'<sound tempo="120"/>' +
						noteXml('C', 4, {
							dur: 2,
							type: 'half',
							tie: '<tie type="start"/>',
							notations:
								'<tied type="start"/><ornaments><trill-mark beats="3"/><accidental-mark>flat</accidental-mark><wavy-line type="start" number="1"/></ornaments>',
						}) +
						noteXml('C', 4, {
							dur: 2,
							type: 'half',
							tie: '<tie type="stop"/><tie type="start"/>',
							notations:
								'<tied type="stop"/><tied type="start"/><ornaments><wavy-line type="stop" number="1"/></ornaments>',
						}),
				) +
					measure(
						2,
						noteXml('C', 4, {
							dur: 2,
							type: 'half',
							tie: '<tie type="stop"/>',
							notations: '<tied type="stop"/>',
						}),
					),
			);

			const doc = parse(xml);
			const m1 = exprs(doc, 0);
			const m2 = exprs(doc, 1);

			expect(m1[0]?.ornament?.kind).toBe('trill');
			expect(m1[0]?.ornament?.upperPitch).toBe('Db/4');
			expect(m1[0]?.vibrato).toBeNull();
			expect(m1[1]?.ornament?.kind).toBe('trill');
			expect(m1[1]?.ornament?.upperPitch).toBe('Db/4');
			expect(m1[1]?.vibrato).toBeNull();
			expect(m2[0]?.ornament ?? null).toBeNull();

			const timeline = await readTimeline(xml);
			const steps = timeline.getSteps();
			expect(steps.slice(0, 6).map((s) => s.started[0]?.pitch)).toEqual([
				'C/4',
				'Db/4',
				'C/4',
				'Db/4',
				'C/4',
				'Db/4',
			]);
			expect(steps[6]?.started.map((n) => n.pitch)).toEqual(['C/4']);
		});

		it('continues a tied trill smoothly in VoiceScheduler.sustain() and restores principal pitch when trill ends', () => {
			const clock = new VirtualPlaybackTimer();
			const log: Array<{ timeMs: number; pitch: string }> = [];
			const target = recordingTarget(clock, log);
			const scheduler = new VoiceScheduler(target, clock);

			const trillSpec: OrnamentPlayback = {
				kind: 'trill',
				count: 3,
				stepMs: null,
				upperPitch: 'Db/4',
				lowerPitch: null,
				partnerPitches: [],
				startOn: 'principal',
			};
			const n1 = new FakePlayableNote('C/4', 'P1', {
				gate: 1,
				ornament: trillSpec,
			});
			const n2 = new FakePlayableNote('C/4', 'P1', {
				gate: 1,
				ornament: trillSpec,
			});
			const n3 = new FakePlayableNote('C/4', 'P1', { gate: 1 });

			scheduler.attack(n1, { spanMs: 300, tiedForward: true });
			clock.advanceTo(300);
			scheduler.sustain([n2], [n2], { spanMs: 300 });
			clock.advanceTo(600);
			scheduler.sustain([n3], [n3], { spanMs: 300 });
			clock.advanceTo(900);
			scheduler.release(n3);

			expect(log).toEqual([
				{ timeMs: 0, pitch: 'C/4' },
				{ timeMs: 100, pitch: 'Db/4' },
				{ timeMs: 200, pitch: 'C/4' },
				{ timeMs: 300, pitch: 'Db/4' },
				{ timeMs: 400, pitch: 'C/4' },
				{ timeMs: 500, pitch: 'Db/4' },
				{ timeMs: 600, pitch: 'C/4' },
			]);
			expect(clock.pendingCount()).toBe(0);
		});
	});

	describe('VoiceScheduler rate scaling, early stop cleanup, and polyphonic readTimeline()', () => {
		it('scales ornament sub-note timestamps and durations inversely with playback rate without changing note count', () => {
			const runAtRate = (rate: number) => {
				const clock = new VirtualPlaybackTimer();
				const events: Array<{
					timeMs: number;
					pitch: string;
					durationMs: number;
				}> = [];
				const target: PlaybackTarget = {
					play: (_part, pitch, expression) => {
						events.push({
							timeMs: clock.nowMs,
							pitch,
							durationMs: expression.durationMs,
						});
						return { dispose: () => {} };
					},
					pluck: () => {},
					stopAll: () => {},
				};
				const scheduler = new VoiceScheduler(target, clock);
				const note = new FakePlayableNote('C/4', 'P1', {
					gate: 1,
					ornament: {
						kind: 'turn',
						count: null,
						stepMs: 125,
						upperPitch: 'D/4',
						lowerPitch: 'B/3',
						partnerPitches: [],
						startOn: 'auxiliary',
					},
				});
				scheduler.attack(note, { spanMs: 1000, rate });
				clock.advanceTo(1000 / rate + 10);
				scheduler.release(note);
				return events;
			};

			const normal = runAtRate(1);
			const halfSpeed = runAtRate(0.5);
			const doubleSpeed = runAtRate(2);

			expect(normal).toEqual([
				{ timeMs: 0, pitch: 'D/4', durationMs: 125 },
				{ timeMs: 125, pitch: 'C/4', durationMs: 125 },
				{ timeMs: 250, pitch: 'B/3', durationMs: 125 },
				{ timeMs: 375, pitch: 'C/4', durationMs: 625 },
			]);
			expect(halfSpeed).toEqual([
				{ timeMs: 0, pitch: 'D/4', durationMs: 250 },
				{ timeMs: 250, pitch: 'C/4', durationMs: 250 },
				{ timeMs: 500, pitch: 'B/3', durationMs: 250 },
				{ timeMs: 750, pitch: 'C/4', durationMs: 1250 },
			]);
			expect(doubleSpeed).toEqual([
				{ timeMs: 0, pitch: 'D/4', durationMs: 62.5 },
				{ timeMs: 62.5, pitch: 'C/4', durationMs: 62.5 },
				{ timeMs: 125, pitch: 'B/3', durationMs: 62.5 },
				{ timeMs: 187.5, pitch: 'C/4', durationMs: 312.5 },
			]);
		});

		it('cancels all pending ornament timers and disposes sounding voices on early release() or releaseAll()', () => {
			const clock = new VirtualPlaybackTimer();
			const target = new FakePlaybackTarget();
			const scheduler = new VoiceScheduler(target, clock);
			const tremolo = new FakePlayableNote('C/4', 'P1', {
				gate: 0.9,
				ornament: {
					kind: 'tremolo',
					count: 16,
					stepMs: null,
					upperPitch: null,
					lowerPitch: null,
					partnerPitches: [],
					startOn: 'principal',
				},
			});

			scheduler.attack(tremolo, { spanMs: 1600 });
			expect(target.playCount).toBe(1);
			expect(clock.pendingCount()).toBe(15);

			clock.advanceTo(250);
			expect(target.playCount).toBe(3);
			expect(target.soundingPitches()).toEqual(['C/4']);

			scheduler.release(tremolo);
			expect(clock.pendingCount()).toBe(0);
			expect(target.soundingPitches()).toEqual([]);

			clock.advanceTo(2000);
			expect(target.playCount).toBe(3);

			const trill = new FakePlayableNote('E/4', 'P1', {
				gate: 1,
				ornament: {
					kind: 'trill',
					count: 10,
					stepMs: null,
					upperPitch: 'F#/4',
					lowerPitch: null,
					partnerPitches: [],
					startOn: 'principal',
				},
			});
			scheduler.attack(trill, { spanMs: 1000 });
			clock.advanceTo(2150);
			scheduler.releaseAll();
			expect(clock.pendingCount()).toBe(0);
			expect(target.soundingPitches()).toEqual([]);
		});

		it('interleaves expanded ornaments cleanly with accompanying parts in readTimeline()', async () => {
			const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Lead</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="120"/>
      ${noteXml('C', 4, { dur: 4, type: 'whole', notations: '<ornaments><mordent/></ornaments>' })}
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      ${noteXml('C', 3, { dur: 2, type: 'half' })}
      ${noteXml('G', 3, { dur: 2, type: 'half' })}
    </measure>
  </part>
</score-partwise>`;

			const timeline = await readTimeline(xml);
			expect(
				timeline.getSteps().map((s) => ({
					startMs: s.startMs,
					endMs: s.endMs,
					started: s.started.map((n) => `${n.partId}:${n.pitch}`).sort(),
					sustained: s.sustained.map((n) => `${n.partId}:${n.pitch}`).sort(),
				})),
			).toEqual([
				{
					startMs: 0,
					endMs: 75,
					started: ['P1:C/4', 'P2:C/3'],
					sustained: [],
				},
				{
					startMs: 75,
					endMs: 150,
					started: ['P1:B/3'],
					sustained: ['P2:C/3'],
				},
				{
					startMs: 150,
					endMs: 1000,
					started: ['P1:C/4'],
					sustained: ['P2:C/3'],
				},
				{
					startMs: 1000,
					endMs: 2000,
					started: ['P2:G/3'],
					sustained: ['P1:C/4'],
				},
			]);
		});

		it('keeps isDefaultExpression() and Score.snapshot() compact for unornamented notes', async () => {
			expect(isDefaultExpression(DEFAULT_NOTE_EXPRESSION)).toBe(true);
			expect(
				isDefaultExpression({
					...DEFAULT_NOTE_EXPRESSION,
					ornament: {
						kind: 'trill',
						count: null,
						stepMs: 75,
						upperPitch: 'D/4',
						lowerPitch: null,
						partnerPitches: [],
						startOn: 'principal',
					},
				}),
			).toBe(false);

			const xml = scoreXml(
				measure(
					1,
					noteXml('C', 4, { dur: 2, type: 'half' }) +
						noteXml('D', 4, {
							dur: 2,
							type: 'half',
							notations: '<ornaments><mordent/></ornaments>',
						}),
				),
			);
			const { score } = await renderedScore(parse(xml));
			const snapshot = score.snapshot();
			expect(snapshot.elements.notes[0]?.[14]).toBeNull();
			expect(snapshot.elements.notes[1]?.[14]?.ornament?.kind).toBe('mordent');
			expect(snapshot.elements.notes[1]?.[14]?.ornament?.lowerPitch).toBe(
				'C/4',
			);
		});

		it('handles very short spans gracefully without emitting empty or zero-ms slices', () => {
			const sub = expandOrnament(
				'C/4',
				{
					kind: 'tremolo',
					count: 32,
					stepMs: null,
					upperPitch: null,
					lowerPitch: null,
					partnerPitches: [],
					startOn: 'principal',
				},
				30,
			);
			expect(sub).toEqual([{ startMs: 0, durationMs: 30, pitches: ['C/4'] }]);
		});
	});
});

class VirtualPlaybackTimer implements PlaybackTimer {
	nowMs = 0;
	private readonly entries: Array<{
		id: number;
		atMs: number;
		callback: () => void;
	}> = [];
	private nextId = 1;

	setTimeout(callback: () => void, delayMs: number): Resource {
		const entry = {
			id: this.nextId++,
			atMs: this.nowMs + Math.max(0, delayMs),
			callback,
		};
		this.entries.push(entry);
		return {
			dispose: () => {
				const idx = this.entries.indexOf(entry);
				if (idx >= 0) {
					this.entries.splice(idx, 1);
				}
			},
		};
	}

	pendingCount(): number {
		return this.entries.length;
	}

	advanceTo(targetMs: number): void {
		while (true) {
			this.entries.sort((a, b) => a.atMs - b.atMs || a.id - b.id);
			const next = this.entries[0];
			if (!next || next.atMs > targetMs + 1e-6) {
				break;
			}
			this.entries.shift();
			this.nowMs = next.atMs;
			next.callback();
		}
		this.nowMs = targetMs;
	}
}

function recordingTarget(
	clock: VirtualPlaybackTimer,
	log: Array<{ timeMs: number; pitch: string }>,
): PlaybackTarget {
	return {
		play: (
			_part: string,
			pitch: string,
			_expression: VoiceExpression,
		): PlaybackVoice => {
			log.push({ timeMs: clock.nowMs, pitch });
			return { dispose: () => {} };
		},
		pluck: () => {},
		stopAll: () => {},
	};
}

function scoreXml(measuresXml: string): string {
	return `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">${measuresXml}</part>
</score-partwise>`;
}

function parse(xml: string): MDocument {
	return new MDOMParser().parseFromString(xml);
}

function measure(
	num: number,
	body: string,
	opts: MeasureXmlOptions = {},
): string {
	const hasAttrs =
		num === 1 ||
		opts.divisions !== undefined ||
		opts.fifths !== undefined ||
		opts.beats !== undefined;
	const attrs = hasAttrs
		? `<attributes><divisions>${opts.divisions ?? 1}</divisions><key><fifths>${opts.fifths ?? 0}</fifths></key><time><beats>${opts.beats ?? 4}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
		: '';
	return `<measure number="${num}">${attrs}${body}</measure>`;
}

interface MeasureXmlOptions {
	divisions?: number;
	fifths?: number;
	beats?: number;
}

function noteXml(step: string, octave = 4, opts: NoteXmlOptions = {}): string {
	const alter = opts.alter ? `<alter>${opts.alter}</alter>` : '';
	const chord = opts.chord ? '<chord/>' : '';
	const voice = opts.voice
		? `<voice>${opts.voice}</voice>`
		: '<voice>1</voice>';
	const notations = opts.notations
		? `<notations>${opts.notations}</notations>`
		: '';
	return `<note>${chord}<pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch><duration>${opts.dur ?? 1}</duration>${opts.tie ?? ''}${voice}<type>${opts.type ?? 'quarter'}</type>${opts.extra ?? ''}${notations}</note>`;
}

interface NoteXmlOptions {
	alter?: number;
	dur?: number;
	type?: string;
	chord?: boolean;
	voice?: string;
	tie?: string;
	notations?: string;
	extra?: string;
}

function exprs(doc: MDocument, measureIndex = 0): NoteExpression[] {
	const resolver = new ExpressionResolver(doc.score.parts);
	const notes = doc.score.parts[0]?.measures[measureIndex]?.notes ?? [];
	return notes.map((note) => resolver.of(note));
}
