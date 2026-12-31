import type { BendDetail, Note as MNote } from '@stringsync/mdom';
import type { PitchPoint, PlaybackTechnique } from './playback-expression';

const STEP_SEMITONES: Readonly<Record<string, number>> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

// How far an unpaired <slide> travels, up into its note or up out of it: the way its tick is
// drawn (see SingleSlide), since the mark names no other pitch.
const LONE_SLIDE_SEMITONES = 2;

/** Continuous MIDI pitch number of a note's written pitch, or null for rests/unpitched notes. */
export function noteMidi(note: MNote): number | null {
	const pitch = note.pitch;
	if (!pitch) {
		return null;
	}
	const step = STEP_SEMITONES[pitch.step.toUpperCase()];
	if (step === undefined) {
		return null;
	}
	return (pitch.octave + 1) * 12 + step + pitch.alter;
}

export interface PitchContourResult {
	readonly pitchCurve: readonly PitchPoint[];
	readonly pitchStepped: boolean;
	readonly endSemitones: number;
	readonly techniques: readonly PlaybackTechnique[];
}

/**
 * Derive a note's pitch-bend contour from its `<bend>` elements (including tied
 * bend continuations), `<slide>` spanners (paired, or a lone slide into or out of the
 * note), paired `<glissando>` spanners, and jazz `<scoop>`/`<plop>`/`<doit>`/`<falloff>`
 * articulations.
 */
export function resolvePitchContour(
	note: MNote,
	incomingSemitones: number,
): PitchContourResult {
	const techniques: PlaybackTechnique[] = [];
	const bends = note.technicals.flatMap((t) => (t.bend ? [t.bend] : []));

	// 1. Bends take precedence over slide/fall curves on the same note.
	if (bends.length > 0) {
		const bendResult = buildBendCurve(bends, incomingSemitones);
		return {
			pitchCurve: bendResult.points,
			pitchStepped: false,
			endSemitones: bendResult.endSemitones,
			techniques: bendResult.techniques,
		};
	}

	// 2. Tied continuation of a previously bent note holds the bent pitch.
	if (incomingSemitones !== 0) {
		return {
			pitchCurve: [
				{ offset: 0, semitones: incomingSemitones },
				{ offset: 1, semitones: incomingSemitones },
			],
			pitchStepped: false,
			endSemitones: incomingSemitones,
			techniques: ['bend'],
		};
	}

	// 3. Entry articulations (scoop / plop) and exit curves (slide / glissando / doit / falloff).
	const articulations = note.articulations;
	let entrySemitones: number | null = null;
	if (articulations.includes('scoop')) {
		entrySemitones = -2;
		techniques.push('scoop');
	}
	if (articulations.includes('plop')) {
		entrySemitones ??= 2;
		techniques.push('plop');
	}

	let exitStart = 0.6;
	let exitSemitones: number | null = null;
	let pitchStepped = false;

	const startSlide = note.slides.find((s) => s.slideType === 'start');
	const stopSlide = note.slides.find((s) => s.slideType === 'stop');
	if (startSlide || stopSlide) {
		techniques.push('slide');
	}
	if (stopSlide && !stopSlide.partner) {
		entrySemitones ??= -LONE_SLIDE_SEMITONES;
	}
	if (startSlide) {
		const target = startSlide.partner?.note ?? null;
		const delta = partnerDelta(note, target);
		if (!target) {
			exitStart = 0.7;
			exitSemitones = LONE_SLIDE_SEMITONES;
		} else if (delta !== null && delta !== 0) {
			exitStart = 0.45;
			exitSemitones = delta;
		}
	}

	const startGliss = note.glissandos.find((g) => g.glissandoType === 'start');
	const stopGliss = note.glissandos.find((g) => g.glissandoType === 'stop');
	if (startGliss || stopGliss) {
		techniques.push('glissando');
	}
	if (exitSemitones === null && startGliss) {
		const delta = partnerDelta(note, startGliss.partner?.note ?? null);
		if (delta !== null && delta !== 0) {
			exitStart = 0.2;
			exitSemitones = delta;
			pitchStepped = true;
		}
	}

	if (articulations.includes('doit')) {
		techniques.push('doit');
		if (exitSemitones === null) {
			exitStart = 0.6;
			exitSemitones = 3;
		}
	}
	if (articulations.includes('falloff')) {
		techniques.push('falloff');
		if (exitSemitones === null) {
			exitStart = 0.6;
			exitSemitones = -3;
		}
	}

	if (entrySemitones === null && exitSemitones === null) {
		return {
			pitchCurve: [],
			pitchStepped: false,
			endSemitones: 0,
			techniques,
		};
	}

	const points: PitchPoint[] = [];
	if (entrySemitones !== null) {
		points.push({ offset: 0, semitones: entrySemitones });
		points.push({ offset: 0.25, semitones: 0 });
	} else {
		points.push({ offset: 0, semitones: 0 });
	}

	if (exitSemitones !== null) {
		if (exitStart > (points.at(-1)?.offset ?? 0)) {
			points.push({ offset: exitStart, semitones: 0 });
		}
		points.push({ offset: 1, semitones: exitSemitones });
	} else {
		points.push({ offset: 1, semitones: 0 });
	}

	return {
		pitchCurve: simplifyPoints(points),
		pitchStepped,
		endSemitones: 0,
		techniques,
	};
}

