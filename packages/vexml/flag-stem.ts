import type { StemmableNote } from 'vexflow/core';

/* Bravura's flags stack 7.5px apart at the default font scale. */
const FLAG_STEP_PX = 7.5;

/*
 * How far past the 3½-space stem a flagged note's stem reaches so its flags clear the
 * notehead: one flag step for each tail beyond the 16th's two (Behind Bars pp. 15-16). This
 * matches vexflow's `stemBeamExtension` through the 128th, but vexflow's table then grows by
 * only 2.5px per flag, which leaves the 256th, 512th, and 1024th flags piled onto the head.
 */
export function extraFlagStemPx(note: StemmableNote): number {
	const tails = note.getGlyphProps().beamCount ?? 0;
	return Math.max(0, tails - 2) * FLAG_STEP_PX;
}
