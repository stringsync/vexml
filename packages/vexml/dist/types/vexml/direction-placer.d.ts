import type { Direction, Harmony, Barline as MBarline, MElement, Measure, Note } from '@stringsync/mdom';
import { Rect } from '../core/geometry/index.js';
import { type RenderContext, type Stave, StaveNote, TabNote } from 'vexflow/core';
import { Appearance } from './appearance.js';
import { type ChordFrame } from './chord-diagram-glyph.js';
import { CollisionResolver } from './collision-resolver.js';
import type { GeometryCollector } from './geometry-collector.js';
import type { LoadedImage } from './image-loader.js';
import { type TempoModulation } from './metronome-glyph.js';
import type { PaintVoice } from './paint-op.js';
import type { DirectionLineSpan, DocumentPosition, FiguredBassFigure, HarmonySymbol, Pictogram, Placement, ScoreReader, TempoMark, TextFormat } from './score-reader.js';
import type { SpillTracker } from './spill-tracker.js';
interface FinishSystemOptions {
    isLastSystem?: boolean;
}
type OpenFiguredBassExtend = {
    staffKey: string;
    systemIndex: number;
    stave: Stave;
    lastStave: Stave;
    startX: number;
    y: number;
    staveOffsetY: number;
    bandOffsetTop: number;
    bandHeight: number;
    placement: Placement;
};
export declare class DirectionPlacer {
    private readonly context;
    private readonly reader;
    private readonly collisionResolver;
    private readonly geometry;
    private readonly spill;
    private readonly reporter;
    private readonly labelFont;
    private readonly documentFonts;
    private readonly documentPositions;
    private readonly notationFont;
    private readonly notationColor;
    private readonly textColor;
    private readonly scratchViewport;
    private readonly appearance;
    private readonly enclosureWidth;
    private readonly soundingDynamic;
    private readonly belowWords;
    private readonly aboveWords;
    private readonly aboveMarks;
    private readonly placedDynamics;
    private readonly openFiguredBassExtends;
    private readonly dynamics;
    private lastWordGlyph;
    private lastWordInk;
    constructor(context: RenderContext, reader: ScoreReader, collisionResolver: CollisionResolver, geometry: GeometryCollector, spill: SpillTracker, reporter: DirectionReporter, opts: DirectionPlacerOptions);
    mark(): {
        dynamics: Map<string, {
            text: string;
            measure: number;
        }>;
        figuredBassExtends: Map<string, OpenFiguredBassExtend>;
    };
    rewind(mark: {
        dynamics: ReadonlyMap<string, {
            text: string;
            measure: number;
        }>;
        figuredBassExtends: ReadonlyMap<string, OpenFiguredBassExtend>;
    }): void;
    finishSystem(systemIndex: number, opts?: FinishSystemOptions): void;
    suppressesDynamic(key: string, text: string, measureIndex: number): boolean;
    dynamicsOn(stave: Stave): readonly Rect[];
    belowWordsOn(stave: Stave): readonly Rect[];
    aboveWordsOn(stave: Stave): readonly Rect[];
    aboveAnnotationsOn(stave: Stave): readonly Rect[];
    private recordAboveMark;
    placeColumn(column: DirectionColumn): void;
    private barlineX;
    private drawBarlineFermata;
    private drawBarlineWavyLine;
    private drawRehearsal;
    /**
     * Draw a compound rehearsal mark (multiple `<rehearsal>` elements in one `<direction>`,
     * e.g. `12` upright + `bis` italic) inline left-to-right on one baseline inside a single
     * shared enclosure box.
     */
    private drawCompoundRehearsal;
    private measureTempo;
    private drawTempo;
    private harmonyRun;
    private harmonyLayout;
    private drawHarmony;
    private wordsAnchor;
    private interpolateAnchorX;
    private openingTempoAnchorX;
    private openingTimeSignatureX;
    private openingRepeatX;
    private directiveX;
    private wordsAlign;
    private faceOf;
    private decorationOf;
    private placeFiguredBasses;
    private resolveFiguredBassExtendEndX;
    private drawFiguredBassExtendLine;
    private placeCompoundDynamic;
    private placeCompoundWords;
    private dynamicToRun;
    private wordToRun;
    private compoundRunGap;
    private drawCompoundRuns;
    private placeWord;
    private drawWords;
    private recordMarking;
    private xOf;
    private followed;
    private pins;
    private baselineOf;
    sideOf(placement: Placement, position: DocumentPosition | null | undefined): Placement;
    private drawGlyphsBetween;
    private drawPictogram;
    private drawImage;
    private placeBeside;
    drawDirectionLines(lines: readonly DirectionLineTask[], lyricObstacles?: (stave: Stave) => readonly Rect[]): void;
}
/** Resolved sub-beat interpolation target for an offset landing between notes. */
export type SubBeatTarget = {
    nextAnchor?: StaveNote | TabNote;
    fraction: number;
};
/**
 * One measure's metronome mark(s): the rate from a `<beat-unit>` metronome, the note-group
 * relation from a `<metronome-note>` one, or both. At least one is non-null.
 */
