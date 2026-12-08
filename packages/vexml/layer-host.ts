import type { ColoredGlyph, GlyphColorChannel } from './glyph-color-overrides';
import type { Layer, LayerKind } from './layer';

/* The minimal seam for making a drawing layer: what Decorations needs from the stage (it draws
 * on its own content layer or recolors engraved glyphs directly at paint time). Stage satisfies
 * it; a unit test injects a fake whose layer carries a recording context. */
export interface LayerHost {
	createLayer(kind: LayerKind, zIndex?: number): Layer;
	/* Optional paint-time glyph recolor channel on the base surface, avoiding overlay AA bleed. */
	setGlyphColors?(
		channel: GlyphColorChannel,
		entries: readonly ColoredGlyph[],
	): void;
}
