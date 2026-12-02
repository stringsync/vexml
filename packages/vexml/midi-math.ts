import type { PedalKind, PitchPoint, VibratoSpec } from './playback-expression';

/** Standard General MIDI pitch-bend sensitivity in semitones. */
export const DEFAULT_BEND_RANGE = 2;

/** Upper bound for RPN pitch-bend sensitivity in semitones (two octaves). */
export const MAX_BEND_RANGE = 24;

/** Default sampling step in ms for pitch-bend automation curves. */
export const DEFAULT_PITCH_SAMPLE_STEP_MS = 20;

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

/** Minimal pitch-modulation fields shared by `NoteExpression` and `VoiceExpression`. */
export interface PitchModulationInput {
	readonly pitchCurve?: readonly PitchPoint[];
	readonly vibrato?: VibratoSpec | null;
}

/** Bounds for {@link requiredBendRange}. */
export interface RequiredBendRangeOptions {
	/** Minimum sensitivity in semitones (default `DEFAULT_BEND_RANGE` = 2). */
	readonly minRange?: number;
	/** Maximum sensitivity in semitones (default `MAX_BEND_RANGE` = 24). */
	readonly maxRange?: number;
}

/** One tied note segment passed to {@link combinePitchCurves}. */
export interface PitchCurveSegment {
	/** Duration of this segment in any positive linear unit (ms, beats, or seconds). */
	readonly duration: number;
	/** Normalized [0, 1] pitch trajectory over this segment (empty for flat 0 semitones). */
	readonly pitchCurve: readonly PitchPoint[];
}

/** Options for {@link samplePitchCurve}. */
export interface SamplePitchCurveOptions {
	/** Regular sampling step in milliseconds (default `DEFAULT_PITCH_SAMPLE_STEP_MS` = 20). */
	readonly stepMs?: number;
	/** MIDI pitch-bend sensitivity in semitones (default `DEFAULT_BEND_RANGE` = 2). */
	readonly bendRange?: number;
	/** Minimum ms spacing for deduplicating adjacent timestamps (default 0.5). */
	readonly minGapMs?: number;
}

/** One time-stamped pitch-bend automation sample returned by {@link samplePitchCurve}. */
export interface PitchSample {
	/** Elapsed time from note onset in milliseconds, in [0, durationMs]. */
	readonly timeMs: number;
	/** Normalized progress in [0, 1]. */
	readonly offset: number;
	/** Combined pitch-curve and vibrato offset in semitones. */
	readonly semitones: number;
	/** Signed 14-bit MIDI pitch-bend value in [-8192, 8191]. */
	readonly bend14: number;
	/** Unsigned 14-bit MIDI pitch-wheel value in [0, 16383], centered at 8192. */
	readonly wheel14: number;
}

/** Whether an expression carries a pitch curve or active vibrato that needs pitch modulation. */
export function hasPitchModulation(expression?: PitchModulationInput): boolean {
	if (!expression) {
		return false;
	}
	if ((expression.pitchCurve?.length ?? 0) > 0) {
		return true;
	}
	return (
		expression.vibrato !== null &&
		expression.vibrato !== undefined &&
		expression.vibrato.depthSemitones > 0
	);
}

/**
 * Computes the integer MIDI RPN 0,0 pitch-bend sensitivity in semitones needed
 * to encode every pitch curve and vibrato excursion across `expressions` without clipping.
 */
export function requiredBendRange(
	expressions: Iterable<PitchModulationInput | undefined>,
	opts: RequiredBendRangeOptions = {},
): number {
	const minRange = Math.max(1, Math.round(opts.minRange ?? DEFAULT_BEND_RANGE));
	const maxRange = Math.max(
		minRange,
		Math.round(opts.maxRange ?? MAX_BEND_RANGE),
	);
	let maxSemi = minRange;
	for (const expr of expressions) {
		if (!expr) {
			continue;
		}
		let curvePeak = 0;
		for (const pt of expr.pitchCurve ?? []) {
			if (Number.isFinite(pt.semitones)) {
				curvePeak = Math.max(curvePeak, Math.abs(pt.semitones));
			}
		}
		const vibPeak =
			expr.vibrato && Number.isFinite(expr.vibrato.depthSemitones)
				? Math.abs(expr.vibrato.depthSemitones)
				: 0;
		maxSemi = Math.max(maxSemi, curvePeak + vibPeak);
	}
	return clamp(Math.ceil(maxSemi), minRange, maxRange);
}

/**
 * Stitches per-note normalized pitch curves across a tie chain into one
 * normalized [0, 1] curve weighted by each segment's duration.
 *
 * Returns an empty array when no positive-duration segment has a pitch curve.
 */
