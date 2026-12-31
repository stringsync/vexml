import type { Slur } from '@stringsync/mdom';
import type { Curve, CurveOptions, Stave, StaveNote } from 'vexflow/core';
import type { Appearance } from './appearance';
import { SLUR_GHOST_STEEPNESS } from './constants';
import {
	CrispCurve,
	CURVE_THICKNESS,
	type CurveReach,
	curveThickness,
	reachedX,
} from './crisp-curve';
import type { SlurConnector } from './curve-connectors';
import { HeadCurve } from './head-curve';
import type { SlurBow } from './slur-bow';
import type { SlurShape } from './slur-shape';

/* Draws a solved slur bow as a curve, to the document's slur widths. */
export class SlurCurveFactory {
	constructor(private readonly appearance: Appearance) {}

	create(bow: SlurBow, slur: SlurConnector, ends: SlurCurveEnds): SlurCurve {
		const { from: curveFrom, to: curveTo, openX, middle: mid } = ends;
		const { cpY, yShift, shoulder, width } = ends.shape;
		// vexflow offsets each control point from its OWN endpoint by the same cps.y, so
		// on a slur whose two ends sit at very different heights both points land the
		// same distance above their end, which is nowhere near the line between the
		// two. The far one ends up on the wrong side of its endpoint entirely and the
		// curve flicks up out of the note instead of settling onto it.
		//
		// Offset them from the CHORD (the straight line joining the two ends) instead,
		// each lifted `cpY` off it. vexflow puts the control points a quarter and three
		// quarters of the way along, so the chord there is a quarter of the drop either
		// side of the midpoint, hence the ±slant. What that draws is a parabola over
		// the chord: symmetric bow, both ends tangent to the chord, no hook. The apex
		// is unchanged at chord-midpoint + 0.75*cpY (the cubic's t=0.5 works out to
		// that), so the clearance SlurShape solved for still holds. Level endpoints
		// have no slant and reduce to the old symmetric cps exactly.
		const only = mid?.anchor ?? ((curveFrom ?? curveTo) as StaveNote);
		const position = bow.metric(curveFrom ?? only);
		const positionEnd = bow.metric(curveTo ?? only);
		const y0 = mid ? mid.y : bow.endpointY(curveFrom ?? only);
		const y1 = mid ? mid.y : bow.endpointY(curveTo ?? only);
		// vexflow puts the control points a quarter of the way in from each end;
		// a flattened bow (see SlurShape) moves them out to `shoulder`.
		const slant = (y1 - y0) * shoulder;
		const pull = (shoulder - 0.25) * width;
		// Lifted straight up or down, a control point over a slanted chord also slides
		// along it toward the end the bow hangs past, so the bow sags toward that end.
		// Leaning by the chord's slope keeps gentle slurs square off the chord; once
		// |dy| exceeds width (a steep compressed cross-staff slur), tan(theta) diverges
		// and flings control points into a circular loop, so switch to a unit-normal
		// offset clamped to half the horizontal span.
		const dy = y1 - y0;
		let lean = 0;
		if (width > 0 && !bow.outerBeam) {
			if (bow.crossStave && Math.abs(dy) > width) {
				const chordLen = Math.hypot(width, dy);
				const rawLean = (-bow.dir * dy * cpY) / chordLen;
				const maxLean = width * 0.5;
				lean = Math.max(-maxLean, Math.min(maxLean, rawLean));
			} else {
				lean = (-bow.dir * dy * cpY) / width;
			}
		}
		const middle = this.appearance.lineWidth('slur middle');
		const thickness =
			middle === null ? CURVE_THICKNESS : curveThickness(middle);
		const options: CurveOptions = {
			thickness,
			position,
			positionEnd,
			openingDirection: bow.bulgeUp ? 'down' : 'up',
			yShift,
			cps: [
				{ x: pull + lean, y: cpY + bow.dir * slant },
				{ x: -pull + lean, y: cpY - bow.dir * slant },
			],
		};
		const bezier =
			!mid && slur.bezier
				? {
						start: curveFrom ? slur.bezier.start : { x: null, y: null },
						end: curveTo ? slur.bezier.end : { x: null, y: null },
					}
				: undefined;
		// An end lifted off its marks, its tie, a nested inner slur, a tucked
		// cross-staff stem-tip anchor, or a stemless chord's outer notehead is pinned
		// at its own Y, which vexflow's Curve can't take (it reads the end off the
		// note's stem extents), so it draws as a HeadCurve too.
		const lifted = [curveFrom, curveTo].some(
			(n) =>
				n !== undefined &&
				(bow.markLift(n) > 0 ||
					bow.tieLift(n) > 0 ||
					bow.nestedLift(n) > 0 ||
					(bow.crossStave && bow.atStemTip(n)) ||
					(!n.hasStem() && bow.noteEndY(n) !== n.getStemExtents().baseY)),
		);
		// A body end runs to its notehead's centre on the side away from its stem,
		// or centres on the stem when the slur sits at the stem tip unless a tenuto
		// line sits between stem and slur, in which case it centres on the notehead
		// like the tenuto (Behind Bars p. 122). An end anchored at the notehead on
		// the stem side keeps vexflow's edge so the stem does not stand through it;
		// document control points keep their own edges.
		// A cross-staff slur too steep to read as a bow climbs beside the head it lands on
		// from the far stave, so running on to that head's centre would cut through it.
		const joinsStaves = bow.crossStave && !bow.ghost;
		const climbsPast = (note: StaveNote) =>
			joinsStaves &&
			width < Math.abs(dy) * SLUR_GHOST_STEEPNESS &&
			(note === curveTo ? dy : -dy) * bow.dir > 0;
		const reachOf = (note: StaveNote | undefined): CurveReach => {
			if (bow.isGrace || bezier || note === undefined) {
				return 'edge';
			}
			if (!bow.towardBulge(note)) {
				return climbsPast(note) ? 'edge' : 'head';
			}
			if (bow.atStemTip(note)) {
				return bow.hasTenuto(note) ? 'head' : 'stem';
			}
			// A slanted slur that bows out past its own end would cross the stem and flag
			// there from the tie edge, so it leaves on the outer side of them.
			if (joinsStaves && Math.abs(lean) > width * shoulder) {
				return note === curveFrom ? 'left' : 'right';
			}
			return 'edge';
		};
		const reach = {
			start: reachOf(curveFrom),
			end: reachOf(curveTo),
		};
		const curve =
			mid || bow.isGrace || lifted || bow.ghost
				? new HeadCurve({
						...options,
						from: mid ? mid.anchor : curveFrom,
						to: mid ? undefined : curveTo,
						fromY: y0,
						toY: y1,
						bezier,
						reach,
						squareWeight: true,
						openX,
						...(mid ? { openStartX: mid.xL, openEndX: mid.xR } : {}),
					})
				: new CrispCurve(curveFrom, curveTo, {
						...options,
						bezier,
						reach,
						squareWeight: true,
						openX,
					});
		curve.setTip(this.appearance.lineWidth('slur tip'));
		// Where the bow will actually reach. vexflow shifts both endpoints by
		// `yShift` and lands both control points at `depth`, so the cubic's midpoint
		// sits at mid(y0,y1) + dir*(yShift + 0.75*cpY): the arc's far side, plus the
		// stroke thickness it's drawn with. Reported so the draw pass can reserve the
		// room a bow needs over its stave instead of letting it print into the part
		// above's lyrics.
		const endTop = Math.min(y0, y1) + bow.dir * yShift;
		const endBottom = Math.max(y0, y1) + bow.dir * yShift;
		const apex = (y0 + y1) / 2 + bow.dir * (yShift + 0.75 * cpY + thickness);
		const stave = mid?.stave ?? only.checkStave();
		const firstX =
			(mid
				? mid.xL
				: ((curveFrom && reachedX(curveFrom, reach.start, -1)) ??
					curveFrom?.getTieRightX() ??
					openX ??
					stave.getTieStartX())) + curve.renderOptions.xShift;
		const lastX =
			(mid
				? mid.xR
				: ((curveTo && reachedX(curveTo, reach.end, 1)) ??
					curveTo?.getTieLeftX() ??
					openX ??
					stave.getTieEndX())) - curve.renderOptions.xShift;
		const spacing = (lastX - firstX) / 4;
		const xCp1 =
			firstX +
			(bezier && bezier.start.x !== null
				? bezier.start.x
				: spacing + pull + lean);
		const xCp2 =
			lastX +
			(bezier && bezier.end.x !== null ? bezier.end.x : -spacing - pull + lean);
		const controlXs = bezier ? [xCp1, xCp2] : [];
		const controlYs = bezier
			? [
					y0 +
						bow.dir * yShift +
						(bezier.start.y === null ? bow.dir * cpY + slant : -bezier.start.y),
					y1 +
						bow.dir * yShift +
						(bezier.end.y === null ? bow.dir * cpY - slant : -bezier.end.y),
				]
			: [];
		// A dashed/dotted slur is a single stroked bezier, not the filled lens a
		// solid one is: vexflow's renderCurve already skips the fill and the
		// second (thickness) pass when the element carries a lineDash. The
		// draw pass calls drawWithStyle, which puts the dash on the context.
		// vexflow's ElementStyle spells a dash array space-separated.
		if (slur.dash || slur.color) {
			curve.setStyle({
				...(slur.dash ? { lineDash: slur.dash.join(' ') } : {}),
				...(slur.color
					? { fillStyle: slur.color, strokeStyle: slur.color }
					: {}),
			});
		}
		// A half-curve (one end wrapped onto another system) bows out to the edge of
		// the stave it does have; a middle continuation segment sits on its intermediate stave.
		const curveStave = mid?.stave ?? (curveFrom ?? curveTo)?.getStave();
		const curveLeft = mid
			? mid.xL
			: Math.min(
					curveFrom?.getAbsoluteX() ?? openX ?? curveStave?.getTieStartX() ?? 0,
					firstX,
					...controlXs,
				);
		const curveRight = mid
			? mid.xR
			: Math.max(
					curveTo?.getAbsoluteX() ?? openX ?? curveStave?.getTieEndX() ?? 0,
					lastX,
					...controlXs,
				);
		const yStart = y0 + bow.dir * yShift;
		const yEnd = y1 + bow.dir * yShift;
		const yCp1 =
			yStart +
			(bezier && bezier.start.y !== null
				? -bezier.start.y
				: bow.dir * cpY + slant);
		const yCp2 =
			yEnd +
			(bezier && bezier.end.y !== null ? -bezier.end.y : bow.dir * cpY - slant);
		const spanX = curveRight - curveLeft;
		const outerYAt = (x: number): number => {
			const t =
				spanX > 0 ? Math.max(0, Math.min(1, (x - curveLeft) / spanX)) : 0.5;
			const u = 1 - t;
			const y =
				u * u * u * yStart +
				3 * u * u * t * yCp1 +
				3 * u * t * t * yCp2 +
				t * t * t * yEnd;
			return y + bow.dir * thickness;
		};
		const curveSlices = () => {
			const steps = 12;
			const slices: { x: number; y: number; w: number; h: number }[] = [];
			const evalAt = (t: number) => {
				const u = 1 - t;
				return {
					x:
						u * u * u * firstX +
						3 * u * u * t * xCp1 +
						3 * u * t * t * xCp2 +
						t * t * t * lastX,
					y:
						u * u * u * yStart +
						3 * u * u * t * yCp1 +
						3 * u * t * t * yCp2 +
						t * t * t * yEnd,
				};
			};
			let prev = evalAt(0);
			for (let i = 1; i <= steps; i++) {
				const next = evalAt(i / steps);
				const left = Math.min(prev.x, next.x);
				const right = Math.max(prev.x, next.x);
				const top = Math.min(prev.y, next.y) - thickness;
				const bottom = Math.max(prev.y, next.y) + thickness;
				slices.push({
					x: left,
					y: top,
					w: Math.max(1, right - left),
					h: Math.max(1, bottom - top),
				});
				prev = next;
			}
			return slices;
		};
		const endStave = curveTo?.getStave();
		return {
			curve,
			anchor: only,
			stave: curveStave,
			...(endStave && endStave !== curveStave ? { endStave } : {}),
			top: Math.min(endTop, apex, ...controlYs.map((y) => y - thickness)),
			bottom: Math.max(endBottom, apex, ...controlYs.map((y) => y + thickness)),
			left: curveLeft,
			right: curveRight,
			crossStave: bow.crossStave && !bow.ghost,
			bulgeUp: bow.bulgeUp,
			outerYAt,
			curveSlices,
			...(slur.source ? { source: slur.source } : {}),
		};
	}
}

