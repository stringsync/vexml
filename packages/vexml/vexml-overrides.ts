import {
	Modifier,
	type NoteMetrics,
	Ornament,
	type StaveNote,
} from 'vexflow/core';

/* Minimum horizontal air kept between a left/right brush ornament's ink and the adjacent note. */
const BRUSH_ORNAMENT_CLEARANCE = 4;
/* Combined head-to-modifier gap (StaveNote.getModifierStartXY's 2px + Ornament.format's 2px). */
const ORNAMENT_SIDE_INSET = 4;

/*
 * The per-note drawing choices vexml makes on top of a stock StaveNote or GraceNote:
 * extra room before the first augmentation dot, print-leger="no" leaving the ledger
 * lines out, <notehead>none</notehead> omitting head ink while keeping stems and
 * modifiers, sounding alterations, and formatter right-shift overlap trimming.
 */
export interface VexmlNoteOverrides {
	/* Added to vexflow's indent before the first dot. */
	extraDotGap: number;
	/* False for print-leger="no": the head sits off the stave without its ledger lines. */
	ledgerLinesShown: boolean;
	/* Chord member indices with <notehead>none</notehead>: omit the head glyph while drawing modifiers. */
	hiddenNoteHeads: ReadonlySet<number>;
	/* Sounding semitone alteration per key (0 natural, 1 sharp, -1 flat), for altered-unison checks. */
	keyAlters: readonly (number | undefined)[];
	/* Shift already reflected in xShift, trimmed from modRightPx so VexFlow's formatter doesn't double-count it. */
	formatterRightShiftOverlap: number;
}

export const NO_HIDDEN_NOTE_HEADS: ReadonlySet<number> = new Set();

/*
 * Draw only the visible noteheads of `note`. Hidden heads (<notehead>none</notehead>)
 * still position themselves and invoke drawModifiers so lyrics, articulations, and dots
 * attached to that head index render normally without emitting notehead ink.
 */
export function drawVisibleNoteHeads(
	note: StaveNote,
	hidden: ReadonlySet<number>,
): void {
	const ctx = note.checkContext();
	note.noteHeads.forEach((notehead, index) => {
		if (hidden.has(index)) {
			notehead.setX(notehead.getAbsoluteX());
			note.drawModifiers(notehead);
		} else {
			notehead.setContext(ctx).drawWithStyle();
		}
	});
}

/* Trims shift already reflected in xShift from modRightPx so VexFlow's formatter doesn't double-count it. */
export function trimFormatterRightShiftOverlap<
	T extends { modRightPx: number },
>(metrics: T, overlap: number): T {
	if (overlap > 0) {
		const trim = Math.min(metrics.modRightPx, overlap);
		return { ...metrics, modRightPx: metrics.modRightPx - trim };
	}
	return metrics;
}

/*
 * VexFlow's Ornament.format advances leftShift/rightShift by markWidth + Ornament.minPadding (2px),
 * while drawing left/right brush ornaments (scoop, plop, doit, falloff) 4px off the head (2px from
 * StaveNote.getModifierStartXY plus 2px from sideOffset) and past any stem-up flag. Reserve the
 * missing inset, flag offset, ink overhang, and outer clearance so brush marks never run into
 * neighboring notes, accidentals, or barlines.
 */
export function withBrushOrnamentRoom(
	note: StaveNote,
	metrics: NoteMetrics,
	flagRightPx: number,
): NoteMetrics {
	let hasLeft = false;
	let hasRight = false;
	let leftOverhang = 0;
	let rightOverhang = 0;
	for (const mod of note.getModifiers()) {
		if (!(mod instanceof Ornament)) {
			continue;
		}
		const pos = mod.getPosition();
		if (pos === Modifier.Position.LEFT) {
			hasLeft = true;
			const ink = mod.getTextInk(0, 0);
			leftOverhang = Math.max(leftOverhang, -ink.getX());
		} else if (pos === Modifier.Position.RIGHT) {
			hasRight = true;
			const ink = mod.getTextInk(0, 0);
			rightOverhang = Math.max(
				rightOverhang,
				ink.getX() + ink.getW() - mod.getWidth(),
			);
		}
	}
	if (!hasLeft && !hasRight) {
		return metrics;
	}
	let { modLeftPx, modRightPx } = metrics;
	if (hasLeft) {
		const extraLeft = Math.max(
			0,
			ORNAMENT_SIDE_INSET -
				Ornament.minPadding +
				leftOverhang +
				BRUSH_ORNAMENT_CLEARANCE -
				metrics.leftDisplacedHeadPx,
		);
		modLeftPx += extraLeft;
	}
	if (hasRight) {
		const extraRight = Math.max(
			0,
			note.getGlyphWidth() +
				flagRightPx +
				(ORNAMENT_SIDE_INSET - Ornament.minPadding) +
				rightOverhang +
				BRUSH_ORNAMENT_CLEARANCE -
				(metrics.notePx + metrics.rightDisplacedHeadPx),
		);
		modRightPx += extraRight;
	}
	return { ...metrics, modLeftPx, modRightPx };
}
