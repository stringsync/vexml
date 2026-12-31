import { Curve, GraceNote, type StaveNote } from 'vexflow/core';
import {
	SLUR_FINGERING_GAP,
	SLUR_GRACE_Y_SHIFT,
	SLUR_MARK_GAP,
	SLUR_STEM_TIP_SLANT,
	SLUR_TIE_GAP,
	SLUR_Y_SHIFT,
} from './constants';
import type { SlurObstacles } from './slur-obstacles';

/* What SlurBuilder settled about one slur before its bow is shaped. */
export type SlurBowOptions = {
	from: StaveNote;
	to: StaveNote;
	isGrace: boolean;
	/* Whether the two ends sit on different staves of one system. */
	crossStave: boolean;
	/* Whether the slur wraps across a system break into separate level open halves. */
	wraps?: boolean;
	/* Whether the slur may end on a ghost note when it cannot read as a bow. */
	mayGhost: boolean;
	bulgeUp: boolean;
	ghost: boolean;
	/* Whether a tie starts or ends on each end's chord. */
	tiedFrom: boolean;
	tiedTo: boolean;
	/* Extra lift (px) at a shared endpoint to clear a shorter nested slur on the same side. */
	nestedLiftFrom?: number;
	nestedLiftTo?: number;
};

/*
 * One slur between two drawn notes: which side it bows on, whether it ends on a ghost note,
 * and where its two ends anchor. The side and the ghost end can change while the bow is
 * being solved (see SlurBuilder), and every anchor follows them.
 */
export class SlurBow {
	readonly from: StaveNote;
	readonly to: StaveNote;
	readonly isGrace: boolean;
	readonly crossStave: boolean;
	readonly wraps: boolean;
	readonly mayGhost: boolean;
	bulgeUp: boolean;
	/* The bulge as a sign on Y: -1 up the page, 1 down. */
	dir: number;
	ghost: boolean;
	private readonly tiedFrom: boolean;
	private readonly tiedTo: boolean;
	private readonly nestedLiftFrom: number;
	private readonly nestedLiftTo: number;
	// Chosen once, for the side the slur starts on: only an unbeamed cross-stave slur
	// changes side afterwards, and it never takes the stem tips.
	private readonly useStemTips: boolean;

	get outerBeam() {
		const beam = this.crossStave && this.from.getBeam();
		return beam &&
			beam === this.to.getBeam() &&
			beam
				.getNotes()
				.every(
					(note) =>
						note.isRest() ||
						note.getStemDirection() === this.from.getStemDirection(),
				)
			? beam
			: null;
	}

	constructor(
		readonly obstacles: SlurObstacles,
		opts: SlurBowOptions,
	) {
		this.from = opts.from;
		this.to = opts.to;
		this.isGrace = opts.isGrace;
		this.crossStave = opts.crossStave;
		this.wraps = opts.wraps ?? false;
		this.mayGhost = opts.mayGhost;
		this.bulgeUp = opts.bulgeUp;
		this.dir = opts.bulgeUp ? -1 : 1;
		this.ghost = opts.ghost;
		this.tiedFrom = opts.tiedFrom;
		this.tiedTo = opts.tiedTo;
		this.nestedLiftFrom = opts.nestedLiftFrom ?? 0;
		this.nestedLiftTo = opts.nestedLiftTo ?? 0;
		this.useStemTips = this.stemTipsAreLevel();
	}

	takeSide(up: boolean): void {
		this.bulgeUp = up;
		this.dir = up ? -1 : 1;
	}

	/* The note an end is drawn on: a ghost end stands at the start's own height. */
	ghostOf(n: StaveNote): StaveNote {
		return this.ghost && n === this.to ? this.from : n;
	}

	towardBulge(note: StaveNote): boolean {
		return note.hasStem() && (note.getStemDirection() === 1) === this.bulgeUp;
	}

	// Anchor each endpoint on the bulge side of its own note: NEAR_TOP (the stem
	// tip) when that stem points toward the bulge, else NEAR_HEAD (the outer
	// notehead). This keeps an "above" slur on stem-down notes pinned to the
	// noteheads instead of the stem tips below them.
	//
	// Applied per note that rule can pin one end to a notehead and the other to a
	// stem tip, which is fine when the stems are short but not when they aren't: a
	// low note beamed up out of the stave has a stem taller than the stave, so a
	// slur joining it to its neighbour's notehead comes out as a near-vertical
	// whip. A slur is a bow between two points at comparable heights, so choose
	// per slur rather than per note: take the stem tips only while they leave the
	// two ends at least as level as the noteheads would.
	//
	// Unless an end is BEAMED on the bulge side, where the notehead is the worse anchor
	// however level it is: the beam is a bar lying between that notehead and the bow, so
	// a curve leaving the notehead climbs out through it. Such a slur takes the stem
	// tips (the beam's own outer edge), as long as its span is wide enough to carry the
	// drop as a slant (SLUR_STEM_TIP_SLANT). That budget is what still holds the whip
	// case above to the noteheads: its far stem is a stave tall over two adjacent notes.
	metric(note: StaveNote): number {
		return this.useStemTips && this.towardBulge(note)
			? Curve.Position.NEAR_TOP
			: Curve.Position.NEAR_HEAD;
	}

