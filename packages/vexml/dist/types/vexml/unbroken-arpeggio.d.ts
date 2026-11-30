import { Stroke, type Note as VexNote } from 'vexflow/core';
export interface ArpeggioRange {
    low: number;
    high: number;
    indices?: readonly number[];
}
export declare class UnbrokenArpeggio extends Stroke {
    readonly number: number;
    readonly unbroken: boolean;
    private readonly range?;
    private readonly below;
    private drawsLine;
    constructor(type: number, number?: number, unbroken?: boolean, range?: ArpeggioRange | undefined);
    join(lower: UnbrokenArpeggio, lowerNote: VexNote): void;
    private spannedYs;
    draw(): void;
    private drawRanged;
}
