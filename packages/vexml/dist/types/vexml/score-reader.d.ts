import { type Barline, type BeamRun, Chord, Clef, Direction, type EndingSystem, type Harmony, type Key, MElement, type Measure, Note, type Part, type Score, type Time } from '@stringsync/mdom';
import { Appearance } from './appearance.js';
import type { ChordFrame } from './chord-diagram-glyph.js';
import { DocumentLayout } from './document-layout.js';
import type { DynamicGlyphs } from './dynamic-glyphs.js';
import type { ImageSourceRef } from './image-loader.js';
import type { TempoModulation } from './metronome-glyph.js';
import type { PaintVoice } from './paint-op.js';
import type { Jump, TempoChange } from './sequence.js';
import { type EnclosureShape } from './text-enclosure.js';
export declare class ScoreReader {
    private readonly dynamics;
    private readonly measureBeats;
    private readonly lengths;
    private readonly noteLists;
    private readonly noteReads;
    private readonly midClefCache;
    private readonly midKeyCache;
    private readonly midTimeCache;
    private readonly staffVoiceCache;
    private readonly voiceCache;
    private readonly divisionsByMeasure;
    private readonly staffStyleCache;
    private readonly wordFonts;
    private readonly lyricStavesByPart;
    private readonly inferredAccidentalScores;
    private readonly inferredAccidentalCache;
    constructor(dynamics: DynamicGlyphs);
    measureBeatOf(note: Note): number | null;
    beatsOf(note: Note): number | null;
    notesOf(measure: Measure): Note[];
    private readNote;
    beamsOf(note: Note): Note['beams'];
    technicalsOf(note: Note): Note['technicals'];
    isPluckedStringPart(part: Part): boolean;
    private readonly pluckedStringParts;
    private detectPluckedStringPart;
    isLowerGrandStaff(note: Note): boolean;
    lyricsOf(note: Note): Note['lyrics'];
    ornamentsOf(note: Note): Note['ornaments'];
    accidentalMarksOf(note: Note): MElement[];
    dotsOf(note: Note): number;
    accidentalOf(note: Note): Note['accidental'];
    infersAccidentals(score: Score): boolean;
    inferredAccidentalOf(note: Note): number | undefined;
    tiesOf(note: Note): Note['ties'];
    isChordMember(note: Note): boolean;
    beamRuns(notes: Note[]): BeamRun[];
    staffVoices(measure: Measure, staffNumber: string): StaffVoice[];
    voicesOf(measure: Measure): MeasureVoice[];
    private projectVoices;
    keyIdentity(key: Key | null): string | null;
    meterFloor(measure: Measure, staffNumber?: string): number;
    polymetreRatio(measure: Measure, staffNumber?: string): {
        actual: number;
        normal: number;
    } | null;
    meterBeats(time: Time | null): number;
    beatUnit(time: Time | null): number;
    midBarlinesOf(measure: Measure): MidBarline[];
    barlineAt(measure: Measure, location: 'left' | 'right'): Barline | null;
    private barlineLocationOf;
    barlineFermatasOf(measure: Measure): BarlineFermata[];
    barlineWavyLinesOf(measure: Measure): BarlineWavyLine[];
    midClefsOf(measure: Measure, staffNumber: string): {
        beat: number;
        clef: Clef;
    }[];
    midKeysOf(measure: Measure, staffNumber: string): {
        beat: number;
        key: Key;
    }[];
    midTimesOf(measure: Measure, staffNumber: string): {
        beat: number;
        time: Time;
    }[];
    multiRestsOf(parts: Part[]): {
        leads: Map<number, number>;
        hidden: Set<number>;
        symbols: Set<number>;
    };
    private multiRestUsesSymbols;
    measureStyleOf(measure: Measure, staffNumber: string): MeasureStyleMark | null;
    noteStyleOf(note: Note): NoteStyle;
    bendOf(note: Note): TabBendMark | null;
    isRhythmSlashed(note: Note): boolean;
    private staffStylesOf;
    clefAtEndOf(measure: Measure | undefined, staffNumber: string): Clef | null;
    keyAtEndOf(measure: Measure | undefined, staffNumber: string): Key | null;
    timeAtEndOf(measure: Measure | undefined, staffNumber: string): Time | null;
    openingClefOf(part: Part, measureIndex: number, staffNumber: string): Clef | null;
    /**
     * The `<print><measure-numbering>` that leads `measure`, or null when its <print> sets none.
     * It holds from here on in its part until the next one, which the caller carries forward.
     * `system` (which part of the system shows the number) and `staff` (which of the part's
     * staves the number rides) are null when absent.
     */
    measureNumberingOf(measure: Measure): MeasureNumberingMark | null;
    tempoOf(measure: Measure): TempoMark | null;
    temposOf(measure: Measure): TempoGroup[];
    modulationOf(measure: Measure): TempoModulation | null;
    rateModulationOf(measure: Measure): TempoModulation | null;
    private tiedUnitsOf;
    private unitNotesOf;
    private justifyOf;
    playbackTempoOf(measure: Measure): TempoMark | null;
    playbackTempoChangesOf(measure: Measure): TempoChange[];
    private soundPlaybackBeatOf;
    swingOf(measure: Measure): Swing | null;
    wordsOf(measure: Measure): {
        text: string;
        glyph: boolean;
        source?: MElement;
        direction?: Direction;
        directionOrder?: number;
        dynamicDirection?: Direction;
        subitoAfterDynamic?: boolean;
        tempoDirection?: Direction;
        staffNumber: string;
        lead: Note | null;
        subBeat?: SubBeatAnchor;
        placement: Placement;
        opensBar: boolean;
        closesBar: boolean;
        directive: boolean;
        tempo: boolean;
        explicitSize: boolean;
        format: TextFormat;
        position: DocumentPosition | null;
        voice?: PaintVoice;
    }[];
    private directionVoiceOf;
    private offsetBeatsOf;
    private offsetAnchorOf;
    bezierScaleOf(measure: Measure): {
        divisions: number;
        beats: number;
    };
    private divisionsAt;
    private anchorAtBeat;
    private leadAtBeat;
    staffHasLyrics(part: Part, staffNumber: string): boolean;
    dynamicsOf(measure: Measure): {
        text: string;
        glyph: boolean;
        source: MElement;
        direction?: Direction;
        directionOrder?: number;
        staffNumber: string;
        lead: Note | null;
        subBeat?: SubBeatAnchor;
        placement: Placement;
        format: TextFormat;
        position: DocumentPosition | null;
        voice?: PaintVoice;
    }[];
    /** Document-order index of each printed `<words>` and `<dynamics>` across a direction's `<direction-type>` blocks. */
    private inlineOrderOf;
    symbolsOf(measure: Measure): {
        glyph: string;
        staffNumber: string;
        lead: Note | null;
        subBeat?: SubBeatAnchor;
        placement: Placement | null;
        isDamp: boolean;
        opensBar: boolean;
        anchorEnd: boolean;
        flipBelow: boolean;
        voice?: PaintVoice;
        color: string | null;
    }[];
    /** Every `<image>` direction and page-one `<credit-image>` source in `score`, so the
     * image loader can decode them before layout and engraving. */
    imageSourcesOf(score: Score): ImageSourceRef[];
    /** A measure's `<image>` directions, in document order, with dimensions in tenths (= px),
     * alignment, staff/note anchoring, and optional document position. */
    imagesOf(measure: Measure): DirectionImage[];
    private directionSymbolOf;
    harpPedalsOf(measure: Measure): {
        glyphs: string;
        staffNumber: string;
        lead: Note | null;
        subBeat?: SubBeatAnchor;
        placement: Placement | null;
        position: DocumentPosition | null;
        voice?: PaintVoice;
        color: string | null;
    }[];
    rehearsalsOf(measure: Measure): {
        text: string;
        direction?: Direction;
        format: TextFormat;
        position: DocumentPosition | null;
        lead?: Note;
        subBeat?: SubBeatAnchor;
    }[];
    figuredBassesOf(measure: Measure): FiguredBassStack[];
    editorialMarksOf(measure: Measure): EditorialMark[];
    navigationsOf(measure: Measure): NavigationMark[];
    pictogramsOf(measure: Measure): {
        symbol: Pictogram;
        staffNumber: string;
        lead: Note | null;
        subBeat?: SubBeatAnchor;
        placement: Placement;
        voice?: PaintVoice;
        color: string | null;
    }[];
    pedalsOf(measure: Measure): PedalMark[];
    private onStaffOf;
    private lastOnStaff;
    wedgesOf(measure: Measure): WedgeMark[];
    octaveShiftsOf(part: Part): OctaveShiftSpan[];
    private isFinaleSoftware;
    directionLinesOf(part: Part): DirectionLineSpan[];
    harmoniesOf(measure: Measure): {
        lead: Note;
        subBeat?: SubBeatAnchor;
        beat: number | null;
        spread?: true;
        staff: string;
        text: string;
        symbol: HarmonySymbol;
        frame: ChordFrame | null;
        framePosition: DocumentPosition | null;
        placement: Placement;
        source: Harmony;
        position: DocumentPosition | null;
        color: string | null;
        format: TextFormat;
    }[];
    endBeatOf(voices: {
        chords: Chord[];
    }[]): number;
    barlineBreaks(score: Score): Set<number>;
    mensurstrichSpans(score: Score): Array<{
        fromPart: number;
        toPart: number;
    }>;
    private groupStarts;
    groupTimeSpans(score: Score): Array<{
        fromPart: number;
        toPart: number;
    }>;
    partGroups(score: Score): PartGroup[];
    partLabelSpans(part: Part): {
        name: readonly LabelSpan[] | null;
        abbreviation: readonly LabelSpan[] | null;
    };
    partLabels(part: Part): {
        name: string | null;
        abbreviation: string | null;
    };
    partLabelFormat(part: Part, kind: 'name' | 'abbreviation'): TextFormat | null;
    partLabelSpansAt(part: Part, measureIndex: number): {
        name: readonly LabelSpan[] | null;
        abbreviation: readonly LabelSpan[] | null;
        nameHere: boolean;
    };
    partLabelsAt(part: Part, measureIndex: number): {
        name: string | null;
        abbreviation: string | null;
        nameHere: boolean;
    };
    measureDistanceOf(score: Score, measureIndex: number): number;
    documentLayoutOf(score: Score): DocumentLayout;
    systemDividersOf(score: Score): SystemDividersPlan;
    appearanceOf(score: Score): Appearance;
    private layoutBlockOf;
    private blankPagesOf;
    private pageMarginsOf;
    headerOf(score: Score): ScoreHeader | null;
    /** Per-line `<credit-words>` styling and document coordinates for `score`'s header, or null. */
    headerStylesOf(score: Score): ScoreHeaderStyles | null;
    private readHeader;
    private creditHeader;
    private creditSide;
    private catalogHeader;
    private identificationRights;
    private labelSpansOf;
    measureRepeats(measures: readonly Measure[]): MeasureRepeat[];
    measureJumps(measures: readonly Measure[]): Jump[][];
    private navigationJumps;
    /** How many passes an ending covers, from its `<ending number>` ("1", "1,2", "1-3"). */
    private endingPasses;
    /** The FIRST pass an ending covers ("1" -> 1, "2,3" -> 2, "3-4" -> 3). Playback compares
     * this across adjacent runs: a number that doesn't climb means the volta group restarted,
     * i.e. the new run belongs to an enclosing repeat block. Defaults to 1 for a malformed or
     * absent attribute, which reads as a restart and so errs toward splitting rather than
     * merging two unrelated groups. */
    private endingFirstPass;
    /**
     * One side of a metric modulation, as the drawing side wants it. Beams are counted rather
     * than tracked as a run: a 'begin'/'continue' marker means that beam level carries on to the
     * NEXT note, so counting them gives the beams to draw in the gap, while an 'end'/'backward
     * hook' marker only says this note is beamed at all.
     */
    private modulationNotesOf;
    /**
     * A `<direction>`'s placement attribute. MusicXML leaves it optional and the default is
     * renderer's choice, so each caller names the fallback it wants: 'above' keeps an unmarked
     * directive where it has always drawn, and the ones that engrave BELOW by convention
     * (dynamics, wedges) say so.
     */
    private placementOf;
    private pictogramElementOf;
    private pictogramOf;
    measureWidthOf(measure: Measure): number | null;
    positionOf(element: MElement, host?: {
        placement: Placement | null;
    } | null): DocumentPosition | null;
    private wordFontOf;
    private optionalFormatOf;
    private formatOf;
    private harmonyExtensionSigns;
    private harmonySymbol;
    private harmonyChordSymbol;
    private alterSign;
    private analysisSymbol;
    private numeralText;
    private numeralKeyText;
    private degreeBrackets;
    private degreeTexts;
    private harmonyAlter;
    private bassText;
    private frameOf;
    private multiRestCountOf;
    /** MusicXML `<group-symbol>` -> the connector vexml draws. null means "draw nothing". */
    private groupSymbol;
    private readBarlines;
    private wingedOf;
    private tenthsOf;
}
/**
 * A chord symbol laid out for drawing: `head` (root, kind, any opening bracket), a
 * column of degrees stacked bottom-up beside it, then `tail` (closing bracket, bass).
 * Inline degrees ride in `head`, leaving `stack` and `tail` empty. `text` is the whole
 * symbol on one line, as a fret-box title prints it. A Roman numeral's inversion figures
 * ride in `stack` too, with `hang` set: the column hangs from the numeral's top, so a lone
 * 7 reads as a superscript and a 6/5 straddles the baseline, where a chord symbol's
 * degrees stand on it.
 */
