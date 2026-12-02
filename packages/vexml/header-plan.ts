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
import { LoadedImages } from './loaded-images';
import type {
	CreditImage,
	CreditStyle,
	ScoreHeader,
	ScoreHeaderStyles,
	TextFormat,
} from './score-reader';

/** One `<credit-image>` placed in the score header, in header-local coordinates. */
export type HeaderImage = {
	image: CanvasImageSource;
	x: number;
	y: number;
	w: number;
	h: number;
	/** Document-layout top-left x in page coordinates, when `default-x` is authored. */
	docX?: number | null;
	/** Document-layout top y in page coordinates (from page top), when `default-y` is authored. */
	docTop?: number | null;
};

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
		private readonly loadedImages: LoadedImages = LoadedImages.EMPTY,
	) {}

	/* The plan for a render, or null when there is nothing to print: the header is off, the
	 * score names nothing, or the layout is panoramic, one endless row with no page to head. */
	static of(
		config: Config,
		header: ScoreHeader | null,
		styles: ScoreHeaderStyles | null = null,
		images: LoadedImages = LoadedImages.EMPTY,
	): HeaderPlan | null {
		return config.showHeader && config.layout.type !== 'panoramic' && header
			? new HeaderPlan(
					header,
					styles,
					config.layout.documentLayout !== 'ignore',
					images,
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

	images(width: number): HeaderImage[] {
		return this.stack(width).images;
	}

	/* A credit line's width, estimated at 0.6 of its font size per character: the planner has
	 * no canvas to measure with. */
	private creditWidth(text: string): number {
		return text.length * HEADER_CREDIT_SIZE * 0.6;
	}

	private resolveImages(): ResolvedCreditImage[] {
		const pageHeight = this.styles?.pageHeight;
		const resolved: ResolvedCreditImage[] = [];
		for (const spec of this.header.images ?? []) {
			const loaded = this.loadedImages.get(spec.source);
			if (!loaded || !(loaded.width > 0 && loaded.height > 0)) {
				continue;
			}
			let w: number;
			let h: number;
			if (spec.width !== null && spec.height !== null) {
				w = spec.width;
				h = spec.height;
			} else if (spec.width !== null) {
				w = spec.width;
				h = (spec.width * loaded.height) / loaded.width;
			} else if (spec.height !== null) {
				h = spec.height;
				w = (spec.height * loaded.width) / loaded.height;
			} else {
				w = loaded.width;
				h = loaded.height;
			}
			if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) {
				continue;
			}
			const alignOffset = { left: 0, center: 0.5, right: 1 }[
				spec.halign ?? 'left'
			];
			const docX =
				spec.defaultX !== undefined ? spec.defaultX - alignOffset * w : null;
			let docTop: number | null = null;
			if (spec.defaultY !== undefined && pageHeight !== undefined) {
				const docY = pageHeight - spec.defaultY;
				if (spec.valign === 'top') {
					docTop = docY;
				} else if (spec.valign === 'middle') {
					docTop = docY - h / 2;
				} else {
					docTop = docY - h;
				}
			}
			resolved.push({
				spec,
				image: loaded.image,
				w,
				h,
				docX,
				docTop,
			});
		}
		return resolved;
	}

	private stack(width: number): {
		lines: HeaderLine[];
		images: HeaderImage[];
		height: number;
	} {
		const lines: HeaderLine[] = [];
		const images: HeaderImage[] = [];
		const cs = this.styles;
		const resolvedImages = this.resolveImages();
		const centerImages = resolvedImages.filter(
			(item) => item.spec.side === 'center',
		);
		const leftImages = resolvedImages.filter(
			(item) => item.spec.side === 'left',
		);
		const rightImages = resolvedImages.filter(
			(item) => item.spec.side === 'right',
		);
		// The baseline sits one font size below the line's top; the descenders and the gap to
		// the next line take DESCENT of it again.
		let y = 0;
		for (const item of centerImages) {
			if (y > 0) {
				y += IMAGE_GAP;
			}
			images.push({
				image: item.image,
				x: (width - item.w) / 2,
				y,
				w: item.w,
				h: item.h,
				...(item.docX !== null ? { docX: item.docX } : {}),
				...(item.docTop !== null ? { docTop: item.docTop } : {}),
			});
			y += item.h;
		}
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
		if (
			centerImages.length > 0 &&
			(centered.length > 0 ||
				this.header.symbols.length > 0 ||
				leftImages.length > 0 ||
				rightImages.length > 0)
		) {
			y += IMAGE_GAP;
		}
		const titleTop = y;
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
		const titleBottom = y;
		const placeSideImages = (
			list: ResolvedCreditImage[],
			xOf: (w: number) => number,
		): number => {
			if (list.length === 0) {
				return titleTop;
			}
			const totalH =
				list.reduce((sum, item) => sum + item.h, 0) +
				IMAGE_GAP * (list.length - 1);
			const titleH = titleBottom - titleTop;
			const valign = list[0]?.spec.valign ?? 'top';
			let curY = titleTop;
			if (titleH > totalH && valign === 'middle') {
				curY = titleTop + (titleH - totalH) / 2;
			} else if (titleH > totalH && valign === 'bottom') {
				curY = titleBottom - totalH;
			}
			for (let i = 0; i < list.length; i++) {
				const item = list[i] as ResolvedCreditImage;
				if (i > 0) {
					curY += IMAGE_GAP;
				}
				images.push({
					image: item.image,
					x: xOf(item.w),
					y: curY,
					w: item.w,
					h: item.h,
					...(item.docX !== null ? { docX: item.docX } : {}),
					...(item.docTop !== null ? { docTop: item.docTop } : {}),
				});
				curY += item.h;
			}
			return curY;
		};
		const leftImgBottom = placeSideImages(leftImages, () => PAGE_MARGIN_X);
		const rightImgBottom = placeSideImages(
			rightImages,
			(w) => width - PAGE_MARGIN_X - w,
		);
		y = Math.max(titleBottom, leftImgBottom, rightImgBottom);
		const rows = Math.max(this.header.left.length, this.header.right.length);
		if (rows > 0 && y > 0) {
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
			const docImages = images.filter(
				(img): img is HeaderImage & { docTop: number } => img.docTop != null,
			);
			if (docLines.length > 0 || docImages.length > 0) {
				// Anchor document-positioned credit elements relative to the highest credit's top
				// so the header block preserves authored vertical spacing while staying above
				// the first system inside the cropped canvas.
				const docTop = Math.min(
					...docLines.map((l) => l.docY - l.size),
					...docImages.map((img) => img.docTop),
				);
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
				for (const img of images) {
					if (img.docTop != null) {
						img.y = img.docTop - docTop;
					}
					height = Math.max(height, img.y + img.h);
				}
				return { lines, images, height };
			}
		}
		return { lines, images, height: y };
	}

	private enclosurePad(style: CreditStyle | null, size: number): number {
		const enclosure = style?.format?.enclosure;
		return enclosure && enclosure !== 'none' ? headerEnclosurePadding(size) : 0;
	}
}

type ResolvedCreditImage = {
	spec: CreditImage;
	image: CanvasImageSource;
	w: number;
	h: number;
	docX: number | null;
	docTop: number | null;
};

/* Padding between a header or footer line's text and its enclosure, scaled to the font size. */
export function headerEnclosurePadding(size: number): number {
	return Math.max(ENCLOSURE_PADDING, Math.round(size * 0.2));
}

/* A line's descent plus leading, as a fraction of its font size. */
export const HEADER_LINE_DESCENT = 0.35;
const DESCENT = HEADER_LINE_DESCENT;

/* Extra room between the centered lines and the side columns under them. */
const SIDE_GAP = 6;

/* Vertical gap between stacked header credit images or between a centered image and the title. */
const IMAGE_GAP = 6;