export function combinePitchCurves(
	segments: readonly PitchCurveSegment[],
): PitchPoint[] {
	const valid = segments.filter(
		(seg) => Number.isFinite(seg.duration) && seg.duration > 0,
	);
	if (valid.length === 0 || valid.every((seg) => seg.pitchCurve.length === 0)) {
		return [];
	}
	const total = valid.reduce((sum, seg) => sum + seg.duration, 0);
	const raw: PitchPoint[] = [];
	let elapsed = 0;

	for (const seg of valid) {
		const startOffset = elapsed / total;
		const endOffset = (elapsed + seg.duration) / total;
		if (seg.pitchCurve.length === 0) {
			raw.push({ offset: startOffset, semitones: 0 });
			raw.push({ offset: endOffset, semitones: 0 });
		} else {
			const sorted = seg.pitchCurve
				.map((pt) => ({
					offset: clamp(pt.offset, 0, 1),
					semitones: pt.semitones,
				}))
				.sort((a, b) => a.offset - b.offset);
			const first = sorted[0];
			const last = sorted.at(-1);
			if (first && first.offset > 0) {
				raw.push({ offset: startOffset, semitones: first.semitones });
			}
			for (const pt of sorted) {
				raw.push({
					offset: (elapsed + pt.offset * seg.duration) / total,
					semitones: pt.semitones,
				});
			}
			if (last && last.offset < 1) {
				raw.push({ offset: endOffset, semitones: last.semitones });
			}
		}
		elapsed += seg.duration;
	}

	return simplifyCombinedCurve(raw);
}

/**
 * Samples a note's combined pitch curve and vibrato into ordered pitch-bend
 * automation points across `[0, durationMs]`, including every curve waypoint.
 */
export function samplePitchCurve(
	expression: PitchModulationInput & { readonly pitchStepped?: boolean },
	durationMs: number,
	opts: SamplePitchCurveOptions = {},
): PitchSample[] {
	if (
		!Number.isFinite(durationMs) ||
		durationMs <= 0 ||
		!hasPitchModulation(expression)
	) {
		return [];
	}
	const stepMs =
		opts.stepMs !== undefined && opts.stepMs > 0
			? opts.stepMs
			: DEFAULT_PITCH_SAMPLE_STEP_MS;
	const bendRange = opts.bendRange ?? DEFAULT_BEND_RANGE;
	const minGapMs = Math.max(0, opts.minGapMs ?? 0.5);
	const curve = expression.pitchCurve ?? [];
	const stepped = expression.pitchStepped ?? false;
	const vibrato = expression.vibrato ?? null;

	const rawTimes: number[] = [0, durationMs];
	for (let t = stepMs; t < durationMs; t += stepMs) {
		rawTimes.push(t);
	}
	for (const pt of curve) {
		rawTimes.push(clamp(pt.offset, 0, 1) * durationMs);
	}
	rawTimes.sort((a, b) => a - b);

	const times: number[] = [];
	for (const t of rawTimes) {
		const prev = times.at(-1);
		if (prev === undefined || t - prev > minGapMs) {
			times.push(t);
		}
	}
	// Keep the exact end timestamp so release/final-pitch samples never stop short.
	const lastTime = times.at(-1);
	if (lastTime !== undefined && lastTime < durationMs) {
		if (durationMs - lastTime <= minGapMs && times.length > 1) {
			times[times.length - 1] = durationMs;
		} else {
			times.push(durationMs);
		}
	}

	return times.map((timeMs) => {
		const offset = clamp(timeMs / durationMs, 0, 1);
		const semitones =
			evalPitchCurve(curve, offset, stepped) +
			evalVibrato(vibrato, timeMs, durationMs);
		return {
			timeMs,
			offset,
			semitones,
			bend14: semitonesToPitchBend14(semitones, bendRange),
			wheel14: semitonesToPitchWheel14(semitones, bendRange),
		};
	});
}

function simplifyCombinedCurve(points: readonly PitchPoint[]): PitchPoint[] {
	const deduped: PitchPoint[] = [];
	for (const pt of points) {
		const rounded: PitchPoint = {
			offset: Math.round(pt.offset * 1_000_000) / 1_000_000,
			semitones: Math.round(pt.semitones * 1_000) / 1_000,
		};
		const prev = deduped.at(-1);
		if (
			prev &&
			prev.offset === rounded.offset &&
			prev.semitones === rounded.semitones
		) {
			continue;
		}
		deduped.push(rounded);
	}

	const simplified: PitchPoint[] = [];
	for (let i = 0; i < deduped.length; i++) {
		const curr = deduped[i];
		if (!curr) {
			continue;
		}
		const prev = simplified.at(-1);
		const next = deduped[i + 1];
		// Drop redundant interior points along a flat hold without losing step jumps.
		if (
			prev &&
			next &&
			prev.semitones === curr.semitones &&
			next.semitones === curr.semitones &&
			curr.offset >= prev.offset &&
			next.offset >= curr.offset
		) {
			continue;
		}
		simplified.push(curr);
	}
	return simplified;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
