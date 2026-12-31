import { Element, Modifier, Stem, TabNote } from 'vexflow/core';
import { SpacedBeam } from './spaced-beam';

const AUGMENTATION_DOT_GLYPH = '\uE1E7';
const STEM_DOT_GAP = 5;
const UNBEAMED_TIP_INSET = 4;
const BEAM_DOT_CLEARANCE = 6;
const DOT_SPACING = 2.5;
const FLAG_CLEARANCE = 2;

/**
 * Augmentation dot(s) placed beside a stemmed `TabNote`'s rhythm stem near its tip,
 * or tucked cleanly inside the beam when the note is beamed.
 */
export class TabStemDot extends Modifier {
	readonly count: number;
	private readonly scale: number;
	private readonly glyph: Element;

	constructor(count: number, scale = 1) {
		super();
		this.count = Math.max(1, count);
		this.scale = scale;
		this.position = Modifier.Position.RIGHT;
		this.glyph = new Element();
		this.glyph.setText(AUGMENTATION_DOT_GLYPH);
		if (scale !== 1) {
			this.glyph.setFontSize(this.glyph.fontSizeInPoints * scale);
		}
	}

	/** Width occupied by the dot(s) beyond the stem center. */
	dotSpanWidth(): number {
		const dotWidth = this.glyph.getWidth() || 4 * this.scale;
		return (
			STEM_DOT_GAP * this.scale +
			this.count * dotWidth +
			(this.count - 1) * DOT_SPACING * this.scale
		);
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote();
		this.setRendered();
		if (!(note instanceof TabNote) || !note.hasStem()) {
			return;
		}
		const dotWidth = this.glyph.getWidth() || 4 * this.scale;
		const dotSpacing = DOT_SPACING * this.scale;
		const { x, y } = this.dotOrigin(note);

		const style = this.getStyle();
		const paint = () => {
			for (let i = 0; i < this.count; i++) {
				this.glyph.renderText(ctx, x + i * (dotWidth + dotSpacing), y);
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
				paint();
			} finally {
				ctx.restore();
			}
		} else {
			paint();
		}
	}

	private dotOrigin(note: TabNote): { x: number; y: number } {
		const hasPrintedStem = note.getGlyphProps().stem !== false;
		if (!hasPrintedStem) {
			const ys = note.getYs();
			return {
				x:
					note.getAbsoluteX() + note.getWidth() / 2 + STEM_DOT_GAP * this.scale,
				y: ys[0] ?? note.getStemY(),
			};
		}
		const beam = note.getBeam();
		if (beam) {
			beam.postFormat();
		}
		const stemX = note.getStemX();
		const dir = note.getStemDirection();
		const { topY, baseY } = note.getStemExtents();

		let x = stemX + STEM_DOT_GAP * this.scale;
		if (!beam && note.hasFlag()) {
			const flag = (note as unknown as { flag?: Element }).flag;
			const flagWidth = flag?.getWidth() ?? 0;
			if (flagWidth > 0) {
				x =
					stemX +
					Math.max(
						STEM_DOT_GAP * this.scale,
						flagWidth + FLAG_CLEARANCE * this.scale,
					);
			}
		}

		let y: number;
		if (beam) {
			const beamY = beam.getBeamYToDraw();
			const beamWidth = beam.renderOptions.beamWidth;
			const beamCount = Math.max(1, note.getGlyphProps().beamCount ?? 1);
			const levelDist =
				beam instanceof SpacedBeam
					? beam.levelDistance()
					: beamWidth + 4 * this.scale;
			// Primary beam outer edge is beamY; additional levels stack inward in `dir`
			// (upward = -1 for Stem.DOWN, downward = +1 for Stem.UP).
			const innerBeamY =
				beamY + dir * (beamWidth + (beamCount - 1) * levelDist);
			const candidate = innerBeamY + dir * (BEAM_DOT_CLEARANCE * this.scale);
			// Clamp so the dot never crosses past the stave end of the stem.
			y =
				dir === Stem.DOWN
					? Math.max(baseY + 2 * this.scale, candidate)
					: Math.min(baseY - 2 * this.scale, candidate);
		} else {
			y =
				dir === Stem.DOWN
					? topY - UNBEAMED_TIP_INSET * this.scale
					: topY + UNBEAMED_TIP_INSET * this.scale;
		}
		return { x, y };
	}
}
