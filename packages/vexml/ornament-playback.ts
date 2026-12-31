import type { OrnamentPlayback } from './playback-expression';

/** Default score-time duration in ms per trill alternation step. */
export const TRILL_STEP_MS = 75;

/** Default score-time duration in ms per unmeasured tremolo (buzz-roll) strike. */
export const UNMEASURED_TREMOLO_STEP_MS = 50;

/** Default score-time duration in ms per quick mordent ornamental note. */
export const MORDENT_STEP_MS = 75;

/** Default score-time duration in ms per ornamental turn note. */
export const TURN_STEP_MS = 125;

/** Minimum score-time duration in ms per expanded ornament sub-note. */
export const MIN_ORNAMENT_STEP_MS = 20;

const MIN_COMPRESSED_FIGURE_STEP_MS = 10;

/** One expanded sub-note produced by {@link expandOrnament}, in score-time ms. */
export interface OrnamentSubNote {
	/** Offset from the host note's onset (in score-time ms). */
	readonly startMs: number;
	/** Duration of this sub-note (in score-time ms). */
	readonly durationMs: number;
	/** Sounding pitch(es) struck at `startMs`; empty for a silent alternate chord slot. */
	readonly pitches: readonly string[];
}

/** Optional controls for {@link expandOrnament}. */
export interface ExpandOrnamentOptions {
	/**
	 * Flip the initial alternation phase for trills and two-note tremolos (used when
	 * continuing a tied trill so the tie boundary never repeats the same pitch twice).
	 */
	readonly flipStart?: boolean;
}

/**
 * Expands a single note's {@link OrnamentPlayback} specification across `spanMs`
 * (in score-time milliseconds) into contiguous, non-overlapping sub-note slices
 * partitioning `[0, spanMs]`.
 *
 * Shared by `VoiceScheduler` (scaled by playback `rate`) and `readTimeline()` so
 * live and headless playback realize every ornament identically.
 */
export function expandOrnament(
	pitch: string,
	ornament: OrnamentPlayback,
	spanMs: number,
	opts: ExpandOrnamentOptions = {},
): OrnamentSubNote[] {
	if (!Number.isFinite(spanMs) || spanMs <= 0) {
		return [{ startMs: 0, durationMs: 0, pitches: [pitch] }];
	}

	switch (ornament.kind) {
		case 'tremolo':
			return expandTremolo(pitch, ornament, spanMs, Boolean(opts.flipStart));
		case 'trill':
			return expandTrill(pitch, ornament, spanMs, Boolean(opts.flipStart));
		case 'mordent':
		case 'inverted-mordent':
			return expandMordent(pitch, ornament, spanMs);
		case 'turn':
		case 'inverted-turn':
			return expandTurn(pitch, ornament, spanMs);
		case 'delayed-turn':
		case 'delayed-inverted-turn':
			return expandDelayedTurn(pitch, ornament, spanMs);
	}
}

function expandTremolo(
	pitch: string,
	ornament: OrnamentPlayback,
	spanMs: number,
	flipStart: boolean,
): OrnamentSubNote[] {
	const isAlternating =
		ornament.partnerPitches.length > 0 || ornament.silentOnAlternate === true;
	const desiredCount =
		ornament.count !== null
			? Math.max(2, Math.round(ornament.count))
			: Math.max(
					2,
					Math.round(spanMs / (ornament.stepMs ?? UNMEASURED_TREMOLO_STEP_MS)),
				);
	const maxCount = Math.max(1, Math.floor(spanMs / MIN_ORNAMENT_STEP_MS));
	const count = Math.min(desiredCount, maxCount);
	const startOnAux = (ornament.startOn === 'auxiliary') !== flipStart;

	const alternatePitches = (): readonly string[] =>
		ornament.silentOnAlternate ? [] : [...ornament.partnerPitches];

	if (count <= 1) {
		const pitches = isAlternating && startOnAux ? alternatePitches() : [pitch];
		return [{ startMs: 0, durationMs: spanMs, pitches }];
	}

	const sliceMs = spanMs / count;
	const subNotes: OrnamentSubNote[] = [];
	for (let i = 0; i < count; i++) {
		const startMs = i * sliceMs;
		const endMs = i === count - 1 ? spanMs : (i + 1) * sliceMs;
		let pitches: readonly string[];
		if (!isAlternating) {
			pitches = [pitch];
		} else {
			const useAux = startOnAux ? i % 2 === 0 : i % 2 === 1;
			pitches = useAux ? alternatePitches() : [pitch];
		}
		subNotes.push({ startMs, durationMs: endMs - startMs, pitches });
	}
	return subNotes;
}

function expandTrill(
	pitch: string,
	ornament: OrnamentPlayback,
	spanMs: number,
	flipStart: boolean,
): OrnamentSubNote[] {
	const upper = ornament.upperPitch ?? pitch;
	const desiredCount =
		ornament.count !== null
			? Math.max(2, Math.round(ornament.count))
			: Math.max(2, Math.round(spanMs / (ornament.stepMs ?? TRILL_STEP_MS)));
	const maxCount = Math.max(1, Math.floor(spanMs / MIN_ORNAMENT_STEP_MS));
	const count = Math.min(desiredCount, maxCount);

	if (count <= 1) {
		return [{ startMs: 0, durationMs: spanMs, pitches: [pitch] }];
	}

	const sliceMs = spanMs / count;
	const startBelow = ornament.lowerPitch !== null && !flipStart;
	const startOnUpper = (ornament.startOn === 'auxiliary') !== flipStart;
	const subNotes: OrnamentSubNote[] = [];

	for (let i = 0; i < count; i++) {
		const startMs = i * sliceMs;
		const endMs = i === count - 1 ? spanMs : (i + 1) * sliceMs;
		let notePitch: string;
		if (startBelow) {
			if (i === 0) {
				notePitch = ornament.lowerPitch ?? pitch;
			} else {
				notePitch = i % 2 === 1 ? pitch : upper;
			}
		} else {
			const useUpper = startOnUpper ? i % 2 === 0 : i % 2 === 1;
			notePitch = useUpper ? upper : pitch;
		}
		subNotes.push({
			startMs,
			durationMs: endMs - startMs,
			pitches: [notePitch],
		});
	}
	return subNotes;
}

