import type { Note } from '@stringsync/mdom';
import { GhostNote } from 'vexflow/core';
import { EPSILON } from './constants';
import type { ScoreReader } from './score-reader';

/*
 * Translates an mdom note's length to the terms vexflow wants: a duration code for a note that
 * draws, and a run of invisible GhostNotes for time that passes without one. Every tickable
 * builder (notation, tablature, and the voice assembler over both) dates its output through
 * this.
 */
export class DurationTranslator {
	constructor(private readonly reader: ScoreReader) {}

	/**
	 * A note's vexflow duration code. <type> is optional in MusicXML (Finale omits it on the
	 * rests it inserts to hold a voice open, and on a `<rest measure="yes"/>`), so fall back to
	 * the note's own <duration>. A rest lasting its whole meter is a whole-measure rest, drawn
	 * as a whole rest in meters shorter than 4/2 or 8/4 and as a breve rest in 4/2, 8/4 and
	 * larger meters (Behind Bars p. 160); otherwise the duration maps to the note value it
	 * equals. An unrecognized type, or a duration matching no plain note value, falls back to
	 * 'q'.
	 */
	code(lead: Note): string {
		if (lead.isMeasureRest) {
			const meter = this.reader.meterBeats(lead.time);
			const beats =
				meter > 0
					? meter
					: (this.reader.beatsOf(lead) ?? (lead.type === 'breve' ? 8 : 0));
			return beats >= 8 - EPSILON ? '1/2' : 'w';
		}
		if (lead.type) {
			return (
				(Object.hasOwn(DURATION_CODES, lead.type)
					? DURATION_CODES[lead.type]
					: undefined) ?? 'q'
			);
		}
		const beats = this.reader.beatsOf(lead);
		if (beats === null) {
			return 'q';
		}
		if (lead.isRest && this.fillsMeter(lead, beats)) {
			return beats >= 8 - EPSILON ? '1/2' : 'w';
		}
		return BEAT_CODES.find(([b]) => Math.abs(b - beats) < EPSILON)?.[1] ?? 'q';
	}

	private fillsMeter(lead: Note, beats: number): boolean {
		const meter = this.reader.meterBeats(lead.time);
		return meter > 0 && Math.abs(meter - beats) < EPSILON;
	}

	/**
	 * Fill a timing gap (in quarter-note beats) with invisible GhostNotes: tickables
	 * that reserve the gap's time but draw nothing, so a voice that starts late or has
	 * an internal hole stays aligned with its sibling voices. Exact down to a 1024th.
	 */
	ghostNotes(beats: number): GhostNote[] {
		if (!Number.isFinite(beats) || beats <= EPSILON) {
			return [];
		}
		// Greedy largest-first: MusicXML gaps are dyadic, so this lands exactly down to a 1024th
		// (the epsilon guards float drift). ponytail: a non-dyadic gap (e.g. a lone tuplet-sized
		// hole) drops a sub-1024th remainder; add tuplet ghosts if that ever shows up.
		const ghosts: GhostNote[] = [];
		let remaining = beats;
		for (const [duration, value] of GHOST_DURATIONS) {
			while (remaining >= value - EPSILON && ghosts.length < MAX_GHOST_NOTES) {
				ghosts.push(new GhostNote({ duration }));
				remaining -= value;
			}
			if (ghosts.length >= MAX_GHOST_NOTES) {
				break;
			}
		}
		return ghosts;
	}
}

const MAX_GHOST_NOTES = 256;

// MusicXML <type> -> vexflow duration code; rests append 'r'.
const DURATION_CODES: Record<string, string> = {
	maxima: '1/8',
	long: '1/4',
	breve: '1/2',
	whole: 'w',
	half: 'h',
	quarter: 'q',
	eighth: '8',
	'16th': '16',
	'32nd': '32',
	'64th': '64',
	'128th': '128',
	'256th': '256',
	'512th': '512',
	'1024th': '1024',
};

// Quarter-note beats -> vexflow duration code, for a note that omits <type> (see code()).
const BEAT_CODES: [beats: number, code: string][] = [
	[32, '1/8'],
	[16, '1/4'],
	[8, '1/2'],
	[4, 'w'],
	[2, 'h'],
	[1, 'q'],
	[0.5, '8'],
	[0.25, '16'],
	[0.125, '32'],
	[0.0625, '64'],
	[0.03125, '128'],
	[0.015625, '256'],
	[0.0078125, '512'],
	[0.00390625, '1024'],
];

// Largest first, because ghostNotes fills a gap greedily.
const GHOST_DURATIONS: [code: string, beats: number][] = [
	['w', 4],
	['h', 2],
	['q', 1],
	['8', 0.5],
	['16', 0.25],
	['32', 0.125],
	['64', 0.0625],
	['128', 0.03125],
	['256', 0.015625],
	['512', 0.0078125],
	['1024', 0.00390625],
];
