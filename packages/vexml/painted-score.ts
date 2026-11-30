import type { ScoreBox } from './score-box';
import type { TiledSurface } from './tiled-surface';

/**
 * A snapshot `paint` drew. `render` of the same snapshot into the same container takes it over,
 * tiles and all; dispose it instead to clear the container, as when falling back to drawing the
 * score from its file.
 */
export class PaintedScore {
	private disposed = false;

	constructor(
		private readonly box: ScoreBox,
		// vet-ignore noop-objects-over-null: an absent value is part of this public shape, and a Noop stand-in would change what callers and tests see
		private readonly surface: TiledSurface | null,
		private readonly onDispose: () => void = () => {},
	) {}

	/** Remove what `paint` drew and put back the container's styles. Does nothing once a
	 * render has taken the container over, since what was painted is then the Score's. */
	dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		this.onDispose();
		if (!this.box.isPainted) {
			return;
		}
		this.surface?.dispose();
		this.box.dispose();
	}
}
