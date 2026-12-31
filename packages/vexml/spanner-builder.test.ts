import { describe, expect, it } from 'bun:test';
import { Chord, MDOMParser, type Note } from '@stringsync/mdom';
import {
	Accidental,
	Beam,
	Modifier,
	type RenderContext,
	Stave,
	StaveNote,
	TabNote,
	TabStave,
	TickContext,
} from 'vexflow/core';
import { HAIRPIN_BREAK_OPEN_RATIO } from './constants';
import { CrispCurve } from './crisp-curve';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FakePaintProbe } from './fake-paint-probe';
import type { Hairpin } from './hairpin';
import { NotationSlide } from './notation-slide';
import { ProbeTextCanvas } from './probe-text-canvas';
import { ScoreReader, type WedgeMark } from './score-reader';
import { SpannerBuilder } from './spanner-builder';

describe('SpannerBuilder hairpin endpoints', () => {
	// Two measures share a system; the third stave is on the next system.
	const noteOn = (x: number, y: number) => {
		const stave = new Stave(x, y, 200);
		const note = new StaveNote({ keys: ['c/4'], duration: 'h' }).setStave(
			stave,
		);
		new TickContext().addTickable(note).preFormat().setX(50);
		return note;
	};
	const marker = (
		lead: Note,
		type: 'start' | 'stop',
		trailing = false,
		opts: Partial<Pick<WedgeMark, 'crescendo' | 'niente'>> = {},
	): WedgeMark => ({
		lead,
		type,
		trailing,
		number: '1',
		crescendo: opts.crescendo ?? false,
		placement: 'above',
		dash: null,
		niente: opts.niente ?? false,
		spread: null,
	});

	it('ends a single-note trailing hairpin at its measure rather than the next measure', () => {
		const lead = {} as Note;
		const later = {} as Note;
		const first = noteOn(0, 0);
		const second = noteOn(200, 0);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const [hairpin] = builder.buildWedges(
			[marker(lead, 'start'), marker(lead, 'stop', true)],
			new Map([
				[lead, first],
				[later, second],
			]),
		);
		expect(hairpin).toBeDefined();
		expect(hairpin?.rect.right).toBe(first.checkStave().getNoteEndX() - 4);
		// A single-note trailing diminuendo is not a system break, so its right end still closes to a point.
		const path = recordPath(hairpin as Hairpin);
		expect(path.moves).toHaveLength(1);
		expect(path.lines).toHaveLength(2);
	});

	it('renders a positive-offset hairpin stopping after the final note of its measure', () => {
		const lead = {} as Note;
		const first = noteOn(0, 0);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const start: WedgeMark = {
			...marker(lead, 'start'),
			subBeat: { nextLead: null, fraction: 0.25 },
		};
		const [hairpin] = builder.buildWedges(
			[start, marker(lead, 'stop', true)],
			new Map([[lead, first]]),
		);
		expect(hairpin).toBeDefined();
		const noteX = first.getAbsoluteX();
		const endX = first.checkStave().getNoteEndX();
		expect(hairpin?.rect.left).toBeCloseTo(noteX + 0.25 * (endX - noteX), 5);
		expect(hairpin?.rect.right).toBe(endX - 4);
		const path = recordPath(hairpin as Hairpin);
		expect(path.moves).toHaveLength(1);
		expect(path.lines).toHaveLength(2);
	});

	it('keeps a genuine wrapped diminuendo open at the outgoing system edge and closed on the new system', () => {
		const lead = {} as Note;
		const later = {} as Note;
		const end = {} as Note;
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const hairpins = builder.buildWedges(
			[
				marker(lead, 'start', false, { crescendo: false, niente: true }),
				marker(end, 'stop', false, { crescendo: false, niente: true }),
			],
			new Map([
				[lead, noteOn(0, 0)],
				[later, noteOn(200, 0)],
				[end, noteOn(0, 200)],
			]),
		);
		expect(hairpins).toHaveLength(2);
		const [outgoing, incoming] = hairpins;
		expect(outgoing?.rect.right).toBe(400);
		const outPath = recordPath(outgoing as Hairpin);
		// Two separate strokes leave the broken right end open without a vertical closing line or niente circle.
		expect(outPath.moves).toHaveLength(2);
		expect(outPath.arcs).toBe(0);
		const outHeight =
			(outgoing?.bounds.bottom ?? 0) - (outgoing?.bounds.top ?? 0);
		const outRightGap = Math.abs(
			(outPath.moves[1]?.[1] ?? 0) - (outPath.lines[0]?.[1] ?? 0),
		);
		expect(outRightGap).toBeCloseTo(outHeight * HAIRPIN_BREAK_OPEN_RATIO, 5);
		const inPath = recordPath(incoming as Hairpin);
		expect(inPath.arcs).toBe(1);
	});

	it('keeps a genuine wrapped crescendo open at the start of the new system', () => {
		const lead = {} as Note;
		const later = {} as Note;
		const end = {} as Note;
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const hairpins = builder.buildWedges(
			[
				marker(lead, 'start', false, { crescendo: true, niente: true }),
				marker(end, 'stop', false, { crescendo: true, niente: true }),
			],
			new Map([
				[lead, noteOn(0, 0)],
				[later, noteOn(200, 0)],
				[end, noteOn(0, 200)],
			]),
		);
		expect(hairpins).toHaveLength(2);
		const [outgoing, incoming] = hairpins;
		const outPath = recordPath(outgoing as Hairpin);
		expect(outPath.arcs).toBe(1);
		const inPath = recordPath(incoming as Hairpin);
		expect(inPath.moves).toHaveLength(2);
		expect(inPath.arcs).toBe(0);
		const inHeight =
			(incoming?.bounds.bottom ?? 0) - (incoming?.bounds.top ?? 0);
		const inLeftGap = Math.abs(
			(inPath.moves[1]?.[1] ?? 0) - (inPath.lines[0]?.[1] ?? 0),
		);
		expect(inLeftGap).toBeCloseTo(inHeight * HAIRPIN_BREAK_OPEN_RATIO, 5);
	});

	it.each([
		['crescendo', true],
		['diminuendo', false],
	] as const)(
		'draws full-width open middle pieces for a 3-system %s',
		(_, crescendo) => {
			const lead = {} as Note;
			const mid1 = {} as Note;
			const mid2 = {} as Note;
			const end = {} as Note;
			const s0 = noteOn(0, 0);
			const m1 = noteOn(0, 150);
			const m2 = noteOn(200, 150);
			const s2 = noteOn(0, 300);
			const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
			const hairpins = builder.buildWedges(
				[
					marker(lead, 'start', false, { crescendo, niente: true }),
					marker(end, 'stop', false, { crescendo, niente: true }),
				],
				new Map([
					[lead, s0],
					[mid1, m1],
					[mid2, m2],
					[end, s2],
				]),
			);
			expect(hairpins).toHaveLength(3);
			const [first, middle, last] = hairpins;
			expect(middle?.rect.left).toBe(m1.checkStave().getNoteStartX());
			expect(middle?.rect.right).toBe(m2.checkStave().getNoteEndX());
			expect(middle?.startsOnNote).toBe(false);
			expect(middle?.endsOnNote).toBe(false);
			const midPath = recordPath(middle as Hairpin);
			expect(midPath.moves).toHaveLength(2);
			expect(midPath.arcs).toBe(0);
			const midHeight =
				(middle?.bounds.bottom ?? 0) - (middle?.bounds.top ?? 0);
			const midOpenGap = Math.abs(
				(midPath.moves[1]?.[1] ?? 0) - (midPath.lines[0]?.[1] ?? 0),
			);
			expect(midOpenGap).toBeCloseTo(midHeight * HAIRPIN_BREAK_OPEN_RATIO, 5);
			expect(first?.isWrapped).toBe(true);
			expect(last?.isWrapped).toBe(true);
		},
	);

	it('emits one middle piece per intermediate system on a 4-system hairpin and ignores other staves', () => {
		const part1 = { id: 'P1' };
		const part2 = { id: 'P2' };
		const noteRef = (part: { id: string }, staff: number) =>
			({ measure: { part }, staff }) as unknown as Note;
		const startLead = noteRef(part1, 1);
		const sys1Staff1 = noteRef(part1, 1);
		const sys1Staff2 = noteRef(part1, 2);
		const sys2Staff1 = noteRef(part1, 1);
		const sys2OtherPart = noteRef(part2, 1);
		const endLead = noteRef(part1, 1);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const hairpins = builder.buildWedges(
			[
				marker(startLead, 'start', false, { crescendo: true }),
				marker(endLead, 'stop', false, { crescendo: true }),
			],
			new Map([
				[startLead, noteOn(0, 0)],
				[sys1Staff1, noteOn(0, 150)],
				[sys1Staff2, noteOn(0, 220)],
				[sys2Staff1, noteOn(0, 350)],
				[sys2OtherPart, noteOn(0, 420)],
				[endLead, noteOn(0, 550)],
			]),
		);
		expect(hairpins).toHaveLength(4);
		expect(hairpins.map((h) => h.stave.getY())).toEqual([0, 150, 350, 550]);
	});
});

