import { VexFlow } from 'vexflow/core';
import { StaveTremolo } from './stave-tremolo';

/*
 * An unmeasured tremolo (<tremolo type="unmeasured">): a buzz roll, drawn as SMuFL's buzzRoll Z
 * through the stem where a single stroke would sit, rather than a slash that reads as measured
 * eighths.
 */
export class BuzzRoll extends StaveTremolo {
	constructor() {
		super(1);
		this.text = VexFlow.Glyphs.buzzRoll;
	}
}