	/** Whether this end sits at the note's stem tip rather than its notehead. */
	atStemTip(note: StaveNote): boolean {
		return this.metric(note) === Curve.Position.NEAR_TOP && note.hasStem();
	}

	/** Whether `note` carries a tenuto line on the bulge side (between stem and slur). */
	hasTenuto(note: StaveNote): boolean {
		return this.obstacles.hasTenutoOnSide(note, this.bulgeUp);
	}

	// Where a grace curve's ends land (Behind Bars pp. 129–130). The measured note
	// always anchors on its bulge-side notehead (never dropping to a down-stem tip);
	// a grace note anchors on its bulge-side notehead when its stem points away from
	// the bow, or on its stem tip when its stem/beam/slash sits on the bow side so
	// the curve clears it.
	anchorY(note: StaveNote): number {
		const bulgeSide = (top: number, bottom: number) =>
			this.bulgeUp ? Math.min(top, bottom) : Math.max(top, bottom);
		const { yTop, yBottom } = note.getNoteHeadBounds();
		if (
			!(note instanceof GraceNote) ||
			!note.hasStem() ||
			!this.towardBulge(note)
		) {
			return bulgeSide(yTop, yBottom);
		}
		// vexflow names these backwards from how they read: baseY is the notehead
		// the stem grows out of, topY its free tip. The bulge-side extreme of the
		// two is the end of the stem the curve should meet.
		const { topY, baseY } = note.getStemExtents();
		return bulgeSide(topY, baseY);
	}

	// Lift the control points so the arc midpoint clears the most extreme note
	// in the span and bows well off the noteheads. yShift raises the endpoints
	// off the notes; 0.75*cps.y is the extra rise the cubic bezier gains at its
	// midpoint. The arc height also grows with the slur's width so long slurs get
	// a rounder, taller bow instead of a flat line skimming the noteheads. A grace
	// curve measures against its own anchors instead, so the bow it draws is the
	// one its endpoints ask for; change SLUR_GRACE_ANCHOR and the depth follows.
	extentsOf(n: StaveNote): { top: number; bottom: number } {
		if (this.isGrace) {
			const y = this.anchorY(this.ghostOf(n));
			return { top: y, bottom: y };
		}
		const extents = this.obstacles.noteExtents(n);
		const marks = this.obstacles.marksOnSide(n, this.bulgeUp);
		return marks
			? {
					top: Math.min(extents.top, marks.top),
					bottom: Math.max(extents.bottom, marks.bottom),
				}
			: extents;
	}

	// A grace-to-main curve hugs directly under the two noteheads with a small
	// tight bow instead of the fuller slur arc (see the SLUR_GRACE_* constants).
	get baseYShift(): number {
		return this.isGrace ? SLUR_GRACE_Y_SHIFT : SLUR_Y_SHIFT;
	}

	// Where vexflow's Curve puts an end on its own: the anchor `metric` picked.
	// On a cross-staff shared-beam stem-tip anchor, tuck the anchor 6px back toward
	// the stem so after SLUR_Y_SHIFT (10px) the slur starts 4px past the beam edge
	// instead of floating 10px away from it.
	private headAnchorY(note: StaveNote): number {
		if (!note.hasStem() && note.getStave()) {
			const { yTop, yBottom } = note.getNoteHeadBounds();
			return this.bulgeUp ? yTop : yBottom;
		}
		return note.getStemExtents().baseY;
	}

	noteEndY(note: StaveNote): number {
		if (!note.hasStem()) {
			return this.headAnchorY(note);
		}
		const { topY, baseY } = note.getStemExtents();
		if (this.metric(note) !== Curve.Position.NEAR_TOP) {
			return baseY;
		}
		return this.crossStave ? topY - this.dir * 6 : topY;
	}

