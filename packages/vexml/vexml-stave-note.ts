import {
	BoundingBox,
	Element,
	Modifier,
	type NoteHead,
	type NoteMetrics,
	StaveNote,
	Stem,
	VexFlow,
} from 'vexflow/core';
import { chordParenthesisPx } from './chord-parenthesis';
import { LYRIC_PADDING } from './constants';
import { CUE_HEAD_SCALE } from './cue-note';
import { isLyricMark } from './lyric-mark';
import {
	drawVisibleNoteHeads,
	NO_HIDDEN_NOTE_HEADS,
	trimFormatterRightShiftOverlap,
	type VexmlNoteOverrides,
	withBrushOrnamentRoom,
} from './vexml-overrides';

const NO_CUE_NOTE_HEADS: ReadonlySet<number> = new Set();
const NO_NOTE_HEAD_SCALES: ReadonlyMap<number, number> = new Map();

/*
 * Modern heads for the note values longer than a breve, keyed by vexflow duration. vexflow
 * draws these in black mensural style (a filled head, the longa without a stem); in modern
 * notation a long is a breve head (noteheadDoubleWhole) and a maxima a wider open head
 * (mensuralNoteheadMaximaWhite), each with a stem on its right side, as MuseScore and
 * LilyPond draw them.
 */
const LONG_HEADS: Readonly<
	Record<string, { readonly modern: string; readonly mensural: string }>
