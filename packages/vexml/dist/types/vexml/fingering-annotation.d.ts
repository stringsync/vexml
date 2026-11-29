import { TechnicalAnnotation } from './technical-annotation.js';
export interface FingeringAnnotationOptions {
    /** Set in italic typeface (Behind Bars p. 374: right-hand `<pluck>` letters `p`, `i`, `m`, `a`). */
    italic?: boolean;
    /** Whether MusicXML supplied an explicit `placement="above"` or `placement="below"`. */
    explicitPlacement?: boolean;
    /** Whether an unplaced mark moves below the stave in lower-voice two-voice writing. */
    lowerVoiceBelow?: boolean;
}
export declare class FingeringAnnotation extends TechnicalAnnotation {
    readonly italic: boolean;
    private readonly explicitPlacement;
    private readonly lowerVoiceBelow;
    constructor(text: string, below: boolean, opts?: FingeringAnnotationOptions);
    /** Place an unplaced fingering below the stave in lower-voice writing (Behind Bars p. 309). */
    placeLowerVoiceBelow(): this;
    rowHeight(): number;
}
