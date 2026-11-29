import { type Beam, type RenderContext, type StemmableNote } from 'vexflow/core';
export interface CrossStaffBeamGeometry {
    slope: number;
    /** Primary beam centre Y at the first note's stem X. */
    y0: number;
    /** Primary beam top-edge Y at the first note's stem X. */
    primaryTopAtX0: number;
}
export interface CrossStaffBeamSegment {
    start: number;
    end: number;
    level: number;
    /** +1 = below primary beam (Stem.UP side), -1 = above primary beam (Stem.DOWN side), 0 = primary beam. */
    side: -1 | 0 | 1;
    noteIndices: number[];
}
export interface BeamLineSpan {
    start: number;
    end?: number;
}
/**
 * Whether `notes` form an inward-pointing double-stemmed cross-staff beam group:
 * notes span at least two staves, with upper-stave note(s) stemmed down and
 * lower-stave note(s) stemmed up (Behind Bars pp. 314–315).
 */
export declare function isCrossStaffDoubleStemmed(notes: readonly StemmableNote[]): boolean;
/**
 * Compute slope and inter-staff vertical placement for a double-stemmed cross-staff beam
 * (Behind Bars pp. 314–315):
 * - Slope follows monotonic or outer-note pitch contour, staying horizontal when there is
 *   no net contour change, an alternating/repeated pattern, or when the majority of steps
 *   contradict the outer pitches.
 * - Vertical position equalizes the shortest stems in both directions while keeping the
 *   beam stack clear of both staves in the inter-staff space whenever room allows.
 */
export declare function crossStaffBeamGeometry(notes: readonly StemmableNote[], beamWidth: number, levelDistance: number, aboveLevels: number, belowLevels: number): CrossStaffBeamGeometry | null;
/**
 * Determine secondary and fractional beam segments and their sides relative to the
 * primary beam (Behind Bars pp. 316–317):
 * - Fractional beams (hooks) always go on their note's stem side.
 * - Subdivisions whose stems share one direction (or whose outer stems share one
 *   direction) go on that stem side.
 * - A continuous secondary beam spanning two or more same-direction runs of length >= 2
 *   splits at the stem-direction change so each run sits on its own stem side without
 *   jutting corners.
 * - Subdivisions with opposing outer stems at the start of the group sit opposite the
 *   first stem; at the end of the group, on the first stem's side.
 */
export declare function crossStaffBeamSegments(beam: Beam, notes: readonly StemmableNote[], getLines: (duration: string) => BeamLineSpan[]): CrossStaffBeamSegment[];
/**
 * Maximum number of secondary beam levels sitting on the opposite side of the primary
 * beam from each note's own stem (0 when all secondary beams covering the note sit on
 * its own stem side).
 */
export declare function oppositeSideLevels(notes: readonly StemmableNote[], segments: readonly CrossStaffBeamSegment[]): number[];
export interface CrossStaffBeamLayout {
    slope: number;
    yShift: number;
    primaryTop: number;
    segments: CrossStaffBeamSegment[];
}
export declare function layoutCrossStaffBeam(beam: Beam, notes: readonly StemmableNote[], beamWidth: number, levelDistance: number, getLines: (duration: string) => BeamLineSpan[]): CrossStaffBeamLayout | null;
export declare function applyCrossStaffStemExtensions(beam: Beam, notes: readonly StemmableNote[], segments: readonly CrossStaffBeamSegment[], levelDistance: number, beamWidth: number): void;
export declare function drawCrossStaffBeamLines(ctx: RenderContext, beam: Beam, notes: readonly StemmableNote[], layout: CrossStaffBeamLayout, beamWidth: number, levelDistance: number): void;
