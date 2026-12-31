import { Rect } from 'core/geometry';
import { Annotation, Modifier } from 'vexflow/core';
import type { TechnicalMark } from './technical-mark';

/*
 * A <technical> mark that engraves as stacked text off the note: the fingering/pluck label
 * and the string-number ring. A chord's marks read as one COLUMN clear of the stave, in chord
 * order, which is how both MuseScore and OSMD engrave them.
 *
 * The column is positioned by the draw pass (SystemFormatter.pinTechnicals), the same arrangement
 * lyrics use: an Annotation for the text drawing and the width it reserves, but its own
 * baseline. vexflow's own stacking can't do it: Annotation.format hands every mark on a note
 * LOW in the stave the same text line, so they print through each other, and its
 * FretHandFinger/StringNumber each keep separate text-line accounting measured from their own
 * anchor, so two of them on one note collide too.
 */
export abstract class TechnicalAnnotation
	extends Annotation
	implements TechnicalMark
{
	readonly kind = 'technical' as const;

	protected baselineY = 0;
	private pinned = false;
	/** Set when SystemFormatter.pinTechnicals lifted this mark outside an overlapping slur. */
	clearedOverSlur = false;

	constructor(
		text: string,
		/** Which side of the stave this mark stacks on (<technical placement>). */
		public below: boolean,
	) {
		super(text);
		// Pinned by SystemFormatter.pinTechnicals rather than VexFlow's Annotation stacking,
		// so VexFlow's Tuplet.getYPosition must not measure the unpinned computeY() position.
		this.phraseManaged = true;
		this.setVerticalJustification(
			below
				? Annotation.VerticalJustify.BOTTOM
				: Annotation.VerticalJustify.TOP,
		);
	}

	protected setBelow(below: boolean): void {
		this.below = below;
		this.setVerticalJustification(
			below
				? Annotation.VerticalJustify.BOTTOM
				: Annotation.VerticalJustify.TOP,
		);
	}

	/** How much vertical room this mark claims in its column, ink plus air. */
	abstract rowHeight(): number;

	/** Vertical ink span once pinned by SystemFormatter.pinTechnicals, or null beforehand. */
	abstract inkVerticalBounds(): { top: number; bottom: number } | null;

	/** Half the mark's horizontal ink span around its note center. */
	inkHalfWidth(): number {
		return this.getWidth() / 2;
	}

	/** Outer ink bounds once pinned by SystemFormatter.pinTechnicals, or null beforehand. */
	inkRect(): Rect | null {
		const v = this.inkVerticalBounds();
		if (!v) {
			return null;
		}
		const halfW = this.inkHalfWidth();
		let centerX = this.getX() + this.getWidth() / 2;
		if (!this.isRendered() && this.note) {
			centerX = this.note.getModifierStartXY(
				Modifier.Position.ABOVE,
				this.index,
			).x;
		}
		return new Rect(centerX - halfW, v.top, 2 * halfW, v.bottom - v.top);
	}

	setBaselineY(y: number): void {
		this.baselineY = y;
		this.pinned = true;
	}

	isPinned(): boolean {
		return this.pinned;
	}

	/** Where the text's own baseline goes: the row's bottom edge, unless a subclass draws
	 * something around the text that it has to sit inside. */
	protected textBaselineY(): number {
		return this.baselineY;
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		// Center on the notehead, the same horizontal treatment a CENTER-justified
		// Annotation gets; only the vertical placement is ours.
		const start = note.getModifierStartXY(Modifier.Position.ABOVE, this.index);
		this.x = start.x - this.getWidth() / 2;
		this.y = this.textBaselineY();
		const style = this.getStyle();
		if (style?.fillStyle || style?.strokeStyle) {
			ctx.save();
			if (style.fillStyle) {
				ctx.setFillStyle(style.fillStyle);
			}
			if (style.strokeStyle) {
				ctx.setStrokeStyle(style.strokeStyle);
			}
			try {
				this.renderText(ctx, 0, 0);
			} finally {
				ctx.restore();
			}
		} else {
			this.renderText(ctx, 0, 0);
		}
	}
}
