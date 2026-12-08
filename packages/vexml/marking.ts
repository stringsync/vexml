import type { MElement } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	PILL_HALO_PAD_X,
	PILL_HALO_PAD_Y,
	PILL_HALO_RADIUS,
	SLUR_HIT_TOLERANCE,
	WEDGE_HIT_TOLERANCE,
} from './constants';
import type { Decorations, HaloShape } from './decoration';
import { Element, type Highlightable } from './element';
import type { NoteGlyph } from './geometry-collector';
import type { Measure } from './measure';
import { Toggle } from './toggle';
import type { Viewport } from './viewport';

/*
 * A hit-testable, highlightable non-note score marking: dynamics, tempos, clefs, key signatures,
 * time signatures, fermatas, slurs, hairpins, text directions, rehearsals, chord symbols, lyrics,
 * fingerings, segno/coda, bar numbers, multi-bar rests, and barres. Box markings use a compact
 * rounded-pill halo; slurs and hairpins use geometry-proximity hit testing (so their bounding box
 * never swallows clicks on notes underneath) and stroked curve/V-wedge halos.
 */
export class Marking extends Element implements Highlightable {
	readonly type = 'marking';
	readonly color: Toggle;
	readonly halo: Toggle;
	private readonly kind: MarkingKind;
	private readonly measure: Measure;
	private readonly staff: number;
	private readonly source: MElement | null;
	private readonly curve: MarkingCurve | null;
	private readonly wedge: MarkingWedge | null;
	private readonly glyph: NoteGlyph | null;

	constructor(rect: Rect, viewport: Viewport, opts: MarkingOptions) {
		super(rect, viewport);
		this.kind = opts.kind;
		this.measure = opts.measure;
		this.staff = opts.staff;
		this.source = opts.source;
		this.curve = opts.curve ?? null;
		this.wedge = opts.wedge ?? null;
		this.glyph = opts.glyph ?? null;
		this.color = new Toggle(this, opts.decorations.color);
		this.halo = new Toggle(this, opts.decorations.halo);
	}

	getKind(): MarkingKind {
		return this.kind;
	}

	getMeasure(): Measure {
		return this.measure;
	}

	getStaff(): number {
		return this.staff;
	}

	/** The painted cubic Bezier centerline for a slur marking; null for other markings. */
	getCurve(): MarkingCurve | null {
		return this.curve;
	}

	/** The painted V-wedge arms for a hairpin marking; null for other markings. */
	getWedge(): MarkingWedge | null {
		return this.wedge;
	}

	/** Whether drawColor can re-stamp the marking's exact ink (a slur curve, hairpin wedge, or captured glyph). */
	hasInkStamp(): boolean {
		return this.curve !== null || this.wedge !== null || this.glyph !== null;
	}

	/** Single captured glyph for paint-time recoloring; null for curves, wedges, and multi-glyph boxes. */
	override getColorGlyphs(): readonly NoteGlyph[] | null {
		if (this.curve || this.wedge || !this.glyph) {
			return null;
		}
		return [this.glyph];
	}

	getSources(): readonly MElement[] {
		return this.source ? [this.source] : [];
	}

	override containsPoint(point: { x: number; y: number }): boolean {
		if (this.curve) {
			return distanceToCubicCurve(point, this.curve) <= SLUR_HIT_TOLERANCE;
		}
		if (this.wedge) {
			return distanceToWedge(point, this.wedge) <= WEDGE_HIT_TOLERANCE;
		}
		return true;
	}

	override hitRect(): Rect {
		if (this.curve) {
			return curveBounds(this.curve, SLUR_HIT_TOLERANCE);
		}
		if (this.wedge) {
			return wedgeBounds(this.wedge, WEDGE_HIT_TOLERANCE);
		}
		return this.rect;
	}

	override getHaloShape(): HaloShape {
		if (this.curve) {
			return { kind: 'curve', curve: this.curve };
		}
		if (this.wedge) {
			return { kind: 'wedge', wedge: this.wedge };
		}
		return {
			kind: 'pill',
			padX: PILL_HALO_PAD_X,
			padY: PILL_HALO_PAD_Y,
			radius: PILL_HALO_RADIUS,
		};
	}

