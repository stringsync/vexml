import type { RenderContext } from 'vexflow/core';
import { LYRIC_FONT_SIZE } from './constants';
import type {
	LyricExtendType,
	LyricJustify,
	LyricMark,
	LyricPlacement,
} from './lyric-mark';
import type { DocumentPosition } from './score-reader';

export interface FakeLyricMarkOptions {
	/** Which side of the stave this syllable sits on. Default 'below'. */
	placement?: LyricPlacement;
	/** Whether a melisma line trails the syllable. Default false. */
	extend?: boolean;
	/** Explicit `<extend type="...">` when present. Default null. */
	extendType?: LyricExtendType | null;
	/** Explicit color for the `<extend/>` line. Default null. */
	extendColor?: string | null;
	position?: DocumentPosition;
	/** The width the syllable reports. Default 20. */
	width?: number;
	/** Which edge of its note the syllable lines up with. Default 'center'. */
	justify?: LyricJustify;
	/** Whether a hyphen follows the syllable. Default false. */
	hyphenated?: boolean;
	/** Whether the syllable continues a divided word. Default false. */
	continues?: boolean;
	/** Stable `(voice, verse)` key across gaps and system breaks. */
	verseKey?: string;
}

/*
 * A lyric syllable that records what was pinned to it instead of drawing, so a test can
 * assert where a verse was laid out and in what ink.
 */
export class FakeLyricMark implements LyricMark {
	readonly kind = 'lyric' as const;
	readonly placement: LyricPlacement;
	/** The baseline the placer pinned this syllable to, or null until it does. */
	baselineY: number | null = null;
	/** The fill the placer inked this syllable with, or undefined until it does. */
	fillStyle: string | undefined;
	readonly extend: boolean;
	readonly extendType: LyricExtendType | null;
	readonly extendColor: string | null;
	readonly hyphenated: boolean;
	readonly continues: boolean;
	verseKey?: string;
	/** The x of each hyphen the placer drew, in order. */
	readonly hyphens: number[] = [];
	readonly documentPosition: DocumentPosition | null;
	private positionX = 0;
	readonly justify: LyricJustify;
	readonly textSize = LYRIC_FONT_SIZE;
	private readonly width: number;

	constructor(
		public verseIndex: number,
		opts: FakeLyricMarkOptions,
	) {
		this.placement = opts.placement ?? 'below';
		this.documentPosition = opts.position ?? null;
		this.extend = opts.extend ?? false;
		this.extendType = opts.extendType ?? null;
		this.extendColor = opts.extendColor ?? null;
		this.hyphenated = opts.hyphenated ?? false;
		this.continues = opts.continues ?? false;
		if (opts.verseKey !== undefined) {
			this.verseKey = opts.verseKey;
		}
		this.width = opts.width ?? 20;
		this.justify = opts.justify ?? 'center';
	}

	boxLeft(noteheadBeginX: number, noteheadEndX: number): number {
		if (this.justify === 'left') {
			return noteheadBeginX + this.positionX;
		}
		if (this.justify === 'right') {
			return noteheadEndX - this.width + this.positionX;
		}
		return (
			(noteheadBeginX + noteheadEndX) / 2 - this.width / 2 + this.positionX
		);
	}

	getWidth(): number {
		return this.width;
	}

	drawHyphen(_ctx: RenderContext, x: number): void {
		this.hyphens.push(x);
	}

	setPositionX(x: number): void {
		this.positionX = x;
	}

	setBaselineY(y: number): void {
		this.baselineY = y;
	}

	setStyle(style: { fillStyle?: string }): void {
		this.fillStyle = style.fillStyle;
	}

	shiftVerses(rows: number): void {
		this.verseIndex += rows;
	}

	setVerseIndex(index: number): void {
		this.verseIndex = index;
	}

	setVerseKey(verseKey: string): void {
		this.verseKey = verseKey;
	}
}
