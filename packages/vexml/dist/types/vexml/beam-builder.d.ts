import type { BeamRun, Note } from '@stringsync/mdom';
import { type Beam, type StaveNote } from 'vexflow/core';
import type { Appearance } from './appearance.js';
import { type ScoreReader } from './score-reader.js';
export type BeamOptions = {
    defaultStem?: 'up' | 'down';
    staffLines?: number;
    /** Keep each note's already-settled stem direction (e.g. double-stemmed cross-staff beams). */
    preserveStems?: boolean;
    notesByLead?: Map<Note, StaveNote[]>;
    rowOf?: ReadonlyMap<StaveNote, number>;
};
export declare class BeamBuilder {
    private readonly reader;
    private readonly appearance;
    constructor(reader: ScoreReader, appearance: Appearance);
    build(groups: BeamRun[], byLead: Map<Note, StaveNote>, opts?: BeamOptions): Beam[];
    private beamOf;
    private isFlatBeam;
    private reorientArticulations;
}
