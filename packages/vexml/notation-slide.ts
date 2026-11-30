import {
	Element,
	Modifier,
	type RenderContext,
	type StaveNote,
} from 'vexflow/core';
import { SLIDE_MIN_SLANT, SLIDE_PADDING } from './constants';

export type NotationSlideOptions = {
	fromIndex: number;
	toIndex: number;
	dash?: number[] | null;
	wavy?: boolean;
	text?: string;
	/** Pitch direction for same-staff-position slides (e.g. F4 to F#4 rises, B4 to Bb4 falls). */
	direction?: 'up' | 'down';
};

/*
 * A standard-notation slide/glissando line following the exact center-to-center ray between
 * the two noteheads: trimmed radially outside each notehead ellipse (plus symmetric gap) and
 * clamped clear of any accidental on the target note, so the angle stays true to the pitch
 * interval even across wide gaps or accidentals. Stroked slightly bolder than staff lines with
 * rounded caps, or drawn with SMuFL `wiggleGlissando` when `line-type="wavy"`. Optional text
 * labels (`gliss.`, `text`, etc.) render rotated along the line above its midpoint.
 * Same-staff-position slides (e.g. F4 -> F#4) tilt symmetrically around their shared Y in the
 * direction of the alteration (Behind Bars p. 142).
 */
export class NotationSlide {
	private context?: RenderContext;
	private readonly dash: number[] | null;
	private readonly wavy: boolean;
	private readonly text?: string;
	private readonly direction?: 'up' | 'down';
	private readonly fromIndex: number;
	private readonly toIndex: number;
	constructor(
		readonly from: StaveNote,
		readonly to: StaveNote,
		opts: NotationSlideOptions,
	) {
		this.fromIndex = opts.fromIndex;
		this.toIndex = opts.toIndex;
		this.dash = opts.dash ?? null;
		this.wavy = opts.wavy ?? false;
		this.text = opts.text;
		this.direction = opts.direction;
	}
	setContext(context: RenderContext): this {
		this.context = context;
		return this;
	}
	draw(): void {
		const ctx = this.context;
		if (!ctx) {
			return;
		}
		const startY = this.from.getModifierStartXY(
			Modifier.Position.RIGHT,
			this.fromIndex,
		).y;
		const endY = this.to.getModifierStartXY(
			Modifier.Position.LEFT,
			this.toIndex,
		).y;
		const fromLeft = this.from.getAbsoluteX();
		const fromWidth = this.from.getGlyphWidth();
		const fromRight = fromLeft + fromWidth;
		const toLeft = this.to.getAbsoluteX();
		const toWidth = this.to.getGlyphWidth();
		const cx1 = fromLeft + fromWidth / 2;
		const cx2 = toLeft + toWidth / 2;
		const dx = cx2 - cx1;
		if (dx <= 1) {
			return;
		}
		const fromStave = this.from.getStave();
		const toStave = this.to.getStave();
		const accLeft = this.accidentalLeftEdge(startY, endY);
		const crossStave =
			fromStave !== undefined &&
			toStave !== undefined &&
			toLeft > fromLeft &&
			Math.abs(fromStave.getYForLine(0) - toStave.getYForLine(0)) > 1;
		const rise = endY - startY;

		let x1: number;
		let y1: number;
		let x2: number;
		let y2: number;

		if (!crossStave && Math.abs(rise) < 0.5) {
			// Same-staff-position slide (e.g. F4 -> F#4, B4 -> Bb4): tilt symmetrically around
			// the shared staff Y in the direction of the alteration (Behind Bars p. 142).
			x1 = fromRight + GLISS_GAP;
			const headX2 = toLeft - GLISS_GAP;
			x2 =
				accLeft !== null
					? Math.max(x1 + 1, Math.min(headX2, accLeft - GLISS_GAP))
					: Math.max(x1 + 1, headX2);
			const sign = this.direction === 'up' ? -1 : 1;
			const dy = sign * Math.min(SLIDE_MIN_SLANT, x2 - x1);
			y1 = startY - dy / 2;
			y2 = startY + dy / 2;
		} else {
			// Trim the true center-to-center ray radially outside each notehead ellipse plus
			// GLISS_GAP, then clamp horizontally clear of any accidental on the target note.
			const len = Math.hypot(dx, rise);
			const ux = dx / len;
			const uy = rise / len;
			const rx1 = Math.max(fromWidth / 2, 1);
			const rx2 = Math.max(toWidth / 2, 1);
			const r1 = 1 / Math.hypot(ux / rx1, uy / NOTEHEAD_RY);
			const r2 = 1 / Math.hypot(ux / rx2, uy / NOTEHEAD_RY);
			let t1 = (r1 + GLISS_GAP) / len;
			let t2 = 1 - (r2 + GLISS_GAP) / len;
			if (!crossStave) {
				t1 = Math.max(t1, (fromRight + SLIDE_PADDING - cx1) / dx);
				t2 = Math.min(t2, (toLeft - SLIDE_PADDING - cx1) / dx);
			}
			if (accLeft !== null) {
				t2 = Math.min(t2, (accLeft - GLISS_GAP - cx1) / dx);
			}
			if (t2 <= t1) {
				// Very tight span (e.g. grace note into main note): keep a short visible line
				// centered between the available edges.
				const minX = fromRight + SLIDE_PADDING;
				const maxX = Math.max(
					minX + 2,
					accLeft !== null ? accLeft - SLIDE_PADDING : toLeft - SLIDE_PADDING,
				);
				t1 = (minX - cx1) / dx;
				t2 = (maxX - cx1) / dx;
			}
			x1 = cx1 + dx * t1;
			y1 = startY + rise * t1;
			x2 = cx1 + dx * t2;
			y2 = startY + rise * t2;
		}

		ctx.save();
		let lineHalfHeight = GLISS_LINE_WIDTH / 2;
		if (this.wavy) {
			lineHalfHeight = drawWavyLine(ctx, x1, y1, x2, y2);
		} else {
			ctx.setLineWidth?.(GLISS_LINE_WIDTH);
			const canvas = (ctx as { context2D?: CanvasRenderingContext2D })
				.context2D;
			if (canvas) {
				canvas.lineCap = 'round';
			}
			if (this.dash) {
				ctx.setLineDash(this.dash);
			}
			ctx.beginPath();
			ctx.moveTo(x1, y1);
			ctx.lineTo(x2, y2);
			ctx.stroke();
		}
		if (this.text) {
			this.drawLabel(ctx, x1, y1, x2, y2, lineHalfHeight);
		}
		ctx.restore();
	}

