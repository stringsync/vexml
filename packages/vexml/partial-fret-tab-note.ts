import { type Element, TabNote } from 'vexflow/core';

/*
 * A TabNote that omits fret digits (and their staff-line clearRect) on held (tie-stop)
 * strings, so a bend on a tied-into note draws from its string without printing the held
 * fret number.
 */
export class PartialFretTabNote extends TabNote {
	constructor(
		noteStruct: ConstructorParameters<typeof TabNote>[0],
		drawStem: boolean,
		private readonly hiddenIndices: ReadonlySet<number>,
	) {
		super(noteStruct, drawStem);
	}

	override drawPositions(): void {
		if (this.hiddenIndices.size === 0) {
			super.drawPositions();
			return;
		}
		const ctx = this.checkContext();
		const x = this.getAbsoluteX();
		const ys = this.getYs();
		const yShift = this.renderOptions.yShift;
		const frets = (this as unknown as { fretElement: Element[] }).fretElement;
		for (let i = 0; i < this.positions.length; ++i) {
			if (this.hiddenIndices.has(i)) {
				continue;
			}
			const el = frets[i];
			const y = ys[i];
			if (!el || y === undefined) {
				continue;
			}
			const drawY = y + yShift;
			const tabX = x - el.getWidth() / 2;
			if (this.clearFretLines) {
				ctx.clearRect(tabX - 2, drawY - 3, el.getWidth() + 4, 6);
			}
			el.renderText(ctx, tabX, drawY);
		}
	}
}
