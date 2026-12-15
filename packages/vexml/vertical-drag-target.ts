import type { Note as MNote } from '@stringsync/mdom';
import type { Element } from './element';
import { Note } from './note';

/** Snapped displacement from pointerdown. Positive staff steps move up; one rest line is two steps. */
export type VerticalDrag =
	| {
			readonly kind: 'note';
			readonly source: MNote;
			readonly staffSteps: number;
			/** Written diatonic position. The host supplies any key or accidental policy. */
			readonly pitch: { readonly step: string; readonly octave: number };
	  }
	| {
			readonly kind: 'rest';
			readonly source: MNote;
			readonly staffSteps: number;
			/** 1 is the bottom staff line. */
			readonly line: number;
	  };

/** Host-supplied label for a snapped drag. Return null to keep vexml's default text. */
export type VerticalDragLabel = (drag: VerticalDrag) => string | null;

export interface VerticalDragPreview {
	readonly note: Note;
	readonly staffTop: number;
	readonly staffBottom: number;
	readonly lineSpace: number;
	readonly originY: number;
	readonly y: number;
	readonly label: string;
	readonly labelY: number;
	readonly fingerY: number | null;
}

const STEPS = 'CDEFGAB';
const LAST_WRITTEN_PITCH = 10 * STEPS.length - 1;

/** Geometry for one pressed note or rest, held for the lifetime of the gesture. */
export class VerticalDragTarget {
	static from(element: Element | null): VerticalDragTarget | null {
		if (!(element instanceof Note)) {
			return null;
		}
		const source = element.getSources()[0];
		const originY = element.getGlyphY();
		if (!source || originY === null) {
			return null;
		}
		const lines = element
			.getMeasure()
			.getStaves()
			.find((staff) => staff.getNumber() === Number(source.staff))
			?.getLineYs();
		const top = lines?.[0];
		const bottom = lines?.at(-1);
		if (!lines || top === undefined || bottom === undefined || bottom <= top) {
			return null;
		}
		const lineSpace = (bottom - top) / (lines.length - 1);
		const pitch = source.pitch;
		const step = pitch ? STEPS.indexOf(pitch.step) : -1;
		if (!source.isRest && (!pitch || step < 0 || pitch.step.length !== 1)) {
			return null;
		}
		const position = source.isRest
			? Math.round((bottom - originY) / lineSpace)
			: STEPS.length * (pitch?.octave ?? NaN) + step;
		if (!Number.isInteger(position)) {
			return null;
		}
		return new VerticalDragTarget(
			element,
			source,
			top,
			bottom,
			lines.length,
			originY,
			lineSpace,
			position,
		);
	}

	private constructor(
		readonly note: Note,
		private readonly source: MNote,
		private readonly staffTop: number,
		private readonly staffBottom: number,
		private readonly lineCount: number,
		private readonly originY: number,
		private readonly lineSpace: number,
		private readonly position: number,
	) {}

	snap(dy: number): VerticalDrag {
		const stepSize = this.source.isRest ? this.lineSpace : this.lineSpace / 2;
		const steps = Math.sign(dy) * Math.round(Math.abs(dy) / stepSize);
		const position = this.position + steps;
		if (this.source.isRest) {
			const line = Math.min(this.lineCount, Math.max(1, position + 1));
			// Preserve zero when the source was engraved outside the staff and is still at origin.
			const staffSteps = steps === 0 ? 0 : 2 * (line - 1 - this.position);
			return { kind: 'rest', source: this.source, staffSteps, line };
		}
		const target = Math.min(LAST_WRITTEN_PITCH, Math.max(0, position));
		return {
			kind: 'note',
			source: this.source,
			staffSteps: target - this.position,
			pitch: {
				step: STEPS.charAt(target % STEPS.length),
				octave: Math.floor(target / STEPS.length),
			},
		};
	}

	preview(
		drag: VerticalDrag,
		fingerY: number | null,
		formatLabel?: VerticalDragLabel,
	): VerticalDragPreview {
		const y =
			drag.kind === 'rest' && drag.staffSteps !== 0
				? this.staffBottom - (drag.line - 1) * this.lineSpace
				: this.originY - (drag.staffSteps * this.lineSpace) / 2;
		const label =
			formatLabel?.(drag) ??
			(drag.kind === 'note'
				? `${drag.pitch.step}${drag.pitch.octave}`
				: restLineLabel(drag.line, this.lineCount));
		return {
			note: this.note,
			staffTop: this.staffTop,
			staffBottom: this.staffBottom,
			lineSpace: this.lineSpace,
			originY: this.originY,
			y,
			label,
			labelY: Math.min(this.staffTop, y) - this.lineSpace * 0.8,
			fingerY,
		};
	}
}

function restLineLabel(line: number, lineCount: number): string {
	if (line === lineCount) {
		return `Line ${line} (top)`;
	}
	return line === 1 ? 'Line 1 (bottom)' : `Line ${line}`;
}
