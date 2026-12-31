import { QuadTree, type QuadTreeOptions, Rect } from 'core/geometry';
import { FAR } from './constants';

/*
 * Generic collision detection + nudge resolution for the renderer.
 *
 * The renderer draws in immediate mode, so the ONLY way to resolve a clash is to position a
 * movable element before it's drawn. The flow per element is: compute its natural Rect, ask
 * the detector to resolve it against everything already placed, draw at the resolved
 * position, then register the placed Rect so later elements avoid it in turn.
 *
 * Not everything is movable. Register fixed things (noteheads, stems, ties) as obstacles;
 * only nudge the things that can yield (chord symbols, words, chord diagrams). The detector
 * reports the TYPE of each collision: the other element's `kind` plus the axis/direction of
 * the minimum separation (`mtv`), so a caller can pick the right fix. The constrained
 * resolvers below (`liftClear`, `pushRightOf`) encode the per-kind policy directly: text
 * only ever lifts up, diagrams only push right, so a raw minimum-translation can't shove a
 * chord symbol sideways off the note it labels.
 *
 * ANY new "move this so it clears that" logic should go through here. Do not add new bespoke
 * magic-offset clearance code. See the "Collisions and nudges" section of AGENTS.md.
 */

export class CollisionResolver {
	private readonly tree: QuadTree<Collidable>;
	// Kept alongside the tree because `escaping` is a whole-set scan, and a quadtree only
	// answers "what is near here". Registration goes through `add`, so the two cannot drift.
	private readonly registered: Collidable[] = [];

	constructor(bounds: Rect, opts: QuadTreeOptions) {
		this.tree = new QuadTree<Collidable>(bounds, opts);
	}

	add(c: Collidable): void {
		this.tree.insert(c, c.rect);
		this.registered.push(c);
	}

	clear(): void {
		this.tree.clear();
		this.registered.length = 0;
	}

	query(candidate: Rect): Collision[] {
		const out: Collision[] = [];
		for (const other of this.tree.query(candidate)) {
			const overlap = candidate.intersection(other.rect);
			if (!overlap) {
				continue;
			}
			out.push({
				other,
				overlap,
				mtv: this.mtvOf(candidate, other.rect, overlap),
			});
		}
		return out;
	}

	/*
	 * Move `rect` straight UP until its bottom sits `gap` above the highest obstacle sharing
	 * its x-column; never moves it down. One-shot: probe the whole column above the rect's
	 * bottom and take the single highest obstacle top, so it converges immediately and can't
	 * oscillate. This is the unified form of the old per-annotation "clear noteTop" lifts.
	 *
	 * See {@link ClearOptions} for how to narrow which obstacles count.
	 */
	liftClear(rect: Rect, gap: number, opts: ClearOptions): Rect {
		const { kinds, band, xMargin = 0, yMargin = 0 } = opts;
		// A tall, thin probe down the rect's x-column, ending at the rect's bottom (plus
		// yMargin): catches every obstacle in the column whose top is at/above where the rect
		// currently sits.
		const probe = new Rect(
			rect.x - xMargin,
			-FAR,
			rect.w + 2 * xMargin,
			FAR + rect.bottom + yMargin,
		);
		let topMost = Infinity;
		for (const c of this.query(probe)) {
			if (kinds && !kinds.includes(c.other.kind)) {
				continue;
			}
			if (
				band !== undefined &&
				c.other.band !== undefined &&
				c.other.band !== band
			) {
				continue;
			}
			topMost = Math.min(topMost, c.other.rect.y);
		}
		if (topMost === Infinity) {
			return rect;
		}
		const targetBottom = Math.min(rect.bottom, topMost - gap);
		return rect.translate(0, targetBottom - rect.bottom);
	}

	/*
	 * The mirror of {@link liftClear}: move `rect` straight DOWN until its top sits `gap`
	 * below the lowest obstacle sharing its x-column; never moves it up. Below-stave text
	 * (dynamics, a placement="below" direction) stacks downward the same way above-stave
	 * text stacks upward, so the two share one policy with the sign flipped.
	 */
	dropClear(rect: Rect, gap: number, opts: ClearOptions): Rect {
		const { kinds, band, xMargin = 0, yMargin = 0 } = opts;
		// A tall, thin probe down the rect's x-column, starting at the rect's top (minus
		// yMargin): catches every obstacle in the column whose bottom is at/below (or within
		// yMargin above) where the rect currently sits.
		const probe = new Rect(
			rect.x - xMargin,
			rect.y - yMargin,
			rect.w + 2 * xMargin,
			FAR,
		);
		let bottomMost = -Infinity;
		for (const c of this.query(probe)) {
			if (kinds && !kinds.includes(c.other.kind)) {
				continue;
			}
			if (
				band !== undefined &&
				c.other.band !== undefined &&
				c.other.band !== band
			) {
				continue;
			}
			bottomMost = Math.max(bottomMost, c.other.rect.bottom);
		}
		if (bottomMost === -Infinity) {
			return rect;
		}
		const targetTop = Math.max(rect.y, bottomMost + gap);
		return rect.translate(0, targetTop - rect.y);
	}

