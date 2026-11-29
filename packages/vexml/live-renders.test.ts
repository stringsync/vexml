import { beforeEach, describe, expect, it } from 'bun:test';
import type { ElementIndex } from './element-index';
import { FakeLiveHistory } from './fake-live-history';
import { FakeLiveStage } from './fake-live-stage';
import type { Fold } from './fold';
import { type LiveRender, LiveRenders } from './live-renders';
import type { Engraving } from './score-drawer';
import type { RenderChange } from './score-render';
import type { Sequence } from './sequence';
import type { SnapshotSource } from './snapshot-source';

describe('LiveRenders', () => {
	let history: FakeLiveHistory;
	let stage: FakeLiveStage;
	let engraved: LiveRender[];
	let cleared: number;
	let changes: RenderChange[];

	beforeEach(() => {
		history = new FakeLiveHistory();
		stage = new FakeLiveStage();
		engraved = [];
		cleared = 0;
		changes = [];
	});

	const renders = (capacity?: number) => {
		const live = new LiveRenders(
			{
				history,
				stage,
				engrave: () => {
					const render = fakeRender(`step ${history.stepId}`);
					engraved.push(render);
					return render;
				},
				clearDecorations: () => cleared++,
			},
			fakeRender('first'),
			capacity,
		);
		live.events.on('render', (change) => changes.push(change));
		return live;
	};

	it('engraves a step it has not shown and shows it', () => {
		const live = renders();
		history.move('edit', 1);
		expect(engraved).toHaveLength(1);
		expect(live.current).toBe(engraved[0] as LiveRender);
		expect(stage.shown).toEqual([engraved[0]?.engraving as Engraving]);
		expect(changes.map(({ stepId, cached }) => ({ stepId, cached }))).toEqual([
			{ stepId: 1, cached: false },
		]);
	});

	it('shows the kept render on undo and redo without engraving', () => {
		const live = renders();
		const first = live.current;
		history.move('edit', 1);
		const edited = live.current;
		history.move('undo', 0);
		history.move('redo', 1);
		expect(engraved).toHaveLength(1);
		expect(changes.map(({ render, cached }) => ({ render, cached }))).toEqual([
			{ render: edited, cached: false },
			{ render: first, cached: true },
			{ render: edited, cached: true },
		]);
	});

	it('forgets every decoration before showing another render', () => {
		renders();
		history.move('edit', 1);
		history.move('undo', 0);
		expect(cleared).toBe(2);
	});

	it('drops the least recently shown render past its capacity', () => {
		const live = renders(2);
		history.move('edit', 1);
		history.move('edit', 2);
		expect(live.steps()).toEqual([1, 2]);
		history.move('undo', 1);
		expect(engraved).toHaveLength(2);
		history.move('undo', 0);
		expect(engraved).toHaveLength(3);
		expect(live.steps()).toEqual([1, 0]);
	});

	it('takes a fold down when the render shown next has none', () => {
		const fold = {} as Fold;
		const live = new LiveRenders(
			{
				history,
				stage,
				engrave: () => fakeRender('edited'),
				clearDecorations: () => {},
			},
			{ ...fakeRender('first'), fold },
		);
		history.move('edit', 1);
		expect(stage.folds).toEqual([]);
		history.move('undo', 0);
		expect(stage.folds).toEqual([fold]);
		live.dispose();
	});

	it('stops following the history once disposed', () => {
		const live = renders();
		live.dispose();
		history.move('edit', 1);
		expect(engraved).toHaveLength(0);
		expect(changes).toHaveLength(0);
	});

	it('refuses to keep no renders', () => {
		expect(() => renders(0)).toThrow(RangeError);
	});
});

const fakeRender = (name: string): LiveRender => ({
	elements: { name } as unknown as ElementIndex,
	sequence: {} as Sequence,
	gaps: [],
	pages: [],
	snapshots: { hasDocument: true } as SnapshotSource,
	engraving: { name } as unknown as Engraving,
	fold: null,
});
