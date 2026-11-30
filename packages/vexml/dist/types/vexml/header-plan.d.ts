import type { Config } from './config.js';
import type { ScoreHeader, ScoreHeaderStyles, TextFormat } from './score-reader.js';
export type HeaderLine = {
    text: string;
    size: number;
    weight: 'bold' | 'normal';
    italic?: boolean;
    family?: string | null;
    color?: string | null;
    format?: TextFormat;
    /** Document-layout coordinates from `<credit-words default-x/default-y>` (in tenths/px from top-left). */
    docX?: number | null;
    docY?: number | null;
    align: 'left' | 'center' | 'right';
    x: number;
    baseline: number;
    glyph?: boolean;
};
export declare class HeaderPlan {
    private readonly header;
    private readonly styles;
    private readonly documentLayout;
    private constructor();
    static of(config: Config, header: ScoreHeader | null, styles?: ScoreHeaderStyles | null): HeaderPlan | null;
    height(width: number): number;
    footer(width: number): {
        lines: HeaderLine[];
        height: number;
    };
    private decorate;
    lines(width: number): HeaderLine[];
    private creditWidth;
    private stack;
    private enclosurePad;
}
export declare function headerEnclosurePadding(size: number): number;
export declare const HEADER_LINE_DESCENT = 0.35;
