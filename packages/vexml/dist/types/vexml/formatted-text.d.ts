import { Rect } from '../core/geometry/index.js';
import { type RenderContext } from 'vexflow/core';
import type { NoteGlyph } from './geometry-collector.js';
import { type EnclosureShape } from './text-enclosure.js';
export declare class FormattedText {
    private readonly context;
    private readonly text;
    private readonly style;
    /** The box's size once rotated: what the collision resolver places. */
    readonly w: number;
    readonly h: number;
    private readonly boxW;
    private readonly boxH;
    private readonly textW;
    private readonly inkLeft;
    private readonly innerH;
    private readonly overlinePad;
    private readonly lines;
    private readonly lineWidths;
    private readonly lineStep;
    private readonly tracking;
    private readonly enclosure;
    constructor(context: RenderContext, text: string, style: FormattedTextStyle);
    private measureLine;
    private drawLineText;
    /** Top of the placed box that aligns the text's ink (or baseline) on anchorY.
     * Decorations travel with the text; they do not change its alignment point. */
    topAt(anchorY: number, align: 'top' | 'middle' | 'bottom' | 'baseline'): number;
    private baselineIn;
    private radians;
    /** Draw the text, its underlines and its enclosure into `placed`, a `w` × `h` box, in the
     * context's current font, fill and stroke. */
    draw(placed: Rect): void;
    /** Exact glyph stamp for recoloring an unrotated, unflipped run on an overlay, or null. */
    glyphAt(placed: Rect): NoteGlyph | null;
    /** Tight ink box of an unenclosed, unrotated run (trims empty em headroom on SMuFL dynamics),
     * falling back to `placed` when enclosed, rotated, or metrics are unavailable. */
    inkRect(placed: Rect): Rect;
    private drawUpright;
}
export type FormattedTextStyle = {
    /** The face the context is set to, to measure the ink an enclosure holds. */
    font: {
        family: string;
        size: number;
        weight: string;
        fontStyle: string;
    };
    /** The height of the text's box: the font size, or the ink's when that is shorter. */
    textHeight: number;
    /** Whether the ink hangs down from the baseline rather than standing on it. */
    hangs?: boolean;
    /** How many lines run under the text. Absent means none. */
    underline?: number;
    /** How many lines run over the text. Absent means none. */
    overline?: number;
    /** How many strike-through lines run through the text. Absent means none. */
    lineThrough?: number;
    /** Extra spacing between characters, in ems. Absent means normal. */
    letterSpacing?: number;
    /** Multi-line spacing multiplier (e.g. 1.5 for 150%). Absent means 1.2. */
    lineHeight?: number;
    /** MusicXML `@dir` text directionality (`ltr`, `rtl`, `lro`, `rlo`). */
    dir?: 'ltr' | 'rtl' | 'lro' | 'rlo';
    /** The shape drawn around the text. Absent means none. */
    enclosure?: EnclosureShape;
    /** Air between the text and its enclosure. */
    padding?: number;
    /** The enclosure's stroke width (`<line-width type="enclosure">`). Absent means 1px. */
    enclosureWidth?: number;
    /** Degrees clockwise the whole box turns, about its middle. Absent means upright. */
    rotation?: number;
    /** Reflect vertically about the box's center. Absent means upright. */
    flipY?: boolean;
};
