import { Element, type RenderContext } from 'vexflow/core';
import {
	LABEL_CHAR_WIDTH,
	LABEL_FONT_SIZE,
	LABEL_LINE_HEIGHT,
} from './constants';
import { FontFamilies } from './font-families';
import type { LabelSpan } from './score-reader';

const BOLD_WIDTH_FACTOR = 1.08;

/**
 * Estimates the rendered width (px) of a styled part or group label without a canvas context.
 * Matches `text.length * LABEL_CHAR_WIDTH` when every span uses the default font size and weight.
 */
export function estimateLabelSpansWidth(
	spans: readonly LabelSpan[] | null | undefined,
): number {
	if (!spans || spans.length === 0) {
		return 0;
	}
	let max = 0;
	for (const line of splitLabelSpanLines(spans)) {
		let total = 0;
		for (const span of line) {
			const fmt = span.format;
			const scale = fmt?.scale ?? 1;
			const boldFactor = fmt?.bold ? BOLD_WIDTH_FACTOR : 1;
			const letterExtra =
				fmt?.letterSpacing !== undefined
					? span.text.length * fmt.letterSpacing * LABEL_FONT_SIZE * scale
					: 0;
			total +=
				span.text.length * LABEL_CHAR_WIDTH * scale * boldFactor + letterExtra;
		}
		if (total > max) {
			max = total;
		}
	}
	return max;
}

export interface MeasureLabelSpansOptions {
	labelFont: string;
	documentFonts: boolean;
}

/**
 * Measures the widest rendered line (px) of a styled part or group label, measuring each span
 * at its own font/size/weight/style and falling back to the per-char estimate when metrics are unavailable.
 */
export function measureLabelSpansWidth(
	spans: readonly LabelSpan[] | null | undefined,
	opts: MeasureLabelSpansOptions,
): number {
	if (!spans || spans.length === 0) {
		return 0;
	}
	let max = 0;
	for (const line of splitLabelSpanLines(spans)) {
		let total = 0;
		for (const span of line) {
			const fmt = span.format;
			const face =
				opts.documentFonts && fmt?.family
					? FontFamilies.documentStack(fmt.family, opts.labelFont)
					: opts.labelFont;
			const scale = fmt?.scale ?? 1;
			const size = LABEL_FONT_SIZE * scale;
			const weight = fmt?.bold ? 'bold' : 'normal';
			const style = fmt?.italic ? 'italic' : 'normal';
			const measured = new Element()
				.setFont(face, size, weight, style)
				.setText(span.text)
				.getTextMetrics().width;
			const boldFactor = fmt?.bold ? BOLD_WIDTH_FACTOR : 1;
			const letterExtra =
				fmt?.letterSpacing !== undefined
					? span.text.length * fmt.letterSpacing * size
					: 0;
			total +=
				measured > 0
					? measured + letterExtra
					: span.text.length * LABEL_CHAR_WIDTH * scale * boldFactor +
						letterExtra;
		}
		if (total > max) {
			max = total;
		}
	}
	return max;
}

export interface DrawLabelSpansOptions {
	/** X coordinate the label right-aligns against. */
	rightX: number;
	/** Vertical center of the stave(s) the label names. */
	cy: number;
	labelFont: string;
	textColor: string;
	documentFonts: boolean;
}

/**
 * Draws a part or part-group label's styled spans left-to-right on a shared baseline per line,
 * right-aligned at `rightX` and vertically centered around `cy`.
 */
export function drawLabelSpans(
	context: RenderContext,
	spans: readonly LabelSpan[],
	opts: DrawLabelSpansOptions,
): void {
	if (spans.length === 0) {
		return;
	}
	context.save();
	try {
		const lines = splitLabelSpanLines(spans).map((lineSpans) => {
			const resolved = lineSpans.map((span) => {
				const fmt = span.format;
				const face =
					opts.documentFonts && fmt?.family
						? FontFamilies.documentStack(fmt.family, opts.labelFont)
						: opts.labelFont;
				const size = LABEL_FONT_SIZE * (fmt?.scale ?? 1);
				const weight = fmt?.bold ? 'bold' : 'normal';
				const style = fmt?.italic ? 'italic' : 'normal';
				const color = fmt?.color ?? opts.textColor;
				context.setFont(face, size, weight, style);
				const width = context.measureText(span.text).width;
				return { text: span.text, face, size, weight, style, color, width };
			});
			const totalWidth = resolved.reduce((sum, run) => sum + run.width, 0);
			return { runs: resolved, totalWidth };
		});
		const sizes = lines.flatMap((line) => line.runs.map((run) => run.size));
		const maxSize = sizes.length > 0 ? Math.max(...sizes) : LABEL_FONT_SIZE;
		const lineStep = maxSize * LABEL_LINE_HEIGHT;
		// +1.5 at the default 13px size lands cap-height visual center on cy; scale with the
		// tallest span so enlarged labels stay vertically centered on their shared baseline.
		const firstY =
			opts.cy +
			1.5 * (maxSize / LABEL_FONT_SIZE) -
			((lines.length - 1) * lineStep) / 2;
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			if (!line || line.runs.length === 0) {
				continue;
			}
			let cursorX = opts.rightX - line.totalWidth;
			const y = firstY + i * lineStep;
			for (const run of line.runs) {
				context.setFont(run.face, run.size, run.weight, run.style);
				context.setFillStyle(run.color);
				context.fillText(run.text, cursorX, y);
				cursorX += run.width;
			}
		}
	} finally {
		context.restore();
	}
}

/**
 * Splits a flat sequence of styled label spans into `\n`-delimited lines,
 * preserving empty lines for multi-line vertical spacing.
 */
function splitLabelSpanLines(spans: readonly LabelSpan[]): LabelSpan[][] {
	const lines: LabelSpan[][] = [[]];
	for (const span of spans) {
		const parts = span.text.split('\n');
		for (let i = 0; i < parts.length; i++) {
			if (i > 0) {
				lines.push([]);
			}
			const part = parts[i];
			if (part) {
				lines[lines.length - 1]?.push({ text: part, format: span.format });
			}
		}
	}
	return lines;
}
