import type { Jump } from './sequence.js';
/** One played visit to a measure in playback order. */
export interface MeasurePass {
    index: number;
    /** 1-based visit count for this measure index across playback. */
    visit: number;
    /** Set on the final pass when a numeric `<sound fine="..."/>` overrides the measure's length. */
    fineEndBeat?: number;
}
/**
 * Iterates measure indices in playback order, expanding repeats and voltas: iterate it to get the
 * order a player would visit the measures in, with repeated stretches appearing as often as they
 * are played.
 *
 * A D.C. or D.S. is taken once, at the end of its measure: playback returns to the start or the
 * segno and plays straight through (skipping repeats unless `after-jump="yes"`; a volta without
 * `after-jump` plays its last ending), a `tocoda` then skips to the coda and a `fine` stops.
 * `time-only` (`passes`) on any navigation jump overrides those defaults by matching the 1-based
 * visit count of that measure.
 */
export declare class MeasureSequenceIterator implements Iterable<number> {
    private readonly measures;
    constructor(measures: ReadonlyArray<{
        index: number;
        jumps: Jump[];
    }>);
    [Symbol.iterator](): Iterator<number>;
    /** Full playback passes, carrying each visit's 1-based count and any numeric `fine` cutoff. */
    passes(): MeasurePass[];
    private analyzeStructure;
    private walk;
    private navigate;
    private landmark;
    private resetNestedState;
    private findJump;
}
