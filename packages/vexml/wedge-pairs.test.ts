import { describe, expect, it } from 'bun:test';
import type { Note, Part } from '@stringsync/mdom';
import type { WedgeMark } from './score-reader';
import { pairWedges } from './wedge-pairs';

describe('pairWedges', () => {
	const violin = {} as Part;
	const cello = {} as Part;
	const note = (part: Part) => ({ part }) as Note;
	const mark = (type: WedgeMark['type'], lead: Note, number = '1') =>
		({ type, lead, number, trailing: false }) as WedgeMark;

	it('closes each hairpin before the next opens on the same beat', () => {
		const [a, b, c] = [note(violin), note(violin), note(violin)];
		const first = mark('start', a);
		const firstStop = mark('stop', b);
		const second = mark('start', b);
		const secondStop = mark('stop', c);
		const expected = [
			{ from: first, to: firstStop },
			{ from: second, to: secondStop },
		];
		expect(pairWedges([first, firstStop, second, secondStop]).pairs).toEqual(
			expected,
		);
		expect(pairWedges([first, second, firstStop, secondStop]).pairs).toEqual(
			expected,
		);
	});

	it('keeps the new hairpin open once a stop written after it closes the last one', () => {
		const [a, b] = [note(violin), note(violin)];
		const second = mark('start', b);
		const { open, orphans } = pairWedges([
			mark('start', a),
			second,
			mark('stop', b),
		]);
		expect(open).toEqual([second]);
		expect(orphans).toEqual([]);
	});

	it('pairs a lone hairpin that starts and stops on one beat with itself', () => {
		const a = note(violin);
		const from = mark('start', a);
		const to = mark('stop', a);
		expect(pairWedges([from, to])).toEqual({
			pairs: [{ from, to }],
			open: [],
			orphans: [],
		});
	});

	it('holds the same number open in two parts at once', () => {
		const high = mark('start', note(violin));
		const low = mark('start', note(cello));
		const highStop = mark('stop', note(violin));
		const lowStop = mark('stop', note(cello));
		expect(pairWedges([high, low, highStop, lowStop]).pairs).toEqual([
			{ from: high, to: highStop },
			{ from: low, to: lowStop },
		]);
	});

	it('reports a stop with nothing to close', () => {
		const stop = mark('stop', note(violin));
		expect(pairWedges([stop]).orphans).toEqual([stop]);
	});
});
