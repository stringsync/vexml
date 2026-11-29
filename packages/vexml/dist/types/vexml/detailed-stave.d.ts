import { Stave } from 'vexflow/core';
export interface LineStyle {
    /** Stave row, 0 at the top, as vexflow counts. */
    row: number;
    /** Thickness in px; null keeps the stave's own. */
    width: number | null;
    color: string | null;
    /** Dash pattern in px; empty draws a solid line. */
    dash: number[];
}
export interface StaveLineSegment {
    /** Fraction of the note area (0..1) where this segment starts; 0 starts at stave.x. */
    startRatio: number;
    /** Fraction of the note area (0..1) where this segment ends; 1 ends at stave.x + width. */
    endRatio: number;
    /** Plain stave rows (0..4) drawn at the stave's default thickness. */
    visibleRows: number[];
    /** Styled `<line-detail>` overrides drawn in this segment. */
    styledLines: LineStyle[];
}
export declare function drawStyledStaveLine(stave: Stave, ctx: ReturnType<Stave['checkContext']>, line: LineStyle, x1: number, x2: number): void;
export declare class DetailedStave extends Stave {
    private readonly styledLines;
    private readonly segments;
    readonly notationScale: number;
    constructor(x: number, y: number, width: number, styledLines: LineStyle[], options: ConstructorParameters<typeof Stave>[3], segments?: readonly StaveLineSegment[], notationScale?: number);
    private drawStyledLine;
    draw(): void;
}
