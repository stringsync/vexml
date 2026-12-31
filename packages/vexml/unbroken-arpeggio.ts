import {
	Element,
	type StaveNote,
	Stroke,
	type Note as VexNote,
} from 'vexflow/core';

const WIGGLE_UP = '\uEAAA';
const WIGGLE_DOWN = '\uEAAB';
const ARROWHEAD_UP = '\uEB78';
const ARROWHEAD_DOWN = '\uEB7C';

export interface ArpeggioRange {
	low: number;
	high: number;
	indices?: readonly number[];
}

export type ArpeggioJoinScope = 'none' | 'same-staff' | 'cross-staff';

/*
 * An arpeggio roll line that extends VexFlow's Stroke with two MusicXML capabilities:
 * 1. Cross-voice and cross-staff joining: one roll line running across chords sharing the
 *    same beat (plain unnumbered `<arpeggiate/>` joins voices on the same staff; `unbroken="yes"`
 *    or an explicit `number` joins across staves too). Every chord it marks carries one of these
 *    so each voice and stave reserves width left of its noteheads and accidentals; only the
 *    topmost chord draws, at the leftmost formatted stroke x across all joined chords, and the
 *    rest stay silent.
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
		readonly joinScope: ArpeggioJoinScope = 'cross-staff',
		private readonly range?: ArpeggioRange,
	) {
		super(type, { allVoices: false });
	}

	get direction(): 'up' | 'down' | null {
		if (this.type === Stroke.Type.ROLL_DOWN) {
			return 'up';
		}
		if (this.type === Stroke.Type.ROLL_UP) {
			return 'down';
		}
		return null;
	}

	get isDrawing(): boolean {
		return this.drawsLine;
	}

	/* Join `lower`'s arpeggio to this one: this chord draws the line, `lower` draws nothing. */
	join(lower: UnbrokenArpeggio, lowerNote: VexNote): void {
		lower.drawsLine = false;
		if (
			this.type === Stroke.Type.ARPEGGIO_DIRECTIONLESS &&
			lower.type !== Stroke.Type.ARPEGGIO_DIRECTIONLESS
		) {
			this.type = lower.type;
		}
		this.below.push({ stroke: lower, note: lowerNote });
	}

	private ownStrokeX(note: VexNote): number {
		return (
			note.getModifierStartXY(this.position, this.index).x + this.xShift - 5
		);
	}

	/* Uses the leftmost joined chord so lower-voice accidentals and displaced heads stay clear. */
	joinedX(note: VexNote = this.checkAttachedNote()): number {
		let x = this.ownStrokeX(note);
		for (const { stroke, note: lowerNote } of this.below) {
			x = Math.min(x, stroke.ownStrokeX(lowerNote));
		}
		return x;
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
			const note = this.checkAttachedNote();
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
			const deltaX = this.joinedX(note) - this.ownStrokeX(note);
			const prevXShift = this.xShift;
			this.xShift = prevXShift + deltaX;
			try {
				super.draw();
			} finally {
				this.xShift = prevXShift;
			}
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
		const x = this.joinedX(note);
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

export interface ArpeggioJoinCandidate {
	beat: number;
	staff: number;
	stroke: UnbrokenArpeggio;
	staveNote: StaveNote;
}

/*
 * Chain joinable arpeggios starting on the same beat into one continuous wavy line: the
 * topmost chord draws it and the rest go quiet.
 * - `cross-staff` (`unbroken="yes"` or explicit `number`): joins across voices and staves
 *   sharing the same arpeggio number.
 * - `same-staff` (plain unnumbered `<arpeggiate/>`): joins across voices on the same staff
 *   while keeping different staves separate.
 * Opposing explicit directions (`up` vs `down`) stay separate; identical directions or one
 * directed + one undirected join using that direction.
 */
export function joinArpeggios(
	candidates: readonly ArpeggioJoinCandidate[],
): void {
	const byKey = new Map<string, ArpeggioJoinCandidate[]>();
	for (const candidate of candidates) {
		if (candidate.stroke.joinScope === 'none') {
			continue;
		}
		const key =
			candidate.stroke.joinScope === 'cross-staff'
				? `cross:${candidate.beat}:${candidate.stroke.number}`
				: `staff:${candidate.beat}:${candidate.staff}`;
		const group = byKey.get(key) ?? [];
		group.push(candidate);
		byKey.set(key, group);
	}
	const topLine = (note: StaveNote): number => {
		const props = note.getKeyProps();
		return props.length > 0
			? Math.max(...props.map((p) => p.line))
			: Number.NEGATIVE_INFINITY;
	};
	const joinGroup = (entries: ArpeggioJoinCandidate[]): void => {
		entries.sort(
			(a, b) =>
				a.staff - b.staff || topLine(b.staveNote) - topLine(a.staveNote),
		);
		const [top, ...rest] = entries;
		if (!top) {
			return;
		}
		for (const lower of rest) {
			top.stroke.join(lower.stroke, lower.staveNote);
		}
	};
	for (const group of byKey.values()) {
		if (group.length < 2) {
			continue;
		}
		const hasUp = group.some((e) => e.stroke.direction === 'up');
		const hasDown = group.some((e) => e.stroke.direction === 'down');
		if (hasUp && hasDown) {
			// Opposing explicit directions stay separate; same-direction voices still join.
			joinGroup(group.filter((e) => e.stroke.direction === 'up'));
			joinGroup(group.filter((e) => e.stroke.direction === 'down'));
		} else {
			joinGroup(group);
		}
	}
}
