import type { Note as MNote, Part as MPart } from '@stringsync/mdom';
import { type MeasurePedalMark } from './measure-scan.js';
export { type MeasurePedalMark, readPartPedals } from './measure-scan.js';
/**
 * Part-wide musical direction state collected in one O(N) forward pass:
 * note beats, dynamics, hairpins (crescendo/diminuendo), sustain pedals, and
 * text performance spans (`P.M.`, `let ring`, `pizz.`/`arco`).
 */
export declare class PartDirections {
    readonly pedals: readonly MeasurePedalMark[];
    private readonly notePos;
    private readonly dynamics;
    private readonly wedges;
    private readonly palmMuteSpans;
    private readonly letRingSpans;
    private readonly pizzSpans;
    constructor(part: MPart);
    /** Cumulative document beat position of `note`, computed in the single scan. */
    posOf(note: MNote): number;
    /** Base normalized velocity for `note` at `pos` on `staff`, accounting for dynamics and hairpins. */
    velocityAt(note: MNote, pos: number, staff: string): number;
    isPalmMutedAt(pos: number, staff: string): boolean;
    isLetRingAt(pos: number, staff: string): boolean;
    isPizzicatoAt(pos: number, staff: string): boolean;
    private dynamicLevelAt;
}
