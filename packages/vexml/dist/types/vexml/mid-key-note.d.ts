import type { Key } from '@stringsync/mdom';
import { Rect } from '../core/geometry/index.js';
import { type ModifierContext, Note } from 'vexflow/core';
import { type CustomKeyAccidental } from './custom-key-signature.js';
/** A mid-measure `<key>` change resolved to what vexflow draws inline. */
export interface MidKeySpec {
    beat: number;
    keySpec: string;
    cancelSpec: string | undefined;
    naturalsAfter: boolean;
    clef: string;
    custom: CustomKeyAccidental[];
    source?: Key;
}
export declare class MidKeyNote extends Note {
    static get CATEGORY(): string;
    readonly source: Key | null;
    private readonly keySignature;
    constructor(spec: MidKeySpec);
    addToModifierContext(_mc: ModifierContext): this;
    preFormat(): this;
    draw(): void;
    /** Drawn box of the inline key signature in scratch space, or null when nothing drew. */
    drawnRect(): Rect | null;
}
