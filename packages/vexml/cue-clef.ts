import { Clef as ClefGlyph } from 'vexflow/core';

/** An additional/cue clef placed after the opening key and time signatures.
 * Its distinct category keeps VexFlow's Stave.format() from sorting it ahead of them. */
export class CueClef extends ClefGlyph {
	static override get CATEGORY(): string {
		return 'CueClef';
	}
}
