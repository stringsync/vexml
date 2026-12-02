import type { MHistoryChange } from '@stringsync/mdom';
import { Disposer } from 'core/disposable';
import { Dispatcher, type Events } from 'core/events';
import type { Fold } from './fold';
import type { LiveEngraveState } from './live-engraver';
import type { PaintOp } from './paint-op';
import type { Engraving } from './score-drawer';
import type { RenderChange, RenderSource, ScoreRender } from './score-render';

/* A document's engraving with what showing it on a stage takes. */
export interface LiveRender extends ScoreRender {
	readonly engraving: Engraving | null;
	readonly fold: Fold | null;
	/* Distinct op chunks held by this render (per-system chunks when spliced incrementally, else
	 * the whole engraving's ops), so the undo cache counts shared unchanged systems once. */
	readonly opChunks?: readonly (readonly PaintOp[])[];
	/* Reusable layout and per-system draw snapshots for incremental follow-up edits. */
	readonly engraveState?: LiveEngraveState | null;
}

/* The history a live render follows: the step the document is at, and its changes. */
export interface LiveHistory {
	readonly stepId: number;
	readonly events: Events<{ change: MHistoryChange }>;
}

/* Where a live render is shown: the one stage it keeps for the document's life. */
export interface LiveStage {
	engrave(engraving: Engraving): void;
	setFold(fold: Fold): void;
	clearFold(): void;
}

export interface LiveRendersDeps {
	history: LiveHistory;
	stage: LiveStage;
	/* Engrave the document as it stands now, synchronously. Receives the change and the currently
	 * shown render so local edits can re-engrave only the affected systems. */
	engrave: (change: MHistoryChange, previous: LiveRender) => LiveRender;
	/* Forget every decoration before another render is shown: they name the old one's elements. */
	clearDecorations: () => void;
}

/** How many renders a live score keeps for undo and redo, the shown one included. */
export const LIVE_RENDER_CAPACITY = 64;

/** Maximum distinct paint ops kept across cached live renders (shared chunks counted once). */
export const LIVE_RENDER_OP_BUDGET = 500_000;

/*
 * The renders of one editor-owned document, keyed by history step. MHistory puts back the very
 * node objects an edit changed, so a render made at a step is the document's render again when
 * undo or redo returns there: its elements' sources are live nodes, editing works on it, and
 * showing it costs a tile repaint, not a layout. A step not seen (a new edit) is engraved once.
 *
 * The swap runs inside the history notification, so the render matches the document as soon as
 * undo() or edit() returns. Least recently shown renders go past the capacity or unique-op
 * budget; one for a step history discarded (redo cut by a new edit) is never asked for again and
 * ages out the same way.
 */
export class LiveRenders implements RenderSource {
	private readonly disposer = new Disposer();
	private readonly dispatcher = this.disposer.use(
		new Dispatcher<{ render: RenderChange }>(),
	);
	readonly events = this.dispatcher.events;
	// Insertion order is recency: a shown render moves to the end.
	private readonly cache = new Map<number, LiveRender>();
	private shown: LiveRender;

	constructor(
		private readonly deps: LiveRendersDeps,
		first: LiveRender,
		private readonly capacity = LIVE_RENDER_CAPACITY,
		private readonly opBudget = LIVE_RENDER_OP_BUDGET,
	) {
		if (!(capacity >= 1)) {
			throw new RangeError('vexml: a live render keeps at least one render');
		}
		if (!(opBudget >= 1)) {
			throw new RangeError('vexml: a live render op budget must be positive');
		}
		this.shown = first;
		this.remember(deps.history.stepId, first, true);
		this.disposer.defer(
			deps.history.events.on('change', (change) => this.follow(change)),
		);
	}

	get current(): ScoreRender {
		return this.shown;
	}

	/* The history steps whose renders are kept, least recently shown first. */
	steps(): number[] {
		return [...this.cache.keys()];
	}

	dispose(): void {
		this.cache.clear();
		this.disposer.dispose();
	}

	private follow(change: MHistoryChange): void {
		const kept = this.cache.get(change.stepId);
		const render = kept ?? this.deps.engrave(change, this.shown);
		this.remember(change.stepId, render, kept === undefined);
		if (render === this.shown) {
			return;
		}
		this.shown = render;
		this.deps.clearDecorations();
		if (render.engraving) {
			this.deps.stage.engrave(render.engraving);
		}
		if (render.fold) {
			this.deps.stage.setFold(render.fold);
		} else {
			this.deps.stage.clearFold();
		}
		this.dispatcher.dispatch('render', {
			render,
			stepId: change.stepId,
			cached: kept !== undefined,
		});
	}

	private remember(stepId: number, render: LiveRender, added: boolean): void {
		this.cache.delete(stepId);
		this.cache.set(stepId, render);
		while (this.cache.size > this.capacity) {
			if (!this.evictOldest()) {
				return;
			}
		}
		if (!added) {
			return;
		}
		while (this.cache.size > 1 && this.uniqueOpCount() > this.opBudget) {
			if (!this.evictOldest()) {
				return;
			}
		}
	}

	private evictOldest(): boolean {
		const oldest = this.cache.keys().next().value;
		if (oldest === undefined) {
			return false;
		}
		this.cache.delete(oldest);
		return true;
	}

	private uniqueOpCount(): number {
		const seen = new Set<readonly PaintOp[]>();
		let total = 0;
		for (const render of this.cache.values()) {
			const chunks =
				render.opChunks ??
				(render.engraving?.ops ? [render.engraving.ops] : []);
			for (const chunk of chunks) {
				if (!seen.has(chunk)) {
					seen.add(chunk);
					total += chunk.length;
				}
			}
		}
		return total;
	}
}
