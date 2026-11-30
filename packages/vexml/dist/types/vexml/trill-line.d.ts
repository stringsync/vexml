import type { Note } from '@stringsync/mdom';
import { Rect } from '../core/geometry/index.js';
import { type Stave, type StaveNote, VibratoBracket } from 'vexflow/core';
import { StaveOrnament } from './stave-ornament.js';
export type TrillLineEnd = {
    kind: 'before-note';
    note: StaveNote;
} | {
    kind: 'barline';
    stave: Stave;
};
export interface TrillLineAccidental {
    readonly note: StaveNote;
    readonly code: string;
    readonly color?: string;
}
export declare class TrillLine extends VibratoBracket {
    readonly startNote: StaveNote;
    readonly end: TrillLineEnd;
    readonly startLead?: Note | undefined;
    readonly accidentals: readonly TrillLineAccidental[];
    private readonly explicitBelow;
    private vibratoCode;
    private liftPx;
    private dropPx;
    private topY;
    private bottomY;
    constructor(startNote: StaveNote, stopNote: StaveNote, end: TrillLineEnd, startLead?: Note | undefined, accidentals?: readonly TrillLineAccidental[], explicitBelow?: boolean);
    getTopY(): number | undefined;
    getBottomY(): number | undefined;
    setVibratoCode(code: number): this;
    setLift(px: number): this;
    setDrop(px: number): this;
    get trillSign(): StaveOrnament | undefined;
    get below(): boolean;
    inkRect(): Rect | null;
    draw(): void;
    private startOrigin;
    private stopEdge;
    private noteLeftEdge;
}
