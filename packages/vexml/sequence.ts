import type { Note as MNote } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { BAR_WIDTH } from './constants';
import type { CursorGap } from './events';
import type { FermataHold } from './fermata-hold';
import type { Note } from './note';
import type { MeasurePedalMark } from './part-directions';
import type { PedalEvent, PedalKind } from './playback-expression';
import type { TempoMap, TempoSegment } from './tempo-map';
import type { TempoWord } from './tempo-words';

/*
 * The playback timeline: the score unrolled into a linear sequence of steps in playback order, with
 * repeats and voltas expanded, onsets resolved to absolute beats, and beats mapped to milliseconds
 * through the score's tempo marks. A playback CursorController walks it; the Score queries it
 * (duration, position->time). Pure over the `SequenceInput` seam (no DOM, no rendering), so the
 * whole timeline is unit-tested directly; SequenceFactory builds the real input from the engraved
 * geometry and the parsed document.
 */

/**
 * The built timeline: ordered steps, the tempo map, and lookups. Constructed by SequenceFactory;
 * the CursorController walks it (step/seek/interpolate) and the Score queries it (duration,
 * position->time).
 */
export class Sequence {
	// Undirected tie graph (built in the constructor from tiedFrom), so getHighlighted can light a
	// whole tie chain in both directions while any of it is sounding.
	private readonly tieAdjacency = new Map<Note, Note[]>();

	constructor(
		private readonly steps: Step[],
		private readonly tempo: TempoMap,
		private readonly durationBeats: number,
		private readonly measureCount: number,
		private readonly tiedFrom: ReadonlyMap<Note, Note>,
		private readonly firstStepOfNote: ReadonlyMap<Note, number>,
		private readonly firstStepOfMeasure: ReadonlyMap<number, number>,
		private readonly pedals: readonly PedalEvent[] = [],
		private readonly multiRestEndOfMeasure: ReadonlyMap<
			number,
			number
		> = new Map(),
	) {
		const link = (a: Note, b: Note) => {
			const edges = this.tieAdjacency.get(a) ?? [];
			edges.push(b);
			this.tieAdjacency.set(a, edges);
		};
		for (const [note, from] of tiedFrom) {
			link(note, from);
			link(from, note);
		}
	}

	get length(): number {
		return this.steps.length;
	}

	/* Take the step geometry (x, glide and system box) of `other`, the same timeline built again
	 * over newer geometry: a progressive render rebuilds it as each system is drawn, and the
	 * steps a cursor holds by index keep their places (see ProgressiveEngraving). */
	adoptGeometry(other: Sequence): void {
		if (other.steps.length !== this.steps.length) {
			throw new Error(
				'vexml: a timeline can only adopt geometry from its own steps',
			);
		}
		for (const [i, step] of other.steps.entries()) {
			const own = this.steps[i];
			if (own) {
				this.steps[i] = {
					...own,
					x: step.x,
					glideToX: step.glideToX,
					systemRect: step.systemRect,
					...(step.gap ? { gap: step.gap } : {}),
				};
			}
		}
	}

	/* The timeline as data, its notes as indexes into the score's notes (see
	 * SequenceFactory.restore). */
	model(indexOf: ReadonlyMap<Note, number>): SequenceModel {
		const index = (note: Note) => indexOf.get(note) ?? -1;
		return {
			steps: this.steps.map((step) => ({
				measureIndex: step.measureIndex,
				startBeat: step.startBeat,
				endBeat: step.endBeat,
				x: step.x,
				glideToX: step.glideToX,
				systemRect: step.systemRect,
				...(step.gap ? { gap: step.gap } : {}),
				active: step.active.map(index),
			})),
			segments: this.tempo.segments,
			durationBeats: this.durationBeats,
			measureCount: this.measureCount,
			ties: [...this.tiedFrom].map(([note, from]) => [
				index(note),
				index(from),
			]),
			pedals: this.pedals.map(({ partId, beat, pedal, depth }) => ({
				partId,
				beat,
				pedal,
				depth,
			})),
			...(this.multiRestEndOfMeasure.size > 0
				? { multiRests: [...this.multiRestEndOfMeasure] }
				: {}),
		};
	}