function expandMordent(
	pitch: string,
	ornament: OrnamentPlayback,
	spanMs: number,
): OrnamentSubNote[] {
	const aux =
		ornament.kind === 'mordent'
			? (ornament.lowerPitch ?? pitch)
			: (ornament.upperPitch ?? pitch);
	const sequence = ornament.long
		? [pitch, aux, pitch, aux, pitch]
		: [pitch, aux, pitch];
	const flickCount = sequence.length - 1;

	if (spanMs < sequence.length * MIN_ORNAMENT_STEP_MS) {
		if (spanMs < sequence.length * MIN_COMPRESSED_FIGURE_STEP_MS) {
			return [{ startMs: 0, durationMs: spanMs, pitches: [pitch] }];
		}
		return equalSequence(sequence, spanMs);
	}

	const stepMs = Math.min(
		ornament.stepMs ?? MORDENT_STEP_MS,
		spanMs / (flickCount + 2),
	);
	const subNotes: OrnamentSubNote[] = [];
	for (let i = 0; i < flickCount; i++) {
		const startMs = i * stepMs;
		subNotes.push({
			startMs,
			durationMs: stepMs,
			pitches: [sequence[i] ?? pitch],
		});
	}
	const tailStart = flickCount * stepMs;
	subNotes.push({
		startMs: tailStart,
		durationMs: spanMs - tailStart,
		pitches: [pitch],
	});
	return subNotes;
}

function expandTurn(
	pitch: string,
	ornament: OrnamentPlayback,
	spanMs: number,
): OrnamentSubNote[] {
	const upper = ornament.upperPitch ?? pitch;
	const lower = ornament.lowerPitch ?? pitch;
	const sequence =
		ornament.kind === 'turn'
			? [upper, pitch, lower, pitch]
			: [lower, pitch, upper, pitch];

	if (spanMs < sequence.length * MIN_ORNAMENT_STEP_MS) {
		if (spanMs < sequence.length * MIN_COMPRESSED_FIGURE_STEP_MS) {
			return [{ startMs: 0, durationMs: spanMs, pitches: [pitch] }];
		}
		return equalSequence(sequence, spanMs);
	}

	const stepMs = Math.min(ornament.stepMs ?? TURN_STEP_MS, spanMs / 4);
	return [
		{ startMs: 0, durationMs: stepMs, pitches: [sequence[0] ?? pitch] },
		{ startMs: stepMs, durationMs: stepMs, pitches: [sequence[1] ?? pitch] },
		{
			startMs: stepMs * 2,
			durationMs: stepMs,
			pitches: [sequence[2] ?? pitch],
		},
		{
			startMs: stepMs * 3,
			durationMs: spanMs - stepMs * 3,
			pitches: [sequence[3] ?? pitch],
		},
	];
}

function expandDelayedTurn(
	pitch: string,
	ornament: OrnamentPlayback,
	spanMs: number,
): OrnamentSubNote[] {
	const upper = ornament.upperPitch ?? pitch;
	const lower = ornament.lowerPitch ?? pitch;
	const turn =
		ornament.kind === 'delayed-turn'
			? [upper, pitch, lower, pitch]
			: [lower, pitch, upper, pitch];
	const sequence = [pitch, ...turn];

	if (spanMs < sequence.length * MIN_ORNAMENT_STEP_MS) {
		if (spanMs < sequence.length * MIN_COMPRESSED_FIGURE_STEP_MS) {
			return [{ startMs: 0, durationMs: spanMs, pitches: [pitch] }];
		}
		return equalSequence(sequence, spanMs);
	}

	const stepMs = Math.min(ornament.stepMs ?? TURN_STEP_MS, spanMs / 8);
	const holdMs = spanMs - stepMs * 4;
	return [
		{ startMs: 0, durationMs: holdMs, pitches: [pitch] },
		{ startMs: holdMs, durationMs: stepMs, pitches: [turn[0] ?? pitch] },
		{
			startMs: holdMs + stepMs,
			durationMs: stepMs,
			pitches: [turn[1] ?? pitch],
		},
		{
			startMs: holdMs + stepMs * 2,
			durationMs: stepMs,
			pitches: [turn[2] ?? pitch],
		},
		{
			startMs: holdMs + stepMs * 3,
			durationMs: spanMs - (holdMs + stepMs * 3),
			pitches: [turn[3] ?? pitch],
		},
	];
}

function equalSequence(
	pitches: readonly string[],
	spanMs: number,
): OrnamentSubNote[] {
	const sliceMs = spanMs / pitches.length;
	return pitches.map((p, i) => {
		const startMs = i * sliceMs;
		const endMs = i === pitches.length - 1 ? spanMs : (i + 1) * sliceMs;
		return { startMs, durationMs: endMs - startMs, pitches: [p] };
	});
}
