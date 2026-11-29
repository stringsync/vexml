import type { Note as MNote } from '@stringsync/mdom';
import type { NoteFacts } from './note.js';
import type { NoteExpression } from './playback-expression.js';
export declare class MNoteFacts implements NoteFacts {
    private readonly mnote;
    private readonly chord;
    private cachedExpression;
    constructor(mnote: MNote, chord: readonly MNote[], expression?: NoteExpression);
    get pitch(): string | null;
    get beats(): number;
    get articulations(): readonly string[];
    get expression(): NoteExpression;
    get grace(): boolean;
    get rest(): boolean;
    get swingExempt(): boolean;
    get chordMember(): boolean;
    get graces(): readonly MNote[];
    private pitchToKey;
}
