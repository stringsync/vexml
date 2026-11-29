import { type ModifierContext, StaveNote, Stem } from 'vexflow/core';

/**
 * Behind Bars p. 313: when three voices share a stave and two have stems in
 * the same direction, displace the lower same-direction voice to the right,
 * overlapping noteheads vertically where pitches allow. Overriding that rule,
 * if only one of the two same-direction voices carries a flag or beam, move
 * that voice to the right clear of the other notehead so its stem and beam
 * do not collide.
 */
export function offsetThreeVoices(
	context: ModifierContext,
	members: ReturnType<ModifierContext['getMembers']>,
): boolean {
	if (members.length !== 3) {
		return false;
	}
	const notes = members.filter(
		(member): member is StaveNote => member instanceof StaveNote,
	);
	if (notes.length !== 3) {
		return false;
	}
	const [a, b, c] = notes as [StaveNote, StaveNote, StaveNote];
	if (
		!plainStemmedNote(a) ||
		!plainStemmedNote(b) ||
		!plainStemmedNote(c) ||
		a.getVoice() === b.getVoice() ||
		a.getVoice() === c.getVoice() ||
		b.getVoice() === c.getVoice()
	) {
		return false;
	}

	const up = notes.filter((n) => n.getStemDirection() === Stem.UP);
	const down = notes.filter((n) => n.getStemDirection() === Stem.DOWN);
	if (
		!(
			(up.length === 2 && down.length === 1) ||
			(down.length === 2 && up.length === 1)
		)
	) {
		return false;
	}

	const same = up.length === 2 ? up : down;
	const other = (up.length === 1 ? up[0] : down[0]) as StaveNote;
	const [firstSame, secondSame] = same as [StaveNote, StaveNote];
	const [higher, lower] =
		comparePitch(firstSame, secondSame) >= 0
			? [firstSame, secondSame]
			: [secondSame, firstSame];

	const higherHasTailOrBeam = hasFlagOrBeam(higher);
	const lowerHasTailOrBeam = hasFlagOrBeam(lower);
	const flagBeamOverride = higherHasTailOrBeam && !lowerHasTailOrBeam;
	const left = flagBeamOverride ? lower : higher;
	const right = flagBeamOverride ? higher : lower;

	const leftLines = keyLines(left);
	const rightLines = keyLines(right);
	const otherLines = keyLines(other);

	const otherLeftCrossed =
		other.getStemDirection() === Stem.UP
			? Math.min(...otherLines) < Math.max(...leftLines)
			: Math.min(...leftLines) < Math.max(...otherLines);
	const otherLeftSecond = otherLines.some((o) =>
		leftLines.some((l) => Math.abs(o - l) === 0.5),
	);
	const baseShift =
		otherLeftCrossed || otherLeftSecond
			? Math.max(other.getVoiceShiftWidth(), left.getVoiceShiftWidth()) + 2
			: 0;

	const headsCollide = leftLines.some((l) =>
		rightLines.some((r) => Math.abs(l - r) < 1),
	);
	const fullShift =
		Math.max(left.getVoiceShiftWidth(), right.getVoiceShiftWidth()) + 2;
	const headWidth = Math.max(left.getGlyphWidth(), right.getGlyphWidth());
	// When the lower same-direction voice moves right and pitches are at least
	// a third apart, overlap the noteheads vertically (~half a head width) while
	// keeping the two stems clearly separated. When the higher voice moves right
	// (flag/beam override) or heads are within a second, clear the full head.
	const sameShift =
		flagBeamOverride || headsCollide
			? fullShift
			: Math.max(headWidth * 0.5, Stem.WIDTH + 3);

	if (baseShift > 0) {
		left.setXShift(baseShift);
	}
	const totalShift = baseShift + sameShift;
	right.setXShift(totalShift);
	context.getState().rightShift += totalShift;

	// Bypass VexFlow's three-voice StaveNote.format (which always shifts the
	// middle voice), while formatting all other modifier categories normally.
	const tail = members.splice(1);
	try {
		context.preFormat();
	} finally {
		members.push(...tail);
	}
	return true;
}

function hasFlagOrBeam(note: StaveNote): boolean {
	return note.hasFlag() || note.hasBeam();
}

function keyLines(note: StaveNote): number[] {
	return note.getKeyProps().map(({ line }) => line);
}

function comparePitch(a: StaveNote, b: StaveNote): number {
	const aLines = keyLines(a);
	const bLines = keyLines(b);
	const maxDiff = Math.max(...aLines) - Math.max(...bLines);
	if (maxDiff !== 0) {
		return maxDiff;
	}
	return Math.min(...aLines) - Math.min(...bLines);
}

function plainStemmedNote(note: StaveNote): boolean {
	return (
		note.renderOptions.draw !== false &&
		!note.isRest() &&
		note.hasStem() &&
		note.getStem()?.isVisible() === true
	);
}
