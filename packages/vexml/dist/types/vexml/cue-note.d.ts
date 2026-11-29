import type { Note as MNote } from '@stringsync/mdom';
export declare const CUE_HEAD_SCALE: number;
export declare const GRACE_CUE_HEAD_SCALE = 0.5;
export declare const LARGE_HEAD_SCALE = 1.2;
export declare function isCueNote(note: MNote): boolean;
export declare function isGraceCueSized(note: MNote): boolean;
export declare function isCueSized(note: MNote): boolean;
export declare function isLargeNote(note: MNote): boolean;
