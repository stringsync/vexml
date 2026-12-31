import { TabSlide, type TieNotes } from 'vexflow/core';
import { drawWavyLine } from './notation-slide';

export type CrispTabSlideStyle = {
	dash?: number[] | null;
	wavy?: boolean;
	/** Open-end X coordinate when the slide wraps across a system break. */
	edgeX?: number;
};

/*
 * vexflow's TabSlide strokes its two-point line with a closePath() in between (tabslide.ts
 * renderTie), which walks the segment back to where it started, so the rasterizer strokes it
 * twice and the two antialiased passes composite into a line that reads fat and blurry next to
 * the pixel-crisp string lines. Same geometry, stroked once, with optional dashed/dotted/wavy
 * line-type styling.
 */
export class CrispTabSlide extends TabSlide {
	private readonly dash: number[] | null;
	private readonly wavy: boolean;
	private readonly edgeX?: number;

	constructor(
		notes: TieNotes,
		direction?: number,
		style: CrispTabSlideStyle = {},
	) {
		super(notes, direction);
		this.dash = style.dash ?? null;
		this.wavy = style.wavy ?? false;
		this.edgeX = style.edgeX;
	}

	override getFirstX(): number {
		if (!this.getNotes().firstNote && this.edgeX !== undefined) {
			return this.edgeX;
		}
		return super.getFirstX();
	}

	override getLastX(): number {
		if (!this.getNotes().lastNote && this.edgeX !== undefined) {
			return this.edgeX;
		}
		return super.getLastX();
	}

	override renderTie(params: {
		direction: number;
		firstX: number;
		lastX: number;
		firstYs: number[];
		lastYs: number[];
	}): void {
		if (params.lastX <= params.firstX) {
			this.setRendered();
			return;
		}
		const ctx = this.checkContext();
		ctx.save();
		if (this.dash && !this.wavy) {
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
			const y1 = slideY + 3 * params.direction;
			const y2 = slideY - 3 * params.direction;
			if (this.wavy) {
				drawWavyLine(ctx, params.firstX, y1, params.lastX, y2);
			} else {
				ctx.beginPath();
				ctx.moveTo(params.firstX, y1);
				ctx.lineTo(params.lastX, y2);
				ctx.stroke();
			}
		}
		ctx.restore();
		this.setRendered();
	}
}
