import type { Note } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Accidental,
	Element,
	Metrics,
	Modifier,
	type Stave,
	type StaveNote,
	Stroke,
	VibratoBracket,
} from 'vexflow/core';
import { StaveOrnament } from './stave-ornament';

/* Air between the right edge of the `tr` sign and the start of the wavy line, in stave spaces. */
const TRILL_SIGN_GAP_SPACES = 0.2;
/* Air before a following notehead or accidental, in stave spaces. */
const NEXT_NOTE_GAP_SPACES = 0.15;
/* Air before a closing barline so the wavy line does not collide with it, in stave spaces. */
const BARLINE_GAP_SPACES = 0.15;
/* Vertical alignment inside `tr`: slightly below midpoint to sit level with the body of the `r`. */
const TRILL_CENTER_RATIO = 0.55;
/* Minimum fraction of a single wiggle glyph needed before drawing one in a tight gap. */
const MIN_SINGLE_WIGGLE_RATIO = 0.7;
/* Default SMuFL wiggleTrill glyph codepoint used by VexFlow's Vibrato. */
const DEFAULT_VIBRATO_CODE = 0xeab0;
/* Air between the top ink of the wavy line and a mid-trill accidental-mark above it. */
const ACCIDENTAL_GAP = 4;

export type TrillLineEnd =
	| { kind: 'before-note'; note: StaveNote }
	| { kind: 'barline'; stave: Stave };

export interface TrillLineAccidental {
	readonly note: StaveNote;
	readonly code: string;
	readonly text?: string;
	readonly color?: string;
}

/*
 * A trill extension line (<notations><ornaments><wavy-line>) engraved to Behind Bars p. 136:
 * starts directly after the `tr` sign (vertically aligned with it), and runs to just before
 * the following notehead/accidental or the closing barline (across tied notes for their full
 * duration) without overshooting its endpoint.
 */
export class TrillLine extends VibratoBracket {
	private vibratoCode = DEFAULT_VIBRATO_CODE;
	private liftPx = 0;
	private dropPx = 0;
	private topY: number | undefined;
	private bottomY: number | undefined;

	constructor(
		readonly startNote: StaveNote,
		stopNote: StaveNote,
		readonly end: TrillLineEnd,
		readonly startLead?: Note,
		readonly accidentals: readonly TrillLineAccidental[] = [],
		private readonly explicitBelow = false,
		readonly continued = false,
	) {
		super({ start: startNote, stop: stopNote });
	}

	getTopY(): number | undefined {
		return this.topY;
	}

	getBottomY(): number | undefined {
		return this.bottomY;
	}

	override setVibratoCode(code: number): this {
		this.vibratoCode = code;
		return super.setVibratoCode(code);
	}

	setLift(px: number): this {
		this.liftPx = Math.max(0, px);
		return this;
	}

	setDrop(px: number): this {
		this.dropPx = Math.max(0, px);
		return this;
	}

	get trillSign(): StaveOrnament | undefined {
		if (this.continued) {
			return undefined;
		}
		return this.startNote
			.getModifiers()
			.find(
				(mod): mod is StaveOrnament =>
					mod instanceof StaveOrnament && mod.isTrill,
			);
	}

	get below(): boolean {
		const trill = this.trillSign;
		return trill
			? trill.getPosition() === Modifier.Position.BELOW
			: this.explicitBelow;
	}

	/* Bounding box of the wavy line's ink at its current lift/drop, or null if zero-width. */
	inkRect(): Rect | null {
		const stave = this.startNote.getStave();
		if (!stave) {
			return null;
		}
		const space = stave.getSpacingBetweenLines();
		const { startX, y } = this.startOrigin(stave, space);
		const stopX = this.stopEdge(space);
		if (stopX <= startX) {
			return null;
		}
		const code = String.fromCodePoint(this.vibratoCode);
		this.vibrato.setText(code);
		const ink = this.vibrato.getTextInk(0, 0);
		return new Rect(
			startX,
			y - this.liftPx + this.dropPx + ink.y,
			stopX - startX,
			ink.h,
		);
	}

