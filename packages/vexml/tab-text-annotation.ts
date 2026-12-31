import { Annotation, Modifier } from 'vexflow/core';

/**
 * TAB-stave text annotation (<other-technical> like "Slap", "Pop", "P.M.") whose baseline is
 * pinned above the top TAB line and top-string fret digits by SystemFormatter.pinTabAnnotations
 * so labels never touch the staff line, fret numbers, or vibratos.
 */
export class TabTextAnnotation extends Annotation {
	private pinnedBaselineY: number | null = null;

	constructor(text: string) {
		super(text);
		// Pinned by SystemFormatter.pinTabAnnotations rather than VexFlow's Annotation stacking.
		this.phraseManaged = true;
		this.setVerticalJustification(Annotation.VerticalJustify.TOP);
	}

	setBaselineY(y: number): void {
		this.pinnedBaselineY = y;
	}

	getBaselineY(): number | null {
		return this.pinnedBaselineY;
	}

	/** Vertical ink span once pinned by SystemFormatter.pinTabAnnotations, or null beforehand. */
	inkVerticalBounds(): { top: number; bottom: number } | null {
		if (this.pinnedBaselineY === null) {
			return null;
		}
		return {
			top: this.pinnedBaselineY - 14,
			bottom: this.pinnedBaselineY,
		};
	}

	override draw(): void {
		if (this.pinnedBaselineY === null) {
			super.draw();
			return;
		}
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		const start = note.getModifierStartXY(Modifier.Position.ABOVE, this.index);
		// TabNote draws frets centered on start.x - width/2; center the label over that fret x.
		const noteWidth = (note as unknown as { width?: number }).width ?? 0;
		this.x = start.x - noteWidth / 2 - this.getWidth() / 2;
		this.y = this.pinnedBaselineY;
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
