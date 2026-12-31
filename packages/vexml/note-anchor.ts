import type { Stave, StemmableNote } from 'vexflow/core';

/**
 * Horizontal anchor for a mark attached to `note`: a centered whole-bar rest
 * sits in the middle of the bar, so marks starting or stopping on it anchor at
 * beat 1 (`stave.getNoteStartX()`) instead of `note.getAbsoluteX()`.
 */
export function noteAnchorX(
	note: StemmableNote,
	stave: Stave | undefined = note.getStave(),
): number {
	return note.isCenterAligned() && stave
		? stave.getNoteStartX()
		: note.getAbsoluteX();
}
