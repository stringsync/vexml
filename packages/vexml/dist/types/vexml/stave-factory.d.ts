import { type Clef, type Key, type Measure, type Part, type StaffDetails, type Time } from '@stringsync/mdom';
import { type Stave } from 'vexflow/core';
import { type KeyCancel, type SignatureTranslator } from './signature-translator.js';
import type { StavePlan } from './stave-plan.js';
export interface PlacedStave {
    stave: Stave;
    /** Whether the stave is a TabStave (fret numbers; no clef, key or time). */
    isTab: boolean;
    /** How many strings a tab stave has; 0 for a notation stave. */
    tabLines: number;
}
export declare class StaveFactory {
    private readonly signatures;
    private readonly staves;
    static effectiveStaffDetails(measure: Measure, staffNumber: string): StaffDetails | null;
    static effectiveStaveLines(measure: Measure, staffNumber: string): number;
    static staffSizing(measure: Measure, staffNumber: string): {
        staffType: string | undefined;
        size: number;
        scaling: number;
    };
    constructor(signatures: SignatureTranslator, staves: StavePlan);
    create(part: Part, measure: Measure, staffNumber: string, x: number, y: number, width: number): PlacedStave;
    private midMeasureSegments;
    private lineDetailsFrom;
    private dashOf;
    addOpening(placed: PlacedStave, measure: Measure, staffNumber: string, cancel?: KeyCancel, openingClef?: Clef | null): void;
    addCueClef(stave: Stave, clef: Clef): void;
    addClefChange(stave: Stave, measure: Measure, staffNumber: string): void;
    addEndClefChange(stave: Stave, measure: Measure, staffNumber: string): void;
    addEndCancel(stave: Stave, cancel: KeyCancel, clef: Clef | null): void;
    addEndKey(stave: Stave, key: Key, cancel: KeyCancel | null, clef: Clef | null, endBarInset?: number): void;
    addEndTimeSignature(stave: Stave, time: Time, timeSpec: string): void;
    addKey(stave: Stave, measure: Measure, staffNumber: string, cancel?: KeyCancel, clefOverride?: Clef | null): void;
    customKey(measure: Measure, staffNumber: string, clefOverride?: Clef | null): ReturnType<SignatureTranslator['customKeyAccidentals']>;
    clefSpec(measure: Measure, staffNumber: string): string | null;
    private clefName;
    private dressClef;
    private dressClefGlyph;
    private resizeTabClef;
}
