import { Rect } from 'core/geometry';
import { Element, type RenderContext } from 'vexflow/core';
import {
	ENCLOSED_BASELINE,
	UNDERLINE_GAP,
	UNDERLINE_OFFSET,
} from './constants';
import type { NoteGlyph } from './geometry-collector';
import { type EnclosureShape, TextEnclosure } from './text-enclosure';

/*
 * One string as the document formatted it: the text, the lines under it and the shape
 * around it, measured as one box so they clear their neighbors together. The caller sets
 * the font on the context first, places `w` × `h` with the collision resolver, then draws
 * into the placed box.
 */
export class FormattedText {
	/** The box's size once rotated: what the collision resolver places. */
	readonly w: number;
	readonly h: number;
	// The box before it turns, which is the one the text, lines and shape are laid in.
	private readonly boxW: number;
	private readonly boxH: number;
	private readonly textW: number;
	// How far the text's ink reaches left of where it is drawn from: a SMuFL dynamic's tail
	// hangs back past its origin, out of the advance width measureText reports.
	private readonly inkLeft: number;
	// The text box with its overlines and underlines, the part an enclosure holds.
	private readonly innerH: number;
	private readonly blockHeight: number;
	private readonly baselineOffset: number;
	private readonly inkAscent: number;
	private readonly overlinePad: number;
	private readonly lines: string[];
	private readonly lineWidths: number[];
	private readonly lineStep: number;
	private readonly tracking: number;
	private readonly enclosure: TextEnclosure | null;

	constructor(
		private readonly context: RenderContext,
		private readonly text: string,
		private readonly style: FormattedTextStyle,
	) {
		this.tracking = (style.letterSpacing ?? 0) * style.font.size;
		this.lines = text.split('\n').map((line) => applyTextDir(line, style.dir));
		this.lineWidths = this.lines.map((line) => this.measureLine(line));
		this.textW = Math.max(0, ...this.lineWidths);
		this.inkLeft = 0;
		let inkAscent = 0;
		let inkDescent = 0;
		if (style.enclosure) {
			// An enclosure holds the real ink bounds, not the pt size treated as px or the advance
			// width, so large fonts and overhanging glyphs sit centered with even air around them.
			const { family, size, weight, fontStyle } = style.font;
			const firstInk = new Element()
				.setFont(family, size, weight, fontStyle)
				.setText(this.lines[0] ?? text)
				.getTextMetrics();
			if (this.lines.length === 1 && this.tracking === 0) {
				this.inkLeft = Math.max(firstInk.actualBoundingBoxLeft, 0);
				this.textW =
					Math.max(this.textW, firstInk.actualBoundingBoxRight) + this.inkLeft;
			}
			if (!style.hangs) {
				const lastInk =
					this.lines.length === 1
						? firstInk
						: new Element()
								.setFont(family, size, weight, fontStyle)
								.setText(this.lines[this.lines.length - 1] ?? '')
								.getTextMetrics();
				inkAscent = Math.max(firstInk.actualBoundingBoxAscent, 0);
				inkDescent = Math.max(lastInk.actualBoundingBoxDescent, 0);
			}
		}
		const inkH = inkAscent + inkDescent;
		const hasVerticalInk = inkH > 0;
		this.inkAscent = inkAscent;
		const overline = style.overline ?? 0;
		this.overlinePad =
			overline > 0 ? UNDERLINE_OFFSET + (overline - 1) * UNDERLINE_GAP : 0;
		const lineH = hasVerticalInk
			? Math.max(style.textHeight, inkH)
			: style.textHeight;
		this.lineStep = lineH * (style.lineHeight ?? 1.2);
		const multiLineInkH =
			inkAscent +
			Math.max(0, this.lines.length - 1) * this.lineStep +
			inkDescent;
		const nominalBlockH =
			style.textHeight + Math.max(0, this.lines.length - 1) * this.lineStep;
		this.blockHeight = hasVerticalInk
			? Math.max(nominalBlockH, multiLineInkH)
			: nominalBlockH;
		if (style.hangs) {
			this.baselineOffset = 0;
		} else if (hasVerticalInk) {
			this.baselineOffset = (this.blockHeight - multiLineInkH) / 2 + inkAscent;
		} else {
			this.baselineOffset =
				style.textHeight * (style.enclosure ? ENCLOSED_BASELINE : 1);
		}
		const underline = style.underline ?? 0;
		this.innerH =
			this.overlinePad +
			this.blockHeight +
			(underline > 0 ? UNDERLINE_OFFSET + (underline - 1) * UNDERLINE_GAP : 0);
		this.enclosure = style.enclosure
			? new TextEnclosure(style.enclosure, style.padding ?? 0)
			: null;
		const size = this.enclosure
			? this.enclosure.size(this.textW, this.innerH)
			: { w: this.textW, h: this.innerH };
		this.boxW = size.w;
		this.boxH = size.h;
		const radians = this.radians();
		const cos = Math.abs(Math.cos(radians));
		const sin = Math.abs(Math.sin(radians));
		this.w = size.w * cos + size.h * sin;
		this.h = size.w * sin + size.h * cos;
	}

