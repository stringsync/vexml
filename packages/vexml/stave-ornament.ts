import { type BoundingBox, Modifier, Ornament } from 'vexflow/core';

/* Minimum ink-to-ink clearance between an ornament glyph and its lower accidental. */
const LOWER_ACCIDENTAL_GAP = 5;

/*
 * An ornament that records whether MusicXML gave it an explicit placement side,
 * so multi-voice placement can put an unplaced lower-voice trill below the stave
 * without overriding an explicit placement="above".
 *
 * Also adds the ornament glyph's own descent to VexFlow's `accidentalLowerPadding`,
 * because VexFlow places the ornament baseline at `glyphY` without subtracting the
 * ornament's descent, causing descenders (slashed turns, mordent strokes) or tall
 * lower accidentals to crowd or collide with the ornament glyph.
 */
export class StaveOrnament extends Ornament {
	readonly explicitPlacement: boolean;

	constructor(type: string, placement: 'above' | 'below' | null = null) {
		super(type);
		this.explicitPlacement = placement === 'above' || placement === 'below';
		if (placement === 'below') {
			this.setPosition(Modifier.Position.BELOW);
		}
	}

	get isTrill(): boolean {
		return this.type === 'tr';
	}

	getLine(): number {
		return this.textLine;
	}

	override getBoundingBox(): BoundingBox {
		this.syncLowerAccidentalPadding();
		return super.getBoundingBox();
	}

	override draw(): void {
		this.syncLowerAccidentalPadding();
		super.draw();
	}

	private syncLowerAccidentalPadding(): void {
		if (!this.accidentalLower) {
			return;
		}
		const descent = Math.max(0, this.getTextMetrics().actualBoundingBoxDescent);
		this.renderOptions.accidentalLowerPadding = LOWER_ACCIDENTAL_GAP + descent;
	}
}
