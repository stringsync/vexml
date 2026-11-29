import type { MHistoryChange } from '@stringsync/mdom';
import { type Events } from '../core/events/index.js';
import type { Fold } from './fold.js';
import type { Engraving } from './score-drawer.js';
import type { RenderChange, RenderSource, ScoreRender } from './score-render.js';
export interface LiveRender extends ScoreRender {
    readonly engraving: Engraving | null;
    readonly fold: Fold | null;
}
export interface LiveHistory {
    readonly stepId: number;
    readonly events: Events<{
        change: MHistoryChange;
    }>;
}
export interface LiveStage {
    engrave(engraving: Engraving): void;
    setFold(fold: Fold): void;
    clearFold(): void;
}
export interface LiveRendersDeps {
    history: LiveHistory;
    stage: LiveStage;
    engrave: () => LiveRender;
    clearDecorations: () => void;
}
/** How many renders a live score keeps for undo and redo, the shown one included. */
export declare const LIVE_RENDER_CAPACITY = 8;
export declare class LiveRenders implements RenderSource {
    private readonly deps;
    private readonly capacity;
    private readonly disposer;
    private readonly dispatcher;
    readonly events: Events<{
        render: RenderChange;
    }>;
    private readonly cache;
    private shown;
    constructor(deps: LiveRendersDeps, first: LiveRender, capacity?: number);
    get current(): ScoreRender;
    steps(): number[];
    dispose(): void;
    private follow;
    private remember;
}
