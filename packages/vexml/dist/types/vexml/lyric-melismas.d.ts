import type { RenderContext, Stave, StaveNote, TabNote } from 'vexflow/core';
import type { CollisionResolver } from './collision-resolver.js';
import { type LyricMark } from './lyric-mark.js';
import type { PinnedSyllable } from './lyric-placer.js';
import type { PaintVoice } from './paint-op.js';
export interface PinnedMeasure {
    readonly stave: Stave;
    readonly notes: readonly StaveNote[];
    readonly baseline: number;
}
export interface SystemMelismaInput {
    readonly isLastSystem: boolean;
    readonly measuresByRow: ReadonlyMap<number, readonly PinnedMeasure[]> | undefined;
    readonly incomingOpen: ReadonlySet<string> | undefined;
    readonly pinned: readonly PinnedSyllable[];
    readonly extendWidth: number;
    readonly notationColor: string;
    readonly noteheadHalfWidth: number;
    readonly context: RenderContext;
    readonly collisionResolver: CollisionResolver;
    readonly noteVoices?: ReadonlyMap<StaveNote | TabNote, PaintVoice>;
    readonly baselineOf: (lyric: LyricMark, stave: Stave, row: number, baseline: number) => number;
    readonly verseBaselineOf: (verseIndex: number, stave: Stave, row: number, baseline: number) => number;
}
export declare function drawSystemMelismas(input: SystemMelismaInput): Set<string>;
