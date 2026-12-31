import {
	Accidental,
	type BoundingBox,
	Element,
	Modifier,
	Ornament,
} from 'vexflow/core';

/* Minimum ink-to-ink clearance between an ornament glyph and its lower accidental. */
const LOWER_ACCIDENTAL_GAP = 5;
/* Ink-to-ink vertical air between stacked same-side ornament accidentals. */
const STACKED_ACCIDENTAL_GAP = 4;
// SMuFL accidentalParensLeft/Right and accidentalBracketLeft/Right editorial wrappers.
const ACCIDENTAL_PARENS_LEFT = '\uE26A';
const ACCIDENTAL_PARENS_RIGHT = '\uE26B';
const ACCIDENTAL_BRACKET_LEFT = '\uE26C';
const ACCIDENTAL_BRACKET_RIGHT = '\uE26D';

/**
 * Resolve a VexFlow accidental code to its SMuFL glyph text, wrapped in editorial
 * brackets (`bracket="yes"`) or parentheses (`parentheses="yes"`) when requested.
 */
export function formatAccidentalMarkText(
	code: string,
	mark: { getAttribute(name: string): string | null },
): string {
	const text = new Accidental(code).getText();
	if (mark.getAttribute('bracket') === 'yes') {
		return ACCIDENTAL_BRACKET_LEFT + text + ACCIDENTAL_BRACKET_RIGHT;
	}
	if (mark.getAttribute('parentheses') === 'yes') {
		return ACCIDENTAL_PARENS_LEFT + text + ACCIDENTAL_PARENS_RIGHT;
	}
	return text;
}

/*
 * An ornament that records whether MusicXML gave it an explicit placement side,
 * so multi-voice placement can put an unplaced lower-voice trill below the stave
 * without overriding an explicit placement="above".
 *
 * Also adds the ornament glyph's own descent to VexFlow's `accidentalLowerPadding`,
 * because VexFlow places the ornament baseline at `glyphY` without subtracting the
 * ornament's descent, causing descenders (slashed turns, mordent strokes) or tall
 * lower accidentals to crowd or collide with the ornament glyph.
 *
 * Supports multiple same-side accidentals stacked vertically centered on the ornament
 * (e.g. a turn with two `placement="above"` accidental-marks) and pre-formatted SMuFL
 * text (editorial brackets / parentheses).
 */
export class StaveOrnament extends Ornament {
	readonly explicitPlacement: boolean;
	private readonly extraUpperAccidentals: Element[] = [];
	/* Lower accidentals above the bottommost `this.accidentalLower`, ordered top-to-bottom
	 * (closest to the ornament first). */
	private readonly extraLowerAccidentals: Element[] = [];
	private staffScale = 1;
	private stackShiftY = 0;

	constructor(type: string, placement: 'above' | 'below' | null = null) {
		super(type);
		this.explicitPlacement = placement === 'above' || placement === 'below';
		if (placement === 'below') {
			this.setPosition(Modifier.Position.BELOW);
		}
	}

	/** Vertical stacking shift (px) applied on top of text-line placement. */
	setStackShiftY(shift: number): void {
		this.stackShiftY = shift;
		this.setLayoutShiftY(shift);
	}

	getStackShiftY(): number {
		return this.stackShiftY;
	}

	get isTrill(): boolean {
		return this.type === 'tr';
	}

	getLine(): number {
		return this.textLine;
	}

	/** All upper accidental glyph strings in bottom-to-top order (closest to ornament first). */
	get upperAccidentalTexts(): readonly string[] {
		if (!this.accidentalUpper) {
			return [];
		}
		return [
			this.accidentalUpper.getText(),
			...this.extraUpperAccidentals.map((el) => el.getText()),
		];
	}

	/** All lower accidental glyph strings in top-to-bottom order (closest to ornament first). */
	get lowerAccidentalTexts(): readonly string[] {
		if (!this.accidentalLower) {
			return [];
		}
		return [
			...this.extraLowerAccidentals.map((el) => el.getText()),
			this.accidentalLower.getText(),
		];
	}

	/** Attach an upper accidental, stacking upward when the ornament already carries one. */
	addUpperAccidental(code: string, text?: string): this {
		const el = new Element().setText(text ?? new Accidental(code).getText());
		if (!this.accidentalUpper) {
			this.accidentalUpper = el;
		} else {
			this.extraUpperAccidentals.push(el);
		}
		return this;
	}

	/** Attach a lower accidental, stacking downward when the ornament already carries one. */
	addLowerAccidental(code: string, text?: string): this {
		const el = new Element().setText(text ?? new Accidental(code).getText());
		if (!this.accidentalLower) {
			this.accidentalLower = el;
		} else {
			// Keep the newest (bottommost) mark in VexFlow's `accidentalLower` slot so
			// VexFlow anchors the bottom of the stack above the notehead and lifts the
			// ornament by the full lower stack height via `accidentalLowerPadding`.
			this.extraLowerAccidentals.push(this.accidentalLower);
			this.accidentalLower = el;
		}
		return this;
	}