function partnerDelta(from: MNote, to: MNote | null): number | null {
	if (!to) {
		return null;
	}
	const a = noteMidi(from);
	const b = noteMidi(to);
	return a !== null && b !== null ? b - a : null;
}

function buildBendCurve(
	bends: readonly BendDetail[],
	incomingSemitones: number,
): {
	points: PitchPoint[];
	endSemitones: number;
	techniques: PlaybackTechnique[];
} {
	const first = bends[0];
	if (!first) {
		return { points: [], endSemitones: incomingSemitones, techniques: [] };
	}
	const techniques: PlaybackTechnique[] = [];

	// Whammy-bar dip or scoop.
	if (first.withBar) {
		const bar = first.withBar.toLowerCase();
		if (bar.includes('scoop')) {
			const start = first.alter !== 0 ? -Math.abs(first.alter) : -2;
			const endOffset = beatFraction(first.lastBeat, 0.25);
			return {
				points: simplifyPoints([
					{ offset: 0, semitones: start },
					{ offset: endOffset, semitones: 0 },
					{ offset: 1, semitones: 0 },
				]),
				endSemitones: 0,
				techniques: ['whammy-scoop'],
			};
		}
		if (bar.includes('dip')) {
			const depth = first.alter !== 0 ? first.alter : -2;
			const peak = beatFraction(first.firstBeat, 0.35);
			const end = beatFraction(first.lastBeat, 0.75);
			return {
				points: simplifyPoints([
					{ offset: 0, semitones: 0 },
					{ offset: peak, semitones: depth },
					{ offset: Math.max(peak + 0.05, end), semitones: 0 },
					{ offset: 1, semitones: 0 },
				]),
				endSemitones: 0,
				techniques: ['whammy-dip'],
			};
		}
	}

	// Single <bend> element.
	if (bends.length === 1) {
		const alter = first.alter;
		if (first.preBend && first.release !== null) {
			const relStart = beatFraction(first.firstBeat, 0.35);
			const relEnd = Math.max(
				relStart + 0.1,
				beatFraction(first.lastBeat, 0.75),
			);
			return {
				points: simplifyPoints([
					{ offset: 0, semitones: alter },
					{ offset: relStart, semitones: alter },
					{ offset: Math.min(1, relEnd), semitones: 0 },
					{ offset: 1, semitones: 0 },
				]),
				endSemitones: 0,
				techniques: ['pre-bend', 'bend-release'],
			};
		}
		if (first.preBend) {
			return {
				points: [
					{ offset: 0, semitones: alter },
					{ offset: 1, semitones: alter },
				],
				endSemitones: alter,
				techniques: ['pre-bend'],
			};
		}
		if (first.release !== null) {
			// Tied release: incoming note is already bent and this note releases it.
			if (incomingSemitones !== 0) {
				const target = releaseTarget(incomingSemitones, alter);
				const relStart = beatFraction(first.firstBeat, 0.15);
				const relEnd = Math.max(
					relStart + 0.1,
					beatFraction(first.lastBeat, 0.65),
				);
				return {
					points: simplifyPoints([
						{ offset: 0, semitones: incomingSemitones },
						{ offset: relStart, semitones: incomingSemitones },
						{ offset: Math.min(1, relEnd), semitones: target },
						{ offset: 1, semitones: target },
					]),
					endSemitones: target,
					techniques: ['bend-release'],
				};
			}
			// Single-element bend + release on one note.
			return {
				points: simplifyPoints([
					{ offset: 0, semitones: 0 },
					{ offset: 0.25, semitones: alter },
					{ offset: 0.55, semitones: alter },
					{ offset: 0.85, semitones: 0 },
					{ offset: 1, semitones: 0 },
				]),
				endSemitones: 0,
				techniques: ['bend', 'bend-release'],
			};
		}
		// Plain bend up (or whammy dive down).
		const start = beatFraction(first.firstBeat, 0);
		const end = Math.min(
			1,
			Math.max(
				start + 0.1,
				beatFraction(first.lastBeat, Math.max(0.25, start + 0.25)),
			),
		);
		const target = incomingSemitones + alter;
		const points: PitchPoint[] = [{ offset: 0, semitones: incomingSemitones }];
		if (start > 0) {
			points.push({ offset: start, semitones: incomingSemitones });
		}
		points.push({ offset: end, semitones: target });
		points.push({ offset: 1, semitones: target });
		return {
			points: simplifyPoints(points),
			endSemitones: target,
			techniques: ['bend'],
		};
	}

	// Multi-stage bends (e.g. [bend +2, release -2] or [pre-bend +2, release -2]).
	let current = incomingSemitones;
	const points: PitchPoint[] = [];
	const movingStages = bends.filter((b, i) => !(i === 0 && b.preBend));
	const stageCount = Math.max(1, movingStages.length);
	let movingIndex = 0;

	for (const [i, bend] of bends.entries()) {
		if (i === 0 && bend.preBend) {
			current = bend.alter;
			points.push({ offset: 0, semitones: current });
			techniques.push('pre-bend');
			continue;
		}
		if (points.length === 0) {
			points.push({ offset: 0, semitones: current });
		}
		const slotStart = movingIndex / stageCount;
		const slotSpan = 1 / stageCount;
		const defaultStart = movingIndex === 0 ? 0 : slotStart + slotSpan * 0.1;
		const defaultEnd = Math.min(1, slotStart + slotSpan * 0.7);
		const start = beatFraction(bend.firstBeat, defaultStart);
		const end = Math.min(
			1,
			Math.max(start + 0.05, beatFraction(bend.lastBeat, defaultEnd)),
		);
		const prevOffset = points.at(-1)?.offset ?? 0;
		const rampStart = Math.max(prevOffset, start);
		const rampEnd = Math.min(1, Math.max(rampStart + 0.05, end));

		let next: number;
		if (bend.release !== null) {
			next = releaseTarget(current, bend.alter);
			if (!techniques.includes('bend-release')) {
				techniques.push('bend-release');
			}
		} else {
			next = current + bend.alter;
			if (!techniques.includes('bend')) {
				techniques.push('bend');
			}
		}

		if (rampStart > prevOffset) {
			points.push({ offset: rampStart, semitones: current });
		}
		points.push({ offset: rampEnd, semitones: next });
		current = next;
		movingIndex++;
	}

	points.push({ offset: 1, semitones: current });
	return {
		points: simplifyPoints(points),
		endSemitones: current,
		techniques,
	};
}

function releaseTarget(current: number, alter: number): number {
	if (alter < 0) {
		return current + alter;
	}
	if (alter > 0) {
		return Math.max(0, current - alter);
	}
	return 0;
}

function beatFraction(percent: number | null, fallback: number): number {
	if (percent === null || !Number.isFinite(percent)) {
		return fallback;
	}
	return Math.min(1, Math.max(0, percent / 100));
}

function simplifyPoints(points: readonly PitchPoint[]): PitchPoint[] {
	const result: PitchPoint[] = [];
	for (const point of points) {
		const rounded = {
			offset: Math.round(point.offset * 1000) / 1000,
			semitones: Math.round(point.semitones * 1000) / 1000,
		};
		const prev = result.at(-1);
		if (
			prev &&
			prev.offset === rounded.offset &&
			prev.semitones === rounded.semitones
		) {
			continue;
		}
		result.push(rounded);
	}
	return result;
}
