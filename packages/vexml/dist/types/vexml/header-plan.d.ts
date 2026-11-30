import type { Config } from './config.js';
import { LoadedImages } from './image-loader.js';
import type { ScoreHeader, ScoreHeaderStyles, TextFormat } from './score-reader.js';
/** One `<credit-image>` placed in the score header, in header-local coordinates. */
export type HeaderImage = {
    image: CanvasImageSource;
    x: number;
    y: number;
    w: number;
    h: number;
    /** Document-layout top-left x in page coordinates, when `default-x` is authored. */
    docX?: number | null;
    /** Document-layout top y in page coordinates (from page top), when `default-y` is authored. */
    docTop?: number | null;
};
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
    private readonly loadedImages;
    private constructor();
    static of(config: Config, header: ScoreHeader | null, styles?: ScoreHeaderStyles | null, images?: LoadedImages): HeaderPlan | null;
    height(width: number): number;
    footer(width: number): {
        lines: HeaderLine[];
        height: number;
    };
    private decorate;
    lines(width: number): HeaderLine[];
    images(width: number): HeaderImage[];
    private creditWidth;
    private resolveImages;
    private stack;
    private enclosurePad;
}
export declare function headerEnclosurePadding(size: number): number;
export declare const HEADER_LINE_DESCENT = 0.35;