> = {
	'1/4': {
		modern: VexFlow.Glyphs.noteheadDoubleWhole,
		mensural: VexFlow.Glyphs.mensuralNoteheadLongaBlack,
	},
	'1/8': {
		modern: VexFlow.Glyphs.mensuralNoteheadMaximaWhite,
		mensural: VexFlow.Glyphs.mensuralNoteheadMaximaBlack,
	},
};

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

	/* This note's share of full size on a `<staff-size>` stave (see StaffScaler). */
	staffScale = 1;

	/* Sounding semitone alteration per key (0 natural, 1 sharp, -1 flat), for altered-unison checks. */
	keyAlters: readonly (number | undefined)[] = [];

	/* Shift already reflected in xShift, trimmed from modRightPx so VexFlow's formatter doesn't double-count it. */
	formatterRightShiftOverlap = 0;

	/* Least px from this note's left edge to the next onset, for a hairpin that needs the room (see wedgeRoomOf). */
	wedgeRoom = 0;

	/* `<stem>double</stem>`: vexflow draws one stem per note, so the opposite stem (and its flag when unbeamed) is drawn here. */
	doubleStem = false;

	/* True on non-tip halves of an unbeamed cross-staff chord: the tip note draws the one shared stem and flag. */
	suppressStemAndFlag = false;

	/* Far-staff notehead Y for an unbeamed cross-staff chord's shared stem (bottommost Y for up-stems, topmost Y for down-stems). */
	crossStaffStemBaseY: number | null = null;

	constructor(...args: ConstructorParameters<typeof StaveNote>) {
		super(...args);
		const head = this.noteType === 'n' ? LONG_HEADS[this.duration] : undefined;
		if (head) {
			this.glyphProps = {
				...this.glyphProps,
				codeHead: head.modern,
				stem: true,
			};
			// Only the plain head: a key-suffix shape (x, diamond, ...) keeps its own glyph.
			for (const props of this.keyProps) {
				if (props.code === head.mensural) {
					props.code = head.modern;
				}
			}
			this.reset();
		}
	}

	override getFontScale(): number {
		// VexFlow reads the scale while constructing the note, before the field is set.
		return super.getFontScale() * (this.staffScale ?? 1);
	}

	/* A long or maxima hangs its stem from the head's right edge, whichever way it points. */
	override getStemX(): number {
		const head =
			this.noteType === 'n' && LONG_HEADS[this.duration]
				? this.noteHeads[0]
				: undefined;
		if (!head) {
			return super.getStemX();
		}
		return (
			this.getNoteHeadBeginX() +
			head.getXShift() +
			head.getWidth() -
			Stem.WIDTH / 2
		);
	}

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

	private singleLeftParenthesisPx(index: number): number {
		const base = super.getLeftParenthesisPx(index);
		const head = this.noteHeads[index];
		if (!head || head.isDisplaced() || !this.hasScaledHeads()) {
			return base;
		}
		return base - this.scaledHeadShift(index);
	}

	private singleRightParenthesisPx(index: number): number {
		const base = super.getRightParenthesisPx(index);
		const head = this.noteHeads[index];
		if (!head || head.isDisplaced() || !this.hasScaledHeads()) {
			return base;
		}
		return base - (this.scaledHeadDelta(index) - this.scaledHeadShift(index));
	}

	override getLeftParenthesisPx(index: number): number {
		return chordParenthesisPx(this, index, Modifier.Position.LEFT, (i) =>
			this.singleLeftParenthesisPx(i),
		);
	}

	override getRightParenthesisPx(index: number): number {
		return chordParenthesisPx(this, index, Modifier.Position.RIGHT, (i) =>
			this.singleRightParenthesisPx(i),
		);
	}

	override hasFlag(): boolean {
		return !this.suppressStemAndFlag && super.hasFlag();
	}

	override drawStem(stemOptions?: Parameters<StaveNote['drawStem']>[0]): void {
		if (this.suppressStemAndFlag) {
			return;
		}
		if (this.crossStaffStemBaseY !== null && this.stem) {
			const { yTop, yBottom } = this.getNoteHeadBounds();
			const stem = this.stem as Stem & {
				stemUpYOffset: number;
				stemDownYOffset: number;
				stemUpYBaseOffset: number;
				stemDownYBaseOffset: number;
			};
			this.stem.setOptions({
				stemUpYOffset: stem.stemUpYOffset,
				stemDownYOffset: stem.stemDownYOffset,
				stemUpYBaseOffset:
					this.getStemDirection() === Stem.UP
						? this.crossStaffStemBaseY - yBottom
						: stem.stemUpYBaseOffset,
				stemDownYBaseOffset:
					this.getStemDirection() === Stem.DOWN
						? this.crossStaffStemBaseY - yTop
						: stem.stemDownYBaseOffset,
			});
		}
		super.drawStem(stemOptions);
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

	private buildOppositeStem(x: number): Stem | null {
		if (!this.doubleStem || !this.hasStem()) {
			return null;
		}
		const ys = this.getYs();
		if (ys.length === 0) {
			return null;
		}
		const opposite = this.getStemDirection() === Stem.UP ? Stem.DOWN : Stem.UP;
		const second = new Stem({
			xBegin: x,
			xEnd: x,
			yTop: Math.min(...ys),
			yBottom: Math.max(...ys),
			stemExtension: 0,
			stemDirection: opposite,
		});
		if (this.shouldDrawFlag()) {
			second.adjustHeightForFlag();
		}
		return second;
	}

	/** Vertical extents of the opposite stem on `<stem>double</stem>` notes, or null when absent. */
	getOppositeStemExtents(): { topY: number; baseY: number } | null {
		return this.buildOppositeStem(0)?.getExtents() ?? null;
	}

	/** X coordinate of the opposite stem on `<stem>double</stem>` notes, or null when absent. */
	getOppositeStemX(): number | null {
		if (!this.doubleStem || !this.hasStem()) {
			return null;
		}
		const opposite = this.getStemDirection() === Stem.UP ? Stem.DOWN : Stem.UP;
		return opposite === Stem.UP
			? this.getNoteHeadEndX() - Stem.WIDTH / 2
			: this.getNoteHeadBeginX() + Stem.WIDTH / 2;
	}

	override getBoundingBox(): BoundingBox {
		const box = super.getBoundingBox();
		const opposite = this.getOppositeStemExtents();
		if (!opposite) {
			return box;
		}
		const minY = Math.min(box.getY(), opposite.topY, opposite.baseY);
		const maxY = Math.max(
			box.getY() + box.getH(),
			opposite.topY,
			opposite.baseY,
		);
		return new BoundingBox(box.getX(), minY, box.getW(), maxY - minY);
	}

	private drawOppositeStem(): void {
		const ctx = this.checkContext();
		const x = this.getOppositeStemX();
		const second = x !== null ? this.buildOppositeStem(x) : null;
		if (!second || x === null) {
			return;
		}
		const opposite = this.getStemDirection() === Stem.UP ? Stem.DOWN : Stem.UP;
		const primaryStyle = this.getStem()?.getStyle();
		if (primaryStyle) {
			second.setStyle(primaryStyle);
		}
		ctx.openGroup('stavenote');
		second.setContext(ctx).drawWithStyle();
		if (this.shouldDrawFlag()) {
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
		const flagRightPx =
			this.stemDirection === Stem.UP && this.hasFlag()
				? (this.flag?.getWidth() ?? 0)
				: 0;
		const metrics = withBrushOrnamentRoom(
			this,
			this.withLyricAir(
				trimFormatterRightShiftOverlap(
					super.getMetrics(),
					this.formatterRightShiftOverlap,
				),
			),
			flagRightPx,
		);
		const short =
			this.wedgeRoom -
			(metrics.notePx + metrics.rightDisplacedHeadPx + metrics.modRightPx);
		return short > 0
			? { ...metrics, modRightPx: metrics.modRightPx + short }
			: metrics;
	}

	/*
	 * vexflow reserves nothing on the side a left- or right-justified annotation is anchored
	 * to, so a right-justified syllable would run into a left-justified one after it.
	 */
	private withLyricAir(metrics: NoteMetrics): NoteMetrics {
		let { modLeftPx, modRightPx } = metrics;
		for (const modifier of this.getModifiers()) {
			if (!isLyricMark(modifier)) {
				continue;
			}
			if (modifier.justify === 'left') {
				modLeftPx = Math.max(modLeftPx, LYRIC_PADDING);
			} else if (modifier.justify === 'right') {
				modRightPx = Math.max(modRightPx, LYRIC_PADDING);
			}
		}
		return { ...metrics, modLeftPx, modRightPx };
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
