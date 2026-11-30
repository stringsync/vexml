import type { RenderContext, Stave, StaveNote, TabNote } from 'vexflow/core';
import type { CollisionResolver } from './collision-resolver.js';
import { type LyricMark, type LyricPlacement } from './lyric-mark.js';
import type { PinnedSyllable } from './lyric-placer.js';
import type { PaintVoice } from './paint-op.js';
export interface PinnedMeasure {
    readonly stave: Stave;
    readonly notes: readonly StaveNote[];
    readonly baseline: number;
    readonly aboveBaseline?: number;
}
export interface SystemMelismaInput {
    readonly isLastSystem: boolean;
    readonly measuresByRow: ReadonlyMap<number, readonly PinnedMeasure[]> | undefined;
    readonly incomingOpen: ReadonlyMap<string, string | null> | undefined;
    readonly pinned: readonly PinnedSyllable[];
    readonly extendWidth: number;
    readonly notationColor: string;
    readonly noteheadHalfWidth: number;
    readonly context: RenderContext;
    readonly collisionResolver: CollisionResolver;
    readonly noteVoices?: ReadonlyMap<StaveNote | TabNote, PaintVoice>;
    readonly baselineOf: (lyric: LyricMark, stave: Stave, row: number, baseline: number, aboveBaseline?: number) => number;
    readonly verseBaselineOf: (verseIndex: number, stave: Stave, row: number, baseline: number, placement?: LyricPlacement, aboveBaseline?: number) => number;
}
export declare function drawSystemMelismas(input: SystemMelismaInput): Map<string, string | null>;
