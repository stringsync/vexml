import { CanvasContext, type RenderContext } from 'vexflow/core';
import type { PaintContext } from './paint-context';
import type { PaintList } from './paint-list';
import type { PaintVoice } from './paint-op';

/** A CanvasContext over a recording {@link PaintContext} that keeps VexFlow's notation groups
 * and musical voice scopes. CanvasContext discards them; recorded on the list, diagnostic mask
 * replays and paint-time voice dimming can separate elements without changing layout. */
export class RecordingCanvasContext extends CanvasContext {
	constructor(
		private readonly paint: PaintContext,
		private readonly list: PaintList,
	) {
		super(paint as unknown as CanvasRenderingContext2D);
	}

	override openGroup(cls?: string): undefined {
		return this.list.openGroup(cls ?? 'element');
	}

	override closeGroup(): void {
		this.list.closeGroup();
	}

	pushVoice(voice: PaintVoice | null): void {
		this.list.pushVoice(voice);
	}

	popVoice(): void {
		this.list.popVoice();
	}

	/** Draw an image onto the underlying 2D context, recording a drawImage op when recording. */
	static drawImage(
		context: RenderContext,
		image: CanvasImageSource,
		x: number,
		y: number,
		w: number,
		h: number,
	): void {
		if (context instanceof RecordingCanvasContext) {
			context.paint.drawImage(image, x, y, w, h);
			return;
		}
		if (context instanceof CanvasContext) {
			context.context2D.drawImage(image, x, y, w, h);
		}
	}

	/** Run `fn` with `voice` active on the recording list (or null to suspend voice tagging for
	 * shared structural ink). Passes through untouched for non-recording contexts in unit tests. */
	static withVoice<T>(
		context: RenderContext,
		voice: PaintVoice | null,
		fn: () => T,
	): T {
		if (!(context instanceof RecordingCanvasContext)) {
			return fn();
		}
		context.pushVoice(voice);
		try {
			return fn();
		} finally {
			context.popVoice();
		}
	}
}
