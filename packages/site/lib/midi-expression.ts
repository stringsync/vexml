import type {
	AttackStyle,
	PitchPoint,
	PlaybackTechnique,
	VibratoSpec,
} from '@stringsync/vexml';
import type { VoiceExpression } from './instrument';

/** Default MIDI pitch-bend sensitivity configured via RPN 0,0 on every melodic channel. */
export const PITCH_BEND_RANGE_SEMITONES = 24;
/** Center 14-bit MIDI pitch-wheel value (0 semitone shift). */
export const PITCH_WHEEL_CENTER = 8192;
/** Neutral value for bipolar MIDI sound controllers (CC 72, CC 73, CC 74). */
export const NEUTRAL_CC = 64;

const DEFAULT_MIDI_VELOCITY = 100;
const VIBRATO_FADE_MS = 50;

const LETTER_SEMITONES: Readonly<Record<string, number>> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

export interface TimbreCcs {
	readonly attackCc: number;
	readonly releaseCc: number;
	readonly brightnessCc: number;
}

/**
 * Parses a vexflow key ("C#/4", "Bb/3", "F##/5") or plain note name ("C#4")
 * to its clamped 0-127 MIDI note number, or null when invalid.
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

/** Maps a normalized [0, 1] expression velocity onto MIDI velocity [1, 127]. */
export function velocityToMidi(velocity?: number): number {
	if (velocity === undefined) {
		return DEFAULT_MIDI_VELOCITY;
	}
	return clamp(Math.round(clamp(velocity, 0, 1) * 127), 1, 127);
}

/** Converts a semitone offset into a 14-bit MIDI pitch-wheel value in [0, 16383]. */
export function semitonesToPitchWheel14(
	semitones: number,
	bendRange = PITCH_BEND_RANGE_SEMITONES,
): number {
	const normalized = clamp(semitones / bendRange, -1, 1);
	return clamp(Math.round(PITCH_WHEEL_CENTER + normalized * 8191), 0, 16383);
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
	return stepped ? Math.round(value) : value;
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
	const rateHz = clamp(vibrato.rateHz, 0.5, 20);
	return (
		vibrato.depthSemitones *
		fade *
		Math.sin((2 * Math.PI * rateHz * activeMs) / 1000)
	);
}

/**
 * Maps VexML attack style, techniques, and let-ring onto GS/SoundFont2 MIDI
 * Sound Controllers: CC73 (Attack Time), CC72 (Release Time), CC74 (Brightness).
 * Neutral value for all three is 64.
 */
export function resolveTimbreCcs(expression?: VoiceExpression): TimbreCcs {
	let attackCc = NEUTRAL_CC;
	let releaseCc = NEUTRAL_CC;
	let brightnessCc = NEUTRAL_CC;

	if (!expression) {
		return { attackCc, releaseCc, brightnessCc };
	}

	const attack: AttackStyle = expression.attack ?? 'normal';
	switch (attack) {
		case 'legato':
			attackCc = 78;
			brightnessCc = 54;
			break;
		case 'hammer-on':
			attackCc = 80;
			brightnessCc = 48;
			break;
		case 'pull-off':
			attackCc = 78;
			brightnessCc = 50;
			break;
		case 'tap':
			attackCc = 74;
			brightnessCc = 56;
			break;
		case 'ghost':
			attackCc = 78;
			releaseCc = 52;
			brightnessCc = 38;
			break;
		case 'muted':
			attackCc = 64;
			releaseCc = 32;
			brightnessCc = 20;
			break;
		case 'normal':
			break;
	}

	const techniques: readonly PlaybackTechnique[] = expression.techniques ?? [];
	const has = (tech: PlaybackTechnique) => techniques.includes(tech);

	if (has('palm-mute') && attack !== 'muted') {
		releaseCc = Math.min(releaseCc, 42);
		brightnessCc = Math.min(brightnessCc, 28);
	}
	if (has('pizzicato') || has('stopped')) {
		releaseCc = Math.min(releaseCc, 44);
		brightnessCc = Math.min(brightnessCc, 42);
	}
	if (has('staccato') || has('staccatissimo') || has('spiccato')) {
		releaseCc = Math.min(releaseCc, 46);
	}
	if (has('harmonic-natural') || has('harmonic-artificial')) {
		attackCc = Math.max(attackCc, 78);
		releaseCc = Math.max(releaseCc, 118);
	}
	if (expression.letRing) {
		releaseCc = Math.max(releaseCc, 122);
	}

	return { attackCc, releaseCc, brightnessCc };
}

/** Whether a note needs a dedicated MIDI channel to avoid bending or filtering chord neighbors. */
export function needsDedicatedChannel(expression?: VoiceExpression): boolean {
	if (!expression) {
		return false;
	}
	if ((expression.pitchCurve?.length ?? 0) > 0 || expression.vibrato) {
		return true;
	}
	const ccs = resolveTimbreCcs(expression);
	return (
		ccs.attackCc !== NEUTRAL_CC ||
		ccs.releaseCc !== NEUTRAL_CC ||
		ccs.brightnessCc !== NEUTRAL_CC
	);
}

/** Whether a note needs continuous pitch-wheel modulation while sounding. */
export function hasPitchModulation(expression?: VoiceExpression): boolean {
	if (!expression) {
		return false;
	}
	return (
		(expression.pitchCurve?.length ?? 0) > 0 ||
		(expression.vibrato !== null && expression.vibrato !== undefined)
	);
}

export function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
