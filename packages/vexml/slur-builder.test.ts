import { describe, expect, it } from 'bun:test';
import type { Note } from '@stringsync/mdom';
import {
	Beam,
	type RenderContext,
	Stave,
	StaveNote,
	TickContext,
} from 'vexflow/core';
import { Appearance } from './appearance';
import { CURVE_TIP } from './crisp-curve';
import { CurveConnectors } from './curve-connectors';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { HeadCurve } from './head-curve';
import { ScoreReader } from './score-reader';
import { SlurBuilder } from './slur-builder';

describe('SlurBuilder cross-staff side', () => {
	it.each([
		['placement="above"', true],
		['orientation="over"', true],
		['placement="below"', false],
		['orientation="under"', false],
	])(
		'draws %s on its stated side in both directions, beamed or not',
		async (attribute, up) => {
			expect({
				ascending: await sidesOf(ASCENDING, attribute),
				ascendingBeamed: await sidesOf(ASCENDING, attribute, { beamed: true }),
				descending: await sidesOf(DESCENDING, attribute),
				descendingBeamed: await sidesOf(DESCENDING, attribute, {
					beamed: true,
				}),
				steepUp: await sidesOf(STEEP_UP, attribute),
				steepUpBeamed: await sidesOf(STEEP_UP, attribute, { beamed: true }),
				steepDown: await sidesOf(STEEP_DOWN, attribute),
				steepDownBeamed: await sidesOf(STEEP_DOWN, attribute, { beamed: true }),
			}).toEqual({
				ascending: [up],
				ascendingBeamed: [up],
				descending: [up],
				descendingBeamed: [up],
				steepUp: [up],
				steepUpBeamed: [up],
				steepDown: [up],
				steepDownBeamed: [up],
			});
		},
	);

	it.each([
		['placement="above"', true],
		['orientation="over"', true],
		['placement="below"', false],
		['orientation="under"', false],
	])('keeps %s on both halves across a system break', async (attribute, up) => {
		expect({
			ascending: await sidesOf(ASCENDING, attribute, { wrapAfter: 1 }),
			descending: await sidesOf(DESCENDING, attribute, { wrapAfter: 1 }),
		}).toEqual({ ascending: [up, up], descending: [up, up] });
	});

	it('leaves an unplaced slur on the side its stems and beam pick', async () => {
		const lowerMajority = ASCENDING.map((head, i) =>
			i === 2 ? { ...head, key: 'C/4', staff: 2 as const } : head,
		);
		expect({
			steepUp: await sidesOf(STEEP_UP, ''),
			steepDown: await sidesOf(STEEP_DOWN, ''),
			evenBeam: await sidesOf(ASCENDING, '', { beamed: true }),
			lowerMajorityBeam: await sidesOf(lowerMajority, '', { beamed: true }),
		}).toEqual({
			steepUp: [false],
			steepDown: [true],
			evenBeam: [true],
			lowerMajorityBeam: [false],
		});
	});

	it('ends a steep slur on a ghost note only on the side away from the gap', async () => {
		const reachesStop = async (heads: Head[], attribute: string) =>
			(await slurOver(heads, attribute)).slurs.map((s) => s.crossStave);
		expect({
			upBelow: await reachesStop(STEEP_UP, 'placement="below"'),
			upAbove: await reachesStop(STEEP_UP, 'placement="above"'),
			downAbove: await reachesStop(STEEP_DOWN, 'placement="above"'),
			downBelow: await reachesStop(STEEP_DOWN, 'placement="below"'),
		}).toEqual({
			upBelow: [false],
			upAbove: [true],
			downAbove: [false],
			downBelow: [true],
		});
	});

	it('draws a stated slur that other voices block, where an unplaced one is omitted', async () => {
		const heads: Head[] = [
			{ key: 'F/3', staff: 2, x: 20, stem: -1 },
			{ key: 'A/5', staff: 1, x: 40, stem: 1, voice: 2 },
			{ key: 'A/3', staff: 2, x: 45, stem: -1 },
			{ key: 'G/2', staff: 2, x: 60, stem: -1, voice: 3 },
			{ key: 'C/4', staff: 2, x: 65, stem: -1 },
			{ key: 'E/4', staff: 1, x: 90, stem: -1 },
		];
		expect({
			unplaced: await sidesOf(heads, ''),
			above: await sidesOf(heads, 'placement="above"'),
			below: await sidesOf(heads, 'placement="below"'),
		}).toEqual({ unplaced: [], above: [true], below: [false] });
	});
});

