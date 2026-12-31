import { Modifier, TabNote } from 'vexflow/core';

export type TabSlideTickKind = 'scoop' | 'plop' | 'doit' | 'falloff';

const TICK_GAP_PX = 3;
const TICK_RUN_RATIO = 0.62;
const TICK_RISE_RATIO = 0.9;
const TICK_LINE_WIDTH = 1.8;
const DEFAULT_TAB_LINE_SPACING = 13;

/**
 * Crisp straight diagonal slide tick flanking a TAB fret on its string:
 * `/5` (scoop), `\5` (plop), `5/` (doit), `5\` (falloff).
 */
export class TabSlideTick extends Modifier {
	readonly side: 'left' | 'right';
	readonly rising: boolean;

	constructor(
		readonly kind: TabSlideTickKind,
		private readonly scale = 1,
	) {
		super();
		this.side = kind === 'scoop' || kind === 'plop' ? 'left' : 'right';
		this.rising = kind === 'scoop' || kind === 'doit';
		this.position =
			this.side === 'left' ? Modifier.Position.LEFT : Modifier.Position.RIGHT;
		this.setWidth(TabSlideTick.extraWidth(scale));
	}

	/** Horizontal space (gap + tick run + margin) to reserve on the tick's side of the fret. */
	static extraWidth(scale = 1): number {
		const run = DEFAULT_TAB_LINE_SPACING * TICK_RUN_RATIO * scale;
		return Math.ceil((TICK_GAP_PX + 2) * scale + run);
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		if (!(note instanceof TabNote)) {
			return;
		}
		const stave = note.getStave();
		if (!stave) {
			return;
		}
		const idx = this.index ?? 0;
		const ys = note.getYs();
		const y = ys[idx] ?? ys[0];
		if (y === undefined) {
			return;
		}
		const spacing = stave.getSpacingBetweenLines();
		const halfDy = (spacing * TICK_RISE_RATIO * this.scale) / 2;
		const run = spacing * TICK_RUN_RATIO * this.scale;
		const gap = TICK_GAP_PX * this.scale;

		const fretElements = (
			note as unknown as { fretElement?: Array<{ getWidth(): number }> }
		).fretElement;
		const fretWidth =
			fretElements?.[idx]?.getWidth() ??
			(note as unknown as { width?: number }).width ??
			8;
		const centerX = note.getAbsoluteX();
		const xLeft =
			this.side === 'left'
				? centerX - fretWidth / 2 - gap - run
				: centerX + fretWidth / 2 + gap;
		const xRight = xLeft + run;
		const yStart = this.rising ? y + halfDy : y - halfDy;
		const yEnd = this.rising ? y - halfDy : y + halfDy;

		ctx.save();
		const style = this.getStyle();
		if (style?.strokeStyle) {
			ctx.setStrokeStyle(style.strokeStyle);
		} else if (style?.fillStyle) {
			ctx.setStrokeStyle(style.fillStyle);
		}
		ctx.setLineWidth(TICK_LINE_WIDTH * this.scale);
		ctx.setLineCap('round');
		try {
			ctx.beginPath();
			ctx.moveTo(xLeft, yStart);
			ctx.lineTo(xRight, yEnd);
			ctx.stroke();
		} finally {
			ctx.restore();
		}
	}
}
