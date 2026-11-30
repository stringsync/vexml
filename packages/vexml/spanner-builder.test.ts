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
		// The incoming half closes to its real niente stop on the new system.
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
		// Outgoing crescendo starts closed with its niente circle.
		const outPath = recordPath(outgoing as Hairpin);
		expect(outPath.arcs).toBe(1);
		// Incoming crescendo starts open on the left without a niente circle.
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
		const lines = builder.buildGlissandos([e5, f5, c3, d3], byLead);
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
		// Full vertical span across staves (not clamped to the ~40px horizontal run).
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
		// F4 -> F#4 tilts upward (smaller y); B4 -> Bb4 tilts downward (larger y).
		expect(rising.end[1]).toBeLessThan(rising.start[1]);
		expect(falling.end[1]).toBeGreaterThan(falling.start[1]);

		// Both lines end strictly left of the end note's accidental.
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
		// Slope of the drawn segment matches the true center-to-center ray.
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

	it('draws wavy lines for line-type="wavy" and renders non-empty text labels on glissandos and slides', () => {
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
        <notations><glissando type="start" line-type="wavy" number="1"/></notations>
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

		const labeled = drawWith(lines[1] as NotationSlide);
		expect(labeled.curves).toBe(0);
		expect(labeled.segments).toBe(1);
		expect(labeled.texts).toEqual(['text']);
	});

	it('omits glissando text labels when the line is too short for the text to fit', async () => {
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
		expect(wideTexts).toEqual(['gliss.', 'gliss.']);
	});
});

describe('SpannerBuilder print-object="no" suppression', () => {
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

	it('suppresses slurs, ties, wavy-lines, glissandos, slides, tremolos, hammer-ons and pull-offs starting from print-object="no" while keeping those ending on one', () => {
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

		// Slurs
		const slurChords = parseChords(
			pairXml(
				'<slur number="1" type="start"/>',
				'<slur number="1" type="stop"/>',
			),
		);
		expect(
			builder.buildSlurs(slurChords, mapStaveNotes(slurChords)),
		).toHaveLength(1);

		// Ties
		const tieChords = parseChords(
			pairXml('<tied type="start"/>', '<tied type="stop"/>'),
		);
		expect(builder.buildTies(tieChords, mapStaveNotes(tieChords))).toHaveLength(
			1,
		);

		// Wavy-lines
		const wavyChords = parseChords(
			pairXml(
				'<ornaments><trill-mark/><wavy-line number="1" type="start"/></ornaments>',
				'<ornaments><wavy-line number="1" type="stop"/></ornaments>',
			),
		);
		expect(
			builder.buildWavyLines(wavyChords, mapStaveNotes(wavyChords)),
		).toHaveLength(1);

		// Glissandos
		const glissChords = parseChords(
			pairXml(
				'<glissando number="1" type="start"/>',
				'<glissando number="1" type="stop"/>',
			),
		);
		expect(
			builder.buildGlissandos(glissChords, mapStaveNotes(glissChords)),
		).toHaveLength(1);

		// Notation slides
		const slideChords = parseChords(
			pairXml(
				'<slide number="1" type="start"/>',
				'<slide number="1" type="stop"/>',
			),
		);
		expect(
			builder.buildGlissandos(slideChords, mapStaveNotes(slideChords)),
		).toHaveLength(1);

		// Two-note tremolos
		const tremChords = parseChords(
			pairXml(
				'<ornaments><tremolo type="start">2</tremolo></ornaments>',
				'<ornaments><tremolo type="stop">2</tremolo></ornaments>',
			),
		);
		expect(
			builder.buildTremolos(tremChords, mapStaveNotes(tremChords)),
		).toHaveLength(1);

		// Hammer-ons (notation)
		const hammerChords = parseChords(
			pairXml(
				'<technical><hammer-on number="1" type="start">H</hammer-on></technical>',
				'<technical><hammer-on number="1" type="stop"/></technical>',
			),
		);
		expect(
			builder.buildSlurs(hammerChords, mapStaveNotes(hammerChords)),
		).toHaveLength(1);

		// Pull-offs (notation)
		const pullChords = parseChords(
			pairXml(
				'<technical><pull-off number="1" type="start">P</pull-off></technical>',
				'<technical><pull-off number="1" type="stop"/></technical>',
			),
		);
		expect(
			builder.buildSlurs(pullChords, mapStaveNotes(pullChords)),
		).toHaveLength(1);

		// Tab slides and tab hammer-ons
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
});
