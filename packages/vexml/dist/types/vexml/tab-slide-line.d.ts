import type { RenderContext, TabSlide } from 'vexflow/core';
export declare class TabSlideLine {
    readonly slide: TabSlide;
    private context?;
    constructor(slide: TabSlide);
    setContext(context: RenderContext): this;
    draw(): void;
}
