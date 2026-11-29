import type { Technical } from '@stringsync/mdom';
import { CanvasTechnical } from './canvas-technical.js';
type HoleDetail = NonNullable<Technical['hole']>;
export declare class WoodwindHole extends CanvasTechnical {
    private readonly hole;
    constructor(hole: HoleDetail);
    draw(): void;
    private traceShape;
    private fillHalf;
}
export {};
