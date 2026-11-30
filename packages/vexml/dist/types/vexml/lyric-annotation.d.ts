import { Annotation, type RenderContext } from 'vexflow/core';
import type { LyricExtendType, LyricJustify, LyricMark, LyricPlacement } from './lyric-mark.js';
import type { DocumentPosition } from './score-reader.js';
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
};
export declare class LyricAnnotation extends Annotation implements LyricMark {
    /** 0-based verse index: which row under the stave this syllable sits on. Not readonly:
     * a stave carrying several voices offsets each voice's rows past the ones the voices
     * before it used (see {@link shiftVerses}). */
    verseIndex: number;
    /** Whether a melisma `<extend/>` line trails this syllable (drawn by LyricPlacer). */
    readonly extend: boolean;
    readonly kind: 'lyric';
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
    private baselineY;
    private positionX;
    constructor(text: string, 
    /** 0-based verse index: which row under the stave this syllable sits on. Not readonly:
     * a stave carrying several voices offsets each voice's rows past the ones the voices
     * before it used (see {@link shiftVerses}). */
    verseIndex: number, 
    /** Whether a melisma `<extend/>` line trails this syllable (drawn by LyricPlacer). */
    extend: boolean, opts?: LyricAnnotationOptions);
    setPositionX(x: number): void;
    setBaselineY(y: number): void;
    /** Push this syllable `rows` rows further from the stave. Voices sharing a stave each
     * number their verses from 1, so without an offset per voice every voice's first verse
     * would land on the same row and overprint. */
    shiftVerses(rows: number): void;
    getWidth(): number;
    private spanFontInfo;
    boxLeft(noteheadBeginX: number, noteheadEndX: number): number;
    drawHyphen(ctx: RenderContext, x: number): void;
    draw(): void;
    private drawSpans;
}
