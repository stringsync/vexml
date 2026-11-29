import type { Technical } from '@stringsync/mdom';
import { Modifier, type RenderContext } from 'vexflow/core';
import { CanvasTechnical } from './canvas-technical';

type HoleDetail = NonNullable<Technical['hole']>;
type HalfLocation = 'left' | 'right' | 'top' | 'bottom';

const HOLE_RADIUS = 4.2;
const HOLE_LINE_WIDTH = 1.1;

/*
 * A woodwind `<hole>` that draws custom `<hole-shape>` outlines (circle, oval, square,
 * diamond, triangle), `<hole-closed location="top|bottom|left|right">` half-fills, and
 * optional `<hole-type>` labels (e.g. "thumb").
 */
export class WoodwindHole extends CanvasTechnical {
	constructor(private readonly hole: HoleDetail) {
		// Reserve the same width and line height as SMuFL windOpenHole.
		super('\uE5F9');
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		const { x, y } = this.center(note);
		this.x = x;
		this.y = y;
		const shape = (this.hole.shape ?? 'circle').trim().toLowerCase();
		const closed = this.hole.closed ?? 'no';
		const location: HalfLocation = this.hole.location ?? 'left';

		ctx.save();
		ctx.setLineWidth(HOLE_LINE_WIDTH);
		if (closed === 'half') {
			this.fillHalf(ctx, shape, x, y, HOLE_RADIUS, location);
		}
		this.traceShape(ctx, shape, x, y, HOLE_RADIUS);
		if (closed === 'yes') {
			ctx.fill();
		}
		ctx.stroke();

		const label = this.hole.holeType?.trim();
		if (label) {
			ctx.setFont('serif', 9, 'normal', 'italic');
			const width = ctx.measureText(label).width;
			const labelY =
				this.getPosition() === Modifier.Position.BELOW
					? y + HOLE_RADIUS + 9
					: y - HOLE_RADIUS - 3;
			ctx.fillText(label, x - width / 2, labelY);
		}
		ctx.restore();
	}

	private traceShape(
		ctx: RenderContext,
		shape: string,
		cx: number,
		cy: number,
		r: number,
	): void {
		ctx.beginPath();
		switch (shape) {
			case 'square':
			case 'rectangle':
				ctx.rect(cx - r, cy - r, r * 2, r * 2);
				break;
			case 'diamond':
				ctx.moveTo(cx, cy - r * 1.15);
				ctx.lineTo(cx + r * 1.15, cy);
				ctx.lineTo(cx, cy + r * 1.15);
				ctx.lineTo(cx - r * 1.15, cy);
				ctx.closePath();
				break;
			case 'triangle':
				ctx.moveTo(cx, cy - r * 1.15);
				ctx.lineTo(cx + r * 1.1, cy + r * 0.95);
				ctx.lineTo(cx - r * 1.1, cy + r * 0.95);
				ctx.closePath();
				break;
			case 'oval':
			case 'ellipse':
				ctx.save();
				ctx.scale(1.35, 0.85);
				ctx.arc(cx / 1.35, cy / 0.85, r, 0, Math.PI * 2, false);
				ctx.restore();
				break;
			default:
				ctx.arc(cx, cy, r, 0, Math.PI * 2, false);
				break;
		}
	}

	private fillHalf(
		ctx: RenderContext,
		shape: string,
		cx: number,
		cy: number,
		r: number,
		location: HalfLocation,
	): void {
		ctx.beginPath();
		switch (shape) {
			case 'square':
			case 'rectangle':
				if (location === 'right') {
					ctx.rect(cx, cy - r, r, r * 2);
				} else if (location === 'top') {
					ctx.rect(cx - r, cy - r, r * 2, r);
				} else if (location === 'bottom') {
					ctx.rect(cx - r, cy, r * 2, r);
				} else {
					ctx.rect(cx - r, cy - r, r, r * 2);
				}
				ctx.fill();
				return;
			case 'diamond': {
				const d = r * 1.15;
				if (location === 'right') {
					ctx.moveTo(cx, cy - d);
					ctx.lineTo(cx + d, cy);
					ctx.lineTo(cx, cy + d);
				} else if (location === 'top') {
					ctx.moveTo(cx - d, cy);
					ctx.lineTo(cx, cy - d);
					ctx.lineTo(cx + d, cy);
				} else if (location === 'bottom') {
					ctx.moveTo(cx - d, cy);
					ctx.lineTo(cx + d, cy);
					ctx.lineTo(cx, cy + d);
				} else {
					ctx.moveTo(cx, cy - d);
					ctx.lineTo(cx, cy + d);
					ctx.lineTo(cx - d, cy);
				}
				ctx.closePath();
				ctx.fill();
				return;
			}
			case 'triangle': {
				const topY = cy - r * 1.15;
				const botY = cy + r * 0.95;
				const midY = (topY + botY) / 2;
				const halfW = r * 1.1;
				if (location === 'right') {
					ctx.moveTo(cx, topY);
					ctx.lineTo(cx + halfW, botY);
					ctx.lineTo(cx, botY);
				} else if (location === 'top') {
					ctx.moveTo(cx, topY);
					ctx.lineTo(cx + halfW / 2, midY);
					ctx.lineTo(cx - halfW / 2, midY);
				} else if (location === 'bottom') {
					ctx.moveTo(cx - halfW / 2, midY);
					ctx.lineTo(cx + halfW / 2, midY);
					ctx.lineTo(cx + halfW, botY);
					ctx.lineTo(cx - halfW, botY);
				} else {
					ctx.moveTo(cx, topY);
					ctx.lineTo(cx, botY);
					ctx.lineTo(cx - halfW, botY);
				}
				ctx.closePath();
				ctx.fill();
				return;
			}
			case 'oval':
			case 'ellipse': {
				const start = halfArcStart(location);
				ctx.save();
				ctx.scale(1.35, 0.85);
				ctx.arc(cx / 1.35, cy / 0.85, r, start, start + Math.PI, false);
				ctx.closePath();
				ctx.fill();
				ctx.restore();
				return;
			}
			default: {
				const start = halfArcStart(location);
				ctx.arc(cx, cy, r, start, start + Math.PI, false);
				ctx.closePath();
				ctx.fill();
				return;
			}
		}
	}
}

/* Start angle for a half-circle filled on `location` (sweeping clockwise by π). */
function halfArcStart(location: HalfLocation): number {
	switch (location) {
		case 'right':
			return -Math.PI / 2;
		case 'bottom':
			return 0;
		case 'left':
			return Math.PI / 2;
		case 'top':
			return Math.PI;
	}
}
