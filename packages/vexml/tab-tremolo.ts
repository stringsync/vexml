import { Rect } from 'core/geometry';
import { Element, Metrics, Modifier, Stem, TabNote } from 'vexflow/core';

const TREMOLO_STROKE_GLYPH = '\uE220'; // tremolo1
const BUZZ_ROLL_GLYPH = '\uE22A'; // buzzRoll
const STROKE_HALF_PX = 3.75;

/**
 * Single-note `<tremolo>` on a TAB-only stave: draws slashes across the TAB stem when
 * rhythm stems are shown, and centered below the TAB stave under the fret when stemless.
 */
export class TabTremolo extends Modifier {
	readonly strokeCount: number;
	readonly unmeasured: boolean;
	private readonly scale: number;
	private readonly glyph: Element;
	private pinnedCenterY: number | null = null;
	private pinnedTop: number | null = null;
	private pinnedBottom: number | null = null;

	constructor(strokeCount: number, unmeasured = false, scale = 1) {
		super();
		this.strokeCount = unmeasured ? 1 : Math.max(1, strokeCount);
		this.unmeasured = unmeasured;
		this.scale = scale;
		this.position = Modifier.Position.BELOW;
		this.glyph = new Element();
		this.glyph.setFontSize(Metrics.get('Tremolo.fontSize') * scale);
		this.glyph.setText(unmeasured ? BUZZ_ROLL_GLYPH : TREMOLO_STROKE_GLYPH);
	}

	/** Whether this note draws a rhythm stem that can carry tremolo slashes. */
	isStemmed(note: TabNote): boolean {
		return note.hasStem() && note.getDuration() !== 'w';
	}

	/** Total vertical height of the stacked tremolo strokes. */
	blockHeight(): number {
		const spacing = Metrics.get('Tremolo.spacing') * this.scale;
		const m = this.glyph.getTextMetrics();
		const singleH = Math.max(
			(m.actualBoundingBoxAscent ?? 0) + (m.actualBoundingBoxDescent ?? 0),
			STROKE_HALF_PX * 2 * this.scale,
		);
		return (this.strokeCount - 1) * spacing + singleH;
	}

	/** Pin centered at `centerY` for stemless TAB notes (called by SystemFormatter). */
	pinCenter(centerY: number): void {
		const h = this.blockHeight();
		this.pinnedCenterY = centerY;
		this.pinnedTop = centerY - h / 2;
		this.pinnedBottom = centerY + h / 2;
	}

	/** Vertical ink span once pinned (stemless) or null when drawn on-stem. */
	inkVerticalBounds(): { top: number; bottom: number } | null {
		if (this.pinnedTop === null || this.pinnedBottom === null) {
			return null;
		}
		return { top: this.pinnedTop, bottom: this.pinnedBottom };
	}

	/** Full ink rectangle centered at `centerX` once pinned (stemless), or null. */
	inkRect(centerX: number): Rect | null {
		if (this.pinnedTop === null || this.pinnedBottom === null) {
			return null;
		}
		const w = Math.max(this.glyph.getWidth(), 10 * this.scale);
		return new Rect(
			centerX - w / 2,
			this.pinnedTop,
			w,
			this.pinnedBottom - this.pinnedTop,
		);
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		if (!(note instanceof TabNote)) {
			return;
		}
		const stemmed = this.isStemmed(note);
		let centerX: number;
		let centerY: number;

		if (stemmed) {
			const beam = note.getBeam();
			if (beam) {
				beam.postFormat();
			}
			centerX = note.getStemX();
			const { topY, baseY } = note.getStemExtents();
			const dir = note.getStemDirection();
			// Pull the center slightly away from any flag or beam at the stem tip.
			const hasTipOrnament = Boolean(beam) || note.hasFlag();
			const fraction = hasTipOrnament ? 0.42 : 0.5;
			centerY =
				dir === Stem.DOWN
					? baseY + (topY - baseY) * fraction
					: baseY - (baseY - topY) * fraction;
		} else {
			if (this.pinnedCenterY === null) {
				return;
			}
			centerX = note.getAbsoluteX();
			centerY = this.pinnedCenterY;
		}

		const spacing = Metrics.get('Tremolo.spacing') * this.scale;
		const m = this.glyph.getTextMetrics();
		const inkCenterOffset =
			((m.actualBoundingBoxRight ?? this.glyph.getWidth()) -
				(m.actualBoundingBoxLeft ?? 0)) /
			2;
		const baselineOffset =
			((m.actualBoundingBoxAscent ?? 0) - (m.actualBoundingBoxDescent ?? 0)) /
			2;
		const drawX = centerX - inkCenterOffset;

		const style = this.getStyle();
		const drawStrokes = () => {
			for (let i = 0; i < this.strokeCount; i++) {
				const strokeCenterY =
					centerY + (i - (this.strokeCount - 1) / 2) * spacing;
				this.glyph.renderText(ctx, drawX, strokeCenterY + baselineOffset);
			}
		};

		if (style?.fillStyle || style?.strokeStyle) {
			ctx.save();
			if (style.fillStyle) {
				ctx.setFillStyle(style.fillStyle);
			}
			if (style.strokeStyle) {
				ctx.setStrokeStyle(style.strokeStyle);
			}
			try {
				drawStrokes();
			} finally {
				ctx.restore();
			}
		} else {
			drawStrokes();
		}
	}
}
