import type { Time } from '@stringsync/mdom';
import { Rect } from '../core/geometry/index.js';
import { type ModifierContext, Note } from 'vexflow/core';
import { type ExtendedTimeSpec } from './extended-time-signature.js';
/** A mid-measure `<time>` change resolved to what vexflow draws inline. */
export interface MidTimeSpec {
    beat: number;
    spec: string;
    extended: ExtendedTimeSpec | null;
    source?: Time;
}
export declare class MidTimeNote extends Note {
    static get CATEGORY(): string;
    readonly source: Time | null;
    private readonly timeSignature;
    private scaled;
    constructor(spec: MidTimeSpec);
    addToModifierContext(_mc: ModifierContext): this;
    preFormat(): this;
    draw(): void;
    /** Drawn box of the inline time signature in scratch space, or null when nothing drew. */
    drawnRect(): Rect | null;
}
