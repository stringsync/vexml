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
		!plainVisibleNote(a) ||
		!plainVisibleNote(b) ||
		!plainVisibleNote(c) ||
		a.getVoice() === b.getVoice() ||
		a.getVoice() === c.getVoice() ||
		b.getVoice() === c.getVoice()
	) {
		return false;
	}
	if (!plainStemmedNote(a) || !plainStemmedNote(b) || !plainStemmedNote(c)) {
		return offsetThreeVoicesWithStemless(context, members, [a, b, c]);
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

type PlacedNote = {
	note: StaveNote;
	x: number;
};

function offsetThreeVoicesWithStemless(
	context: ModifierContext,
	members: ReturnType<ModifierContext['getMembers']>,
	notes: [StaveNote, StaveNote, StaveNote],
): boolean {
	const stemmed = notes.filter(plainStemmedNote);
	const stemless = notes.filter((n) => !plainStemmedNote(n));
	const placed: PlacedNote[] = [];

	if (stemmed.length === 2) {
		const [s1, s2] = stemmed as [StaveNote, StaveNote];
		placeTwoStemmed(s1, s2, placed);
	} else if (stemmed[0]) {
		placed.push({ note: stemmed[0], x: 0 });
	}

	for (const w of stemless) {
		const x = findClearX(w, placed);
		placed.push({ note: w, x });
	}

	const firstWidth = notes[0].getVoiceShiftWidth();
	let maxRight = firstWidth;
	for (const { note, x } of placed) {
		if (x > 0) {
			note.setXShift(x);
		}
		maxRight = Math.max(maxRight, x + noteRightExtent(note));
	}
	const extraRight = maxRight - firstWidth;
	if (extraRight > 0) {
		context.getState().rightShift += extraRight;
	}

	const tail = members.splice(1);
	try {
		context.preFormat();
	} finally {
		members.push(...tail);
	}
	return true;
}

function placeTwoStemmed(
	s1: StaveNote,
	s2: StaveNote,
	placed: PlacedNote[],
): void {
	if (s1.getStemDirection() === s2.getStemDirection()) {
		const [higher, lower] = comparePitch(s1, s2) >= 0 ? [s1, s2] : [s2, s1];
		const flagBeamOverride = hasFlagOrBeam(higher) && !hasFlagOrBeam(lower);
		const left = flagBeamOverride ? lower : higher;
		const right = flagBeamOverride ? higher : lower;
		const headsCollide = keyLines(left).some((l) =>
			keyLines(right).some((r) => Math.abs(l - r) < 1),
		);
		const fullShift =
			Math.max(left.getVoiceShiftWidth(), right.getVoiceShiftWidth()) + 2;
		const headWidth = Math.max(left.getGlyphWidth(), right.getGlyphWidth());
		const shift =
			flagBeamOverride || headsCollide
				? fullShift
				: Math.max(headWidth * 0.5, Stem.WIDTH + 3);
		placed.push({ note: left, x: 0 }, { note: right, x: shift });
		return;
	}

	const [up, down] = s1.getStemDirection() === Stem.UP ? [s1, s2] : [s2, s1];
	const upLines = keyLines(up);
	const downLines = keyLines(down);
	const gap = Math.min(...upLines) - Math.max(...downLines);
	if (gap >= 1) {
		placed.push({ note: up, x: 0 }, { note: down, x: 0 });
		return;
	}
	if (gap < 0) {
		const shift = Math.max(up.getGlyphWidth(), down.getGlyphWidth()) + 2;
		placed.push({ note: down, x: 0 }, { note: up, x: shift });
		return;
	}
	const shift =
		Math.max(up.getVoiceShiftWidth(), down.getVoiceShiftWidth()) + 2;
	placed.push({ note: up, x: 0 }, { note: down, x: shift });
}

function findClearX(note: StaveNote, placed: PlacedNote[]): number {
	const wLines = keyLines(note);
	const wWidth = noteRightExtent(note);
	let x = 0;
	const maxIter = placed.length + 1;
	for (let iter = 0; iter < maxIter; iter++) {
		let nextX = x;
		for (const other of placed) {
			if (collidesAt(wLines, x, wWidth, other.note, other.x)) {
				nextX = Math.max(nextX, other.x + noteRightExtent(other.note) + 2);
			}
		}
		if (!Number.isFinite(nextX) || nextX <= x) {
			return x;
		}
		x = nextX;
	}
	return x;
}

function collidesAt(
	wLines: number[],
	wx: number,
	wWidth: number,
	other: StaveNote,
	ox: number,
): boolean {
	const oLeft = ox - noteLeftExtent(other);
	const oRight = ox + noteRightExtent(other);
	const horizOverlap = wx < oRight + 1 && wx + wWidth > oLeft - 1;
	if (!horizOverlap) {
		return false;
	}
	const oLines = keyLines(other);
	if (wLines.some((w) => oLines.some((o) => Math.abs(w - o) < 1))) {
		return true;
	}
	if (!plainStemmedNote(other)) {
		return false;
	}
	const stemLen = other.getStemLength() / 10;
	const stemDir = other.getStemDirection();
	const stemX =
		ox + (stemDir === Stem.UP ? other.getGlyphWidth() - Stem.WIDTH : 0);
	if (wx > stemX + Stem.WIDTH || wx + wWidth < stemX) {
		return false;
	}
	const stemMin =
		stemDir === Stem.UP ? Math.min(...oLines) : Math.min(...oLines) - stemLen;
	const stemMax =
		stemDir === Stem.UP ? Math.max(...oLines) + stemLen : Math.max(...oLines);
	return wLines.some((w) => w >= stemMin - 0.5 && w <= stemMax + 0.5);
}

function noteLeftExtent(note: StaveNote): number {
	return note.getStemDirection() === Stem.DOWN
		? note.getVoiceShiftWidth() - note.getGlyphWidth()
		: 0;
}

function noteRightExtent(note: StaveNote): number {
	return note.getStemDirection() === Stem.UP
		? note.getVoiceShiftWidth()
		: note.getGlyphWidth();
}

function plainVisibleNote(note: StaveNote): boolean {
	return note.renderOptions.draw !== false && !note.isRest();
}

function plainStemmedNote(note: StaveNote): boolean {
	return (
		plainVisibleNote(note) &&
		note.hasStem() &&
		note.getStem()?.isVisible() === true
	);
}
