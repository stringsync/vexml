import { type RenderContext, type StaveNote, type TabNote } from 'vexflow/core';
export type SingleSlideStyle = {
    dash?: number[] | null;
};
export declare class SingleSlide {
    readonly note: StaveNote | TabNote;
    private readonly index;
    private readonly kind;
    private readonly extraPad;
    private context?;
    private readonly dash;
    constructor(note: StaveNote | TabNote, index: number, kind: 'in' | 'out', extraPad: number, style?: SingleSlideStyle);
    setContext(context: RenderContext): this;
    draw(): void;
}