export type TempoTask = {
    /** The `<direction>` holding this metronome, matched against preceding tempo words. */
    direction?: Direction;
    tempo: TempoMark | null;
    /** Marks drawn as note glyphs after the bpm mark, left to right. */
    modulations: TempoModulation[];
    /** Which part of the mark sits on its anchor; the first mark's `justify`. */
    justify: 'left' | 'center' | 'right' | null;
    /** The first mark's document position (see ScoreReader.positionOf). Absent or null
     * means it sets none. */
    position?: DocumentPosition | null;
    format?: TextFormat;
    /** Offset-shifted anchor note when `<direction><offset>` moves the tempo mid-bar. */
    anchor?: StaveNote | TabNote;
    subBeat?: SubBeatTarget;
    /** Underlying mdom `<direction>` element carrying this tempo mark. */
    source?: MElement;
};
/** A queued chord symbol (or fret diagram) and what to print there. */
export type HarmonyTask = {
    staveNote: StaveNote | TabNote;
    subBeat?: SubBeatTarget;
    /** Target stave when `<harmony><staff>` routes the symbol or frame to a specific staff. */
    stave?: Stave;
    text: string;
    symbol: HarmonySymbol;
    frame: ChordFrame | null;
    placement: Placement;
    source: Harmony;
    /** The <harmony>'s document position (see ScoreReader.positionOf), followed for the
     * plain-text symbol. Absent or null means it sets none. */
    position?: DocumentPosition | null;
    framePosition?: DocumentPosition | null;
    color?: string | null;
    format?: TextFormat;
};
export type WordsTask = {
    source?: MElement;
    /** The `<direction>` holding this `<words>` element, for grouping compound runs. */
    direction?: Direction;
    /** Document-order index within its `<direction>` across `<words>` and `<dynamics>`. */
    directionOrder?: number;
    dynamicDirection?: Direction;
    /** Bare `sub.`/`subito` written before a dynamic, kept to its right per Behind Bars p. 107. */
    subitoAfterDynamic?: boolean;
    /** The `<direction>` holding this word when a `<metronome>` follows it inline. */
    tempoDirection?: Direction;
    stave: Stave;
    text: string;
    /** The text is a SMuFL glyph (an <other-direction smufl>), drawn in the notation font.
     * Absent means it is words. */
    glyph?: boolean;
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    placement: Placement;
    opensBar?: boolean;
    closesBar?: boolean;
    directive?: boolean;
    tempo?: boolean;
    explicitSize?: boolean;
    /** The <words> element's formatting. Absent means the document asks for none. */
    format?: TextFormat;
    /** The <words> element's document position (see ScoreReader.positionOf). Absent or null
     * means it sets none. */
    position?: DocumentPosition | null;
    voice?: PaintVoice;
};
/** A queued `<barline><fermata>`: the part stave it sits over (the top one) or under (the
 * bottom one, when inverted) and the edge or middle divider of that stave's measure it holds. */
export type BarlineFermataTask = {
    stave: Stave;
    location: 'left' | 'right' | 'middle';
    shape: string;
    inverted: boolean;
    fermata?: MElement;
    color?: string | null;
    source?: MBarline;
};
/** A queued `<barline><wavy-line>`: the part stave it sits over or under, its barline edge
 * or middle divider, glyph, optional color, and document position. */
