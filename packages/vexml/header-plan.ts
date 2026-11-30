import type { Config } from './config';
import {
	ENCLOSURE_PADDING,
	HEADER_CREDIT_SIZE,
	HEADER_FOOTER_SIZE,
	HEADER_SUBTITLE_SIZE,
	HEADER_SYMBOL_SIZE,
	HEADER_TITLE_SIZE,
	PAGE_MARGIN_X,
} from './constants';
import type {
	CreditStyle,
	ScoreHeader,
	ScoreHeaderStyles,
	TextFormat,
} from './score-reader';

/* One line of the header: its text, size and weight, the x its `align` side hangs from, and
 * its baseline below the header's top. */
export type HeaderLine = {
	text: string;
	size: number;
	weight: 'bold' | 'normal';
	italic?: boolean;
	family?: string | null;
	color?: string | null;
	format?: TextFormat;
	/** Document-layout coordinates from `<credit-words default-x/default-y>` (in tenths/px from top-left). */
	docX?: number | null;
	docY?: number | null;
	align: 'left' | 'center' | 'right';
	x: number;
	baseline: number;
	/* Set in the notation font, for a SMuFL glyph. */
	glyph?: boolean;
};

/*
 * Where the score header's lines go: the title and subtitles centered on the page, then the
 * left and right columns side by side beneath them. The layout planner reserves its height
 * above the first system and the draw pass lays its lines out at the page width, so both
 * read the one stack here.
 */
export class HeaderPlan {
	private constructor(
		private readonly header: ScoreHeader,
		private readonly styles: ScoreHeaderStyles | null = null,
		private readonly documentLayout = false,
	) {}

	/* The plan for a render, or null when there is nothing to print: the header is off, the
	 * score names nothing, or the layout is panoramic, one endless row with no page to head. */
	static of(
		config: Config,
		header: ScoreHeader | null,
		styles: ScoreHeaderStyles | null = null,
	): HeaderPlan | null {
		return config.showHeader && config.layout.type !== 'panoramic' && header
			? new HeaderPlan(
					header,
					styles,
					config.layout.documentLayout !== 'ignore',
				)
			: null;
	}

	/* From the header's top to the lowest descender, in px; 0 when only a footer prints. */
	height(width: number): number {
		return this.stack(width).height;
	}

	/* The copyright lines, centered at the page width, and their height. */
	footer(width: number): { lines: HeaderLine[]; height: number } {
		const lines: HeaderLine[] = [];
		const styles = this.styles?.footer;
		let y = 0;
		this.header.footer.forEach((text, i) => {
			const style = styles?.[i] ?? null;
			const size = style?.fontSize ?? HEADER_FOOTER_SIZE;
			const pad = this.enclosurePad(style, size);
			y += pad + size;
			lines.push(
				this.decorate(
					{
						text,
						size,
						weight: style?.explicitBold ? 'bold' : 'normal',
						align: 'center',
						x: width / 2,
						baseline: y,
					},
					style,
				),
			);
			y += size * DESCENT + pad;
		});
		return { lines, height: y };
	}

	private decorate(line: HeaderLine, style: CreditStyle | null): HeaderLine {
		if (!style) {
			return line;
		}
		const fmt = style.format;
		const pageHeight = this.styles?.pageHeight;
		return {
			...line,
			...(fmt?.italic ? { italic: true } : {}),
			...(fmt?.family ? { family: fmt.family } : {}),
			...(fmt?.color ? { color: fmt.color } : {}),
			...(fmt ? { format: fmt } : {}),
			...(style.defaultX !== undefined ? { docX: style.defaultX } : {}),
			...(style.defaultY !== undefined && pageHeight !== undefined
				? { docY: pageHeight - style.defaultY }
				: {}),
		};
	}

	lines(width: number): HeaderLine[] {
		return this.stack(width).lines;
	}

	/* A credit line's width, estimated at 0.6 of its font size per character: the planner has
	 * no canvas to measure with. */
	private creditWidth(text: string): number {
		return text.length * HEADER_CREDIT_SIZE * 0.6;
	}

