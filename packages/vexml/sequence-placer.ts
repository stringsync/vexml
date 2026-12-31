import { Rect } from 'core/geometry';
import { gapCardRadius } from './gap-card';
import type { Note, NoteKey } from './note';
import type { PedalEvent } from './playback-expression';
import type { RawGeometry } from './score-drawer';
import {
	type MeasureInfo,
	Sequence,
	type SequenceInput,
	type Step,
} from './sequence';
import type { TempoMap } from './tempo-map';

/* Where the engraving put what a step stands on: a measure's box and a note's x. */
export interface StepGeometry {
	systemRectOf(measureIndex: number): Rect;
	/* Visual rounded card box for a gap measure, when known from draw-pass geometry. */
	gapCardOf?(measureIndex: number): { rect: Rect; radius: number } | null;
	/* The leftmost x a note was drawn at, or null for a note the geometry lacks. */
	xOf(note: Note): number | null;
}

/* A step before it is placed: where the bar stands comes from its notes (`notes`), the left
 * edge of its measure (`left`, a bar opening with nothing drawn), the measure's own box
 * (`measure`, an empty bar, rest-only TAB bar, or multi-measure rest bar), the gap's own box
 * (`gap`, glided across alone), or a note end with no onset of its own (`seed`, placed along
 * the glide between its neighbours). */
export interface StepSkeleton {
	startBeat: number;
	endBeat: number;
	measureIndex: number;
	kind: 'notes' | 'left' | 'measure' | 'gap' | 'seed';
	notes: readonly Note[];
	active: readonly Note[];
}

/* A timeline built but for its geometry: every step's beats, times and notes, in order. */
export interface SequenceSkeleton {
	steps: readonly StepSkeleton[];
	tempo: TempoMap;
	totalBeats: number;
	measures: readonly MeasureInfo[];
	tiedFrom: ReadonlyMap<Note, Note>;
	pedals: readonly PedalEvent[];
}

/*
 * Places a timeline's steps on the engraving: each step's x, where its bar glides to, and its
 * measure's box, from a skeleton SequenceFactory builds once from the document. The same
 * skeleton places again over newer geometry, which is how a progressive render keeps its
 * timeline exact as systems are drawn (see ProgressiveEngraving) without reading the document
 * again.
 */
export class SequencePlacer {
	constructor(
		private readonly skeleton: SequenceSkeleton,
		// The score's notes by their mdom note, to read a RawGeometry's x per note.
		private readonly notesByMnote: ReadonlyMap<NoteKey, Note>,
	) {}

	/* The timeline placed on `geometry`, the engraving's raw geometry. */
	place(geometry: RawGeometry): Sequence {
		const rects = new Map<number, Rect>();
		const gapCards = new Map<number, { rect: Rect; radius: number }>();
		for (const m of geometry.measures) {
			rects.set(m.index, m.rect);
			if (m.gapCard) {
				gapCards.set(m.index, m.gapCard);
			}
		}
		const xs = new Map<Note, number>();
		for (const rn of geometry.notes) {
			const note = this.notesByMnote.get(rn.mnote);
			if (note) {
				xs.set(note, Math.min(xs.get(note) ?? Infinity, rn.rect.x));
			}
		}
		return this.placeOn({
			systemRectOf: (m) => rects.get(m) ?? EMPTY,
			gapCardOf: (m) => gapCards.get(m) ?? null,
			xOf: (note) => xs.get(note) ?? null,
		});
	}

	placeInput(input: SequenceInput): Sequence {
		const xs = new Map<Note, number>();
		for (const sn of input.notes) {
			if (sn.x !== null) {
				xs.set(sn.note, Math.min(xs.get(sn.note) ?? Infinity, sn.x));
			}
		}
		return this.placeOn({
			systemRectOf: (m) => input.measures[m]?.systemRect ?? EMPTY,
			gapCardOf: (m) => input.measures[m]?.gapCard ?? null,
			xOf: (note) => xs.get(note) ?? null,
		});
	}

