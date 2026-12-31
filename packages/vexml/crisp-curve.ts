import {
	Curve,
	type CurveOptions,
	StaveNote,
	type Note as VexNote,
} from 'vexflow/core';
import type { MarkingCurve } from './marking';
import type { DocumentBezier } from './score-reader';

/* The offset of the second bezier pass that gives a solid curve its weight, so the ink is
 * 2.2 px deep at the arc's midpoint (see LENS_DEPTH). */
export const CURVE_THICKNESS = 2.93;

/* How wide a solid curve is at its ends, in px. The ends are blunt, not points, so the weight
 * holds along the curve: it thins by under half from the middle to the tips. */
export const CURVE_TIP = 1.25;

/* How far past its notehead's centre a slur's end reaches, in px. */
const HEAD_REACH = 0.7;

/* How far past a stem's centre a stem-end slur reaches, in px, so the tapered
 * tip visually centres over the stem rather than stopping short of it. */
const STEM_REACH = 2;

/* How far clear of a stem a slur's end keeps when it leaves beside that stem, in px. */
const STEM_SIDE_GAP = 4;

/** Where one end of a curve lands horizontally on its note; `left` and `right` keep it on that side of the stem. */
export type CurveReach = 'edge' | 'head' | 'stem' | 'left' | 'right';

/* The thickness that makes a solid curve's lens `middle` px deep at its midpoint. */
export function curveThickness(middle: number): number {
	return middle / LENS_DEPTH;
}

/* How deep the filled lens is at its midpoint, as a fraction of the thickness. */
const LENS_DEPTH = 0.75;

/*
 * A curve painted once instead of twice. vexflow strokes the outline of the lens shape AND
 * then fills it (curve.ts renderCurve). Canvas composites the two passes independently, so
 * along every edge the antialiased stroke and the antialiased fill each contribute partial
 * coverage that never adds up to solid: the arc reads soft, with a lighter seam running
 * inside it. Filling alone gives a crisp edge, at CURVE_THICKNESS, which is raised to make
 * up for the stroke that no longer widens the shape. Every curve vexml draws goes through
 * this, so slurs and tab arcs stay the same weight, unless the caller passes a thickness of its
 * own (a document's `<line-width type="slur middle">`, see curveThickness).
 */
export class CrispCurve extends Curve {
	/* How wide the lens is at its ends (`<line-width type="slur tip">`); null takes CURVE_TIP,
	 * or the lens's own depth when a document's middle is thinner than that. */
	private tip: number | null = null;
	private paintedCurve: MarkingCurve | null = null;

	private readonly bezier: DocumentBezier | null;
	private readonly reach: { start: CurveReach; end: CurveReach };
	private readonly openStartX: number | null;
	private readonly openEndX: number | null;
	private readonly squareWeight: boolean;
	constructor(
		from: VexNote | undefined,
		to: VexNote | undefined,
		opts: CurveOptions & {
			bezier?: DocumentBezier | null;
			/** Where each end lands horizontally: vexflow's tie edge, the notehead centre, the stem centre, or beside the stem. */
			reach?: { start: CurveReach; end: CurveReach };
			/** Where a missing end lands, when it is not its stave's own edge: the system's. */
			openX?: number;
			/** Explicit left X for an open start end (including both-ends-open continuation arcs). */
			openStartX?: number;
			/** Explicit right X for an open stop end (including both-ends-open continuation arcs). */
			openEndX?: number;
			/** Lay the weight square to the line joining the ends rather than straight up and down, so a steep curve keeps it. */
			squareWeight?: boolean;
		},
	) {
		super(from, to, { ...opts, thickness: opts.thickness ?? CURVE_THICKNESS });
		this.openStartX =
			opts.openStartX ??
			(!from && opts.openX !== undefined ? opts.openX : null);
		this.openEndX =
			opts.openEndX ?? (!to && opts.openX !== undefined ? opts.openX : null);
		this.bezier = opts.bezier ?? null;
		this.squareWeight = opts.squareWeight ?? false;
		this.reach = opts.reach ?? { start: 'edge', end: 'edge' };
	}

	setTip(tip: number | null): this {
		this.tip = tip;
		return this;
	}

	/** The cubic Bezier centerline last painted by this curve, in scratch canvas space. */
	getPaintedCurve(): MarkingCurve | null {
		return this.paintedCurve;
	}

	override renderCurve(params: {
		firstX: number;
		lastX: number;
		firstY: number;
		lastY: number;
		direction: number;
	}): void {
		const reached = this.reachedEnds(params);
		const original = this.renderOptions.cps;
		const bezier = this.bezier;
		if (bezier) {
			const spacing =
				(params.lastX - params.firstX - 2 * this.renderOptions.xShift) / 4;
			this.renderOptions.cps = original.map((point, i) => {
				const offset = i === 0 ? bezier.start : bezier.end;
				let resolvedX = offset.x;
				if (
					resolvedX === null &&
					offset.offsetFraction !== null &&
					offset.offsetFraction !== undefined
				) {
					const note = i === 0 ? this.from : this.to;
					const stave = note?.getStave();
					const width = stave ? stave.getNoteEndX() - stave.getNoteStartX() : 0;
					if (width > 0) {
						resolvedX = offset.offsetFraction * width;
					}
				}
				return {
					x:
						resolvedX === null
							? point.x
							: resolvedX + (i === 0 ? -spacing : spacing),
					y: offset.y === null ? point.y : -offset.y / params.direction,
				};
			});
		}
		try {
			this.paintCurve(reached);
		} finally {
			this.renderOptions.cps = original;
		}
	}