export type HarmonySymbol = {
    text: string;
    head: string;
    stack: string[];
    tail: string;
    hang: boolean;
    /** Stacked sub-chords of a polychord (`harmony.chords[0..]`), top chord first. */
    polychord?: HarmonySymbol[];
    /** Split root/kind when `<kind halign/valign>` positions the suffix separately. */
    kindPart?: {
        root: string;
        kind: string;
        rest: string;
        halign: 'left' | 'center' | 'right' | null;
        valign: 'top' | 'middle' | 'bottom' | 'baseline' | null;
    };
};
/**
 * A metronome mark: the beat-unit's vexflow duration code plus its bpm. The optional
 * fields are the printed variants: augmentation dots on either unit, a second unit for
 * the note-equals-note metric modulation, and the parenthesized form. Only the drawing
 * path reads them; playback needs `bpm` alone.
 */
/** Where a part's measure numbers go, from its `<print><measure-numbering>`. */
export type MeasureNumberingMark = {
    /** 'none' numbers nothing, 'measure' every measure, 'system' each system's first. */
    value: 'none' | 'measure' | 'system';
    system: SystemRelation | null;
    staff: string | null;
};
/** MusicXML's system-relation-number: which part of the system shows the number. */
export type SystemRelation = (typeof SYSTEM_RELATIONS)[number];
declare const SYSTEM_RELATIONS: readonly ['only-top', 'only-bottom', 'also-top', 'also-bottom', 'none'];
/**
 * Sub-beat interpolation when a `<direction>` or `<harmony>` `<offset>` lands strictly
 * between two note onsets (or between the last note and the barline).
 */