	private placeOn(geometry: StepGeometry): Sequence {
		const {
			steps: skeletons,
			tempo,
			totalBeats,
			measures,
			tiedFrom,
			pedals,
		} = this.skeleton;
		const leadOf = (measureIndex: number) =>
			measures[measureIndex]?.multiRestLead ?? measureIndex;
		const rect = (s: StepSkeleton) =>
			geometry.systemRectOf(leadOf(s.measureIndex));
		// Each step's x: a seed's is null until placed between its neighbours below; an
		// unpositioned note onset (playback-only notes inside measure-repeat/beat-repeat/slash
		// bars) anchors at box.x on the bar's first step and interpolates across its box.
		const unpositionedNotes: boolean[] = new Array(skeletons.length).fill(
			false,
		);
		const xs: Array<number | null> = skeletons.map((s, i) => {
			if (s.kind === 'seed') {
				return null;
			}
			const box = rect(s);
			if (s.kind !== 'notes') {
				return box.x;
			}
			let x: number | null = null;
			for (const note of s.notes) {
				const noteX = geometry.xOf(note);
				if (noteX !== null) {
					x = x === null ? noteX : Math.min(x, noteX);
				}
			}
			if (x !== null) {
				return x;
			}
			unpositionedNotes[i] = true;
			const prev = skeletons[i - 1];
			return !prev || prev.measureIndex !== s.measureIndex ? box.x : null;
		});

		// Consolidated multi-measure rest runs share the lead measure's box: distribute each
		// swallowed bar proportionally across [box.x, box.right] by beat progress.
		for (let i = 0; i < skeletons.length; i++) {
			const first = skeletons[i];
			if (!first) {
				continue;
			}
			const lead = leadOf(first.measureIndex);
			let end = i;
			let hasSwallowed =
				measures[first.measureIndex]?.multiRestLead !== undefined;
			while (end + 1 < skeletons.length) {
				const prev = skeletons[end];
				const next = skeletons[end + 1];
				if (
					!prev ||
					!next ||
					leadOf(next.measureIndex) !== lead ||
					next.measureIndex < prev.measureIndex
				) {
					break;
				}
				if (measures[next.measureIndex]?.multiRestLead !== undefined) {
					hasSwallowed = true;
				}
				end++;
			}
			if (hasSwallowed && end > i) {
				const box = geometry.systemRectOf(lead);
				const runStartBeat = first.startBeat;
				const runEndBeat = skeletons[end]?.endBeat ?? first.endBeat;
				const runBeats = runEndBeat - runStartBeat;
				for (let k = i; k <= end; k++) {
					const step = skeletons[k];
					if (step) {
						xs[k] =
							runBeats > 0
								? box.x + (box.w * (step.startBeat - runStartBeat)) / runBeats
								: box.x;
					}
				}
			}
			i = end;
		}

		const isAdjacentMeasure = (from: number, to: number) =>
			to === from || to === from + 1;
		// Place each seeded end (and unpositioned measure-style note) along the glide between its
		// surrounding anchors. Ascending order means the previous step is always placed already;
		// the next one may also be null, so scan forward to the next placed one.
		for (const [i, s] of skeletons.entries()) {
			if (xs[i] !== null) {
				continue;
			}
			const box = rect(s);
			const prev = skeletons[i - 1];
			const prevBeat = prev?.startBeat ?? s.startBeat;
			const prevX = xs[i - 1] ?? null;
			let j = i + 1;
			while (j < skeletons.length && xs[j] === null) {
				j++;
			}
			const next = skeletons[j];
			const nextX = xs[j] ?? null;
			const stayInMeasure = unpositionedNotes[i] === true;
			const fromX =
				prev &&
				prevX !== null &&
				rect(prev).y === box.y &&
				isAdjacentMeasure(prev.measureIndex, s.measureIndex) &&
				(!stayInMeasure || prev.measureIndex === s.measureIndex)
					? prevX
					: box.x;
			const toX =
				next &&
				nextX !== null &&
				rect(next).y === box.y &&
				nextX > fromX &&
				isAdjacentMeasure(s.measureIndex, next.measureIndex) &&
				(!stayInMeasure || next.measureIndex === s.measureIndex)
					? nextX
					: box.right;
			const span = (next?.startBeat ?? totalBeats) - prevBeat;
			xs[i] =
				span > 0
					? fromX + ((toX - fromX) * (s.startBeat - prevBeat)) / span
					: fromX;
		}

		const steps: Step[] = [];
		const firstStepOfNote = new Map<Note, number>();
		const firstStepOfMeasure = new Map<number, number>();
		for (const [i, s] of skeletons.entries()) {
			const box = rect(s);
			// Every x is placed by now; the fallback only satisfies types.
			const x = xs[i] ?? box.x;
			// Glide toward the next step on the same system; at a line break, to the system's
			// right edge. Gaps, standalone empty/rest measures, consolidated multi-measure rest
			// ends, and playback-only measure-style bar ends glide across their own box only so
			// the cursor spends the bar's whole time over its box.
			const next = skeletons[i + 1];
			const nextX = xs[i + 1] ?? null;
			const sameSystem =
				next !== undefined &&
				nextX !== null &&
				rect(next).y === box.y &&
				nextX > x &&
				isAdjacentMeasure(s.measureIndex, next.measureIndex);
			const stayInBox =
				s.kind === 'gap' ||
				(s.kind === 'measure' &&
					(next === undefined ||
						leadOf(next.measureIndex) !== leadOf(s.measureIndex) ||
						next.measureIndex < s.measureIndex)) ||
				(unpositionedNotes[i] === true &&
					(next === undefined || next.measureIndex !== s.measureIndex));
			const glideToX =
				!stayInBox && sameSystem && nextX !== null ? nextX : box.right;
			const gap =
				s.kind === 'gap'
					? (geometry.gapCardOf?.(s.measureIndex) ?? {
							rect: box,
							radius: gapCardRadius(box.h),
						})
					: undefined;
			steps.push({
				index: i,
				measureIndex: s.measureIndex,
				startBeat: s.startBeat,
				endBeat: s.endBeat,
				startMs: tempo.msAt(s.startBeat),
				endMs: tempo.msAt(s.endBeat),
				x,
				glideToX,
				systemRect: box,
				...(gap ? { gap } : {}),
				active: [...s.active],
			});
			for (const note of s.active) {
				if (!firstStepOfNote.has(note)) {
					firstStepOfNote.set(note, i);
				}
			}
			if (!firstStepOfMeasure.has(s.measureIndex)) {
				firstStepOfMeasure.set(s.measureIndex, i);
			}
		}
		const multiRestEndOfMeasure = new Map<number, number>();
		for (const m of measures) {
			if (m.multiRestLead !== undefined) {
				const prev =
					multiRestEndOfMeasure.get(m.multiRestLead) ?? m.multiRestLead;
				multiRestEndOfMeasure.set(m.multiRestLead, Math.max(prev, m.index));
			}
		}
		return new Sequence(
			steps,
			tempo,
			totalBeats,
			measures.length,
			tiedFrom,
			firstStepOfNote,
			firstStepOfMeasure,
			pedals,
			multiRestEndOfMeasure,
		);
	}
}

const EMPTY = new Rect(0, 0, 0, 0);
