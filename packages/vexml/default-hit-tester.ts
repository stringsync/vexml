import type { QuadTree } from 'core/geometry';
import { Rect } from 'core/geometry';
import type { Element } from './element';
import type { HitTester } from './hit-tester';

/* The production HitTester over the renderer's QuadTree (its collision broad-phase doubles as
 * the index: elements have boxes, so they're valid items). */

export class DefaultHitTester implements HitTester {
	constructor(private readonly tree: QuadTree<Element>) {}

	/*
	 * The element under `point`: noteheads/frets beat markings and barlines (so clicking a
	 * notehead near a slur tip still hits the note), markings and barlines beat the measure
	 * background they sit on, and among same-tier overlaps the tighter (smaller-area) box wins.
	 * Narrow-phase `containsPoint` lets curved markings (slurs) decline points far from the arc
	 * so their bounding box never swallows clicks on notes or empty space underneath.
	 */
	hitTest(point: { x: number; y: number }): Element | null {
		const probe = new Rect(point.x, point.y, 1, 1);
		let best: Element | null = null;
		let bestArea = Number.POSITIVE_INFINITY;
		let bestTier = Number.POSITIVE_INFINITY;
		for (const target of this.tree.query(probe)) {
			if (!target.containsPoint(point)) {
				continue;
			}
			const tier = this.tierOf(target);
			const area = target.rect.w * target.rect.h;
			const better =
				best === null ||
				tier < bestTier ||
				(tier === bestTier && area < bestArea);
			if (better) {
				best = target;
				bestArea = area;
				bestTier = tier;
			}
		}
		return best;
	}

	hitTestAll(point: { x: number; y: number }): Element[] {
		const probe = new Rect(point.x, point.y, 1, 1);
		return this.tree
			.query(probe)
			.filter((target) => target.containsPoint(point))
			.sort((a, b) => this.byPriority(a, b));
	}

	hitTestWithin(rect: Rect): Element[] {
		// query is a broad phase (intersects); keep only elements fully inside the rect.
		return this.tree
			.query(rect)
			.filter((t) => rect.containsRect(t.rect))
			.sort((a, b) => this.byPriority(a, b));
	}

	hitTestIntersecting(rect: Rect): Element[] {
		// QuadTree.query uses strict positive-area overlap, so pad zero-width or zero-height
		// drags (e.g. a flat horizontal drag) for the broad phase, then check closed-interval
		// overlap in the narrow phase so elements on the drag line are kept without false hits.
		const probe =
			rect.w > 0 && rect.h > 0
				? rect
				: new Rect(
						rect.w > 0 ? rect.x : rect.x - 0.5,
						rect.h > 0 ? rect.y : rect.y - 0.5,
						rect.w > 0 ? rect.w : 1,
						rect.h > 0 ? rect.h : 1,
					);
		return this.tree
			.query(probe)
			.filter((t) => rectsOverlap(rect, t.rect))
			.sort((a, b) => this.byPriority(a, b));
	}

	// Lower tier wins: 0 = notehead/fret, 1 = marking/barline/chord-diagram, 2 = measure/box.
	private tierOf(target: Element): number {
		if (target.type === 'note' || target.type === 'tab-position') {
			return 0;
		}
		if (target.type === 'measure') {
			return 2;
		}
		return 1;
	}

	// Topmost-first: lower tier first, then tighter (smaller-area) box within a tier: the
	// ordering hitTest picks its single winner from.
	private byPriority(a: Element, b: Element): number {
		const ta = this.tierOf(a);
		const tb = this.tierOf(b);
		if (ta !== tb) {
			return ta - tb;
		}
		return a.rect.w * a.rect.h - b.rect.w * b.rect.h;
	}
}

/** Closed-interval overlap so zero-width or zero-height drag lines hit boxes they cross or touch. */
function rectsOverlap(a: Rect, b: Rect): boolean {
	return (
		a.left <= b.right &&
		b.left <= a.right &&
		a.top <= b.bottom &&
		b.top <= a.bottom
	);
}
