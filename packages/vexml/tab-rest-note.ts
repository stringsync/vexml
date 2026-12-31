import {
	Element,
	Note,
	type Stave,
	Stem,
	StemmableNote,
	type TabStave,
} from 'vexflow/core';

const AUGMENTATION_DOT_GLYPH = '\uE1E7';
const REST_DOT_GAP = 4;
const DOT_SPACING = 2.5;

export interface TabRestNoteOptions {
	duration: string;
	dots?: number;
	alignCenter?: boolean;
	notationScale?: number;
}

/**
 * A drawn rest placed inside a tablature stave when rhythm stems are enabled.
 * Quarter/eighth/16th/32nd rests center vertically across the middle strings;
 * half rests sit on string 3 (middle-upper line); whole and whole-measure rests
 * hang below string 3 (centered horizontally for whole-measure rests).
 */
export class TabRestNote extends StemmableNote {
	static override get CATEGORY(): string {
		return 'TabRestNote';
	}

	readonly dotCount: number;
	private readonly scale: number;
	private readonly glyph: Element;
	private readonly dotGlyph: Element | null;

	constructor(opts: TabRestNoteOptions) {
		const dots = Math.max(0, opts.dots ?? 0);
		super({
			duration: `${opts.duration}r`,
			dots,
			alignCenter: opts.alignCenter ?? false,
		});
		this.dotCount = dots;
		this.scale = opts.notationScale ?? 1;
		this.stemDirection = Stem.UP;
		this.glyphProps = Note.getGlyphProps(this.duration, 'r');

		this.glyph = new Element();
		this.glyph.setText(this.glyphProps.codeHead);
		if (this.scale !== 1) {
			this.glyph.setFontSize(this.glyph.fontSizeInPoints * this.scale);
		}

		if (dots > 0) {
			this.dotGlyph = new Element();
			this.dotGlyph.setText(AUGMENTATION_DOT_GLYPH);
			if (this.scale !== 1) {
				this.dotGlyph.setFontSize(this.dotGlyph.fontSizeInPoints * this.scale);
			}
		} else {
			this.dotGlyph = null;
		}

		const glyphWidth = this.glyph.getWidth();
		const dotWidth = this.dotBlockWidth();
		this.width = glyphWidth + dotWidth;
		this.setLeftDisplacedHeadPx(glyphWidth / 2);
		this.setRightDisplacedHeadPx(glyphWidth / 2 + dotWidth);
	}

	override isRest(): boolean {
		return true;
	}

	override hasStem(): boolean {
		return false;
	}

	override getStemExtents(): { topY: number; baseY: number } {
		const y = this.ys[0] ?? 0;
		return { topY: y, baseY: y };
	}

	override setStave(stave: Stave): this {
		super.setStave(stave);
		const centerLine = (stave.getNumLines() - 1) / 2;
		this.setYs([stave.getYForLine(centerLine)]);
		return this;
	}

	override getLineForRest(): number {
		const stave = this.getStave();
		if (!stave) {
			return 2;
		}
		return (stave.getNumLines() - 1) / 2;
	}

	override preFormat(): void {
		if (this.preFormatted) {
			return;
		}
		if (this.modifierContext) {
			this.modifierContext.preFormat();
		}
		this.preFormatted = true;
	}

	override draw(): void {
		const ctx = this.checkContext();
		const stave = this.checkStave() as TabStave;
		this.setRendered();

		const glyphWidth = this.glyph.getWidth();
		const drawX = this.getAbsoluteX() - glyphWidth / 2;
		const { y, dotY } = this.verticalPositions(stave);

		ctx.openGroup('tabrest', this.getAttribute('id'));
		try {
			this.glyph.renderText(ctx, drawX, y);
			if (this.dotGlyph && this.dotCount > 0) {
				const singleDot = this.dotGlyph.getWidth() || 4 * this.scale;
				const startX = drawX + glyphWidth + REST_DOT_GAP * this.scale;
				for (let i = 0; i < this.dotCount; i++) {
					this.dotGlyph.renderText(
						ctx,
						startX + i * (singleDot + DOT_SPACING * this.scale),
						dotY,
					);
				}
			}
			for (const modifier of this.modifiers) {
				modifier.setContext(ctx);
				modifier.drawWithStyle();
			}
		} finally {
			ctx.closeGroup();
		}
	}

	private dotBlockWidth(): number {
		if (!this.dotGlyph || this.dotCount <= 0) {
			return 0;
		}
		const singleDot = this.dotGlyph.getWidth() || 4 * this.scale;
		return (
			REST_DOT_GAP * this.scale +
			this.dotCount * singleDot +
			(this.dotCount - 1) * DOT_SPACING * this.scale
		);
	}

	private verticalPositions(stave: TabStave): { y: number; dotY: number } {
		const numLines = stave.getNumLines();
		const spacing = stave.getSpacingBetweenLines();
		const centerLine = (numLines - 1) / 2;

		if (this.duration === 'h') {
			const line =
				numLines >= 4 ? Math.max(2, Math.floor(centerLine)) : centerLine;
			const y = stave.getYForLine(line);
			return { y, dotY: y - spacing * 0.45 };
		}

		if (this.duration === 'w') {
			const line = numLines >= 4 ? Math.floor(centerLine) : centerLine;
			const y = stave.getYForLine(line);
			return { y, dotY: y + spacing * 0.45 };
		}

		if (this.duration === '1/2') {
			const line = numLines >= 4 ? Math.floor(centerLine) + 1 : centerLine;
			const y = stave.getYForLine(line);
			return { y, dotY: y - spacing * 0.5 };
		}

		const y = stave.getYForLine(centerLine);
		// Keep augmentation dots in a space between strings rather than on a string line.
		const onLine = Math.abs(centerLine - Math.round(centerLine)) < 1e-3;
		const dotY = onLine ? y - spacing * 0.5 : y;
		return { y, dotY };
	}
}
