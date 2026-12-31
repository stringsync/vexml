import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import type { Note } from './note';
import { renderedScore } from './render-harness';
import type { Score } from './score';
import { ScoreReader } from './score-reader';
import type { MeasureInfo, SequenceInput, SequenceNote } from './sequence';
import { SequenceFactory } from './sequence-factory';

describe('SequenceFactory', () => {
	it('assembly: two 4/4 measures of quarters → 8 steps with correct beats/ms', () => {
		const notes: SequenceNote[] = [
			quarter(fakeNote('m0b0'), 0, 0, 10),
			quarter(fakeNote('m1b0'), 1, 0, 110),
			quarter(fakeNote('m0b1'), 0, 1, 20),
			quarter(fakeNote('m1b1'), 1, 1, 120),
			quarter(fakeNote('m0b2'), 0, 2, 30),
			quarter(fakeNote('m1b2'), 1, 2, 130),
			quarter(fakeNote('m0b3'), 0, 3, 40),
			quarter(fakeNote('m1b3'), 1, 3, 140),
		];
		const seq = build({
			measures: [
				{ index: 0, beats: 4, tempoBpm: 120, jumps: [], systemRect: SYS },
				{ index: 1, beats: 4, tempoBpm: null, jumps: [], systemRect: SYS },
			],
			notes,
		});

		expect(seq.length).toBe(8);
		expect(seq.getDurationBeats()).toBe(8);
		expect(seq.getDurationMs()).toBeCloseTo(4000);
		expect(seq.getStep(0)?.startBeat).toBe(0);
		expect(seq.getStep(0)?.startMs).toBeCloseTo(0);
		expect(seq.getStep(4)?.startBeat).toBe(4);
		expect(seq.getStep(4)?.startMs).toBeCloseTo(2000);

		expect(seq.getMeasureCount()).toBe(2);
		expect(seq.getMeasureIndexAtMs(0)).toBe(0);
		expect(seq.getMeasureIndexAtMs(2500)).toBe(1);
		expect(seq.getMeasureIndexAtBeats(5)).toBe(1);
	});

	it('assembly: 3:2 sixteenth triplets in a measure starting at beat 4 keep one note active per step', () => {
		// 1/6-beat onsets: (4 + 1/6) + 1/6 and 4 + 2/6 are the same instant but differ by 1 ULP, so a
		// strict `startBeat < endBeat` test leaks the previous note into the next step.
		const triplets = [0, 1, 2, 3, 4, 5].map((i) => fakeNote(`t${i}`));
		const notes: SequenceNote[] = triplets.map((note, i) => ({
			note,
			measureIndex: 1,
			measureBeat: i / 6,
			beats: 1 / 6,
			x: 110 + i * 10,
			tiedFrom: null,
		}));
		const seq = build({
			measures: [
				{ index: 0, beats: 4, tempoBpm: 120, jumps: [], systemRect: SYS },
				{ index: 1, beats: 1, tempoBpm: null, jumps: [], systemRect: SYS },
			],
			notes: [
				quarter(fakeNote('m0b0'), 0, 0, 10),
				quarter(fakeNote('m0b1'), 0, 1, 20),
				quarter(fakeNote('m0b2'), 0, 2, 30),
				quarter(fakeNote('m0b3'), 0, 3, 40),
				...notes,
			],
		});

		expect(seq.length).toBe(10);
		expect([4, 5, 6, 7, 8, 9].map((i) => seq.getStep(i)?.active)).toEqual(
			triplets.map((note) => [note]),
		);
	});

	it('assembly: a voice that ends before its measure does stops sounding at the note end', () => {
		// Voice 1 fills only beat 1 of a 4-beat measure and has no trailing rest, so nothing onsets at
		// beat 1; without a step seeded there the quarter rings until the next measure.
		const short = fakeNote('short');
		const held = fakeNote('held');
		const next = fakeNote('next');
		const seq = build({
			measures: [
				{ index: 0, beats: 4, tempoBpm: 120, jumps: [], systemRect: SYS },
				{ index: 1, beats: 4, tempoBpm: null, jumps: [], systemRect: SYS },
			],
			notes: [
				quarter(short, 0, 0, 10),
				{
					note: held,
					measureIndex: 0,
					measureBeat: 0,
					beats: 4,
					x: 10,
					tiedFrom: null,
				},
				{
					note: next,
					measureIndex: 1,
					measureBeat: 0,
					beats: 4,
					x: 110,
					tiedFrom: null,
				},
			],
		});

		expect(seq.length).toBe(3);
		expect(seq.getStep(0)?.active).toEqual([short, held]);
		expect(seq.getStep(1)?.startBeat).toBe(1);
		expect(seq.getStep(1)?.active).toEqual([held]);
		expect(seq.getStep(2)?.active).toEqual([next]);
		// The seeded step sits on the glide the cursor was already making, so its path is unchanged.
		expect(seq.getStep(1)?.x).toBeCloseTo(35);
		expect(seq.getStep(1)?.glideToX).toBe(110);
		expect(seq.getStep(1)?.measureIndex).toBe(0);
	});

	it('assembly: a gap measure plays for exactly gapMs, silent, and the next measure resumes the carried tempo', () => {
		const a = fakeNote('a');
		const b = fakeNote('b');
		const seq = build({
			measures: [
				{ index: 0, beats: 4, tempoBpm: 120, jumps: [], systemRect: SYS },
				{
					index: 1,
					beats: 1,
					tempoBpm: null,
					jumps: [],
					systemRect: SYS,
					gapMs: 5000,
				},
				{ index: 2, beats: 4, tempoBpm: null, jumps: [], systemRect: SYS },
			],
			notes: [
				{
					note: a,
					measureIndex: 0,
					measureBeat: 0,
					beats: 4,
					x: 10,
					tiedFrom: null,
				},
				{
					note: b,
					measureIndex: 2,
					measureBeat: 0,
					beats: 4,
					x: 210,
					tiedFrom: null,
				},
			],
		});

		expect(seq.length).toBe(3);
		const gap = seq.getStep(1);
		expect(gap?.measureIndex).toBe(1);
		expect(gap?.active).toEqual([]);
		expect(gap?.startMs).toBeCloseTo(2000);
		expect(gap?.endMs).toBeCloseTo(7000);
		expect(seq.getDurationMs()).toBeCloseTo(9000);
		expect(seq.getMeasureIndexAtMs(4000)).toBe(1);
		expect(seq.getStepRangeOfMeasure(1)).toEqual({ start: 1, end: 1 });
		expect(seq.classify(0, 1).stopped).toEqual([a]);
	});

	const leadingGap = () =>
		build({
			measures: [
				{
					index: 0,
					beats: 1,
					tempoBpm: null,
					jumps: [],
					systemRect: new Rect(0, 0, 48, 100),
					gapMs: 3000,
				},
				{
					index: 1,
					beats: 2,
					tempoBpm: 120,
					jumps: [],
					systemRect: new Rect(48, 0, 352, 100),
				},
			],
			notes: [
				quarter(fakeNote('a'), 1, 0, 120),
				quarter(fakeNote('b'), 1, 1, 200),
			],
		});

	it('a leading gap glides across its own box, not over the signatures', () => {
		const seq = leadingGap();
		expect(seq.getStep(0)?.x).toBe(0);
		expect(seq.getStep(0)?.glideToX).toBe(48);
		expect(seq.positionAt(1500)?.x).toBeCloseTo(24);
		expect(seq.positionAt(3000)?.x).toBe(120);
		expect(seq.getStep(1)?.glideToX).toBe(200);
	});

	it('maps an x inside a gap linearly within its time', () => {
		const seq = leadingGap();
		// Round trip: the x positionAt gives at 1500ms resolves back to 1500ms.
		const mid = seq.positionAt(1500)?.x ?? Number.NaN;
		const resolved = seq.resolveX(mid, 0, 0);
		expect(resolved?.stepIndex).toBe(0);
		expect(seq.beatsToMs(resolved?.beat ?? Number.NaN)).toBeCloseTo(1500);
		expect(seq.resolveX(12, 0, 0)?.beat).toBeCloseTo(0.25);
	});

	it('maps an x over the signatures to the next bar start', () => {
		const seq = leadingGap();
		// Bar 1's steps are 1..2; the result is the same whether the range is the bar's or both.
		expect(seq.resolveX(80, 1, 2)).toEqual({ stepIndex: 1, beat: 1 });
		expect(seq.resolveX(80, 0, 2)).toEqual({ stepIndex: 1, beat: 1 });
	});

	it('a gap between two bars glides only across its box', () => {
		const seq = build({
			measures: [
				{
					index: 0,
					beats: 1,
					tempoBpm: 120,
					jumps: [],
					systemRect: new Rect(0, 0, 100, 100),
				},
				{
					index: 1,
					beats: 1,
					tempoBpm: null,
					jumps: [],
					systemRect: new Rect(100, 0, 60, 100),
					gapMs: 2000,
				},
				{
					index: 2,
					beats: 1,
					tempoBpm: null,
					jumps: [],
					systemRect: new Rect(160, 0, 100, 100),
				},
			],
			notes: [
				quarter(fakeNote('a'), 0, 0, 20),
				quarter(fakeNote('b'), 2, 0, 185),
			],
		});
		expect(seq.getStep(0)?.glideToX).toBe(100);
		expect(seq.getStep(1)?.x).toBe(100);
		expect(seq.getStep(1)?.glideToX).toBe(160);
		expect(seq.positionAt(1500)?.x).toBeCloseTo(130);
		expect(seq.positionAt(2500)?.x).toBe(185);
		expect(seq.resolveX(170, 1, 2)).toEqual({ stepIndex: 2, beat: 2 });
	});

	it('ends a gap on time when the bar after it opens with nothing drawn', () => {
		const seq = build({
			measures: [
				{
					index: 0,
					beats: 1,
					tempoBpm: 120,
					jumps: [],
					systemRect: new Rect(0, 0, 100, 100),
					gapMs: 2000,
				},
				{
					index: 1,
					beats: 2,
					tempoBpm: null,
					jumps: [],
					systemRect: new Rect(100, 0, 200, 100),
				},
			],
			// An undrawn rest (a tab stave's) fills beat 0, so the first drawn note is on beat 1.
			notes: [quarter(fakeNote('a'), 1, 1, 220)],
		});
		expect(seq.getStep(0)?.endMs).toBe(2000);
		expect(seq.getStep(1)).toMatchObject({
			measureIndex: 1,
			startMs: 2000,
			x: 100,
			glideToX: 220,
			active: [],
		});
		expect(seq.getStep(2)?.startMs).toBe(2500);
	});

	it('a closing gap after the last bar glides across its own box', () => {
		const seq = build({
			measures: [
				{
					index: 0,
					beats: 1,
					tempoBpm: 120,
					jumps: [],
					systemRect: new Rect(0, 0, 100, 100),
				},
				{
					index: 1,
					beats: 1,
					tempoBpm: null,
					jumps: [],
					systemRect: new Rect(100, 0, 60, 100),
					gapMs: 2000,
				},
			],
			notes: [quarter(fakeNote('a'), 0, 0, 20)],
		});
		expect(seq.getStep(1)?.x).toBe(100);
		expect(seq.getStep(1)?.glideToX).toBe(160);
		expect(seq.positionAt(1500)?.x).toBeCloseTo(130);
	});

	it('assembly: a repeated measure replays its steps at later times, earliest-first lookup', () => {
		const a = fakeNote('a');
		const seq = build({
			measures: [
				{
					index: 0,
					beats: 2,
					tempoBpm: 120,
					jumps: [{ type: 'repeatstart' }, { type: 'repeatend', times: 1 }],
					systemRect: SYS,
				},
			],
			notes: [
				{
					note: a,
					measureIndex: 0,
					measureBeat: 0,
					beats: 2,
					x: 10,
					tiedFrom: null,
				},
			],
		});

		expect(seq.length).toBe(2);
		expect(seq.getStep(0)?.startBeat).toBe(0);
		expect(seq.getStep(1)?.startBeat).toBe(2);
		expect(seq.getDurationBeats()).toBe(4);
		expect(seq.getFirstStepOfNote(a)).toBe(0);
	});

	it('assembly: overlapping voices window the active set; classify reports held vs released', () => {
		const half = fakeNote('half'); // voice A, [0, 2)
		const q1 = fakeNote('q1'); // voice B, [0, 1)
		const q2 = fakeNote('q2'); // voice B, [1, 2)
		const seq = build({
			measures: [
				{ index: 0, beats: 2, tempoBpm: 120, jumps: [], systemRect: SYS },
			],
			notes: [
				{
					note: half,
					measureIndex: 0,
					measureBeat: 0,
					beats: 2,
					x: 10,
					tiedFrom: null,
				},
				{
					note: q1,
					measureIndex: 0,
					measureBeat: 0,
					beats: 1,
					x: 10,
					tiedFrom: null,
				},
				{
					note: q2,
					measureIndex: 0,
					measureBeat: 1,
					beats: 1,
					x: 50,
					tiedFrom: null,
				},
			],
		});

		expect(seq.length).toBe(2);
		expect(seq.getStep(0)?.active).toEqual([half, q1]);
		expect(seq.getStep(1)?.active).toEqual([half, q2]);

		const t = seq.classify(0, 1);
		expect(t.started).toEqual([q2]);
		expect(t.sustained).toEqual([half]);
		expect(t.stopped).toEqual([q1]);
	});

	it('interpolates the bar x within a step toward the next onset', () => {
		const seq = build({
			measures: [
				{ index: 0, beats: 2, tempoBpm: 120, jumps: [], systemRect: SYS },
			],
			notes: [
				quarter(fakeNote('a'), 0, 0, 10),
				quarter(fakeNote('b'), 0, 1, 20),
			],
		});
		expect(seq.positionAt(0)?.x).toBeCloseTo(10);
		expect(seq.positionAt(250)?.x).toBeCloseTo(15);
		const rect = seq.positionAt(250);
		expect(rect?.y).toBe(0);
		expect(rect?.h).toBe(100);
	});

	it('interpolates the beat from x within a step, clamping to the range ends', () => {
		const seq = build({
			measures: [
				{ index: 0, beats: 2, tempoBpm: 120, jumps: [], systemRect: SYS },
			],
			notes: [
				quarter(fakeNote('a'), 0, 0, 10),
				quarter(fakeNote('b'), 0, 1, 20),
			],
		});
		expect(seq.resolveX(10, 0, 1)).toEqual({ stepIndex: 0, beat: 0 });
		expect(seq.resolveX(15, 0, 1)).toEqual({ stepIndex: 0, beat: 0.5 });
		expect(seq.resolveX(20, 0, 1)).toEqual({ stepIndex: 1, beat: 1 });
		expect(seq.resolveX(-5, 0, 1)).toEqual({ stepIndex: 0, beat: 0 });
		expect(seq.resolveX(9999, 0, 1)).toEqual({ stepIndex: 1, beat: 2 });
		expect(seq.resolveX(20, 0, 0)).toEqual({ stepIndex: 0, beat: 1 });
		expect(seq.resolveX(0, 1, 0)).toBeNull();
	});

	it('gives a measure its first contiguous run of steps, and none when it has no steps', () => {
		const seq = build({
			measures: [
				{ index: 0, beats: 2, tempoBpm: 120, jumps: [], systemRect: SYS },
				{ index: 1, beats: 1, tempoBpm: null, jumps: [], systemRect: SYS },
			],
			notes: [
				quarter(fakeNote('a'), 0, 0, 10),
				quarter(fakeNote('b'), 0, 1, 20),
				quarter(fakeNote('c'), 1, 0, 30),
			],
		});
		expect(seq.getStepRangeOfMeasure(0)).toEqual({ start: 0, end: 1 });
		expect(seq.getStepRangeOfMeasure(1)).toEqual({ start: 2, end: 2 });
		expect(seq.getStepRangeOfMeasure(99)).toBeNull();
	});

	it('finds the step at a beat by binary search, and none before the first onset', () => {
		const seq = build({
			measures: [
				{ index: 0, beats: 3, tempoBpm: 120, jumps: [], systemRect: SYS },
			],
			notes: [
				quarter(fakeNote('a'), 0, 0, 10),
				quarter(fakeNote('b'), 0, 1, 20),
				quarter(fakeNote('c'), 0, 2, 30),
			],
		});
		expect(seq.getStepIndexAtBeats(-1)).toBeNull();
		expect(seq.getStepIndexAtBeats(0)).toBe(0);
		expect(seq.getStepIndexAtBeats(1.5)).toBe(1);
		expect(seq.getStepIndexAtBeats(99)).toBe(2);
		expect(seq.getStepIndexAtMs(500)).toBe(1);
	});

	it('times a score without geometry: one bar per pass, gaps placed as render places them', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${metronomeDir(60, 60)}${WHOLE}</measure>
		<measure number="2"><barline location="left"><repeat direction="forward"/></barline>${WHOLE}<barline location="right"><repeat direction="backward"/></barline></measure>
		<measure number="3">${WHOLE}</measure>
	</part>
</score-partwise>`;
		const gaps = new Gaps(
			[
				{ beforeBarIndex: 0, durationMs: 1500, label: 'Lead-in' },
				{ beforeBarIndex: 4, durationMs: 500 },
			],
			new GapInserter(reader),
		);
		const document = await new DefaultScoreParser().parse(xml);
		gaps.resolve(document);
		const timeline = new SequenceFactory(reader, gaps).timeline(
			document.score.parts,
		);
		expect(timeline.getBars()).toEqual([
			{ measureIndex: 0, startMs: 0, endMs: 1500 },
			{ measureIndex: 1, startMs: 1500, endMs: 5500 },
			{ measureIndex: 2, startMs: 5500, endMs: 9500 },
			{ measureIndex: 2, startMs: 9500, endMs: 13500 },
			{ measureIndex: 3, startMs: 13500, endMs: 17500 },
			{ measureIndex: 4, startMs: 17500, endMs: 18000 },
		]);
		expect(timeline.getGaps()).toEqual([
			{ measureIndex: 0, label: 'Lead-in', startMs: 0, endMs: 1500 },
			{ measureIndex: 4, label: null, startMs: 17500, endMs: 18000 },
		]);
		expect(timeline.getDurationMs()).toBe(18000);
		// The gaps' beats are nominal: one each, beside the four whole notes.
		expect(timeline.getDurationBeats()).toBe(18);
		expect(timeline.beatsToMs(2)).toBe(2500);
	});

	// Playback tempo resolution: <sound tempo> drives timing, <metronome> the visuals.
	const reader = new ScoreReader(new DynamicGlyphs());

	it('metronome wins over a co-located <sound tempo>', async () => {
		const m = await measureOf(metronomeDir(60, 120));
		expect(reader.playbackTempoOf(m)?.bpm).toBe(60);
	});

	it('<sound tempo> alone drives playback and engraves no metronome', async () => {
		const m = await measureOf('<sound tempo="60"/>');
		expect(reader.playbackTempoOf(m)?.bpm).toBe(60);
		expect(reader.tempoOf(m)).toBeNull(); // the visual path draws nothing
	});

	it('a mid-piece metronome change retempos from that measure on', async () => {
		const parsed = await measuresOf(metronomeDir(60), metronomeDir(120));
		expect(parsed.map((m) => reader.playbackTempoOf(m)?.bpm)).toEqual([
			60, 120,
		]);
	});

	it('a mid-piece <sound tempo> change retempos and engraves no marks', async () => {
		const parsed = await measuresOf(
			'<sound tempo="60"/>',
			'<sound tempo="120"/>',
		);
		expect(parsed.map((m) => reader.tempoOf(m))).toEqual([null, null]);

		const measures: MeasureInfo[] = parsed.map((m, index) => ({
			index,
			beats: 4,
			tempoBpm: reader.playbackTempoOf(m)?.bpm ?? null,
			jumps: [],
			systemRect: SYS,
		}));
		const seq = new SequenceFactory(
			reader,
			new Gaps([], new GapInserter(new ScoreReader(new DynamicGlyphs()))),
		).createFromInput({
			measures,
			// Whole notes, so each measure is filled and its single onset is its only step.
			notes: [0, 1].map((index) => ({
				note: fakeNote(`m${index}`),
				measureIndex: index,
				measureBeat: 0,
				beats: 4,
				x: 0,
				tiedFrom: null,
			})),
		});

		// m1 at 60 bpm: 4 beats = 4000ms. m2 at 120 bpm: 4 beats = 2000ms (would be
		// 4000 without the retempo), so it ends at 6000, not 8000.
		expect(seq.getStep(0)?.endMs).toBeCloseTo(4000);
		expect(seq.getStep(1)?.startMs).toBeCloseTo(4000);
		expect(seq.getStep(1)?.endMs).toBeCloseTo(6000);
	});

	it('places cursor steps and click-to-time across an opening multi-measure rest', async () => {
		const mdoc = await parseXml(`
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef><measure-style><multiple-rest>4</multiple-rest></measure-style></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="2"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="3"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="4"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="5">${quarters('G')}</measure>`);
		const { score } = await renderedScore(mdoc);
		const [leadBox, bar5Box] = score.getElements().measureBoxes();
		const leadRect = must(leadBox).rect;
		const bar5Rect = must(bar5Box).rect;
		expect(cursorRectAt(score, 0).x).toBeCloseTo(leadRect.x, 1);
		const mid = cursorRectAt(score, 4000);
		expect(mid.x).toBeCloseTo(leadRect.x + leadRect.w / 2, 1);
		expect(mid.y).toBeCloseTo(leadRect.y, 1);
		expect(cursorRectAt(score, 8000).x).toBeGreaterThanOrEqual(bar5Rect.x);

		const midClick = score.getTimeAt({
			x: leadRect.x + leadRect.w / 2,
			y: leadRect.y + leadRect.h / 2,
		});
		expect(midClick?.beat).toBeCloseTo(8, 1);
		expect(midClick?.ms).toBeCloseTo(4000, 0);
	});

	it('places cursor steps and click-to-time on a new-system and mid-system multi-measure rest', async () => {
		const mdoc = await parseXml(`
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${quarters('C')}</measure>
<measure number="2"><print new-system="yes"/><attributes><measure-style><multiple-rest>4</multiple-rest></measure-style></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="3"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="4"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="5"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="6">${quarters('G')}</measure>`);
		const { score } = await renderedScore(mdoc);
		const [bar1Box, multiRestBox, bar6Box] = score.getElements().measureBoxes();
		const bar1Rect = must(bar1Box).rect;
		const multiRect = must(multiRestBox).rect;
		const bar6Rect = must(bar6Box).rect;
		expect(multiRect.y).toBeGreaterThan(bar1Rect.y);

		const atStart = cursorRectAt(score, 2000);
		expect(atStart.y).toBeCloseTo(multiRect.y, 1);
		expect(atStart.x).toBeCloseTo(multiRect.x, 1);
		const atMid = cursorRectAt(score, 6000);
		expect(atMid.y).toBeCloseTo(multiRect.y, 1);
		expect(atMid.x).toBeCloseTo(multiRect.x + multiRect.w / 2, 1);
		expect(cursorRectAt(score, 10000).x).toBeGreaterThanOrEqual(bar6Rect.x);

		const clicked = score.getTimeAt({
			x: multiRect.x + multiRect.w * 0.75,
			y: multiRect.y + multiRect.h / 2,
		});
		expect(clicked?.beat).toBeCloseTo(16, 1);

		const midSystemMdoc = await parseXml(`
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${quarters('C')}</measure>
<measure number="2"><attributes><measure-style><multiple-rest>2</multiple-rest></measure-style></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="3"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="4">${quarters('G')}</measure>`);
		const { score: midScore } = await renderedScore(midSystemMdoc);
		const [, midRestBox] = midScore.getElements().measureBoxes();
		const midRestRect = must(midRestBox).rect;
		expect(cursorRectAt(midScore, 4000).x).toBeCloseTo(
			midRestRect.x + midRestRect.w / 2,
			1,
		);
		const midSnapshot = await midScore.snapshot();
		const { score: restored } = await renderedScore(midSnapshot);
		expect(
			restored.getTimeAt({
				x: midRestRect.x + midRestRect.w * 0.5,
				y: midRestRect.y + midRestRect.h / 2,
			})?.beat,
		).toBeCloseTo(8, 1);
	});

	it('places cursor steps and click-to-time on empty bars while leaving noted bars unchanged', async () => {
		const mdoc = await parseXml(`
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${quarters('C')}</measure>
<measure number="2"></measure>
<measure number="3">${quarters('G')}</measure>`);
		const { score } = await renderedScore(mdoc);
		const [bar1Box, emptyBox, bar3Box] = score.getElements().measureBoxes();
		const bar1Rect = must(bar1Box).rect;
		const emptyRect = must(emptyBox).rect;
		const bar3Rect = must(bar3Box).rect;

		expect(cursorRectAt(score, 2000).x).toBeCloseTo(emptyRect.x, 1);
		expect(cursorRectAt(score, 3000).x).toBeCloseTo(
			emptyRect.x + emptyRect.w / 2,
			1,
		);

		const emptyClick = score.getTimeAt({
			x: emptyRect.x + emptyRect.w / 2,
			y: emptyRect.y + emptyRect.h / 2,
		});
		expect(emptyClick?.beat).toBeCloseTo(6, 1);

		const bar1Click = score.getTimeAt({
			x: bar1Rect.x + bar1Rect.w / 2,
			y: bar1Rect.y + bar1Rect.h / 2,
		});
		const bar3Click = score.getTimeAt({
			x: bar3Rect.x + bar3Rect.w / 2,
			y: bar3Rect.y + bar3Rect.h / 2,
		});
		expect(bar1Click?.beat).toBeGreaterThanOrEqual(0);
		expect(bar1Click?.beat).toBeLessThan(4);
		expect(bar3Click?.beat).toBeGreaterThanOrEqual(8);
		expect(bar3Click?.beat).toBeLessThan(12);
	});

	it('glides smoothly across measure-repeat bars and resolves click-to-time across the full bar', async () => {
		const mdoc = await parseXml(`
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${quarters('C')}</measure>
<measure number="2"><attributes><measure-style><measure-repeat type="start">1</measure-repeat></measure-style></attributes>${quarters('C')}</measure>
<measure number="3">${quarters('C')}</measure>
<measure number="4"><attributes><measure-style><measure-repeat type="stop"/></measure-style></attributes>${quarters('G')}</measure>`);
		const { score } = await renderedScore(mdoc);
		const [, repeat1Box, repeat2Box] = score.getElements().measureBoxes();
		const repeat1Rect = must(repeat1Box).rect;
		const repeat2Rect = must(repeat2Box).rect;

		expect(cursorRectAt(score, 2000).x).toBeCloseTo(repeat1Rect.x, 1);
		expect(cursorRectAt(score, 2500).x).toBeCloseTo(
			repeat1Rect.x + repeat1Rect.w * 0.25,
			1,
		);
		expect(cursorRectAt(score, 3000).x).toBeCloseTo(
			repeat1Rect.x + repeat1Rect.w * 0.5,
			1,
		);
		expect(cursorRectAt(score, 3500).x).toBeCloseTo(
			repeat1Rect.x + repeat1Rect.w * 0.75,
			1,
		);

		const midRepeatClick = score.getTimeAt({
			x: repeat2Rect.x + repeat2Rect.w * 0.5,
			y: repeat2Rect.y + repeat2Rect.h / 2,
		});
		expect(midRepeatClick?.beat).toBeCloseTo(10, 1);
	});

	it('places cursor steps and click-to-time on rest-only TAB bars across system breaks', async () => {
		const tabAttrs = `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines><staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning><staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning><staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning></staff-details></attributes>`;
		const tabQuarters =
			`<note><pitch><step>A</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>2</fret></technical></notations></note>`.repeat(
				4,
			);
		const mdoc = await parseXml(`
<measure number="1">${tabAttrs}<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="2">${tabQuarters}</measure>
<measure number="3"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="4"><print new-system="yes"/><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
<measure number="5">${tabQuarters}</measure>`);
		const { score } = await renderedScore(mdoc);
		const [m1, , m3, m4] = score.getElements().measureBoxes();
		const m1Rect = must(m1).rect;
		const m3Rect = must(m3).rect;
		const m4Rect = must(m4).rect;

		const atM1 = cursorRectAt(score, 1000);
		expect(atM1.y).toBeCloseTo(m1Rect.y, 1);
		expect(atM1.x).toBeCloseTo(m1Rect.x + m1Rect.w / 2, 1);

		const atM3 = cursorRectAt(score, 5000);
		expect(atM3.y).toBeCloseTo(m3Rect.y, 1);
		expect(atM3.x).toBeCloseTo(m3Rect.x + m3Rect.w / 2, 1);

		const atM4 = cursorRectAt(score, 7000);
		expect(atM4.y).toBeCloseTo(m4Rect.y, 1);
		expect(atM4.x).toBeCloseTo(m4Rect.x + m4Rect.w / 2, 1);

		expect(
			score.getTimeAt({
				x: m1Rect.x + m1Rect.w / 2,
				y: m1Rect.y + m1Rect.h / 2,
			})?.beat,
		).toBeCloseTo(2, 1);
		expect(
			score.getTimeAt({
				x: m4Rect.x + m4Rect.w / 2,
				y: m4Rect.y + m4Rect.h / 2,
			})?.beat,
		).toBeCloseTo(14, 1);
	});

	it('resolves getTimeAt when clicking a cue note by falling back to its measure', async () => {
		const { score } = await renderedScore('cue_notes.musicxml');
		const cueRect = must(
			score
				.getElements()
				.notes()
				.find((n) => n.getSources().some((s) => s.isCue)),
		).rect;
		const time = score.getTimeAt({
			x: cueRect.x + cueRect.w / 2,
			y: cueRect.y + cueRect.h / 2,
		});
		expect(time).not.toBeNull();
	});

	it('glide: volta skip on the same system glides to the current bar right edge instead of across the skipped 1st ending', () => {
		const m0Rect = new Rect(0, 0, 200, 100);
		const m1Rect = new Rect(200, 0, 200, 100);
		const m2Rect = new Rect(400, 0, 200, 100);
		const m3Rect = new Rect(600, 0, 200, 100);
		const seq = build({
			measures: [
				{
					index: 0,
					beats: 4,
					tempoBpm: 120,
					jumps: [{ type: 'repeatstart' }],
					systemRect: m0Rect,
				},
				{
					index: 1,
					beats: 4,
					tempoBpm: null,
					jumps: [
						{ type: 'repeatending', times: 1, last: true, number: 1 },
						{ type: 'repeatend', times: 1 },
					],
					systemRect: m1Rect,
				},
				{
					index: 2,
					beats: 4,
					tempoBpm: null,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 2 }],
					systemRect: m2Rect,
				},
				{
					index: 3,
					beats: 4,
					tempoBpm: null,
					jumps: [],
					systemRect: m3Rect,
				},
			],
			notes: [
				quarter(fakeNote('m0b0'), 0, 0, 20),
				quarter(fakeNote('m0b3'), 0, 3, 150),
				quarter(fakeNote('m1b0'), 1, 0, 220),
				quarter(fakeNote('m2b0'), 2, 0, 420),
				quarter(fakeNote('m3b0'), 3, 0, 620),
			],
		});

		const m0Steps = seq.getSteps().filter((s) => s.measureIndex === 0);
		const pass1Last = must(m0Steps.find((s) => s.startBeat === 3));
		expect(pass1Last.glideToX).toBe(220);

		const pass2Last = must(m0Steps.find((s) => s.startBeat === 11));
		expect(pass2Last.glideToX).toBe(m0Rect.right);

		const m2Last = must(
			seq
				.getSteps()
				.filter((s) => s.measureIndex === 2)
				.at(-1),
		);
		expect(m2Last.glideToX).toBe(620);
	});

	it('glide: same-system To Coda jump glides to the bar right edge and keeps seed steps inside the bar', () => {
		const m0Rect = new Rect(0, 0, 200, 100);
		const m1Rect = new Rect(200, 0, 200, 100);
		const m2Rect = new Rect(400, 0, 200, 100);
		const seq = build({
			measures: [
				{
					index: 0,
					beats: 4,
					tempoBpm: 120,
					jumps: [{ type: 'tocoda', id: 'c' }],
					systemRect: m0Rect,
				},
				{
					index: 1,
					beats: 4,
					tempoBpm: null,
					jumps: [{ type: 'dacapo' }],
					systemRect: m1Rect,
				},
				{
					index: 2,
					beats: 4,
					tempoBpm: null,
					jumps: [{ type: 'coda', id: 'c' }],
					systemRect: m2Rect,
				},
			],
			notes: [
				// Ends at beat 2 so a seed step is created at beat 2 before the jump to m2.
				{
					note: fakeNote('m0b0'),
					measureIndex: 0,
					measureBeat: 0,
					beats: 2,
					x: 40,
					tiedFrom: null,
				},
				quarter(fakeNote('m1b0'), 1, 0, 220),
				quarter(fakeNote('m2b0'), 2, 0, 420),
			],
		});

		const pass2M0Steps = seq
			.getSteps()
			.filter((s) => s.measureIndex === 0 && s.startBeat >= 8);
		expect(pass2M0Steps).toHaveLength(2);
		const seed = must(pass2M0Steps[1]);
		expect(seed.x).toBeCloseTo(120);
		expect(seed.glideToX).toBe(m0Rect.right);
	});
});

// Identity tokens: the sequence only ever compares notes, so nothing else about them is read.
const fakeNote = (label: string) => ({ label }) as unknown as Note;
const SYS = new Rect(0, 0, 1000, 100);

const quarter = (
	note: Note,
	measureIndex: number,
	measureBeat: number,
	x: number,
): SequenceNote => ({
	note,
	measureIndex,
	measureBeat,
	beats: 1,
	x,
	tiedFrom: null,
});

const WHOLE =
	'<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>';

const quarters = (step: string) =>
	`<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>`.repeat(
		4,
	);

const parseXml = (measures: string) =>
	new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">${measures}</part>
</score-partwise>`);

const must = <T>(value: T | undefined): T => {
	if (value === undefined) {
		throw new Error('expected value to be defined');
	}
	return value;
};

describe('SequenceFactory hidden notes (print-object="no")', () => {
	it('keeps the beat slot and x position in the cursor while omitting print-object="no" notes from active and highlighted', async () => {
		const doc = await parseXml(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<key><fifths>0</fifths></key>
					<time><beats>4</beats><beat-type>4</beat-type></time>
					<clef><sign>G</sign><line>2</line></clef>
				</attributes>
				<note>
					<pitch><step>G</step><octave>4</octave></pitch>
					<duration>1</duration><voice>1</voice><type>quarter</type>
					<lyric number="1"><syllabic>single</syllabic><text>G</text></lyric>
				</note>
				<note print-object="no">
					<pitch><step>A</step><octave>4</octave></pitch>
					<duration>1</duration><voice>1</voice><type>quarter</type>
					<lyric number="1"><syllabic>single</syllabic><text>AInvis</text></lyric>
				</note>
				<note>
					<pitch><step>B</step><octave>4</octave></pitch>
					<duration>1</duration><voice>1</voice><type>quarter</type>
					<lyric number="1"><syllabic>single</syllabic><text>B</text></lyric>
				</note>
				<note>
					<rest/><duration>1</duration><voice>1</voice><type>quarter</type>
				</note>
			</measure>
		`);
		const { score } = await renderedScore(doc);
		try {
			const steps = score.getSequence().getSteps();
			expect(steps.map((step) => step.startBeat)).toEqual([0, 1, 2, 3]);
			expect(must(steps[1]).x).toBeGreaterThan(must(steps[0]).x);
			expect(must(steps[2]).x).toBeGreaterThan(must(steps[1]).x);

			const cursor = score.createCursor();
			try {
				const visits: Array<{
					beat: number;
					active: Array<string | null>;
					highlighted: Array<string | null>;
				}> = [];
				for (let i = 0; i < 4; i++) {
					visits.push({
						beat: cursor.getTimeBeats(),
						active: cursor.getActiveElements().map((n) => n.getPitch()),
						highlighted: cursor
							.getHighlightedElements()
							.map((n) => n.getPitch()),
					});
					cursor.next();
				}
				expect(visits).toEqual([
					{ beat: 0, active: ['G/4'], highlighted: ['G/4'] },
					{ beat: 1, active: [], highlighted: [] },
					{ beat: 2, active: ['B/4'], highlighted: ['B/4'] },
					{ beat: 3, active: [null], highlighted: [null] },
				]);
			} finally {
				cursor.dispose();
			}
		} finally {
			score.dispose();
		}
	});

	it('keeps visible notes active and highlighted when sharing a beat with a print-object="no" note', async () => {
		const doc = await parseXml(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<key><fifths>0</fifths></key>
					<time><beats>4</beats><beat-type>4</beat-type></time>
					<clef><sign>G</sign><line>2</line></clef>
				</attributes>
				<note>
					<pitch><step>G</step><octave>4</octave></pitch>
					<duration>1</duration><voice>1</voice><type>quarter</type>
				</note>
				<note print-object="no">
					<pitch><step>A</step><octave>4</octave></pitch>
					<duration>1</duration><voice>1</voice><type>quarter</type>
				</note>
				<note>
					<pitch><step>B</step><octave>4</octave></pitch>
					<duration>2</duration><voice>1</voice><type>half</type>
				</note>
				<backup><duration>4</duration></backup>
				<note>
					<pitch><step>C</step><octave>4</octave></pitch>
					<duration>1</duration><voice>2</voice><type>quarter</type>
				</note>
				<note>
					<pitch><step>D</step><octave>4</octave></pitch>
					<duration>1</duration><voice>2</voice><type>quarter</type>
				</note>
				<note>
					<pitch><step>E</step><octave>4</octave></pitch>
					<duration>2</duration><voice>2</voice><type>half</type>
				</note>
			</measure>
		`);
		const { score } = await renderedScore(doc);
		try {
			const cursor = score.createCursor();
			try {
				cursor.next();
				expect(cursor.getTimeBeats()).toBe(1);
				expect(cursor.getActiveElements().map((n) => n.getPitch())).toEqual([
					'D/4',
				]);
				expect(
					cursor.getHighlightedElements().map((n) => n.getPitch()),
				).toEqual(['D/4']);
			} finally {
				cursor.dispose();
			}
		} finally {
			score.dispose();
		}
	});
});

const cursorRectAt = (score: Score, ms: number): Rect => {
	let rect = new Rect(0, 0, 0, 0);
	const cursor = score.createCursor();
	cursor.sync({
		render(state) {
			rect = state.position.rect;
		},
		dispose() {},
	});
	cursor.seekMs(ms);
	cursor.dispose();
	return rect;
};

const metronomeDir = (bpm: number, sound?: number) =>
	`<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type>${
		sound === undefined ? '' : `<sound tempo="${sound}"/>`
	}</direction>`;

async function measuresOf(...prefixes: string[]) {
	const body = prefixes
		.map((prefix, i) => {
			const attrs =
				i === 0
					? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
					: '';
			const notes =
				'<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>'.repeat(
					4,
				);
			return `<measure number="${i + 1}">${attrs}${prefix}${notes}</measure>`;
		})
		.join('');
	const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">${body}</part>
</score-partwise>`);
	return mdoc.score.parts[0]?.measures ?? [];
}

async function measureOf(prefix: string) {
	const [measure] = await measuresOf(prefix);
	if (!measure) {
		throw new Error('fixture parsed no measures');
	}
	return measure;
}

// createFromInput never touches the reader (only create() does), so a real stateless one is fine.
const build = (input: SequenceInput) =>
	new SequenceFactory(
		new ScoreReader(new DynamicGlyphs()),
		new Gaps([], new GapInserter(new ScoreReader(new DynamicGlyphs()))),
	).createFromInput(input);
