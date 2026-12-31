import { describe, expect, test } from 'bun:test';
import {
	combinePitchCurves,
	DEFAULT_BEND_RANGE,
	DEFAULT_GATE,
	DEFAULT_NOTE_EXPRESSION,
	DEFAULT_PITCH_SAMPLE_STEP_MS,
	DEFAULT_VELOCITY,
	evalPitchCurve,
	evalVibrato,
	expandOrnament,
	GRACE_DURATION_MS,
	hasPitchModulation,
	isDefaultExpression,
	MAX_BEND_RANGE,
	MELODIC_CHANNELS,
	MIN_AFTER_DELAY_MS,
	MIN_GATE_MS,
	MIN_ORNAMENT_STEP_MS,
	MORDENT_STEP_MS,
	PEDAL_BOUNDARY_EPS_MS,
	PEDAL_CC,
	PITCH_WHEEL_CENTER,
	parsePitchToMidi,
	requiredBendRange,
	SOFT_PEDAL_ATTENUATION,
	samplePitchCurve,
	semitonesToPitchBend14,
	semitonesToPitchWheel14,
	TRILL_STEP_MS,
	TURN_STEP_MS,
	UNMEASURED_TREMOLO_STEP_MS,
	VoiceScheduler,
} from '@stringsync/vexml/playback';

describe('@stringsync/vexml/playback', () => {
	test('resolves the subpath export and exposes scheduler, constants, and MIDI math', () => {
		expect(VoiceScheduler).toBeFunction();
		expect(DEFAULT_VELOCITY).toBe(0.63);
		expect(DEFAULT_GATE).toBe(0.9);
		expect(DEFAULT_NOTE_EXPRESSION.velocity).toBe(DEFAULT_VELOCITY);
		expect(isDefaultExpression(DEFAULT_NOTE_EXPRESSION)).toBe(true);
		expect(GRACE_DURATION_MS).toBe(80);
		expect(MIN_GATE_MS).toBe(15);
		expect(MIN_AFTER_DELAY_MS).toBe(20);
		expect(PEDAL_BOUNDARY_EPS_MS).toBe(0.5);
		expect(SOFT_PEDAL_ATTENUATION).toBe(0.25);
		expect(DEFAULT_BEND_RANGE).toBe(2);
		expect(MAX_BEND_RANGE).toBe(24);
		expect(DEFAULT_PITCH_SAMPLE_STEP_MS).toBe(20);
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
		expect(hasPitchModulation(DEFAULT_NOTE_EXPRESSION)).toBe(false);
		expect(
			requiredBendRange([{ pitchCurve: [{ offset: 1, semitones: 3 }] }]),
		).toBe(3);
		expect(
			combinePitchCurves([
				{ duration: 500, pitchCurve: [{ offset: 0, semitones: 2 }] },
				{ duration: 500, pitchCurve: [{ offset: 1, semitones: 0 }] },
			]),
		).toHaveLength(4);
		expect(
			samplePitchCurve({ pitchCurve: [{ offset: 0, semitones: 2 }] }, 100),
		).toHaveLength(6);
		expect(TRILL_STEP_MS).toBe(75);
		expect(UNMEASURED_TREMOLO_STEP_MS).toBe(50);
		expect(MORDENT_STEP_MS).toBe(75);
		expect(TURN_STEP_MS).toBe(125);
		expect(MIN_ORNAMENT_STEP_MS).toBe(20);
		expect(
			expandOrnament(
				'C/4',
				{
					kind: 'mordent',
					count: null,
					stepMs: 75,
					upperPitch: null,
					lowerPitch: 'B/3',
					partnerPitches: [],
					startOn: 'principal',
				},
				500,
			).map((sub) => sub.pitches),
		).toEqual([['C/4'], ['B/3'], ['C/4']]);
	});
});
