import type { StaveNote } from 'vexflow/core';
import {
	SLUR_ACCIDENTAL_GAP,
	SLUR_BOW_ASPECT,
	SLUR_BOW_FLAT_WIDTH,
	SLUR_BOW_GROWTH,
	SLUR_BOW_MAX,
	SLUR_BOW_MIN,
	SLUR_END_ZONE,
	SLUR_FERMATA_GAP,
	SLUR_FINGERING_GAP,
	SLUR_FLAG_GAP,
	SLUR_GHOST_OVERLAP,
	SLUR_GRACE_CP_Y,
	SLUR_GRACE_MARGIN,
	SLUR_MARGIN,
	SLUR_MAX_ASPECT,
	SLUR_MAX_CP_Y,
	SLUR_MIN_SHOULDER,
	SLUR_NOTEHEAD_GAP,
	SLUR_SHOULDER,
} from './constants';
import type { SlurBow } from './slur-bow';

/* Where the two ends of a curve are drawn: xL/yL to xR/yR. */
export type SlurChord = { xL: number; xR: number; yL: number; yR: number };

/* An extra point (such as a sample along a nested inner slur) that the bow must clear. */
export type SlurObstaclePoint = {
	x: number;
	y: number;
	gap: number;
	/** Bypass the aspect ceiling (`reach`), e.g. for a tuplet numeral near a compact slur's end. */
	exempt?: boolean;
};

// How the curve clears every note it passes over, given where its two ends are
// drawn (its chord). Two independent knobs, and which one does the work
// matters:
//
//   - `cpY` inflates the bow. Cheap in the middle of the span, where the bow
//     already stands 0.75*cpY off its chord; useless near the ends, where it
//     stands off almost nothing and buying clearance there means doming the
//     whole arc.
//   - `yShift` lifts both ends, sliding the whole curve off the notes without
//     changing its shape. Costs the same everywhere along the span.
//
// So: solve cpY against the notes in the middle, then lift by whatever is still
// short anywhere (the notes under the ends, and anything the aspect cap refused
// to inflate for). A steep near-end obstacle raises the slur off its first
// notehead instead of ballooning it, which is what a reference engraving does.
//
// Clearance is checked at each note's OWN x, not just at the apex: an apex-only
// test lets the arc skim a note lying under the tapering part. Solving per note
// also catches notes the old midpoint-vs-extreme comparison couldn't see at all,
// like one poking above a steeply slanted chord.
//
// For a full slur only the notes it passes *over* count: the endpoints are
// where it attaches, so their own stems must not inflate it. A note beamed up
// out of the stave has a stem taller than the stave itself, and clearing that
// from a notehead anchor turns a two-note slur into a narrow spike; with no
// interior notes the arc takes the floor. A grace curve measures against its own
// endpoint anchors (extentsOf collapses to anchorY), never a stem, so it has
// nothing to exclude.
//
// A cross-stave slur's two ends are a stave apart, so its chord climbs through the
// run it covers. It clears that run on either side, out of a budget measured along
// the slanted chord, and leaves other voices' notes to SlurBuilder's choice of span.
export class SlurShape {
	/* How far each control point stands off the chord. */
	readonly cpY: number;
	/* How far both ends lift off their notes. */
	readonly yShift: number;
	/* How far along the chord the control points sit. */
	readonly shoulder: number;
	readonly width: number;
	/* Whether a note the bow passes still stands through it. */
	readonly blocked: boolean;

