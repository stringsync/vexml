import { describe, expect, it } from 'bun:test';
import { TempoMap } from './tempo-map';

describe('TempoMap', () => {
	it('assumes 120 bpm when the score declares no tempo', () => {
		const tempo = new TempoMap([]);
		expect(tempo.msAt(4)).toBeCloseTo(2000);
		expect(tempo.beatsAt(2000)).toBeCloseTo(4);
	});

	it('honors a mid-piece tempo change, and converts back to the beat it started from', () => {
		const tempo = new TempoMap([
			{ startBeat: 0, endBeat: 4, bpm: 120 },
			{ startBeat: 4, endBeat: 8, bpm: 60 },
		]);
		// A beat takes 500 ms at 120 bpm and 1000 ms at 60, which is where these times come from.
		expect(tempo.msAt(4)).toBeCloseTo(2000);
		expect(tempo.msAt(6)).toBeCloseTo(4000);
		expect(tempo.msAt(8)).toBeCloseTo(6000);
		expect(tempo.beatsAt(4000)).toBeCloseTo(6);
		expect(tempo.beatsAt(tempo.msAt(6.5))).toBeCloseTo(6.5);
	});

	it('extrapolates past the last segment at its rate', () => {
		const tempo = new TempoMap([{ startBeat: 0, endBeat: 4, bpm: 120 }]);
		expect(tempo.msAt(6)).toBeCloseTo(3000);
		expect(tempo.beatsAt(3000)).toBeCloseTo(6);
	});

	it('handles mid-measure rate splits cleanly in both directions', () => {
		const tempo = new TempoMap([
			{ startBeat: 0, endBeat: 2, bpm: 60 },
			{ startBeat: 2, endBeat: 4, bpm: 120 },
		]);
		expect(tempo.msAt(2)).toBeCloseTo(2000);
		expect(tempo.msAt(3)).toBeCloseTo(2500);
		expect(tempo.msAt(4)).toBeCloseTo(3000);
		expect(tempo.beatsAt(2500)).toBeCloseTo(3);
	});

	it('glides evenly over beats between two rates, slower than an even average', () => {
		const tempo = new TempoMap([
			{ startBeat: 0, endBeat: 4, bpm: 120, endBpm: 60 },
			{ startBeat: 4, endBeat: 8, bpm: 60 },
		]);
		// The integral of 60000 / (120 - 15b) over 4 beats is 4000 ln 2.
		expect(tempo.msAt(4)).toBeCloseTo(4000 * Math.LN2);
		expect(tempo.msAt(8)).toBeCloseTo(4000 * Math.LN2 + 4000);
		expect(tempo.msAt(1) - tempo.msAt(0)).toBeLessThan(
			tempo.msAt(4) - tempo.msAt(3),
		);
	});

	it('inverts and never runs backwards through glides either way, and past the last one', () => {
		const tempo = new TempoMap([
			{ startBeat: 0, endBeat: 4, bpm: 120, endBpm: 60 },
			{ startBeat: 4, endBeat: 5, bpm: 24 },
			{ startBeat: 5, endBeat: 9, bpm: 60, endBpm: 60.000001 },
			{ startBeat: 9, endBeat: 12, bpm: 60, endBpm: 180 },
		]);
		const beats = Array.from({ length: 113 }, (_, i) => i / 8);
		const times = beats.map((beat) => tempo.msAt(beat));
		expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
		expect(
			times.map((ms) => Math.round(tempo.beatsAt(ms) * 1e9) / 1e9),
		).toEqual(beats);
		expect(tempo.msAt(15) - tempo.msAt(12)).toBeCloseTo(1000);
	});
});
