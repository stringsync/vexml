import { ModifierContext, type Tickable } from 'vexflow/core';

/*
 * ModifierContext that reserves extra rightShift for a crowded chord symbol without touching
 * topTextLine, textLine, or leftShift (which real annotations and lyrics own).
 */
export class HarmonyModifierContext extends ModifierContext {
	private minSpanPx = 0;
	private readonly spanned: Tickable[] = [];

	reserveRightSpan(tickable: Tickable, spanPx: number): void {
		this.minSpanPx = Math.max(this.minSpanPx, spanPx);
		this.spanned.push(tickable);
	}

	override preFormat(): void {
		super.preFormat();
		if (this.minSpanPx <= 0) {
			return;
		}
		const state = this.getState();
		const noteWidth = Math.max(
			0,
			...this.spanned.map((t) =>
				'getGlyphWidth' in t && typeof t.getGlyphWidth === 'function'
					? (t as { getGlyphWidth(): number }).getGlyphWidth()
					: 0,
			),
		);
		const neededRight = Math.max(0, this.minSpanPx - noteWidth);
		if (neededRight > state.rightShift) {
			state.rightShift = neededRight;
			this.width = state.leftShift + state.rightShift;
		}
	}
}
