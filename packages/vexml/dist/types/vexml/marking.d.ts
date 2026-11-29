import type { MElement } from '@stringsync/mdom';
import { Rect } from '../core/geometry/index.js';
import type { Decorations, HaloShape } from './decoration.js';
import { Element, type Highlightable } from './element.js';
import type { NoteGlyph } from './geometry-collector.js';
import type { Measure } from './measure.js';
import { Toggle } from './toggle.js';
import type { Viewport } from './viewport.js';
/** The Milestone 1 non-note marking kinds indexed for hit testing, highlighting, and editing. */
export type MarkingKind = 'dynamic' | 'tempo' | 'clef' | 'key-signature' | 'time-signature' | 'fermata' | 'slur' | 'text';
export interface MarkingPoint {
    readonly x: number;
    readonly y: number;
}
/** A slur's painted cubic Bezier centerline in score space, used for curve hit testing and halos. */
export interface MarkingCurve {
    readonly p0: MarkingPoint;
    readonly cp1: MarkingPoint;
    readonly cp2: MarkingPoint;
    readonly p1: MarkingPoint;
    /** Midpoint stroke/lens thickness in score px. */
    readonly thickness: number;
    /** Dash pattern when `<slur line-type="dashed|dotted">`; null for a solid slur. */
    readonly dash: readonly number[] | null;
}
export interface MarkingOptions {
    readonly kind: MarkingKind;
    readonly measure: Measure;
    /** 1-based staff number within its part. */
    readonly staff: number;
    /** Underlying mdom element (`Direction`, `Clef`, `Key`, `Time`, `Slur`, `<fermata>`), or null for snapshots. */
    readonly source: MElement | null;
    readonly decorations: Decorations;
    /** Painted Bezier centerline for slurs; null for box markings. */
    readonly curve?: MarkingCurve | null;
    /** Single-glyph stamp for recoloring text/dynamic/fermata markings; null for multi-glyph markings. */
    readonly glyph?: NoteGlyph | null;
}
export declare class Marking extends Element implements Highlightable {
    readonly type = "marking";
    readonly color: Toggle;
    readonly halo: Toggle;
    private readonly kind;
    private readonly measure;
    private readonly staff;
    private readonly source;
    private readonly curve;
    private readonly glyph;
    constructor(rect: Rect, viewport: Viewport, opts: MarkingOptions);
    getKind(): MarkingKind;
    getMeasure(): Measure;
    getStaff(): number;
    /** The painted cubic Bezier centerline for a slur marking; null for box markings. */
    getCurve(): MarkingCurve | null;
    /** Whether drawColor can re-stamp the marking's exact ink (a slur curve or captured glyph). */
    hasInkStamp(): boolean;
    getSources(): readonly MElement[];
    containsPoint(point: {
        x: number;
        y: number;
    }): boolean;
    hitRect(): Rect;
    getHaloShape(): HaloShape;
    drawColor(ctx: CanvasRenderingContext2D, color: string): void;
}
/** Shift a curve's control points into score space. */
export declare function translateCurve(curve: MarkingCurve, dx: number, dy: number): MarkingCurve;
/** Tight bounding box of a cubic Bezier curve, padded by `pad` on every side. */
export declare function curveBounds(curve: MarkingCurve, pad?: number): Rect;
/** Minimum Euclidean distance from `point` to the sampled cubic Bezier polyline. */
export declare function distanceToCubicCurve(point: {
    x: number;
    y: number;
}, curve: MarkingCurve): number;
