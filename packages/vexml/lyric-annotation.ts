import type { MElement } from '@stringsync/mdom';
import {
	Annotation,
	Element,
	Font,
	type FontInfo,
	type RenderContext,
	type StaveNote,
} from 'vexflow/core';
import { LYRIC_FONT_SIZE, LYRIC_PADDING } from './constants';
import type {
	LyricExtendType,
	LyricJustify,
	LyricMark,
	LyricPlacement,
} from './lyric-mark';
import type { DocumentPosition } from './score-reader';

export type LyricSpan = {
	readonly text: string;
	/** A CSS font-family list to type this span in. Absent means the lyric's base face. */
	readonly family?: string;
	readonly italic?: boolean;
	readonly bold?: boolean;
	/** Ratio of this span's font-size to the score's lyric-font. */
	readonly scale?: number;
	readonly color?: string | null;
};

export type LyricAnnotationOptions = {
	/** Which side of the stave this syllable sits on (`<lyric placement>`). Default 'below'. */
	placement?: LyricPlacement;
	/** A CSS font-family list to type the syllable in. Absent means vexflow's text face. */
	family?: string;
	italic?: boolean;
	bold?: boolean;
	/** Which edge of the note the syllable lines up with (`<lyric justify>`). */
	justify?: LyricJustify;
	/** Ratio of the syllable's font-size to the score's lyric-font. */
	scale?: number;
	/** Explicit `<extend type="...">` when present; null for bare `<extend/>`. */
	extendType?: LyricExtendType | null;
	/** Explicit color for the `<extend/>` line (from `<extend color>` or `<lyric color>`). */
	extendColor?: string | null;
	/** Whether a hyphen follows this syllable ('begin'/'middle'). */
	hyphenated?: boolean;
	/** Whether this syllable continues a divided word ('middle'/'end'). */
	continues?: boolean;
	documentPosition?: DocumentPosition | null;
	color?: string | null;
	/** Per-run `<text>` / `<elision>` spans when children override color or font styling. */
	spans?: readonly LyricSpan[];
	/** Owning `<lyric>` element, for hit-target provenance. */
	source?: MElement | null;
	/** Stable `(voice, verse)` key across gaps and system breaks. */
	verseKey?: string;
};

/*
 * A lyric syllable under the stave. vexflow's own BOTTOM-justified Annotation hangs its
 * text off the note's lowest notehead, so a verse would rise and fall with the melody:
 * a ledger-line note drags its syllable well below the row and a high note tucks its
 * syllable up against the stave. Lyrics read as a line of text, so the draw pass pins one
 * baseline per stave (see LyricPlacer.pin) and this draws there instead.
 *
 * Subclassing keeps everything else an Annotation gives: the static Annotation.format()
 * still runs (the subclass inherits the 'Annotation' modifier category), so a wide
 * syllable reserves its width in the layout pass, and the drawn text still lands in the
 * note's bounding box so the page grows to fit it.
 */
export class LyricAnnotation extends Annotation implements LyricMark {
	readonly kind = 'lyric' as const;

	readonly placement: LyricPlacement;
	readonly textSize: number;
	readonly justify: LyricJustify;
	readonly extendType: LyricExtendType | null;
	readonly extendColor: string | null;
	readonly hyphenated: boolean;
	readonly continues: boolean;
	readonly documentPosition: DocumentPosition | null;
	readonly color: string | null;
	readonly spans: readonly LyricSpan[];
	readonly source: MElement | null;
	verseKey?: string;

	private baselineY = 0;
	private positionX = 0;

	constructor(
		text: string,
		/** 0-based verse index: which row under the stave this syllable sits on. Not readonly:
		 * a stave carrying several voices offsets each voice's rows past the ones the voices
		 * before it used (see {@link shiftVerses}). */
		public verseIndex: number,
		/** Whether a melisma `<extend/>` line trails this syllable (drawn by LyricPlacer). */
		readonly extend: boolean,
		opts: LyricAnnotationOptions = {},
	) {
		super(text);
		const { family, scale = 1, italic = false, bold = false } = opts;
		this.placement = opts.placement ?? 'below';
		this.justify = opts.justify ?? 'center';
		this.extendType = opts.extendType ?? null;
		this.extendColor = opts.extendColor ?? null;
		this.hyphenated = opts.hyphenated ?? false;
		this.continues = opts.continues ?? false;
		this.documentPosition = opts.documentPosition ?? null;
		this.color = opts.color ?? null;
		this.spans = opts.spans ?? [];
		this.source = opts.source ?? null;
		if (opts.verseKey !== undefined) {
			this.verseKey = opts.verseKey;
		}
		this.setVerticalJustification(
			this.placement === 'above'
				? Annotation.VerticalJustify.TOP
				: Annotation.VerticalJustify.BOTTOM,
		);
		// Annotation.format reserves the syllable's width on the side this names.
		this.setJustification(this.justify);
		// Lyrics are positioned on a shared row baseline by LyricPlacer rather than
		// stacked off each note, so VexFlow tuplets should not push past them.
		this.phraseManaged = true;
		const maxScale =
			this.spans.length > 0
				? Math.max(scale, ...this.spans.map((span) => span.scale ?? scale))
				: scale;
		this.textSize = LYRIC_FONT_SIZE * maxScale;
		const weight = bold ? 'bold' : 'normal';
		const fontStyle = italic ? 'italic' : 'normal';
		const baseSize = LYRIC_FONT_SIZE * scale;
		if (family) {
			this.setFont(family, baseSize, weight, fontStyle);
		} else if (italic || bold) {
			this.setFont(this.fontInfo.family, baseSize, weight, fontStyle);
		} else {
			this.setFontSize(baseSize);
		}
	}

