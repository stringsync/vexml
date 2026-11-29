import { Element, type NoteHead, StaveNote, Stem } from 'vexflow/core';
import { CUE_HEAD_SCALE } from './cue-note';
import {
	drawVisibleNoteHeads,
	NO_HIDDEN_NOTE_HEADS,
	trimFormatterRightShiftOverlap,
	type VexmlNoteOverrides,
} from './vexml-overrides';

const NO_CUE_NOTE_HEADS: ReadonlySet<number> = new Set();
const NO_NOTE_HEAD_SCALES: ReadonlyMap<number, number> = new Map();

/* A StaveNote carrying vexml's dot gap, ledger-line, hidden-notehead, and per-head sizing choices. */
export class VexmlStaveNote extends StaveNote implements VexmlNoteOverrides {
	/* Added to vexflow's indent before the first dot. */
	extraDotGap = 0;

	/* False for print-leger="no": the head sits off the stave without its ledger lines. */
	ledgerLinesShown = true;

	/* Chord member indices with <notehead>none</notehead>: omit the head glyph while keeping modifiers. */
	hiddenNoteHeads: ReadonlySet<number> = NO_HIDDEN_NOTE_HEADS;

	/* Chord member indices with <cue/> or <type size="cue"> sharing a stem with full-sized heads. */
	cueNoteHeads: ReadonlySet<number> = NO_CUE_NOTE_HEADS;

	/* Per-member head scale overrides (mixed cue heads or `<type size="large">` heads). */
	noteHeadScales: ReadonlyMap<number, number> = NO_NOTE_HEAD_SCALES;

	/* Scale factor for the flag when every head in the chord is `<type size="large">`. */
	flagScale = 1;

	/* Sounding semitone alteration per key (0 natural, 1 sharp, -1 flat), for altered-unison checks. */
	keyAlters: readonly (number | undefined)[] = [];

	/* Shift already reflected in xShift, trimmed from modRightPx so VexFlow's formatter doesn't double-count it. */
	formatterRightShiftOverlap = 0;

	/* True for `<stem>double</stem>`: draw a second stem (and flag when unbeamed) in the opposite direction. */
	doubleStem = false;

	override buildNoteHeads(): NoteHead[] {
		const heads = super.buildNoteHeads();
		if (this.hasScaledHeads()) {
			this.applyNoteHeadScales();
		}
		return heads;
	}

	override buildFlag(): void {
		super.buildFlag();
		if (this.flagScale && this.flagScale !== 1 && this.hasFlag()) {
			this.flag.setFontSize(this.fontSizeInPoints * this.flagScale);
		}
	}

	override getGlyphWidth(): number {
		if (this.hasScaledHeads()) {
			let widest = 0;
			for (const head of this.noteHeads) {
				widest = Math.max(widest, head.getWidth());
			}
			if (widest > 0) {
				return widest;
			}
		}
		return super.getGlyphWidth();
	}

	/*
	 * Scale cue-sized or large chord members and align narrower heads to the shared stem
	 * (left-aligned on down-stems, right-aligned on up-stems, centered when stemless).
	 */
	applyNoteHeadScales(): void {
		if (!this.hasScaledHeads()) {
			return;
		}
		if (this.noteHeadScales.size > 0) {
			for (const [index, scale] of this.noteHeadScales) {
				const head = this.noteHeads[index];
				if (head) {
					head.setFontSize(this.fontSizeInPoints * scale);
				}
			}
		} else {
			for (const index of this.cueNoteHeads) {
				const head = this.noteHeads[index];
				if (head) {
					head.setFontSize(this.fontSizeInPoints * CUE_HEAD_SCALE);
				}
			}
		}
		this.positionScaledNoteHeads();
	}

	applyCueNoteHeads(): void {
		this.applyNoteHeadScales();
	}

	private hasScaledHeads(): boolean {
		return this.noteHeadScales?.size > 0 || this.cueNoteHeads?.size > 0;
	}

