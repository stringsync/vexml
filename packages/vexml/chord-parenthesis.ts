import {
	Modifier,
	type ModifierPosition,
	Parenthesis,
	StaveNote,
} from 'vexflow/core';
import { STAVE_LINE_DISTANCE } from './constants';

// Vertical reach past the outermost parenthesized notehead centers, in staff spaces
// (0.5 spaces for the notehead's own radius + 0.35 spaces of overhang, matching
// Bravura's single-notehead parenthesis proportions and Behind Bars p. 469).
const END_REACH_SPACES = 0.85;

// Horizontal bow width bounds relative to a single-notehead parenthesis glyph.
const MIN_BOW_RATIO = 1.15;
const MAX_BOW_RATIO = 1.38;
const BOW_SPAN_GROWTH = 0.04;

// Belly thickness of the filled crescent at its vertical midpoint (px at full size).
const BASE_BELLY_PX = 1.75;
const MAX_BELLY_PX = 2.25;
const BELLY_SPAN_GROWTH = 0.015;
const MAX_BELLY_WIDTH_RATIO = 0.42;

// Cubic Bezier vertical handle fractions for the outer and inner edges of the arc.
// A slightly tighter outer handle than inner handle tapers the stroke smoothly to the tips.
const OUTER_HANDLE = 0.16;
const INNER_HANDLE = 0.22;

// Small vertical tip bevel so the ends read crisp instead of razor-thin needles.
const TIP_BEVEL_PX = 0.35;

/*
 * One tall round parenthesis spanning a contiguous vertical run of parenthesized
 * noteheads in a chord (Behind Bars p. 469). Drawn as a single filled Bezier crescent
 * (like CrispCurve) so it stays sharp at any chord span without stretching a font glyph,
 * while inheriting Parenthesis's category so VexFlow's Parenthesis.format, dots, and
 * accidentals reserve its horizontal room automatically.
 */
export class ChordParenthesis extends Parenthesis {
	constructor(
		position: ModifierPosition,
		readonly indices: readonly number[],
	) {
		super(position);
	}

	override setNote(note: StaveNote): this {
		super.setNote(note);
		this.updateBowWidth();
		return this;
	}

	override setFontSize(size?: string | number): this {
		super.setFontSize(size);
		this.updateBowWidth();
		return this;
	}

	private updateBowWidth(): void {
		const baseWidth = Math.max(super.getWidth(), 1);
		const spanSpaces = this.keyLineSpanSpaces();
		const ratio = Math.min(
			MAX_BOW_RATIO,
			MIN_BOW_RATIO + BOW_SPAN_GROWTH * Math.max(0, spanSpaces - 1),
		);
		this.setWidth(baseWidth * ratio);
	}

	private keyLineSpanSpaces(): number {
		const note = this.note;
		if (!(note instanceof StaveNote)) {
			return 1;
		}
		const keyProps = note.getKeyProps();
		let minLine = Number.POSITIVE_INFINITY;
		let maxLine = Number.NEGATIVE_INFINITY;
		for (const i of this.indices) {
			const line = keyProps[i]?.line;
			if (line !== undefined) {
				if (line < minLine) {
					minLine = line;
				}
				if (line > maxLine) {
					maxLine = line;
				}
			}
		}
		if (!Number.isFinite(minLine) || !Number.isFinite(maxLine)) {
			return 1;
		}
		return maxLine - minLine;
	}

	/** Top and bottom y coordinates spanned by this tall parenthesis on `note`. */
	verticalBounds(note: StaveNote): { top: number; bottom: number } | null {
		const ys = note.getYs();
		let minY = Number.POSITIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		for (const i of this.indices) {
			const y = ys[i];
			if (y !== undefined) {
				if (y < minY) {
					minY = y;
				}
				if (y > maxY) {
					maxY = y;
				}
			}
		}
		if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
			return null;
		}
		const space =
			note.getStave()?.getSpacingBetweenLines() ?? STAVE_LINE_DISTANCE;
		const scale = note.getFontScale();
		const reach = END_REACH_SPACES * space * scale;
		return { top: minY - reach, bottom: maxY + reach };
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		if (!(note instanceof StaveNote)) {
			super.draw();
			return;
		}
		const bounds = this.verticalBounds(note);
		if (!bounds) {
			super.draw();
			return;
		}
		const index = this.checkIndex();
		const start = note.getModifierStartXY(this.position, index, {
			forceFlagRight: true,
		});
		const x = start.x + this.xShift;
		const w = this.getWidth();
		const { top, bottom } = bounds;
		const h = bottom - top;
		if (w <= 0 || h <= 0) {
			return;
		}

		const scale = note.getFontScale();
		const belly = Math.min(
			w * MAX_BELLY_WIDTH_RATIO,
			Math.min(MAX_BELLY_PX, BASE_BELLY_PX + BELLY_SPAN_GROWTH * h) * scale,
		);
		const tipBevel = Math.min(TIP_BEVEL_PX * scale, h * 0.05);

		const isLeft = this.position === Modifier.Position.LEFT;
		const xTip = isLeft ? x + w : x;
		// For a symmetric cubic Bezier from xTip to xTip with both control points at xCtrl,
		// the midpoint sits at 0.25 * xTip + 0.75 * xCtrl, so reaching depth d needs 4/3 * d.
		const dir = isLeft ? -1 : 1;
		const xOuterCtrl = xTip + dir * ((4 / 3) * w);
		const xInnerCtrl = xTip + dir * ((4 / 3) * (w - belly));

		ctx.beginPath();
		ctx.moveTo(xTip, top);
		ctx.bezierCurveTo(
			xOuterCtrl,
			top + h * OUTER_HANDLE,
			xOuterCtrl,
			bottom - h * OUTER_HANDLE,
			xTip,
			bottom,
		);
		ctx.lineTo(xTip, bottom - tipBevel);
		ctx.bezierCurveTo(
			xInnerCtrl,
			bottom - h * INNER_HANDLE,
			xInnerCtrl,
			top + h * INNER_HANDLE,
			xTip,
			top + tipBevel,
		);
		ctx.closePath();
		ctx.fill();
	}
}

/**
 * Resolve the parenthesis horizontal clearance for `index` on `note`: when `index` anchors a
 * `ChordParenthesis` on `position`, return the maximum clearance across all chord members the
 * tall parenthesis encloses so displaced seconds never collide with the arc.
 */
export function chordParenthesisPx(
	note: StaveNote,
	index: number,
	position: ModifierPosition,
	singlePx: (i: number) => number,
): number {
	const paren = note
		.getModifiers()
		.find(
			(m): m is ChordParenthesis =>
				m instanceof ChordParenthesis &&
				m.getPosition() === position &&
				m.getIndex() === index,
		);
	if (!paren) {
		return singlePx(index);
	}
	let maxPx = singlePx(index);
	for (const i of paren.indices) {
		const px = singlePx(i);
		if (px > maxPx) {
			maxPx = px;
		}
	}
	return maxPx;
}
