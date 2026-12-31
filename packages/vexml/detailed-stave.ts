import { Stave } from 'vexflow/core';
import { STAVE_LINE_DISTANCE } from './constants';
import { useDocumentBarlines } from './document-barline';

/* One staff line's `<line-detail>` override: its thickness, color and dash style. */
export interface LineStyle {
	/** Stave row, 0 at the top, as vexflow counts. */
	row: number;
	/** Thickness in px; null keeps the stave's own. */
	width: number | null;
	color: string | null;
	/** Dash pattern in px; empty draws a solid line. */
	dash: number[];
}

/* One horizontal slice of a stave whose `<staff-details>` changes mid-measure. */
export interface StaveLineSegment {
	/** Fraction of the note area (0..1) where this segment starts; 0 starts at stave.x. */
	startRatio: number;
	/** Fraction of the note area (0..1) where this segment ends; 1 ends at stave.x + width. */
	endRatio: number;
	/** Plain stave rows (0..4) drawn at the stave's default thickness. */
	visibleRows: number[];
	/** Styled `<line-detail>` overrides drawn in this segment. */
	styledLines: LineStyle[];
}

/* Paint one styled staff line onto `ctx` between `x1` and `x2`. */
export function drawStyledStaveLine(
	stave: Stave,
	ctx: ReturnType<Stave['checkContext']>,
	line: LineStyle,
	x1: number,
	x2: number,
): void {
	const thickness = line.width ?? stave.getStyle().lineWidth ?? 1;
	const y = stave.getYForLine(line.row) + (thickness % 2 === 0 ? 0 : 0.5);
	ctx.save();
	ctx.setLineWidth(thickness);
	if (line.color) {
		ctx.setStrokeStyle(line.color);
	}
	ctx.setLineDash(line.dash);
	ctx.beginPath();
	ctx.moveTo(x1, y);
	ctx.lineTo(x2, y);
	ctx.stroke();
	ctx.restore();
}

/*
 * A Stave whose styled lines (or mid-measure `<staff-details>` line segments) are drawn here
 * instead of by vexflow, which strokes every line full-width and identically. The caller hides
 * those rows in the stave's line config; they are painted just before vexflow draws the rest,
 * so the clef, key and barlines still land on top. A width in the stave's style (the document's
 * staff line width) strokes every line.
 */
export class DetailedStave extends Stave {
	/* Notation glyph scale ratio (`<staff-size scaling>` / 100, or line-spacing ratio when unset). */
	readonly notationScale: number;

	constructor(
		x: number,
		y: number,
		width: number,
		private readonly styledLines: LineStyle[],
		options: ConstructorParameters<typeof Stave>[3],
		private readonly segments: readonly StaveLineSegment[] = [],
		notationScale?: number,
	) {
		super(x, y, width, options);
		this.notationScale =
			notationScale ?? this.getSpacingBetweenLines() / STAVE_LINE_DISTANCE;
		useDocumentBarlines(this, this.modifiers);
	}

	setNoteEndX(x: number): void {
		if (!this.formatted) {
			this.format();
		}
		this.endX = x;
	}

	private drawStyledLine(
		ctx: ReturnType<Stave['checkContext']>,
		line: LineStyle,
		x1: number,
		x2: number,
	): void {
		drawStyledStaveLine(this, ctx, line, x1, x2);
	}

	override draw(): void {
		const ctx = this.checkContext();
		const lineWidth = this.getStyle().lineWidth;
		ctx.openGroup('stave');
		try {
			if (this.segments.length > 0) {
				const noteStart = this.getNoteStartX();
				const noteEnd = this.getNoteEndX();
				const noteSpan = Math.max(0, noteEnd - noteStart);
				const defaultThickness = lineWidth ?? 1;
				for (const segment of this.segments) {
					const x1 =
						segment.startRatio <= 0
							? this.x
							: noteStart + segment.startRatio * noteSpan;
					const x2 =
						segment.endRatio >= 1
							? this.x + this.width
							: noteStart + segment.endRatio * noteSpan;
					if (x2 <= x1) {
						continue;
					}
					if (segment.visibleRows.length > 0) {
						ctx.save();
						ctx.setLineWidth(defaultThickness);
						for (const row of segment.visibleRows) {
							const y =
								this.getYForLine(row) + (defaultThickness % 2 === 0 ? 0 : 0.5);
							ctx.beginPath();
							ctx.moveTo(x1, y);
							ctx.lineTo(x2, y);
							ctx.stroke();
						}
						ctx.restore();
					}
					for (const line of segment.styledLines) {
						this.drawStyledLine(ctx, line, x1, x2);
					}
				}
			} else {
				for (const line of this.styledLines) {
					this.drawStyledLine(ctx, line, this.x, this.x + this.width);
				}
			}
		} finally {
			ctx.closeGroup();
		}
		// vexflow reads a styled line width only to align the lines on the pixel grid, and
		// strokes them at the context's: a document's staff width goes on the context here.
		if (lineWidth === undefined) {
			super.draw();
			return;
		}
		ctx.save();
		ctx.setLineWidth(lineWidth);
		super.draw();
		ctx.restore();
	}
}
