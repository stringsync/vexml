import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import type { MeasureInfo, TempoCue } from './sequence';
import { TempoMap } from './tempo-map';
import { type TempoPass, TempoPlanner } from './tempo-planner';

describe('TempoPlanner', () => {
	it('glides a rit. onto the slower rate that ends it', () => {
		const at = rates([
			{ tempoBpm: 120, tempoCues: [rit(0)] },
			{},
			{ tempoBpm: 60 },
		]);
		expect(at(0)).toBeCloseTo(120, 1);
		expect(at(4)).toBeCloseTo(90, 1);
		expect(at(7.99)).toBeCloseTo(60, 0);
		expect(at(9)).toBeCloseTo(60, 6);
	});

	it('slows by the default ratio when the mark that ends it is no slower', () => {
		const at = rates([
			{ tempoBpm: 120, tempoCues: [rit(0)] },
			{ tempoBpm: 144 },
		]);
		expect(at(3.99)).toBeCloseTo(90, 0);
		expect(at(4.5)).toBeCloseTo(144, 6);
	});

	it('gives the stated tempo back at "a tempo", and the opening one at "Tempo I"', () => {
		const at = rates([
			{ tempoBpm: 120 },
			{ tempoBpm: 100, tempoCues: [rit(0)] },
			{ tempoCues: [{ type: 'a-tempo', beat: 0 }] },
			{ tempoCues: [{ type: 'tempo-primo', beat: 0 }] },
		]);
		expect(at(7.99)).toBeCloseTo(75, 0);
		expect(at(9)).toBeCloseTo(100, 6);
		expect(at(13)).toBeCloseTo(120, 6);
	});

	it('stops slowing where a dashed line ends and stays there until the next mark', () => {
		const at = rates([
			{
				tempoBpm: 100,
				tempoCues: [{ ...rit(0), until: { measureIndex: 0, beat: 2 } }],
			},
			{},
			{ tempoCues: [{ type: 'a-tempo', beat: 0 }] },
		]);
		expect(at(1)).toBeCloseTo(87.5, 1);
		expect(at(2.5)).toBeCloseTo(75, 6);
		expect(at(7.5)).toBeCloseTo(75, 6);
		expect(at(8.5)).toBeCloseTo(100, 6);
	});

	it('slows to the end of the score, and only briefly when a lone rit. has long to run', () => {
		const closing = rates([{ tempoBpm: 100 }, { tempoCues: [rit(0)] }]);
		expect(closing(7.99)).toBeCloseTo(75, 0);

		const lone = rates([
			{ tempoBpm: 100, tempoCues: [rit(0)] },
			...Array.from({ length: 20 }, () => ({})),
		]);
		expect(lone(7.99)).toBeCloseTo(75, 0);
		expect(lone(8.5)).toBeCloseTo(100, 6);
	});

	it('takes the instruction repeated while it runs as one change, at its strongest', () => {
		const at = rates([
			{ tempoBpm: 100, tempoCues: [rit(0), rit(0)] },
			{ tempoCues: [{ type: 'glide', ratio: 0.5, beat: 0 }] },
			{ tempoCues: [{ type: 'a-tempo', beat: 0 }] },
		]);
		expect(at(4)).toBeCloseTo(75, 1);
		expect(at(7.99)).toBeCloseTo(50, 0);
	});

	it('turns a rit. into an accel. from the rate it reached', () => {
		const at = rates([
			{ tempoBpm: 120, tempoCues: [rit(0)] },
			{ tempoCues: [{ type: 'glide', ratio: 4 / 3, beat: 0 }] },
		]);
		expect(at(4)).toBeCloseTo(90, 1);
		expect(at(7.99)).toBeCloseTo(120, 0);
	});

	it('starts a repeated passage at its own tempo after a closing rit.', () => {
		const measures = [{ tempoBpm: null }, { tempoCues: [rit(0)] }];
		const at = rates(measures, [0, 1, 0, 1]);
		expect(at(7.99)).toBeCloseTo(90, 0);
		expect(at(9)).toBeCloseTo(120, 6);
		expect(at(15.99)).toBeCloseTo(90, 0);
	});

	it('times the music the same with a gap inside a glide', () => {
		const measures = [
			{ tempoBpm: 120, tempoCues: [rit(0)] },
			{},
			{ tempoBpm: 60 },
		];
		const plain = map(measures);
		const gapped = map([
			measures[0] ?? {},
			{ beats: 1, gapMs: 3000 },
			...measures.slice(1),
		]);
		expect(gapped.msAt(4)).toBeCloseTo(plain.msAt(4), 6);
		expect(gapped.msAt(5) - gapped.msAt(4)).toBeCloseTo(3000, 6);
		expect(gapped.msAt(13)).toBeCloseTo(plain.msAt(12) + 3000, 6);
	});

	it('stretches only the beats a hold covers, at the rate a glide has reached there', () => {
		const hold = { startBeat: 3, endBeat: 4, extraBeats: 1 };
		const steady = map([{ tempoBpm: 60, holds: [hold] }, {}]);
		expect(steady.msAt(3)).toBeCloseTo(3000, 6);
		expect(steady.msAt(4)).toBeCloseTo(5000, 6);
		expect(steady.msAt(5)).toBeCloseTo(6000, 6);

		const measures = [{ tempoBpm: 60, tempoCues: [rit(0)] }, {}];
		const plain = map(measures);
		const held = map([{ ...measures[0], holds: [hold] }, {}]);
		expect(held.msAt(3)).toBeCloseTo(plain.msAt(3), 6);
		expect(held.msAt(4) - held.msAt(3)).toBeCloseTo(
			2 * (plain.msAt(4) - plain.msAt(3)),
			6,
		);
		expect(held.msAt(8) - held.msAt(4)).toBeCloseTo(
			plain.msAt(8) - plain.msAt(4),
			6,
		);
	});
});

const rit = (beat: number): TempoCue => ({ type: 'glide', ratio: 0.75, beat });

function map(measures: Partial<MeasureInfo>[], order?: number[]): TempoMap {
	const visits = new Map<number, number>();
	let startBeat = 0;
	const passes = (order ?? measures.map((_, i) => i)).map(
		(index): TempoPass => {
			const measure: MeasureInfo = {
				index,
				beats: 4,
				tempoBpm: null,
				jumps: [],
				systemRect: new Rect(0, 0, 0, 0),
				...measures[index],
			};
			const visit = (visits.get(index) ?? 0) + 1;
			visits.set(index, visit);
			const pass = {
				measure,
				visit,
				startBeat,
				endBeat: startBeat + measure.beats,
				playedBeats: measure.beats,
			};
			startBeat = pass.endBeat;
			return pass;
		},
	);
	return new TempoMap(new TempoPlanner(passes).segments());
}

function rates(measures: Partial<MeasureInfo>[], order?: number[]) {
	const tempo = map(measures, order);
	return (beat: number) =>
		(0.001 * 60000) / (tempo.msAt(beat + 0.001) - tempo.msAt(beat));
}
