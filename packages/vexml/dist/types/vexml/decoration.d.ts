import type { Rect } from '../core/geometry/index.js';
import type { MarkingCurve } from './marking.js';
export type HaloShape = {
    readonly kind: 'circle';
    readonly margin?: number;
} | {
    readonly kind: 'pill';
    readonly padX?: number;
    readonly padY?: number;
    readonly radius?: number;
} | {
    readonly kind: 'curve';
    readonly curve: MarkingCurve;
};
export interface Bounded {
    readonly rect: Rect;
    getBoundingClientRect(): DOMRect;
}
export interface Decoratable extends Bounded {
    drawColor(ctx: CanvasRenderingContext2D, color: string): void;
    getHaloShape?(): HaloShape;
}
export interface Decoration {
    set(target: Decoratable, color: string | null): void;
    has(target: Decoratable): boolean;
}
export interface Decorations {
    readonly color: Decoration;
    readonly halo: Decoration;
}