	/*
	 * Push `rect` right until it sits `gap` past every already-placed obstacle of `kind` in
	 * its y-band. Enforces the gap against a neighbor that's merely close (not yet
	 * overlapping), reproducing the running-cursor spacing chord diagrams used. Iterates to
	 * a fixed point: the push can land the rect on a further-right obstacle the original
	 * probe (which only reaches the rect's right edge) never saw: three crowded diagrams
	 * would leave the third printed through the second. Each pass extends the probe to the
	 * new right edge; the target only ever grows, so it terminates.
	 */
	pushRightOf(rect: Rect, kind: CollisionKind, gap: number): Rect {
		if (!Number.isFinite(rect.x) || !Number.isFinite(gap)) {
			return rect;
		}
		let out = rect;
		const maxIter = this.registered.length + 1;
		for (let iter = 0; iter < maxIter; iter++) {
			// Span everything from far left up to the rect's right edge, within its y-band.
			const probe = new Rect(-FAR, out.y, FAR + out.right, out.h);
			let targetX = out.x;
			for (const c of this.query(probe)) {
				if (c.other.kind === kind) {
					targetX = Math.max(targetX, c.other.rect.right + gap);
				}
			}
			if (!Number.isFinite(targetX) || targetX <= out.x) {
				return out;
			}
			out = out.translate(targetX - out.x, 0);
		}
		return out;
	}

	/*
	 * Shift `rect` horizontally so it sits within `bounds` (the canvas), pulling a box that
	 * overruns the right edge back inside, or pushing one off the left edge back right. Only
	 * moves along x; vertical clipping is handled by growing the crop, not nudging. The left
	 * edge wins if the rect is wider than the available span. `margin` insets both edges.
	 */
	nudgeInsideX(rect: Rect, bounds: Rect, margin: number): Rect {
		const left = bounds.x + margin;
		const right = bounds.right - margin;
		let dx = 0;
		if (rect.right > right) {
			dx = right - rect.right;
		}
		if (rect.x + dx < left) {
			dx = left - rect.x; // checked last, so a rect wider than the bounds keeps its start in view
		}
		return rect.translate(dx, 0);
	}

	/*
	 * Registered items that escape `viewport` (the rendered/crop rectangle), with which edges
	 * they cross: the "no-man's land" where content gets clipped. The caller decides whether
	 * to grow the crop or lift the element. Independent of element-vs-element overlap.
	 */
	escaping(viewport: Rect): { item: Collidable; edges: Edge[] }[] {
		const out: { item: Collidable; edges: Edge[] }[] = [];
		for (const item of this.registered) {
			if (viewport.containsRect(item.rect)) {
				continue;
			}
			const edges: Edge[] = [];
			if (item.rect.y < viewport.y) {
				edges.push('top');
			}
			if (item.rect.bottom > viewport.bottom) {
				edges.push('bottom');
			}
			if (item.rect.x < viewport.x) {
				edges.push('left');
			}
			if (item.rect.right > viewport.right) {
				edges.push('right');
			}
			out.push({ item, edges });
		}
		return out;
	}

	/* Smallest push to separate `a` from `b`: along whichever axis they overlap least, away
	 * from `b`'s center. */
	private mtvOf(a: Rect, b: Rect, overlap: Rect): Collision['mtv'] {
		const signX = a.x + a.w / 2 < b.x + b.w / 2 ? -1 : 1;
		const signY = a.y + a.h / 2 < b.y + b.h / 2 ? -1 : 1;
		return overlap.w <= overlap.h
			? { axis: 'x', dx: signX * overlap.w, dy: 0 }
			: { axis: 'y', dx: 0, dy: signY * overlap.h };
	}
}

export type CollisionKind =
	| 'note'
	| 'stem'
	| 'tie'
	| 'cross-slur'
	| 'cross-beam'
	| 'annotation'
	| 'harmony'
	| 'tempo'
	| 'volta'
	| 'lyric'
	| 'diagram'
	| 'hairpin';
/*
 * `band` groups obstacles that belong together: the renderer uses one per stave row. A
 * constrained resolve can then ignore the other bands, so an above-stave annotation stacks
 * over its own stave's music instead of climbing over the part above it (which, since every
 * part's annotations share the lead note's x, would otherwise cascade the whole system's
 * text into one pile above the top stave). Obstacles with no band are visible to everyone.
 */
export type Collidable = { rect: Rect; kind: CollisionKind; band?: number };
type Axis = 'x' | 'y';
type Edge = 'top' | 'bottom' | 'left' | 'right';

/* One detected collision. `other.kind` + `mtv.axis` are "the type of collision". */
type Collision = {
	other: Collidable;
	overlap: Rect;
	/* Signed minimum translation (along the smaller-overlap axis) to separate FROM `other`. */
	mtv: { axis: Axis; dx: number; dy: number };
};

/* How a rect is cleared of obstacles. Both narrow which obstacles count. */
export interface ClearOptions {
	/* Restricts which obstacle kinds count, e.g. above-stave text clears notes/ties/other
	 * text but deliberately ignores diagrams (which draw on top). */
	kinds?: CollisionKind[];
	/* Restricts the move to obstacles in that band (plus bandless ones); see Collidable. */
	band?: number;
	/* Widens the x-column searched by this much on each side, so an obstacle that only abuts
	 * the rect still counts. 0 when absent: ordinary text may sit edge to edge with its
	 * neighbor. */
	xMargin?: number;
	/* liftClear/dropClear: reaches the probe this far past the rect's leading edge, so an
	 * obstacle that sits just short of it still counts and the move keeps the full gap.
	 * 0 when absent: an obstacle the rect doesn't reach leaves it where it is. */
	yMargin?: number;
}
