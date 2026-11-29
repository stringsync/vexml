import { Modifier } from 'vexflow/core';
export interface NoteheadTextRun {
    readonly kind: 'text' | 'glyph';
    readonly text: string;
}
export declare class NoteheadText extends Modifier {
    private readonly filled;
    static get CATEGORY(): string;
    private readonly runs;
    constructor(label: string | readonly NoteheadTextRun[], filled?: boolean | null);
    getCategory(): string;
    draw(): void;
}
