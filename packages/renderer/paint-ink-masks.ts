import type { Rect } from 'core/geometry';
import { Affine } from '../vexml/affine';
import type { PaintElement, PaintOp } from '../vexml/paint-op';
import { PaintReplayer } from '../vexml/paint-replayer';
import type { InkMask } from './ink-mask';

/** Rasterizes recorded elements on the same grid as their full engraving. */
export class PaintInkMasks {
	constructor(
		private readonly ops: readonly PaintOp[],
		private readonly transform: Affine,
		private readonly scale: number,
	) {}
	capture(): InkMask[] {
		const transform = this.transform;
		const scale = this.scale;
		const dx = transform.e,
			dy = transform.f;
		const groups = new Map<
			number,
			{ element: PaintElement; ops: PaintOp[]; box: Rect }
		>();
		for (const op of this.ops) {
			const element = op.element;
			if (!element || !op.bounds) {
				continue;
			}
			const group = groups.get(element.id);
			if (group) {
				group.ops.push(op);
				group.box = group.box.union(op.bounds);
			} else {
				groups.set(element.id, { element, ops: [op], box: op.bounds });
			}
		}
		const canvas = document.createElement('canvas');
		const context = canvas.getContext('2d', { willReadFrequently: true });
		if (!context) {
			throw new Error('ink masks: no 2D context');
		}
		return [...groups.values()].map(({ element, ops, box }) => {
			const left = Math.floor(box.left * scale + dx);
			const top = Math.floor(box.top * scale + dy);
			const width = Math.ceil(box.right * scale + dx) - left;
			const height = Math.ceil(box.bottom * scale + dy) - top;
			if (width <= 0 || height <= 0) {
				return { ...element, x: left, y: top, width, height, runs: [] };
			}
			// Growing the backing store clears the canvas and resets context state; otherwise
			// clear only the region this mask uses.
			let resized = false;
			if (canvas.width < width) {
				canvas.width = width;
				resized = true;
			}
			if (canvas.height < height) {
				canvas.height = height;
				resized = true;
			}
			if (!resized) {
				context.clearRect(0, 0, width, height);
			}
			context.save();
			try {
				const replay = new PaintReplayer(
					context,
					Affine.translate(-left, -top).multiply(transform),
					{ scale, device: null },
				);
				for (const op of ops) {
					replay.replay(op);
				}
				replay.finish();
			} finally {
				context.restore();
			}
			const rgba = context.getImageData(0, 0, width, height).data;
			const runs: number[] = [];
			let start = -1;
			const total = width * height;
			for (let i = 0; i <= total; i++) {
				const ink = i < total && (rgba[i * 4 + 3] ?? 0) >= 128;
				if (ink && start < 0) {
					start = i;
				} else if (!ink && start >= 0) {
					runs.push(start, i - start);
					start = -1;
				}
			}
			return { ...element, x: left, y: top, width, height, runs };
		});
	}
}
