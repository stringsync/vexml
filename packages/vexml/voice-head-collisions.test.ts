import { describe, expect, it } from 'bun:test';
import { Dot, Formatter, Stave, StaveNote, Stem, Voice } from 'vexflow/core';
import { LowerVoiceDot } from './lower-voice-dot';
import { offsetAdjacentVoices } from './voice-note-offset';

const SPACE = 10;
const HEAD_WIDTH = 10;
const WHOLE_WIDTH = 14;
const DOT_WIDTH = 4;

type Rect = {
	left: number;
	right: number;
	top: number;
	bottom: number;
};

describe('voice head, dot, and stem collisions', () => {
	describe('stemmed note paired with whole note', () => {
		it('keeps explicit stem-up above a first-voice whole note without stem overlap', () => {
			const whole = makeNote(['e/4'], 'w', Stem.UP);
			const half = makeNote(['d/5'], 'h', Stem.UP);
			formatVoices([whole, half]);

			expect(half.getStemDirection()).toBe(Stem.UP);
			expect(half.getXShift()).toBe(0);
			expect(whole.getXShift()).toBe(0);
			expectNoCrossVoiceOverlaps([whole, half]);
		});

		it('keeps explicit stem-down below a first-voice whole note without stem overlap', () => {
			const whole = makeNote(['d/5'], 'w', Stem.DOWN);
			const half = makeNote(['e/4'], 'h', Stem.DOWN);
			formatVoices([whole, half]);

			expect(half.getStemDirection()).toBe(Stem.DOWN);
			expect(half.getXShift()).toBe(0);
			expect(whole.getXShift()).toBe(0);
			expectNoCrossVoiceOverlaps([whole, half]);
		});

		it('offsets when an explicit stem points toward a whole note (both orientations)', () => {
			const wholeAbove = makeNote(['d/5'], 'w', Stem.UP);
			const upBelow = makeNote(['e/4'], 'h', Stem.UP);
			formatVoices([wholeAbove, upBelow]);

			expect(upBelow.getStemDirection()).toBe(Stem.UP);
			expectNoCrossVoiceOverlaps([wholeAbove, upBelow]);

			const wholeBelow = makeNote(['e/4'], 'w', Stem.DOWN);
			const downAbove = makeNote(['d/5'], 'h', Stem.DOWN);
			formatVoices([wholeBelow, downAbove]);

			expect(downAbove.getStemDirection()).toBe(Stem.DOWN);
			expectNoCrossVoiceOverlaps([wholeBelow, downAbove]);
		});

		it('separates whole and half notes at unisons and seconds in both orientations', () => {
			const cases = [
				['g/4', 'g/4', Stem.UP],
				['g/4', 'g/4', Stem.DOWN],
				['g/4', 'a/4', Stem.UP],
				['a/4', 'g/4', Stem.DOWN],
				['a/4', 'g/4', Stem.UP],
				['g/4', 'a/4', Stem.DOWN],
			] as const;
			const results = cases.map(([wholeKey, halfKey, stemDir]) => {
				const whole = makeNote([wholeKey], 'w', stemDir);
				const half = makeNote([halfKey], 'h', stemDir);
				formatVoices([whole, half]);
				return {
					stemMatches: half.getStemDirection() === stemDir,
					overlaps: crossVoiceOverlaps([whole, half]),
				};
			});

			expect(results).toEqual(
				cases.map(() => ({ stemMatches: true, overlaps: 0 })),
			);
		});

		it('keeps control swap (v1 stemmed, v2 whole) and two-half pairs aligned', () => {
			const half = makeNote(['d/5'], 'h', Stem.UP);
			const whole = makeNote(['e/4'], 'w', Stem.DOWN);
			formatVoices([half, whole]);
			expect(half.getStemDirection()).toBe(Stem.UP);
			expect(half.getXShift()).toBe(0);
			expect(whole.getXShift()).toBe(0);
			expectNoCrossVoiceOverlaps([half, whole]);

			const upperHalf = makeNote(['d/5'], 'h', Stem.UP);
			const lowerHalf = makeNote(['e/4'], 'h', Stem.DOWN);
			formatVoices([upperHalf, lowerHalf]);
			expect(upperHalf.getXShift()).toBe(0);
			expect(lowerHalf.getXShift()).toBe(0);
			expectNoCrossVoiceOverlaps([upperHalf, lowerHalf]);
		});
	});

	describe('dotted two-voice chords', () => {
		it('separates crossed dotted chords in both voices and aligns dots clear of heads', () => {
			const up = makeNote(['e/4', 'a/4'], 'hd', Stem.UP, { dots: 1 });
			const down = makeNote(['c/4', 'f/4'], 'hd', Stem.DOWN, {
				dots: 1,
				lowerVoice: true,
			});
			formatVoices([up, down]);

			expect(down.getXShift()).toBe(0);
			expect(up.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([up, down]);
		});

		it('separates crossed dotted quarter chords in both voices', () => {
			const up = makeNote(['e/4', 'a/4'], 'qd', Stem.UP, { dots: 1 });
			const down = makeNote(['c/4', 'f/4'], 'qd', Stem.DOWN, {
				dots: 1,
				lowerVoice: true,
			});
			formatVoices([up, down]);

			expect(down.getXShift()).toBe(0);
			expect(up.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([up, down]);
		});

		it('separates crossed chords when only the upper voice is dotted', () => {
			const up = makeNote(['e/4', 'a/4'], 'hd', Stem.UP, { dots: 1 });
			const down = makeNote(['d/4', 'g/4'], 'h', Stem.DOWN);
			formatVoices([up, down]);

			expect(down.getXShift()).toBe(0);
			expect(up.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([up, down]);
		});

		it('separates crossed chords when only the lower voice is dotted', () => {
			const up = makeNote(['e/4', 'a/4'], 'h', Stem.UP);
			const down = makeNote(['d/4', 'g/4'], 'hd', Stem.DOWN, {
				dots: 1,
				lowerVoice: true,
			});
			formatVoices([up, down]);

			expect(down.getXShift()).toBe(0);
			expect(up.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([up, down]);
		});

		it('separates uncrossed chords sharing a unison when only one voice is dotted', () => {
			const upDotted = makeNote(['g/4', 'b/4'], 'hd', Stem.UP, { dots: 1 });
			const downPlain = makeNote(['e/4', 'g/4'], 'h', Stem.DOWN);
			formatVoices([upDotted, downPlain]);

			expect(upDotted.getXShift()).toBe(0);
			expect(downPlain.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([upDotted, downPlain]);

			const upPlain = makeNote(['g/4', 'b/4'], 'h', Stem.UP);
			const downDotted = makeNote(['e/4', 'g/4'], 'hd', Stem.DOWN, {
				dots: 1,
				lowerVoice: true,
			});
			formatVoices([upPlain, downDotted]);

			expect(upPlain.getXShift()).toBe(0);
			expect(downDotted.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([upPlain, downDotted]);
		});

		it('separates uncrossed chords touching at a second with dots in either or both voices', () => {
			const cases = [
				[1, 1],
				[1, 0],
				[0, 1],
			] as const;
			const results = cases.map(([upDots, downDots]) => {
				const up = makeNote(['a/4', 'c/5'], upDots ? 'hd' : 'h', Stem.UP, {
					dots: upDots,
				});
				const down = makeNote(
					['e/4', 'g/4'],
					downDots ? 'hd' : 'h',
					Stem.DOWN,
					{
						dots: downDots,
						lowerVoice: true,
					},
				);
				formatVoices([up, down]);
				return {
					upShift: up.getXShift(),
					downShifted: down.getXShift() > HEAD_WIDTH,
					overlaps: crossVoiceOverlaps([up, down]),
				};
			});

			expect(results).toEqual(
				cases.map(() => ({ upShift: 0, downShifted: true, overlaps: 0 })),
			);
		});

		it('keeps undotted crossed chords, uncrossed third-apart chords, and single-note controls put', () => {
			const undottedUp = makeNote(['e/4', 'a/4'], 'h', Stem.UP);
			const undottedDown = makeNote(['d/4', 'g/4'], 'h', Stem.DOWN);
			formatVoices([undottedUp, undottedDown]);
			expect(undottedDown.getXShift()).toBe(0);
			expect(undottedUp.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([undottedUp, undottedDown]);

			const thirdUp = makeNote(['c/5', 'e/5'], 'qd', Stem.UP, { dots: 1 });
			const thirdDown = makeNote(['e/4', 'g/4'], 'qd', Stem.DOWN, {
				dots: 1,
				lowerVoice: true,
			});
			formatVoices([thirdUp, thirdDown]);
			expect(thirdUp.getXShift()).toBe(0);
			expect(thirdDown.getXShift()).toBe(0);
			expectNoCrossVoiceOverlaps([thirdUp, thirdDown]);

			// dot-adjacent-upper-only: lone upper dot over lower head of single notes stays put.
			const singleUp = makeNote(['b/4'], 'qd', Stem.UP, { dots: 1 });
			const singleDown = makeNote(['a/4'], 'q', Stem.DOWN);
			formatVoices([singleUp, singleDown]);
			expect(singleUp.getXShift()).toBe(0);
			expect(singleDown.getXShift()).toBeGreaterThan(HEAD_WIDTH);
		});
	});

	describe('three voices with a whole note', () => {
		it('separates h/q/w unison into three non-overlapping columns', () => {
			const v1 = makeNote(['g/4'], 'h', Stem.UP);
			const v2 = makeNote(['g/4'], 'q', Stem.DOWN);
			const v3 = makeNote(['g/4'], 'w', Stem.DOWN);
			formatVoices([v1, v2, v3]);

			expectNoCrossVoiceOverlaps([v1, v2, v3]);
		});

		it('separates h/h/w second in both orientations without overprinting', () => {
			const v1 = makeNote(['a/4'], 'h', Stem.UP);
			const v2 = makeNote(['g/4'], 'h', Stem.DOWN);
			const v3 = makeNote(['a/4'], 'w', Stem.DOWN);
			formatVoices([v1, v2, v3]);
			expectNoCrossVoiceOverlaps([v1, v2, v3]);

			const c1 = makeNote(['g/4'], 'h', Stem.UP);
			const c2 = makeNote(['a/4'], 'h', Stem.DOWN);
			const c3 = makeNote(['g/4'], 'w', Stem.DOWN);
			formatVoices([c1, c2, c3]);
			expectNoCrossVoiceOverlaps([c1, c2, c3]);
		});

		it('displaces whole note when it shares pitch with v1 or v2 while keeping thirds aligned', () => {
			const v1a = makeNote(['c/5'], 'h', Stem.UP);
			const v2a = makeNote(['a/4'], 'h', Stem.DOWN);
			const v3a = makeNote(['a/4'], 'w', Stem.DOWN);
			formatVoices([v1a, v2a, v3a]);
			expect(v1a.getXShift()).toBe(0);
			expect(v2a.getXShift()).toBe(0);
			expect(v3a.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([v1a, v2a, v3a]);

			const v1b = makeNote(['c/5'], 'h', Stem.UP);
			const v2b = makeNote(['e/4'], 'h', Stem.DOWN);
			const v3b = makeNote(['c/5'], 'w', Stem.DOWN);
			formatVoices([v1b, v2b, v3b]);
			expect(v1b.getXShift()).toBe(0);
			expect(v2b.getXShift()).toBe(0);
			expect(v3b.getXShift()).toBeGreaterThan(HEAD_WIDTH);
			expectNoCrossVoiceOverlaps([v1b, v2b, v3b]);
		});

		it('keeps well-separated three voices with a whole note in one column', () => {
			const v1 = makeNote(['e/5'], 'h', Stem.UP);
			const v2 = makeNote(['a/4'], 'w', Stem.DOWN);
			const v3 = makeNote(['d/4'], 'h', Stem.DOWN);
			formatVoices([v1, v2, v3]);

			expect(v1.getXShift()).toBe(0);
			expect(v2.getXShift()).toBe(0);
			expect(v3.getXShift()).toBe(0);
			expectNoCrossVoiceOverlaps([v1, v2, v3]);
		});

		it('keeps two same-direction voices plus a whole note collision-free', () => {
			const v1 = makeNote(['e/5'], 'h', Stem.UP);
			const v2 = makeNote(['b/4'], 'h', Stem.UP);
			const v3 = makeNote(['b/4'], 'w', Stem.DOWN);
			formatVoices([v1, v2, v3]);

			expect(v1.getXShift()).toBe(0);
			expect(v2.getXShift()).toBeGreaterThan(3);
			expect(v3.getXShift()).toBeGreaterThan(v2.getXShift());
			expectNoCrossVoiceOverlaps([v1, v2, v3]);
		});
	});
});

interface NoteOptions {
	dots?: number;
	lowerVoice?: boolean;
}

function makeNote(
	keys: string[],
	duration: string,
	stemDirection: number,
	opts?: NoteOptions,
): StaveNote {
	const note = new StaveNote({ keys, duration, stemDirection });
	const width = duration.startsWith('w') ? WHOLE_WIDTH : HEAD_WIDTH;
	for (const head of note.noteHeads) {
		(head as unknown as { width: number }).width = width;
	}
	const dots = opts?.dots ?? 0;
	if (dots > 0) {
		if (opts?.lowerVoice) {
			LowerVoiceDot.attach(note, dots);
		} else {
			for (let i = 0; i < dots; i++) {
				Dot.buildAndAttach([note], { all: true });
			}
		}
		for (const dot of Dot.getDots(note)) {
			(dot as unknown as { width: number }).width = DOT_WIDTH;
		}
	}
	return note;
}

function formatVoices(notes: StaveNote[]): void {
	const stave = new Stave(0, 0, 300);
	const voices = notes.map((note) => {
		note.setStave(stave);
		return new Voice({ numBeats: 4, beatValue: 4 })
			.setStrict(false)
			.addTickables([note]);
	});
	new Formatter().joinVoices(voices);
	offsetAdjacentVoices(voices);
	notes[0]?.getModifierContext()?.preFormat();
}

function headRects(note: StaveNote): Rect[] {
	const glyphWidth = note.getGlyphWidth();
	const stemDir = note.getStemDirection();
	return note.getKeyProps().map((prop, index) => {
		const head = note.noteHeads[index];
		const displaced = head?.isDisplaced() ?? false;
		let dx = 0;
		if (displaced) {
			dx = stemDir === Stem.UP ? glyphWidth : -glyphWidth;
		}
		const left = note.getXShift() + dx;
		const cy = -prop.line * SPACE;
		return {
			left,
			right: left + glyphWidth,
			top: cy - SPACE * 0.45,
			bottom: cy + SPACE * 0.45,
		};
	});
}

function stemRect(note: StaveNote): Rect | null {
	if (!note.hasStem() || note.getStem()?.isVisible() !== true) {
		return null;
	}
	const lines = note.getKeyProps().map((p) => p.line);
	const minLine = Math.min(...lines);
	const maxLine = Math.max(...lines);
	const stemLen = note.getStemLength() / 10;
	const stemDir = note.getStemDirection();
	const left =
		note.getXShift() +
		(stemDir === Stem.UP ? note.getGlyphWidth() - Stem.WIDTH : 0);
	if (stemDir === Stem.UP) {
		return {
			left,
			right: left + Stem.WIDTH,
			top: -(maxLine + stemLen) * SPACE,
			bottom: -minLine * SPACE,
		};
	}
	return {
		left,
		right: left + Stem.WIDTH,
		top: -maxLine * SPACE,
		bottom: -(minLine - stemLen) * SPACE,
	};
}

function dotRects(note: StaveNote): Rect[] {
	const props = note.getKeyProps();
	const originX = note.getGlyphWidth() + note.getXShift() + 2;
	return Dot.getDots(note).flatMap((dot) => {
		const index = dot.checkIndex();
		const prop = props[index];
		if (!prop) {
			return [];
		}
		const left = originX + dot.getXShift();
		const dotShiftY = (dot as unknown as { dotShiftY: number }).dotShiftY;
		const line = prop.line - dotShiftY;
		const cy = -line * SPACE;
		return [
			{
				left,
				right: left + DOT_WIDTH,
				top: cy - 2,
				bottom: cy + 2,
			},
		];
	});
}

function overlaps(a: Rect, b: Rect): boolean {
	return (
		a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
	);
}

function crossVoiceOverlaps(notes: StaveNote[]): number {
	let count = 0;
	for (let i = 0; i < notes.length; i++) {
		const a = notes[i];
		if (!a) {
			continue;
		}
		const aHeads = headRects(a);
		const aStem = stemRect(a);
		const aDots = dotRects(a);
		for (let j = i + 1; j < notes.length; j++) {
			const b = notes[j];
			if (!b) {
				continue;
			}
			const bHeads = headRects(b);
			const bStem = stemRect(b);
			const bDots = dotRects(b);
			for (const ha of aHeads) {
				for (const hb of bHeads) {
					if (overlaps(ha, hb)) {
						count++;
					}
				}
				if (bStem && overlaps(ha, bStem)) {
					count++;
				}
				for (const db of bDots) {
					if (overlaps(ha, db)) {
						count++;
					}
				}
			}
			for (const hb of bHeads) {
				if (aStem && overlaps(hb, aStem)) {
					count++;
				}
				for (const da of aDots) {
					if (overlaps(hb, da)) {
						count++;
					}
				}
			}
			if (aStem && bStem && overlaps(aStem, bStem)) {
				count++;
			}
			for (const da of aDots) {
				if (bStem && overlaps(da, bStem)) {
					count++;
				}
				for (const db of bDots) {
					if (overlaps(da, db)) {
						count++;
					}
				}
			}
			for (const db of bDots) {
				if (aStem && overlaps(db, aStem)) {
					count++;
				}
			}
		}
	}
	return count;
}

function expectNoCrossVoiceOverlaps(notes: StaveNote[]): void {
	expect(crossVoiceOverlaps(notes)).toBe(0);
}
