import { type RenderContext, type StaveNote } from 'vexflow/core';
export type NotationSlideOptions = {
    fromIndex: number;
    toIndex: number;
    dash?: number[] | null;
    wavy?: boolean;
    text?: string;
    /** Pitch direction for same-staff-position slides (e.g. F4 to F#4 rises, B4 to Bb4 falls). */
    direction?: 'up' | 'down';
};
export declare class NotationSlide {
    readonly from: StaveNote;
    readonly to: StaveNote;
    private context?;
    private readonly dash;
    private readonly wavy;
    private readonly text?;
    private readonly direction?;
    private readonly fromIndex;
    private readonly toIndex;
    constructor(from: StaveNote, to: StaveNote, opts: NotationSlideOptions);
    setContext(context: RenderContext): this;
    draw(): void;
    /** Draw an italic text label (`gliss.`, `text`, etc.) centered and rotated above the line,
     * omitting it when the line is too short for the label to fit without colliding with the heads. */
    private drawLabel;
    /** Leftmost x of any accidental on `to` that stands on the target head or in the line's path. */
    private accidentalLeftEdge;
}
/** Draw a wavy glissando/slide line between `(x1, y1)` and `(x2, y2)`, returning its visual half-height. */
export declare function drawWavyLine(ctx: RenderContext, x1: number, y1: number, x2: number, y2: number): number;
