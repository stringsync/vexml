import { Clef, type Stave } from 'vexflow/core';
import { TAB_LINE_DISTANCE } from './constants';

/* Readable TAB clef point size at 100% staff size for a 2-line TAB stave, where VexFlow's
 * fit-to-staff shrinks the glyph into a single 15px space (~6pt). */
const TWO_LINE_TAB_CLEF_POINTS = 20;

/* A TAB clef for 2-line staves that overrides VexFlow's fit-to-staff shrink on every setStave
 * (Stave.draw re-invokes setStave right before drawing). */
export class TwoLineTabClef extends Clef {
	override setStave(stave: Stave): this {
		super.setStave(stave);
		this.setFontSize(
			TWO_LINE_TAB_CLEF_POINTS *
				(stave.getSpacingBetweenLines() / TAB_LINE_DISTANCE),
		);
		return this;
	}
}