	private scaledHeadDelta(index: number): number {
		const head = this.noteHeads[index];
		if (!head || !this.hasScaledHeads()) {
			return 0;
		}
		return Math.max(0, this.getGlyphWidth() - head.getWidth());
	}

	private scaledHeadShift(index: number): number {
		const delta = this.scaledHeadDelta(index);
		if (delta === 0) {
			return 0;
		}
		if (!this.hasStem()) {
			return delta / 2;
		}
		return this.getStemDirection() === Stem.UP ? delta : 0;
	}

	private positionScaledNoteHeads(): void {
		if (!this.hasScaledHeads()) {
			return;
		}
		for (let index = 0; index < this.noteHeads.length; index++) {
			const head = this.noteHeads[index];
			if (head) {
				head.setXShift(this.scaledHeadShift(index));
			}
		}
	}

	override getLeftParenthesisPx(index: number): number {
		const base = super.getLeftParenthesisPx(index);
		const head = this.noteHeads[index];
		if (!head || head.isDisplaced() || !this.hasScaledHeads()) {
			return base;
		}
		return base - this.scaledHeadShift(index);
	}

	override getRightParenthesisPx(index: number): number {
		const base = super.getRightParenthesisPx(index);
		const head = this.noteHeads[index];
		if (!head || head.isDisplaced() || !this.hasScaledHeads()) {
			return base;
		}
		return base - (this.scaledHeadDelta(index) - this.scaledHeadShift(index));
	}

	override draw(): void {
		if (this.hasScaledHeads()) {
			this.positionScaledNoteHeads();
		}
		super.draw();
		if (this.doubleStem && this.hasStem()) {
			this.drawOppositeStem();
		}
	}

	private drawOppositeStem(): void {
		const ctx = this.checkContext();
		const ys = this.getYs();
		if (ys.length === 0) {
			return;
		}
		const opposite = this.getStemDirection() === Stem.UP ? Stem.DOWN : Stem.UP;
		const x =
			opposite === Stem.UP
				? this.getNoteHeadEndX() - Stem.WIDTH / 2
				: this.getNoteHeadBeginX() + Stem.WIDTH / 2;
		const second = new Stem({
			xBegin: x,
			xEnd: x,
			yTop: Math.min(...ys),
			yBottom: Math.max(...ys),
			stemExtension: 0,
			stemDirection: opposite,
		});
		const primaryStyle = this.getStem()?.getStyle();
		if (primaryStyle) {
			second.setStyle(primaryStyle);
		}
		const drawFlag = this.shouldDrawFlag();
		if (drawFlag) {
			second.adjustHeightForFlag();
		}
		ctx.openGroup('stavenote');
		second.setContext(ctx).drawWithStyle();
		if (drawFlag) {
			const upCode = this.glyphProps.codeFlagUp;
			if (upCode) {
				const code =
					opposite === Stem.UP
						? upCode
						: String.fromCharCode(upCode.charCodeAt(0) + 1);
				const flag = new Element('StaveNote.flag').setText(code);
				const flagStyle = this.flag?.getStyle();
				if (flagStyle) {
					flag.setStyle(flagStyle);
				}
				const ext = second.getExtents();
				ctx.openGroup('flag');
				flag.renderText(ctx, x, ext.topY);
				ctx.closeGroup();
			}
		}
		ctx.closeGroup();
	}

	override getFirstDotPx(): number {
		return super.getFirstDotPx() + this.extraDotGap;
	}

	override getMetrics() {
		return trimFormatterRightShiftOverlap(
			super.getMetrics(),
			this.formatterRightShiftOverlap,
		);
	}

	override drawLedgerLines(): void {
		if (this.ledgerLinesShown) {
			super.drawLedgerLines();
		}
	}

	override drawNoteHeads(): void {
		if (this.hiddenNoteHeads.size === 0) {
			super.drawNoteHeads();
			return;
		}
		drawVisibleNoteHeads(this, this.hiddenNoteHeads);
	}
}