	override drawColor(ctx: CanvasRenderingContext2D, color: string): void {
		if (this.curve) {
			const { p0, cp1, cp2, p1, thickness, dash } = this.curve;
			ctx.save();
			ctx.strokeStyle = color;
			ctx.lineWidth = Math.max(2, thickness);
			ctx.lineCap = 'round';
			ctx.lineJoin = 'round';
			if (dash) {
				ctx.setLineDash([...dash]);
			}
			ctx.beginPath();
			ctx.moveTo(p0.x, p0.y);
			ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, p1.x, p1.y);
			ctx.stroke();
			ctx.restore();
			return;
		}
		if (this.wedge) {
			const { topStart, topEnd, bottomStart, bottomEnd, thickness, dash } =
				this.wedge;
			ctx.save();
			ctx.strokeStyle = color;
			ctx.lineWidth = Math.max(1.5, thickness ?? 1.5);
			ctx.lineCap = 'round';
			ctx.lineJoin = 'round';
			if (dash) {
				ctx.setLineDash([...dash]);
			}
			ctx.beginPath();
			ctx.moveTo(topStart.x, topStart.y);
			ctx.lineTo(topEnd.x, topEnd.y);
			ctx.moveTo(bottomStart.x, bottomStart.y);
			ctx.lineTo(bottomEnd.x, bottomEnd.y);
			ctx.stroke();
			ctx.restore();
			return;
		}
		if (this.glyph) {
			this.stampGlyph(ctx, this.glyph, color);
			return;
		}
		// Multi-glyph VexFlow markings (clefs, key/time signatures, metronome tempos) carry no
		// single glyph stamp; paint a soft rounded tint over the box so .color still reads cleanly.
		const r = this.rect;
		const radius = Math.min(PILL_HALO_RADIUS, r.w / 2, r.h / 2);
		ctx.save();
		ctx.fillStyle = color;
		ctx.globalAlpha = 0.22;
		ctx.beginPath();
		ctx.roundRect(r.x, r.y, r.w, r.h, radius);
		ctx.fill();
		ctx.restore();
	}
}

/** Non-note score marking kinds indexed for hit testing, highlighting, and editing. */
export type MarkingKind =
	| 'dynamic'
	| 'tempo'
	| 'clef'
	| 'key-signature'
	| 'time-signature'
	| 'fermata'
	| 'slur'
	| 'text'
	| 'hairpin'
	| 'rehearsal'
	| 'chord'
	| 'lyric'
	| 'fingering'
	| 'segno'
	| 'coda'
	| 'bar-number'
	| 'multi-bar-rest'
	| 'barre';

export interface MarkingPoint {
	readonly x: number;
	readonly y: number;
}

/** A slur's painted cubic Bezier centerline in score space, used for curve hit testing and halos. */
export interface MarkingCurve {
	readonly p0: MarkingPoint;
	readonly cp1: MarkingPoint;
	readonly cp2: MarkingPoint;
	readonly p1: MarkingPoint;
	/** Midpoint stroke/lens thickness in score px. */
	readonly thickness: number;
	/** Dash pattern when `<slur line-type="dashed|dotted">`; null for a solid slur. */
	readonly dash: readonly number[] | null;
}

export interface MarkingOptions {
	readonly kind: MarkingKind;
	readonly measure: Measure;
	/** 1-based staff number within its part. */
	readonly staff: number;
	/** Underlying mdom element (`Direction`, `Clef`, `Key`, `Time`, `Slur`, `<fermata>`), or null for snapshots. */
	readonly source: MElement | null;
	readonly decorations: Decorations;
	/** Painted Bezier centerline for slurs; null for other markings. */
	readonly curve?: MarkingCurve | null;
	/** Painted V-wedge arms for hairpins; null for other markings. */
	readonly wedge?: MarkingWedge | null;
	/** Single-glyph stamp for recoloring text/dynamic/fermata/lyric/fingering markings; null for multi-glyph markings. */
	readonly glyph?: NoteGlyph | null;
}

/* Number of linear segments used to approximate a cubic Bezier for proximity hit testing. */
const CURVE_SAMPLES = 16;

/** Shift a curve's control points into score space. */
export function translateCurve(
	curve: MarkingCurve,
	dx: number,
	dy: number,
): MarkingCurve {
	return {
		p0: { x: curve.p0.x + dx, y: curve.p0.y + dy },
		cp1: { x: curve.cp1.x + dx, y: curve.cp1.y + dy },
		cp2: { x: curve.cp2.x + dx, y: curve.cp2.y + dy },
		p1: { x: curve.p1.x + dx, y: curve.p1.y + dy },
		thickness: curve.thickness,
		dash: curve.dash,
	};
}

/** A hairpin's two painted arm segments in score space, used for V-wedge hit testing and halos. */
export interface MarkingWedge {
	readonly topStart: MarkingPoint;
	readonly topEnd: MarkingPoint;
	readonly bottomStart: MarkingPoint;
	readonly bottomEnd: MarkingPoint;
	/** Stroke width in score px when overridden by document appearance. */
	readonly thickness?: number;
	/** Dash pattern when `<wedge line-type="dashed|dotted">`; null/undefined for solid. */
	readonly dash?: readonly number[] | null;
}

