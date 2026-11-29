import { Barline, type Stave, type StaveModifier, StaveModifierPosition } from 'vexflow/core';
export declare class DocumentBarline extends Barline {
    private connectedSpacing;
    private barColor;
    connectTo(top: Stave): void;
    setColor(color: string | null): void;
    private withColor;
    drawVerticalBar(stave: Stave, x: number, double?: boolean): void;
    drawVerticalEndBar(stave: Stave, x: number): void;
    drawRepeatBar(stave: Stave, x: number, begin: boolean): void;
}
export declare function useDocumentBarlines(stave: Stave, modifiers: StaveModifier[]): void;
export declare function alignBarline(stave: Stave, top: Stave, position?: StaveModifierPosition): void;
export declare function colorBarline(stave: Stave, color: string | null, position?: StaveModifierPosition): void;
