import type { Rect } from 'core/geometry';
import type { NoteGlyph } from './geometry-collector';
import type { MarkingCurve, MarkingWedge } from './marking';

/* How HaloStyle draws a target's halo: crisp circle for noteheads and single-digit frets,
 * soft-rounded pill for rests, multi-digit frets and box markings, stroked curve for slurs,
 * or V-wedge arm strokes for hairpins. */
export type HaloShape =
	| { readonly kind: 'circle'; readonly margin?: number }
	| {
			readonly kind: 'pill';
			readonly padX?: number;
			readonly padY?: number;
			readonly radius?: number;
	  }
	| { readonly kind: 'curve'; readonly curve: MarkingCurve }
	| { readonly kind: 'wedge'; readonly wedge: MarkingWedge };

/* Something with a known box. `rect` is in score space; getBoundingClientRect() maps it to the
 * page through the live scroll/zoom transform (mirrors DOM Element.getBoundingClientRect). */
export interface Bounded {
	readonly rect: Rect;
	getBoundingClientRect(): DOMRect;
}

/* What a decoration paints. HaloStyle reads getHaloShape() when provided (defaulting to a circle
 * around rect), while color is the element's own job: only it knows what it is, whether a notehead
 * glyph (Note), a fret number (TabPosition), a curve (slur Marking), or a plain box. */
export interface Decoratable extends Bounded {
	drawColor(ctx: CanvasRenderingContext2D, color: string): void;
	getColorBounds?(): Rect;
	/** Engraved glyphs to recolor directly on the base surface, or null to draw via drawColor(). */
	getColorGlyphs?(): readonly NoteGlyph[] | null;
	getHaloShape?(): HaloShape;
}

/*
 * One decoration kind's store: the seam an element's toggle delegates to, so the drawing surface
 * stays out of the model. Production: DefaultDecoration (paints its overlay layer from the active
 * set). Tests: FakeDecoration, which records state.
 */
export interface Decoration {
	set(target: Decoratable, color: string | null): void;
	has(target: Decoratable): boolean;
}

/* The decoration stores an element wires its toggles to, one per kind. */
export interface Decorations {
	readonly color: Decoration;
	readonly halo: Decoration;
}
