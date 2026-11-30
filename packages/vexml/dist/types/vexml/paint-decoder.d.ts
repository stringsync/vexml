import { type EncodedPaint, type PaintStream } from './paint-encoder.js';
import type { PaintElement, PaintOp } from './paint-op.js';
import type { SnapshotOutlines } from './score-snapshot.js';
import { TextOutline } from './text-outline.js';
export declare class PaintDecoder {
    private readonly tables;
    private readonly images;
    private readonly matrices;
    private readonly states;
    private readonly stateMatrices;
    private readonly outlines;
    constructor(tables: EncodedPaint, outlines?: SnapshotOutlines | null, images?: readonly (CanvasImageSource | null)[]);
    decode(stream: PaintStream, elements?: readonly (PaintElement | null)[]): PaintOp[];
    private path;
    private readOutlines;
    outline(font: string, text: string): TextOutline | undefined;
    private outlineOf;
    private matrix;
}