	constructor(
		bow: SlurBow,
		spanNotes: StaveNote[],
		chord: SlurChord,
		extraObstacles: readonly SlurObstaclePoint[] = [],
		minYShift = 0,
	) {
		const { xL, xR, yL, yR } = chord;
		const width = Math.abs(xR - xL);
		// A grace bow stays tight: it takes the clearance it needs and no more,
		// where a full slur also widens with its span.
		const slanted = Math.min(Math.hypot(width, yR - yL), width * 2);
		// A steep cross-staff bow takes its depth from its slanted length, or it draws
		// as a near-straight line; half its width keeps it from looping.
		const bowSpan =
			bow.crossStave && !bow.ghost && !bow.outerBeam ? slanted : width;
		const bowDepth = Math.min(
			SLUR_BOW_MAX,
			SLUR_BOW_MIN +
				SLUR_BOW_GROWTH * Math.max(0, bowSpan - SLUR_BOW_FLAT_WIDTH),
			bowSpan * SLUR_BOW_ASPECT,
		);
		const chordScale =
			bow.outerBeam && width > 0
				? Math.min(Math.hypot(width, yR - yL) / width, 2)
				: 1;
		const floor = bow.isGrace
			? SLUR_GRACE_CP_Y
			: Math.min((bowDepth / 0.75) * chordScale, width / 2);
		const margin = bow.isGrace ? SLUR_GRACE_MARGIN : SLUR_MARGIN;
		// How far above the base chord (the line joining the two lifted ends) each
		// note the curve passes over reaches, plus its margin. Only the overshoot
		// past the CHORD counts. Measured against a single Y instead, a note well
		// below an upward-bowing slur (the other voice on the stave, the next
		// measure's lower neighbour) asks the arc to rise by however far below it
		// sits, which turns a two-note bow across a barline into a tall narrow
		// spike.
		const needAt = (x: number, y: number, gap = margin) => {
			const s = width ? (x - xL) / (xR - xL) : 0.5;
			const chordY = yL + bow.dir * bow.baseYShift + s * (yR - yL);
			return { s, need: Math.max(0, bow.dir * (y - chordY) + gap) };
		};
		const interiorNotes = clearanceOf(bow, spanNotes);
		const clearances = [
			...interiorNotes.map((n) => {
				const extents = bow.extentsOf(n);
				return needAt(
					n.getAbsoluteX(),
					bow.bulgeUp ? extents.top : extents.bottom,
				);
			}),
			// Every accidental the bow passes, the cautionary flat of the note it
			// arrives at included, sits left of its head where the notes' own extents
			// don't reach. Sample both edges as well as the centre so slanted slurs
			// clear tall outer stems (a flat's left stem, a natural's outer stems).
			// The slur's own start has none behind it.
			...(bow.isGrace && !bow.bulgeUp
				? []
				: spanNotes
						.filter((n) => n !== bow.from)
						.flatMap((n) => bow.obstacles.accidentalBoxes(n))
						.flatMap((box) => {
							const outerY = bow.bulgeUp ? box.getY() : box.getY() + box.getH();
							const minX = Math.min(xL, xR);
							const maxX = Math.max(xL, xR);
							return [0, 0.5, 1]
								.map((f) => box.getX() + f * box.getW())
								.filter((x) => x >= minX && x <= maxX)
								.map((x) => needAt(x, outerY, SLUR_ACCIDENTAL_GAP));
						})),
			...extraObstacles.map((o) => needAt(o.x, o.y, o.gap)),
		];
		// Behind Bars p. 189 (pause-fermata-inside-slur): a mid-phrase fermata on the
		// slur's side sits inside the arc with clear separation. Sample its centre and
		// arch shoulders and exempt them from the aspect ceiling so the bow arches over
		// the fermata even on a compact three-note slur.
		const fermataClearances = bow.isGrace
			? []
			: interiorNotes
					.flatMap((n) => bow.obstacles.fermataBoxes(n, bow.bulgeUp))
					.flatMap((box) => {
						const outerY = bow.bulgeUp ? box.getY() : box.getY() + box.getH();
						return [0.25, 0.5, 0.75].map((f) =>
							needAt(box.getX() + f * box.getW(), outerY, SLUR_FERMATA_GAP),
						);
					});
		// Above-staff slurs spanning mixed-stem unbeamed flagged notes must clear
		// intermediate upward flags even on a compact three-note slur whose aspect
		// budget (`reach`) would otherwise let the arc clip the flag tip. Sample the
		// stem tip and the flag's upper shoulder, exempting them from the aspect ceiling.
		const flagClearances =
			bow.isGrace || bow.crossStave || !bow.bulgeUp
				? []
				: interiorNotes.flatMap((n) => {
						const flag = bow.obstacles.upwardFlagSpan(n);
						if (!flag) {
							return [];
						}
						const flagWidth = flag.right - flag.left;
						return [0, 0.35].map((f) =>
							needAt(flag.left + f * flagWidth, flag.top, SLUR_FLAG_GAP),
						);
					});
		// Fingerings pinned under a multi-measure slur stay close to their noteheads;
		// sample across the digit's width and exempt from the aspect ceiling so the bow
		// clears them even near the ends of a long phrase slur.
		const fingeringClearances = bow.isGrace
			? []
			: interiorNotes.flatMap((n) => {
					const fingerings = bow.obstacles.fingeringsOnSide(n, bow.bulgeUp);
					if (!fingerings) {
						return [];
					}
					const outerY = bow.bulgeUp ? fingerings.top : fingerings.bottom;
					const cx = n.getAbsoluteX();
					const minX = Math.min(xL, xR);
					const maxX = Math.max(xL, xR);
					return [-1, 0, 1]
						.map((sign) => cx + sign * fingerings.halfWidth)
						.filter((x) => x >= minX && x <= maxX)
						.map((x) => needAt(x, outerY, SLUR_FINGERING_GAP));
				});
		// On a narrow same-stave bar, `reach` (`width * SLUR_MAX_ASPECT`) can fall short
		// of a peaked interior notehead in the run. Guarantee minimum air over every
		// interior notehead so the arc never cuts through its own notes.
		const headClearances =
			bow.isGrace || bow.crossStave || bow.wraps
				? []
				: interiorNotes
						.filter((n) => !n.isRest())
						.map((n) => {
							const { yTop, yBottom } = n.getNoteHeadBounds();
							return needAt(
								n.getAbsoluteX(),
								bow.bulgeUp ? yTop : yBottom,
								SLUR_NOTEHEAD_GAP,
							);
						});
		const exemptClearances = [
			...extraObstacles
				.filter((o) => o.exempt)
				.map((o) => needAt(o.x, o.y, o.gap)),
			...fermataClearances,
			...flagClearances,
			...fingeringClearances,
			...headClearances,
		];
		// A nested outer slur pulls its shoulders closer to the ends so it clears an inner
		// slur near a shared endpoint without ballooning high across the middle.
		let baseShoulder = SLUR_SHOULDER;
		if (bow.isGrace) {
			baseShoulder = 0.25;
		} else if (extraObstacles.length > 0) {
			baseShoulder = 0.09;
		}
		// Only the notes clear of both ends set the bow's depth. Math.max seeded
		// with 0, not spread bare: with no mid-span notes an unseeded Math.min
		// against the cap would return the cap itself.
		const inMiddle = (c: { s: number }) =>
			c.s >= SLUR_END_ZONE && c.s <= 1 - SLUR_END_ZONE;
		const inflation = Math.max(
			0,
			...clearances
				.filter(inMiddle)
				.map((c) => c.need / riseFactor(c.s, baseShoulder)),
		);
		const exemptInflation = Math.max(
			0,
			...exemptClearances
				.filter(inMiddle)
				.map((c) => c.need / riseFactor(c.s, baseShoulder)),
		);
		// One ceiling for both knobs: how far past its base lift the curve may stand
		// off the chord at all. Beyond this it stops reading as a bow, whether it
		// got there by inflating or by rising, so it stops trying: a slur can't
		// clear everything a span might hold (a second voice, the stem of a run
		// beamed into the other hand) and shouldn't deform itself pretending to.
		// On a cross-staff slur, measure the budget along the slanted chord itself so a
		// steep run spanning both staves can still clear its inner heads. One that may
		// fall back to a ghost end keeps the plain budget, which is what tells it to.
		const reachSpan = bow.crossStave && !bow.mayGhost ? slanted : width;
		const reach = reachSpan * SLUR_MAX_ASPECT;
		const maxCpY = bow.isGrace ? Infinity : SLUR_MAX_CP_Y;
		const cpY = Math.max(
			floor,
			Math.min(reach, inflation, maxCpY),
			Math.min(exemptInflation, maxCpY),
		);
		// A bow held under the ceiling flattens instead: its control points slide
		// toward the ends, as little as clears the notes the depth was for. Only the
		// ceiling does this: a short slur the aspect cap stopped keeps its shape.
		const capped =
			cpY === SLUR_MAX_CP_Y && Math.max(inflation, exemptInflation) > cpY;
		const middle = [...clearances, ...exemptClearances].filter(inMiddle);
		let shoulder = baseShoulder;
		while (
			capped &&
			shoulder > SLUR_MIN_SHOULDER &&
			middle.some((c) => c.need > riseFactor(c.s, shoulder) * cpY)
		) {
			shoulder = Math.max(SLUR_MIN_SHOULDER, shoulder - 0.01);
		}
		// Whatever that bow still doesn't reach, the endpoints make up by rising,
		// out of what's left of the same budget (fermatas and upward flags bypass the aspect ceiling).
		const shortfall = Math.max(
			0,
			...clearances.map((c) => c.need - riseFactor(c.s, shoulder) * cpY),
		);
		const exemptShortfall = Math.max(
			0,
			...exemptClearances.map((c) => c.need - riseFactor(c.s, shoulder) * cpY),
		);
		const yShift = Math.max(
			bow.baseYShift + Math.min(shortfall, Math.max(0, reach - 0.75 * cpY)),
			bow.baseYShift + exemptShortfall,
			minYShift,
		);
		const blocked = [...clearances, ...exemptClearances].some(
			(c) =>
				c.need - riseFactor(c.s, shoulder) * cpY - (yShift - bow.baseYShift) >
				SLUR_GHOST_OVERLAP,
		);
		this.cpY = cpY;
		this.yShift = yShift;
		this.shoulder = shoulder;
		this.width = width;
		this.blocked = blocked;
	}

