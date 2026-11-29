import { TabSlide, type TieNotes } from 'vexflow/core';
export type CrispTabSlideStyle = {
    dash?: number[] | null;
};
export declare class CrispTabSlide extends TabSlide {
    private readonly dash;
    constructor(notes: TieNotes, direction?: number, style?: CrispTabSlideStyle);
    renderTie(params: {
        direction: number;
        firstX: number;
        lastX: number;
        firstYs: number[];
        lastYs: number[];
    }): void;
}
