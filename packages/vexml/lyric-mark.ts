import type { RenderContext } from 'vexflow/core';
import type { DocumentPosition } from './score-reader';

/*
 * One lyric syllable hanging under a note. The draw pass reads these off a note's
 * modifiers to lay a verse out as a line of text (LyricPlacer), and to renumber the
 * verses of a stave's second and later voices (VoiceBuilder).
 *
 * The engraved implementation is LyricAnnotation, a vexflow Annotation. This interface
 * is only the part the draw pass touches, so a test can place lyrics without vexflow's
 * text machinery.
 */
/** Which side of its stave a lyric sits on: `<lyric placement>`. */
export type LyricPlacement = 'above' | 'below';

/** Which edge of its note a syllable lines up with: `<lyric justify>`. */
export type LyricJustify = 'left' | 'center' | 'right';

/** Which end of a melisma `<extend>` span a lyric marks; null when bare `<extend/>`. */
export type LyricExtendType = 'start' | 'continue' | 'stop';

export interface LyricMark {
	/** Tells a lyric apart from the other modifiers a note carries. */
	readonly kind: 'lyric';
	/** Which side of the stave this syllable sits on. */
	readonly placement: LyricPlacement;
	readonly documentPosition?: DocumentPosition | null;
	setPositionX(x: number): void;
	/** 0-based verse index: which row under the stave this syllable sits on. */
	readonly verseIndex: number;
	/** Which edge of its note the syllable lines up with. */
	readonly justify: LyricJustify;
	/** Where the syllable's box starts, given its note's notehead span. */
	boxLeft(noteheadBeginX: number, noteheadEndX: number): number;
	/** Whether a melisma `<extend/>` line trails this syllable. */
	readonly extend: boolean;
	/** Explicit `<extend type="...">` when present; null/undefined for bare `<extend/>`. */
	readonly extendType?: LyricExtendType | null;
	/** Explicit color for the `<extend/>` line (from `<extend color>` or `<lyric color>`). */
	readonly extendColor?: string | null;
	/** Whether a hyphen follows this syllable ('begin'/'middle'). */
	readonly hyphenated: boolean;
	/** Whether this syllable continues a divided word ('middle'/'end'). */
	readonly continues: boolean;
	/** Draw a hyphen centered at `x` on this syllable's baseline. */
	drawHyphen(ctx: RenderContext, x: number): void;
	/** The syllable's font size in px. */
	readonly textSize: number;
	/** The syllable's drawn width, including the gap it keeps from its neighbors. */
	getWidth(): number;
	/** Draw the syllable's text with its baseline at `y`, rather than under its own note. */
	setBaselineY(y: number): void;
	/** The ink to draw the syllable in. */
	setStyle(style: { fillStyle?: string }): void;
	/** Push this syllable `rows` rows further from the stave. Offset each voice sharing a
	 * stave this way: every voice numbers its verses from 1, so their first verses would
	 * otherwise share a row and overprint. */
	shiftVerses(rows: number): void;
}

/** A textless `<lyric><extend type="continue|stop"/></lyric>` marker attached to a note. */
export interface LyricExtendMark {
	readonly kind: 'lyric-extend';
	readonly placement: LyricPlacement;
	readonly verseIndex: number;
	readonly extendType: 'continue' | 'stop';
	shiftVerses(rows: number): void;
}

/** Whether `modifier` is a lyric syllable. Narrows in place, so filtering a note's
 * modifiers keeps whatever else the caller knows about them. */
export function isLyricMark<T>(modifier: T): modifier is T & LyricMark {
	return (modifier as LyricMark | null)?.kind === 'lyric';
}

/** Whether `modifier` is a textless melisma `<extend type="continue|stop"/>` marker. */
export function isLyricExtendMark<T>(
	modifier: T,
): modifier is T & LyricExtendMark {
	return (modifier as LyricExtendMark | null)?.kind === 'lyric-extend';
}