export type SubBeatAnchor = {
    /** The next chord's lead note in the measure, or null to interpolate to the measure's end. */
    nextLead: Note | null;
    /** Position between the anchor note (0) and `nextLead` / measure end (1). */
    fraction: number;
};
export type TempoMark = {
    /** The `<direction>` holding this metronome, used to place it inline after preceding
     * tempo `<words>` in the same direction. */
    direction?: Direction;
    duration: string;
    bpm: number;
    dots?: number;
    duration2?: string | null;
    dots2?: number;
    parenthesis?: boolean;
    justify?: 'left' | 'center' | 'right' | null;
    /** The `<metronome>`'s document position (see ScoreReader.positionOf). */
    position?: DocumentPosition | null;
    /** Offset-shifted anchor note when `<direction><offset>` moves the mark off beat 0. */
    lead?: Note;
    /** Sub-beat interpolation when `<direction><offset>` lands between notes. */
    subBeat?: SubBeatAnchor;
    /** Optional font/color formatting on `<metronome>` or its `<direction>`. */
    format?: TextFormat;
};
/** One `<direction>`'s metronome marks (rate and/or note-group modulations). */
export type TempoGroup = {
    direction: Direction;
    tempo: TempoMark | null;
    modulations: TempoModulation[];
    justify: 'left' | 'center' | 'right' | null;
    position: DocumentPosition | null;
    format?: TextFormat;
    lead?: Note;
    subBeat?: SubBeatAnchor;
};
/** A non-note editorial `<footnote>` or `<level>` mark on a measure, direction, or barline. */
export type EditorialMark = {
    text: string;
    staffNumber?: string;
    lead?: Note | null;
    subBeat?: SubBeatAnchor;
    location?: 'left' | 'right' | 'middle';
    barline?: Barline;
    format?: TextFormat;
};
/**
 * A `<sound><swing>` instruction: the on-beat:off-beat duration ratio (`first`:`second`)
 * and `unit`, the swung note value in quarter-note beats (eighth = 0.5, 16th = 0.25). An
 * even `first === second` is straight time.
 */