	// How much further out an end has to start to clear its own note's marks on the
	// bow's side: a staccato or tenuto sits inside the slur, so the end leaves from
	// just past the mark rather than from the notehead, cutting through it. Each
	// end takes only its own lift, so a mark on one end doesn't float the other
	// off its note.
	markLift(note: StaveNote): number {
		if (this.isGrace) {
			return 0;
		}
		const end = this.noteEndY(note) + this.dir * this.baseYShift;
		let lift = 0;
		const marks = this.obstacles.marksOnSide(note, this.bulgeUp, false);
		if (marks) {
			const edge = this.bulgeUp ? marks.top : marks.bottom;
			lift = Math.max(lift, this.dir * (edge - end) + SLUR_MARK_GAP);
		}
		const fingerings = this.obstacles.fingeringsOnSide(note, this.bulgeUp);
		if (fingerings) {
			const edge = this.bulgeUp ? fingerings.top : fingerings.bottom;
			lift = Math.max(lift, this.dir * (edge - end) + SLUR_FINGERING_GAP);
		}
		return lift;
	}

	// How much further an end has to start to clear a tie on its own note. A tie bows away from
	// the stem, so it shares the notehead side with a slur there and the two would lie on top of
	// each other: the slur's end leaves past it instead.
	tieLift(note: StaveNote): number {
		const tied = note === this.from ? this.tiedFrom : this.tiedTo;
		if (!tied || this.isGrace || this.ghost || note.getStemDirection() === 0) {
			return 0;
		}
		const tieDir = note.getStemDirection() === 1 ? 1 : -1;
		return tieDir === this.dir ? SLUR_TIE_GAP : 0;
	}

	nestedLift(note: StaveNote): number {
		if (note === this.from) {
			return this.nestedLiftFrom;
		}
		if (note === this.to) {
			return this.nestedLiftTo;
		}
		return 0;
	}

	// The exact Y each end of the curve will be drawn at: what HeadCurve was handed
	// for a grace, and what vexflow reads off getStemExtents() for everything else.
	endpointY(note: StaveNote): number {
		if (this.isGrace) {
			return this.anchorY(this.ghostOf(note));
		}
		const end = this.ghostOf(note);
		return (
			this.noteEndY(end) +
			this.dir * (this.markLift(end) + this.tieLift(end) + this.nestedLift(end))
		);
	}

	private stemTipsAreLevel(): boolean {
		// Each half of a wrapped slur is a level open curve anchored to a single endpoint, so
		// comparing the start and stop stem heights across systems is meaningless; an end whose
		// stem points toward the bow should anchor at its stem tip instead of cutting through
		// the stems from the notehead.
		if (this.wraps) {
			return true;
		}
		// vexflow's getStemExtents() names these backwards from how they read: baseY is
		// the notehead the stem grows out of, topY its free tip (see anchorY below).
		const headAnchorY = (note: StaveNote) => this.headAnchorY(note);
		const stemAnchorY = (note: StaveNote) =>
			this.towardBulge(note) ? note.getStemExtents().topY : headAnchorY(note);
		// Measure both candidates against their own stave. On a slur that wraps onto a
		// later system the two ends sit a system apart, so raw Ys differ by the row gap
		// and that would swamp the comparison; stave-relative heights are what "level"
		// means for the two halves it splits into. Same-stave slurs are unaffected: the
		// offsets cancel.
		const relative = (note: StaveNote, y: number) =>
			y - (note.getStave()?.getY() ?? 0);
		const spread = (anchorY: (note: StaveNote) => number) =>
			Math.abs(
				relative(this.from, anchorY(this.from)) -
					relative(this.to, anchorY(this.to)),
			);
		const beamedOnBulgeSide = [this.from, this.to].some(
			(note) => note.hasBeam() && this.towardBulge(note),
		);
		const slantBudget = beamedOnBulgeSide
			? Math.abs(this.to.getAbsoluteX() - this.from.getAbsoluteX()) *
				SLUR_STEM_TIP_SLANT
			: 0;
		// On a cross-staff slur sharing a beam, an endpoint whose stem points toward the
		// bow has the beam between its notehead and the curve: anchoring at the beam
		// avoids cutting across it and the far staff.
		const sharedBeam =
			this.crossStave &&
			this.from.getBeam() !== null &&
			this.from.getBeam() !== undefined &&
			this.from.getBeam() === this.to.getBeam();
		if (
			sharedBeam &&
			(this.towardBulge(this.from) || this.towardBulge(this.to))
		) {
			return true;
		}
		// A cross-stave slur otherwise takes the noteheads whatever that comparison says. Its two
		// ends are a stave apart, so neither anchor makes them level and the test is
		// really measuring the gap between the staves; meanwhile the stem tip of a note
		// beamed WITHIN its own stave is the beam's outer edge, which leaves the curve
		// starting in the white space beside a beam it then crosses anyway. The
		// notehead is the only end that reads as attached to its note.
		return (
			!this.crossStave &&
			spread(stemAnchorY) <= Math.max(spread(headAnchorY), slantBudget)
		);
	}
}
