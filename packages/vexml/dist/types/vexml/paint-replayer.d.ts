import { Affine } from './affine.js';
import { Ink } from './ink.js';
import type { PaintOp } from './paint-op.js';
import { VoiceFilter } from './voice-focus.js';
export interface ReplayTarget {
    readonly scale: number;
    readonly device: {
        readonly x: number;
        readonly y: number;
    } | null;
}
export type PaintReplayerOptions = {
    /** The colors the recording's ink roles paint in. */
    ink?: Ink;
    /** Dimming filter for non-active voices; full ink everywhere when omitted. */
    voiceFilter?: VoiceFilter;
    /** Opaque paper color behind the score, so dimmed ink blends cleanly without overlap darkening. */
    paperColor?: string | null;
};
export declare class PaintReplayer {
    private readonly ctx;
    private readonly base;
    private readonly target;
    private applied;
    private appliedDimmed;
    private appliedAlphaOnly;
    private props;
    private clips;
    private dash;
    private matrix;
    private started;
    private readonly ink;
    private readonly voiceFilter;
    private readonly paperColor;
    constructor(ctx: CanvasRenderingContext2D, base: Affine, target: ReplayTarget, opts?: PaintReplayerOptions);
    /** Replay a batch of ops. When a voice filter is active, structural and dimmed ops paint first
     * in recorded order and focused-voice ops paint last so active notation sits cleanly on top. */
    replayAll(ops: readonly PaintOp[]): void;
    replay(op: PaintOp): void;
    finish(): void;
    private apply;
    private trace;
    private transform;
    private put;
}
