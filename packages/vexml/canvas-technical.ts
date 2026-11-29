import {
	getBottomY,
	getInitialOffset,
	getTopY,
	Modifier,
	type Note,
} from 'vexflow/core';
import { StaveArticulation } from './stave-articulation';

const BOUND_RADIUS = 5.5;

/* Base for canvas-drawn `<technical>` marks that inherit StaveArticulation's placement and stacking. */
export abstract class CanvasTechnical extends StaveArticulation {
	/*
	 * Center `(x, y)` where this mark sits above or below its attached note,
	 * computed from the same textLine and stave offsets VexFlow's `Articulation.draw` uses.
	 */
	protected center(note: Note): { x: number; y: number } {
		const stave = note.checkStave();
		const space = stave.getSpacingBetweenLines();
		const pos = this.getPosition();
		const start = note.getModifierStartXY(pos, this.checkIndex());
		const x = start.x + this.getXShift();
		const line = this.getLine();
		if (pos === Modifier.Position.BELOW) {
			const raw =
				getBottomY(note, line) +
				(line + getInitialOffset(note, Modifier.Position.BELOW)) * space;
			const y =
				Math.max(
					stave.getYForBottomText(StaveArticulation.INITIAL_OFFSET),
					raw,
				) +
				space * 0.65;
			return { x, y };
		}
		const raw =
			getTopY(note, line) -
			(line + getInitialOffset(note, Modifier.Position.ABOVE)) * space;
		const y =
			Math.min(stave.getYForTopText(StaveArticulation.INITIAL_OFFSET), raw) -
			space * 0.65;
		return { x, y };
	}

	override inkBounds(): { x: number; y: number; w: number; h: number } {
		const { x, y } = this.center(this.checkAttachedNote());
		return {
			x: x - BOUND_RADIUS,
			y: y - BOUND_RADIUS,
			w: BOUND_RADIUS * 2,
			h: BOUND_RADIUS * 2,
		};
	}
}
