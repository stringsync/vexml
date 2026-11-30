import { Beam, type RenderContext } from 'vexflow/core';
export type BeamHookDirection = 'forward' | 'backward';
export declare class SpacedBeam extends Beam {
    private distance;
    private crossStaffLayout;
    private hooks;
    private secondaryBreaks;
    setDistance(distance: number | null): this;
    setHooks(hooks: ReadonlyMap<string, BeamHookDirection>): this;
    breakSecondaryAt(indices: number[]): this;
    breakSecondaryLevelsAt(levels: ReadonlyMap<number, number>): this;
    private breaksAt;
    getBeamLines(duration: string): {
        start: number;
        end?: number;
    }[];
    levelDistance(): number;
    protected levelOffset(level: number, _x: number): number;
    calculateSlope(): void;
    private engraveSlope;
    private engraveKneed;
    private slightlySlanted;
    calculateFlatSlope(): void;
    private gouldFlatBeamOffset;
    private beamDepth;
    private noteBeamTipY;
    private tremoloOutwardShift;
    private extendFlatOffsetForTremolos;
    applyStemExtensions(): void;
    protected drawBeamLines(ctx: RenderContext): void;
}