	setPositionX(x: number): void {
		this.positionX = x;
	}

	setBaselineY(y: number): void {
		this.baselineY = y;
	}

	/** Push this syllable `rows` rows further from the stave. Voices sharing a stave each
	 * number their verses from 1, so without an offset per voice every voice's first verse
	 * would land on the same row and overprint. */
	shiftVerses(rows: number): void {
		this.verseIndex += rows;
	}

	setVerseIndex(index: number): void {
		this.verseIndex = index;
	}

	setVerseKey(verseKey: string): void {
		this.verseKey = verseKey;
	}

	/*
	 * The text width plus a word gap either side. Annotation.format reserves exactly the
	 * text's own width, which leaves neighboring syllables touching once a measure is
	 * squeezed to its minimum. The padding is symmetric, so it costs the centering nothing.
	 */
	override getWidth(): number {
		if (this.spans.length === 0) {
			return super.getWidth() + 2 * LYRIC_PADDING;
		}
		const ctx = Element.getTextMeasurementCanvas()?.getContext('2d');
		if (!ctx) {
			return super.getWidth() + 2 * LYRIC_PADDING;
		}
		let total = 0;
		for (const span of this.spans) {
			ctx.font = Font.toCSSString(this.spanFontInfo(span));
			total += ctx.measureText(span.text).width;
		}
		return total + 2 * LYRIC_PADDING;
	}

	private spanFontInfo(span: LyricSpan): FontInfo {
		return Font.validate(
			span.family ?? this.fontInfo.family,
			LYRIC_FONT_SIZE * (span.scale ?? 1),
			span.bold ? 'bold' : 'normal',
			span.italic ? 'italic' : 'normal',
		);
	}

	/*
	 * Where the syllable's box starts, given its note's notehead span. Center straddles the
	 * notehead, left starts the text at the notehead's left edge and right ends it at the
	 * notehead's right edge; the box keeps its padding either side, so the ink lines up.
	 */
	boxLeft(noteheadBeginX: number, noteheadEndX: number): number {
		const w = this.getWidth();
		switch (this.justify) {
			case 'left':
				return noteheadBeginX - LYRIC_PADDING + this.positionX;
			case 'right':
				return noteheadEndX + LYRIC_PADDING - w + this.positionX;
			default:
				return (noteheadBeginX + noteheadEndX) / 2 - w / 2 + this.positionX;
		}
	}

	drawHyphen(ctx: RenderContext, x: number): void {
		ctx.save();
		ctx.setFont(this.fontInfo);
		if (this.color) {
			ctx.setFillStyle(this.color);
		}
		ctx.openGroup('vexml-lyric');
		try {
			ctx.fillText('-', x - ctx.measureText('-').width / 2, this.baselineY);
		} finally {
			ctx.closeGroup();
		}
		ctx.restore();
	}

	override draw(): void {
		const ctx = this.checkContext();
		// Lyrics are only attached to StaveNotes (see NotationTranslator.addLyrics).
		const note = this.checkAttachedNote() as StaveNote;
		this.setRendered();
		// Line the syllable up with the notehead per its justify; only the vertical
		// placement is ours.
		this.x = this.boxLeft(note.getNoteHeadBeginX(), note.getNoteHeadEndX());
		this.y = this.baselineY;
		ctx.openGroup('vexml-lyric');
		if (this.spans.length > 0) {
			try {
				this.drawSpans(ctx);
			} finally {
				ctx.closeGroup();
			}
			return;
		}
		if (this.color) {
			ctx.save();
			ctx.setFillStyle(this.color);
		}
		try {
			this.renderText(ctx, 0, 0);
		} finally {
			if (this.color) {
				ctx.restore();
			}
			ctx.closeGroup();
		}
	}

	private drawSpans(ctx: RenderContext): void {
		let cursorX = this.x + this.xShift;
		const y = this.y + this.yShift;
		for (const span of this.spans) {
			ctx.save();
			try {
				ctx.setFont(this.spanFontInfo(span));
				const color = span.color ?? this.color;
				if (color) {
					ctx.setFillStyle(color);
				}
				ctx.fillText(span.text, cursorX, y);
				cursorX += ctx.measureText(span.text).width;
			} finally {
				ctx.restore();
			}
		}
	}
}
