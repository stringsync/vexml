import { describe, expect, test } from 'bun:test';
import {
	DEFAULT_BEND_RANGE,
	DEFAULT_NOTE_EXPRESSION,
	evalPitchCurve,
	evalVibrato,
	GRACE_DURATION_MS,
	MAX_BEND_RANGE,
	MELODIC_CHANNELS,
	MIN_AFTER_DELAY_MS,
	MIN_GATE_MS,
	PEDAL_BOUNDARY_EPS_MS,
	PEDAL_CC,
	PITCH_WHEEL_CENTER,
	parsePitchToMidi,
	SOFT_PEDAL_ATTENUATION,
	semitonesToPitchBend14,
	semitonesToPitchWheel14,
	VoiceScheduler,
} from '@stringsync/vexml/playback';

describe('@stringsync/vexml/playback', () => {
	test('resolves the subpath export and exposes scheduler, constants, and MIDI math', () => {
		expect(VoiceScheduler).toBeFunction();
		expect(DEFAULT_NOTE_EXPRESSION.velocity).toBeGreaterThan(0);
		expect(GRACE_DURATION_MS).toBe(80);
		expect(MIN_GATE_MS).toBe(15);
		expect(MIN_AFTER_DELAY_MS).toBe(20);
		expect(PEDAL_BOUNDARY_EPS_MS).toBe(0.5);
		expect(SOFT_PEDAL_ATTENUATION).toBe(0.25);
		expect(DEFAULT_BEND_RANGE).toBe(2);
		expect(MAX_BEND_RANGE).toBe(24);
		expect(PITCH_WHEEL_CENTER).toBe(8192);
		expect(PEDAL_CC).toEqual({ damper: 64, sostenuto: 66, soft: 67 });
		expect(MELODIC_CHANNELS).toHaveLength(15);
		expect(parsePitchToMidi('A/4')).toBe(69);
		expect(evalPitchCurve([{ offset: 0, semitones: 2 }], 0.5, false)).toBe(2);
		expect(
			evalVibrato({ depthSemitones: 0.5, rateHz: 5, delay: 0 }, 50, 500),
		).toBeCloseTo(0.5, 6);
		expect(semitonesToPitchBend14(2, 2)).toBe(8191);
		expect(semitonesToPitchWheel14(0)).toBe(PITCH_WHEEL_CENTER);
	});
});
