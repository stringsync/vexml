import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { curveBounds } from './marking';
import { renderedScore } from './render-harness';

describe('slur outer clearance', () => {
	it('lifts an 8va bracket clear of an above-stave slur arch', async () => {
		const { brackets, slurs } = await elementsOf([
			shift('down') +
				note(
					'B',
					5,
					'quarter',
					4,
					'<notations><slur type="start" placement="above" number="1"/></notations>',
				) +
				note('A', 6, 'quarter', 4) +
				note('G', 6, 'quarter', 4) +
				note(
					'F',
					6,
					'quarter',
					4,
					'<notations><slur type="stop" number="1"/></notations>',
				) +
				shift('stop'),
		]);
		expect(brackets).toHaveLength(1);
		expect(slurs).toHaveLength(1);
		const bracket = must(brackets[0]);
		const slur = must(slurs[0]);
		expect(overlapsX(bracket, slur)).toBe(true);
		expect(bracket.bottom).toBeLessThan(slur.top);
	});

	it('drops an 8vb bracket clear of a below-stave slur arch', async () => {
		const { brackets, slurs } = await elementsOf([
			shift('up') +
				note(
					'B',
					3,
					'quarter',
					4,
					'<notations><slur type="start" placement="below" number="1"/></notations>',
				) +
				note('B', 2, 'quarter', 4) +
				note('C', 3, 'quarter', 4) +
				note(
					'D',
					3,
					'quarter',
					4,
					'<notations><slur type="stop" number="1"/></notations>',
				) +
				shift('stop'),
		]);
		expect(brackets).toHaveLength(1);
		expect(slurs).toHaveLength(1);
		const bracket = must(brackets[0]);
		const slur = must(slurs[0]);
		expect(overlapsX(bracket, slur)).toBe(true);
		expect(bracket.top).toBeGreaterThan(slur.bottom);
	});

	it('leaves 8va and 8vb brackets at their natural line when no slur reaches their band', async () => {
		const aboveControl = await elementsOf([
			shift('down') +
				note('C', 6, 'quarter', 4) +
				note('D', 6, 'quarter', 4) +
				note('E', 6, 'quarter', 4) +
				note('C', 6, 'quarter', 4) +
				shift('stop'),
		]);
		const aboveOppositeSlur = await elementsOf([
			shift('down') +
				note(
					'C',
					6,
					'quarter',
					4,
					'<notations><slur type="start" placement="below" number="1"/></notations>',
				) +
				note('D', 6, 'quarter', 4) +
				note('E', 6, 'quarter', 4) +
				note(
					'C',
					6,
					'quarter',
					4,
					'<notations><slur type="stop" number="1"/></notations>',
				) +
				shift('stop'),
		]);
		expect(aboveControl.brackets).toHaveLength(1);
		expect(aboveOppositeSlur.brackets).toHaveLength(1);
		expect(aboveOppositeSlur.brackets[0]?.baseline).toBeCloseTo(
			aboveControl.brackets[0]?.baseline ?? 0,
			5,
		);

		const belowControl = await elementsOf([
			shift('up') +
				note('A', 3, 'quarter', 4) +
				note('B', 3, 'quarter', 4) +
				note('C', 4, 'quarter', 4) +
				note('A', 3, 'quarter', 4) +
				shift('stop'),
		]);
		const belowOppositeSlur = await elementsOf([
			shift('up') +
				note(
					'A',
					3,
					'quarter',
					4,
					'<notations><slur type="start" placement="above" number="1"/></notations>',
				) +
				note('B', 3, 'quarter', 4) +
				note('C', 4, 'quarter', 4) +
				note(
					'A',
					3,
					'quarter',
					4,
					'<notations><slur type="stop" number="1"/></notations>',
				) +
				shift('stop'),
		]);
		expect(belowControl.brackets).toHaveLength(1);
		expect(belowOppositeSlur.brackets).toHaveLength(1);
		expect(belowOppositeSlur.brackets[0]?.baseline).toBeCloseTo(
			belowControl.brackets[0]?.baseline ?? 0,
			5,
		);
	});

	it('lifts a chord symbol anchored on the stop note of an above-stave slur', async () => {
		const { harmonies, slurs } = await elementsOf([
			note(
				'F',
				5,
				'quarter',
				4,
				'<notations><slur type="start" placement="above" number="1"/></notations>',
			) +
				note('B', 5, 'quarter', 4) +
				note('D', 5, 'quarter', 4) +
				harmony('C', 'minor') +
				note(
					'E',
					5,
					'quarter',
					4,
					'<notations><slur type="stop" number="1"/></notations>',
				),
		]);
		expect(harmonies).toHaveLength(1);
		expect(slurs).toHaveLength(1);
		const chord = must(harmonies[0]);
		const slur = must(slurs[0]);
		expect(overlapsX(chord, slur)).toBe(true);
		expect(chord.bottom).toBeLessThan(slur.top);
	});

	it('lifts a chord symbol clear of a slur resuming after a system break', async () => {
		const { harmonies, slurs } = await elementsOf([
			note('G', 5, 'half', 8) +
				note(
					'A',
					5,
					'half',
					8,
					'<notations><slur type="start" placement="above" number="1"/></notations>',
				),
			'<print new-system="yes"/>' +
				harmony('G', 'minor') +
				note('A', 5, 'quarter', 4) +
				note(
					'B',
					5,
					'quarter',
					4,
					'<notations><slur type="stop" number="1"/></notations>',
				) +
				note('G', 5, 'half', 8),
		]);
		expect(harmonies).toHaveLength(1);
		expect(slurs).toHaveLength(2);
		const chord = must(harmonies[0]);
		const resumedSlur = slurs.reduce((lowest, s) =>
			s.top > lowest.top ? s : lowest,
		);
		expect(overlapsX(chord, resumedSlur)).toBe(true);
		expect(chord.bottom).toBeLessThan(resumedSlur.top);
	});

	it('lifts a chord symbol clear of a cross-measure slur on the same system', async () => {
		const { harmonies, slurs } = await elementsOf([
			note('G', 5, 'half', 8) +
				note(
					'A',
					5,
					'half',
					8,
					'<notations><slur type="start" placement="above" number="1"/></notations>',
				),
			harmony('E', 'major') +
				note(
					'B',
					5,
					'half',
					8,
					'<notations><slur type="stop" number="1"/></notations>',
				) +
				note('G', 5, 'half', 8),
		]);
		expect(harmonies).toHaveLength(1);
		expect(slurs).toHaveLength(1);
		const chord = must(harmonies[0]);
		const slur = must(slurs[0]);
		expect(overlapsX(chord, slur)).toBe(true);
		expect(chord.bottom).toBeLessThan(slur.top);
	});

	it('leaves a chord symbol at its natural height when no slur overlaps it', async () => {
		const control = await elementsOf([
			note('C', 5, 'quarter', 4) +
				note('D', 5, 'quarter', 4) +
				note('E', 5, 'quarter', 4) +
				harmony('G', 'major') +
				note('C', 5, 'quarter', 4),
		]);
		const withEarlierSlur = await elementsOf([
			note(
				'C',
				5,
				'quarter',
				4,
				'<notations><slur type="start" placement="above" number="1"/></notations>',
			) +
				note(
					'D',
					5,
					'quarter',
					4,
					'<notations><slur type="stop" number="1"/></notations>',
				) +
				note('E', 5, 'quarter', 4) +
				harmony('G', 'major') +
				note('C', 5, 'quarter', 4),
		]);
		expect(control.harmonies).toHaveLength(1);
		expect(withEarlierSlur.harmonies).toHaveLength(1);
		expect(withEarlierSlur.harmonies[0]?.top).toBeCloseTo(
			control.harmonies[0]?.top ?? 0,
			5,
		);
	});
});

