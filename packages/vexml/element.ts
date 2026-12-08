import type {
	Harmony,
	Barline as MBarline,
	MElement,
	Measure as MMeasure,
	Note as MNote,
	Part as MPart,
} from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import type { Decoratable, HaloShape } from './decoration';
import type { NoteGlyph } from './geometry-collector';
import type { NoteExpression } from './playback-expression';
import type { Toggle } from './toggle';
import type { Viewport } from './viewport';

/*
 * The interaction model: vexml-owned objects a caller gets from hit-testing a rendered score.
 * They wrap the underlying @stringsync/mdom nodes (reachable via getSources()) and are built once
 * during rendering, so identities are stable for the lifetime of a Score (reference equality
 * works).
 */

/** The mdom nodes a vexml Element can be built from. */
export type MSource = MNote | MMeasure | MPart | Harmony | MBarline | MElement;

/* An element that can be visually marked: color recolors its own glyph/box, halo glows behind it. */
export interface Highlightable {
	readonly color: Toggle;
	readonly halo: Toggle;
}

/* An element that sounds: what playback needs to voice it. */
export interface Playable {
	/* The sounding pitch as a vexflow key ("E/4"), or null for a rest. */
	getPitch(): string | null;
	/* Duration in quarter-note beats; 0 for a grace note (which steals time: see isGrace). */
	getDurationBeats(): number;
	/* Articulation marking names (staccato, accent, ...) from <notations><articulations>. */
	getArticulations(): string[];
	/* Synth-agnostic playback expression instructions (velocity, gate, pitch curve, attack, techniques). */
	getExpression(): NoteExpression;
	isGrace(): boolean;
}

export function isHighlightable(el: Element): el is Element & Highlightable {
	return 'color' in el && 'halo' in el;
}

export function isPlayable(el: Element): el is Element & Playable {
	return 'getPitch' in el;
}

/* Shared base for every element: the score-space rect (mapped to the page on demand through the
 * Viewport), the `type` discriminant, and provenance back to the mutable mdom nodes that caused
 * it. The default color is a filled ellipse over the box: the fallback for an element with no
 * glyph or text of its own (a rest, a measure). Note and TabPosition override it with their own
 * stamp. */
export abstract class Element implements Decoratable {
	abstract readonly type: string;

	constructor(
		private box: Rect,
		protected readonly viewport: Viewport,
	) {}

	/* The element's box in score px. Exact once its system is drawn; in a progressive render an
	 * element of a system not yet drawn holds the box the layout planned for it (see
	 * Config.progressive). */
	get rect(): Rect {
		return this.box;
	}

	/* Put the element where the draw put it, once its system is drawn (see ElementPlacer). */
	relocate(rect: Rect): void {
		this.box = rect;
	}

	/* The mutable mdom nodes this element was built from (a Note's MNote, a MeasureBox's one mdom
	 * Measure per part, a ChordDiagram's Harmony, a Marking's Direction/Clef/Key/Time/Slur). */
	abstract getSources(): readonly MSource[];

	/* Narrow-phase hit test after the QuadTree matched `rect`. Box elements accept every point
	 * inside their indexed rect; curved elements (slurs) override to test curve proximity so
	 * their bounding box never swallows clicks on notes underneath. */
	containsPoint(_point: { x: number; y: number }): boolean {
		return true;
	}

	/* Broad-phase bounding box indexed in the QuadTree. Equals `rect` for box elements; curved
	 * elements (slurs) pad by hit tolerance so clicks just outside the arc reach narrow-phase. */
	hitRect(): Rect {
		return this.rect;
	}

	/* How HaloStyle draws this element's hover and focus halo. */
	getHaloShape(): HaloShape {
		return { kind: 'circle' };
	}

	/* Engraved glyphs to recolor directly on the base surface, or null to fall back to drawColor(). */
	getColorGlyphs(): readonly NoteGlyph[] | null {
		return null;
	}

	drawColor(ctx: CanvasRenderingContext2D, color: string): void {
		const r = this.rect;
		ctx.save();
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.ellipse(
			r.x + r.w / 2,
			r.y + r.h / 2,
			r.w / 2,
			r.h / 2,
			0,
			0,
			2 * Math.PI,
		);
		ctx.fill();
		ctx.restore();
	}

	getBoundingClientRect(): DOMRect {
		return this.viewport.clientRectOf(this.rect);
	}

	/* Replay a captured glyph (a notehead or a tab fret) recolored on the overlay: vexflow's own
	 * text, font, and left/alphabetic baseline, exactly as it engraved it, so the color stamp
	 * overlays the original precisely instead of being centered by a different rule. */
	protected stampGlyph(
		ctx: CanvasRenderingContext2D,
		glyph: NoteGlyph,
		color: string,
	): void {
		ctx.save();
		ctx.fillStyle = color;
		ctx.font = glyph.font;
		ctx.textAlign = 'left';
		ctx.textBaseline = 'alphabetic';
		// Cover the original ink at partially transparent antialiased edges. A half-pixel
		// stroke grows the stamp by a quarter pixel, preserving hollow heads and fret counters.
		ctx.strokeStyle = color;
		ctx.lineWidth = 0.5;
		ctx.lineJoin = 'round';
		if (glyph.outline) {
			ctx.beginPath();
			glyph.outline.trace(ctx, glyph.x, glyph.y);
			ctx.stroke();
			ctx.fill();
		} else {
			ctx.strokeText(glyph.text, glyph.x, glyph.y);
			ctx.fillText(glyph.text, glyph.x, glyph.y);
		}
		ctx.restore();
	}
}