describe('SlurBuilder cross-staff clearance', () => {
	it.each([
		['above', false],
		['above', true],
		['below', false],
		['below', true],
	] as const)(
		'clears interior heads and stems %s the run (beamed: %p)',
		async (side, beamed) => {
			const attribute = `placement="${side}"`;
			const up = side === 'above';
			const ascending = await slurOver(ASCENDING, attribute, { beamed });
			const descending = await slurOver(DESCENDING, attribute, { beamed });
			expect(
				Math.min(...interiorAir(ascending, up), ...interiorAir(descending, up)),
			).toBeGreaterThan(0);
		},
	);

	it('clears a long unplaced run that bows up from a stem-down start', async () => {
		const drawn = await slurOver(
			[
				{ key: 'D/3', staff: 2, x: 20, stem: -1 },
				{ key: 'F/3', staff: 2, x: 60, stem: -1 },
				{ key: 'D/4', staff: 2, x: 100, stem: -1 },
				{ key: 'E/4', staff: 1, x: 140, stem: 1 },
				{ key: 'G/4', staff: 1, x: 180, stem: 1 },
				{ key: 'B/4', staff: 1, x: 220, stem: 1 },
			],
			'',
		);
		expect(drawn.slurs[0]?.bulgeUp).toBe(true);
		expect(Math.min(...interiorAir(drawn, true))).toBeGreaterThan(0);
	});

	it('does not rise over a melody in another voice', async () => {
		const run: Head[] = [
			{ key: 'D/3', staff: 2, x: 20, stem: -1 },
			{ key: 'F/3', staff: 2, x: 60, stem: -1 },
			{ key: 'A/3', staff: 2, x: 100, stem: -1 },
			{ key: 'D/4', staff: 2, x: 140, stem: -1 },
			{ key: 'E/4', staff: 1, x: 180, stem: -1 },
		];
		const melody: Head = { key: 'A/5', staff: 1, x: 120, stem: 1, voice: 2 };
		const alone = await slurOver(run, 'placement="above"');
		const under = await slurOver(
			[...run.slice(0, 3), melody, ...run.slice(3)],
			'placement="above"',
		);
		expect(under.slurs[0]?.top).toBe(alone.slurs[0]?.top as number);
	});

	it('lands a steep slur beside the notehead it climbs to', async () => {
		const overlap = async (heads: Head[], attribute: string) => {
			const { slurs, notes } = await slurOver(heads, attribute);
			const end = slurs[0]?.curveSlices?.().at(-1);
			return (
				(end?.x ?? Number.NaN) +
				(end?.w ?? 0) -
				(notes[1]?.getNoteHeadBeginX() ?? Number.NaN)
			);
		};
		expect(await overlap(STEEP_UP, 'placement="above"')).toBeLessThanOrEqual(0);
		expect(await overlap(STEEP_DOWN, 'placement="below"')).toBeLessThanOrEqual(
			0,
		);
	});

	it('leaves a slanted slur on the open side of its first stem', async () => {
		const startsPastStem = async (heads: Head[], attribute: string) => {
			const close = heads.map((head) => ({ ...head, x: head.x / 2 }));
			const { slurs, notes } = await slurOver(close, attribute);
			const start = slurs[0]?.curveSlices?.()[0];
			return (
				(start?.x ?? Number.NaN) +
				(start?.w ?? 0) -
				(notes[0]?.getStemX() ?? Number.NaN)
			);
		};
		expect(await startsPastStem(ASCENDING, 'placement="above"')).toBeLessThan(
			0,
		);
		expect(await startsPastStem(DESCENDING, 'placement="below"')).toBeLessThan(
			0,
		);
	});

	it.each([
		['above', 1],
		['below', -1],
	] as const)(
		'starts and stops outside a beam %s the run',
		async (side, stem) => {
			const { slurs, notes } = await slurOver(
				ASCENDING.map((head) => ({ ...head, stem })),
				`placement="${side}"`,
				{ beamed: true },
			);
			const air = [notes[0], notes.at(-1)].map((note) => {
				const y = slurs[0]?.outerYAt?.(note?.getAbsoluteX() ?? 0) ?? Number.NaN;
				return -stem * (y - (note?.getStemExtents().topY ?? Number.NaN));
			});
			expect(Math.min(...air)).toBeGreaterThan(0);
		},
	);
});