	/** How far the curve's near edge stands off its raw chord at horizontal fraction `s`. */
	riseAt(s: number): number {
		return this.yShift + riseFactor(s, this.shoulder) * this.cpY;
	}
}

function clearanceOf(bow: SlurBow, spanNotes: StaveNote[]): StaveNote[] {
	// A simultaneous melody sits outside the arpeggio. Including its stems
	// here sends the bow through the melody instead of keeping it between parts.
	const beam = bow.outerBeam;
	if (beam) {
		return spanNotes.filter(
			(n) => n !== bow.from && n !== bow.to && n.getBeam() === beam,
		);
	}
	if (bow.isGrace) {
		return spanNotes;
	}
	return spanNotes.filter((n) => n !== bow.from && n !== bow.to);
}

// How far the bow stands off its chord (the straight line joining the two
// drawn ends) at horizontal fraction `s` of the span, per unit of cpY. vexflow
// lifts both control points off the chord by the same cpY, so at bezier
// parameter t the bow stands 3t(1-t) off it: 0.75 at the midpoint, tapering to
// nothing at either end. But t is not s: the control points sit at `shoulder`
// (vexflow's quarter, or nearer the ends for a flattened bow, see SlurShape), so
// x runs along the curve unevenly. x(t) only climbs, so solve x(t) = s for t.
function riseFactor(s: number, shoulder = SLUR_SHOULDER): number {
	const xAt = (t: number) =>
		3 * t * (1 - t) * ((1 - t) * shoulder + t * (1 - shoulder)) + t ** 3;
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 30; i++) {
		const mid = (lo + hi) / 2;
		if (xAt(mid) < s) {
			lo = mid;
		} else {
			hi = mid;
		}
	}
	const t = (lo + hi) / 2;
	return 3 * t * (1 - t);
}