/*
 * A built slur, with the vertical extent it will be drawn at. A slur is not movable: it's
 * pinned to its two noteheads, so the only way it can stop printing through a neighbouring
 * part's lyrics is for the draw pass to reserve the room its bow needs (it feeds this to
 * recordStaveSpill).
 */
export type SlurCurve = {
	curve: Curve;
	/* One of the slur's endpoint notes, for voice attribution at paint time. */
	anchor?: StaveNote;
	/* The stave the bow is drawn over; absent only if an endpoint lost its stave. */
	stave: Stave | undefined;
	/* The stop note's stave when different from `stave` (a cross-staff slur). */
	endStave?: Stave;
	top: number;
	bottom: number;
	left: number;
	right: number;
	/* Whether the bow joins two staves of the same system. Such a curve LIVES in the gap
	 * between them, so it doesn't report spill: it would ask the gap to widen to hold a
	 * curve whose height that same gap sets, and the two would chase each other. It takes
	 * whatever room the notes leave. */
	crossStave: boolean;
	/* Whether the slur bows above its notes (true) or below them (false). */
	bulgeUp: boolean;
	/* Underlying mdom <slur> element when this arc came from a <slur> rather than a tab technique. */
	source?: Slur;
	/** Outer edge y of the slur's cubic bezier at horizontal coordinate `x`. */
	outerYAt?: (x: number) => number;
	/** Tight bounding boxes sampled along the cubic bezier for fine collision checks. */
	curveSlices?: () => { x: number; y: number; w: number; h: number }[];
};

/* The ends one curve of a slur is drawn between, and the shape solved for it. */
export type SlurCurveEnds = {
	from: StaveNote | undefined;
	to: StaveNote | undefined;
	openX: number | undefined;
	/** Geometry for a both-ends-open middle continuation segment on an intermediate system. */
	middle?: {
		stave: Stave;
		anchor: StaveNote;
		xL: number;
		xR: number;
		y: number;
	};
	shape: SlurShape;
};
