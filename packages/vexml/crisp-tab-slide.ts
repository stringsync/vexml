import { TabSlide, type TieNotes } from 'vexflow/core';

export type CrispTabSlideStyle = {
	dash?: number[] | null;
};

/*
 * vexflow's TabSlide strokes its two-point line with a closePath() in between (tabslide.ts
 * renderTie), which walks the segment back to where it started, so the rasterizer strokes it
 * twice and the two antialiased passes composite into a line that reads fat and blurry next to
 * the pixel-crisp string lines. Same geometry, stroked once, with optional dashed/dotted
 * line-type styling.
 */
export class CrispTabSlide extends TabSlide {
	private readonly dash: number[] | null;

	constructor(
		notes: TieNotes,
		direction?: number,
		style: CrispTabSlideStyle = {},
	) {
		super(notes, direction);
		this.dash = style.dash ?? null;
	}

	override renderTie(params: {
		direction: number;
		firstX: number;
		lastX: number;
		firstYs: number[];
		lastYs: number[];
	}): void {
		const ctx = this.checkContext();
		ctx.save();
		if (this.dash) {
			ctx.setLineDash(this.dash);
		}
		for (const index of this.getNotes().firstIndexes ?? []) {
			const y = params.firstYs[index];
			if (typeof y !== 'number' || Number.isNaN(y)) {
				continue;
			}
			// vexflow's geometry: the line pivots on the first note's string y (plus the
			// half-pixel renderOptions.yShift its constructor sets), rising 3px on each side of
			// it for a slide up and falling for a slide down.
			const slideY = y + this.renderOptions.yShift;
			ctx.beginPath();
			ctx.moveTo(params.firstX, slideY + 3 * params.direction);
			ctx.lineTo(params.lastX, slideY - 3 * params.direction);
			ctx.stroke();
		}
		ctx.restore();
		this.setRendered();
	}
}
