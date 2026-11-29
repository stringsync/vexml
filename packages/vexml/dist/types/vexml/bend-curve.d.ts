import type { Note as MNote } from '@stringsync/mdom';
import type { PitchPoint, PlaybackTechnique } from './playback-expression.js';
/** Continuous MIDI pitch number of a note's written pitch, or null for rests/unpitched notes. */
export declare function noteMidi(note: MNote): number | null;
export interface PitchContourResult {
    readonly pitchCurve: readonly PitchPoint[];
    readonly pitchStepped: boolean;
    readonly endSemitones: number;
    readonly techniques: readonly PlaybackTechnique[];
}
/**
 * Derive a note's pitch-bend contour from its `<bend>` elements (including tied
 * bend continuations), paired `<slide>`/`<glissando>` spanners, and jazz
 * `<scoop>`/`<plop>`/`<doit>`/`<falloff>` articulations.
 */
export declare function resolvePitchContour(note: MNote, incomingSemitones: number): PitchContourResult;
