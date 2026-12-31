import type { MElement } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import type { RenderContext, Stave, StaveNote } from 'vexflow/core';
import {
	HAIRPIN_BREAK_OPEN_RATIO,
	HAIRPIN_HEIGHT,
	HAIRPIN_NIENTE_RADIUS,
	HAIRPIN_STAVE_GAP,
} from './constants';
import type { MarkingWedge } from './marking';
import { noteAnchorX } from './note-anchor';
import type { PaintVoice } from './paint-op';

// MusicXML's default <wedge spread>, in tenths.
const DEFAULT_SPREAD = 15;

export type HairpinOptions = {
	crescendo: boolean;
	placement: 'above' | 'below';
	dash?: number[] | null;
	niente?: boolean;
	spread?: number | null;
	/*
	 * Which end runs off the stave when the wedge wraps onto another system: 'right' draws
	 * from `from` to its stave's right edge, 'left' from its stave's first note position to
	 * `to`, and 'both' spans the full width of an intermediate system. Unset spans the two notes.
	 */
	runsOff?: 'left' | 'right' | 'both';
	/* Where a wrapped half ends: its system's edge, when that lies past its own stave's. */
	edgeX?: number;
	/* True when the wedge's closed end stays open because it continues across a system break. */
	openPoint?: boolean;
	/* True when the wedge's stop anchors on beat 1 of its measure. */
	stopOnDownbeat?: boolean;
	/* True when the wedge's stop sets an explicit horizontal position. */
	stopPositioned?: boolean;
	/* Explicit start/end x when an `<offset>` lands strictly between note onsets. */
	startX?: number;
	endX?: number;
	voice?: PaintVoice;
	color?: string | null;
	source?: MElement | null;
};

/*
 * A crescendo/diminuendo hairpin between two notes, drawn at a fixed gap from the staff on
 * the side its <wedge> placement names. vexflow's own StaveHairpin derives its y from the
 * stave box and a pair of hardcoded 20/30px constants that, for an ABOVE hairpin, land the
 * wedge inside the staff: the offset needed to correct it is more code (and more coupling
 * to those constants) than the three lines the shape actually is. Drawn via
 * setContext().draw() like the other spanners.
 *
 * A <wedge spread> sets the mouth's height; the band keeps its center where the
 * default height puts it, so a wider or narrower wedge still lines up with its neighbours.
 */
export class Hairpin {
	private context?: RenderContext;
	private readonly dash: number[] | null;
	private readonly niente: boolean;
	private readonly crescendo: boolean;
	private readonly placement: 'above' | 'below';
	private readonly spread: number | null;
	private readonly runsOff: 'left' | 'right' | 'both' | null;
	private readonly edgeX: number | null;
	private readonly openPoint: boolean;
	private readonly stopOnDownbeat: boolean;
	private readonly stopPositioned: boolean;
	private readonly startX: number | null;
	private readonly endX: number | null;
	readonly voice: PaintVoice | undefined;
	readonly source: MElement | null;
	private readonly color: string | null;
	private paintedWedge: MarkingWedge | null = null;
	constructor(
		private readonly from: StaveNote,
		private readonly to: StaveNote,
		opts: HairpinOptions,
	) {
		this.crescendo = opts.crescendo;
		this.placement = opts.placement;
		this.dash = opts.dash ?? null;
		this.niente = opts.niente ?? false;
		this.spread = opts.spread ?? null;
		this.runsOff = opts.runsOff ?? null;
		this.edgeX = opts.edgeX ?? null;
		this.openPoint = opts.openPoint ?? false;
		this.stopOnDownbeat = opts.stopOnDownbeat ?? false;
		this.stopPositioned = opts.stopPositioned ?? false;
		this.startX = opts.startX ?? null;
		this.endX = opts.endX ?? null;
		this.voice = opts.voice;
		this.source = opts.source ?? null;
		this.color = opts.color ?? null;
	}
	/*
	 * Extra distance from the staff, set by the caller when the fixed gap would put the wedge
	 * through something already drawn there (a slur bowing the same way). Signed in the
	 * direction the hairpin sits: positive is further from the staff.
	 */
	private offset = 0;
	/** Override the vertical reference for a wedge outside a cross-staff beam. */
	layoutStave?: Stave;