	getStep(index: number): Step | null {
		return this.steps[index] ?? null;
	}

	/** Closest written-note occurrence to a playback time. A preferred voice falls back
	 * to available notes; an explicit note filter never falls back to another note. */
	getNoteNearMs(
		timeMs: number,
		opts: NoteNearMsOptions = {},
	): { note: Note; timeMs: number } | null {
		const positions = this.getSteps().flatMap((step) =>
			step.active
				.filter((note) => !opts.note || note === opts.note)
				.map((note) => ({ note, timeMs: step.startMs })),
		);
		const voice = opts.voice;
		const preferred = voice
			? positions.filter(({ note }) =>
					note
						.getSources()
						.some(
							(source) =>
								source.part === voice.part && source.voice === voice.voice,
						),
				)
			: positions;
		const candidates = preferred.length ? preferred : positions;
		return candidates.reduce<(typeof positions)[number] | null>(
			(best, candidate) =>
				!best ||
				Math.abs(candidate.timeMs - timeMs) < Math.abs(best.timeMs - timeMs)
					? candidate
					: best,
			null,
		);
	}

	getSteps(): readonly Step[] {
		return this.steps;
	}

	/** Every sustain, soft, or sostenuto pedal state change in playback order, repeats unrolled. */
	getPedalEvents(): readonly PedalEvent[] {
		return this.pedals;
	}

	getDurationBeats(): number {
		return this.durationBeats;
	}

	getDurationMs(): number {
		return this.tempo.msAt(this.durationBeats);
	}

	beatsToMs(beats: number): number {
		return this.tempo.msAt(beats);
	}

	msToBeats(ms: number): number {
		return this.tempo.beatsAt(ms);
	}