export type BarlineWavyLineTask = {
    stave: Stave;
    location: 'left' | 'right' | 'middle';
    placement: Placement;
    glyph: string;
    color: string | null;
    position: DocumentPosition | null;
    source?: MBarline;
};
/** A queued dynamics marking: a words task plus whether the marking spells out of SMuFL's
 * dynamic letters (and so engraves as glyphs in the notation font). */
export type DynamicsTask = {
    source?: MElement;
    direction?: Direction;
    /** Document-order index within its `<direction>` across `<words>` and `<dynamics>`. */
    directionOrder?: number;
    stave: Stave;
    text: string;
    glyph: boolean;
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    placement: Placement;
    /** The <dynamics> element's formatting. Absent means the document asks for none. */
    format?: TextFormat;
    /** The <dynamics> element's document position (see ScoreReader.positionOf). Absent or
     * null means it sets none. */
    position?: DocumentPosition | null;
    voice?: PaintVoice;
};
/** A queued symbol-style direction: the SMuFL string it engraves, centered on its note. */
export type SymbolTask = {
    stave: Stave;
    /** The lower stave of a grand-staff pair when a damping sign sits between the two staves. */
    lowerStave?: Stave;
    glyph: string;
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    placement: Placement;
    /** The damping sign falls on beat 1 of its measure, so on a centered whole-measure rest
     * it sits just after the opening barline instead of centered over the rest. */
    opensBar?: boolean;
    /** Anchor at the right edge of the notehead instead of its center (principal-voice closing
     * hooks that trail the last note of a phrase). */
    anchorEnd?: boolean;
    /** Invert the glyph vertically when placed below the stave (principal-voice hooks). */
    flipBelow?: boolean;
    voice?: PaintVoice;
    color?: string | null;
};
/** A queued <harp-pedals> diagram: the glyph string, divider included. */
export type HarpPedalTask = {
    stave: Stave;
    /** The lower stave of a grand-staff pair when the diagram sits between the two staves. */
    lowerStave?: Stave;
    glyphs: string;
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    placement: Placement;
    /** The <harp-pedals> element's document position (see ScoreReader.positionOf). Absent
     * or null means it sets none. */
    position?: DocumentPosition | null;
    voice?: PaintVoice;
    color?: string | null;
};
/** A queued percussion pictogram, accordion registration or scordatura, drawn on its
 * stave's `placement` side at the laid-out x of the note it applies to. */
export type PictogramTask = {
    stave: Stave;
    symbol: Pictogram;
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    placement: Placement;
    voice?: PaintVoice;
    color?: string | null;
};
/** Where a bare `<figured-bass><figure><extend/>` stops within its measure. */
export type FiguredBassExtendEndTarget = {
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    beforeLead?: boolean;
};
/** A queued `<image>` direction with its decoded image, optional MusicXML dimensions in tenths
 * (= px), alignment, and optional document position. */
export type ImageTask = {
    stave: Stave;
    image: LoadedImage;
    width: number | null;
    height: number | null;
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    placement: Placement | null;
    position: DocumentPosition | null;
    halign: 'left' | 'center' | 'right' | null;
    valign: 'top' | 'middle' | 'bottom' | null;
    voice?: PaintVoice;
};
/** A queued <figured-bass> stack. `figures` is the whole stack, top row first; it draws as
 * one row per figure under (or over) its bound stave. */
export type FiguredBassTask = {
    stave: Stave;
    /** Stable staff key (`<partIndex>:<staffNumber>`) for cross-barline/system extenders. */
    staffKey?: string;
    figures: readonly FiguredBassFigure[];
    anchor: StaveNote | TabNote | undefined;
    subBeat?: SubBeatTarget;
    placement?: Placement | null;
    extendEnd?: FiguredBassExtendEndTarget;
    /** The stack's document position (see ScoreReader.positionOf), which its top figure
     * takes; the rest stack off it. Absent or null means it sets none. */
    position?: DocumentPosition | null;
    color?: string | null;
    format?: TextFormat;
};
/** A <bracket>/<dashes> span with its endpoint notes as drawn; undefined when an endpoint
 * sits on a hidden staff. */
