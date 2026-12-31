import { describe, expect, it } from 'bun:test';
import { MeasureSequenceIterator } from './measure-sequence-iterator';
import type { Jump } from './sequence';

// ── MeasureSequenceIterator (ported from legacy vexml) ──

function order(measures: Array<{ index: number; jumps: Jump[] }>): number[] {
	return [...new MeasureSequenceIterator(measures)];
}

describe('MeasureSequenceIterator', () => {
	it('iterator: empty when there are no measures', () => {
		expect(order([])).toEqual([]);
	});

	it('iterator: same as input when there are no repeats', () => {
		expect(
			order([
				{ index: 0, jumps: [] },
				{ index: 1, jumps: [] },
				{ index: 2, jumps: [] },
			]),
		).toEqual([0, 1, 2]);
	});

	it('iterator: repeats a single measure', () => {
		expect(
			order([
				{
					index: 0,
					jumps: [{ type: 'repeatstart' }, { type: 'repeatend', times: 1 }],
				},
			]),
		).toEqual([0, 0]);
	});

	it('iterator: repeats a single measure multiple times', () => {
		expect(
			order([
				{
					index: 0,
					jumps: [{ type: 'repeatstart' }, { type: 'repeatend', times: 3 }],
				},
			]),
		).toEqual([0, 0, 0, 0]);
	});

	it('iterator: repeats a single measure when the start is not at the beginning', () => {
		expect(
			order([
				{ index: 0, jumps: [] },
				{ index: 1, jumps: [{ type: 'repeatstart' }] },
				{ index: 2, jumps: [{ type: 'repeatend', times: 1 }] },
			]),
		).toEqual([0, 1, 2, 1, 2]);
	});

	it('iterator: repeats multiple measures', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{ index: 1, jumps: [{ type: 'repeatend', times: 1 }] },
			]),
		).toEqual([0, 1, 0, 1]);
	});

	it('iterator: repeats multiple measures multiple times', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{ index: 1, jumps: [{ type: 'repeatend', times: 2 }] },
			]),
		).toEqual([0, 1, 0, 1, 0, 1]);
	});

	it('iterator: repeats endings', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{
					index: 1,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 1 }],
				},
				{ index: 2, jumps: [] },
			]),
		).toEqual([0, 1, 0, 2]);
	});

	it('iterator: repeats multiple endings', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{
					index: 1,
					jumps: [{ type: 'repeatending', times: 2, last: true, number: 1 }],
				},
				{ index: 2, jumps: [] },
			]),
		).toEqual([0, 1, 0, 1, 0, 2]);
	});

	it('iterator: handles implicit start repeats', () => {
		expect(
			order([
				{ index: 0, jumps: [] },
				{ index: 1, jumps: [{ type: 'repeatend', times: 1 }] },
			]),
		).toEqual([0, 1, 0, 1]);
	});

	it('iterator: handles multiple implicit start repeats', () => {
		expect(
			order([
				{ index: 0, jumps: [] },
				{ index: 1, jumps: [{ type: 'repeatend', times: 1 }] },
				{ index: 2, jumps: [{ type: 'repeatend', times: 1 }] },
			]),
		).toEqual([0, 1, 0, 1, 2, 0, 1, 2]);
	});

	it('iterator: does not re-take an exhausted bar-1 implicit-start repeat on a later implicit-start return', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatend', times: 1 }] },
				{ index: 1, jumps: [] },
				{ index: 2, jumps: [{ type: 'repeatend', times: 1 }] },
				{ index: 3, jumps: [] },
			]),
		).toEqual([0, 0, 1, 2, 0, 1, 2, 3]);
	});

	it('iterator: replays an explicit inner repeat during each pass of an outer implicit-start repeat', () => {
		expect(
			order([
				{ index: 0, jumps: [] },
				{ index: 1, jumps: [{ type: 'repeatstart' }] },
				{ index: 2, jumps: [{ type: 'repeatend', times: 1 }] },
				{ index: 3, jumps: [{ type: 'repeatend', times: 1 }] },
			]),
		).toEqual([0, 1, 2, 1, 2, 3, 0, 1, 2, 1, 2, 3]);
	});

	it('iterator: handles a repeat ending with an implicit start', () => {
		expect(
			order([
				{ index: 0, jumps: [] },
				{
					index: 1,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 1 }],
				},
				{ index: 2, jumps: [] },
			]),
		).toEqual([0, 1, 0, 2]);
	});

	it('iterator: continues past a repeat block', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{ index: 1, jumps: [{ type: 'repeatend', times: 1 }] },
				{ index: 2, jumps: [] },
				{ index: 3, jumps: [] },
			]),
		).toEqual([0, 1, 0, 1, 2, 3]);
	});

	it('iterator: handles a standalone repeat start with no matching end', () => {
		expect(
			order([
				{ index: 0, jumps: [] },
				{ index: 1, jumps: [{ type: 'repeatstart' }] },
				{ index: 2, jumps: [] },
			]),
		).toEqual([0, 1, 2]);
	});

	it('iterator: handles two non-nested repeats in sequence', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{ index: 1, jumps: [{ type: 'repeatend', times: 1 }] },
				{ index: 2, jumps: [{ type: 'repeatstart' }] },
				{ index: 3, jumps: [{ type: 'repeatend', times: 1 }] },
			]),
		).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
	});

	it('iterator: replays an inner repeat during each pass of an outer repeat', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{ index: 1, jumps: [{ type: 'repeatstart' }] },
				{ index: 2, jumps: [{ type: 'repeatend', times: 1 }] },
				{ index: 3, jumps: [{ type: 'repeatend', times: 1 }] },
			]),
		).toEqual([0, 1, 2, 1, 2, 3, 0, 1, 2, 1, 2, 3]);
	});

	it('iterator: plays the 1st ending N times before advancing to the 2nd ending', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{
					index: 1,
					jumps: [{ type: 'repeatending', times: 2, last: true, number: 1 }],
				},
				{
					index: 2,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 3 }],
				},
				{ index: 3, jumps: [] },
			]),
		).toEqual([0, 1, 0, 1, 0, 2, 3]);
	});

	it('iterator: plays three endings in order, each once', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{
					index: 1,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 1 }],
				},
				{
					index: 2,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 2 }],
				},
				{
					index: 3,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 3 }],
				},
				{ index: 4, jumps: [] },
			]),
		).toEqual([0, 1, 0, 2, 0, 3, 4]);
	});

	it('iterator: plays a multi-measure ending through before jumping back', () => {
		// M2-M3 are one first ending, M4-M5 one second ending: the back-jump happens at the
		// run's last measure, not at every measure it covers.
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{
					index: 1,
					jumps: [{ type: 'repeatending', times: 1, last: false, number: 1 }],
				},
				{
					index: 2,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 1 }],
				},
				{
					index: 3,
					jumps: [{ type: 'repeatending', times: 1, last: false, number: 2 }],
				},
				{
					index: 4,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 2 }],
				},
				{ index: 5, jumps: [] },
			]),
		).toEqual([0, 1, 2, 0, 3, 4, 5]);
	});

	it('iterator: skips every measure of an exhausted multi-measure ending', () => {
		// On the second pass the whole first ending (M2-M3) is skipped, not just its last
		// measure; otherwise the second pass would replay part of the first ending.
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{
					index: 1,
					jumps: [{ type: 'repeatending', times: 2, last: false, number: 1 }],
				},
				{
					index: 2,
					jumps: [{ type: 'repeatending', times: 2, last: true, number: 1 }],
				},
				{
					index: 3,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 3 }],
				},
				{ index: 4, jumps: [] },
			]),
		).toEqual([0, 1, 2, 0, 1, 2, 0, 3, 4]);
	});

	it('iterator: starts a new volta group when an ending number restarts', () => {
		// repeats_nested.musicxml: an outer block (M1) holding an inner one (M2), each closing
		// with its own 1st/2nd endings. M3-M6 are four consecutive ending measures with no plain
		// measure between them, so only the numbering restarting at 1 on M5 separates the outer
		// group from the inner one. Each pass of the outer block replays the inner block whole.
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{ index: 1, jumps: [{ type: 'repeatstart' }] },
				{
					index: 2,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 1 }],
				},
				{
					index: 3,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 2 }],
				},
				{
					index: 4,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 1 }],
				},
				{
					index: 5,
					jumps: [{ type: 'repeatending', times: 1, last: true, number: 2 }],
				},
			]),
		).toEqual([0, 1, 2, 1, 3, 4, 0, 1, 2, 1, 3, 5]);
	});

	it('iterator: treats a repeatend with times: 0 as a no-op', () => {
		expect(
			order([
				{ index: 0, jumps: [{ type: 'repeatstart' }] },
				{ index: 1, jumps: [{ type: 'repeatend', times: 0 }] },
			]),
		).toEqual([0, 1]);
	});

	const m = (jumps: Jump[], index = 0) => ({ index, jumps });

	it('iterator: D.C. returns to the start without taking repeats', () => {
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m([{ type: 'repeatend', times: 1 }], 1),
				m([{ type: 'dacapo' }], 2),
			]),
		).toEqual([0, 1, 0, 1, 2, 0, 1, 2]);
	});

	it('iterator: D.C. al Fine stops at the fine', () => {
		expect(
			order([m([], 0), m([{ type: 'fine' }], 1), m([{ type: 'dacapo' }], 2)]),
		).toEqual([0, 1, 2, 0, 1]);
	});

	it('iterator: D.S. al Coda jumps to the segno, then the coda', () => {
		expect(
			order([
				m([], 0),
				m([{ type: 'segno', id: 's' }], 1),
				m(
					[
						{ type: 'tocoda', id: 'c' },
						{ type: 'dalsegno', id: 's' },
					],
					2,
				),
				m([], 3),
				m([{ type: 'coda', id: 'c' }], 4),
			]),
		).toEqual([0, 1, 2, 1, 2, 4]);
	});

	it('iterator: ignores a jump with no landmark, and tocoda before a jump', () => {
		expect(
			order([
				m([{ type: 'tocoda', id: 'c' }], 0),
				m([{ type: 'dalsegno', id: 's' }], 1),
				m([{ type: 'coda', id: 'c' }], 2),
			]),
		).toEqual([0, 1, 2]);
	});

	it('iterator: replays a backward repeat after D.C. when afterJump is true', () => {
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m([{ type: 'repeatend', times: 1, afterJump: true }], 1),
				m([{ type: 'dacapo' }], 2),
			]),
		).toEqual([0, 1, 0, 1, 2, 0, 1, 0, 1, 2]);
	});

	it('iterator: replays an implicit-start backward repeat after D.C. when afterJump is true', () => {
		expect(
			order([
				m([{ type: 'repeatend', times: 1, afterJump: true }], 0),
				m([{ type: 'dacapo' }], 1),
			]),
		).toEqual([0, 0, 1, 0, 0, 1]);
	});

	it('iterator: replays a volta after D.C. when its ending carries afterJump', () => {
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m(
					[
						{
							type: 'repeatending',
							times: 1,
							last: true,
							number: 1,
							afterJump: true,
						},
					],
					1,
				),
				m(
					[
						{ type: 'repeatending', times: 1, last: true, number: 2 },
						{ type: 'fine' },
					],
					2,
				),
				m([{ type: 'dacapo' }], 3),
			]),
		).toEqual([0, 1, 0, 2, 3, 0, 1, 0, 2]);
	});

	it('iterator: honors time-only passes on tocoda, fine, and dacapo', () => {
		// M1 repeats twice before D.S. (visits 1 and 2); tocoda has passes: [3] so it waits
		// until the post-D.S. pass instead of firing on visit 2.
		expect(
			order([
				m([{ type: 'segno', id: 's' }, { type: 'repeatstart' }], 0),
				m(
					[
						{ type: 'repeatend', times: 1 },
						{ type: 'tocoda', id: 'c', passes: [3] },
					],
					1,
				),
				m([{ type: 'dalsegno', id: 's' }], 2),
				m([{ type: 'coda', id: 'c' }], 3),
			]),
		).toEqual([0, 1, 0, 1, 2, 0, 1, 3]);

		// fine with passes: [2] stops on the second visit even without a D.C./D.S. jump.
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m(
					[
						{ type: 'repeatend', times: 1 },
						{ type: 'fine', passes: [2] },
					],
					1,
				),
				m([], 2),
			]),
		).toEqual([0, 1, 0, 1]);

		// dacapo with passes: [2] jumps on the second visit through the measure.
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m([{ type: 'repeatend', times: 1 }], 1),
				m([{ type: 'dacapo', passes: [2] }], 2),
			]),
		).toEqual([0, 1, 0, 1, 2]);
	});

	it('iterator: attaches fineEndBeat only to the stopping pass in passes()', () => {
		const passes = new MeasureSequenceIterator([
			m([], 0),
			m([{ type: 'fine', endBeat: 2 }], 1),
			m([{ type: 'dacapo' }], 2),
		]).passes();
		expect(passes).toEqual([
			{ index: 0, visit: 1 },
			{ index: 1, visit: 1 },
			{ index: 2, visit: 1 },
			{ index: 0, visit: 2 },
			{ index: 1, visit: 2, fineEndBeat: 2 },
		]);
	});

	it('iterator: plays a plain repeat inside a coda while skipping repeats before tocoda', () => {
		expect(
			order([
				m([{ type: 'segno', id: 's' }, { type: 'repeatstart' }], 0),
				m(
					[
						{ type: 'repeatend', times: 1 },
						{ type: 'tocoda', id: 'k' },
					],
					1,
				),
				m([{ type: 'dalsegno', id: 's' }], 2),
				m([{ type: 'coda', id: 'k' }, { type: 'repeatstart' }], 3),
				m([{ type: 'repeatend', times: 1 }], 4),
				m([], 5),
			]),
		).toEqual([0, 1, 0, 1, 2, 0, 1, 3, 4, 3, 4, 5]);
	});

	it('iterator: plays a volta inside a coda after D.C. al Coda', () => {
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m(
					[
						{ type: 'repeatend', times: 1 },
						{ type: 'tocoda', id: 'k' },
					],
					1,
				),
				m([{ type: 'dacapo' }], 2),
				m([{ type: 'coda', id: 'k' }, { type: 'repeatstart' }], 3),
				m([{ type: 'repeatending', times: 2, last: true, number: 1 }], 4),
				m([{ type: 'repeatending', times: 1, last: true, number: 3 }], 5),
				m([], 6),
			]),
		).toEqual([0, 1, 0, 1, 2, 0, 1, 3, 4, 3, 4, 3, 5, 6]);
	});

	it('iterator: still honors fine inside a coda after clearing return repeat-skipping', () => {
		expect(
			order([
				m([{ type: 'tocoda', id: 'k' }], 0),
				m([{ type: 'dacapo' }], 1),
				m([{ type: 'coda', id: 'k' }, { type: 'repeatstart' }], 2),
				m([{ type: 'repeatend', times: 1 }], 3),
				m([{ type: 'fine' }], 4),
				m([], 5),
			]),
		).toEqual([0, 1, 0, 2, 3, 2, 3, 4]);
	});

	it('iterator: does not back-jump on a lone ending with times: 0', () => {
		expect(
			order([
				m([], 0),
				m([{ type: 'repeatending', times: 0, last: true, number: 2 }], 1),
				m([], 2),
			]),
		).toEqual([0, 1, 2]);
	});

	it('iterator: does not pop an enclosing repeatstart for a lone non-repeating ending', () => {
		expect(
			order([
				m([], 0),
				m([{ type: 'repeatstart' }], 1),
				m([{ type: 'repeatending', times: 0, last: true, number: 2 }], 2),
				m([{ type: 'repeatend', times: 1 }], 3),
			]),
		).toEqual([0, 1, 2, 3, 1, 2, 3]);
	});

	it('iterator: absorbs a backward repeat placed after a non-repeating 1st ending before the 2nd ending', () => {
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m([], 1),
				m([{ type: 'repeatending', times: 0, last: true, number: 1 }], 2),
				m([{ type: 'repeatend', times: 1 }], 3),
				m([{ type: 'repeatending', times: 0, last: true, number: 2 }], 4),
				m([], 5),
			]),
		).toEqual([0, 1, 2, 3, 0, 1, 4, 5]);
	});

	it('iterator: keeps an outer repeatend separate after an inner volta whose 2nd ending has times: 0', () => {
		expect(
			order([
				m([{ type: 'repeatstart' }], 0),
				m([{ type: 'repeatstart' }], 1),
				m([{ type: 'repeatending', times: 1, last: true, number: 1 }], 2),
				m([{ type: 'repeatending', times: 0, last: true, number: 2 }], 3),
				m([{ type: 'repeatend', times: 1 }], 4),
				m([], 5),
			]),
		).toEqual([0, 1, 2, 1, 3, 4, 0, 1, 2, 1, 3, 4, 5]);
	});
});
