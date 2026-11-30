import { Element, Stroke, type Note as VexNote } from 'vexflow/core';

const WIGGLE_UP = '\uEAAA';
const WIGGLE_DOWN = '\uEAAB';
const ARROWHEAD_UP = '\uEB78';
const ARROWHEAD_DOWN = '\uEB7C';

export interface ArpeggioRange {
	low: number;
	high: number;
	indices?: readonly number[];
}

/*
 * An arpeggio roll line that extends VexFlow's Stroke with two MusicXML capabilities:
 * 1. Cross-voice and cross-staff joining: one roll line running across chords sharing the
 *    same beat and `number` (via `unbroken="yes"` or an explicit `number` attribute). Every
 *    chord it marks carries one of these so each stave reserves the same width left of its
 *    noteheads; only the topmost chord draws, and the rest stay silent.
 * 2. `range`: when an arpeggio covers only a subset of a chord's noteheads (a partial
 *    arpeggio or multiple numbered rolls on one chord), each roll draws only across its own
 *    marked noteheads.
 */
export class UnbrokenArpeggio extends Stroke {
	private readonly below: Array<{ stroke: UnbrokenArpeggio; note: VexNote }> =
		[];
	private drawsLine = true;

	constructor(
		type: number,
		readonly number = 1,
		readonly unbroken = true,
		private readonly range?: ArpeggioRange,
	) {
		super(type, { allVoices: false });
	}

	/* Join `lower`'s arpeggio to this one: this chord draws the line, `lower` draws nothing. */
	join(lower: UnbrokenArpeggio, lowerNote: VexNote): void {
		lower.drawsLine = false;
		this.below.push({ stroke: lower, note: lowerNote });
	}

	private spannedYs(note: VexNote): number[] {
		const ys = note.getYs();
		if (!this.range) {
			return ys;
		}
		if (this.range.indices) {
			return this.range.indices
				.map((i) => ys[i])
				.filter((y): y is number => y !== undefined);
		}
		return ys.slice(this.range.low, this.range.high + 1);
	}

	override draw(): void {
		if (!this.drawsLine) {
			this.setRendered();
			return;
		}
		if (!this.range && this.below.every((entry) => !entry.stroke.range)) {
			// Stroke stretches its wiggle over one end note's heads besides its own; lend it the
			// lowest of the chords joined below, so the line runs from this chord to the bottom one.
			const lowest = this.below.reduce<VexNote | undefined>(
				(low, { note: n }) =>
					low === undefined || Math.max(...n.getYs()) > Math.max(...low.getYs())
						? n
						: low,
				undefined,
			);
			if (lowest !== undefined) {
				this.addEndNote(lowest);
			}
			super.draw();
			return;
		}
		this.drawRanged();
	}

	private drawRanged(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		const ys = [
			...this.spannedYs(note),
			...this.below.flatMap(({ stroke, note: lower }) =>
				stroke.spannedYs(lower),
			),
		].filter((y) => Number.isFinite(y));
		if (ys.length === 0) {
			return;
		}
		const start = note.getModifierStartXY(this.position, this.index);
		const x = start.x + this.xShift - 5;
		const space = note.checkStave().getSpacingBetweenLines();
		// Slightly tighter overhang than full-chord rolls so two stacked rolls on one chord
		// leave a clear break between their notehead groups.
		const overhang = space * 0.3;
		let top = Math.min(...ys) - overhang;
		let bottom = Math.max(...ys) + overhang;
		let arrowGlyph = '';
		let arrowY = 0;
		if (this.type === Stroke.Type.ROLL_DOWN) {
			arrowGlyph = ARROWHEAD_UP;
			arrowY = Math.min(...ys);
			top -= space * 0.15;
		} else if (this.type === Stroke.Type.ROLL_UP) {
			arrowGlyph = ARROWHEAD_DOWN;
			arrowY = Math.max(...ys) + space * 0.85;
			bottom -= space * 0.15;
		}
		const down = arrowGlyph === ARROWHEAD_DOWN;
		const wiggleChar = down ? WIGGLE_DOWN : WIGGLE_UP;
		const wiggle = new Element().setText(wiggleChar);
		if (wiggle.getWidth() > 0) {
			while (wiggle.getWidth() < bottom - top) {
				wiggle.setText(wiggle.getText() + wiggleChar);
			}
			const originY = down ? bottom : top;
			const baseline =
				wiggle.getHeight() / 2 -
				wiggle.getTextMetrics().actualBoundingBoxDescent;
			ctx.openRotation(down ? -90 : 90, x, originY);
			wiggle.renderText(ctx, x, originY + baseline);
			ctx.closeRotation();
		}
		if (arrowGlyph) {
			const arrow = new Element().setText(arrowGlyph);
			arrow.renderText(ctx, x - arrow.getWidth() / 2, arrowY);
		}
	}
}
