import type { Events } from 'core/events';
import type { ElementIndex } from './element-index';
import type { Page } from './page';
import type { GapInfo } from './score';
import type { Sequence } from './sequence';
import type { SnapshotSource } from './snapshot-source';

/* One engraving's worth of what a Score answers from: its elements, timeline, gaps, pages and
 * snapshot. A plain Score keeps one for life; a live one (renderLive) swaps in another each time
 * its document changes, staying the same handle. */
export interface ScoreRender {
	readonly elements: ElementIndex;
	readonly sequence: Sequence;
	readonly gaps: readonly GapInfo[];
	readonly pages: readonly Page[];
	readonly snapshots: SnapshotSource;
}

/* What a live Score hears when its document's history moves: the render now shown, the history
 * step it shows, and whether it came from the cache rather than a fresh engraving. */
export interface RenderChange {
	readonly render: ScoreRender;
	readonly stepId: number;
	readonly cached: boolean;
}

/* Where a live Score's renders come from (LiveRenders): disposed with the Score. */
export interface RenderSource {
	readonly current: ScoreRender;
	readonly events: Events<{ render: RenderChange }>;
	dispose(): void;
}