	/* The step active at `beat` (the last whose startBeat <= beat), or null when empty / before the
	 * first onset. Binary search over ordered startBeats. */
	getStepIndexAtBeats(beat: number): number | null {
		const first = this.steps[0];
		if (!first || beat < first.startBeat) {
			return null;
		}
		let lo = 0;
		let hi = this.steps.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			const step = this.steps[mid];
			if (step && step.startBeat <= beat) {
				lo = mid;
			} else {
				hi = mid - 1;
			}
		}
		return lo;
	}

	getStepIndexAtMs(ms: number): number | null {
		return this.getStepIndexAtBeats(this.msToBeats(ms));
	}

	/* The total number of measures in document order (not repeat-expanded). */
	getMeasureCount(): number {
		return this.measureCount;
	}

	/* The document measure index playing at `ms` (before the first onset clamps to 0). */
	getMeasureIndexAtMs(ms: number): number {
		const index = this.getStepIndexAtMs(ms);
		return index === null ? 0 : (this.steps[index]?.measureIndex ?? 0);
	}

	/* Which document measure is playing at `beats`, to follow a beat clock with a measure display.
	 * A time before the first onset reads as measure 0. */
	getMeasureIndexAtBeats(beats: number): number {
		const index = this.getStepIndexAtBeats(beats);
		return index === null ? 0 : (this.steps[index]?.measureIndex ?? 0);
	}

	/* The bar rect at an exact time: the step's onset x interpolated toward its glide target by the
	 * elapsed fraction, spanning the step's system. Clamped to the timeline's bounds. */
	positionAt(ms: number): Rect | null {
		const beat = this.msToBeats(ms);
		const index = this.getStepIndexAtBeats(beat) ?? 0;
		const step = this.steps[index];
		if (!step) {
			return null;
		}
		const span = step.endBeat - step.startBeat;
		const frac =
			span > 0 ? Math.min(1, Math.max(0, (beat - step.startBeat) / span)) : 0;
		const x = step.x + (step.glideToX - step.x) * frac;
		return new Rect(x, step.systemRect.y, BAR_WIDTH, step.systemRect.h);
	}

	/* Active gap card metadata at an exact playback time, or null when on a musical measure. */
	gapAt(ms: number): CursorGap | null {
		const beat = this.msToBeats(ms);
		const index = this.getStepIndexAtBeats(beat) ?? 0;
		const step = this.steps[index];
		if (!step?.gap) {
			return null;
		}
		const span = step.endBeat - step.startBeat;
		const progress =
			span > 0 ? Math.min(1, Math.max(0, (beat - step.startBeat) / span)) : 0;
		return {
			measureIndex: step.measureIndex,
			rect: step.gap.rect,
			radius: step.gap.radius,
			progress,
		};
	}

	/* Inverse of positionAt over a step range: the step whose `[x, glideToX]` segment contains the
	 * score-space `x`, and the exact beat interpolated within it. Steps in a range run left to right,
	 * contiguous (`step[i].glideToX === step[i+1].x` on the same system) except after a gap, which
	 * stops at its box's right edge: an `x` in the jump from there to the next onset (signatures, a
	 * barline) falls to the next step at frac 0, its start, where positionAt lands after the gap. An
	 * `x` left of the first step clamps to frac 0 and right of the last to frac 1. Null if the range
	 * is empty/invalid. */
	resolveX(
		x: number,
		startStep: number,
		endStep: number,
	): { stepIndex: number; beat: number } | null {
		if (startStep > endStep) {
			return null;
		}
		let stepIndex = startStep;
		for (let i = startStep; i <= endStep; i++) {
			const step = this.steps[i];
			if (!step) {
				return null;
			}
			stepIndex = i;
			if (x < step.glideToX) {
				break;
			}
		}
		const step = this.steps[stepIndex];
		if (!step) {
			return null;
		}
		const span = step.glideToX - step.x;
		const frac = span > 0 ? Math.min(1, Math.max(0, (x - step.x) / span)) : 0;
		const beat = step.startBeat + (step.endBeat - step.startBeat) * frac;
		return { stepIndex, beat };
	}

	/* Started/sustained/stopped moving from one step to another (or from nothing, `from = null`). */
	classify(from: number | null, to: number): CursorTransition {
		const prev = from === null ? null : (this.steps[from]?.active ?? null);
		const next = this.steps[to]?.active ?? [];
		return Sequence.classifyTransition(prev, next, this.tiedFrom);
	}

	/* Notes to visually highlight at a step: its active set expanded across ties in both directions,
	 * so a whole tie chain lights together while any note in it is sounding (an origin stays lit while
	 * its continuation plays, and vice versa). Distinct from `active`/`classify`, which stay
	 * onset-based so audio doesn't re-attack a tied-over voice. The caller blanks this once playback
	 * is done. */
	getHighlighted(index: number): readonly Note[] {
		const active = this.steps[index]?.active;
		if (!active) {
			return [];
		}
		const lit = new Set<Note>(active);
		const queue = [...active];
		for (let note = queue.pop(); note; note = queue.pop()) {
			for (const neighbor of this.tieAdjacency.get(note) ?? []) {
				if (!lit.has(neighbor)) {
					lit.add(neighbor);
					queue.push(neighbor);
				}
			}
		}
		return [...lit];
	}

	/* The earliest step a note sounds in (its first occurrence under repeats), or null if unrendered. */
	getFirstStepOfNote(note: Note): number | null {
		return this.firstStepOfNote.get(note) ?? null;
	}

	/* The earliest step in a measure (its first occurrence under repeats), or null if it has none. */
	getFirstStepOfMeasure(measureIndex: number): number | null {
		return this.firstStepOfMeasure.get(measureIndex) ?? null;
	}

	/* The first occurrence's contiguous run of steps for a measure, or null if it has none. The run
	 * is contiguous because a measure's onsets are emitted together, in playback order. A
	 * consolidated multi-measure rest lead covers all of its swallowed measures on that box. */
	getStepRangeOfMeasure(
		measureIndex: number,
	): { start: number; end: number } | null {
		const start = this.firstStepOfMeasure.get(measureIndex);
		if (start === undefined) {
			return null;
		}
		const lastMeasure =
			this.multiRestEndOfMeasure.get(measureIndex) ?? measureIndex;
		let end = start;
		while (end + 1 < this.steps.length) {
			const prev = this.steps[end];
			const next = this.steps[end + 1];
			if (
				!prev ||
				!next ||
				next.measureIndex < prev.measureIndex ||
				next.measureIndex > lastMeasure
			) {
				break;
			}
			end++;
		}
		return { start, end };
	}

	/*
	 * Partition the notes active at a destination step into attacks vs. sustains relative to a source
	 * step, and the notes released. Pure set algebra over identities. A note is sustained when it was
	 * already ringing (same identity) or is tied in from a note that was; otherwise it's a (re)attack.
	 * A source note is released unless it's tied into a destination note (then it keeps ringing).
	 */
	static classifyTransition<T>(
		prevActive: readonly T[] | null,
		nextActive: readonly T[],
		tiedFrom: ReadonlyMap<T, T>,
	): { started: T[]; sustained: T[]; stopped: T[] } {
		const prev = new Set(prevActive ?? []);
		const next = new Set(nextActive);
		const started: T[] = [];
		const sustained: T[] = [];
		const tiedOut = new Set<T>();

		for (const n of nextActive) {
			const from = tiedFrom.get(n);
			if (prev.has(n)) {
				sustained.push(n);
			} else if (from !== undefined && prev.has(from)) {
				sustained.push(n);
				tiedOut.add(from);
			} else {
				started.push(n);
			}
		}

		const stopped: T[] = [];
		for (const p of prevActive ?? []) {
			if (!next.has(p) && !tiedOut.has(p)) {
				stopped.push(p);
			}
		}
		return { started, sustained, stopped };
	}
}

