import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { Chord, Note } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { Element, Stave, StaveNote, TickContext } from 'vexflow/core';
import { Appearance } from './appearance';
import { CurveConnectors } from './curve-connectors';
import type { DashedTie } from './dashed-tie';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';
import { TieBuilder } from './tie-builder';

type Head = { key: string; tied?: string[]; unpitched?: boolean };
type Column = { heads: Head[]; stem?: 1 | -1; x?: number };

const SPACE = 10;

// Other suites leave their own canvas behind, which would change the notehead widths here.
beforeEach(() => {
	const metrics = {
		width: SPACE,
		actualBoundingBoxLeft: 0,
		actualBoundingBoxRight: SPACE,
		actualBoundingBoxAscent: SPACE / 2,
		actualBoundingBoxDescent: SPACE / 2,
		fontBoundingBoxAscent: SPACE / 2,
		fontBoundingBoxDescent: SPACE / 2,
	};
	Element.setTextMeasurementCanvas({
		getContext: () => ({ font: '', measureText: () => metrics }),
	} as unknown as HTMLCanvasElement);
});

afterEach(() => {
	Element.setTextMeasurementCanvas(undefined as unknown as HTMLCanvasElement);
});

describe('unpaired ties', () => {
	it('opens a stop no start reaches with a short tie into its note', async () => {
		const [tie, ...rest] = await build([one('e/4', 'stop')]);
		expect(rest).toEqual([]);
		expect(shape(tie)).toBe('in');
		expect(reach(tie)).toBeCloseTo(2 * SPACE);
	});

	it('opens a start no stop answers with a short tie out of its note', async () => {
		const ties = await build([one('e/4', 'start'), one('g/4')]);
		expect(ties.map(shape)).toEqual(['out']);
	});

	it('opens a continue outside any run on both sides', async () => {
		const ties = await build([one('e/4', 'continue')]);
		expect(ties.map(shape)).toEqual(['out', 'in']);
	});

	it('leaves a paired tie, and a continue inside one, as a single tie', async () => {
		const ties = await build([
			one('e/4', 'start'),
			one('e/4', 'continue'),
			one('e/4', 'stop'),
		]);
		expect(ties.map(shape)).toEqual(['joined']);
	});

	it('opens only the second stop after one start, as a second ending does', async () => {
		const ties = await build([
			one('e/4', 'start'),
			one('e/4', 'stop'),
			one('e/4', 'stop'),
		]);
		expect(ties.map(shape)).toEqual(['joined', 'in']);
	});

	it('opens both ends rather than joining two different pitches', async () => {
		const ties = await build([one('c/5', 'start'), one('b/4', 'stop')]);
		expect(ties.map(shape)).toEqual(['out', 'in']);
	});

	it('joins an enharmonic respelling', async () => {
		const ties = await build([one('c#/5', 'start'), one('db/5', 'stop')]);
		expect(ties.map(shape)).toEqual(['joined']);
	});

	it('splits a chord of incoming ties by pitch', async () => {
		const ties = await build([
			{
				heads: ['e/4', 'b/4'].map((key) => ({ key, tied: ['stop'] })),
			},
		]);
		expect(ties.map(shape)).toEqual(['in', 'in']);
		expect(ties.map((tie) => tie.getDirection())).toEqual([1, -1]);
	});

	it('stops short of a close neighbour', async () => {
		const [tie] = await build([
			{ ...one('d/4'), x: 40 },
			{ ...one('e/4', 'stop'), x: 70 },
		]);
		expect(reach(tie)).toBeLessThan(2 * SPACE);
		expect(reach(tie)).toBeGreaterThanOrEqual(SPACE);
	});
});

describe('chord ties sharing a number', () => {
	it('pair the held note by pitch when the rest of the chord moves', async () => {
		const ties = await build([
			{ heads: ['c/4', 'e/4'].map((key) => ({ key, tied: ['start'] })) },
			{ heads: [{ key: 'e/4', tied: ['stop'] }, { key: 'g/4' }] },
		]);
		expect(ties.map(ends)).toEqual([
			['out', 0],
			['joined', 1, 0],
		]);
	});

	it('pair unpitched drums by display step and octave', async () => {
		const drums = (keys: string[], type?: string): Column => ({
			heads: keys.map((key) => ({
				key,
				unpitched: true,
				tied: type && key !== 'a/5' ? [type] : [],
			})),
		});
		const ties = await build([
			drums(['f/4', 'c/5'], 'start'),
			drums(['c/5', 'a/5'], 'stop'),
		]);
		expect(ties.map(ends)).toEqual([
			['out', 0],
			['joined', 1, 0],
		]);
	});
});

