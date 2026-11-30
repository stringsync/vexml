import { Modifier } from 'vexflow/core';
import type { LyricExtendMark, LyricPlacement } from './lyric-mark.js';
export declare class LyricExtendAnnotation extends Modifier implements LyricExtendMark {
    verseIndex: number;
    readonly extendType: 'continue' | 'stop';
    readonly placement: LyricPlacement;
    static get CATEGORY(): string;
    readonly kind: 'lyric-extend';
    constructor(verseIndex: number, extendType: 'continue' | 'stop', placement?: LyricPlacement);
    getCategory(): string;
    shiftVerses(rows: number): void;
    draw(): void;
}
