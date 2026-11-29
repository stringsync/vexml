import type { Chord, Harmony, Barline as MBarline, MElement, Note as MNote } from '@stringsync/mdom';
import { Rect } from '../core/geometry/index.js';
import { type StaveNote, type TabNote, type TabStave } from 'vexflow/core';
import type { ChordFrame } from './chord-diagram-glyph.js';
import type { MarkingCurve, MarkingKind } from './marking.js';
import type { TextOutline } from './text-outline.js';
export interface NoteGlyph {
    readonly text: string;
    readonly font: string;
    readonly x: number;
    readonly y: number;
    readonly outline?: TextOutline;
}
export interface RawNote {
    mnote: MNote;
    rect: Rect;
    ink: Rect;
    chord: MNote[];
    measureIndex: number;
    tab: {
        string: number;
        fret: number;
    } | null;
    glyph: NoteGlyph | null;
}
export interface GeometryMark {
    notes: number;
    measures: number;
    chordDiagrams: number;
    markings: number;
}
export declare class GeometryCollector {
    private readonly rawNotes;
    private readonly rawMeasures;
    private readonly rawChordDiagrams;
    private readonly rawMarkings;
    mark(): GeometryMark;
    rewind(mark: GeometryMark): void;
    collectTabNotes(measureIndex: number, tabStave: TabStave, chords: ReadonlyArray<{
        note: TabNote;
        chord: Chord;
    }>): void;
    collectStaveNotes(measureIndex: number, chords: ReadonlyArray<{
        note: StaveNote;
        chord: Chord;
    }>, owner?: {
        part: string;
        staff: number;
    }): void;
    private collectNoteFermatas;
    private inkOf;
    private modifierInk;
    addMeasure(measure: RawMeasure): void;
    addChordDiagram(diagram: RawChordDiagram): void;
    addMarking(marking: RawMarking): void;
    decoratedMeasures(tops: {
        decorationTopOf(system: number): number | undefined;
    }): RawMeasure[];
    notes(): RawNote[];
    measures(): RawMeasure[];
    chordDiagrams(): RawChordDiagram[];
    markings(): RawMarking[];
}
export interface RawMeasure {
    rect: Rect;
    index: number;
    number: string;
    systemIndex: number;
    staves: RawStave[];
    barlines: RawBarline[];
}
export type BarlineLocation = 'left' | 'right' | 'middle';
export interface RawBarline {
    rect: Rect;
    part: string;
    location: BarlineLocation;
    source: MBarline | null;
}
export interface RawKeyAccidental {
    step: string;
    alter: number;
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface RawStave {
    part: string;
    staff: number;
    lines: number[];
    left: number;
    right: number;
    noteStartX: number;
    keyAccidentals: RawKeyAccidental[];
}
export interface RawChordDiagram {
    rect: Rect;
    harmonySource: Harmony;
    measureIndex: number;
    frame: ChordFrame;
    title: string | null;
}
export interface RawMarking {
    kind: MarkingKind;
    rect: Rect;
    part: string;
    staff: number;
    measureIndex: number;
    source: MElement | null;
    curve?: MarkingCurve | null;
    glyph?: NoteGlyph | null;
}
