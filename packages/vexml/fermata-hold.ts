import type { Note as MNote } from '@stringsync/mdom';
import { isCueNote } from './cue-note';

// Written length -> held length, by fermata shape. The Henze shapes and the double forms follow
// the lengths their SMuFL glyphs are named for (see FERMATA_GLYPHS).
const HOLD_RATIOS: Readonly<Record<string, number>> = {
	'double-angled': 1.25,
	angled: 1.35,
	'half-curve': 1.35,
	normal: 1.75,
	square: 2.25,
	'double-dot': 2.25,
	'double-square': 2.5,
};
const DEFAULT_HOLD_RATIO = 1.75;
const EPSILON = 1e-6;

/** A stretch of a measure that plays longer than written: `extraBeats` more, at the tempo in
 * force there, spread evenly over [startBeat, endBeat). */
export interface FermataHold {
	startBeat: number;
	endBeat: number;
	extraBeats: number;
}

/** A note's played span within its measure, in quarter-note beats. */
export interface HeldSpan {
	onset: number;
	end: number;
	/** How many times its written length its fermata holds it for, or null without one. */
	holdRatio: number | null;
}

/** How many times its written length `note`'s fermata holds it for, or null when it has none. A
 * grace or cue note holds nothing up. */
export function fermataHoldRatio(note: MNote): number | null {
	if (
		note.child('notations') === null ||
		note.fermata === null ||
		note.isGrace ||
		isCueNote(note)
	) {
		return null;
	}
	return HOLD_RATIOS[note.fermataShape ?? 'normal'] ?? DEFAULT_HOLD_RATIO;
}

/**
 * Where a measure waits on its fermatas, given every part's notes and rests in it. Fermatas
 * written over each other are one hold, taken where all of them sound together and as long as
 * the longest asks. It falls after the last onset there, so a voice moving under a held note
 * reaches its own last note in time before everything waits.
 */
export function fermataHolds(notes: readonly HeldSpan[]): FermataHold[] {
	const held = notes
		.filter((n) => n.holdRatio !== null && n.end > n.onset + EPSILON)
		.sort((a, b) => a.onset - b.onset);
	const holds: FermataHold[] = [];
	for (const { onset, end, holdRatio } of held) {
		const extraBeats = (end - onset) * ((holdRatio ?? 1) - 1);
		const open = holds.at(-1);
		if (open && onset < open.endBeat - EPSILON) {
			open.startBeat = onset;
			open.endBeat = Math.min(open.endBeat, end);
			open.extraBeats = Math.max(open.extraBeats, extraBeats);
		} else {
			holds.push({ startBeat: onset, endBeat: end, extraBeats });
		}
	}
	for (const hold of holds) {
		for (const { onset } of notes) {
			if (onset > hold.startBeat && onset < hold.endBeat - EPSILON) {
				hold.startBeat = onset;
			}
		}
	}
	return holds;
}
