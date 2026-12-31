import { Rect } from 'core/geometry';
import { Modifier } from 'vexflow/core';
import {
	STRING_NUMBER_DIGIT_RISE,
	STRING_NUMBER_FONT_SIZE,
	STRING_NUMBER_RADIUS,
	STRING_NUMBER_RING_WIDTH,
	TECHNICAL_ROW_GAP,
} from './constants';
import { TechnicalAnnotation } from './technical-annotation';

/* A <string> indicator: the string's number in a ring. */
export class StringNumberAnnotation extends TechnicalAnnotation {
	constructor(
		number: string,
		below: boolean,
		private readonly explicitPlacement = false,
		readonly scale = 1,
	) {
		super(number, below);
		this.setFontSize(STRING_NUMBER_FONT_SIZE * scale);
	}

	/** Place an unplaced string designation below the stave in lower-voice writing. */
	placeLowerVoiceBelow(): this {
		if (!this.explicitPlacement) {
			this.setBelow(true);
		}
		return this;
	}

	private radius(): number {
		return STRING_NUMBER_RADIUS * this.scale;
	}

	private ringStrokeWidth(): number {
		return Math.max(0.75, STRING_NUMBER_RING_WIDTH * this.scale);
	}

	private halfStrokeWidth(): number {
		return this.ringStrokeWidth() / 2;
	}

	override rowHeight(): number {
		return 2 * this.radius() + TECHNICAL_ROW_GAP * this.scale;
	}

	override inkVerticalBounds(): { top: number; bottom: number } | null {
		if (!this.isPinned()) {
			return null;
		}
		const halfStroke = this.halfStrokeWidth();
		return {
			top: this.baselineY - 2 * this.radius() - halfStroke,
			bottom: this.baselineY + halfStroke,
		};
	}

	override inkHalfWidth(): number {
		return Math.max(
			this.getWidth() / 2,
			this.radius() + this.halfStrokeWidth(),
		);
	}

	/* The ring fills its whole row, so its center is one radius up from the row's bottom. */
	private ringCenterY(): number {
		return this.baselineY - this.radius();
	}

	/* The digit sits inside the ring, not on the row's baseline. */
	protected override textBaselineY(): number {
		return this.ringCenterY() + STRING_NUMBER_DIGIT_RISE * this.scale;
	}

	/** Outer ink bounds of the circled string number once pinned. */
	override inkRect(): Rect {
		const r = this.radius() + this.ringStrokeWidth() / 2;
		let centerX = this.getX() + this.getWidth() / 2;
		if (!this.isRendered() && this.note) {
			centerX = this.note.getModifierStartXY(
				Modifier.Position.ABOVE,
				this.index,
			).x;
		}
		const centerY = this.ringCenterY();
		return new Rect(centerX - r, centerY - r, 2 * r, 2 * r);
	}

	override draw(): void {
		const ctx = this.checkContext();
		ctx.openGroup('vexml-string-number');
		try {
			super.draw();
			ctx.beginPath();
			ctx.arc(
				this.getX() + this.getWidth() / 2,
				this.ringCenterY(),
				this.radius(),
				0,
				2 * Math.PI,
				false,
			);
			ctx.setLineWidth(this.ringStrokeWidth());
			ctx.stroke();
		} finally {
			ctx.closeGroup();
		}
	}
}
