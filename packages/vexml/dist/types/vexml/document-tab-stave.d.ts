import { TabStave } from 'vexflow/core';
import { type LineStyle } from './detailed-stave.js';
export declare class DocumentTabStave extends TabStave {
    private readonly styledLines;
    constructor(x: number, y: number, width: number, options: ConstructorParameters<typeof TabStave>[3], styledLines?: LineStyle[]);
    draw(): void;
}