	private stack(width: number): { lines: HeaderLine[]; height: number } {
		const lines: HeaderLine[] = [];
		const cs = this.styles;
		// The baseline sits one font size below the line's top; the descenders and the gap to
		// the next line take DESCENT of it again.
		let y = 0;
		const centered = [
			...(this.header.title
				? [
						{
							text: this.header.title,
							size: HEADER_TITLE_SIZE,
							style: cs?.title ?? null,
							defaultBold: true,
						},
					]
				: []),
			...this.header.subtitles.map((text, idx) => ({
				text,
				size: HEADER_SUBTITLE_SIZE,
				style: cs?.subtitles[idx] ?? null,
				defaultBold: false,
			})),
		];
		for (const { text, size: baseSize, style, defaultBold } of centered) {
			const size = style?.fontSize ?? baseSize;
			const bold = style?.explicitBold ?? defaultBold;
			const pad = this.enclosurePad(style, size);
			y += pad + size;
			lines.push(
				this.decorate(
					{
						text,
						size,
						weight: bold ? 'bold' : 'normal',
						align: 'center',
						x: width / 2,
						baseline: y,
					},
					style,
				),
			);
			y += size * DESCENT + pad;
		}
		if (this.header.symbols.length > 0) {
			y += HEADER_SYMBOL_SIZE;
			lines.push({
				text: this.header.symbols.join(' '),
				size: HEADER_SYMBOL_SIZE,
				weight: 'normal',
				align: 'center',
				x: width / 2,
				baseline: y,
				glyph: true,
			});
			y += HEADER_SYMBOL_SIZE * DESCENT;
		}
		const rows = Math.max(this.header.left.length, this.header.right.length);
		if (rows > 0 && centered.length > 0) {
			y += SIDE_GAP;
		}
		for (let row = 0; row < rows; row++) {
			const left = this.header.left[row];
			const right = this.header.right[row];
			const leftStyle = cs?.left[row] ?? null;
			const rightStyle = cs?.right[row] ?? null;
			const leftSize = leftStyle?.fontSize ?? HEADER_CREDIT_SIZE;
			const rightSize = rightStyle?.fontSize ?? HEADER_CREDIT_SIZE;
			// Side by side unless their estimated widths would run into each other, then the
			// right column's line drops to a row of its own under the left's.
			const stacked =
				!!left &&
				!!right &&
				this.creditWidth(left) + this.creditWidth(right) + SIDE_GAP >
					width - 2 * PAGE_MARGIN_X;
			const leftPad = this.enclosurePad(leftStyle, leftSize);
			const rightPad = this.enclosurePad(rightStyle, rightSize);
			const rowSize = stacked ? leftSize : Math.max(leftSize, rightSize);
			const rowPad = stacked ? leftPad : Math.max(leftPad, rightPad);
			y += rowPad + rowSize;
			const sides = [
				{
					text: left,
					align: 'left',
					x: PAGE_MARGIN_X,
					style: leftStyle,
					size: leftSize,
				},
				{
					text: right,
					align: 'right',
					x: width - PAGE_MARGIN_X,
					style: rightStyle,
					size: rightSize,
				},
			] as const;
			for (const { text, align, x, style, size } of sides) {
				if (!text) {
					continue;
				}
				if (stacked && align === 'right') {
					y += rightPad + size;
				}
				lines.push(
					this.decorate(
						{
							text,
							size,
							weight: style?.explicitBold ? 'bold' : 'normal',
							align,
							x,
							baseline: y,
						},
						style,
					),
				);
				if (stacked && align === 'left') {
					y += size * DESCENT + leftPad;
				}
			}
			y +=
				(stacked ? rightSize : rowSize) * DESCENT +
				(stacked ? rightPad : rowPad);
		}
		if (this.documentLayout) {
			const docLines = lines.filter(
				(line): line is HeaderLine & { docY: number } => line.docY != null,
			);
			if (docLines.length > 0) {
				// Anchor document-positioned credit lines relative to the highest credit's top
				// so the header block preserves authored vertical spacing while staying above
				// the first system inside the cropped canvas.
				const docTop = Math.min(...docLines.map((l) => l.docY - l.size));
				const lastBottomByAlign = new Map<HeaderLine['align'], number>();
				let height = 0;
				for (const line of lines) {
					if (line.docY != null) {
						line.baseline = line.docY - docTop;
					} else {
						const prevBottom = lastBottomByAlign.get(line.align);
						if (prevBottom !== undefined) {
							line.baseline = Math.max(line.baseline, prevBottom + line.size);
						}
					}
					const bottom = line.baseline + line.size * DESCENT;
					lastBottomByAlign.set(line.align, bottom);
					height = Math.max(height, bottom);
				}
				return { lines, height };
			}
		}
		return { lines, height: y };
	}

	private enclosurePad(style: CreditStyle | null, size: number): number {
		const enclosure = style?.format?.enclosure;
		return enclosure && enclosure !== 'none' ? headerEnclosurePadding(size) : 0;
	}
}

/* Padding between a header or footer line's text and its enclosure, scaled to the font size. */
export function headerEnclosurePadding(size: number): number {
	return Math.max(ENCLOSURE_PADDING, Math.round(size * 0.2));
}

/* A line's descent plus leading, as a fraction of its font size. */
export const HEADER_LINE_DESCENT = 0.35;
const DESCENT = HEADER_LINE_DESCENT;

/* Extra room between the centered lines and the side columns under them. */
const SIDE_GAP = 6;
