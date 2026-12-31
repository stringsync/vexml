import type { Rect } from 'core/geometry';

/** Where the control points sit along the tie, as a fraction of its length from each end. */
export const TIE_SHOULDER = 0.24;
/* White space between a tie and a mid-measure clef or key signature it bows past. */
const TIE_SIGNATURE_CLEARANCE = 0.25;
/* The most a tie's control points lift, and its ends stand further off their heads, to clear
 * a signature (staff spaces). Past these it reads as a slur, so it keeps its usual arc. */
const TIE_MAX_SIGNATURE_LIFT = 2.5;
const TIE_MAX_SIGNATURE_SHIFT = 1;
/* How finely a tie's curve is sampled against a signature's box. */
const TIE_SAMPLES = 48;

/** How far (px) a tie's control points lift and its ends stand off to pass an obstacle. */
export type TieClearance = { readonly lift: number; readonly shift: number };

/** The clearance of a tie with nothing in its way. */
export const NO_CLEARANCE: TieClearance = { lift: 0, shift: 0 };

/** The clearance that satisfies both `a` and `b`. */
export function widerClearance(a: TieClearance, b: TieClearance): TieClearance {
	return {
		lift: Math.max(a.lift, b.lift),
		shift: Math.max(a.shift, b.shift),
	};
}

/** A fitted tie's ends, how far its two edges' control points lift off them, and half its
 * width at the tips and the middle (px). */
export type FittedArc = {
	firstX: number;
	lastX: number;
	firstY: number;
	lastY: number;
	nearLift: number;
	farLift: number;
	rise: number;
	tip: number;
	middle: number;
	space: number;
};

/**
 * What `arc` needs to clear `boxes`, or null past what still reads as a tie.
 *
 * Deepen the arc first, which leaves its ends at the noteheads, and move the ends out only
 * for what the deepest arc can't reach: a box right beside a note. A box the arc passes
 * inside of asks for nothing, but may be reached once another has moved the arc, so look
 * again until it settles.
 */
export function arcClearance(
	arc: FittedArc,
	dir: number,
	boxes: readonly Rect[],
): TieClearance | null {
	const maxLift = TIE_MAX_SIGNATURE_LIFT * arc.space;
	const pad = TIE_SIGNATURE_CLEARANCE * arc.space;
	const natural = sampleArc(arc, dir, NO_CLEARANCE);
	const gaps = new Map<Rect, { gap: number; weight: number }[]>();
	let clearance = NO_CLEARANCE;
	for (let pass = 0; pass <= boxes.length; pass++) {
		const points = sampleArc(arc, dir, clearance);
		const met = boxes.filter(
			(box) =>
				!gaps.has(box) &&
				points.some(
					({ x, nearY, farY }) =>
						x >= box.x - pad &&
						x <= box.x + box.w + pad &&
						Math.min(nearY, farY) < box.y + box.h + pad &&
						Math.max(nearY, farY) > box.y - pad,
				),
		);
		if (met.length === 0) {
			return clearance;
		}
		for (const box of met) {
			const edge = dir > 0 ? box.y + box.h + pad : box.y - pad;
			gaps.set(
				box,
				natural
					.filter(({ x }) => x >= box.x - pad && x <= box.x + box.w + pad)
					.map(({ nearY, weight }) => ({
						gap: dir * (edge - nearY),
						weight,
					})),
			);
		}
		const all = [...gaps.values()].flat();
		const shift = Math.max(
			0,
			...all.map(({ gap, weight }) => gap - weight * maxLift),
		);
		if (shift > TIE_MAX_SIGNATURE_SHIFT * arc.space) {
			return null;
		}
		const lift = Math.max(
			0,
			...all.map(({ gap, weight }) =>
				gap > shift && weight > 0 ? (gap - shift) / weight : 0,
			),
		);
		clearance = { lift, shift };
	}
	return clearance;
}

/** Points along both edges of an arc changed by a clearance; `weight` is how far 1 px of
 * lift moves the curve there. */
export function sampleArc(
	arc: FittedArc,
	dir: number,
	{ lift, shift }: TieClearance,
): { x: number; nearY: number; farY: number; weight: number }[] {
	const { firstX, lastX, firstY, lastY, tip } = arc;
	return Array.from({ length: TIE_SAMPLES + 1 }, (_, i) => {
		const t = i / TIE_SAMPLES;
		const u = 1 - t;
		const weight = 3 * t * u;
		const along = weight * (u * TIE_SHOULDER + t * (1 - TIE_SHOULDER)) + t ** 3;
		const base =
			firstY + (lastY - firstY) * (t ** 3 + 3 * t * t * u) + dir * shift;
		return {
			x: firstX + (lastX - firstX) * along,
			nearY: base + dir * (weight * (arc.nearLift + lift) - tip),
			farY: base + dir * (weight * (arc.farLift + lift) + tip),
			weight,
		};
	});
}
