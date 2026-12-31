import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('ottava bracket clearance', () => {
	it('lifts 8va label ink clear of high noteheads and ledger lines on single notes, multi-note spans, and system breaks', async () => {
		const { brackets, notes } = await boxesOf([
			shift('down') + note('C', 7, 'whole', 16) + shift('stop'),
			'<print new-system="yes"/>' +
				shift('down') +
				note('C', 7, 'quarter', 4) +
				note('A', 6, 'quarter', 4) +
				note('G', 6, 'quarter', 4) +
				note('C', 7, 'quarter', 4),
			'<print new-system="yes"/>' +
				note('C', 7, 'quarter', 4) +
				note('B', 6, 'quarter', 4) +
				shift('stop') +
				note('G', 5, 'half', 8),
		]);
		expect(brackets).toHaveLength(3);
		const results = brackets.map((bracket) => {
			const under = notes.filter(
				(n) => overlapsX(bracket, n) && Math.abs(bracket.top - n.top) < 100,
			);
			return {
				hasNotes: under.length > 0,
				clear: under.every((n) => bracket.bottom < n.top),
			};
		});
		expect(results).toEqual([
			{ hasNotes: true, clear: true },
			{ hasNotes: true, clear: true },
			{ hasNotes: true, clear: true },
		]);
	});

	it('drops 8vb label ink clear of low noteheads and ledger lines on single notes, multi-note spans, and system breaks', async () => {
		const { brackets, notes } = await boxesOf([
			shift('up') + note('B', 2, 'whole', 16) + shift('stop'),
			'<print new-system="yes"/>' +
				shift('up') +
				note('C', 3, 'quarter', 4) +
				note('D', 3, 'quarter', 4) +
				note('E', 3, 'quarter', 4) +
				note('C', 3, 'quarter', 4),
			'<print new-system="yes"/>' +
				note('B', 2, 'quarter', 4) +
				note('C', 3, 'quarter', 4) +
				shift('stop') +
				note('E', 4, 'half', 8),
		]);
		expect(brackets).toHaveLength(3);
		const results = brackets.map((bracket) => {
			const over = notes.filter(
				(n) => overlapsX(bracket, n) && Math.abs(bracket.top - n.top) < 100,
			);
			return {
				hasNotes: over.length > 0,
				clear: over.every((n) => bracket.top > n.bottom),
			};
		});
		expect(results).toEqual([
			{ hasNotes: true, clear: true },
			{ hasNotes: true, clear: true },
			{ hasNotes: true, clear: true },
		]);
	});

	it('leaves 8va and 8vb brackets at their natural line over in-staff and G5 control notes', async () => {
		const above = await boxesOf([
			shift('down') + note('C', 6, 'whole', 16) + shift('stop'),
			shift('down') + note('G', 6, 'whole', 16) + shift('stop'),
		]);
		expect(above.brackets).toHaveLength(2);
		expect(above.brackets[0]?.baseline).toBeCloseTo(
			above.brackets[1]?.baseline ?? 0,
			5,
		);

		const below = await boxesOf([
			shift('up') + note('A', 3, 'whole', 16) + shift('stop'),
			shift('up') + note('E', 3, 'whole', 16) + shift('stop'),
		]);
		expect(below.brackets).toHaveLength(2);
		expect(below.brackets[0]?.baseline).toBeCloseTo(
			below.brackets[1]?.baseline ?? 0,
			5,
		);
	});

	it('drops 8vb clear of below-stave dynamics, mid-span dynamics, hairpins, and direction words', async () => {
		const { brackets, directions, hairpins } = await boxesOf([
			dynamic('mp', 'below') +
				shift('up') +
				note('B', 3, 'quarter', 4) +
				note('E', 4, 'quarter', 4) +
				note('F', 4, 'quarter', 4) +
				note('G', 4, 'quarter', 4) +
				shift('stop'),
			shift('up') +
				note('B', 3, 'quarter', 4) +
				note('E', 4, 'quarter', 4) +
				dynamic('f', 'below') +
				note('F', 4, 'quarter', 4) +
				note('G', 4, 'quarter', 4) +
				shift('stop'),
			shift('up') +
				wedge('crescendo', 'below') +
				note('B', 3, 'quarter', 4) +
				note('E', 4, 'quarter', 4) +
				note('F', 4, 'quarter', 4) +
				note('G', 4, 'quarter', 4) +
				wedge('stop', 'below') +
				shift('stop'),
			shift('up') +
				words('dolce', 'below') +
				note('B', 3, 'quarter', 4) +
				note('E', 4, 'quarter', 4) +
				note('F', 4, 'quarter', 4) +
				note('G', 4, 'quarter', 4) +
				shift('stop'),
		]);
		expect(brackets).toHaveLength(4);
		expect(directions.length).toBeGreaterThanOrEqual(3);
		expect(hairpins).toHaveLength(1);
		const obstacles = [...directions, ...hairpins];
		const results = brackets.map((bracket) => {
			const over = obstacles.filter((o) => overlapsX(bracket, o));
			return {
				hasObstacle: over.length > 0,
				clear: over.every((o) => bracket.top > o.bottom),
			};
		});
		expect(results).toEqual([
			{ hasObstacle: true, clear: true },
			{ hasObstacle: true, clear: true },
			{ hasObstacle: true, clear: true },
			{ hasObstacle: true, clear: true },
		]);
	});

	it('keeps 8va clear of above-stave dynamics, words, and hairpins', async () => {
		const { brackets, directions, hairpins } = await boxesOf([
			shift('down') +
				dynamic('mp', 'above') +
				note('C', 5, 'quarter', 4) +
				note('D', 5, 'quarter', 4) +
				note('E', 5, 'quarter', 4) +
				note('F', 5, 'quarter', 4) +
				shift('stop'),
			shift('down') +
				words('dolce', 'above') +
				note('C', 5, 'quarter', 4) +
				note('D', 5, 'quarter', 4) +
				note('E', 5, 'quarter', 4) +
				note('F', 5, 'quarter', 4) +
				shift('stop'),
			shift('down') +
				wedge('crescendo', 'above') +
				note('C', 5, 'quarter', 4) +
				note('D', 5, 'quarter', 4) +
				note('E', 5, 'quarter', 4) +
				note('F', 5, 'quarter', 4) +
				wedge('stop', 'above') +
				shift('stop'),
		]);
		expect(brackets).toHaveLength(3);
		expect(directions.length).toBeGreaterThanOrEqual(2);
		expect(hairpins).toHaveLength(1);
		const obstacles = [...directions, ...hairpins];
		const results = brackets.map((bracket) => {
			const coLocated = obstacles.filter((o) => overlapsX(bracket, o));
			return {
				hasObstacle: coLocated.length > 0,
				clear: coLocated.every(
					(o) => bracket.bottom < o.top || o.bottom < bracket.top,
				),
			};
		});
		expect(results).toEqual([
			{ hasObstacle: true, clear: true },
			{ hasObstacle: true, clear: true },
			{ hasObstacle: true, clear: true },
		]);
	});

	it('keeps plain 8vb and 8va at their default distance when no co-located directions are present', async () => {
		const plainBelow = await boxesOf([
			shift('up') +
				note('B', 3, 'quarter', 4) +
				note('E', 4, 'quarter', 4) +
				note('F', 4, 'quarter', 4) +
				note('G', 4, 'quarter', 4) +
				shift('stop'),
		]);
		const oppositeBelow = await boxesOf([
			shift('up') +
				dynamic('mp', 'above') +
				note('B', 3, 'quarter', 4) +
				note('E', 4, 'quarter', 4) +
				note('F', 4, 'quarter', 4) +
				note('G', 4, 'quarter', 4) +
				shift('stop'),
		]);
		expect(oppositeBelow.brackets[0]?.baseline).toBeCloseTo(
			plainBelow.brackets[0]?.baseline ?? 0,
			5,
		);

		const plainAbove = await boxesOf([
			shift('down') +
				note('C', 5, 'quarter', 4) +
				note('D', 5, 'quarter', 4) +
				note('E', 5, 'quarter', 4) +
				note('F', 5, 'quarter', 4) +
				shift('stop'),
		]);
		const oppositeAbove = await boxesOf([
			shift('down') +
				dynamic('mp', 'below') +
				note('C', 5, 'quarter', 4) +
				note('D', 5, 'quarter', 4) +
				note('E', 5, 'quarter', 4) +
				note('F', 5, 'quarter', 4) +
				shift('stop'),
		]);
		expect(oppositeAbove.brackets[0]?.baseline).toBeCloseTo(
			plainAbove.brackets[0]?.baseline ?? 0,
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

const overlapsX = (a: Box, b: Box) => a.left < b.right && b.left < a.right;

const shift = (type: 'down' | 'up' | 'stop') => {
	const placement = type === 'up' ? 'below' : 'above';
	return `<direction placement="${placement}"><direction-type><octave-shift type="${type}" size="8"/></direction-type></direction>`;
};

const dynamic = (mark: string, placement: 'above' | 'below') =>
	`<direction placement="${placement}"><direction-type><dynamics><${mark}/></dynamics></direction-type></direction>`;

const words = (text: string, placement: 'above' | 'below') =>
	`<direction placement="${placement}"><direction-type><words>${text}</words></direction-type></direction>`;

const wedge = (
	type: 'crescendo' | 'diminuendo' | 'stop',
	placement: 'above' | 'below',
) =>
	`<direction placement="${placement}"><direction-type><wedge type="${type}"/></direction-type></direction>`;

const note = (
	step: string,
	octave: number,
	type: 'whole' | 'half' | 'quarter',
	duration: number,
) =>
	`<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;

async function boxesOf(measures: string[]) {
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
	const { stage } = await renderedScore(doc);
	const ops = stage.engravings.at(-1)?.ops ?? [];
	const bracketsById = new Map<number, Box>();
	const hairpinsById = new Map<number, Box>();
	const directions: Box[] = [];
	const notes: Box[] = [];
	for (const op of ops) {
		if (!op.bounds) {
			continue;
		}
		const id = op.element?.id;
		const kind = op.element?.kind;
		if (kind === 'bracket' && id !== undefined) {
			const prev = bracketsById.get(id);
			const next: Box = {
				left: op.bounds.x,
				right: op.bounds.right,
				top: op.bounds.y,
				bottom: op.bounds.bottom,
				baseline:
					prev?.baseline ??
					(op.call.kind === 'fillText' ? op.call.y : undefined),
			};
			bracketsById.set(
				id,
				prev
					? {
							left: Math.min(prev.left, next.left),
							right: Math.max(prev.right, next.right),
							top: Math.min(prev.top, next.top),
							bottom: Math.max(prev.bottom, next.bottom),
							baseline: prev.baseline ?? next.baseline,
						}
					: next,
			);
		} else if (kind === 'hairpin' && id !== undefined) {
			const prev = hairpinsById.get(id);
			const next: Box = {
				left: op.bounds.x,
				right: op.bounds.right,
				top: op.bounds.y,
				bottom: op.bounds.bottom,
			};
			hairpinsById.set(
				id,
				prev
					? {
							left: Math.min(prev.left, next.left),
							right: Math.max(prev.right, next.right),
							top: Math.min(prev.top, next.top),
							bottom: Math.max(prev.bottom, next.bottom),
						}
					: next,
			);
		} else if (
			(kind === 'dynamic' || kind === 'words' || kind === 'annotation') &&
			op.call.kind === 'fillText'
		) {
			directions.push({
				left: op.bounds.x,
				right: op.bounds.right,
				top: op.bounds.y,
				bottom: op.bounds.bottom,
			});
		} else if (kind === 'notehead' || kind === 'stavenote') {
			notes.push({
				left: op.bounds.x,
				right: op.bounds.right,
				top: op.bounds.y,
				bottom: op.bounds.bottom,
			});
		}
	}
	return {
		brackets: [...bracketsById.values()],
		directions,
		hairpins: [...hairpinsById.values()],
		notes,
	};
}
