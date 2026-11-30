import { TabSlide, type TieNotes } from 'vexflow/core';
export type CrispTabSlideStyle = {
    dash?: number[] | null;
    wavy?: boolean;
};
export declare class CrispTabSlide extends TabSlide {
    private readonly dash;
    private readonly wavy;
    constructor(notes: TieNotes, direction?: number, style?: CrispTabSlideStyle);
    renderTie(params: {
        direction: number;
        firstX: number;
        lastX: number;
        firstYs: number[];
        lastYs: number[];
    }): void;
}