export type Swing = {
    first: number;
    second: number;
    unit: number;
};
/** One of a measure's voices: the staff mdom gives it (its first note's) and its chords. */
export type MeasureVoice = {
    staff: string;
    chords: Chord[];
};
export type StaffVoice = {
    chords: Chord[];
    beamChords: Chord[] | null;
    run: Chord[];
};
/** Which side of the staff a `<direction>` prints on. */
export type Placement = 'above' | 'below';
/** Continuation line marker on a `<figured-bass><figure><extend>`. */
export type FiguredBassExtend = 'start' | 'continue' | 'stop' | 'bare';
/** One row of a `<figured-bass>` stack. */
export type FiguredBassFigure = {
    /** Printed text (prefix sign + numeral + suffix sign), or empty for an extend-only row. */
    text: string;
    /** Continuation line marker, or null when absent. */
    extend: FiguredBassExtend | null;
};
/** Where a bare `<extend/>` line stops within its measure. */
export type FiguredBassExtendEnd = {
    /** Anchor note at or before the end beat, or null to run to the stave's noteEndX. */
    lead: Note | null;
    /** Sub-beat interpolation past `lead` when the end beat falls between chords. */
    subBeat?: SubBeatAnchor;
    /** True when the end beat lands at `lead`'s onset (stop just before its notehead). */
    beforeLead?: boolean;
};
/** One `<figured-bass>` stack read from a measure. */
export type FiguredBassStack = {
    lead: Note;
    subBeat?: SubBeatAnchor;
    staffNumber: string;
    placement: Placement | null;
    figures: FiguredBassFigure[];
    extendEnd?: FiguredBassExtendEnd;
    durationBeats: number | null;
    position: DocumentPosition | null;
    color?: string | null;
    format?: TextFormat;
};
/**
 * Where a document puts a mark, from its position attributes (see ScoreReader.positionOf):
 * `y` the default-y baseline in px above the staff's top line, or null for none; `dx` and
 * `dy` the relative-x and relative-y, px right and up of the position that applies; `side`
 * the side the default-y implies when the direction names no placement, else null.
 */
