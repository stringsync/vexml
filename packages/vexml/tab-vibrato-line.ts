import { Rect } from 'core/geometry';
import {
	Element,
	type RenderContext,
	type Stave,
	type StemmableNote,
	TabNote,
} from 'vexflow/core';

/* Default SMuFL wiggleTrill glyph codepoint used by VexFlow's Vibrato. */
const DEFAULT_VIBRATO_CODE = 0xeab0;
/* Vertical offset matching VexFlow's Vibrato.draw (`getYForTopText(line) + 5`). */
const VIBRATO_Y_OFFSET = 5;
/* Horizontal offset matching VexFlow's Vibrato.format (`xShift = rightShift - 7`). */
const VIBRATO_X_SHIFT = 7;
/* Air before the next note or closing barline so the wavy line stops cleanly short of it. */
const VIBRATO_END_GAP = 7;

export type TabVibratoAnchor = StemmableNote;

export type TabVibratoEnd =
	| { kind: 'before-note'; note: TabVibratoAnchor }
	| { kind: 'barline'; stave: Stave };

export interface TabVibratoLineOptions {
	continued?: boolean;
	/** Notes covered by this segment, so upward TAB stems lift the line cleanly. */
	coveredNotes?: readonly TabNote[];
}

/*
 * One drawn segment of a TAB vibrato (<ornaments><wavy-line>): matches VexFlow's
 * Vibrato glyph, spacing, and height above the top TAB line, while spanning freely
 * across multiple notes, barlines, held ties, and system-break continuations.
 */
export class TabVibratoLine {
	readonly continued: boolean;
	private readonly coveredNotes: readonly TabNote[];
	private readonly glyph = new Element();
	private context: RenderContext | undefined;
	private topY: number | undefined;
	private bottomY: number | undefined;

	constructor(
		readonly startNote: TabVibratoAnchor,
		readonly end: TabVibratoEnd,
		opts: TabVibratoLineOptions = {},
	) {
		this.continued = opts.continued ?? false;
		this.coveredNotes = opts.coveredNotes ?? [];
	}

	setContext(context: RenderContext): this {
		this.context = context;
		return this;
	}

	getTopY(): number | undefined {
		return this.topY;
	}

	getBottomY(): number | undefined {
		return this.bottomY;
	}

	/* Bounding box of the vibrato's ink, or null if zero-width / unplaced. */
	inkRect(): Rect | null {
		const geom = this.layout();
		if (!geom) {
			return null;
		}
		this.glyph.setText(geom.text);
		const ink = this.glyph.getTextInk(geom.startX, geom.y);
		return new Rect(ink.x, ink.y, ink.w, ink.h);
	}

	draw(): void {
		if (!this.context) {
			return;
		}
		const geom = this.layout();
		if (!geom) {
			return;
		}
		this.glyph.setText(geom.text);
		this.glyph.renderText(this.context, geom.startX, geom.y);
		const ink = this.glyph.getTextInk(geom.startX, geom.y);
		this.topY = ink.y;
		this.bottomY = ink.y + ink.h;
	}

	private layout(): { startX: number; y: number; text: string } | null {
		const stave = this.startNote.getStave();
		if (!stave) {
			return null;
		}
		const startX = this.startEdge(stave);
		const stopX = this.stopEdge();
		const available = stopX - startX;
		if (available <= 0) {
			return null;
		}
		const code = String.fromCodePoint(DEFAULT_VIBRATO_CODE);
		this.glyph.setText(code);
		const unitWidth = this.glyph.getWidth();
		if (unitWidth <= 0) {
			return null;
		}
		const count = Math.max(1, Math.floor(available / unitWidth));
		return {
			startX,
			y: this.baselineY(stave),
			text: code.repeat(count),
		};
	}

	private startEdge(stave: Stave): number {
		if (this.continued) {
			return stave.getNoteStartX();
		}
		return this.startNote instanceof TabNote
			? this.startNote.getTieRightX() - VIBRATO_X_SHIFT
			: this.startNote.getAbsoluteX();
	}

	private stopEdge(): number {
		if (this.end.kind === 'barline') {
			return this.end.stave.getNoteEndX() - VIBRATO_END_GAP;
		}
		return this.end.note.getAbsoluteX() - VIBRATO_END_GAP;
	}

	private baselineY(stave: Stave): number {
		let topTextY = stave.getYForTopText(0);
		if (this.startNote instanceof TabNote && !this.continued) {
			topTextY = Math.min(topTextY, this.startNote.getYForTopText(0));
		}
		for (const note of this.coveredNotes) {
			if (note.getStave()?.getY() === stave.getY()) {
				topTextY = Math.min(topTextY, note.getYForTopText(0));
			}
		}
		return topTextY + VIBRATO_Y_OFFSET;
	}
}