describe('SlurBuilder same-staff weight', () => {
	const LEVEL: Head[] = [
		{ key: 'G/4', staff: 1, x: 20, stem: 1 },
		{ key: 'G/4', staff: 1, x: 100, stem: 1 },
	];
	const SLANTED_UP: Head[] = [
		{ key: 'G/4', staff: 1, x: 20, stem: 1 },
		{ key: 'E/5', staff: 1, x: 80, stem: -1 },
	];
	const SAME_STEEP_UP: Head[] = [
		{ key: 'A/3', staff: 1, x: 20, stem: 1 },
		{ key: 'C/6', staff: 1, x: 45, stem: -1 },
	];
	const SAME_STEEP_DOWN: Head[] = [
		{ key: 'C/6', staff: 1, x: 20, stem: -1 },
		{ key: 'A/3', staff: 1, x: 45, stem: 1 },
	];

	it.each(['placement="above"', 'placement="below"'])(
		'keeps full square weight on steep and slanted same-staff slurs (%s)',
		async (attribute) => {
			const level = await tipCutOf(LEVEL, attribute);
			const [slanted, steepUp, steepDown, lifted] = await Promise.all([
				tipCutOf(SLANTED_UP, attribute),
				tipCutOf(SAME_STEEP_UP, attribute),
				tipCutOf(SAME_STEEP_DOWN, attribute),
				tipCutOf(SAME_STEEP_UP, attribute, { tied: true }),
			]);
			const round = (cut: Awaited<ReturnType<typeof tipCutOf>>) => ({
				isHeadCurve: cut.isHeadCurve,
				perpWidth: Number(cut.perpWidth.toFixed(4)),
			});
			const expected = Number(level.perpWidth.toFixed(4));
			expect({
				slanted: round(slanted),
				steepUp: round(steepUp),
				steepDown: round(steepDown),
				lifted: round(lifted),
			}).toEqual({
				slanted: { isHeadCurve: false, perpWidth: expected },
				steepUp: { isHeadCurve: false, perpWidth: expected },
				steepDown: { isHeadCurve: false, perpWidth: expected },
				lifted: { isHeadCurve: true, perpWidth: expected },
			});
		},
	);

	it.each([
		['placement="above"', -1],
		['placement="below"', 1],
	] as const)(
		'leaves level same-staff slurs with unchanged vertical weight (%s)',
		async (attribute, dir) => {
			const level = await tipCutOf(LEVEL, attribute);
			expect(level.cutX).toBeCloseTo(0);
			expect(level.cutY).toBeCloseTo(dir * CURVE_TIP);
		},
	);
});

type Head = {
	key: string;
	staff: 1 | 2;
	x: number;
	stem: 1 | -1;
	voice?: number;
};

const TREBLE_Y = 0;
const BASS_Y = 100;

