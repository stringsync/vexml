import { DEFAULT_TEMPO_BPM } from './constants';
import type { MeasureInfo, TempoChange } from './sequence';
import type { TempoSegment } from './tempo-map';

const BEAT_EPSILON = 1e-6;
// How many measures a gradual change with no line of its own may run to reach the next tempo
// mark or the end of the score. Past that the mark is about later music, not this change.
const GLIDE_REACH_MEASURES = 8;
// How long a gradual change lasts when nothing within reach ends it.
const LONE_GLIDE_MEASURES = 2;

/** One pass through a measure in playback order, at its place on the timeline. */
export interface TempoPass {
	readonly measure: MeasureInfo;
	/** 1-based count of the times this measure has played, this one included. */
	readonly visit: number;
	readonly startBeat: number;
	readonly endBeat: number;
	readonly playedBeats: number;
}

/**
 * Turns a score's tempo marks into the rate segments playback runs on: rates it states, the
 * gradual changes its words ask for, the holds its fermatas make, and gaps that play for a
 * fixed time.
 *
 * Marks are resolved on the music's own beats, leaving gaps out, so inserting a gap never
 * changes how long the music around it takes.
 */
export class TempoPlanner {
	private readonly music: readonly MusicPass[];
	private readonly totalBeats: number;

	constructor(private readonly passes: readonly TempoPass[]) {
		let at = 0;
		this.music = passes
			.filter((pass) => pass.measure.gapMs === undefined)
			.map((pass) => {
				const start = at;
				at += pass.playedBeats;
				return { pass, start, end: at };
			});
		this.totalBeats = at;
	}

	segments(): TempoSegment[] {
		const rates = this.rates();
		const musicOf = new Map(this.music.map((music) => [music.pass, music]));
		const segments: TempoSegment[] = [];
		let first = 0;
		for (const pass of this.passes) {
			const { startBeat, endBeat, playedBeats, measure } = pass;
			const music = musicOf.get(pass);
			if (!music) {
				segments.push({
					startBeat,
					endBeat,
					bpm: (playedBeats * 60000) / (measure.gapMs ?? 0),
				});
				continue;
			}
			while ((rates[first]?.endBeat ?? Infinity) <= music.start) {
				first++;
			}
			for (let i = first; i < rates.length; i++) {
				const rate = rates[i] as TempoSegment;
				if (rate.startBeat >= music.end) {
					break;
				}
				const from = Math.max(0, rate.startBeat - music.start);
				const to = Math.min(playedBeats, rate.endBeat - music.start);
				if (to - from <= BEAT_EPSILON) {
					continue;
				}
				const { bpm, endBpm } = slice(
					rate,
					music.start + from,
					music.start + to,
				);
				segments.push({
					startBeat: startBeat + from,
					endBeat: to === playedBeats ? endBeat : startBeat + to,
					bpm,
					...(endBpm === undefined ? {} : { endBpm }),
				});
			}
		}
		return this.held(segments);
	}

	/* The rates over the music's own beats, before measures, gaps and holds divide them. */
	private rates(): TempoSegment[] {
		const events = this.events();
		const rates: TempoSegment[] = [];
		let cursor = 0;
		let bpm = DEFAULT_TEMPO_BPM;
		// The last rate the score stated: what a gradual change leaves and "a tempo" returns to.
		let stated = bpm;
		let opening = bpm;
		const runTo = (beat: number, endBpm: number) => {
			if (beat > cursor + BEAT_EPSILON) {
				rates.push({
					startBeat: cursor,
					endBeat: beat,
					bpm,
					...(endBpm === bpm ? {} : { endBpm }),
				});
				cursor = beat;
			}
			bpm = endBpm;
		};
		for (const [i, event] of events.entries()) {
			if (event.type === 'glide') {
				// One that starts under a glide still running is already part of it.
				if (event.beat < cursor - BEAT_EPSILON) {
					continue;
				}
				runTo(event.beat, bpm);
				const glide = this.glide(event, events.slice(i + 1), bpm);
				runTo(glide.endBeat, glide.bpm);
				if (!glide.lasts) {
					bpm = stated;
				}
				continue;
			}
			runTo(event.beat, bpm);
			if (event.type === 'rate') {
				stated = event.bpm;
				if (event.beat <= BEAT_EPSILON) {
					opening = stated;
				}
			} else if (event.type === 'opening') {
				stated = opening;
			}
			bpm = stated;
		}
		runTo(this.totalBeats, bpm);
		return rates;
	}

