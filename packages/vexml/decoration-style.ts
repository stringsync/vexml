import type { Rect } from 'core/geometry';
import type { Decoratable } from './decoration';
import type { GlyphColorChannel } from './glyph-color-overrides';
import type { LayerKind } from './layer';

/*
 * The varying half of a decoration kind: which overlay it paints on and how one target is
 * stamped. The store/repaint machinery lives in DefaultDecoration, written once: a new kind of
 * decoration is a new style, not a new store.
 */
export interface DecorationStyle {
	readonly placement: LayerKind;
	/** When set and supported by the host, glyph-backed targets recolor directly on the base
	 * surface under this paint-time channel instead of stamping an overlay copy over black ink. */
	readonly glyphChannel?: GlyphColorChannel;
	draw(ctx: CanvasRenderingContext2D, target: Decoratable, color: string): void;
	/* The score-space region draw() can touch for this target, padding included: the region a
	 * repaint clears and clips to when this target changes. */
	bounds(target: Decoratable): Rect;
}