/** Builds the one slur from the first to the last voice-1 head on a two-staff system. */
async function slurOver(
	heads: Head[],
	attributes: string,
	{ beamed = false, wrapAfter = Infinity, tied = false } = {},
) {
	const own = heads.filter((h) => (h.voice ?? 1) === 1);
	const marks = (head: Head) => {
		if (head === own[0]) {
			const tie = tied ? '<tied type="start"/>' : '';
			return `<notations><slur type="start" number="1" ${attributes}/>${tie}</notations>`;
		}
		if (head === own.at(-1)) {
			const tie = tied ? '<tied type="start"/>' : '';
			return `<notations><slur type="stop" number="1"/>${tie}</notations>`;
		}
		return '';
	};
	const doc =
		await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><staves>2</staves></attributes>
    ${heads
			.map((head) => {
				const [step, octave] = head.key.split('/');
				return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${head.voice ?? 1}</voice><type>quarter</type><staff>${head.staff}</staff>${marks(head)}</note>`;
			})
			.join('')}
  </measure></part>
</score-partwise>`);
	const chords = doc.score.parts[0]?.measures[0]?.chords ?? [];
	const notes = heads.map((head, i) => {
		const row = i > wrapAfter ? 400 : 0;
		const y = row + (head.staff === 1 ? TREBLE_Y : BASS_Y);
		const note = new StaveNote({
			keys: [head.key],
			clef: head.staff === 1 ? 'treble' : 'bass',
			duration: beamed ? '8' : 'q',
			stemDirection: head.stem,
		}).setStave(new Stave(0, y, 400));
		new TickContext().addTickable(note).preFormat().setX(head.x);
		return note;
	});
	if (beamed) {
		new Beam(notes).postFormat();
	}
	const byLead = new Map<Note, StaveNote>();
	chords.forEach((chord, i) => {
		const note = notes[i];
		if (note) {
			byLead.set(chord.lead, note);
		}
	});
	const slurs = new SlurBuilder(
		new CurveConnectors(new ScoreReader(new DynamicGlyphs())),
		Appearance.NONE,
	).build(chords, byLead, {
		wraps: (from, to) =>
			(to.getStave()?.getY() ?? 0) - (from.getStave()?.getY() ?? 0) > 200,
	});
	return { slurs, notes };
}

const ASCENDING: Head[] = [
	{ key: 'C/3', staff: 2, x: 20, stem: 1 },
	{ key: 'A/3', staff: 2, x: 90, stem: -1 },
	{ key: 'E/4', staff: 1, x: 160, stem: 1 },
	{ key: 'C/5', staff: 1, x: 230, stem: -1 },
];
const DESCENDING: Head[] = [...ASCENDING]
	.reverse()
	.map((head, i) => ({ ...head, x: 20 + i * 70 }));

const STEEP_UP: Head[] = [
	{ key: 'C/3', staff: 2, x: 20, stem: 1 },
	{ key: 'C/5', staff: 1, x: 45, stem: -1 },
];
const STEEP_DOWN: Head[] = [
	{ key: 'C/5', staff: 1, x: 20, stem: -1 },
	{ key: 'C/3', staff: 2, x: 45, stem: 1 },
];

async function sidesOf(...args: Parameters<typeof slurOver>) {
	return (await slurOver(...args)).slurs.map((slur) => slur.bulgeUp);
}

/** How far the slur stands off each interior note's outer edge, positive when clear. */
function interiorAir(
	{ slurs, notes }: Awaited<ReturnType<typeof slurOver>>,
	up: boolean,
): number[] {
	return notes.slice(1, -1).map((note) => {
		const { topY, baseY } = note.getStemExtents();
		const y = slurs[0]?.outerYAt?.(note.getAbsoluteX()) ?? Number.NaN;
		return up ? Math.min(topY, baseY) - y : y - Math.max(topY, baseY);
	});
}

/** Measures the end tip cut of the built slur's painted path, perpendicular to its chord. */
async function tipCutOf(...args: Parameters<typeof slurOver>) {
	const { slurs } = await slurOver(...args);
	const curve = slurs[0]?.curve;
	if (!curve) {
		throw new Error('expected a slur curve');
	}
	let start = { x: 0, y: 0 };
	let end = { x: 0, y: 0 };
	let tipEnd = { x: 0, y: 0 };
	let firstBezier = true;
	curve.setContext({
		beginPath: () => {},
		moveTo: (x: number, y: number) => {
			start = { x, y };
		},
		bezierCurveTo: (...pts: number[]) => {
			if (firstBezier) {
				end = { x: pts[4] ?? 0, y: pts[5] ?? 0 };
				firstBezier = false;
			}
		},
		lineTo: (x: number, y: number) => {
			tipEnd = { x, y };
		},
		closePath: () => {},
		fill: () => {},
	} as unknown as RenderContext);
	curve.draw();
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const cutX = tipEnd.x - end.x;
	const cutY = tipEnd.y - end.y;
	const perpWidth = Math.abs(cutX * dy - cutY * dx) / Math.hypot(dx, dy);
	return {
		cutX,
		cutY,
		perpWidth,
		isHeadCurve: curve instanceof HeadCurve,
	};
}