	/*
	 * Where a gradual change ends, the rate it reaches there, and whether that rate lasts until
	 * the next mark. It ends with its dashed line, else at the next mark or the end of the
	 * score when one is within reach, and lands on the next stated rate when that lies the way it
	 * is heading. Repeats of the instruction while it runs, as on each staff or at a new
	 * system, are the same change. One that no mark follows within reach gives the stated tempo
	 * back, the way a player takes a lone "rit." before a new phrase.
	 */
	private glide(
		start: GlideEvent,
		later: readonly TempoEvent[],
		from: number,
	): { endBeat: number; bpm: number; lasts: boolean } {
		const slower = start.ratio < 1;
		let ratio = start.ratio;
		let last = start;
		let next: TempoEvent | null = null;
		for (const event of later) {
			const runsUntil =
				last.until ?? this.measuresOn(last.beat, GLIDE_REACH_MEASURES);
			if (
				event.type === 'glide' &&
				event.ratio < 1 === slower &&
				event.beat < runsUntil - BEAT_EPSILON
			) {
				ratio = slower
					? Math.min(ratio, event.ratio)
					: Math.max(ratio, event.ratio);
				last = event;
				continue;
			}
			next = event;
			break;
		}
		const horizon = Math.max(start.beat, next?.beat ?? this.totalBeats);
		const inReach = (beat: number, measures: number) =>
			horizon <= this.measuresOn(beat, measures) + BEAT_EPSILON;
		let endBeat = horizon;
		let lasts = true;
		if (last.until !== null) {
			endBeat = Math.min(last.until, horizon);
			lasts = inReach(endBeat, GLIDE_REACH_MEASURES);
		} else if (!inReach(last.beat, GLIDE_REACH_MEASURES)) {
			endBeat = this.measuresOn(last.beat, LONE_GLIDE_MEASURES);
			lasts = false;
		}
		const landing =
			next?.type === 'rate' &&
			next.bpm < from === slower &&
			next.bpm !== from &&
			inReach(endBeat, 1)
				? next.bpm
				: null;
		return { endBeat, bpm: landing ?? from * ratio, lasts };
	}

	private measuresOn(beat: number, count: number): number {
		const index = this.music.findIndex(({ end }) => beat < end - BEAT_EPSILON);
		return index === -1
			? this.totalBeats
			: (this.music[index + count - 1]?.end ?? this.totalBeats);
	}

	/* Every tempo mark in playback order, rates ahead of the gradual change they open. */
	private events(): TempoEvent[] {
		const events: TempoEvent[] = [];
		let previous = -1;
		for (const [i, { pass, start }] of this.music.entries()) {
			const { measure, playedBeats, visit } = pass;
			const beatOf = (beat: number) =>
				start + Math.max(0, Math.min(playedBeats, beat));
			// A jump back replays the music from before the change, at the tempo stated for it.
			if (measure.index <= previous) {
				events.push({ type: 'stated', beat: start });
			}
			previous = measure.index;
			const inMeasure: TempoEvent[] = tempoChangesOf(measure, visit).map(
				({ beat, bpm }) => ({ type: 'rate', beat: beatOf(beat), bpm }),
			);
			for (const cue of measure.tempoCues ?? []) {
				if (cue.passes && !cue.passes.includes(visit)) {
					continue;
				}
				const beat = beatOf(cue.beat);
				if (cue.type === 'glide') {
					const until = cue.until ? this.beatFrom(i, cue.until) : null;
					inMeasure.push({
						type: 'glide',
						beat,
						ratio: cue.ratio,
						until: until !== null && until > beat + BEAT_EPSILON ? until : null,
					});
				} else {
					inMeasure.push({
						type: cue.type === 'a-tempo' ? 'stated' : 'opening',
						beat,
					});
				}
			}
			events.push(
				...inMeasure.sort(
					(a, b) =>
						a.beat - b.beat || EVENT_ORDER[a.type] - EVENT_ORDER[b.type],
				),
			);
		}
		return events;
	}

