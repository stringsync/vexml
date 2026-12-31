import { DEFAULT_TEMPO_BPM } from './constants';

/**
 * One stretch of the timeline, in quarter-note beats. It plays at `bpm` throughout, or glides
 * evenly over its beats from `bpm` to `endBpm` when that is set (a rit. or an accel.).
 */
export type TempoSegment = {
	startBeat: number;
	endBeat: number;
	bpm: number;
	endBpm?: number;
};

/**
 * The score's tempo map: the contiguous, ordered rate segments playback runs on, and the two
 * conversions between beats and milliseconds they define.
 *
 * SequenceFactory builds one while it walks playback order and hands it to the Sequence, which
 * is why this is its own object rather than a pair of Sequence methods: the factory has to date
 * its own steps before there is a Sequence to ask.
 */
export class TempoMap {
	constructor(readonly segments: readonly TempoSegment[]) {}

	/**
	 * Quarter-note beats -> milliseconds. Folds the elapsed time of every segment the beat spans,
	 * plus the partial of the segment it lands in. A beat past the last segment extrapolates at
	 * the rate the last segment ends on.
	 */
	msAt(beats: number): number {
		const last = this.segments.at(-1);
		if (!last) {
			return (beats / DEFAULT_TEMPO_BPM) * 60000;
		}
		let ms = 0;
		for (const seg of this.segments) {
			if (beats <= seg.startBeat) {
				break;
			}
			ms += msInto(seg, Math.min(beats, seg.endBeat) - seg.startBeat);
		}
		if (beats > last.endBeat) {
			ms += ((beats - last.endBeat) / (last.endBpm ?? last.bpm)) * 60000;
		}
		return ms;
	}

	/** Milliseconds -> quarter-note beats: the monotonic inverse of {@link msAt}. */
	beatsAt(ms: number): number {
		const last = this.segments.at(-1);
		if (!last) {
			return (ms / 60000) * DEFAULT_TEMPO_BPM;
		}
		let elapsed = 0;
		for (const seg of this.segments) {
			const segMs = msInto(seg, seg.endBeat - seg.startBeat);
			if (ms <= elapsed + segMs) {
				return seg.startBeat + beatsInto(seg, ms - elapsed);
			}
			elapsed += segMs;
		}
		return last.endBeat + ((ms - elapsed) / 60000) * (last.endBpm ?? last.bpm);
	}
}

// How much a gliding segment's rate changes per beat, as a fraction of its opening rate: 0 for
// a constant one. The rate is linear in beats, so elapsed time is its reciprocal's integral, a
// logarithm; log1p and expm1 keep both directions exact for a glide that barely moves.
function growthPerBeat(seg: TempoSegment): number {
	const beats = seg.endBeat - seg.startBeat;
	return seg.endBpm === undefined || beats <= 0
		? 0
		: (seg.endBpm / seg.bpm - 1) / beats;
}

function msInto(seg: TempoSegment, beats: number): number {
	const growth = growthPerBeat(seg);
	const evenBeats = growth === 0 ? beats : Math.log1p(growth * beats) / growth;
	return (evenBeats / seg.bpm) * 60000;
}

function beatsInto(seg: TempoSegment, ms: number): number {
	const growth = growthPerBeat(seg);
	const evenBeats = (ms / 60000) * seg.bpm;
	return growth === 0 ? evenBeats : Math.expm1(growth * evenBeats) / growth;
}