/* What getNoteNearMs looks for: notes of a preferred `voice`, falling back to any note when that
 * voice has none near, or only occurrences of one `note`, with no fallback. */
export interface NoteNearMsOptions {
	voice?: Pick<MNote, 'part' | 'voice'> | null;
	note?: Note;
}

/* A measure's repeat structure, as the iterator consumes it. `times` is the number of *back-jumps*
 * (a plain repeat that plays twice is `times: 1`); a volta `repeatending`'s `times` is how many
 * passes that ending covers. An ending can span measures, so every measure it covers carries a
 * `repeatending` and only the run's final one sets `last`: the measure playback jumps from.
 * `number` is the ending's FIRST pass number ("1" -> 1, "2,3" -> 2), which is what tells two
 * adjacent volta groups apart: a run whose number is not greater than the previous run's has
 * restarted, so it belongs to an enclosing repeat block rather than to the same group.
 * Derived from MusicXML barlines/endings by SequenceFactory. */
export type Jump =
	| { type: 'repeatstart' }
	| { type: 'repeatend'; times: number; afterJump?: boolean }
	| {
			type: 'repeatending';
			times: number;
			last: boolean;
			number: number;
			afterJump?: boolean;
	  }
	/* Navigation from `<sound>`: a landmark (`segno`, `coda`, id null when unnamed), or a jump
	 * (`dacapo`, `dalsegno`, `tocoda`) taken at the measure's end, or the `fine` stop. They only fire
	 * after a D.C./D.S. has been taken, except the jump itself, unless `passes` (`time-only`)
	 * overrides which visits trigger them. */
	| { type: 'segno'; id: string | null }
	| { type: 'coda'; id: string | null }
	| { type: 'dacapo'; passes?: number[] }
	| { type: 'dalsegno'; id: string | null; passes?: number[] }
	| { type: 'tocoda'; id: string | null; passes?: number[] }
	| {
			type: 'fine';
			passes?: number[];
			/** Numeric `<sound fine="..."/>` final note/rest duration in quarter-note beats. */
			durationBeats?: number;
			/** Measure beat where the `<sound fine>` sits, for resolving the final note before it. */
			beat?: number;
			/** Resolved played length of the measure on the stopping pass, in quarter-note beats. */
			endBeat?: number;
	  };

/** One tempo change inside a measure, at a beat offset and optional 1-based pass filter. */
export interface TempoChange {
	beat: number;
	bpm: number;
	passes?: number[];
}

/** One tempo word inside a measure (a rit., an "a tempo"), at a beat offset and optional 1-based
 * pass filter. `until` is where a gradual change's dashed line ends it, when it has one. */
export type TempoCue = TempoWord & {
	beat: number;
	passes?: number[];
	until?: { measureIndex: number; beat: number };
};

