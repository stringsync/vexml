import type { Technical } from '@stringsync/mdom';
import type { RenderContext } from 'vexflow/core';
import { CanvasTechnical } from './canvas-technical';

type ArrowDetail = NonNullable<Technical['arrow']>;
type Project = (lx: number, ly: number) => [number, number];

const ARROW_RADIUS = 5.5;
const ARROW_LINE_WIDTH = 1.15;

/* Direction angles in radians (canvas y-down: 0 = right, π/2 = down, -π/2 = up). */
const SINGLE_ANGLES: Record<string, number> = {
	right: 0,
	southeast: Math.PI / 4,
	down: Math.PI / 2,
	southwest: (3 * Math.PI) / 4,
	left: Math.PI,
	northwest: (-3 * Math.PI) / 4,
	up: -Math.PI / 2,
	northeast: -Math.PI / 4,
};

const DOUBLE_HEADED_ANGLES: Record<string, number> = {
	'left right': 0,
	'northwest southeast': Math.PI / 4,
	'up down': Math.PI / 2,
	'northeast southwest': -Math.PI / 4,
};

/*
 * A `<technical><arrow>` for forms SMuFL lacks a single glyph for: two-headed directions
 * (`left right`, `up down`, `northwest southeast`, `northeast southwest`), extended styles
 * (`double`, `paired`, `combined`), and `<circular-arrow>` (`clockwise`, `anticlockwise`).
 */
export class TechnicalArrow extends CanvasTechnical {
	static handles(arrow: ArrowDetail): boolean {
		if (arrow.circular === 'clockwise' || arrow.circular === 'anticlockwise') {
			return true;
		}
		const dir = arrow.direction?.trim() ?? '';
		if (dir in DOUBLE_HEADED_ANGLES) {
			return true;
		}
		const style = arrow.style?.trim() ?? '';
		return (
			dir in SINGLE_ANGLES &&
			(style === 'double' || style === 'paired' || style === 'combined')
		);
	}

	constructor(private readonly arrow: ArrowDetail) {
		// Reserve the same width and line height as a standard SMuFL arrow glyph.
		super('\uEB70');
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		const { x, y } = this.center(note);
		this.x = x;
		this.y = y;

		ctx.save();
		ctx.setLineWidth(ARROW_LINE_WIDTH);
		if (this.arrow.circular) {
			this.drawCircular(ctx, x, y, this.arrow.circular === 'clockwise');
			ctx.restore();
			return;
		}

		const dir = this.arrow.direction?.trim() ?? '';
		const style = this.arrow.style?.trim() ?? 'single';
		const headOnly = this.arrow.head !== null;
		const doubleHeadedAngle = DOUBLE_HEADED_ANGLES[dir];
		if (doubleHeadedAngle !== undefined) {
			const p = projector(x, y, doubleHeadedAngle);
			if (style === 'combined') {
				this.drawSingleArrow(
					ctx,
					p,
					-ARROW_RADIUS,
					ARROW_RADIUS,
					-2.4,
					'single',
					headOnly,
				);
				this.drawSingleArrow(
					ctx,
					p,
					ARROW_RADIUS,
					-ARROW_RADIUS,
					2.4,
					'single',
					headOnly,
				);
			} else if (style === 'paired') {
				this.drawTwoHeadedArrow(ctx, p, ARROW_RADIUS, -2.4, 'single', headOnly);
				this.drawTwoHeadedArrow(ctx, p, ARROW_RADIUS, 2.4, 'single', headOnly);
			} else if (style === 'double') {
				if (!headOnly) {
					this.drawDoubleShaft(ctx, p, -ARROW_RADIUS + 2, ARROW_RADIUS - 2);
				}
				this.drawChevronHead(ctx, p, ARROW_RADIUS, 0, 1, 3.4);
				this.drawChevronHead(ctx, p, -ARROW_RADIUS, 0, -1, 3.4);
			} else {
				this.drawTwoHeadedArrow(ctx, p, ARROW_RADIUS, 0, style, headOnly);
			}
			ctx.restore();
			return;
		}

		const singleAngle = SINGLE_ANGLES[dir];
		if (singleAngle !== undefined) {
			const p = projector(x, y, singleAngle);
			if (style === 'double') {
				if (!headOnly) {
					this.drawDoubleShaft(ctx, p, -ARROW_RADIUS, ARROW_RADIUS - 2);
				}
				this.drawChevronHead(ctx, p, ARROW_RADIUS, 0, 1, 3.6);
			} else if (style === 'paired') {
				this.drawSingleArrow(
					ctx,
					p,
					-ARROW_RADIUS,
					ARROW_RADIUS,
					-2.4,
					'single',
					headOnly,
				);
				this.drawSingleArrow(
					ctx,
					p,
					-ARROW_RADIUS,
					ARROW_RADIUS,
					2.4,
					'single',
					headOnly,
				);
			} else if (style === 'combined') {
				this.drawSingleArrow(
					ctx,
					p,
					-ARROW_RADIUS,
					ARROW_RADIUS,
					-2.4,
					'single',
					headOnly,
				);
				this.drawSingleArrow(
					ctx,
					p,
					ARROW_RADIUS,
					-ARROW_RADIUS,
					2.4,
					'single',
					headOnly,
				);
			}
		}
		ctx.restore();
	}

