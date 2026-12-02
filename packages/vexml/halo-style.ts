import { Rect } from 'core/geometry';
import {
	HALO_MARGIN,
	PILL_HALO_PAD_X,
	PILL_HALO_PAD_Y,
	PILL_HALO_RADIUS,
	SLUR_HALO_WIDTH,
	WEDGE_HALO_WIDTH,
} from './constants';
import type { Decoratable, HaloShape } from './decoration';
import type { DecorationStyle } from './decoration-style';
import {
	curveBounds,
	type MarkingCurve,
	type MarkingWedge,
	wedgeBounds,
} from './marking';

/*
 * Shape-aware fill-only halo painted on a `background` layer behind the base canvas so it glows
 * through the score's transparent pixels:
 * - Circle for noteheads and single-digit tab frets.
 * - Compact soft-rounded pill for rests, multi-digit tab frets, and box markings.
 * - Smooth stroked Bezier curve halo for slurs.
 * - V-wedge arm strokes for hairpins.
 */
export class HaloStyle implements DecorationStyle {
	readonly placement = 'background';

	draw(
		ctx: CanvasRenderingContext2D,
		target: Decoratable,
		color: string,
	): void {
		const shape = this.shapeOf(target);
		const b = this.bounds(target);
		ctx.save();
		if (shape.kind === 'curve') {
			this.strokeCurve(ctx, shape.curve, color, SLUR_HALO_WIDTH);
			ctx.restore();
			return;
		}
		if (shape.kind === 'wedge') {
			this.strokeWedge(ctx, shape.wedge, color, WEDGE_HALO_WIDTH);
			ctx.restore();
			return;
		}
		ctx.fillStyle = color;
		ctx.beginPath();
		if (shape.kind === 'pill') {
			const radius = Math.min(
				shape.radius ?? PILL_HALO_RADIUS,
				b.w / 2,
				b.h / 2,
			);
			traceRoundedRect(ctx, b.x, b.y, b.w, b.h, radius);
		} else {
			const radius = b.w / 2;
			ctx.arc(b.x + radius, b.y + radius, radius, 0, 2 * Math.PI);
		}
		ctx.fill();
		ctx.restore();
	}

	/** Outline the same shape as the filled halo, keeping the stroke inside its bounds. */
	drawOutline(
		ctx: CanvasRenderingContext2D,
		target: Decoratable,
		color: string,
	): void {
		const shape = this.shapeOf(target);
		const b = this.bounds(target);
		ctx.save();
		if (shape.kind === 'curve') {
			this.strokeCurve(ctx, shape.curve, color, 2);
			ctx.restore();
			return;
		}
		if (shape.kind === 'wedge') {
			this.strokeWedge(ctx, shape.wedge, color, 2);
			ctx.restore();
			return;
		}
		ctx.strokeStyle = color;
		ctx.lineWidth = 2;
		ctx.beginPath();
		if (shape.kind === 'pill') {
			const radius = Math.min(
				shape.radius ?? PILL_HALO_RADIUS,
				b.w / 2,
				b.h / 2,
			);
			traceRoundedRect(
				ctx,
				b.x + 1,
				b.y + 1,
				Math.max(0, b.w - 2),
				Math.max(0, b.h - 2),
				Math.max(0, radius - 1),
			);
		} else {
			const radius = b.w / 2;
			ctx.arc(
				b.x + radius,
				b.y + radius,
				Math.max(0, radius - 1),
				0,
				2 * Math.PI,
			);
		}
		ctx.stroke();
		ctx.restore();
	}

	bounds(target: Decoratable): Rect {
		const shape = this.shapeOf(target);
		if (shape.kind === 'curve') {
			return curveBounds(shape.curve, SLUR_HALO_WIDTH / 2 + 1);
		}
		if (shape.kind === 'wedge') {
			return wedgeBounds(shape.wedge, WEDGE_HALO_WIDTH / 2 + 1);
		}
		const r = target.rect;
		if (shape.kind === 'pill') {
			const padX = shape.padX ?? PILL_HALO_PAD_X;
			const padY = shape.padY ?? PILL_HALO_PAD_Y;
			return new Rect(r.x - padX, r.y - padY, r.w + 2 * padX, r.h + 2 * padY);
		}
		const margin = shape.margin ?? HALO_MARGIN;
		const radius = Math.max(r.w, r.h) / 2 + margin;
		return new Rect(
			r.x + r.w / 2 - radius,
			r.y + r.h / 2 - radius,
			2 * radius,
			2 * radius,
		);
	}

	private shapeOf(target: Decoratable): HaloShape {
		return target.getHaloShape?.() ?? { kind: 'circle' };
	}

	private strokeCurve(
		ctx: CanvasRenderingContext2D,
		curve: MarkingCurve,
		color: string,
		width: number,
	): void {
		const { p0, cp1, cp2, p1 } = curve;
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.beginPath();
		ctx.moveTo(p0.x, p0.y);
		ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, p1.x, p1.y);
		ctx.stroke();
	}

	private strokeWedge(
		ctx: CanvasRenderingContext2D,
		wedge: MarkingWedge,
		color: string,
		width: number,
	): void {
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.beginPath();
		ctx.moveTo(wedge.topStart.x, wedge.topStart.y);
		ctx.lineTo(wedge.topEnd.x, wedge.topEnd.y);
		ctx.moveTo(wedge.bottomStart.x, wedge.bottomStart.y);
		ctx.lineTo(wedge.bottomEnd.x, wedge.bottomEnd.y);
		ctx.stroke();
	}
}

function traceRoundedRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
): void {
	if (typeof ctx.roundRect === 'function') {
		ctx.roundRect(x, y, w, h, r);
		return;
	}
	const right = x + w;
	const bottom = y + h;
	ctx.moveTo(x + r, y);
	ctx.arcTo(right, y, right, bottom, r);
	ctx.arcTo(right, bottom, x, bottom, r);
	ctx.arcTo(x, bottom, x, y, r);
	ctx.arcTo(x, y, right, y, r);
	ctx.closePath();
}
