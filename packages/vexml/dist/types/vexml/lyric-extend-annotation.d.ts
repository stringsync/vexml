import { Modifier } from 'vexflow/core';
import type { LyricExtendMark } from './lyric-mark.js';
export declare class LyricExtendAnnotation extends Modifier implements LyricExtendMark {
    verseIndex: number;
    readonly extendType: 'continue' | 'stop';
    static get CATEGORY(): string;
    readonly kind: 'lyric-extend';
    constructor(verseIndex: number, extendType: 'continue' | 'stop');
    getCategory(): string;
    shiftVerses(rows: number): void;
    draw(): void;
}
