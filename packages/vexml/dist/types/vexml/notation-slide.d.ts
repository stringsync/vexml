import { type RenderContext, type StaveNote } from 'vexflow/core';
export type NotationSlideOptions = {
    fromIndex: number;
    toIndex: number;
    dash?: number[] | null;
    /** Pitch direction for same-staff-position slides (e.g. F4 to F#4 rises, B4 to Bb4 falls). */
    direction?: 'up' | 'down';
};
export declare class NotationSlide {
    readonly from: StaveNote;
    readonly to: StaveNote;
    private context?;
    private readonly dash;
    private readonly direction?;
    private readonly fromIndex;
    private readonly toIndex;
    constructor(from: StaveNote, to: StaveNote, opts: NotationSlideOptions);
    setContext(context: RenderContext): this;
    draw(): void;
    /** Leftmost x of any accidental on `to` that stands on the target head or in the line's path. */
    private accidentalLeftEdge;
}