	/** Draw an italic text label (`gliss.`, `text`, etc.) centered and rotated above the line,
	 * omitting it when the line is too short for the label to fit without colliding with the heads. */
	private drawLabel(
		ctx: RenderContext,
		x1: number,
		y1: number,
		x2: number,
		y2: number,
		lineHalfHeight: number,
	): void {
		const text = this.text;
		if (!text) {
			return;
		}
		const len = Math.hypot(x2 - x1, y2 - y1);
		const label = new Element()
			.setText(text)
			.setFont(GLISS_TEXT_FONT, `${GLISS_TEXT_SIZE}px`, 'normal', 'italic');
		const width = label.getWidth();
		if (width > len) {
			return;
		}
		const midX = (x1 + x2) / 2;
		const midY = (y1 + y2) / 2;
		const angleDeg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
		const descent = label.getTextMetrics().actualBoundingBoxDescent || 0;
		const baselineY = midY - lineHalfHeight - GLISS_TEXT_GAP - descent;
		if (typeof ctx.openRotation === 'function') {
			ctx.openRotation(angleDeg, midX, midY);
			label.renderText(ctx, midX - width / 2, baselineY);
			ctx.closeRotation();
		} else {
			label.renderText(ctx, midX - width / 2, baselineY);
		}
	}

