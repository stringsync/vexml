import { Rect } from 'core/geometry';
import { Element, Modifier, TabNote } from 'vexflow/core';
import { FINGERING_FONT_SIZE } from './constants';

export type TabMarkSide = 'above' | 'below';
export type TabMarkKind = 'glyph' | 'text';
export type TabMarkAlign = 'edge' | 'center';

export interface TabMarkOptions {
	side: TabMarkSide;
	kind: TabMarkKind;
	/** Stacking priority from inner (closest to stave) to outer. */
	rank?: number;
	/** Vertical alignment mode when pinned on the first row ('center' for below-stave articulations). */
	align?: TabMarkAlign;
	italic?: boolean;
	bold?: boolean;
	fontSize?: number;
	explicitPlacement?: boolean;
	/** True for marks drawn as text/glyphs from <articulations>, <technical>, <fermata>, <ornaments>. */
	role?: 'technical' | 'articulation' | 'fermata' | 'ornament';
}

/**
 * A TAB-only playing mark (pick stroke, tap, fingering, pluck, articulation, fermata, or
 * ornament) pinned cleanly above or below a TAB stave by SystemFormatter.pinTabAnnotations.
 */
export class TabMark extends Modifier {
	readonly side: TabMarkSide;
	readonly kind: TabMarkKind;
	readonly rank: number;
	readonly align: TabMarkAlign;
	readonly explicitPlacement: boolean;
	readonly role: 'technical' | 'articulation' | 'fermata' | 'ornament';
	readonly glyphText: string;
	private readonly element: Element;
	private pinnedDrawY: number | null = null;
	private pinnedTop: number | null = null;
	private pinnedBottom: number | null = null;

	constructor(text: string, opts: TabMarkOptions) {
		super();
		this.glyphText = text;
		this.side = opts.side;
		this.kind = opts.kind;
		this.rank = opts.rank ?? 10;
		this.align = opts.align ?? 'edge';
		this.explicitPlacement = opts.explicitPlacement ?? false;
		this.role = opts.role ?? 'technical';
		this.position =
			opts.side === 'below' ? Modifier.Position.BELOW : Modifier.Position.ABOVE;

		const el = opts.kind === 'text' ? new Element('Annotation') : new Element();
		if (opts.kind === 'text') {
			el.setFontSize(opts.fontSize ?? FINGERING_FONT_SIZE);
			if (opts.bold) {
				el.fontWeight = 'bold';
			}
			if (opts.italic) {
				el.fontStyle = 'italic';
			}
		} else if (opts.fontSize !== undefined) {
			el.setFontSize(opts.fontSize);
		}
		el.setText(text);
		this.element = el;
	}

	/** Scale the glyph or text size for `<staff-size>` scaled TAB staves. */
	scaleFont(scale: number): this {
		if (scale !== 1) {
			this.element.setFontSize(this.element.fontSizeInPoints * scale);
		}
		return this;
	}

	/** Visual ink dimensions measured from the glyph/text metrics. */
	inkMetrics(): {
		width: number;
		height: number;
		ascent: number;
		descent: number;
		left: number;
		right: number;
	} {
		const m = this.element.getTextMetrics();
		const left = m.actualBoundingBoxLeft ?? 0;
		const right = m.actualBoundingBoxRight ?? this.element.getWidth();
		const ascent = m.actualBoundingBoxAscent ?? this.element.getHeight();
		const descent = m.actualBoundingBoxDescent ?? 0;
		const width = Math.max(left + right, this.element.getWidth());
		const height = Math.max(ascent + descent, 1);
		return { width, height, ascent, descent, left, right };
	}

	/** Pin so the mark's visual bottom sits at `bottomY` (used for above-stave marks). */
	pinBottom(bottomY: number): void {
		const m = this.inkMetrics();
		this.pinnedDrawY = bottomY - m.descent;
		this.pinnedBottom = bottomY;
		this.pinnedTop = bottomY - m.height;
	}

	/** Pin so the mark's visual top sits at `topY` (used for stacked below-stave marks). */
	pinTop(topY: number): void {
		const m = this.inkMetrics();
		this.pinnedDrawY = topY + m.ascent;
		this.pinnedTop = topY;
		this.pinnedBottom = topY + m.height;
	}

	/** Pin so the mark's visual vertical midpoint sits at `centerY` (used for below-stave articulations). */
	pinCenter(centerY: number): void {
		const m = this.inkMetrics();
		const top = centerY - m.height / 2;
		this.pinnedDrawY = top + m.ascent;
		this.pinnedTop = top;
		this.pinnedBottom = top + m.height;
	}

	/** Vertical ink span once pinned by SystemFormatter, or null beforehand. */
	inkVerticalBounds(): { top: number; bottom: number } | null {
		if (this.pinnedTop === null || this.pinnedBottom === null) {
			return null;
		}
		return { top: this.pinnedTop, bottom: this.pinnedBottom };
	}

	/** Full ink rectangle centered at `centerX` once pinned, or null beforehand. */
	inkRect(centerX: number): Rect | null {
		if (this.pinnedTop === null || this.pinnedBottom === null) {
			return null;
		}
		const { width, height } = this.inkMetrics();
		return new Rect(centerX - width / 2, this.pinnedTop, width, height);
	}

	override draw(): void {
		if (this.pinnedDrawY === null) {
			this.setRendered();
			return;
		}
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		const centerX =
			note instanceof TabNote
				? note.getAbsoluteX()
				: note.getModifierStartXY(this.position, this.index).x;
		const m = this.inkMetrics();
		// Align the visual ink center (not the font origin) to the fret center X.
		const inkCenterOffset = (m.right - m.left) / 2;
		const drawX = centerX - inkCenterOffset;
		const drawY = this.pinnedDrawY;

		const style = this.getStyle();
		if (style?.fillStyle || style?.strokeStyle) {
			ctx.save();
			if (style.fillStyle) {
				ctx.setFillStyle(style.fillStyle);
			}
			if (style.strokeStyle) {
				ctx.setStrokeStyle(style.strokeStyle);
			}
			try {
				this.element.renderText(ctx, drawX, drawY);
			} finally {
				ctx.restore();
			}
		} else {
			this.element.renderText(ctx, drawX, drawY);
		}
	}
}