describe('SpannerBuilder cross-staff slurs vs system wraps', () => {
	const parser = new DefaultScoreParser();
	const parseSlurredPair = async (): Promise<Chord[]> => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <staves>2</staves>
      </attributes>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff>
        <notations><slur type="start" number="1"/></notations>
      </note>
      <note>
        <pitch><step>B</step><octave>2</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type><staff>2</staff>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`;
		const doc = await parser.parse(xml);
		const measure = doc.score.parts[0]?.measures[0];
		if (!measure) {
			throw new Error('missing measure');
		}
		return measure.chords;
	};

	const placedNote = (key: string, x: number, y: number) => {
		const stave = new Stave(0, y, 250);
		const note = new StaveNote({
			keys: [key],
			duration: 'q',
			stemDirection: 1,
		}).setStave(stave);
		new TickContext().addTickable(note).preFormat().setX(x);
		return note;
	};

	it('keeps a downward cross-staff slur on the same system as one cross-stave curve', async () => {
		const chords = await parseSlurredPair();
		const first = chords[0]?.lead;
		const second = chords[1]?.lead;
		if (!first || !second) {
			throw new Error('missing notes');
		}
		const from = placedNote('a/4', 40, 0);
		const to = placedNote('b/2', 180, 100);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(
			chords,
			new Map([
				[first, from],
				[second, to],
			]),
			{ wraps: () => false },
		);
		expect(slurs).toHaveLength(1);
		expect(slurs[0]?.crossStave).toBe(true);
		expect(slurs[0]?.left).toBeLessThanOrEqual(from.getAbsoluteX());
		expect(slurs[0]?.right).toBeLessThanOrEqual(to.getAbsoluteX() + 20);
	});

	it('splits a genuine system-break slur into two half-curves', async () => {
		const chords = await parseSlurredPair();
		const first = chords[0]?.lead;
		const second = chords[1]?.lead;
		if (!first || !second) {
			throw new Error('missing notes');
		}
		const from = placedNote('a/4', 180, 0);
		const to = placedNote('b/2', 40, 200);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(
			chords,
			new Map([
				[first, from],
				[second, to],
			]),
			{ wraps: () => true },
		);
		expect(slurs).toHaveLength(2);
		expect(slurs.every((s) => !s.crossStave)).toBe(true);
	});
});

describe('SpannerBuilder multi-system slur segments', () => {
	const parser = new DefaultScoreParser();
	const parseMultiMeasure = async (measuresXml: string): Promise<Chord[]> => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">${measuresXml}</part>
</score-partwise>`;
		const doc = await parser.parse(xml);
		return doc.score.parts[0]?.measures.flatMap((m) => m.chords) ?? [];
	};

	const buildStave = (x: number, y: number, width = 220) =>
		new Stave(x, y, width);

	const placeOn = (
		stave: Stave,
		key: string,
		xOffset: number,
		stemDirection: 1 | -1 = -1,
	) => {
		const note = new StaveNote({
			keys: [key],
			duration: 'q',
			stemDirection,
		}).setStave(stave);
		new TickContext().addTickable(note).preFormat().setX(xOffset);
		return note;
	};

	const noopContext = () =>
		({
			save() {},
			restore() {},
			beginPath() {},
			moveTo() {},
			lineTo() {},
			bezierCurveTo() {},
			closePath() {},
			fill() {},
			stroke() {},
			setFillStyle() {},
			setStrokeStyle() {},
			setLineWidth() {},
			setLineDash() {},
			openGroup() {},
			closeGroup() {},
		}) as unknown as RenderContext;

	it('emits outgoing, middle, and incoming segments for a 3-system slur above, clearing intermediate high notes across multiple measures', async () => {
		const chords = await parseMultiMeasure(`
      <measure number="1">
        <attributes><divisions>1</divisions><staves>1</staves></attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="start" number="1" placement="above"/></notations></note>
      </measure>
      <measure number="2">
        <note><pitch><step>A</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      </measure>
      <measure number="3">
        <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      </measure>
      <measure number="4">
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="stop" number="1"/></notations></note>
      </measure>`);
		const s0 = buildStave(0, 0, 220);
		const s1m1 = buildStave(0, 200, 220);
		const s1m2 = buildStave(220, 200, 220);
		const s2 = buildStave(0, 400, 220);
		const n0 = placeOn(s0, 'c/5', 80, -1);
		const n1 = placeOn(s1m1, 'a/5', 100, -1);
		const n2 = placeOn(s1m2, 'e/5', 100, -1);
		const n3 = placeOn(s2, 'c/5', 80, -1);
		const [c0, c1, c2, c3] = chords;
		if (!c0 || !c1 || !c2 || !c3) {
			throw new Error('missing chords');
		}
		const byLead = new Map([
			[c0.lead, n0],
			[c1.lead, n1],
			[c2.lead, n2],
			[c3.lead, n3],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(chords, byLead);
		expect(slurs).toHaveLength(3);
		expect(slurs.every((s) => s.bulgeUp && !s.crossStave)).toBe(true);
		const [outgoing, middle, incoming] = slurs;
		if (!outgoing || !middle || !incoming) {
			throw new Error('missing slur segments');
		}
		expect(outgoing.stave).toBe(s0);
		expect(middle.stave).toBe(s1m1);
		expect(incoming.stave).toBe(s2);
		expect(middle.left).toBe(s1m1.getTieStartX());
		expect(middle.right).toBe(s1m2.getTieEndX());
		expect(middle.top).toBeLessThan(n1.getNoteHeadBounds().yTop);
		expect(middle.curve).toBeInstanceOf(CrispCurve);
		middle.curve.setContext(noopContext()).draw();
		const painted = (middle.curve as CrispCurve).getPaintedCurve();
		expect(painted?.p0.x).toBe(s1m1.getTieStartX());
		expect(painted?.p1.x).toBe(s1m2.getTieEndX());
	});

	it('emits a below-staff middle segment for a 3-system slur below, clearing low notes on the intermediate system', async () => {
		const chords = await parseMultiMeasure(`
      <measure number="1">
        <attributes><divisions>1</divisions><staves>1</staves></attributes>
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="start" number="1" placement="below"/></notations></note>
      </measure>
      <measure number="2">
        <note><pitch><step>A</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      </measure>
      <measure number="3">
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="stop" number="1"/></notations></note>
      </measure>`);
		const s0 = buildStave(0, 0, 220);
		const s1 = buildStave(0, 200, 220);
		const s2 = buildStave(0, 400, 220);
		const n0 = placeOn(s0, 'g/4', 80, 1);
		const n1 = placeOn(s1, 'a/3', 100, 1);
		const n2 = placeOn(s2, 'g/4', 80, 1);
		const [c0, c1, c2] = chords;
		if (!c0 || !c1 || !c2) {
			throw new Error('missing chords');
		}
		const byLead = new Map([
			[c0.lead, n0],
			[c1.lead, n1],
			[c2.lead, n2],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(chords, byLead);
		expect(slurs).toHaveLength(3);
		expect(slurs.every((s) => !s.bulgeUp)).toBe(true);
		const middle = slurs[1];
		expect(middle?.stave).toBe(s1);
		expect(middle?.bottom).toBeGreaterThan(n1.getNoteHeadBounds().yBottom);
	});

	it('emits one middle segment per intermediate system on a 4-system slur and ignores other staves on intermediate systems', async () => {
		const chords = await parseMultiMeasure(`
      <measure number="1">
        <attributes><divisions>1</divisions><staves>2</staves></attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="start" number="1" placement="above"/></notations></note>
        <note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
      </measure>
      <measure number="2">
        <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
        <note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
      </measure>
      <measure number="3">
        <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
        <note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
      </measure>
      <measure number="4">
        <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="stop" number="1"/></notations></note>
        <note><pitch><step>F</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
      </measure>`);
		const staves = [0, 1, 2, 3].map((sys) => ({
			treble: buildStave(0, sys * 240, 220),
			bass: buildStave(0, sys * 240 + 100, 220),
		}));
		const byLead = new Map<Note, StaveNote>();
		const systemOfNote = new Map<StaveNote, number>();
		chords.forEach((chord, idx) => {
			const sys = Math.floor(idx / 2);
			const isBass = chord.lead.staff === '2';
			const pair = staves[sys];
			if (!pair) {
				throw new Error('missing stave pair');
			}
			const stave = isBass ? pair.bass : pair.treble;
			const note = placeOn(stave, isBass ? 'c/3' : 'c/5', 80, -1);
			byLead.set(chord.lead, note);
			systemOfNote.set(note, sys);
		});
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(chords, byLead, {
			wraps: (a, b) => (systemOfNote.get(b) ?? 0) > (systemOfNote.get(a) ?? 0),
		});
		expect(slurs).toHaveLength(4);
		expect(slurs.map((s) => s.stave)).toEqual(staves.map((s) => s.treble));
	});

	it('clears a shorter nested slur on an intermediate system', async () => {
		const chords = await parseMultiMeasure(`
      <measure number="1">
        <attributes><divisions>1</divisions><staves>1</staves></attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="start" number="1" placement="above"/></notations></note>
      </measure>
      <measure number="2">
        <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="start" number="2" placement="above"/></notations></note>
        <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="stop" number="2"/></notations></note>
      </measure>
      <measure number="3">
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="stop" number="1"/></notations></note>
      </measure>`);
		const s0 = buildStave(0, 0, 220);
		const s1 = buildStave(0, 200, 220);
		const s2 = buildStave(0, 400, 220);
		const [c0, c1, c2, c3] = chords;
		if (!c0 || !c1 || !c2 || !c3) {
			throw new Error('missing chords');
		}
		const byLead = new Map([
			[c0.lead, placeOn(s0, 'c/5', 80, -1)],
			[c1.lead, placeOn(s1, 'd/5', 60, -1)],
			[c2.lead, placeOn(s1, 'e/5', 140, -1)],
			[c3.lead, placeOn(s2, 'c/5', 80, -1)],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(chords, byLead);
		expect(slurs).toHaveLength(4);
		const inner = slurs[0];
		const middle = slurs[2];
		if (!inner || !middle) {
			throw new Error('missing slur segments');
		}
		expect(inner.stave).toBe(s1);
		expect(middle.stave).toBe(s1);
		expect(middle.top).toBeLessThan(inner.top);
	});
});

describe('SpannerBuilder cross-staff beamed slurs', () => {
	const parseSlurredGroup = (
		entries: ReadonlyArray<{
			step: string;
			octave: number;
			staff: number;
			stem: 1 | -1;
		}>,
	) => {
		const notesXml = entries
			.map((entry, idx) => {
				let beam = 'continue';
				let slur = '';
				if (idx === 0) {
					beam = 'begin';
					slur = '<notations><slur type="start" number="1"/></notations>';
				} else if (idx === entries.length - 1) {
					beam = 'end';
					slur = '<notations><slur type="stop" number="1"/></notations>';
				}
				return `<note><pitch><step>${entry.step}</step><octave>${entry.octave}</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>${entry.staff}</staff><beam number="1">${beam}</beam>${slur}</note>`;
			})
			.join('');
		const doc = new MDOMParser().parseFromString(`<?xml version="1.0"?>
			<score-partwise version="4.0">
				<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
				<part id="P1"><measure number="1">
					<attributes><divisions>2</divisions><staves>2</staves></attributes>
					${notesXml}
				</measure></part>
			</score-partwise>`);
		const measure = doc.score.parts[0]?.measures[0];
		if (!measure) {
			throw new Error('missing measure');
		}
		const upper = new Stave(0, 40, 300);
		const lower = new Stave(0, 160, 300);
		const notes = measure.notes;
		const chords = notes.map((lead) => new Chord([lead]));
		const byLead = new Map<Note, StaveNote>();
		const staveNotes: StaveNote[] = [];
		notes.forEach((lead, idx) => {
			const entry = entries[idx];
			if (!entry) {
				return;
			}
			const stave = entry.staff === 1 ? upper : lower;
			const clef = entry.staff === 1 ? 'treble' : 'bass';
			const note = new StaveNote({
				keys: [`${entry.step.toLowerCase()}/${entry.octave}`],
				duration: '8',
				clef,
				stemDirection: entry.stem,
			}).setStave(stave);
			new TickContext()
				.addTickable(note)
				.preFormat()
				.setX(40 + idx * 40);
			byLead.set(lead, note);
			staveNotes.push(note);
		});
		new Beam(staveNotes);
		return { chords, byLead };
	};

	it('places an upper-majority double-stemmed cross-staff beamed slur above', () => {
		const { chords, byLead } = parseSlurredGroup([
			{ step: 'G', octave: 2, staff: 2, stem: 1 },
			{ step: 'E', octave: 4, staff: 1, stem: -1 },
			{ step: 'G', octave: 4, staff: 1, stem: -1 },
			{ step: 'B', octave: 4, staff: 1, stem: -1 },
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(chords, byLead, { wraps: () => false });
		expect(slurs).toHaveLength(1);
		expect(slurs[0]?.crossStave).toBe(true);
		expect(slurs[0]?.bulgeUp).toBe(true);
	});

	it('places a lower-majority double-stemmed cross-staff beamed slur below without wrapping', () => {
		const { chords, byLead } = parseSlurredGroup([
			{ step: 'G', octave: 4, staff: 1, stem: -1 },
			{ step: 'E', octave: 3, staff: 2, stem: 1 },
			{ step: 'C', octave: 3, staff: 2, stem: 1 },
			{ step: 'G', octave: 2, staff: 2, stem: 1 },
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slurs = builder.buildSlurs(chords, byLead, { wraps: () => false });
		expect(slurs).toHaveLength(1);
		expect(slurs[0]?.crossStave).toBe(true);
		expect(slurs[0]?.bulgeUp).toBe(false);
	});

	it('bows equal-count cross-staff beams away from a single-sided beam and above when double-stemmed', () => {
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const singleSidedUp = parseSlurredGroup([
			{ step: 'G', octave: 4, staff: 1, stem: 1 },
			{ step: 'E', octave: 4, staff: 1, stem: 1 },
			{ step: 'C', octave: 3, staff: 2, stem: 1 },
			{ step: 'G', octave: 2, staff: 2, stem: 1 },
		]);
		const [singleSlur] = builder.buildSlurs(
			singleSidedUp.chords,
			singleSidedUp.byLead,
			{ wraps: () => false },
		);
		expect(singleSlur?.bulgeUp).toBe(false);

		const doubleStemmed = parseSlurredGroup([
			{ step: 'G', octave: 4, staff: 1, stem: -1 },
			{ step: 'E', octave: 4, staff: 1, stem: -1 },
			{ step: 'C', octave: 3, staff: 2, stem: 1 },
			{ step: 'G', octave: 2, staff: 2, stem: 1 },
		]);
		const [doubleSlur] = builder.buildSlurs(
			doubleStemmed.chords,
			doubleStemmed.byLead,
			{ wraps: () => false },
		);
		expect(doubleSlur?.bulgeUp).toBe(true);
	});

	it('bows a single-sided outer cross-staff beamed slur away from the beam even with unequal staff counts', () => {
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const outerUp = parseSlurredGroup([
			{ step: 'G', octave: 2, staff: 2, stem: 1 },
			{ step: 'E', octave: 4, staff: 1, stem: 1 },
			{ step: 'G', octave: 4, staff: 1, stem: 1 },
			{ step: 'B', octave: 4, staff: 1, stem: 1 },
		]);
		const [slurBelow] = builder.buildSlurs(outerUp.chords, outerUp.byLead, {
			wraps: () => false,
		});
		expect(slurBelow?.bulgeUp).toBe(false);

		const outerDown = parseSlurredGroup([
			{ step: 'C', octave: 5, staff: 1, stem: -1 },
			{ step: 'G', octave: 3, staff: 2, stem: -1 },
			{ step: 'C', octave: 3, staff: 2, stem: -1 },
			{ step: 'E', octave: 3, staff: 2, stem: -1 },
		]);
		const [slurAbove] = builder.buildSlurs(outerDown.chords, outerDown.byLead, {
			wraps: () => false,
		});
		expect(slurAbove?.bulgeUp).toBe(true);
	});
});

function recordPath(hairpin: Hairpin) {
	const moves: [number, number][] = [];
	const lines: [number, number][] = [];
	let arcs = 0;
	const ctx = {
		save() {},
		restore() {},
		setLineWidth() {},
		setLineDash() {},
		beginPath() {},
		moveTo(x: number, y: number) {
			moves.push([x, y]);
		},
		lineTo(x: number, y: number) {
			lines.push([x, y]);
		},
		arc() {
			arcs += 1;
		},
		stroke() {},
	} as unknown as RenderContext;
	hairpin.setContext(ctx).draw();
	return { moves, lines, arcs };
}

describe('SpannerBuilder cross-staff glissandos', () => {
	const noteOn = (stave: Stave, key: string, x: number) => {
		const note = new StaveNote({ keys: [key], duration: 'q' }).setStave(stave);
		new TickContext().addTickable(note).preFormat().setX(x);
		return note;
	};

	it('pairs cross-staff glissandos across staves even when chords arrive in staff order and draws full diagonals', () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff>
        <notations><glissando type="start" line-type="solid" number="1"/></notations>
      </note>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type><staff>2</staff>
        <notations><glissando type="stop" number="1"/></notations>
      </note>
      <note>
        <pitch><step>D</step><octave>3</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type><staff>2</staff>
        <notations><glissando type="start" line-type="solid" number="1"/></notations>
      </note>
      <note>
        <pitch><step>F</step><octave>5</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff>
        <notations><glissando type="stop" number="1"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const measure = doc.score.getPart('P1')?.getMeasure('1');
		if (!measure) {
			throw new Error('expected measure 1');
		}
		const [e5, c3, d3, f5] = measure.voices[0]?.chords ?? [];
		if (!e5 || !c3 || !d3 || !f5) {
			throw new Error('expected four chords');
		}
		const upper = new Stave(0, 0, 300);
		const lower = new Stave(0, 140, 300);
		const byLead = new Map<Note, StaveNote>([
			[e5.lead, noteOn(upper, 'e/5', 20)],
			[c3.lead, noteOn(lower, 'c/3', 70)],
			[d3.lead, noteOn(lower, 'd/3', 120)],
			[f5.lead, noteOn(upper, 'f/5', 170)],
		]);
		// Pass chords in staff order (staff 1 then staff 2), matching DrawPass.
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const lines = builder.buildGlissandos([e5, f5, c3, d3], byLead, {
			wraps: () => false,
		});
		expect(lines).toHaveLength(2);
		expect(lines.every((line) => line instanceof NotationSlide)).toBe(true);

		const strokeOf = (slide: NotationSlide) => {
			const moves: [number, number][] = [];
			const segs: [number, number][] = [];
			const ctx = {
				save() {},
				restore() {},
				setLineDash() {},
				beginPath() {},
				moveTo(x: number, y: number) {
					moves.push([x, y]);
				},
				lineTo(x: number, y: number) {
					segs.push([x, y]);
				},
				stroke() {},
			} as unknown as RenderContext;
			slide.setContext(ctx).draw();
			const start = moves[0];
			const end = segs[0];
			if (!start || !end) {
				throw new Error('expected slide stroke');
			}
			return { start, end };
		};

		const down = strokeOf(lines[0] as NotationSlide);
		const up = strokeOf(lines[1] as NotationSlide);
		expect(down.end[1] - down.start[1]).toBeGreaterThan(100);
		expect(up.start[1] - up.end[1]).toBeGreaterThan(100);
	});

	it('stops a glissando before an accidental and tilts same-letter pitches toward the alteration', () => {
		const doc = new MDOMParser().parseFromString(`<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note>
        <pitch><step>F</step><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>half</type>
        <notations><glissando type="start" line-type="solid" number="1"/></notations>
      </note>
      <note>
        <pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>half</type>
        <accidental>sharp</accidental>
        <notations><glissando type="stop" number="1"/></notations>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>half</type>
        <notations><glissando type="start" line-type="solid" number="1"/></notations>
      </note>
      <note>
        <pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>half</type>
        <accidental>flat</accidental>
        <notations><glissando type="stop" number="1"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const measure = doc.score.getPart('P1')?.getMeasure('1');
		if (!measure) {
			throw new Error('expected measure 1');
		}
		const [f4, fSharp4, b4, bFlat4] = measure.voices[0]?.chords ?? [];
		if (!f4 || !fSharp4 || !b4 || !bFlat4) {
			throw new Error('expected four chords');
		}
		const stave = new Stave(0, 0, 400);
		const makeNote = (key: string, x: number, acc?: string) => {
			const note = new StaveNote({ keys: [key], duration: 'h' }).setStave(
				stave,
			);
			if (acc) {
				note.addModifier(new Accidental(acc), 0);
			}
			new TickContext().addTickable(note).preFormat().setX(x);
			return note;
		};
		const fSharpNote = makeNote('f#/4', 120, '#');
		const bFlatNote = makeNote('bb/4', 320, 'b');
		const byLead = new Map<Note, StaveNote>([
			[f4.lead, makeNote('f/4', 20)],
			[fSharp4.lead, fSharpNote],
			[b4.lead, makeNote('b/4', 220)],
			[bFlat4.lead, bFlatNote],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const lines = builder.buildGlissandos([f4, fSharp4, b4, bFlat4], byLead);
		expect(lines).toHaveLength(2);

		const strokeOf = (slide: NotationSlide) => {
			const moves: [number, number][] = [];
			const segs: [number, number][] = [];
			const ctx = {
				save() {},
				restore() {},
				setLineDash() {},
				beginPath() {},
				moveTo(x: number, y: number) {
					moves.push([x, y]);
				},
				lineTo(x: number, y: number) {
					segs.push([x, y]);
				},
				stroke() {},
			} as unknown as RenderContext;
			slide.setContext(ctx).draw();
			const start = moves[0];
			const end = segs[0];
			if (!start || !end) {
				throw new Error('expected slide stroke');
			}
			return { start, end };
		};

		const rising = strokeOf(lines[0] as NotationSlide);
		const falling = strokeOf(lines[1] as NotationSlide);
		// Canvas Y coordinates increase downward.
		expect(rising.end[1]).toBeLessThan(rising.start[1]);
		expect(falling.end[1]).toBeGreaterThan(falling.start[1]);

		const sharp = fSharpNote.getModifiers()[0];
		const flat = bFlatNote.getModifiers()[0];
		if (!sharp || !flat) {
			throw new Error('expected accidentals');
		}
		const sharpLeft =
			fSharpNote.getModifierStartXY(Modifier.Position.LEFT, 0).x +
			sharp.getXShift() -
			sharp.getWidth();
		const flatLeft =
			bFlatNote.getModifierStartXY(Modifier.Position.LEFT, 0).x +
			flat.getXShift() -
			flat.getWidth();
		expect(rising.end[0]).toBeLessThan(sharpLeft);
		expect(falling.end[0]).toBeLessThan(flatLeft);
	});

	it('trims glissandos along the center-to-center ray with rounded 1.5px stroke', () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><glissando type="start" line-type="solid" number="1"/></notations>
      </note>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><glissando type="stop" line-type="solid" number="1"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const [c4, g4] =
			doc.score.getPart('P1')?.getMeasure('1')?.voices[0]?.chords ?? [];
		if (!c4 || !g4) {
			throw new Error('expected two chords');
		}
		const stave = new Stave(10, 40, 260);
		const n1 = new StaveNote({ keys: ['c/4'], duration: 'h' }).setStave(stave);
		const n2 = new StaveNote({ keys: ['g/4'], duration: 'h' }).setStave(stave);
		new TickContext().addTickable(n1).preFormat().setX(30);
		new TickContext().addTickable(n2).preFormat().setX(150);
		const byLead = new Map<Note, StaveNote>([
			[c4.lead, n1],
			[g4.lead, n2],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const [slide] = builder.buildGlissandos([c4, g4], byLead);
		let lineWidth = 0;
		const canvas = { lineCap: 'butt' };
		let start: [number, number] = [0, 0];
		let end: [number, number] = [0, 0];
		const ctx = {
			context2D: canvas,
			save() {},
			restore() {},
			setLineWidth(w: number) {
				lineWidth = w;
			},
			setLineDash() {},
			beginPath() {},
			moveTo(x: number, y: number) {
				start = [x, y];
			},
			lineTo(x: number, y: number) {
				end = [x, y];
			},
			stroke() {},
		} as unknown as RenderContext;
		slide?.setContext(ctx).draw();
		expect(lineWidth).toBe(1.5);
		expect(canvas.lineCap).toBe('round');
		const cx1 = n1.getAbsoluteX() + n1.getGlyphWidth() / 2;
		const cx2 = n2.getAbsoluteX() + n2.getGlyphWidth() / 2;
		const cy1 = n1.getModifierStartXY(Modifier.Position.RIGHT, 0).y;
		const cy2 = n2.getModifierStartXY(Modifier.Position.LEFT, 0).y;
		const drawnSlope = (end[1] - start[1]) / (end[0] - start[0]);
		const raySlope = (cy2 - cy1) / (cx2 - cx1);
		expect(drawnSlope).toBeCloseTo(raySlope, 5);
	});

	it('pairs non-lead chord slides on tab staves and applies line-type dash', () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <clef><sign>TAB</sign><line>5</line></clef>
        <staff-details><staff-lines>6</staff-lines></staff-details>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><technical><string>3</string><fret>5</fret></technical></notations>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations>
          <technical><string>2</string><fret>5</fret></technical>
          <slide number="1" type="start" line-type="dashed"/>
        </notations>
      </note>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><technical><string>3</string><fret>5</fret></technical></notations>
      </note>
      <note>
        <chord/>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations>
          <technical><string>2</string><fret>8</fret></technical>
          <slide number="1" type="stop"/>
        </notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const [first, second] =
			doc.score.getPart('P1')?.getMeasure('1')?.voices[0]?.chords ?? [];
		if (!first || !second) {
			throw new Error('expected two tab chords');
		}
		const stave = new TabStave(10, 40, 260);
		const makeTab = (fret2: number, x: number) => {
			const note = new TabNote({
				positions: [
					{ str: 3, fret: 5 },
					{ str: 2, fret: fret2 },
				],
				duration: 'h',
			}).setStave(stave);
			new TickContext().addTickable(note).preFormat().setX(x);
			return note;
		};
		const byTabLead = new Map<Note, TabNote>([
			[first.lead, makeTab(5, 30)],
			[second.lead, makeTab(8, 150)],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slides = builder.buildSlides([first, second], byTabLead, {
			showText: false,
		});
		expect(slides).toHaveLength(1);
		const dashes: number[][] = [];
		const ctx = {
			save() {},
			restore() {},
			clearRect() {},
			setLineDash(d: number[]) {
				dashes.push(d);
			},
			setFont() {},
			measureText: () => ({ width: 20 }),
			fillText() {},
			beginPath() {},
			moveTo() {},
			lineTo() {},
			stroke() {},
		} as unknown as RenderContext;
		slides[0]?.setContext(ctx).draw();
		expect(dashes).toContainEqual([5, 5]);
	});

	it('draws wavy lines for line-type="wavy" and omits inner text labels on glissandos and slides', () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><glissando type="start" line-type="wavy" number="1">gliss.</glissando></notations>
      </note>
      <note>
        <pitch><step>F</step><octave>5</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><glissando type="stop" line-type="wavy" number="1"/></notations>
      </note>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><slide type="start" line-type="solid" number="1">text</slide></notations>
      </note>
      <note>
        <pitch><step>F</step><octave>5</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><slide type="stop" line-type="solid" number="1"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const chords =
			doc.score.getPart('P1')?.getMeasure('1')?.voices[0]?.chords ?? [];
		expect(chords).toHaveLength(4);
		const stave = new Stave(10, 40, 320);
		const byLead = new Map<Note, StaveNote>();
		chords.forEach((chord, idx) => {
			const key = idx % 2 === 0 ? 'g/4' : 'f/5';
			const note = new StaveNote({ keys: [key], duration: 'q' }).setStave(
				stave,
			);
			new TickContext()
				.addTickable(note)
				.preFormat()
				.setX(30 + idx * 70);
			byLead.set(chord.lead, note);
		});
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const lines = builder.buildGlissandos(chords, byLead);
		expect(lines).toHaveLength(2);

		const drawWith = (slide: NotationSlide) => {
			let curves = 0;
			let segments = 0;
			const texts: string[] = [];
			const ctx = {
				save() {},
				restore() {},
				setLineWidth() {},
				setLineDash() {},
				setFont() {},
				beginPath() {},
				moveTo() {},
				lineTo() {
					segments += 1;
				},
				quadraticCurveTo() {
					curves += 1;
				},
				fillText(text: string) {
					texts.push(text);
				},
				stroke() {},
			} as unknown as RenderContext;
			slide.setContext(ctx).draw();
			return { curves, segments, texts };
		};

		const wavy = drawWith(lines[0] as NotationSlide);
		expect(wavy.curves).toBeGreaterThan(1);
		expect(wavy.segments).toBe(0);
		expect(wavy.texts).toEqual([]);

		const slide = drawWith(lines[1] as NotationSlide);
		expect(slide.curves).toBe(0);
		expect(slide.segments).toBe(1);
		expect(slide.texts).toEqual([]);
	});

	it('omits inner glissando text labels on wide and across-barline glissandos', async () => {
		const { renderedScore } = await import('./render-harness');
		const { stage: tight } = await renderedScore(
			'engraving/guitar-techniques.musicxml',
		);
		const tightTexts = [...(tight.engravings.at(-1)?.ops ?? [])]
			.filter(
				(op) => op.element?.kind === 'glissando' && op.call.kind === 'fillText',
			)
			.map((op) => (op.call as { text: string }).text);
		expect(tightTexts).toEqual([]);

		const { stage: wide } = await renderedScore(
			'engraving/keyboard-dynamics-glissando.musicxml',
		);
		const wideTexts = [...(wide.engravings.at(-1)?.ops ?? [])]
			.filter(
				(op) => op.element?.kind === 'glissando' && op.call.kind === 'fillText',
			)
			.map((op) => (op.call as { text: string }).text);
		expect(wideTexts).toEqual([]);
	});

	it('splits notation glissandos and slides across system breaks in both directions while keeping same-system controls intact', () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><glissando type="start" line-type="solid" number="1"/></notations>
      </note>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><slide type="start" line-type="solid" number="2"/></notations>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>A</step><octave>5</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations>
          <glissando type="stop" line-type="solid" number="1"/>
          <glissando type="start" line-type="solid" number="3"/>
        </notations>
      </note>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><slide type="stop" line-type="solid" number="2"/></notations>
      </note>
    </measure>
    <measure number="3">
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations><glissando type="stop" line-type="solid" number="3"/></notations>
      </note>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><glissando type="start" line-type="solid" number="4"/></notations>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><glissando type="stop" line-type="solid" number="4"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const part = doc.score.getPart('P1');
		const m1 = part?.getMeasure('1')?.voices[0]?.chords ?? [];
		const m2 = part?.getMeasure('2')?.voices[0]?.chords ?? [];
		const m3 = part?.getMeasure('3')?.voices[0]?.chords ?? [];
		const [c4Start, e4Start] = m1;
		const [a5StopAndStart, g4Stop] = m2;
		const [c4Stop, ctrlFrom, ctrlTo] = m3;
		if (
			!c4Start ||
			!e4Start ||
			!a5StopAndStart ||
			!g4Stop ||
			!c4Stop ||
			!ctrlFrom ||
			!ctrlTo
		) {
			throw new Error('expected chords across three measures');
		}
		const sys1 = new Stave(10, 40, 300);
		const sys2 = new Stave(10, 180, 300);
		const sys3 = new Stave(10, 320, 300);
		const makeNote = (stave: Stave, key: string, x: number) => {
			const note = new StaveNote({ keys: [key], duration: 'h' }).setStave(
				stave,
			);
			new TickContext().addTickable(note).preFormat().setX(x);
			return note;
		};
		const byLead = new Map<Note, StaveNote>([
			[c4Start.lead, makeNote(sys1, 'c/4', 180)],
			[e4Start.lead, makeNote(sys1, 'e/4', 220)],
			[a5StopAndStart.lead, makeNote(sys2, 'a/5', 70)],
			[g4Stop.lead, makeNote(sys2, 'g/4', 160)],
			[c4Stop.lead, makeNote(sys3, 'c/4', 90)],
			[ctrlFrom.lead, makeNote(sys3, 'e/4', 150)],
			[ctrlTo.lead, makeNote(sys3, 'b/4', 240)],
		]);
		const systemOf = new Map<Stave, number>([
			[sys1, 0],
			[sys2, 1],
			[sys3, 2],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const lines = builder.buildGlissandos(
			[c4Start, e4Start, a5StopAndStart, g4Stop, c4Stop, ctrlFrom, ctrlTo],
			byLead,
			{
				wraps: (from, to) =>
					(systemOf.get(to.checkStave()) ?? 0) >
					(systemOf.get(from.checkStave()) ?? 0),
			},
		);
		expect(lines).toHaveLength(7);

		const strokeOf = (slide: NotationSlide) => {
			const moves: [number, number][] = [];
			const segs: [number, number][] = [];
			const ctx = {
				save() {},
				restore() {},
				setLineWidth() {},
				setLineDash() {},
				beginPath() {},
				moveTo(x: number, y: number) {
					moves.push([x, y]);
				},
				lineTo(x: number, y: number) {
					segs.push([x, y]);
				},
				stroke() {},
			} as unknown as RenderContext;
			slide.setContext(ctx).draw();
			const start = moves[0];
			const end = segs[0];
			if (!start || !end) {
				throw new Error('expected wrapped slide stroke');
			}
			return { start, end };
		};

		const upOut = strokeOf(lines[0] as NotationSlide);
		const upIn = strokeOf(lines[1] as NotationSlide);
		expect(upOut.end[0]).toBeGreaterThan(upOut.start[0]);
		expect(upIn.end[0]).toBeGreaterThan(upIn.start[0]);
		expect(upOut.end[1]).toBeLessThan(upOut.start[1]);
		expect(upIn.end[1]).toBeLessThan(upIn.start[1]);
		expect(upOut.end[1] - sys1.getYForLine(0)).toBeCloseTo(
			upIn.start[1] - sys2.getYForLine(0),
			5,
		);

		const slideOut = strokeOf(lines[2] as NotationSlide);
		const slideIn = strokeOf(lines[3] as NotationSlide);
		expect(slideOut.end[1]).toBeLessThan(slideOut.start[1]);
		expect(slideIn.end[1]).toBeLessThan(slideIn.start[1]);

		const downOut = strokeOf(lines[4] as NotationSlide);
		const downIn = strokeOf(lines[5] as NotationSlide);
		expect(downOut.end[0]).toBeGreaterThan(downOut.start[0]);
		expect(downIn.end[0]).toBeGreaterThan(downIn.start[0]);
		expect(downOut.end[1]).toBeGreaterThan(downOut.start[1]);
		expect(downIn.end[1]).toBeGreaterThan(downIn.start[1]);
		expect(downOut.end[1] - sys2.getYForLine(0)).toBeCloseTo(
			downIn.start[1] - sys3.getYForLine(0),
			5,
		);

		const control = strokeOf(lines[6] as NotationSlide);
		expect(control.end[0]).toBeGreaterThan(control.start[0]);
		expect(control.end[1]).toBeLessThan(control.start[1]);
	});

	it('splits tab slides across system breaks up and down while keeping same-system slides single', () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <clef><sign>TAB</sign><line>5</line></clef>
        <staff-details><staff-lines>6</staff-lines></staff-details>
      </attributes>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations>
          <technical><string>3</string><fret>9</fret></technical>
          <slide number="1" type="start" line-type="solid"/>
        </notations>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <notations>
          <technical><string>3</string><fret>12</fret></technical>
          <slide number="1" type="stop" line-type="solid"/>
          <slide number="2" type="start" line-type="solid"/>
        </notations>
      </note>
    </measure>
    <measure number="3">
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations>
          <technical><string>3</string><fret>7</fret></technical>
          <slide number="2" type="stop" line-type="solid"/>
          <slide number="3" type="start" line-type="solid"/>
        </notations>
      </note>
      <note>
        <pitch><step>F</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations>
          <technical><string>3</string><fret>10</fret></technical>
          <slide number="3" type="stop" line-type="solid"/>
        </notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const part = doc.score.getPart('P1');
		const [n1] = part?.getMeasure('1')?.voices[0]?.chords ?? [];
		const [n2] = part?.getMeasure('2')?.voices[0]?.chords ?? [];
		const [n3, n4] = part?.getMeasure('3')?.voices[0]?.chords ?? [];
		if (!n1 || !n2 || !n3 || !n4) {
			throw new Error('expected tab chords');
		}
		const sys1 = new TabStave(10, 40, 300);
		const sys2 = new TabStave(10, 180, 300);
		const sys3 = new TabStave(10, 320, 300);
		const makeTab = (stave: TabStave, fret: number, x: number) => {
			const note = new TabNote({
				positions: [{ str: 3, fret }],
				duration: 'h',
			}).setStave(stave);
			new TickContext().addTickable(note).preFormat().setX(x);
			return note;
		};
		const byTabLead = new Map<Note, TabNote>([
			[n1.lead, makeTab(sys1, 9, 200)],
			[n2.lead, makeTab(sys2, 12, 80)],
			[n3.lead, makeTab(sys3, 7, 80)],
			[n4.lead, makeTab(sys3, 10, 180)],
		]);
		const systemOf = new Map<Stave, number>([
			[sys1, 0],
			[sys2, 1],
			[sys3, 2],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const slides = builder.buildSlides([n1, n2, n3, n4], byTabLead, {
			showText: false,
			wraps: (from, to) =>
				(systemOf.get(to.checkStave()) ?? 0) >
				(systemOf.get(from.checkStave()) ?? 0),
		});
		expect(slides).toHaveLength(5);

		const strokeOf = (line: (typeof slides)[number] | undefined) => {
			if (!line) {
				throw new Error('expected tab slide');
			}
			const moves: [number, number][] = [];
			const segs: [number, number][] = [];
			const ctx = {
				save() {},
				restore() {},
				clearRect() {},
				setLineDash() {},
				setFont() {},
				measureText: () => ({ width: 0 }),
				fillText() {},
				beginPath() {},
				moveTo(x: number, y: number) {
					moves.push([x, y]);
				},
				lineTo(x: number, y: number) {
					segs.push([x, y]);
				},
				stroke() {},
			} as unknown as RenderContext;
			line.setContext(ctx).draw();
			const start = moves[0];
			const end = segs[0];
			if (!start || !end) {
				throw new Error('expected tab slide stroke');
			}
			return { start, end };
		};

		const upOut = strokeOf(slides[0]);
		const upIn = strokeOf(slides[1]);
		expect(upOut.end[0]).toBeGreaterThan(upOut.start[0]);
		expect(upIn.end[0]).toBeGreaterThan(upIn.start[0]);
		expect(upOut.end[1]).toBeLessThan(upOut.start[1]);
		expect(upIn.end[1]).toBeLessThan(upIn.start[1]);

		const downOut = strokeOf(slides[2]);
		const downIn = strokeOf(slides[3]);
		expect(downOut.end[0]).toBeGreaterThan(downOut.start[0]);
		expect(downIn.end[0]).toBeGreaterThan(downIn.start[0]);
		expect(downOut.end[1]).toBeGreaterThan(downOut.start[1]);
		expect(downIn.end[1]).toBeGreaterThan(downIn.start[1]);

		const control = strokeOf(slides[4]);
		expect(control.end[0]).toBeGreaterThan(control.start[0]);
		expect(control.end[1]).toBeLessThan(control.start[1]);
	});
});

describe('SpannerBuilder chord connectors', () => {
	const parseChords = (body: string) => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>6</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${body}
    </measure>
  </part>
</score-partwise>`);
		return doc.score.getPart('P1')?.getMeasure('1')?.voices[0]?.chords ?? [];
	};

	const chordArcs = (marker: string, leadSlur = false, wrap = false) => {
		const body = ['start', 'stop']
			.map((type, i) =>
				(i ? [3, 2, 1] : [3, 1, 2])
					.map((str, j) => {
						const slur =
							leadSlur && j === 0 ? `<slur type="${type}" number="1"/>` : '';
						const technique =
							marker && str === 1
								? `<${marker} type="${type}" number="2"/>`
								: '';
						const fret = 5 + (marker === 'pull-off' ? -i : i);
						return `<note>${j ? '<chord/>' : ''}<pitch><step>C</step><octave>4</octave></pitch>
					<duration>6</duration><type>quarter</type><notations>${slur}
					<technical><string>${str}</string><fret>${fret}</fret>${technique}</technical></notations></note>`;
					})
					.join(''),
			)
			.join('');
		const chords = parseChords(body);
		const tabs = new Map<Note, TabNote>();
		chords.forEach((chord, i) => {
			const positions = chord.notes.map((n) => ({
				str: n.string ?? 1,
				fret: n.fret ?? 0,
			}));
			tabs.set(
				chord.lead,
				new TabNote({ positions, duration: 'q' }).setStave(
					new TabStave(10, wrap ? i * 100 : 0, 360),
				),
			);
		});
		return (
			new SpannerBuilder(new ScoreReader(new DynamicGlyphs()))
				.buildHammerPulls(chords, tabs)
				// biome-ignore lint/complexity/useLiteralKeys: private fields inspected by test
				.map((curve) => [curve['firstIndex'], curve['lastIndex']])
		);
	};

	it('draws a non-lead hammer-on only on the marked string', () => {
		expect(chordArcs('hammer-on')).toEqual([[1, 2]]);
	});

	it('draws a non-lead pull-off only on the marked string', () => {
		expect(chordArcs('pull-off')).toEqual([[1, 2]]);
	});

	it('keeps both halves of a wrapped chord hammer-on on its string', () => {
		expect(chordArcs('hammer-on', false, true)).toEqual([
			[1, 1],
			[2, 2],
		]);
	});

	it('draws a lead slur once per shared string even with a companion hammer-on', () => {
		const shared = [
			[0, 0],
			[1, 2],
			[2, 1],
		];
		expect(chordArcs('')).toEqual([]);
		expect(chordArcs('', true)).toEqual(shared);
		expect(chordArcs('hammer-on', true)).toEqual(shared);
	});

	const mapStaveNotes = (chords: ReturnType<typeof parseChords>) => {
		const stave = new Stave(10, 40, 360);
		const byLead = new Map<Note, StaveNote>();
		chords.forEach((chord, idx) => {
			const note = new StaveNote({ keys: ['a/4'], duration: 'q' }).setStave(
				stave,
			);
			new TickContext()
				.addTickable(note)
				.preFormat()
				.setX(20 + idx * 70);
			byLead.set(chord.lead, note);
		});
		return byLead;
	};

	it('suppresses ties, wavy-lines, glissandos, slides, tremolos, hammer-ons and pull-offs starting from print-object="no" while keeping those ending on one, and keeps slurs unless both ends are hidden', () => {
		new ProbeTextCanvas(new FakePaintProbe()).install();
		const pairXml = (startMark: string, stopMark: string) => `
      <note print-object="no">
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type>
        <notations>${startMark}</notations>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type>
        <notations>${stopMark}</notations>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type>
        <notations>${startMark}</notations>
      </note>
      <note print-object="no">
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type>
        <notations>${stopMark}</notations>
      </note>`;

		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));

		const slurChords = parseChords(
			pairXml(
				'<slur number="1" type="start"/>',
				'<slur number="1" type="stop"/>',
			),
		);
		expect(
			builder.buildSlurs(slurChords, mapStaveNotes(slurChords)),
		).toHaveLength(2);

		const tieChords = parseChords(
			pairXml('<tied type="start"/>', '<tied type="stop"/>'),
		);
		expect(builder.buildTies(tieChords, mapStaveNotes(tieChords))).toHaveLength(
			1,
		);

		const wavyChords = parseChords(
			pairXml(
				'<ornaments><trill-mark/><wavy-line number="1" type="start"/></ornaments>',
				'<ornaments><wavy-line number="1" type="stop"/></ornaments>',
			),
		);
		expect(
			builder.buildWavyLines(wavyChords, mapStaveNotes(wavyChords)),
		).toHaveLength(1);

		const glissChords = parseChords(
			pairXml(
				'<glissando number="1" type="start"/>',
				'<glissando number="1" type="stop"/>',
			),
		);
		expect(
			builder.buildGlissandos(glissChords, mapStaveNotes(glissChords)),
		).toHaveLength(1);

		const slideChords = parseChords(
			pairXml(
				'<slide number="1" type="start"/>',
				'<slide number="1" type="stop"/>',
			),
		);
		expect(
			builder.buildGlissandos(slideChords, mapStaveNotes(slideChords)),
		).toHaveLength(1);

		const tremChords = parseChords(
			pairXml(
				'<ornaments><tremolo type="start">2</tremolo></ornaments>',
				'<ornaments><tremolo type="stop">2</tremolo></ornaments>',
			),
		);
		expect(
			builder.buildTremolos(tremChords, mapStaveNotes(tremChords)),
		).toHaveLength(1);

		const hammerChords = parseChords(
			pairXml(
				'<technical><hammer-on number="1" type="start">H</hammer-on></technical>',
				'<technical><hammer-on number="1" type="stop"/></technical>',
			),
		);
		expect(
			builder.buildSlurs(hammerChords, mapStaveNotes(hammerChords)),
		).toHaveLength(1);

		const pullChords = parseChords(
			pairXml(
				'<technical><pull-off number="1" type="start">P</pull-off></technical>',
				'<technical><pull-off number="1" type="stop"/></technical>',
			),
		);
		expect(
			builder.buildSlurs(pullChords, mapStaveNotes(pullChords)),
		).toHaveLength(1);

		const tabStave = new TabStave(10, 40, 360);
		const mapTabNotes = (chords: ReturnType<typeof parseChords>) => {
			const byTabLead = new Map<Note, TabNote>();
			chords.forEach((chord, idx) => {
				const tab = new TabNote({
					positions: [{ str: 1, fret: 5 + idx }],
					duration: 'q',
				}).setStave(tabStave);
				new TickContext()
					.addTickable(tab)
					.preFormat()
					.setX(20 + idx * 70);
				byTabLead.set(chord.lead, tab);
			});
			return byTabLead;
		};
		expect(
			builder.buildSlides(slideChords, mapTabNotes(slideChords), {
				showText: false,
			}),
		).toHaveLength(1);
		expect(
			builder.buildHammerPulls(hammerChords, mapTabNotes(hammerChords)),
		).toHaveLength(1);
	});

	it('draws slurs with one hidden end across orientations and system breaks, skips slurs hidden at both ends, and leaves visible slurs unchanged', () => {
		new ProbeTextCanvas(new FakePaintProbe()).install();
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));

		const bothHidden = parseChords(`
      <note print-object="no">
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type><stem>up</stem>
        <notations><slur number="1" type="start"/></notations>
      </note>
      <note print-object="no">
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type><stem>up</stem>
        <notations><slur number="1" type="stop"/></notations>
      </note>`);
		expect(
			builder.buildSlurs(bothHidden, mapStaveNotes(bothHidden)),
		).toHaveLength(0);

		const mapOriented = (
			chords: ReturnType<typeof parseChords>,
			stemDirection: 1 | -1,
		) => {
			const stave = new Stave(10, 40, 360);
			const byLead = new Map<Note, StaveNote>();
			chords.forEach((chord, idx) => {
				const note = new StaveNote({
					keys: ['a/4'],
					duration: 'q',
					stemDirection,
				}).setStave(stave);
				new TickContext()
					.addTickable(note)
					.preFormat()
					.setX(20 + idx * 70);
				byLead.set(chord.lead, note);
			});
			return byLead;
		};

		const pairBounds = (stem: 'up' | 'down', dir: 1 | -1, hidden: boolean) => {
			const chords = parseChords(`
        <note${hidden ? ' print-object="no"' : ''}>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>6</duration><voice>1</voice><type>quarter</type><stem>${stem}</stem>
          <notations><slur number="1" type="start"/></notations>
        </note>
        <note>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>6</duration><voice>1</voice><type>quarter</type><stem>${stem}</stem>
          <notations><slur number="1" type="stop"/></notations>
        </note>`);
			return builder
				.buildSlurs(chords, mapOriented(chords, dir))
				.map((s) => ({ top: s.top, bottom: s.bottom }));
		};

		expect(pairBounds('up', 1, true)).toEqual(pairBounds('up', 1, false));
		expect(pairBounds('down', -1, true)).toEqual(pairBounds('down', -1, false));
		expect(pairBounds('up', 1, true)).toHaveLength(1);
		expect(pairBounds('down', -1, true)).toHaveLength(1);

		const crossMeasureDoc =
			new MDOMParser().parseFromString(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note print-object="no">
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>16</duration><voice>1</voice><type>whole</type>
        <notations><slur number="1" type="start"/></notations>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>16</duration><voice>1</voice><type>whole</type>
        <notations><slur number="1" type="stop"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const crossChords = (
			crossMeasureDoc.score.getPart('P1')?.measures ?? []
		).flatMap((m) => m.chords);
		expect(crossChords.map((c) => builder.reach(c.lead))).toEqual([1, 1]);
		const stave1 = new Stave(10, 40, 200);
		const stave2 = new Stave(10, 160, 200);
		const byCrossLead = new Map<Note, StaveNote>();
		crossChords.forEach((chord, idx) => {
			const note = new StaveNote({
				keys: ['c/4'],
				duration: 'w',
				stemDirection: 1,
			}).setStave(idx === 0 ? stave1 : stave2);
			new TickContext().addTickable(note).preFormat().setX(40);
			byCrossLead.set(chord.lead, note);
		});
		expect(builder.buildSlurs(crossChords, byCrossLead)).toHaveLength(2);
	});

	it('bows a cross-voice opposing-stem slur above when no other voice sounds over its span, and below when one does', () => {
		const parseAllChords = (body: string) => {
			const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">${body}</part>
</score-partwise>`;
			const doc = new MDOMParser().parseFromString(xml);
			return (doc.score.getPart('P1')?.measures ?? []).flatMap((m) =>
				m.voices.flatMap((v) => v.chords),
			);
		};

		// Voice 2 down-stem phrase resolving into voice 1 up-stem (no co-sounding voice in M1)
		const soloChords = parseAllChords(`
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><stem>down</stem><staff>1</staff><notations><slur number="1" type="start"/></notations></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><stem>down</stem><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff><notations><slur number="1" type="stop"/></notations></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>2</voice><type>quarter</type><stem>down</stem><staff>1</staff></note>
    </measure>`);
		const soloStave = new Stave(10, 60, 320);
		const soloByLead = new Map<Note, StaveNote>();
		const soloSpecs = [
			{ keys: ['g/5'], duration: '8', stemDirection: -1, x: 40 },
			{ keys: ['f/5'], duration: '8', stemDirection: -1, x: 90 },
			{ keys: ['d/5'], duration: 'q', stemDirection: 1, x: 160 },
			{ keys: ['f/4'], duration: 'q', stemDirection: -1, x: 160 },
		];
		soloChords.forEach((chord, idx) => {
			const spec = soloSpecs[idx];
			if (!spec) {
				return;
			}
			const sn = new StaveNote({
				keys: spec.keys,
				duration: spec.duration,
				stemDirection: spec.stemDirection,
			}).setStave(soloStave);
			new TickContext().addTickable(sn).preFormat().setX(spec.x);
			soloByLead.set(chord.lead, sn);
		});
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const soloSlurs = builder.buildSlurs(soloChords, soloByLead);
		expect(soloSlurs).toHaveLength(1);
		expect(soloSlurs[0]?.bulgeUp).toBe(true);

		// Voice 2 down-stem note with voice 1 sounding above it during its span, resolving into voice 1 up-stem
		const sharedChords = parseAllChords(`
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><notations><slur number="1" type="start"/></notations></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff><notations><slur number="1" type="stop"/></notations></note>
    </measure>`);
		const sharedStave = new Stave(10, 60, 320);
		const sharedByLead = new Map<Note, StaveNote>();
		const sharedSpecs = [
			{ keys: ['g/5'], duration: 'q', stemDirection: 1, x: 40 },
			{ keys: ['a/5'], duration: 'q', stemDirection: 1, x: 100 },
			{ keys: ['g/4'], duration: 'h', stemDirection: -1, x: 40 },
			{ keys: ['c/4'], duration: 'q', stemDirection: 1, x: 180 },
		];
		sharedChords.forEach((chord, idx) => {
			const spec = sharedSpecs[idx];
			if (!spec) {
				return;
			}
			const sn = new StaveNote({
				keys: spec.keys,
				duration: spec.duration,
				stemDirection: spec.stemDirection,
			}).setStave(sharedStave);
			new TickContext().addTickable(sn).preFormat().setX(spec.x);
			sharedByLead.set(chord.lead, sn);
		});
		const sharedSlurs = builder.buildSlurs(sharedChords, sharedByLead);
		expect(sharedSlurs).toHaveLength(1);
		expect(sharedSlurs[0]?.bulgeUp).toBe(false);
	});
});
