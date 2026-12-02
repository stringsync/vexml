import type { PedalKind, PitchPoint, VibratoSpec } from './playback-expression';

/** Standard General MIDI pitch-bend sensitivity in semitones. */
export const DEFAULT_BEND_RANGE = 2;

/** Upper bound for RPN pitch-bend sensitivity in semitones (two octaves). */
export const MAX_BEND_RANGE = 24;

/** Center 14-bit unsigned MIDI pitch-wheel value (zero semitone shift). */
export const PITCH_WHEEL_CENTER = 8192;

/** MIDI continuous controller numbers for each piano pedal kind. */
export const PEDAL_CC = {
	damper: 64,
	sostenuto: 66,
	soft: 67,
} as const satisfies Readonly<Record<PedalKind, number>>;

/** General MIDI melodic channel indices (0..15, skipping percussion channel 9). */
export const MELODIC_CHANNELS: readonly number[] = Object.freeze([
	0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15,
]);

const VIBRATO_FADE_MS = 50;
const MIN_VIBRATO_RATE_HZ = 0.5;
const MAX_VIBRATO_RATE_HZ = 20;

const LETTER_SEMITONES: Readonly<Record<string, number>> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

/**
 * Parses a vexflow key ("C#/4", "Bb/3", "F##/5") or plain note name ("C#4")
 * to its clamped 0..127 MIDI note number, or null when invalid.
 */
export function parsePitchToMidi(pitch: string): number | null {
	const match = /^([A-Ga-g])([#b]{0,2})\/?(-?\d+)$/.exec(pitch.trim());
	if (!match) {
		return null;
	}
	const letter = match[1]?.toUpperCase() ?? '';
	const accidental = match[2] ?? '';
	const octave = Number(match[3]);
	const base = LETTER_SEMITONES[letter];
	if (base === undefined || !Number.isFinite(octave)) {
		return null;
	}
	let alter = 0;
	for (const ch of accidental) {
		alter += ch === '#' ? 1 : -1;
	}
	return clamp(Math.round((octave + 1) * 12 + base + alter), 0, 127);
}

/**
 * Evaluates a note's pitch trajectory at normalized progress `offset` in [0, 1].
 * When `stepped` is true (glissando), rounds to discrete semitone steps.
 */
export function evalPitchCurve(
	curve: readonly PitchPoint[],
	offset: number,
	stepped: boolean,
): number {
	if (curve.length === 0) {
		return 0;
	}
	const first = curve[0];
	const last = curve.at(-1);
	if (!first || !last) {
		return 0;
	}
	let value: number;
	if (offset <= first.offset) {
		value = first.semitones;
	} else if (offset >= last.offset) {
		value = last.semitones;
	} else {
		value = last.semitones;
		for (let i = 0; i < curve.length - 1; i++) {
			const a = curve[i];
			const b = curve[i + 1];
			if (a && b && offset >= a.offset && offset <= b.offset) {
				const span = b.offset - a.offset;
				const frac = span > 0 ? (offset - a.offset) / span : 1;
				value = a.semitones + (b.semitones - a.semitones) * frac;
				break;
			}
		}
	}
	if (!stepped) {
		return value;
	}
	const rounded = Math.round(value);
	return rounded === 0 ? 0 : rounded;
}

/** Evaluates periodic pitch vibrato excursion in semitones at `elapsedMs`. */
export function evalVibrato(
	vibrato: VibratoSpec | null,
	elapsedMs: number,
	durationMs: number,
): number {
	if (!vibrato || durationMs <= 0 || vibrato.depthSemitones <= 0) {
		return 0;
	}
	const delayMs = clamp(vibrato.delay, 0, 1) * durationMs;
	if (elapsedMs < delayMs) {
		return 0;
	}
	const activeMs = elapsedMs - delayMs;
	const fade = Math.min(1, activeMs / VIBRATO_FADE_MS);
	const rateHz = clamp(
		vibrato.rateHz,
		MIN_VIBRATO_RATE_HZ,
		MAX_VIBRATO_RATE_HZ,
	);
	return (
		vibrato.depthSemitones *
		fade *
		Math.sin((2 * Math.PI * rateHz * activeMs) / 1000)
	);
}

/**
 * Converts a semitone offset into a signed 14-bit MIDI pitch-bend value
 * in [-8192, 8191].
 */
export function semitonesToPitchBend14(
	semitones: number,
	bendRange = DEFAULT_BEND_RANGE,
): number {
	if (bendRange <= 0) {
		return 0;
	}
	const normalized = clamp(semitones / bendRange, -1, 1);
	const encoded = clamp(Math.round(normalized * 8191), -8192, 8191);
	return encoded === 0 ? 0 : encoded;
}

/**
 * Converts a semitone offset into an unsigned 14-bit MIDI pitch-wheel value
 * in [0, 16383] centered at `PITCH_WHEEL_CENTER` (8192).
 */
export function semitonesToPitchWheel14(
	semitones: number,
	bendRange = DEFAULT_BEND_RANGE,
): number {
	if (bendRange <= 0) {
		return PITCH_WHEEL_CENTER;
	}
	const normalized = clamp(semitones / bendRange, -1, 1);
	return clamp(Math.round(PITCH_WHEEL_CENTER + normalized * 8191), 0, 16383);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