export type DocumentPosition = {
    /** Default-x from the measure start (frame offsets use the musical anchor). */
    x?: number | null;
    y: number | null;
    dx: number;
    dy: number;
    side: Placement | null;
};
export type TextFormat = {
    /** The text's vertical alignment on default-y under documentLayout. */
    valign: 'top' | 'middle' | 'bottom' | 'baseline' | null;
    /** The MusicXML font-family the document names, a comma-separated list of faces; null for
     * none. Drawn only under Config.documentFonts. */
    family: string | null;
    italic: boolean | null;
    bold: boolean | null;
    /** The size as a ratio to the element's usual size; 1 when the document sets none. */
    scale: number;
    enclosure: EnclosureShape | 'none' | null;
    /** How many lines run under the text; 0 for none. */
    underline: number;
    /** How many lines run over the text; absent means 0. */
    overline?: number;
    /** How many strike-through lines run through the text; absent means 0. */
    lineThrough?: number;
    /** Extra character spacing in ems; absent means normal. */
    letterSpacing?: number;
    /** Multi-line height multiplier; absent means normal. */
    lineHeight?: number;
    /** MusicXML `@dir` text directionality. */
    dir?: 'ltr' | 'rtl' | 'lro' | 'rlo';
    /** Degrees clockwise the text turns, -180 to 180; 0 for upright. */
    rotation: number;
    /** Where the text sits on its anchor x, from halign, else justify. */
    align: 'left' | 'center' | 'right' | null;
    /** Explicit MusicXML `@color` (CSS-normalized), or null to use the theme ink role. */
    color?: string | null;
};
export type DirectionImage = {
    /** Trimmed MusicXML `source` attribute (data URI or `.mxl` archive-relative path). */
    source: string;
    /** Optional MusicXML `type` attribute (MIME type). */
    type: string | null;
    /** Explicit width in tenths (= px), or null when omitted or non-positive. */
    width: number | null;
    /** Explicit height in tenths (= px), or null when omitted or non-positive. */
    height: number | null;
    staffNumber: string;
    lead: Note | null;
    subBeat?: SubBeatAnchor;
    placement: Placement | null;
    position: DocumentPosition | null;
    halign: 'left' | 'center' | 'right' | null;
    valign: 'top' | 'middle' | 'bottom' | null;
    voice?: PaintVoice;
};
export type Pictogram = {
    kind: 'glyph';
    glyph: string;
    enclosure?: {
        glyphs: string[];
        head: string;
        tip: number;
    };
} | {
    kind: 'text';
    text: string;
} | {
    kind: 'accordion';
    high: boolean;
    middle: number;
    low: boolean;
};
export type PedalMark = {
    lead: Note;
    subBeat?: SubBeatAnchor;
    type: 'start' | 'change' | 'stop';
    number: string;
    line: boolean;
    sign: boolean;
    abbreviated: boolean;
    sostenuto: boolean;
    unmarked: boolean;
    voice?: PaintVoice;
    color?: string | null;
};
export type WedgeMark = {
    lead: Note;
    subBeat?: SubBeatAnchor;
    type: 'start' | 'stop';
    number: string;
    crescendo: boolean;
    placement: Placement;
    dash: number[] | null;
    niente: boolean;
    spread: number | null;
    trailing: boolean;
    downbeat?: boolean;
    positioned?: boolean;
    voice?: PaintVoice;
    color?: string | null;
};
export type OctaveShiftSpan = {
    notes: Note[];
    octaves: number;
    label: string;
    suffix: string;
    above: boolean;
    voice?: PaintVoice;
    color?: string | null;
};
/** How a <bracket> terminates at one of its ends. */
export type LineEnd = 'up' | 'down' | 'both' | 'arrow' | 'none';
export type DirectionLineSpan = {
    /** Which element drew it, the `<line-width>` type it is drawn at. */
    kind: 'bracket' | 'dashes';
    from: Note;
    to: Note;
    above: boolean;
    dash: number[] | null;
    startEnd: LineEnd;
    stopEnd: LineEnd;
    startEndLength?: number | null;
    stopEndLength?: number | null;
    voice?: PaintVoice;
    color?: string | null;
};
export declare const LINE_TYPE_DASH: Record<string, number[] | null>;
export declare function lineDashOf(element: {
    getAttribute(name: string): string | null;
}, defaultLineType?: string): number[] | null;
/** One styled run within a part or part-group label (`<display-text>`, `<accidental-text>`, or plain name). */
export type LabelSpan = {
    text: string;
    format: TextFormat | null;
};
/** A `<part-group>` span: the run of parts it brackets, and the connector to draw. */
export type PartGroup = {
    /** Index into the rendered `parts` array of the group's first and last part. */
    fromPart: number;
    toPart: number;
    /** Connector drawn at system start; null for a label-only group without a symbol. */
    symbol: 'brace' | 'bracket' | 'square' | 'line' | null;
    /** Nesting depth: 0 is outermost, and each level draws further left of the system. */
    depth: number;
    /** The group's `<group-name>`, printed left of its symbol; null when it declares none. */
    name: string | null;
    /** The group's `<group-abbreviation>`, printed in its place on systems after the first. */
    abbreviation: string | null;
    /** Per-span styled `<group-name>` / `<group-name-display>` runs, when resolved from MusicXML. */
    nameSpans?: readonly LabelSpan[] | null;
    /** Per-span styled `<group-abbreviation>` / `<group-abbreviation-display>` runs, when resolved from MusicXML. */
    abbreviationSpans?: readonly LabelSpan[] | null;
};
/** How many nested connector-bearing `<part-group>` levels sit inside `group` (0 when none). */
export declare function partGroupInnerDepth(group: PartGroup, groups: readonly PartGroup[]): number;
/** A part's `<part-symbol>` declaration, read from the first measure that sets one. */
export type RawPartSymbol = {
    kind: 'none' | 'line' | 'bracket' | 'brace' | 'square';
    topStaff: string | null;
    bottomStaff: string | null;
};
/** First `<part-symbol>` declared in `part`'s attributes, or null when never declared. */
export declare function partSymbolOf(part: Part): RawPartSymbol | null;
/** Styling and document position carried by a `<credit-words>` element. */
export type CreditStyle = {
    format?: TextFormat;
    /** Explicit numeric `font-size` in points from `<credit-words font-size>`, when set. */
    fontSize?: number;
    /** Explicit `font-weight` (`bold` / `normal`) when declared on `<credit-words>`. */
    explicitBold?: boolean;
    defaultX?: number;
    defaultY?: number;
};
/** Per-line `<credit-words>` styling and document coordinates for a `ScoreHeader`. */
export type ScoreHeaderStyles = {
    title: CreditStyle | null;
    subtitles: (CreditStyle | null)[];
    left: (CreditStyle | null)[];
    right: (CreditStyle | null)[];
    footer: (CreditStyle | null)[];
    pageHeight?: number;
};
/** One `<credit-image>` read from a page-one `<credit>`. */
export type CreditImage = {
    /** Trimmed MusicXML `source` attribute (data URI or `.mxl` archive-relative path). */
    source: string;
    /** Optional MusicXML `type` attribute (MIME type). */
    type: string | null;
    /** Explicit width in tenths (= px), or null when omitted or non-positive. */
    width: number | null;
    /** Explicit height in tenths (= px), or null when omitted or non-positive. */
    height: number | null;
    /** Side in the fixed header layout: from `halign`, else `default-x` third, else `'left'`. */
    side: 'left' | 'center' | 'right';
    /** Explicit `halign` attribute, or null when omitted. */
    halign: 'left' | 'center' | 'right' | null;
    /** Explicit `valign` attribute, or null when omitted. */
    valign: 'top' | 'middle' | 'bottom' | null;
    /** Optional `default-x` (+ `relative-x`) in tenths (= px). */
    defaultX?: number;
    /** Optional `default-y` (+ `relative-y`) in tenths (= px). */
    defaultY?: number;
};
/** The heading above the first system (see ScoreReader.headerOf). */
export type ScoreHeader = {
    title: string | null;
    /** Centered under the title, top to bottom. */
    subtitles: string[];
    /** Lyricist, poet and translator lines, printed at the left. */
    left: string[];
    /** Composer and arranger lines, printed at the right. */
    right: string[];
    /** SMuFL glyphs from `<credit-symbol>`, centered in a row under the subtitles. */
    symbols: string[];
    /** Graphics from page-one `<credit-image>` elements. */
    images?: CreditImage[];
    /** The copyright lines, centered at the foot of the score. */
    footer: string[];
};
export interface MidBarline {
    beat: number;
    style: string;
    color?: string | null;
    source: Barline;
}
/** A `<barline><fermata>`: the edge or divider it sits on, its shape, and whether it hangs below. */
export type BarlineFermata = {
    location: 'left' | 'right' | 'middle';
    shape: string;
    inverted: boolean;
    /** The `<fermata>` element inside the `<barline>`. */
    fermata?: MElement;
    color?: string | null;
    /** Explicit middle barline, used to anchor on its formatted BarNote x. */
    source?: Barline;
};
/** A `<barline><wavy-line>`: the edge or divider it sits on, placement, glyph, color, and position. */
export type BarlineWavyLine = {
    location: 'left' | 'right' | 'middle';
    placement: Placement;
    glyph: string;
    color: string | null;
    position: DocumentPosition | null;
    /** Explicit middle barline, used to anchor on its formatted BarNote x. */
    source?: Barline;
};
/** A navigation landmark (`<segno>` or `<coda>`) from a `<direction>` or `<barline>`. */
export type NavigationMark = {
    kind: 'segno' | 'coda';
    location?: 'left' | 'right' | 'middle';
    /** Explicit middle barline, used to anchor on its formatted BarNote x. */
    source?: Barline;
    /** Offset-shifted anchor note when `<direction><offset>` moves the sign mid-bar. */
    lead?: Note;
    /** Sub-beat interpolation when `<direction><offset>` lands between notes. */
    subBeat?: SubBeatAnchor;
    position: DocumentPosition | null;
    color?: string | null;
};
export type MeasureRepeat = {
    /** A left `<repeat direction="forward"/>`: the measure opens a repeat block. */
    repeatBegin: boolean;
    /** A right `<repeat direction="backward"/>`: the measure closes one. */
    repeatEnd: boolean;
    /** How many times a backward repeat plays the block; null when there is no repeat end. */
    repeatTimes: number | null;
    /** Whether a backward repeat replays after a D.C./D.S. jump (`after-jump="yes"`). */
    repeatAfterJump?: boolean;
    /** The ending (volta) run covering this measure, or null when it's outside one. */
    ending: MeasureEnding | null;
    /** How this measure's own repeat signs and ending bracket are shaped. */
    geometry: BarlineGeometry;
};
/** The `<repeat winged>` values: extensions above and below a repeat sign's thick line. */
export declare const WINGED: readonly ['none', 'straight', 'curved', 'double-straight', 'double-curved'];
export type Winged = (typeof WINGED)[number];
/**
 * The shape attributes on one measure's `<repeat>` and `<ending>` elements. Each is read
 * off the measure's own barlines: an ending's start jog and label offset sit on its
 * `start`, its end jog on its `stop`, so the run's first and last measures carry them.
 * Lengths are in tenths; null means the attribute is absent.
 */