	private startInset = 0;
	private endInset = 0;
	/* The wedge's stroke width (`<line-width type="wedge">`); null strokes at the context's. */
	private lineWidth: number | null = null;
	setContext(context: RenderContext): this {
		this.context = context;
		return this;
	}
	setOffset(offset: number): this {
		this.offset = offset;
		return this;
	}
	getOffset(): number {
		return this.offset;
	}
	setHorizontalInsets(start: number, end: number): this {
		this.startInset = start;
		this.endInset = end;
		return this;
	}
	getStartInset(): number {
		return this.startInset;
	}
	getEndInset(): number {
		return this.endInset;
	}
	setStartInset(start: number): this {
		this.startInset = start;
		return this;
	}
	setEndInset(end: number): this {
		this.endInset = end;
		return this;
	}
	setLineWidth(lineWidth: number | null): this {
		this.lineWidth = lineWidth;
		return this;
	}
	get stave(): Stave {
		return this.from.checkStave();
	}
	get endStave(): Stave {
		return this.to.checkStave();
	}
	get isWrapped(): boolean {
		return this.runsOff !== null;
	}
	get startsOnNote(): boolean {
		return this.runsOff !== 'left' && this.runsOff !== 'both';
	}
	get endsOnNote(): boolean {
		return this.runsOff !== 'right' && this.runsOff !== 'both';
	}
	get endsOnDownbeat(): boolean {
		return this.stopOnDownbeat;
	}
	get hasPositionedEnd(): boolean {
		return this.stopPositioned;
	}
	get above(): boolean {
		return this.placement === 'above';
	}
	get opens(): boolean {
		return this.crescendo;
	}
	getPaintedWedge(): MarkingWedge | null {
		return this.paintedWedge;
	}
	/* The wedge's left and right ends: a wrapped piece runs to or from its system's edge. */
	private span(): [number, number] {
		const stave = this.stave;
		let x1 = this.startX ?? noteAnchorX(this.from, stave);
		if (this.runsOff === 'left') {
			x1 = this.edgeX ?? stave.getNoteStartX();
		} else if (this.runsOff === 'both') {
			x1 = this.startX ?? stave.getNoteStartX();
		}
		let x2 = this.endX ?? noteAnchorX(this.to, this.to.getStave());
		if (this.runsOff === 'right') {
			x2 = this.edgeX ?? stave.getNoteEndX();
		} else if (this.runsOff === 'both') {
			x2 = this.endX ?? stave.getNoteEndX();
		}
		return [x1 + this.startInset, x2 - this.endInset];
	}
	/** The band the wedge occupies, for the caller's page crop and clearance check. */
	get bounds(): { top: number; bottom: number } {
		const stave = this.layoutStave ?? this.stave;
		const center =
			this.placement === 'above'
				? stave.getYForLine(0) -
					HAIRPIN_STAVE_GAP -
					HAIRPIN_HEIGHT / 2 -
					this.offset
				: stave.getBottomLineY() +
					HAIRPIN_STAVE_GAP +
					HAIRPIN_HEIGHT / 2 +
					this.offset;
		// vexml's default mouth stands for MusicXML's default spread, so a score that writes
		// 15 tenths everywhere keeps it and other spreads scale from there.
		const height =
			this.spread === null
				? HAIRPIN_HEIGHT
				: (this.spread / DEFAULT_SPREAD) * HAIRPIN_HEIGHT;
		return { top: center - height / 2, bottom: center + height / 2 };
	}
	/** The box the wedge is drawn in: the band above, over the notes it spans. */
	get rect(): Rect {
		const { top, bottom } = this.bounds;
		const [x1, x2] = this.span();
		return new Rect(Math.min(x1, x2), top, Math.abs(x2 - x1), bottom - top);
	}
	draw(): void {
		const ctx = this.context;
		if (!ctx) {
			return;
		}
		const { top, bottom } = this.bounds;
		const mid = (top + bottom) / 2;
		const [x1, x2] = this.span();
		const [pointX, mouthX] = this.crescendo ? [x1, x2] : [x2, x1];
		// A system-break continuation leaves the broken point end open at a partial spread
		// instead of closing to a vertex (and omits any niente circle from that broken end).
		const radius = this.niente && !this.openPoint ? HAIRPIN_NIENTE_RADIUS : 0;
		const run = Math.abs(mouthX - pointX);
		const circleX = pointX + (mouthX > pointX ? radius : -radius);
		const openHalf = this.openPoint
			? ((bottom - top) * HAIRPIN_BREAK_OPEN_RATIO) / 2
			: 0;
		const armY = (y: number) =>
			this.openPoint
				? mid + Math.sign(y - mid) * openHalf
				: mid + (y - mid) * (run ? radius / run : 0);
		const topArmEndY = armY(top);
		const bottomArmEndY = armY(bottom);
		this.paintedWedge = {
			topStart: { x: mouthX, y: top },
			topEnd: { x: circleX, y: topArmEndY },
			bottomStart: { x: circleX, y: bottomArmEndY },
			bottomEnd: { x: mouthX, y: bottom },
			...(this.lineWidth !== null ? { thickness: this.lineWidth } : {}),
			...(this.dash ? { dash: this.dash } : {}),
		};
		ctx.save();
		if (this.color) {
			ctx.setStrokeStyle(this.color);
			ctx.setFillStyle(this.color);
		}
		if (this.lineWidth !== null) {
			ctx.setLineWidth(this.lineWidth);
		}
		if (this.dash) {
			ctx.setLineDash(this.dash);
		}
		ctx.beginPath();
		ctx.moveTo(mouthX, top);
		ctx.lineTo(circleX, topArmEndY);
		if (radius || this.openPoint) {
			ctx.moveTo(circleX, bottomArmEndY);
		}
		ctx.lineTo(mouthX, bottom);
		ctx.stroke();
		ctx.restore();
		if (radius) {
			ctx.save();
			if (this.color) {
				ctx.setStrokeStyle(this.color);
				ctx.setFillStyle(this.color);
			}
			if (this.lineWidth !== null) {
				ctx.setLineWidth(this.lineWidth);
			}
			ctx.beginPath();
			ctx.arc(circleX, mid, radius, 0, Math.PI * 2, false);
			ctx.stroke();
			ctx.restore();
		}
	}
}
