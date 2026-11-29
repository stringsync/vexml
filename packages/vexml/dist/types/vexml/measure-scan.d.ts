import type { MElement, Measure as MMeasure, Part as MPart } from '@stringsync/mdom';
import type { PedalKind } from './playback-expression.js';
/** One pedal state change located within a document measure, before repeat unrolling. */
export interface MeasurePedalMark {
    readonly partId: string;
    readonly measureIndex: number;
    readonly measureBeat: number;
    readonly pedal: PedalKind;
    readonly depth: number;
}
export interface MeasureScan {
    readonly divisions: number;
    readonly timeBeats: number;
    readonly timeBeatType: number;
    readonly lengthBeats: number;
    readonly elementBeats: Map<MElement, number>;
}
/**
 * Lightweight pedal-only reader for `SequenceFactory` so rendered scores don't
 * pay for a second full note-expression walk just to collect sustain pedals.
 */
export declare function readPartPedals(parts: readonly MPart[]): MeasurePedalMark[];
/** Single linear pass over one measure's children: O(children) instead of O(children^2). */
export declare function scanMeasure(measure: MMeasure, carriedDivisions: number, carriedBeats?: number, carriedBeatType?: number): MeasureScan;
/** Collect `<pedal>` and `<sound *-pedal>` marks from one measure into `out`. */
export declare function collectMeasurePedals(partId: string, measure: MMeasure, elementBeats: ReadonlyMap<MElement, number>, out: MeasurePedalMark[]): void;