export type DirectionLineTask = {
    span: DirectionLineSpan;
    start: StaveNote | undefined;
    stop: StaveNote | undefined;
    /** Stave hosting this segment when split across a system break. */
    stave?: Stave;
    /** Explicit left x for a continuation segment starting at a system's note area. */
    leftX?: number;
    /** Explicit right x for a segment running to a system's closing barline. */
    rightX?: number;
};
export interface DirectionColumn {
    measureIndex: number;
    systemIndex: number;
    /** Whether this column opens a system (affecting system-opening repeat-sign tempo alignment). */
    isSystemStart: boolean;
    /** The system's top stave at this column, where measure-level marks print; undefined
     * until a stave exists. */
    topStave: Stave | undefined;
    /** The first part's measure: a rehearsal or navigation mark belongs to the measure
     * rather than to one part (every part carries the same one), so it's read from the
     * first part like the barline decorations. */
    measure: Measure | undefined;
    /** Resolves an mdom note to its laid-out StaveNote or TabNote, for offset-anchored measure marks. */
    resolveNote?: (note: Note) => StaveNote | TabNote | undefined;
    /** The printed "Nx" label of a repeat played more than twice, or null. */
    repeatTimesLabel: string | null;
    fermatas: readonly BarlineFermataTask[];
    wavyLines?: readonly BarlineWavyLineTask[];
    /** Formatted x of each `<barline location="middle">` BarNote in this column. */
    midBarlineX?: ReadonlyMap<MBarline, number>;
    words: readonly WordsTask[];
    dynamics: readonly DynamicsTask[];
    symbols: readonly SymbolTask[];
    pictograms: readonly PictogramTask[];
    images?: readonly ImageTask[];
    figuredBasses: readonly FiguredBassTask[];
    /** Each visible stave in this column keyed by `<partIndex>:<staffNumber>`, so open
     * figured-bass extenders track their stave across empty bars and system breaks. */
    staveByStaffKey?: ReadonlyMap<string, Stave>;
    harpPedals: readonly HarpPedalTask[];
    harmonies: readonly HarmonyTask[];
    tempos: ReadonlyArray<{
        stave: Stave;
    } & TempoTask>;
    /** Tab staves opening the score with a `<capo>`, printed "Capo N" over their left edge. */
    capos: ReadonlyArray<{
        stave: Stave;
        fret: number;
    }>;
}
export interface DirectionReporter {
    /** Which stave row (of the current measure column) a stave sits on: the collision
     * band its text registers under. */
    rowOf(stave: Stave): number | undefined;
    /** Which part and 1-based staff number own `stave`, for recording hit-testable markings. */
    ownerOf?(stave: Stave): {
        part: string;
        staff: number;
    } | undefined;
    /** How far an above-stave annotation reached over its stave, so pass two opens the gap
     * to the stave above wide enough to hold it. */
    recordAnnotationSpill(stave: Stave, rect: Rect): void;
    /** The below-stave mirror of recordAnnotationSpill: how far a below-stave annotation
     * reached under its stave (also grows the page and system bottoms). */
    recordAnnotationDrop(stave: Stave, rect: Rect): void;
    /** A below-stave dynamic (or its inline qualifier) landed at `rect` on `stave` in
     * `system`: have any lyrics on that stave hang clear of it on the next pass. */
    dropLyricsBelow(system: number, stave: Stave, rect: Rect): void;
    /** Ink that reached `top`: keeps the page crop above it. */
    growPageTop(top: number): void;
    /** Ink that reached `bottom`: keeps the page crop below it. */
    growPageBottom(bottom: number): void;
}
export interface DirectionPlacerOptions {
    /** The face beside-stave text is typed in. */
    labelFont: string;
    /** Type text in the face its document names, over labelFont (Config.documentFonts).
     * Absent means labelFont alone. */
    documentFonts?: boolean;
    /** Whether a mark's own default-y, relative-x and relative-y place it
     * (Config.layout.documentLayout): 'follow' takes the document's position as the mark's
     * natural one and still clears it of what is placed, 'strict' pins it there. Absent
     * ignores the document's positions. */
    documentPositions?: 'follow' | 'strict';
    /** The SMuFL face for markings that engrave as music (dynamics, segno/coda,
     * pictograms). */
    notationFont: string;
    notationColor: string;
    textColor: string;
    /** The drawable region of the scratch canvas; a mark anchored near its right edge is
     * nudged back inside rather than clipped. */
    scratchViewport: Rect;
    /** The document's line widths for brackets, dashes and enclosures. Absent means vexml's
     * own. */
    appearance?: Appearance;
}
export {};
