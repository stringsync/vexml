import type { Note as MNote, Part as MPart } from '@stringsync/mdom';
import { type MeasurePedalMark } from './direction-expression.js';
import { type NoteExpression } from './playback-expression.js';
export type { MeasurePedalMark } from './direction-expression.js';
/**
 * Resolves MusicXML notation across a score's parts into synth-agnostic
 * {@link NoteExpression} instructions per note and {@link MeasurePedalMark}s
 * per measure.
 *
 * One pass per part tracks carried state (dynamics, hairpins, slurs, vibrato
 * spans, palm-mute/let-ring/pizzicato spans, tied bends, arpeggio chords) so
 * rendered scores, cached snapshots, and headless `readTimeline` calls all
 * report identical playback instructions.
 */
export declare class ExpressionResolver {
    private readonly expressions;
    private readonly pedalsByMeasure;
    constructor(parts: readonly MPart[]);
    /** Playback expression for `note`, or the shared unmarked default if absent. */
    of(note: MNote): NoteExpression;
    /** Pedal state changes occurring in document measure `measureIndex`, in beat order. */
    pedalsOf(measureIndex: number): readonly MeasurePedalMark[];
    /**
     * Single-note fallback when a caller inspects an isolated `MNoteFacts`
     * without a whole-part `ExpressionResolver` (e.g. unit tests).
     */
    static ofNote(note: MNote, chord: readonly MNote[]): NoteExpression;
    private resolvePart;
}
