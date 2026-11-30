import { type RenderContext } from 'vexflow/core';
import type { LabelSpan } from './score-reader.js';
/**
 * Estimates the rendered width (px) of a styled part or group label without a canvas context.
 * Matches `text.length * LABEL_CHAR_WIDTH` when every span uses the default font size and weight.
 */
export declare function estimateLabelSpansWidth(spans: readonly LabelSpan[] | null | undefined): number;
export interface MeasureLabelSpansOptions {
    labelFont: string;
    documentFonts: boolean;
}
/**
 * Measures the widest rendered line (px) of a styled part or group label, measuring each span
 * at its own font/size/weight/style and falling back to the per-char estimate when metrics are unavailable.
 */
export declare function measureLabelSpansWidth(spans: readonly LabelSpan[] | null | undefined, opts: MeasureLabelSpansOptions): number;
export interface DrawLabelSpansOptions {
    /** X coordinate the label right-aligns against. */
    rightX: number;
    /** Vertical center of the stave(s) the label names. */
    cy: number;
    labelFont: string;
    textColor: string;
    documentFonts: boolean;
}
/**
 * Draws a part or part-group label's styled spans left-to-right on a shared baseline per line,
 * right-aligned at `rightX` and vertically centered around `cy`.
 */
export declare function drawLabelSpans(context: RenderContext, spans: readonly LabelSpan[], opts: DrawLabelSpansOptions): void;
