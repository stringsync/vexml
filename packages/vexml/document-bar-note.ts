import { BarNote } from 'vexflow/core';
import { DocumentBarline } from './document-barline';
import { RecordingCanvasContext } from './recording-canvas-context';

/*
 * A BarNote (a mid-measure `<barline>`) drawn as a DocumentBarline: vexflow's BarNote builds a
 * stock Barline on every draw, which would ignore the document's barline widths.
 */
export class DocumentBarNote extends BarNote {
	private barColor: string | null = null;

	setColor(color: string | null): this {
		this.barColor = color;
		return this;
	}

	override draw(): void {
		const ctx = this.checkContext();
		RecordingCanvasContext.withVoice(ctx, null, () => {
			const barline = new DocumentBarline(this.getType());
			barline.setColor(this.barColor);
			barline.setX(this.getAbsoluteX());
			barline.setStave(this.checkStave());
			barline.setContext(ctx);
			barline.drawWithStyle();
		});
		this.setRendered();
	}
}
