import { Modifier, type StaveNote, VexFlow } from 'vexflow/core';

const FONT_FAMILY = 'Arial, sans-serif';
const FONT_SIZE = 9;
const GLYPH_FONT_SIZE = 13;
const HOLLOW_DURATIONS = new Set(['1/2', 'w', 'h']);

export interface NoteheadTextRun {
	readonly kind: 'text' | 'glyph';
	readonly text: string;
}

/*
 * A <notehead-text> label (its <display-text> and <accidental-text> runs, in order) centered in
 * its notehead, as shape-note and named-pitch scores print. Text runs use the label sans face;
 * SMuFL accidental runs use the active notation font so every MusicXML accidental renders.
 * It claims no width: the text rides inside the head, so it moves nothing around it.
 */
export class NoteheadText extends Modifier {
	static override get CATEGORY(): string {
		return 'NoteheadText';
	}

	private readonly runs: readonly NoteheadTextRun[];

	constructor(
		label: string | readonly NoteheadTextRun[],
		private readonly filled: boolean | null = null,
	) {
		super();
		this.runs =
			typeof label === 'string' ? [{ kind: 'text', text: label }] : label;
		this.setPosition(Modifier.Position.CENTER);
		this.setWidth(0);
	}

	override getCategory(): string {
		return NoteheadText.CATEGORY;
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote() as StaveNote;
		this.setRendered();
		const left = note.getModifierStartXY(
			Modifier.Position.LEFT,
			this.checkIndex(),
		);
		const right = note.getModifierStartXY(
			Modifier.Position.RIGHT,
			this.checkIndex(),
		);
		const centerX = (left.x + right.x) / 2;
		const musicFont = VexFlow.getFonts()[0] || 'Bravura';
		ctx.save();
		// A filled head (quarter and shorter, or filled="yes") is dark, so its label prints light.
		const isFilled = this.filled ?? !HOLLOW_DURATIONS.has(note.getDuration());
		if (isFilled) {
			ctx.setFillStyle('#fff');
		}
		const widths = this.runs.map((run) => {
			if (run.kind === 'glyph') {
				ctx.setFont(musicFont, GLYPH_FONT_SIZE);
			} else {
				ctx.setFont(FONT_FAMILY, FONT_SIZE);
			}
			return ctx.measureText(run.text).width;
		});
		const totalWidth = widths.reduce((sum, w) => sum + w, 0);
		let cursorX = centerX - totalWidth / 2;
		this.runs.forEach((run, idx) => {
			if (run.kind === 'glyph') {
				ctx.setFont(musicFont, GLYPH_FONT_SIZE);
				ctx.fillText(run.text, cursorX, left.y);
			} else {
				ctx.setFont(FONT_FAMILY, FONT_SIZE);
				ctx.fillText(run.text, cursorX, left.y + FONT_SIZE * 0.35);
			}
			cursorX += widths[idx] ?? 0;
		});
		ctx.restore();
	}
}
