import type { Time } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { type ModifierContext, Note, TimeSignature } from 'vexflow/core';
import {
	ExtendedTimeSignature,
	type ExtendedTimeSpec,
} from './extended-time-signature';
import { RecordingCanvasContext } from './recording-canvas-context';
import { scaleTimeSignature } from './staff-scaled-signatures';

/* Right-side clearance (px) separating an inline time signature from the note that follows it. */
const INLINE_TIME_CLEARANCE = 6;

/** A mid-measure `<time>` change resolved to what vexflow draws inline. */
export interface MidTimeSpec {
	beat: number;
	spec: string;
	extended: ExtendedTimeSpec | null;
	source?: Time;
}

/*
 * Zero-duration inline tickable for a mid-measure `<time>` change. Wraps TimeSignature or
 * ExtendedTimeSignature and scales plain signatures with the stave's `staff-size`.
 */
export class MidTimeNote extends Note {
	static override get CATEGORY(): string {
		return 'MidTimeNote';
	}

	readonly source: Time | null;
	private readonly timeSignature: TimeSignature;
	private scaled = false;

	constructor(spec: MidTimeSpec) {
		super({ duration: 'b' });
		this.ignoreTicks = true;
		this.source = spec.source ?? null;
		this.timeSignature = spec.extended
			? new ExtendedTimeSignature(spec.extended)
			: new TimeSignature(spec.spec);
		this.setWidth(this.timeSignature.getWidth() + INLINE_TIME_CLEARANCE);
	}

	override addToModifierContext(_mc: ModifierContext): this {
		return this;
	}

	override preFormat(): this {
		const stave = this.getStave();
		if (stave && !this.scaled) {
			scaleTimeSignature(this.timeSignature, stave);
			this.scaled = true;
			this.setWidth(this.timeSignature.getWidth() + INLINE_TIME_CLEARANCE);
		}
		this.preFormatted = true;
		return this;
	}

	override draw(): void {
		const stave = this.checkStave();
		const ctx = stave.checkContext();
		this.setRendered();
		RecordingCanvasContext.withVoice(ctx, null, () => {
			ctx.openGroup('timesignature');
			try {
				this.timeSignature.drawAt(ctx, stave, this.getAbsoluteX());
			} finally {
				ctx.closeGroup();
			}
		});
	}

	/** Drawn box of the inline time signature in scratch space, or null when nothing drew. */
	drawnRect(): Rect | null {
		const stave = this.getStave();
		const w = this.timeSignature.getWidth();
		if (!stave || w <= 0) {
			return null;
		}
		const top = stave.getYForLine(0);
		const bottom = stave.getYForLine(stave.getNumLines() - 1);
		return new Rect(this.getAbsoluteX(), top, w, Math.max(1, bottom - top));
	}
}
