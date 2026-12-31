import type { Key } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { type ModifierContext, Note } from 'vexflow/core';
import { CancellingKeySignature } from './cancelling-key-signature';
import {
	type CustomKeyAccidental,
	CustomKeySignature,
} from './custom-key-signature';
import { RecordingCanvasContext } from './recording-canvas-context';
import type { StaffKeySignature } from './staff-key-signature';

/* Right-side clearance (px) separating an inline key signature from the note that follows it. */
const INLINE_KEY_CLEARANCE = 6;

/** A mid-measure `<key>` change resolved to what vexflow draws inline. */
export interface MidKeySpec {
	beat: number;
	keySpec: string;
	cancelSpec: string | undefined;
	naturalsAfter: boolean;
	clef: string;
	custom: CustomKeyAccidental[];
	source?: Key;
}

/*
 * Zero-duration inline tickable for a mid-measure `<key>` change. Wraps
 * CancellingKeySignature or CustomKeySignature so cancellation naturals, clef-specific
 * accidental lines, custom key alterations, and staff-size scaling work identically to
 * measure-start keys.
 */
export class MidKeyNote extends Note {
	static override get CATEGORY(): string {
		return 'MidKeyNote';
	}

	readonly source: Key | null;
	private readonly keySignature: StaffKeySignature;

	constructor(spec: MidKeySpec) {
		super({ duration: 'b' });
		this.ignoreTicks = true;
		this.source = spec.source ?? null;
		this.keySignature =
			spec.custom.length > 0
				? new CustomKeySignature(spec.custom)
				: new CancellingKeySignature(
						spec.keySpec,
						spec.cancelSpec,
						spec.clef,
						spec.naturalsAfter,
					);
		this.keySignature.format();
		this.setWidth(this.keySignature.getWidth() + INLINE_KEY_CLEARANCE);
	}

	override addToModifierContext(_mc: ModifierContext): this {
		return this;
	}

	override preFormat(): this {
		const stave = this.getStave();
		if (stave) {
			this.keySignature.setStave(stave);
			this.keySignature.format();
			this.setWidth(this.keySignature.getWidth() + INLINE_KEY_CLEARANCE);
		}
		this.preFormatted = true;
		return this;
	}

	override draw(): void {
		const stave = this.checkStave();
		const ctx = stave.checkContext();
		this.setRendered();
		RecordingCanvasContext.withVoice(ctx, null, () => {
			ctx.openGroup('keysignature');
			try {
				this.keySignature.setStave(stave);
				this.keySignature.setX(this.getAbsoluteX());
				this.keySignature.setContext(ctx);
				this.keySignature.drawWithStyle();
			} finally {
				ctx.closeGroup();
			}
		});
	}

	/** Drawn boxes of the signature's accidentals in scratch space. */
	accidentalRects(): Rect[] {
		return this.getStave()
			? this.keySignature
					.getAccidentals()
					.map((acc) => new Rect(acc.x, acc.y, acc.w, acc.h))
			: [];
	}

	/** Drawn box of the inline key signature in scratch space, or null when nothing drew. */
	drawnRect(): Rect | null {
		const stave = this.getStave();
		if (!stave) {
			return null;
		}
		const accidentals = this.accidentalRects();
		if (accidentals.length > 0) {
			return accidentals.reduce((box, rect) => box.union(rect));
		}
		const w = this.keySignature.getWidth();
		if (w <= 0) {
			return null;
		}
		const top = stave.getYForLine(0);
		const bottom = stave.getYForLine(stave.getNumLines() - 1);
		return new Rect(this.getAbsoluteX(), top, w, Math.max(1, bottom - top));
	}
}