	private drawDoubleShaft(
		ctx: RenderContext,
		p: Project,
		x0: number,
		x1: number,
	): void {
		ctx.beginPath();
		const [a0x, a0y] = p(x0, -1.5);
		const [a1x, a1y] = p(x1, -1.5);
		const [b0x, b0y] = p(x0, 1.5);
		const [b1x, b1y] = p(x1, 1.5);
		ctx.moveTo(a0x, a0y);
		ctx.lineTo(a1x, a1y);
		ctx.moveTo(b0x, b0y);
		ctx.lineTo(b1x, b1y);
		ctx.stroke();
	}

	private drawSingleArrow(
		ctx: RenderContext,
		p: Project,
		x0: number,
		x1: number,
		y: number,
		style: string,
		headOnly: boolean,
	): void {
		const dir: 1 | -1 = x1 >= x0 ? 1 : -1;
		if (!headOnly) {
			const [sx, sy] = p(x0, y);
			const [ex, ey] = p(x1 - dir * 1, y);
			ctx.beginPath();
			ctx.moveTo(sx, sy);
			ctx.lineTo(ex, ey);
			ctx.stroke();
		}
		this.drawHead(ctx, p, x1, y, dir, style);
	}

	private drawTwoHeadedArrow(
		ctx: RenderContext,
		p: Project,
		r: number,
		y: number,
		style: string,
		headOnly: boolean,
	): void {
		if (!headOnly) {
			const [sx, sy] = p(-r + 1, y);
			const [ex, ey] = p(r - 1, y);
			ctx.beginPath();
			ctx.moveTo(sx, sy);
			ctx.lineTo(ex, ey);
			ctx.stroke();
		}
		this.drawHead(ctx, p, r, y, 1, style);
		this.drawHead(ctx, p, -r, y, -1, style);
	}

	private drawHead(
		ctx: RenderContext,
		p: Project,
		tipX: number,
		y: number,
		dir: 1 | -1,
		style: string,
	): void {
		if (style === 'filled' || style === 'hollow') {
			const [tx, ty] = p(tipX, y);
			const [w1x, w1y] = p(tipX - dir * 3.8, y - 2.6);
			const [w2x, w2y] = p(tipX - dir * 3.8, y + 2.6);
			ctx.beginPath();
			ctx.moveTo(tx, ty);
			ctx.lineTo(w1x, w1y);
			ctx.lineTo(w2x, w2y);
			ctx.closePath();
			if (style === 'filled') {
				ctx.fill();
			} else {
				ctx.stroke();
			}
			return;
		}
		this.drawChevronHead(ctx, p, tipX, y, dir, 2.8);
	}

	private drawChevronHead(
		ctx: RenderContext,
		p: Project,
		tipX: number,
		y: number,
		dir: 1 | -1,
		wing: number,
	): void {
		const [w1x, w1y] = p(tipX - dir * wing, y - wing);
		const [tx, ty] = p(tipX, y);
		const [w2x, w2y] = p(tipX - dir * wing, y + wing);
		ctx.beginPath();
		ctx.moveTo(w1x, w1y);
		ctx.lineTo(tx, ty);
		ctx.lineTo(w2x, w2y);
		ctx.stroke();
	}

	private drawCircular(
		ctx: RenderContext,
		cx: number,
		cy: number,
		clockwise: boolean,
	): void {
		const r = 4.8;
		ctx.beginPath();
		if (clockwise) {
			ctx.arc(cx, cy, r, Math.PI * 0.25, -Math.PI * 0.25, false);
		} else {
			ctx.arc(cx, cy, r, Math.PI * 0.75, -Math.PI * 0.75, true);
		}
		ctx.stroke();
		const tipAngle = clockwise ? -Math.PI * 0.25 : -Math.PI * 0.75;
		const tipX = cx + Math.cos(tipAngle) * r;
		const tipY = cy + Math.sin(tipAngle) * r;
		const tangent = tipAngle + (clockwise ? Math.PI / 2 : -Math.PI / 2);
		this.drawChevronHead(ctx, projector(tipX, tipY, tangent), 0, 0, 1, 2.6);
	}
}

function projector(cx: number, cy: number, angle: number): Project {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return (lx, ly) => [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos];
}
