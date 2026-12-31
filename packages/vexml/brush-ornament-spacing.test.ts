import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import {
	Accidental,
	CanvasContext,
	Modifier,
	Ornament,
	Stave,
	type StaveNote,
	Voice,
} from 'vexflow/core';
import { AlignedFormatter } from './aligned-formatter';
import { ChordTranslator } from './chord-translator';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FakePaintProbe } from './fake-paint-probe';
import { NotationTranslator } from './notation-translator';
import { PaintContext } from './paint-context';
import { PaintList } from './paint-list';
import { ProbeTextCanvas } from './probe-text-canvas';
import { ScoreReader } from './score-reader';

describe('brush ornament horizontal spacing', () => {
	it('keeps doit and falloff ink boxes clear of the next notehead for both stem directions', () => {
		const { notes } = formatMeasure(`
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><stem>up</stem><notations><articulations><doit/></articulations></notations></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><stem>down</stem></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><stem>down</stem><notations><articulations><falloff/></articulations></notations></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><stem>up</stem></note>
		`);
		const [n0, n1, n2, n3] = notes as [
			StaveNote,
			StaveNote,
			StaveNote,
			StaveNote,
		];
		const doit = brushBox(n0, Modifier.Position.RIGHT);
		const fall = brushBox(n2, Modifier.Position.RIGHT);

		expect(doit.getX() + doit.getW()).toBeLessThan(headBounds(n1).left);
		expect(fall.getX() + fall.getW()).toBeLessThan(headBounds(n3).left);
	});

	it('keeps doit and falloff ink boxes clear of a following note accidental', () => {
		const { notes } = formatMeasure(`
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><doit/></articulations></notations></note>
			<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><type>quarter</type><accidental>sharp</accidental></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><falloff/></articulations></notations></note>
			<note><pitch><step>A</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>quarter</type><accidental>flat</accidental></note>
		`);
		const [n0, n1, n2, n3] = notes as [
			StaveNote,
			StaveNote,
			StaveNote,
			StaveNote,
		];
		const doit = brushBox(n0, Modifier.Position.RIGHT);
		const fall = brushBox(n2, Modifier.Position.RIGHT);

		expect(
			accidentalBox(n1).getX() - (doit.getX() + doit.getW()),
		).toBeGreaterThanOrEqual(4);
		expect(
			accidentalBox(n3).getX() - (fall.getX() + fall.getW()),
		).toBeGreaterThanOrEqual(4);
	});

	it('keeps doit on a stem-up flagged eighth note clear of the next note', () => {
		const { notes } = formatMeasure(`
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><type>eighth</type><stem>up</stem><notations><articulations><doit/></articulations></notations></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>eighth</type><stem>down</stem></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
		`);
		const [n0, n1] = notes as [StaveNote, StaveNote];
		const doit = brushBox(n0, Modifier.Position.RIGHT);

		expect(doit.getX() + doit.getW()).toBeLessThan(headBounds(n1).left);
	});

	it('keeps scoop and plop ink boxes clear of the preceding notehead and bar start', () => {
		const { notes, stave } = formatMeasure(`
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><scoop/></articulations></notations></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><scoop/></articulations></notations></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><plop/></articulations></notations></note>
			<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><type>quarter</type><accidental>sharp</accidental><notations><articulations><plop/></articulations></notations></note>
		`);
		const [n0, n1, n2, n3] = notes as [
			StaveNote,
			StaveNote,
			StaveNote,
			StaveNote,
		];
		const scoop0 = brushBox(n0, Modifier.Position.LEFT);
		const scoop1 = brushBox(n1, Modifier.Position.LEFT);
		const plop2 = brushBox(n2, Modifier.Position.LEFT);
		const plop3 = brushBox(n3, Modifier.Position.LEFT);

		expect(scoop0.getX()).toBeGreaterThan(stave.getNoteStartX());
		expect(scoop1.getX()).toBeGreaterThan(headBounds(n0).right);
		expect(plop2.getX()).toBeGreaterThan(headBounds(n1).right);
		expect(plop3.getX()).toBeGreaterThan(headBounds(n2).right);
		expect(plop3.getX() + plop3.getW()).toBeLessThan(accidentalBox(n3).getX());
	});

	it('leaves a control bar without brush ornaments at its original spacing', () => {
		const controlXml = `
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>
		`;
		const { notes, minWidth } = formatMeasure(controlXml, 120);
		expect(
			notes.map((n) => ({
				left: n.getMetrics().modLeftPx,
				right: n.getMetrics().modRightPx,
			})),
		).toEqual([
			{ left: 0, right: 0 },
			{ left: 0, right: 0 },
			{ left: 0, right: 0 },
			{ left: 0, right: 0 },
		]);
		expect(minWidth).toBeLessThan(80);
	});
});

function formatMeasure(notesXml: string, width?: number) {
	new ProbeTextCanvas(new FakePaintProbe()).install();
	const doc = new MDOMParser().parseFromString(`
		<score-partwise version="4.0">
			<part-list><score-part id="P1"><part-name/></score-part></part-list>
			<part id="P1">
				<measure number="1">
					<attributes>
						<divisions>4</divisions>
						<time><beats>4</beats><beat-type>4</beat-type></time>
						<clef><sign>G</sign><line>2</line></clef>
					</attributes>
					${notesXml}
				</measure>
			</part>
		</score-partwise>
	`);
	const measure = doc.score?.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('expected measure');
	}
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const notations = new NotationTranslator(reader);
	const chords = new ChordTranslator(durations, notations, reader);
	const notes: StaveNote[] = measure.chords.map((chord) =>
		chords.staveNote(chord, 'treble', {}),
	);
	const voice = new Voice({ numBeats: 4, beatValue: 4 })
		.setMode(Voice.Mode.SOFT)
		.addTickables(notes);
	const formatter = new AlignedFormatter().joinVoices([voice]);
	const minWidth = formatter.preCalculateMinTotalWidth([voice]);
	const justifyWidth = width ?? minWidth;
	const stave = new Stave(0, 0, justifyWidth + 60);
	const ctx = new CanvasContext(
		new PaintContext(
			new PaintList(),
			new FakePaintProbe(),
			null,
		) as unknown as CanvasRenderingContext2D,
	);
	for (const note of notes) {
		note.setStave(stave).setContext(ctx);
	}
	formatter.format([voice], justifyWidth);
	for (const note of notes) {
		note.draw();
	}
	return { notes, stave, minWidth };
}

function brushBox(note: StaveNote, position: number) {
	const orn = note
		.getModifiers()
		.find(
			(m): m is Ornament =>
				m instanceof Ornament && m.getPosition() === position,
		);
	if (!orn) {
		throw new Error(`expected ornament at position ${position}`);
	}
	return orn.getBoundingBox();
}

function accidentalBox(note: StaveNote) {
	const acc = note
		.getModifiers()
		.find((m): m is Accidental => m instanceof Accidental);
	if (!acc) {
		throw new Error('expected accidental');
	}
	return acc.getBoundingBox();
}

function headBounds(note: StaveNote) {
	const heads = note.getHeadInk();
	const left = Math.min(...heads.map((b) => b.getX()));
	const right = Math.max(...heads.map((b) => b.getX() + b.getW()));
	return { left, right };
}