type Box = {
	left: number;
	right: number;
	top: number;
	bottom: number;
	baseline?: number;
};

function must<T>(value: T | undefined): T {
	if (value === undefined) {
		throw new Error('Expected value to be defined');
	}
	return value;
}

const overlapsX = (a: Box, b: Box) => a.left < b.right && b.left < a.right;

const shift = (type: 'down' | 'up' | 'stop') => {
	const placement = type === 'up' ? 'below' : 'above';
	return `<direction placement="${placement}"><direction-type><octave-shift type="${type}" size="8"/></direction-type></direction>`;
};

const harmony = (step: string, kind: string) =>
	`<harmony><root><root-step>${step}</root-step></root><kind>${kind}</kind></harmony>`;

const note = (
	step: string,
	octave: number,
	type: 'whole' | 'half' | 'quarter',
	duration: number,
	extra = '',
) =>
	`<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type>${extra}</note>`;

async function elementsOf(measures: string[]) {
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
	const body = measures
		.map(
			(m, i) =>
				`<measure number="${i + 1}">${i === 0 ? attrs : ''}${m}</measure>`,
		)
		.join('');
	const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`;
	const doc = new MDOMParser().parseFromString(xml);
	const { score, stage } = await renderedScore(doc);
	const engraving = stage.engravings.at(-1);
	const ops = engraving?.ops ?? [];
	const ox = engraving?.origin.x ?? 0;
	const oy = engraving?.origin.y ?? 0;
	const bracketsById = new Map<number, Box>();
	const harmoniesById = new Map<number, Box>();
	const merge = (map: Map<number, Box>, id: number, box: Box) => {
		const prev = map.get(id);
		map.set(
			id,
			prev
				? {
						left: Math.min(prev.left, box.left),
						right: Math.max(prev.right, box.right),
						top: Math.min(prev.top, box.top),
						bottom: Math.max(prev.bottom, box.bottom),
						baseline: prev.baseline ?? box.baseline,
					}
				: box,
		);
	};
	for (const op of ops) {
		if (!op.bounds) {
			continue;
		}
		const id = op.element?.id;
		const kind = op.element?.kind;
		if (id === undefined) {
			continue;
		}
		const box: Box = {
			left: op.bounds.x + ox,
			right: op.bounds.right + ox,
			top: op.bounds.y + oy,
			bottom: op.bounds.bottom + oy,
			...(op.call.kind === 'fillText' ? { baseline: op.call.y + oy } : {}),
		};
		if (kind === 'bracket' && op.call.kind === 'fillText') {
			merge(bracketsById, id, box);
		} else if (kind === 'harmony') {
			merge(harmoniesById, id, box);
		}
	}
	const slurs: Box[] = score
		.getElements()
		.markings()
		.filter((m) => m.getKind() === 'slur')
		.flatMap((m) => {
			const curve = m.getCurve();
			if (!curve) {
				return [];
			}
			const r = curveBounds(curve);
			return [{ left: r.left, right: r.right, top: r.top, bottom: r.bottom }];
		});
	return {
		brackets: [...bracketsById.values()],
		slurs,
		harmonies: [...harmoniesById.values()],
	};
}
