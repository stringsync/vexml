import { TabStave } from 'vexflow/core';
import { drawStyledStaveLine, type LineStyle } from './detailed-stave';
import { useDocumentBarlines } from './document-barline';

/* A TabStave whose barlines draw at the document's widths and styled `<line-detail>` rows draw in place. */
export class DocumentTabStave extends TabStave {
	constructor(
		x: number,
		y: number,
		width: number,
		options: ConstructorParameters<typeof TabStave>[3],
		private readonly styledLines: LineStyle[] = [],
	) {
		super(x, y, width, options);
		useDocumentBarlines(this, this.modifiers);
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
