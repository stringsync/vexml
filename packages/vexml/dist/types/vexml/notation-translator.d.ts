import { type Chord } from '@stringsync/mdom';
import { type StaveNote } from 'vexflow/core';
import { type ScoreReader } from './score-reader.js';
export declare class NotationTranslator {
    private readonly reader;
    private readonly opts;
    private readonly lyricFonts;
    constructor(reader: ScoreReader, opts?: NotationTranslatorOptions);
    attach(staveNote: StaveNote, chord: Chord): void;
    attachRest(staveNote: StaveNote, chord: Chord): void;
    attachGrace(graceNote: StaveNote, chord: Chord): void;
    private hidesNotations;
    private addArticulations;
    private styleGraceArticulation;
    private tieClearanceOf;
    private slurClearanceOf;
    private addTextMark;
    private addOtherNotations;
    private addOrnaments;
    private addAccidentalMarks;
    private addStandaloneAccidentalMark;
    private fingeringLabel;
    private partitionTechnicalBySide;
    private addTechnicals;
    private isLowerOnlyChordCircle;
    private addFermata;
    private addArpeggio;
    private addNonArpeggiate;
    private chordLyricsOf;
    private addLyrics;
    private justifyOf;
    private spansMultipleNotes;
    private nextSoundingChord;
    private prevSoundingChord;
    private matchedLyricFontOf;
    private lyricFaceOf;
    private lyricSpansOf;
    private lyricFontsOf;
    private soundOf;
    private syllableOf;
}
export interface NotationTranslatorOptions {
    /** Type lyrics in the faces their document names (Config.documentFonts), over `textFont`,
     * the configured text stack. Absent means vexml's own face. */
    documentFonts?: {
        textFont: string;
    };
}
