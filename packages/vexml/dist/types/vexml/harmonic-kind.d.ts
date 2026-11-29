import type { Note, Technical } from '@stringsync/mdom';
import type { ScoreReader } from './score-reader.js';
export type HarmonicPitch = 'base' | 'touching' | 'sounding';
export declare function harmonicPitchOf(harmonic: Technical): HarmonicPitch;
export declare function harmonicPitch(note: Note, reader: ScoreReader): HarmonicPitch | null;
/** Whether the note's head is the harmonic diamond. */
export declare function isDiamondHarmonic(note: Note, reader: ScoreReader): boolean;
/** Whether the note explicitly names a harmonic's touching pitch, whose diamond stays hollow at all durations. */
export declare function isTouchingPitchHarmonic(note: Note, reader: ScoreReader): boolean;