	private measureLine(line: string): number {
		if (this.tracking === 0) {
			return this.context.measureText(line).width;
		}
		const chars = [...line];
		if (chars.length === 0) {
			return 0;
		}
		let width = 0;
		for (let i = 0; i < chars.length; i++) {
			width += this.context.measureText(chars[i] as string).width;
			if (i + 1 < chars.length) {
				width += this.tracking;
			}
		}
		return width;
	}

	/** Distance from the box's left edge to the horizontal center of `core` after `lead`. */
	centerOffset(lead: string, core: string): number {
		const coreCenter =
			this.measureLine(lead + core) - this.measureLine(core) / 2;
		if (!this.enclosure) {
			return this.inkLeft + coreCenter;
		}
		const inner = this.enclosure.textBox(
			new Rect(0, 0, this.boxW, this.boxH),
			this.textW,
			this.innerH,
		);
		return inner.x + this.inkLeft + coreCenter;
	}

	private drawLineText(line: string, x: number, baseline: number): void {
		if (this.tracking === 0) {
			this.context.fillText(line, x, baseline);
			return;
		}
		let cursor = x;
		for (const ch of [...line]) {
			this.context.fillText(ch, cursor, baseline);
			cursor += this.context.measureText(ch).width + this.tracking;
		}
	}

	/** Top of the placed box that aligns the text's ink (or baseline) on anchorY.
	 * Decorations travel with the text; they do not change its alignment point. */
	topAt(
		anchorY: number,
		align: 'top' | 'middle' | 'bottom' | 'baseline',
	): number {
		const origin = new Rect(0, 0, this.boxW, this.boxH);
		const inner = this.enclosure
			? this.enclosure.textBox(origin, this.textW, this.innerH)
			: origin;
		const baseline = this.baselineIn(inner);
		if (align === 'baseline') {
			return anchorY - baseline;
		}
		const { family, size, weight, fontStyle } = this.style.font;
		const ink = new Element()
			.setFont(family, size, weight, fontStyle)
			.setText(this.text)
			.getTextMetrics();
		const top = baseline - ink.actualBoundingBoxAscent;
		const bottom = baseline + ink.actualBoundingBoxDescent;
		if (align === 'top') {
			return anchorY - top;
		}
		if (align === 'bottom') {
			return anchorY - bottom;
		}
		return anchorY - (top + bottom) / 2;
	}

	private baselineIn(inner: Rect): number {
		return inner.y + this.overlinePad + this.baselineOffset;
	}

	private radians(): number {
		return ((this.style.rotation ?? 0) * Math.PI) / 180;
	}

	/** Draw the text, its underlines and its enclosure into `placed`, a `w` × `h` box, in the
	 * context's current font, fill and stroke. */
	draw(placed: Rect): void {
		// Only vexflow's canvas context wraps a 2D context to transform; any other draws upright.
		const canvas = (this.context as { context2D?: CanvasRenderingContext2D })
			.context2D;
		const rotated = Boolean(this.style.rotation);
		const flipped = Boolean(this.style.flipY);
		if ((!rotated && !flipped) || !canvas?.rotate) {
			this.drawUpright(placed);
			return;
		}
		// The text turns or flips about the middle of its box, which stays the middle of `placed`.
		const cx = placed.x + placed.w / 2;
		const cy = placed.y + placed.h / 2;
		canvas.save();
		canvas.translate(cx, cy);
		if (rotated) {
			canvas.rotate(this.radians());
		}
		if (flipped) {
			canvas.scale(1, -1);
		}
		canvas.translate(-cx, -cy);
		this.drawUpright(
			new Rect(cx - this.boxW / 2, cy - this.boxH / 2, this.boxW, this.boxH),
		);
		canvas.restore();
	}

	/** Exact glyph stamp for recoloring an unrotated, unflipped run on an overlay, or null. */
	glyphAt(placed: Rect): NoteGlyph | null {
		if (this.style.rotation || this.style.flipY) {
			return null;
		}
		const inner = this.enclosure
			? this.enclosure.textBox(placed, this.textW, this.innerH)
			: new Rect(placed.x, placed.y, this.textW, this.innerH);
		const { family, size, weight, fontStyle } = this.style.font;
		const font = new Element()
			.setFont(family, size, weight, fontStyle)
			.getFont();
		return {
			text: this.text,
			font,
			x: inner.x + this.inkLeft,
			y: this.baselineIn(inner),
		};
	}

	/** Tight ink box of an unenclosed, unrotated run (trims empty em headroom on SMuFL dynamics),
	 * falling back to `placed` when enclosed, rotated, or metrics are unavailable. */
	inkRect(placed: Rect): Rect {
		if (this.enclosure || this.style.rotation || this.style.flipY) {
			return placed;
		}
		const { family, size, weight, fontStyle } = this.style.font;
		const metrics = new Element()
			.setFont(family, size, weight, fontStyle)
			.setText(this.text)
			.getTextMetrics();
		const h =
			metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
		const w =
			Math.max(metrics.actualBoundingBoxLeft, 0) +
			Math.max(this.textW, metrics.actualBoundingBoxRight);
		if (h <= 0 || w <= 0) {
			return placed;
		}
		const x =
			placed.x + this.inkLeft - Math.max(metrics.actualBoundingBoxLeft, 0);
		const baseline = this.baselineIn(
			new Rect(placed.x, placed.y, this.textW, this.innerH),
		);
		return new Rect(x, baseline - metrics.actualBoundingBoxAscent, w, h);
	}