	override draw(): void {
		const ctx = this.checkContext();
		this.setRendered();
		const stave = this.startNote.checkStave();
		const space = stave.getSpacingBetweenLines();
		const { startX, y } = this.startOrigin(stave, space);
		const stopX = this.stopEdge(space);
		const available = stopX - startX;
		if (available <= 0) {
			return;
		}
		const code = String.fromCodePoint(this.vibratoCode);
		this.vibrato.setText(code);
		const unitWidth = this.vibrato.getWidth();
		if (unitWidth <= 0) {
			return;
		}
		let count = Math.floor(available / unitWidth);
		if (count === 0 && available >= unitWidth * MIN_SINGLE_WIGGLE_RATIO) {
			count = 1;
		}
		if (count <= 0) {
			return;
		}
		this.vibrato.setText(code.repeat(count));
		const ink = this.vibrato.getTextInk(0, 0);
		const drawX = startX - ink.x;
		const drawY = y - this.liftPx + this.dropPx;
		this.vibrato.renderText(ctx, drawX, drawY);
		const wavyInk = this.vibrato.getTextInk(drawX, drawY);
		this.topY = wavyInk.y;
		this.bottomY = wavyInk.y + wavyInk.h;
		for (const mark of this.accidentals) {
			const acc = new Element().setText(
				mark.text ?? new Accidental(mark.code).getText(),
			);
			acc.setFontSize(Metrics.get('Accidental.grace.fontSize'));
			if (mark.color) {
				acc.setStyle({ fillStyle: mark.color, strokeStyle: mark.color });
			}
			const metrics = acc.getTextMetrics();
			const noteStart = mark.note.getModifierStartXY(
				Modifier.Position.ABOVE,
				0,
			);
			const accX = noteStart.x - acc.getWidth() / 2;
			const accY =
				wavyInk.y - ACCIDENTAL_GAP - metrics.actualBoundingBoxDescent;
			acc.renderText(ctx, accX, accY);
			const accTop = accY - metrics.actualBoundingBoxAscent;
			if (accTop < this.topY) {
				this.topY = accTop;
			}
		}
	}

	/* Where the wavy line starts: right after the `tr` sign and level with it, or at the
	 * start note's x and default top/bottom text line for a standalone wavy line with no `tr`. */
	private startOrigin(
		stave: Stave,
		space: number,
	): { startX: number; y: number } {
		if (this.continued) {
			return {
				startX: stave.getNoteStartX(),
				y: this.below
					? stave.getYForBottomText(this.line + 1)
					: stave.getYForTopText(this.line),
			};
		}
		const trill = this.trillSign;
		if (!trill) {
			return {
				startX: this.startNote.getAbsoluteX(),
				y: this.below
					? stave.getYForBottomText(this.line + 1)
					: stave.getYForTopText(this.line),
			};
		}
		const trBox = trill.getBoundingBox();
		// Read the `tr` glyph's own ink (excluding any upper/lower accidental) so the wavy
		// line aligns vertically with `tr` rather than the combined ornament+accidental box.
		const trInk = trill.getTextInk(trill.getX(), trill.getY());
		const code = String.fromCodePoint(this.vibratoCode);
		this.vibrato.setText(code);
		const wiggleInk = this.vibrato.getTextInk(0, 0);
		const targetCenterY = trInk.y + trInk.h * TRILL_CENTER_RATIO;
		const y = targetCenterY - (wiggleInk.y + wiggleInk.h / 2);
		return {
			startX: trBox.getX() + trBox.getW() + TRILL_SIGN_GAP_SPACES * space,
			y,
		};
	}

	/* Rightmost x the wavy line may reach: just before the target note's leftmost ink
	 * (including accidentals) or just before the closing barline. */
	private stopEdge(space: number): number {
		if (this.end.kind === 'barline') {
			return (
				this.end.stave.getX() +
				this.end.stave.getWidth() -
				BARLINE_GAP_SPACES * space
			);
		}
		return this.noteLeftEdge(this.end.note) - NEXT_NOTE_GAP_SPACES * space;
	}

	private noteLeftEdge(note: StaveNote): number {
		let left = note.getNoteHeadBeginX();
		for (const head of note.noteHeads) {
			if (head.isRendered()) {
				left = Math.min(left, head.getBoundingBox().getX());
			}
		}
		for (const mod of note.getModifiers()) {
			if (mod.getPosition() !== Modifier.Position.LEFT) {
				continue;
			}
			if (mod instanceof Accidental) {
				left = Math.min(left, mod.getInkBounds().getX());
			} else if (mod.getCategory() === Stroke.CATEGORY) {
				const start = note.getModifierStartXY(
					Modifier.Position.LEFT,
					mod.checkIndex(),
				);
				left = Math.min(left, start.x + mod.getXShift() - mod.getWidth());
			}
		}
		return left;
	}
}