	/** Size the attached accidentals, and the air around them, to a scaled stave. */
	scaleAccidentals(ratio: number): void {
		this.staffScale *= ratio;
		this.renderOptions.accidentalUpperPadding *= ratio;
		this.renderOptions.accidentalLowerPadding *= ratio;
		for (const el of [
			this.accidentalUpper,
			this.accidentalLower,
			...this.extraUpperAccidentals,
			...this.extraLowerAccidentals,
		]) {
			el?.setFontSize(el.fontSizeInPoints * ratio);
		}
	}

	private get lowerGap(): number {
		return LOWER_ACCIDENTAL_GAP * this.staffScale;
	}

	private get stackedGap(): number {
		return STACKED_ACCIDENTAL_GAP * this.staffScale;
	}

	override getBoundingBox(): BoundingBox {
		this.syncLowerAccidentalPadding();
		let bounds = super.getBoundingBox();
		for (const { element, x, y } of this.extraAccidentalPositions()) {
			bounds = bounds.mergeWith(element.getTextInk(x, y));
		}
		return bounds;
	}

	override draw(): void {
		this.syncLowerAccidentalPadding();
		super.draw();
		const extras = this.extraAccidentalPositions();
		if (extras.length === 0) {
			return;
		}
		const ctx = this.checkContext();
		const clsAttribute = this.getAttribute('class');
		ctx.openGroup(
			`ornament${clsAttribute ? ` ${clsAttribute}` : ''}`,
			this.getAttribute('id'),
		);
		for (const { element, x, y } of extras) {
			element.renderText(ctx, x, y);
		}
		ctx.closeGroup();
	}

	private syncLowerAccidentalPadding(): void {
		if (!this.accidentalLower) {
			return;
		}
		const descent = Math.max(0, this.getTextMetrics().actualBoundingBoxDescent);
		let extraHeight = 0;
		for (const el of this.extraLowerAccidentals) {
			const ink = el.getTextInk(0, 0);
			extraHeight += (ink.h > 0 ? ink.h : el.getHeight()) + this.stackedGap;
		}
		this.renderOptions.accidentalLowerPadding =
			this.lowerGap + descent + extraHeight;
	}

	private extraAccidentalPositions(): Array<{
		element: Element;
		x: number;
		y: number;
	}> {
		if (
			this.extraUpperAccidentals.length === 0 &&
			this.extraLowerAccidentals.length === 0
		) {
			return [];
		}
		const positions: Array<{ element: Element; x: number; y: number }> = [];
		const centered =
			this.position === Modifier.Position.ABOVE ||
			this.position === Modifier.Position.BELOW;
		const glyphX = this.x + (centered ? this.width / 2 : 0);
		const centerX = glyphX + this.xShift;

		if (this.accidentalUpper && this.extraUpperAccidentals.length > 0) {
			const firstX = centerX - this.accidentalUpper.getWidth() / 2;
			const firstY =
				this.y +
				this.yShift -
				this.getHeight() -
				this.renderOptions.accidentalUpperPadding -
				this.accidentalUpper.getTextMetrics().actualBoundingBoxDescent;
			const firstInk = this.accidentalUpper.getTextInk(firstX, firstY);
			let cursorTop =
				firstInk.h > 0 ? firstInk.y : firstY - this.accidentalUpper.getHeight();
			for (const el of this.extraUpperAccidentals) {
				const ink = el.getTextInk(0, 0);
				const x =
					ink.w > 0
						? centerX - (ink.x + ink.w / 2)
						: centerX - el.getWidth() / 2;
				const y =
					ink.h > 0
						? cursorTop - this.stackedGap - (ink.y + ink.h)
						: cursorTop - this.stackedGap;
				positions.push({ element: el, x, y });
				cursorTop = ink.h > 0 ? y + ink.y : y - el.getHeight();
			}
		}

		if (this.accidentalLower && this.extraLowerAccidentals.length > 0) {
			// `this.y` sits at `glyphY + offset`, where `glyphY` was shifted up from the
			// bottommost `accidentalLower` baseline by `accidentalLower.getHeight() +
			// accidentalLowerPadding`. Stack `extraLowerAccidentals` downward from just
			// beneath the ornament glyph's ink bottom.
			const ornInk = this.getTextInk(this.x, this.y);
			let cursorBottom =
				ornInk.h > 0
					? ornInk.y + ornInk.h
					: this.y +
						Math.max(0, this.getTextMetrics().actualBoundingBoxDescent);
			for (const el of this.extraLowerAccidentals) {
				const ink = el.getTextInk(0, 0);
				const x =
					ink.w > 0
						? centerX - (ink.x + ink.w / 2)
						: centerX - el.getWidth() / 2;
				const y =
					ink.h > 0
						? cursorBottom + this.lowerGap - ink.y
						: cursorBottom + this.lowerGap + el.getHeight();
				positions.push({ element: el, x, y });
				cursorBottom = ink.h > 0 ? y + ink.y + ink.h : y;
			}
		}

		return positions;
	}
}
