import type { Resource } from 'core/disposable';
import { Rect } from 'core/geometry';
import type { Decoratable, Decoration } from './decoration';
import type { DecorationStyle } from './decoration-style';
import type { ColoredGlyph } from './glyph-color-overrides';
import type { Layer } from './layer';
import type { LayerHost } from './layer-host';

/*
 * The production Decoration: an active set (which elements are decorated, in what color) painted
 * onto one score-space overlay layer in the style's placement, or recolored directly at paint time
 * on the base surface when the style names a glyph channel and the host supports it.
 *
 * A change repaints only the changed target's bounds, not the whole layer. The layer spans the
 * entire engraved score, so a full-bitmap clear per toggle is O(score area): ~100ms on a long
 * multi-part score, which made hover halos visibly lag. Overlapping neighbors still survive an
 * off(): every active decoration intersecting the cleared region is redrawn into it, clipped to
 * the region so nothing outside it is double-painted. The layer is created lazily on the first
 * overlay decoration, so an undecorated (or paint-time-only) score never allocates an overlay.
 */
export class DefaultDecoration implements Decoration, Resource {
	private readonly active = new Map<Decoratable, string>();
	private layer: Layer | null = null;

	constructor(
		private readonly host: LayerHost,
		private readonly style: DecorationStyle,
	) {}

	set(target: Decoratable, color: string | null): void {
		// No-op sets (same color again, or off() while already off) skip the repaint.
		if ((this.active.get(target) ?? null) === color) {
			return;
		}
		if (color === null) {
			this.active.delete(target);
		} else {
			this.active.set(target, color);
		}
		if (this.usesPaintTime(target)) {
			this.syncPaintTime();
			return;
		}
		this.repaint(this.style.bounds(target));
	}

	has(target: Decoratable): boolean {
		return this.active.has(target);
	}

	/* Turn every decoration off at once, its layer dropped until the next one: a live render
	 * swapping in another render's elements, which the old ones' colors don't name. */
	clear(): void {
		this.dispose();
	}

	dispose(): void {
		if (this.style.glyphChannel && this.host.setGlyphColors) {
			this.host.setGlyphColors(this.style.glyphChannel, []);
		}
		this.layer?.dispose();
		this.layer = null;
		this.active.clear();
	}

	private usesPaintTime(target: Decoratable): boolean {
		if (!this.style.glyphChannel || !this.host.setGlyphColors) {
			return false;
		}
		const glyphs = target.getColorGlyphs?.();
		return glyphs !== undefined && glyphs !== null;
	}

	private syncPaintTime(): void {
		const channel = this.style.glyphChannel;
		if (!channel || !this.host.setGlyphColors) {
			return;
		}
		const entries: ColoredGlyph[] = [];
		for (const [target, color] of this.active) {
			const glyphs = target.getColorGlyphs?.();
			if (!glyphs || glyphs.length === 0) {
				continue;
			}
			const bounds = this.style.bounds(target);
			for (const glyph of glyphs) {
				entries.push({
					text: glyph.text,
					x: glyph.x,
					y: glyph.y,
					bounds,
					color,
				});
			}
		}
		this.host.setGlyphColors(channel, entries);
	}

	// Clear the dirty region and redraw the active overlay decorations that intersect it, clipped
	// to it. The region is snapped outward to whole CSS px so the clear and the clip cut on full
	// pixels (a fractional edge would leave antialiasing seams where a neighbor crosses the boundary).
	private repaint(dirty: Rect): void {
		this.layer ??= this.host.createLayer(this.style.placement);
		const ctx = this.layer.ctx;
		const x = Math.floor(dirty.x) - 1;
		const y = Math.floor(dirty.y) - 1;
		const w = Math.ceil(dirty.right) + 1 - x;
		const h = Math.ceil(dirty.bottom) + 1 - y;
		const region = new Rect(x, y, w, h);
		ctx.save();
		ctx.beginPath();
		ctx.rect(x, y, w, h);
		ctx.clip();
		ctx.clearRect(x, y, w, h);
		for (const [target, color] of this.active) {
			if (this.usesPaintTime(target)) {
				continue;
			}
			if (this.style.bounds(target).intersects(region)) {
				this.style.draw(ctx, target, color);
			}
		}
		ctx.restore();
	}
}