	private reachedEnds<T extends { firstX: number; lastX: number }>(
		params: T,
	): T {
		const endX = (
			note: VexNote | undefined,
			reach: CurveReach,
			sign: -1 | 1,
		): number | null => {
			return note instanceof StaveNote ? reachedX(note, reach, sign) : null;
		};
		const first =
			this.openStartX ?? endX(this.from, this.reach.start, -1) ?? params.firstX;
		const last =
			this.openEndX ?? endX(this.to, this.reach.end, 1) ?? params.lastX;
		return {
			...params,
			firstX: first,
			lastX: last,
		};
	}

	private paintCurve(params: {
		firstX: number;
		lastX: number;
		firstY: number;
		lastY: number;
		direction: number;
	}): void {
		const options = this.renderOptions;
		const dir = params.direction;
		const yShift = options.yShift * dir;
		const firstX = params.firstX + options.xShift;
		const firstY = params.firstY + yShift;
		const lastX = params.lastX - options.xShift;
		const lastY = params.lastY + yShift;
		const [cp0 = { x: 0, y: 0 }, cp1 = { x: 0, y: 0 }] = options.cps;
		const spacing = (lastX - firstX) / (options.cps.length + 2);
		const rawDash = this.getStyle()?.lineDash;
		const dash = rawDash
			? rawDash
					.split(/\s+/)
					.map(Number)
					.filter((n) => Number.isFinite(n) && n > 0)
			: null;
		const tip = this.tip ?? Math.min(CURVE_TIP, options.thickness * LENS_DEPTH);
		const midOffset = dash ? 0 : (options.thickness * LENS_DEPTH) / 2;
		const tipOffset = dash ? 0 : tip / 2;
		const axis = this.weightAxis(lastX - firstX, lastY - firstY, dir);
		this.paintedCurve = {
			p0: { x: firstX + tipOffset * axis.x, y: firstY + tipOffset * axis.y },
			cp1: {
				x: firstX + spacing + cp0.x + midOffset * axis.x,
				y: firstY + cp0.y * dir + midOffset * axis.y,
			},
			cp2: {
				x: lastX - spacing + cp1.x + midOffset * axis.x,
				y: lastY + cp1.y * dir + midOffset * axis.y,
			},
			p1: { x: lastX + tipOffset * axis.x, y: lastY + tipOffset * axis.y },
			thickness: dash ? 1.5 : options.thickness * LENS_DEPTH,
			dash: dash && dash.length > 0 ? dash : null,
		};
		// A dashed curve is a single stroked bezier with no fill (vexflow skips both the
		// second pass and the fill), so there's no seam to fix and no ink without the stroke.
		if (rawDash) {
			super.renderCurve(params);
			return;
		}
		this.renderTipped(params, tip);
	}

	/* The unit direction the lens's weight is laid in: down the page or up it, or square to the chord. */
	private weightAxis(dx: number, dy: number, dir: number) {
		const length = Math.hypot(dx, dy);
		return this.squareWeight && length > 0
			? { x: (-dir * dy) / length, y: (dir * dx) / length }
			: { x: 0, y: dir };
	}

	/*
	 * A lens with its ends cut square, `tip` px across: the far bow starts and ends
	 * that far out from the near one instead of at the note. The far bow's control points come
	 * in by a third of the tip, which a cubic weighs three quarters at its middle, so the
	 * lens stays as deep there as its thickness says.
	 */
	private renderTipped(
		params: {
			firstX: number;
			lastX: number;
			firstY: number;
			lastY: number;
			direction: number;
		},
		tip: number,
	): void {
		const ctx = this.checkContext();
		const options = this.renderOptions;
		const dir = params.direction;
		const yShift = options.yShift * dir;
		const firstX = params.firstX + options.xShift;
		const firstY = params.firstY + yShift;
		const lastX = params.lastX - options.xShift;
		const lastY = params.lastY + yShift;
		const [cp0 = { x: 0, y: 0 }, cp1 = { x: 0, y: 0 }] = options.cps;
		const spacing = (lastX - firstX) / (options.cps.length + 2);
		const far = options.thickness - tip / 3;
		const square = this.weightAxis(lastX - firstX, lastY - firstY, dir);
		ctx.beginPath();
		ctx.moveTo(firstX, firstY);
		ctx.bezierCurveTo(
			firstX + spacing + cp0.x,
			firstY + cp0.y * dir,
			lastX - spacing + cp1.x,
			lastY + cp1.y * dir,
			lastX,
			lastY,
		);
		ctx.lineTo(lastX + tip * square.x, lastY + tip * square.y);
		ctx.bezierCurveTo(
			lastX - spacing + cp1.x + far * square.x,
			lastY + cp1.y * dir + far * square.y,
			firstX + spacing + cp0.x + far * square.x,
			firstY + cp0.y * dir + far * square.y,
			firstX + tip * square.x,
			firstY + tip * square.y,
		);
		ctx.closePath();
		ctx.fill();
	}
}

/** The X a curve's end lands at on `note`; `sign` is the way it runs past a centre. Null leaves it at the tie edge. */
export function reachedX(
	note: StaveNote,
	reach: CurveReach,
	sign: -1 | 1,
): number | null {
	if (reach === 'edge') {
		return null;
	}
	const centre = note.getNoteHeadBeginX() + note.getGlyphWidth() / 2;
	switch (reach) {
		case 'stem':
			return note.getStemX() + sign * STEM_REACH;
		case 'left':
			return Math.min(centre, note.getStemX() - STEM_SIDE_GAP);
		case 'right':
			return Math.max(centre, note.getStemX() + STEM_SIDE_GAP);
		case 'head':
			return centre + sign * HEAD_REACH;
	}
}
