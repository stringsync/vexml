import type { Events } from '../core/events/index.js';
import type { ElementIndex } from './element-index.js';
import type { Page } from './page.js';
import type { GapInfo } from './score.js';
import type { Sequence } from './sequence.js';
import type { SnapshotSource } from './snapshot-source.js';
export interface ScoreRender {
    readonly elements: ElementIndex;
    readonly sequence: Sequence;
    readonly gaps: readonly GapInfo[];
    readonly pages: readonly Page[];
    readonly snapshots: SnapshotSource;
}
export interface RenderChange {
    readonly render: ScoreRender;
    readonly stepId: number;
    readonly cached: boolean;
}
export interface RenderSource {
    readonly current: ScoreRender;
    readonly events: Events<{
        render: RenderChange;
    }>;
    dispose(): void;
}
