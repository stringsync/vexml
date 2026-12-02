import { describe, expect, test } from 'bun:test';
import {
	DEFAULT_BEND_RANGE,
	evalPitchCurve,
	evalVibrato,
	MAX_BEND_RANGE,
	MELODIC_CHANNELS,
	PEDAL_CC,
	PITCH_WHEEL_CENTER,
	parsePitchToMidi,
	semitonesToPitchBend14,
	semitonesToPitchWheel14,
} from './midi-math';

describe('midi-math constants', () => {
	test('exposes standard MIDI bend, pedal CC, and melodic channel constants', () => {
		expect(DEFAULT_BEND_RANGE).toBe(2);
		expect(MAX_BEND_RANGE).toBe(24);
		expect(PITCH_WHEEL_CENTER).toBe(8192);
		expect(PEDAL_CC).toEqual({ damper: 64, sostenuto: 66, soft: 67 });
		expect(MELODIC_CHANNELS).toEqual([
			0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15,
		]);
		expect(MELODIC_CHANNELS).not.toContain(9);
	});
});

describe('parsePitchToMidi', () => {
	test('parses vexflow keys, plain note names, double accidentals, and negative octaves', () => {
		expect(parsePitchToMidi('C/4')).toBe(60);
		expect(parsePitchToMidi('c#4')).toBe(61);
		expect(parsePitchToMidi(' Bb/3 ')).toBe(58);
		expect(parsePitchToMidi('F##/5')).toBe(79);
		expect(parsePitchToMidi('Ebb/4')).toBe(62);
		expect(parsePitchToMidi('C/-1')).toBe(0);
		expect(parsePitchToMidi('G/9')).toBe(127);
	});

	test('clamps out-of-range pitches to 0..127 and returns null for invalid input', () => {
		expect(parsePitchToMidi('C/-2')).toBe(0);
		expect(parsePitchToMidi('C/10')).toBe(127);
		expect(parsePitchToMidi('')).toBeNull();
		expect(parsePitchToMidi('H/4')).toBeNull();
		expect(parsePitchToMidi('C###/4')).toBeNull();
		expect(parsePitchToMidi('C/')).toBeNull();
	});
});

describe('evalPitchCurve', () => {
	test('returns 0 for an empty curve and clamps outside waypoint bounds', () => {
		expect(evalPitchCurve([], 0.5, false)).toBe(0);
		const curve = [
			{ offset: 0.2, semitones: 1 },
			{ offset: 0.8, semitones: 3 },
		];
		expect(evalPitchCurve(curve, 0, false)).toBe(1);
		expect(evalPitchCurve(curve, 1, false)).toBe(3);
	});

	test('interpolates linearly when smooth and rounds to semitones when stepped', () => {
		const curve = [
			{ offset: 0, semitones: 0 },
			{ offset: 0.5, semitones: 2 },
			{ offset: 1, semitones: -1 },
		];
		expect(evalPitchCurve(curve, 0.25, false)).toBeCloseTo(1, 6);
		expect(evalPitchCurve(curve, 0.75, false)).toBeCloseTo(0.5, 6);
		expect(evalPitchCurve(curve, 0.2, true)).toBe(1);
		expect(evalPitchCurve(curve, 0.1, true)).toBe(0);
		expect(evalPitchCurve(curve, 0.75, true)).toBe(1);
	});

	test('handles zero-span duplicate offsets cleanly', () => {
		const curve = [
			{ offset: 0, semitones: 0 },
			{ offset: 0.5, semitones: 0 },
			{ offset: 0.5, semitones: 2 },
			{ offset: 1, semitones: 2 },
		];
		expect(evalPitchCurve(curve, 0.5, false)).toBe(0);
		expect(evalPitchCurve(curve, 0.75, false)).toBe(2);
	});
});

describe('evalVibrato', () => {
	test('returns 0 when vibrato is null, depth <= 0, duration <= 0, or before delay', () => {
		expect(evalVibrato(null, 100, 500)).toBe(0);
		expect(
			evalVibrato({ depthSemitones: 0, rateHz: 5, delay: 0 }, 100, 500),
		).toBe(0);
		expect(
			evalVibrato({ depthSemitones: -0.5, rateHz: 5, delay: 0 }, 100, 500),
		).toBe(0);
		expect(
			evalVibrato({ depthSemitones: 0.5, rateHz: 5, delay: 0 }, 100, 0),
		).toBe(0);
		expect(
			evalVibrato({ depthSemitones: 0.5, rateHz: 5, delay: 0.5 }, 200, 500),
		).toBe(0);
	});

	test('fades in over 50ms and oscillates at the requested rate', () => {
		// At 5Hz, a quarter period is 50ms -> sin(pi/2) = 1 and fade = 1.
		const spec = { depthSemitones: 0.5, rateHz: 5, delay: 0 };
		expect(evalVibrato(spec, 50, 500)).toBeCloseTo(0.5, 6);
		// At 25ms, fade is 0.5 and sin(pi/4) = sqrt(2)/2.
		expect(evalVibrato(spec, 25, 500)).toBeCloseTo(0.5 * 0.5 * Math.SQRT1_2, 6);
	});

	test('clamps vibrato rateHz to [0.5, 20]', () => {
		// Low rate clamped to 0.5Hz: quarter period = 500ms -> sin(pi/2) = 1.
		expect(
			evalVibrato({ depthSemitones: 1, rateHz: 0.01, delay: 0 }, 500, 1000),
		).toBeCloseTo(1, 6);
		// High rate clamped to 20Hz: 5 full cycles at 250ms, 5.25 cycles at 262.5ms -> sin = 1.
		expect(
			evalVibrato({ depthSemitones: 1, rateHz: 200, delay: 0 }, 262.5, 1000),
		).toBeCloseTo(1, 6);
	});
});

describe('pitch-bend 14-bit encoding', () => {
	test('encodes signed 14-bit pitch bend within [-8192, 8191]', () => {
		expect(semitonesToPitchBend14(0)).toBe(0);
		expect(semitonesToPitchBend14(2, 2)).toBe(8191);
		expect(semitonesToPitchBend14(-2, 2)).toBe(-8191);
		expect(semitonesToPitchBend14(1, 2)).toBe(4096);
		expect(semitonesToPitchBend14(10, 2)).toBe(8191);
		expect(semitonesToPitchBend14(-10, 2)).toBe(-8191);
		expect(semitonesToPitchBend14(12, MAX_BEND_RANGE)).toBe(4096);
		expect(semitonesToPitchBend14(2, 0)).toBe(0);
	});

	test('encodes unsigned 14-bit pitch wheel within [0, 16383]', () => {
		expect(semitonesToPitchWheel14(0)).toBe(PITCH_WHEEL_CENTER);
		expect(semitonesToPitchWheel14(2, 2)).toBe(16383);
		expect(semitonesToPitchWheel14(-2, 2)).toBe(1);
		expect(semitonesToPitchWheel14(12, MAX_BEND_RANGE)).toBe(12288);
		expect(semitonesToPitchWheel14(-24, MAX_BEND_RANGE)).toBe(1);
		expect(semitonesToPitchWheel14(2, 0)).toBe(PITCH_WHEEL_CENTER);
	});
});