/** Shift a wedge's arm endpoints into score space. */
export function translateWedge(
	wedge: MarkingWedge,
	dx: number,
	dy: number,
): MarkingWedge {
	return {
		topStart: { x: wedge.topStart.x + dx, y: wedge.topStart.y + dy },
		topEnd: { x: wedge.topEnd.x + dx, y: wedge.topEnd.y + dy },
		bottomStart: { x: wedge.bottomStart.x + dx, y: wedge.bottomStart.y + dy },
		bottomEnd: { x: wedge.bottomEnd.x + dx, y: wedge.bottomEnd.y + dy },
		...(wedge.thickness !== undefined ? { thickness: wedge.thickness } : {}),
		...(wedge.dash !== undefined ? { dash: wedge.dash } : {}),
	};
}

/** Minimum Euclidean distance from `point` to either arm segment of a V-wedge. */
export function distanceToWedge(
	point: { x: number; y: number },
	wedge: MarkingWedge,
): number {
	const topSq = pointToSegmentDistSq(point, wedge.topStart, wedge.topEnd);
	const bottomSq = pointToSegmentDistSq(
		point,
		wedge.bottomStart,
		wedge.bottomEnd,
	);
	return Math.sqrt(Math.min(topSq, bottomSq));
}

/** Tight bounding box of a V-wedge's two arms, padded by `pad` on every side. */
export function wedgeBounds(wedge: MarkingWedge, pad = 0): Rect {
	const xs = [
		wedge.topStart.x,
		wedge.topEnd.x,
		wedge.bottomStart.x,
		wedge.bottomEnd.x,
	];
	const ys = [
		wedge.topStart.y,
		wedge.topEnd.y,
		wedge.bottomStart.y,
		wedge.bottomEnd.y,
	];
	const minX = Math.min(...xs);
	const maxX = Math.max(...xs);
	const minY = Math.min(...ys);
	const maxY = Math.max(...ys);
	return new Rect(
		minX - pad,
		minY - pad,
		Math.max(1, maxX - minX + 2 * pad),
		Math.max(1, maxY - minY + 2 * pad),
	);
}

/** Tight bounding box of a cubic Bezier curve, padded by `pad` on every side. */
export function curveBounds(curve: MarkingCurve, pad = 0): Rect {
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (let i = 0; i <= CURVE_SAMPLES; i++) {
		const pt = evalCubic(curve, i / CURVE_SAMPLES);
		if (pt.x < minX) {
			minX = pt.x;
		}
		if (pt.y < minY) {
			minY = pt.y;
		}
		if (pt.x > maxX) {
			maxX = pt.x;
		}
		if (pt.y > maxY) {
			maxY = pt.y;
		}
	}
	const margin = pad + curve.thickness / 2;
	return new Rect(
		minX - margin,
		minY - margin,
		Math.max(1, maxX - minX + 2 * margin),
		Math.max(1, maxY - minY + 2 * margin),
	);
}

/** Minimum Euclidean distance from `point` to the sampled cubic Bezier polyline. */
export function distanceToCubicCurve(
	point: { x: number; y: number },
	curve: MarkingCurve,
): number {
	let prev = curve.p0;
	let bestSq = Number.POSITIVE_INFINITY;
	for (let i = 1; i <= CURVE_SAMPLES; i++) {
		const next = evalCubic(curve, i / CURVE_SAMPLES);
		const dSq = pointToSegmentDistSq(point, prev, next);
		if (dSq < bestSq) {
			bestSq = dSq;
		}
		prev = next;
	}
	return Math.sqrt(bestSq);
}

function evalCubic(curve: MarkingCurve, t: number): MarkingPoint {
	const u = 1 - t;
	const uu = u * u;
	const tt = t * t;
	const uuu = uu * u;
	const ttt = tt * t;
	return {
		x:
			uuu * curve.p0.x +
			3 * uu * t * curve.cp1.x +
			3 * u * tt * curve.cp2.x +
			ttt * curve.p1.x,
		y:
			uuu * curve.p0.y +
			3 * uu * t * curve.cp1.y +
			3 * u * tt * curve.cp2.y +
			ttt * curve.p1.y,
	};
}

function pointToSegmentDistSq(
	p: { x: number; y: number },
	a: MarkingPoint,
	b: MarkingPoint,
): number {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const lenSq = dx * dx + dy * dy;
	if (lenSq === 0) {
		return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
	}
	const t = Math.max(
		0,
		Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
	);
	const projX = a.x + t * dx;
	const projY = a.y + t * dy;
	return (p.x - projX) ** 2 + (p.y - projY) ** 2;
}