describe('ties across a mid-measure signature', () => {
	const pair = (key: string, stem: 1 | -1): Column[] => [
		{ ...one(key, 'start'), stem, x: 40 },
		{ ...one(key, 'stop'), stem, x: 140 },
	];
	const box = (topLine: number, bottomLine: number) =>
		new Rect(
			100,
			new Stave(0, 0, 300).getYForLine(topLine),
			8,
			(bottomLine - topLine) * SPACE,
		);

	it('keep their side and ask for a deeper bow when that clears it', async () => {
		const [tie] = await build(pair('e/5', -1), [box(-1, 2)]);
		expect(tie?.getDirection()).toBe(-1);
		expect(tie?.clearanceIn(-1)?.lift).toBeGreaterThan(0);
	});

	it('take the other side when the usual one needs a much deeper bow', async () => {
		const [tie] = await build(pair('b/4', -1), [box(-0.5, 2)]);
		expect(tie?.getDirection()).toBe(1);
		expect(tie?.clearanceIn(1)).toEqual({ lift: 0, shift: 0 });
	});

	it('keep their usual arc when it already sits clear', async () => {
		const [tie] = await build(pair('f/4', 1), [box(-0.5, 2)]);
		expect(tie?.getDirection()).toBe(1);
		expect(tie?.clearanceIn(1)).toEqual({ lift: 0, shift: 0 });
	});
});

function one(key: string, ...tied: string[]): Column {
	return { heads: [{ key, tied }] };
}

function shape(tie: DashedTie | undefined): 'in' | 'out' | 'joined' {
	const { firstNote, lastNote } = tie?.getNotes() ?? {};
	if (firstNote && lastNote) {
		return 'joined';
	}
	return firstNote ? 'out' : 'in';
}

function ends(tie: DashedTie): (string | number)[] {
	const { firstIndexes = [], lastIndexes = [] } = tie.getNotes();
	return shape(tie) === 'joined'
		? ['joined', ...firstIndexes, ...lastIndexes]
		: [shape(tie), ...firstIndexes];
}

function reach(tie: DashedTie | undefined): number {
	return tie ? tie.getLastX() - tie.getFirstX() : Number.NaN;
}

async function build(
	columns: Column[],
	signatures: Rect[] = [],
): Promise<DashedTie[]> {
	const notes = columns.flatMap(({ heads }) =>
		heads.map(({ key, tied = [], unpitched }, index) => {
			const [name = '', octave] = key.split('/');
			const step = name.charAt(0).toUpperCase();
			const alter = { '#': 1, b: -1 }[name.slice(1)] ?? 0;
			const place = unpitched
				? `<unpitched><display-step>${step}</display-step><display-octave>${octave}</display-octave></unpitched>`
				: `<pitch><step>${step}</step><alter>${alter}</alter><octave>${octave}</octave></pitch>`;
			const marks = tied.map((type) => `<tied type="${type}"/>`).join('');
			return `<note>${index > 0 ? '<chord/>' : ''}${place}<duration>1</duration><voice>1</voice><type>quarter</type><notations>${marks}</notations></note>`;
		}),
	);
	const doc = await new DefaultScoreParser().parse(
		`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>${notes.join('')}</measure></part></score-partwise>`,
	);
	const chords: Chord[] = doc.score.parts[0]?.measures[0]?.chords ?? [];
	const stave = new Stave(0, 0, 600);
	const byLead = new Map<Note, StaveNote>();
	chords.forEach((chord, index) => {
		const column = columns[index];
		if (!column) {
			return;
		}
		const staveNote = new StaveNote({
			keys: column.heads.map((head) => head.key),
			duration: 'q',
			stemDirection: column.stem ?? 1,
		}).setStave(stave);
		new TickContext()
			.addTickable(staveNote)
			.preFormat()
			.setX(column.x ?? 40 + index * 100);
		byLead.set(chord.lead, staveNote);
	});
	const connectors = new CurveConnectors(new ScoreReader(new DynamicGlyphs()));
	return new TieBuilder(connectors, Appearance.NONE).build(chords, byLead, {
		signatures: () => signatures,
	}) as DashedTie[];
}