	private drawUpright(placed: Rect): void {
		const inner = this.enclosure
			? this.enclosure.textBox(placed, this.textW, this.innerH)
			: new Rect(placed.x, placed.y, this.textW, this.innerH);
		const { textHeight } = this.style;
		const textBottom = inner.y + this.overlinePad + this.blockHeight;
		const firstBaseline = this.baselineIn(inner);
		const underline = this.style.underline ?? 0;
		const overline = this.style.overline ?? 0;
		const lineThrough = this.style.lineThrough ?? 0;
		if (underline > 0 || overline > 0 || lineThrough > 0 || this.enclosure) {
			this.context.setLineWidth(1);
		}
		for (let idx = 0; idx < this.lines.length; idx++) {
			const line = this.lines[idx] ?? '';
			const baseline = firstBaseline + idx * this.lineStep;
			const slack = this.textW - (this.lineWidths[idx] ?? this.textW);
			const indent =
				this.lines.length > 1
					? slack * ALIGN_SHARE[this.style.textAlign ?? 'left']
					: 0;
			this.drawLineText(line, inner.x + this.inkLeft + indent, baseline);
			if (lineThrough > 0) {
				const lineW = this.lineWidths[idx] ?? this.textW;
				const midY =
					baseline -
					(this.inkAscent > 0 ? this.inkAscent * 0.45 : textHeight * 0.35);
				const startY = midY - ((lineThrough - 1) * UNDERLINE_GAP) / 2;
				for (let i = 0; i < lineThrough; i++) {
					const y = startY + i * UNDERLINE_GAP;
					this.context.beginPath();
					this.context.moveTo(inner.x + indent, y);
					this.context.lineTo(inner.x + indent + lineW, y);
					this.context.stroke();
				}
			}
		}
		for (let i = 0; i < overline; i++) {
			const y = inner.y + i * UNDERLINE_GAP;
			this.context.beginPath();
			this.context.moveTo(inner.x, y);
			this.context.lineTo(inner.right, y);
			this.context.stroke();
		}
		for (let i = 0; i < underline; i++) {
			const y = textBottom + UNDERLINE_OFFSET + i * UNDERLINE_GAP;
			this.context.beginPath();
			this.context.moveTo(inner.x, y);
			this.context.lineTo(inner.right, y);
			this.context.stroke();
		}
		if (this.enclosure && this.style.enclosureWidth) {
			this.context.setLineWidth(this.style.enclosureWidth);
		}
		this.enclosure?.draw(this.context, placed);
	}
}

function applyTextDir(
	line: string,
	dir: FormattedTextStyle['dir'] | undefined,
): string {
	if (dir === 'rlo') {
		return [...line].reverse().join('');
	}
	if (dir === 'rtl') {
		return `\u202B${line}\u202C`;
	}
	if (dir === 'lro') {
		return `\u202D${line}\u202C`;
	}
	return line;
}

/* The share of a short line's slack that goes left of it. */
const ALIGN_SHARE = { left: 0, center: 0.5, right: 1 } as const;

export type FormattedTextStyle = {
	/** The face the context is set to, to measure the ink an enclosure holds. */
	font: { family: string; size: number; weight: string; fontStyle: string };
	/** The height of the text's box: the font size, or the ink's when that is shorter. */
	textHeight: number;
	/** Whether the ink hangs down from the baseline rather than standing on it. */
	hangs?: boolean;
	/** How many lines run under the text. Absent means none. */
	underline?: number;
	/** How many lines run over the text. Absent means none. */
	overline?: number;
	/** How many strike-through lines run through the text. Absent means none. */
	lineThrough?: number;
	/** Extra spacing between characters, in ems. Absent means normal. */
	letterSpacing?: number;
	/** Multi-line spacing multiplier (e.g. 1.5 for 150%). Absent means 1.2. */
	lineHeight?: number;
	/** How the lines of a multi-line text sit against each other. Absent means left. */
	textAlign?: 'left' | 'center' | 'right';
	/** MusicXML `@dir` text directionality (`ltr`, `rtl`, `lro`, `rlo`). */
	dir?: 'ltr' | 'rtl' | 'lro' | 'rlo';
	/** The shape drawn around the text. Absent means none. */
	enclosure?: EnclosureShape;
	/** Air between the text and its enclosure. */
	padding?: number;
	/** The enclosure's stroke width (`<line-width type="enclosure">`). Absent means 1px. */
	enclosureWidth?: number;
	/** Degrees clockwise the whole box turns, about its middle. Absent means upright. */
	rotation?: number;
	/** Reflect vertically about the box's center. Absent means upright. */
	flipY?: boolean;
};
