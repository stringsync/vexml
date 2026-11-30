import { Parenthesis, StaveNote } from 'vexflow/core';

/*
 * Parenthesis modifier for a rest. VexFlow's StaveNote.getModifierStartXY shifts
 * rests vertically for augmentation dots (e.g. half a space up on quarter rests),
 * which pulls parentheses above the rest's center. Center them on the rest glyph's
 * ink midpoint instead so normal, pitched, half, whole and flagged rests all sit
 * cleanly between their brackets.
 */
export class RestParenthesis extends Parenthesis {
	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		const index = this.checkIndex();
		const start = note.getModifierStartXY(this.position, index, {
			forceFlagRight: true,
		});
		const head = note instanceof StaveNote ? note.noteHeads[index] : undefined;
		const box = head?.getBoundingBox();
		const y = box && box.getH() > 0 ? box.getY() + box.getH() / 2 : start.y;
		this.renderText(ctx, start.x, y);
	}
}
