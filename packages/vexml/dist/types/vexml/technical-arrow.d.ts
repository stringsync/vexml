import type { Technical } from '@stringsync/mdom';
import { CanvasTechnical } from './canvas-technical.js';
type ArrowDetail = NonNullable<Technical['arrow']>;
export declare class TechnicalArrow extends CanvasTechnical {
    private readonly arrow;
    static handles(arrow: ArrowDetail): boolean;
    constructor(arrow: ArrowDetail);
    draw(): void;
    private drawDoubleShaft;
    private drawSingleArrow;
    private drawTwoHeadedArrow;
    private drawHead;
    private drawChevronHead;
    private drawCircular;
}
export {};
