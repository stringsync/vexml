import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('hairpins between dynamics', () => {
	it.each([
		['f > p > pp', ['f', 'p', 'pp'], ['diminuendo', 'diminuendo']],
		['p < f > p', ['p', 'f', 'p'], ['crescendo', 'diminuendo']],
		['f > p < f', ['f', 'p', 'f'], ['diminuendo', 'crescendo']],
	] as const)(
		'clears every dynamic of %s across a barline, below and above the stave',
		async (_, marks, types) => {
			const below = await marksOf(run(marks, types, 'below'));
			const above = await marksOf(run(marks, types, 'above'));
			expect(orderOf(below)).toEqual(ALTERNATING);
			expect(orderOf(above)).toEqual(ALTERNATING);
		},
	);

	it('puts an above-stave vocal hairpin on the line of its dynamics', async () => {
		const { dynamics, hairpins } = await marksOf(
			run(['f', 'p', 'pp'], ['diminuendo', 'diminuendo'], 'above', 'la'),
		);
		expect(mid(hairpins[0])).toBeCloseTo(mid(hairpins[1]), 5);
		// The high G lifts p the furthest, and both hairpins meet it there.
		const p = dynamics[1];
		expect(mid(hairpins[0])).toBeGreaterThan(p?.y ?? Infinity);
		expect(mid(hairpins[0])).toBeLessThan((p?.y ?? 0) + (p?.h ?? 0));
	});

	it.each(['below', 'above'] as const)(
		'lines a hairpin %s the stave up with a dynamic only at its end',
		async (side) => {
			const { dynamics, hairpins } = await marksOf([
				wedge('crescendo', side) + notes('CDEF', 5),
				notes('C', 5) +
					wedge('stop', side) +
					dynamic('f', side) +
					notes('DEF', 5),
			]);
			const [f] = dynamics;
			const [hairpin] = hairpins;
			expect(right(hairpin)).toBeLessThan(left(f));
			expect(mid(hairpin)).toBeGreaterThan(f?.y ?? Infinity);
			expect(mid(hairpin)).toBeLessThan((f?.y ?? 0) + (f?.h ?? 0));
		},
	);

	it.each([
		['crescendo', 'diminuendo'],
		['diminuendo', 'crescendo'],
		['crescendo', 'crescendo'],
		['diminuendo', 'diminuendo'],
	] as const)('separates a %s from the %s it meets', async (first, second) => {
		const sameBar = [
			wedge(first) + notes('CD') + wedge('stop') + wedge(second) + notes('EF'),
			wedge('stop') + notes('GFED'),
		];
		const acrossBarline = [
			wedge(first) + notes('CDEF'),
			wedge('stop') + wedge(second) + notes('GFE') + wedge('stop') + notes('D'),
		];
		const { hairpins: inBar } = await marksOf(sameBar);
		expect(inBar).toHaveLength(2);
		expect(left(inBar[1]) - right(inBar[0])).toBeCloseTo(4, 5);
		expect(mid(inBar[1])).toBeCloseTo(mid(inBar[0]), 5);
		const { hairpins: across } = await marksOf(acrossBarline);
		expect(across).toHaveLength(2);
		expect(left(across[1]) - right(across[0])).toBeCloseTo(4, 5);
		expect(mid(across[1])).toBeCloseTo(mid(across[0]), 5);
	});

	it('draws both hairpins when the next start is written before the stop', async () => {
		const { hairpins } = await marksOf([
			wedge('diminuendo') +
				notes('CD') +
				wedge('diminuendo') +
				wedge('stop') +
				notes('EF'),
			wedge('stop') + notes('GFED'),
		]);
		expect(hairpins).toHaveLength(2);
		expect(right(hairpins[0])).toBeLessThan(left(hairpins[1]));
	});

	it('leaves the two sides of a system break on their own lines', async () => {
		const bars = [
			wedge('diminuendo') + notes('CDEF', 5),
			`<print new-system="yes"/>${notes('G', 5)}${wedge('stop')}${wedge('diminuendo')}${notes('FE', 3)}${wedge('stop')}${notes('D', 5)}`,
		];
		const { hairpins } = await marksOf(bars);
		const [outgoing, incoming, next] = [...hairpins].sort(
			(a, b) => a.y - b.y || a.x - b.x,
		);
		expect(hairpins).toHaveLength(3);
		const { hairpins: alone } = await marksOf([
			wedge('diminuendo') + notes('CDEF', 5),
			`<print new-system="yes"/>${notes('G', 5)}${wedge('stop')}${notes('FED', 5)}`,
		]);
		expect(mid(outgoing)).toBeCloseTo(Math.min(...alone.map(mid)), 5);
		expect(mid(incoming)).toBeCloseTo(mid(next), 5);
		expect(left(next) - right(incoming)).toBeCloseTo(4, 5);
	});
});

type Side = 'below' | 'above';
type Box = { x: number; y: number; w: number; h: number };

const ALTERNATING = ['dynamic', 'hairpin', 'dynamic', 'hairpin', 'dynamic'];

/* The kinds of mark from left to right, with 'overlap' between two that touch. */
const orderOf = (marks: { dynamics: Box[]; hairpins: Box[] }) =>
	[
		...marks.dynamics.map((box) => ({ kind: 'dynamic', box })),
		...marks.hairpins.map((box) => ({ kind: 'hairpin', box })),
	]
		.sort((a, b) => a.box.x - b.box.x)
		.flatMap(({ kind, box }, i, all) => {
			const next = all[i + 1]?.box;
			return next && right(box) >= next.x ? [kind, 'overlap'] : [kind];
		});

const left = (box: Box | undefined) => box?.x ?? Number.NaN;
const right = (box: Box | undefined) => (box ? box.x + box.w : Number.NaN);
const mid = (box: Box | undefined) => (box ? box.y + box.h / 2 : Number.NaN);

const notes = (steps: string, octave = 4, lyric?: string) =>
	[...steps]
		.map(
			(step) =>
				`<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${lyric ? `<lyric><text>${lyric}</text></lyric>` : ''}</note>`,
		)
		.join('');
const direction = (inner: string, side: Side) =>
	`<direction placement="${side}"><direction-type>${inner}</direction-type></direction>`;
const dynamic = (mark: string, side: Side = 'below') =>
	direction(`<dynamics><${mark}/></dynamics>`, side);
const wedge = (type: string, side: Side = 'below') =>
	direction(`<wedge type="${type}"/>`, side);

const run = (
	[first, middle, last]: readonly [string, string, string],
	[into, out]: readonly [string, string],
	side: Side,
	lyric?: string,
) => [
	dynamic(first, side) + wedge(into, side) + notes('CDEF', 5, lyric),
	wedge('stop', side) +
		dynamic(middle, side) +
		wedge(out, side) +
		notes('GFE', 5, lyric) +
		wedge('stop', side) +
		dynamic(last, side) +
		notes('D', 5, lyric),
];

const marksOf = async (bars: readonly string[]) => {
	const attributes =
		'<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
	const { score } = await renderedScore(
		new MDOMParser().parseFromString(
			`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map((bar, i) => `<measure number="${i + 1}">${i === 0 ? attributes : ''}${bar}</measure>`).join('')}</part></score-partwise>`,
		),
	);
	const marks = score.getElements().markings();
	const boxesOf = (kind: string) =>
		marks
			.filter((mark) => mark.getKind() === kind)
			.map((mark) => mark.rect)
			.sort((a, b) => a.x - b.x);
	return { dynamics: boxesOf('dynamic'), hairpins: boxesOf('hairpin') };
};