	/* The beat of a place in the document the next time playback reaches it. */
	private beatFrom(
		from: number,
		place: { measureIndex: number; beat: number },
	): number | null {
		const music = this.music
			.slice(from)
			.find(({ pass }) => pass.measure.index === place.measureIndex);
		return music
			? music.start + Math.min(music.pass.playedBeats, place.beat)
			: null;
	}

	/* The segments with each fermata's hold slowing the beats it covers. */
	private held(segments: readonly TempoSegment[]): TempoSegment[] {
		const holds = this.passes.flatMap(({ measure, startBeat, endBeat }) =>
			(measure.holds ?? []).map((hold) => ({
				startBeat: startBeat + hold.startBeat,
				endBeat: Math.min(endBeat, startBeat + hold.endBeat),
				slowdown: 1 + hold.extraBeats / (hold.endBeat - hold.startBeat),
			})),
		);
		if (holds.length === 0) {
			return [...segments];
		}
		const held: TempoSegment[] = [];
		let first = 0;
		for (const segment of segments) {
			let at = segment.startBeat;
			while (
				(holds[first]?.endBeat ?? Infinity) <=
				segment.startBeat + BEAT_EPSILON
			) {
				first++;
			}
			for (let i = first; i < holds.length; i++) {
				const hold = holds[i] as (typeof holds)[number];
				if (hold.startBeat >= segment.endBeat - BEAT_EPSILON) {
					break;
				}
				const from = Math.max(at, hold.startBeat);
				const to = Math.min(segment.endBeat, hold.endBeat);
				if (to <= from + BEAT_EPSILON) {
					continue;
				}
				if (from > at + BEAT_EPSILON) {
					held.push(slice(segment, at, from));
				}
				const { bpm, endBpm, ...beats } = slice(segment, from, to);
				held.push({
					...beats,
					bpm: bpm / hold.slowdown,
					...(endBpm === undefined ? {} : { endBpm: endBpm / hold.slowdown }),
				});
				at = to;
			}
			if (segment.endBeat > at + BEAT_EPSILON) {
				held.push(slice(segment, at, segment.endBeat));
			}
		}
		return held;
	}
}

interface MusicPass {
	readonly pass: TempoPass;
	readonly start: number;
	readonly end: number;
}

type GlideEvent = {
	type: 'glide';
	beat: number;
	ratio: number;
	until: number | null;
};

type TempoEvent =
	| GlideEvent
	| { type: 'rate'; beat: number; bpm: number }
	/* Back to the last stated rate. */
	| { type: 'stated'; beat: number }
	/* Back to the rate the score opens at. */
	| { type: 'opening'; beat: number };

const EVENT_ORDER: Readonly<Record<TempoEvent['type'], number>> = {
	stated: 0,
	opening: 0,
	rate: 1,
	glide: 2,
};

function tempoChangesOf(measure: MeasureInfo, visit: number): TempoChange[] {
	if (measure.tempoChanges !== undefined) {
		return measure.tempoChanges
			.filter((c) => !c.passes || c.passes.includes(visit))
			.sort((a, b) => a.beat - b.beat);
	}
	return measure.tempoBpm === null ? [] : [{ beat: 0, bpm: measure.tempoBpm }];
}

function slice(
	segment: TempoSegment,
	startBeat: number,
	endBeat: number,
): TempoSegment {
	const { bpm, endBpm } = segment;
	if (endBpm === undefined) {
		return { startBeat, endBeat, bpm };
	}
	const perBeat = (endBpm - bpm) / (segment.endBeat - segment.startBeat);
	const rateAt = (beat: number) =>
		beat === segment.endBeat
			? endBpm
			: bpm + perBeat * (beat - segment.startBeat);
	return {
		startBeat,
		endBeat,
		bpm: rateAt(startBeat),
		endBpm: rateAt(endBeat),
	};
}