export type BarlineGeometry = {
    beginWinged: Winged;
    endWinged: Winged;
    /** `end-length` on this measure's `start` ending: the bracket's left jog. */
    startJog: number | null;
    /** `end-length` on this measure's `stop` ending: the bracket's right jog. */
    endJog: number | null;
    /** `text-x` on this measure's `start` ending: the label's x from the bracket's start. */
    textX: number | null;
};
export declare const NO_BARLINE_GEOMETRY: BarlineGeometry;
export type MeasureEnding = {
    /** The raw `<ending number>`: a list or range like `"1"`, `"1,2"`, `"1-3"`. */
    number: string;
    /** Custom printed text from `<ending>` element content, or null to format `number`. */
    text?: string | null;
    /** Which staves in a multi-part system display this ending (`system` attribute), or null. */
    system?: EndingSystem | null;
    /** Whether the run starts here (its bracket's left hook). */
    first: boolean;
    /** Whether the run ends here (its bracket's right hook, and where playback jumps). */
    last: boolean;
    /** The bracket stays open on the right, with no down hook. */
    open: boolean;
    /** `<ending print-object="no">` on the run's start: it still plays, but no bracket is drawn. */
    hidden: boolean;
};
export type StyleSign = {
    kind: 'beat-repeat';
    slashes: number;
    dots: boolean;
} | {
    kind: 'beat-slash';
    unit: number;
    dots: boolean;
};
export type TabBendMark = {
    /** <bend-alter>: 2 is a whole step; negative bends the pitch down. */
    semitones: number;
    release: boolean;
    /** <pre-bend/>: bent before the string is struck. */
    preBend: boolean;
    /** The angled legs of standard notation, or the curved ones of tab (the default). */
    shape: 'curved' | 'angled';
    /** The trimmed <with-bar> text ("dip", "scoop", free text, often empty); null when absent. */
    bar: string | null;
};
export type NoteStyle = {
    hidden: boolean;
    sign: StyleSign | null;
};
export type MeasureStyleMark = {
    kind: 'measure-repeat';
    /** How many measures the repeated pattern holds (the element's text). */
    count: number;
    /** How many slashes the sign carries; 1 unless the document says otherwise. */
    slashes: number;
    /** Which measure of the pattern this is, 0 the first. */
    bar: number;
} | {
    kind: 'beat-repeat';
    slashes: number;
    /** Dots either side of the slashes (`use-dots="yes"`). */
    dots: boolean;
    /** The quarter-note beat each sign starts on. */
    beats: number[];
    /** The measure's length in quarter-note beats. */
    length: number;
} | {
    kind: 'beat-slash';
    /** How long each slash stands for, in quarter-note beats. */
    unit: number;
    /** An augmentation dot after each slash of a dotted unit (`use-dots="yes"`). */
    dots: boolean;
    beats: number[];
    length: number;
};
export type BezierPoint = {
    x: number | null;
    y: number | null;
    offsetFraction?: number | null;
};
export type DocumentBezier = {
    start: BezierPoint;
    end: BezierPoint;
};
export declare function bezierPointOf(element: MElement, outgoing?: boolean, scale?: (() => {
    divisions: number;
    beats: number;
} | null) | null): BezierPoint;
export declare function curveSegmentOf<T extends MElement & {
    members: T[];
    partner: T | null;
    note?: Note;
}>(marker: T, scaleOf?: (measure: Measure) => {
    divisions: number;
    beats: number;
}): {
    end: T;
    bezier: DocumentBezier | null;
} | null;
/** Whether diagonal system dividers print at the left and/or right margins above a system. */
export interface SystemDividers {
    left: boolean;
    right: boolean;
}
/** Score-wide `<defaults>` and per-measure `<print>` overrides for `<system-dividers>`. */
export interface SystemDividersPlan {
    forMeasure(measureIndex: number): SystemDividers;
}
/**
 * Normalize a MusicXML `@color` attribute (`#RRGGBB` or `#AARRGGBB`, alpha first) to a CSS
 * color string, or null when absent. Preserves paint-time Ink roles when callers fall back on null.
 */
export declare function colorOf(element: MElement | null | undefined): string | null;
/** True unless `element` explicitly sets `print-object="no"`. */
export declare function isPrinted(element: MElement | null | undefined): boolean;
/** Color of a `<barline>` or its `<bar-style>` child, CSS-normalized, or null. */
export declare function barlineColorOf(barline: Barline | null | undefined): string | null;
export {};
