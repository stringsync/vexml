import type { Measure, Note, Score } from '@stringsync/mdom';
import type { ScoreReader } from './score-reader.js';
export declare function scoreInfersAccidentals(score: Score): boolean;
export declare function inferMeasureAccidentals(measure: Measure, staffNumber: string, reader: ScoreReader): Map<Note, number>;
