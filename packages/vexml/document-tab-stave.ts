import { StaveModifierPosition, TabStave } from 'vexflow/core';
import { drawStyledStaveLine, type LineStyle } from './detailed-stave';
import { useDocumentBarlines } from './document-barline';
import { TwoLineTabClef } from './two-line-tab-clef';

/* A TabStave whose barlines draw at the document's widths and styled `<line-detail>` rows draw in place. */
export class DocumentTabStave extends TabStave {
	constructor(
		x: number,
		y: number,
		width: number,
		options: ConstructorParameters<typeof TabStave>[3],
		private readonly styledLines: LineStyle[] = [],
		/* Fret and rhythm glyph scale ratio (`<staff-size scaling>` / 100). */
		readonly notationScale = 1,
	) {
		super(x, y, width, options);
		useDocumentBarlines(this, this.modifiers);
	}

	override addTabGlyph(): this {
		if (this.getNumLines() !== 2) {
			return super.addTabGlyph();
		}
		this.clef = 'tab';
		this.addModifier(new TwoLineTabClef('tab'), StaveModifierPosition.BEGIN);
		return this;
	}

	setNoteEndX(x: number): void {
		if (!this.formatted) {
			this.format();
		}
		this.endX = x;
	}

	override draw(): void {
		if (this.styledLines.length > 0) {
			const ctx = this.checkContext();
			ctx.openGroup('stave');
			try {
				for (const line of this.styledLines) {
					drawStyledStaveLine(this, ctx, line, this.x, this.x + this.width);
				}
			} finally {
				ctx.closeGroup();
			}
		}
		super.draw();
	}
}