/* One measure in document (visual) order. `beats` is its played length in quarter-note beats (the
 * max note end, or the meter); `tempoBpm` is the quarter-note BPM in effect at its start, or null to
 * carry the previous (the piece starts at 120 if never set). `tempoChanges`, when present, carries
 * all beat-positioned and pass-filtered tempo changes for the measure and supersedes `tempoBpm`.
 * `tempoCues` are the words that move the tempo without stating a rate, and `holds` the stretches
 * its fermatas lengthen (see TempoPlanner).
 * `systemRect` is the measure's full system box: the bar's vertical span and the x it clamps to at a
 * line end. */
export interface MeasureInfo {
	index: number;
	beats: number;
	tempoBpm: number | null;
	tempoChanges?: readonly TempoChange[];
	tempoCues?: readonly TempoCue[];
	holds?: readonly FermataHold[];
	jumps: Jump[];
	systemRect: Rect;
	/** Set on a gap measure: it plays for exactly this many ms regardless of tempo
	 * (its `beats` are nominal: the factory maps them to gapMs via a dedicated tempo
	 * segment) and gets a synthesized silent step spanning it. */
	gapMs?: number;
	/** Visual rounded card bounds for a gap measure, matching what draw-pass painted. */
	gapCard?: StepGap;
	/** For a measure swallowed by a consolidated `<multiple-rest>`, the lead measure's index whose box it shares. */
	multiRestLead?: number;
}

/* A rendered, time-bearing note (a notation notehead or rest). A grace note appears here with the
 * slot it plays in, taken from a neighbor that plays shorter for it (see
 * SequenceFactory.placeGraces); tab ghosts never do. `note` is the element identity used in active
 * sets; `tiedFrom` is the note this one continues from across a tie, so a tied continuation reads as
 * a sustain rather than a re-attack. `x` is null for playback-only notes (written notes inside
 * measure-repeat, beat-repeat, or slash bars that draw no notehead). */
export interface SequenceNote {
	note: Note;
	measureIndex: number;
	measureBeat: number;
	beats: number;
	x: number | null;
	tiedFrom: Note | null;
	/** Hidden (`print-object="no"`) note: keeps its beat slot and x-anchor without sounding. */
	silent?: boolean;
}

/* Everything the timeline is built from. A fake supplies plain values in tests; SequenceFactory
 * builds the real one from `RawGeometry` + the parsed parts. */
export interface SequenceInput {
	measures: MeasureInfo[];
	notes: SequenceNote[];
	pedals?: readonly MeasurePedalMark[];
}

/* One stop in playback order: the onset of a tickable. The active set is constant across
 * `[startBeat, endBeat)`. `x`/`glideToX` are the bar's onset position and where it glides to by the
 * step's end (the next onset on the same system, or the measure box's right edge at a line break
 * and for a gap);
 * `systemRect` is its vertical span. */
export interface StepGap {
	readonly rect: Rect;
	readonly radius: number;
}

export interface Step {
	readonly index: number;
	readonly measureIndex: number;
	readonly startBeat: number;
	readonly endBeat: number;
	readonly startMs: number;
	readonly endMs: number;
	readonly x: number;
	readonly glideToX: number;
	readonly systemRect: Rect;
	readonly gap?: StepGap;
	readonly active: readonly Note[];
}

/* A built timeline as data (Sequence.model): what a snapshot carries instead of the document
 * the timeline was built from. Notes are indexes into the score's notes; a step's times come
 * back from the tempo segments. */
export interface SequenceModel {
	steps: Array<
		Omit<Step, 'index' | 'startMs' | 'endMs' | 'active'> & {
			active: number[];
		}
	>;
	segments: readonly TempoSegment[];
	durationBeats: number;
	measureCount: number;
	ties: Array<[number, number]>;
	pedals: Array<{
		partId: string;
		beat: number;
		pedal: PedalKind;
		depth: number;
	}>;
	multiRests?: Array<[number, number]>;
}

/* What changed between two cursor positions: notes to attack (a re-struck pitch shows in both
 * `started` and `stopped`), notes held or tied through (do not re-attack), and notes released
 * (a note tied into the next step is excluded: it keeps ringing). */
export interface CursorTransition {
	readonly started: readonly Note[];
	readonly sustained: readonly Note[];
	readonly stopped: readonly Note[];
}
