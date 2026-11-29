import type { Clef } from '@stringsync/mdom';
import { ClefNote } from 'vexflow/core';
import { RecordingCanvasContext } from './recording-canvas-context';

/** ClefNote renders text without VexFlow's clef group. Keep the mid-measure glyph
 * distinct from the ordinary text a diagnostic replay checks against the staff. */
export class AttributedClefNote extends ClefNote {
	constructor(
		type: string,
		size?: string,
		annotation?: string,
		readonly source: Clef | null = null,
	) {
		super(type, size, annotation);
	}

	override draw(): void {
		const context = this.checkContext();
		RecordingCanvasContext.withVoice(context, null, () => {
			context.openGroup('vexml-clef');
			try {
				super.draw();
			} finally {
				context.closeGroup();
			}
		});
	}
}
