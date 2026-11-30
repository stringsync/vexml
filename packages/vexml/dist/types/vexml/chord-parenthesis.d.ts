import { type ModifierPosition, Parenthesis, StaveNote } from 'vexflow/core';
export declare class ChordParenthesis extends Parenthesis {
    readonly indices: readonly number[];
    constructor(position: ModifierPosition, indices: readonly number[]);
    setNote(note: StaveNote): this;
    setFontSize(size?: string | number): this;
    private updateBowWidth;
    private keyLineSpanSpaces;
    /** Top and bottom y coordinates spanned by this tall parenthesis on `note`. */
    verticalBounds(note: StaveNote): {
        top: number;
        bottom: number;
    } | null;
    draw(): void;
}
/**
 * Resolve the parenthesis horizontal clearance for `index` on `note`: when `index` anchors a
 * `ChordParenthesis` on `position`, return the maximum clearance across all chord members the
 * tall parenthesis encloses so displaced seconds never collide with the arc.
 */
export declare function chordParenthesisPx(note: StaveNote, index: number, position: ModifierPosition, singlePx: (i: number) => number): number;