	/** Leftmost x of any accidental on `to` that stands on the target head or in the line's path. */
	private accidentalLeftEdge(startY: number, endY: number): number | null {
		const minY = Math.min(startY, endY);
		const maxY = Math.max(startY, endY);
		let left: number | null = null;
		for (const mod of this.to.getModifiers()) {
			if (
				mod.getCategory() !== 'Accidental' ||
				mod.getPosition() !== Modifier.Position.LEFT
			) {
				continue;
			}
			const start = this.to.getModifierStartXY(
				Modifier.Position.LEFT,
				mod.checkIndex(),
			);
			const modLeft = start.x + mod.getXShift() - mod.getWidth();
			if (mod.getIndex() !== this.toIndex) {
				const metrics = mod.getTextMetrics();
				const top = start.y + mod.getYShift() - metrics.actualBoundingBoxAscent;
				const bottom =
					start.y + mod.getYShift() + metrics.actualBoundingBoxDescent;
				if (bottom < minY || top > maxY) {
					continue;
				}
			}
			left = left === null ? modLeft : Math.min(left, modLeft);
		}
		return left;
	}
}

/** Stroke weight (px) of a notation glissando/slide line: slightly bolder than 1px staff lines. */
const GLISS_LINE_WIDTH = 1.5;
/** White space (px) kept between each end of the glissando line and its bounding notehead or accidental. */
const GLISS_GAP = 4.5;
/** Vertical half-axis (px) of a standard notehead ellipse, for radial endpoint trimming along the ray. */
const NOTEHEAD_RY = 4.5;
/** SMuFL `wiggleGlissando` glyph used for `line-type="wavy"` glissandos and slides. */
const WIGGLE_GLISSANDO = '\uEAAF';
/** Fallback vector wave period and amplitude (px) when font metrics or rotation are unavailable. */
const WAVY_FALLBACK_PERIOD = 8;
const WAVY_FALLBACK_AMPLITUDE = 2.5;
/** Italic serif styling and clearance (px) for `<glissando>`/`<slide>` text labels. */
const GLISS_TEXT_FONT = 'Times New Roman, serif';
const GLISS_TEXT_SIZE = 11;
const GLISS_TEXT_GAP = 2.5;

/** Draw a wavy glissando/slide line between `(x1, y1)` and `(x2, y2)`, returning its visual half-height. */
export function drawWavyLine(
	ctx: RenderContext,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): number {
	const dx = x2 - x1;
	const dy = y2 - y1;
	const len = Math.hypot(dx, dy);
	if (len <= 0) {
		return 0;
	}
	const midX = (x1 + x2) / 2;
	const midY = (y1 + y2) / 2;
	const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
	const wiggle = new Element().setText(WIGGLE_GLISSANDO);
	const unitWidth = wiggle.getWidth();
	if (unitWidth > 0 && typeof ctx.openRotation === 'function') {
		const count = Math.max(1, Math.floor(len / unitWidth));
		wiggle.setText(WIGGLE_GLISSANDO.repeat(count));
		const ink = wiggle.getTextInk(0, 0);
		ctx.openRotation(angleDeg, midX, midY);
		wiggle.renderText(
			ctx,
			midX - (ink.x + ink.w / 2),
			midY - (ink.y + ink.h / 2),
		);
		ctx.closeRotation();
		return ink.h / 2;
	}
	// Fallback vector wave when font metrics or rotation are unavailable (e.g. unit-test mocks).
	const ux = dx / len;
	const uy = dy / len;
	const nx = -uy;
	const ny = ux;
	const halfWaves = Math.max(2, Math.round(len / (WAVY_FALLBACK_PERIOD / 2)));
	const step = len / halfWaves;
	ctx.beginPath();
	ctx.moveTo(x1, y1);
	for (let i = 0; i < halfWaves; i++) {
		const side = i % 2 === 0 ? -1 : 1;
		const cDist = (i + 0.5) * step;
		const eDist = (i + 1) * step;
		const cx = x1 + ux * cDist + nx * side * WAVY_FALLBACK_AMPLITUDE;
		const cy = y1 + uy * cDist + ny * side * WAVY_FALLBACK_AMPLITUDE;
		const ex = x1 + ux * eDist;
		const ey = y1 + uy * eDist;
		if (typeof ctx.quadraticCurveTo === 'function') {
			ctx.quadraticCurveTo(cx, cy, ex, ey);
		} else {
			ctx.lineTo(cx, cy);
			ctx.lineTo(ex, ey);
		}
	}
	ctx.stroke();
	return WAVY_FALLBACK_AMPLITUDE;
}
