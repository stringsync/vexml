import { CanvasContext, type RenderContext } from 'vexflow/core';
import type { PaintContext } from './paint-context.js';
import type { PaintList } from './paint-list.js';
import type { PaintVoice } from './paint-op.js';
/** A CanvasContext over a recording {@link PaintContext} that keeps VexFlow's notation groups
 * and musical voice scopes. CanvasContext discards them; recorded on the list, diagnostic mask
 * replays and paint-time voice dimming can separate elements without changing layout. */
export declare class RecordingCanvasContext extends CanvasContext {
    private readonly paint;
    private readonly list;
    constructor(paint: PaintContext, list: PaintList);
    openGroup(cls?: string): undefined;
    closeGroup(): void;
    pushVoice(voice: PaintVoice | null): void;
    popVoice(): void;
    /** Draw an image onto the underlying 2D context, recording a drawImage op when recording. */
    static drawImage(context: RenderContext, image: CanvasImageSource, x: number, y: number, w: number, h: number): void;
    /** Run `fn` with `voice` active on the recording list (or null to suspend voice tagging for
     * shared structural ink). Passes through untouched for non-recording contexts in unit tests. */
    static withVoice<T>(context: RenderContext, voice: PaintVoice | null, fn: () => T): T;
}
