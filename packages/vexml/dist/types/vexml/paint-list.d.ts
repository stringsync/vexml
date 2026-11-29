import type { PaintOp, PaintVoice } from './paint-op.js';
import type { PaintSink } from './paint-sink.js';
export interface PaintListMark {
    ops: number;
    groups: number;
    voices: number;
    nextElement: number;
}
export declare class PaintList implements PaintSink {
    readonly scale = 1;
    readonly ops: PaintOp[];
    private readonly groups;
    private readonly voices;
    private nextElement;
    /** Attribute subsequent ops to this notation identity until closeGroup() is called. */
    openGroup(kind: string): undefined;
    closeGroup(): void;
    /** Attribute subsequent ops to `voice` until {@link popVoice}; pass null to suspend tagging
     * for structural ink nested inside a voice (such as mid-measure clefs, keys, times, barlines). */
    pushVoice(voice: PaintVoice | null): void;
    popVoice(): void;
    paint(op: PaintOp): void;
    read(): ImageData;
    mark(): PaintListMark;
    rewind(mark: PaintListMark): void;
    reset(): void;
}
