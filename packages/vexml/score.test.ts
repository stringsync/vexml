import { beforeEach, describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import { LOUPE_OPTIONS } from './constants';
import { DefaultDecorations } from './default-decorations';
import { DynamicGlyphs } from './dynamic-glyphs';
import type { Element } from './element';
import { ElementIndex } from './element-index';
import { FakeDrawing } from './fake-drawing';
import { FakeHitTester } from './fake-hit-tester';
import { FakeHost } from './fake-host';
import type { FakeLayer } from './fake-layer';
import type { FakeLoupe } from './fake-loupe';
import type { FakeMarker } from './fake-marker';
import { FakePointerEvent } from './fake-pointer-event';
import { FakeViewport } from './fake-viewport';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import type { HitTester } from './hit-tester';
import { MeasureBox } from './measure-box';
import type { Note } from './note';
import { Score } from './score';
import { ScoreReader } from './score-reader';
import { SequenceFactory } from './sequence-factory';
import { System } from './system';

describe('Score', () => {
	let host: FakeHost;
	let index: FakeHitTester;
	let elements: ElementIndex;
	let decorations: DefaultDecorations;
	let score: Score;

	beforeEach(() => {
		host = new FakeHost();
		index = new FakeHitTester(null);
		elements = elementIndex(index);
		decorations = new DefaultDecorations(host);
		score = new Score(
			host,
			elements,
			decorations,
			EMPTY_SEQUENCE,
			host.scroller,
			[],
		);
	});

	it('forwards draw and complete from its drawing, and disposes the drawing with itself', () => {
		const drawing = new FakeDrawing();
		const progressive = new Score(
			host,
			elements,
			decorations,
			EMPTY_SEQUENCE,
			host.scroller,
			[],
			{ drawing },
		);
		const drawn: number[][] = [];
		let completes = 0;
		progressive.events.on('draw', (e) => drawn.push([...e.systems]));
		progressive.events.on('complete', () => completes++);

		expect(progressive.isComplete()).toBe(false);
		drawing.drew([2, 3]);
		drawing.finish();
		progressive.dispose();

		expect(drawn).toEqual([[2, 3]]);
		expect(completes).toBe(1);
		expect(progressive.isComplete()).toBe(true);
		expect(drawing.disposed).toBe(true);
	});

	it('is complete from the start when drawn whole', () => {
		expect(score.isComplete()).toBe(true);
	});

	it('a pointer event hit-tests the point and emits target, score-space point, and native', () => {
		const target = measureBox(new Rect(0, 0, 10, 10));
		index.result = target;
		const seen: Array<{ type: string; x: number; y: number; native: Event }> =
			[];
		score.events.on('pointermove', (e) =>
			seen.push({
				type: e.target?.type ?? 'none',
				x: e.point.x,
				y: e.point.y,
				native: e.native,
			}),
		);

		const native = new FakePointerEvent('pointermove', 30, 40);
		host.dom.dispatchEvent(native);

		expect(index.probes).toEqual([{ x: 30, y: 40 }]);
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({ type: 'measure', x: 30, y: 40, native });
	});

	it.each(['contextmenu', 'dblclick'] as const)(
		'%s hit-tests the point, emits target/point/native, respects obscurity, and binds lazily',
		(eventType) => {
			// Unsubscribed: no hit-testing.
			host.dom.dispatchEvent(new FakePointerEvent(eventType, 10, 20));
			expect(index.probes).toHaveLength(0);

			const target = measureBox(new Rect(0, 0, 10, 10));
			index.result = target;
			const seen: Array<{
				target: Element | null;
				point: { x: number; y: number };
				native: Event;
			}> = [];
			const unlisten = score.events.on(eventType, (e) =>
				seen.push({ target: e.target, point: e.point, native: e.native }),
			);

			const native = new FakePointerEvent(eventType, 30, 40);
			host.dom.dispatchEvent(native);
			expect(seen).toEqual([{ target, point: { x: 30, y: 40 }, native }]);

			// Obscured (e.g. under sticky fold): target is null.
			host.obscured = true;
			const obscuredNative = new FakePointerEvent(eventType, 5, 6);
			host.dom.dispatchEvent(obscuredNative);
			expect(seen[1]).toEqual({
				target: null,
				point: { x: 5, y: 6 },
				native: obscuredNative,
			});

			unlisten();
			host.obscured = false;
			host.dom.dispatchEvent(new FakePointerEvent(eventType, 70, 80));
			expect(seen).toHaveLength(2);
		},
	);

	it('listeners are bound lazily: no subscriber means no hit-testing', () => {
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 1, 2));
		expect(index.probes).toHaveLength(0);
	});

	it('the source is detached when the last listener leaves', () => {
		const unlisten = score.events.on('pointermove', () => {});
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 1, 1));
		unlisten();
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 2, 2));
		expect(index.probes).toEqual([{ x: 1, y: 1 }]);
	});

	it('a once listener releases the source when it fires', () => {
		score.events.on('pointermove', () => {}, { once: true });
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 1, 1));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 2, 2));
		// The listener unsubscribed itself, so the second dispatch never reached the hit tester.
		expect(index.probes).toEqual([{ x: 1, y: 1 }]);
	});

	it('the source stays bound until every listener for the type is removed', () => {
		const a = score.events.on('pointermove', () => {});
		const b = score.events.on('pointermove', () => {});
		a();
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 5, 5));
		expect(index.probes).toEqual([{ x: 5, y: 5 }]); // still bound for b
		b();
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 6, 6));
		expect(index.probes).toEqual([{ x: 5, y: 5 }]);
	});

	it('scroll events carry the offset', () => {
		host.scroll = { left: 12, top: 34 };
		const seen: Array<{ left: number; top: number }> = [];
		score.events.on('scroll', (e) => seen.push({ left: e.left, top: e.top }));
		host.scrollTarget.dispatchEvent(new Event('scroll'));
		expect(seen).toEqual([{ left: 12, top: 34 }]);
	});

	it('hover fires only on target change and recomputes on scroll; unsubscribe detaches scroll', () => {
		const target = measureBox(new Rect(0, 0, 10, 10));
		// A mutable hit result lets the test flip what's "under the pointer" to simulate scrolling the
		// target out from under a stationary pointer (FakeHost.toScoreSpace is identity).
		index.result = target;

		const seen: Array<Element | null> = [];
		const unlisten = score.events.on('hover', (e) => seen.push(e.target));

		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 5, 5)); // enter target
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 6, 6)); // same target, quiet
		expect(seen).toEqual([target]);

		index.result = null; // scroll slid the target away
		host.scrolled();
		expect(seen).toEqual([target, null]);

		unlisten();
		expect(host.listeners.get('scroll')).toBe(0); // host-scroll subscription released
	});

	it('points at nothing where something covers the score', () => {
		// A sticky fold over the music: the note under it is still in the index, but the pointer
		// is on the fold, so neither a click nor hover reaches it.
		const target = measureBox(new Rect(0, 0, 10, 10));
		index.result = target;
		const clicked: Array<Element | null> = [];
		const hovered: Array<Element | null> = [];
		score.events.on('click', (e) => clicked.push(e.target));
		score.events.on('hover', (e) => hovered.push(e.target));

		host.obscured = true;
		host.dom.dispatchEvent(new FakePointerEvent('click', 5, 5));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 5, 5));
		expect(clicked).toEqual([null]);
		expect(hovered).toEqual([]);

		// Scrolled out from under the fold, the same point reaches the note again.
		host.obscured = false;
		host.scrolled();
		expect(hovered).toEqual([target]);
	});

	it('touch pointers never hover', () => {
		const seen: Array<Element | null> = [];
		score.events.on('hover', (e) => seen.push(e.target));
		host.dom.dispatchEvent(
			new FakePointerEvent('pointerdown', 5, 5, { pointerType: 'touch' }),
		);
		host.dom.dispatchEvent(
			new FakePointerEvent('pointermove', 6, 6, { pointerType: 'touch' }),
		);
		expect(seen).toEqual([]);
		expect(index.probes).toHaveLength(0);
	});

	it('resize is observed from construction and re-fits viewport layers before emitting', () => {
		// Subscribed eagerly (resize also drives viewport-layer sizing), not lazily on the first
		// caller: a host resize relayouts even with nobody listening for 'resize'.
		host.resize({ width: 10, height: 10 });
		expect(host.relayoutLayersCalls).toBe(1);

		const seen: Array<{ width: number; height: number }> = [];
		let layersResizedAtEmit = -1;
		score.events.on('resize', (e) => {
			layersResizedAtEmit = host.relayoutLayersCalls;
			seen.push({ width: e.width, height: e.height });
		});
		host.resize({ width: 100, height: 50 });

		expect(seen).toEqual([{ width: 100, height: 50 }]);
		// Layers were re-fit (and cleared) before the caller's handler ran, so its redraw lands clean.
		expect(layersResizedAtEmit).toBe(2);
	});

	it('a base-only change (same container size) relayouts without re-emitting resize', () => {
		const seen: Array<{ width: number; height: number }> = [];
		score.events.on('resize', (e) =>
			seen.push({ width: e.width, height: e.height }),
		);

		// First notification: real container size → relayout + emit.
		host.resize({ width: 100, height: 50 });
		// Base-canvas reflow with the container size held constant (e.g. the music font settling
		// taller): the host still fires 'resize', reporting the unchanged container size.
		host.resize({ width: 100, height: 50 });

		// Layers were re-synced to the base's live box on both notifications (the drift fix)...
		expect(host.relayoutLayersCalls).toBe(2);
		// ...but the caller only saw one 'resize', since the container size never changed.
		expect(seen).toEqual([{ width: 100, height: 50 }]);
	});

	it('gets a layer from the host at the requested z-index, and rejects a non-integer one', () => {
		const layer = score.addLayer('content');
		expect(host.created).toHaveLength(1);
		expect(host.created[0]).toBe(layer as FakeLayer);
		score.addLayer('content', -2);
		expect(host.created[1]?.zIndex).toBe(-2);
		expect(() => score.addLayer('content', 1.5)).toThrow();
		expect(() => score.addLayer('content', Number.NaN)).toThrow();
	});

	it('gives a new playhead a marker of its own and no score-sized layer', () => {
		score.createPlayhead();
		expect(host.markers).toHaveLength(1);
		expect(host.created).toHaveLength(0);
	});

	it('gets a marker from the host at the requested z-index, and rejects a non-integer one', () => {
		const marker = score.createMarker(-1);
		expect(host.markers).toEqual([marker as FakeMarker]);
		expect(host.markers[0]?.zIndex).toBe(-1);
		expect(host.created).toHaveLength(0);
		expect(() => score.createMarker(0.5)).toThrow();
	});

	it('gets a loupe from the host with defaults filled in, and rejects a bad option', () => {
		const loupe = score.createLoupe({ zoom: 2 });
		expect(host.loupes).toEqual([loupe as FakeLoupe]);
		expect(host.loupes[0]?.options).toEqual({ ...LOUPE_OPTIONS, zoom: 2 });
		expect(() => score.createLoupe({ zoom: 0 })).toThrow();
		expect(() => score.createLoupe({ width: -1 })).toThrow();
		expect(() => score.createLoupe({ height: Number.NaN })).toThrow();
		expect(() => score.createLoupe({ radius: -1 })).toThrow();
		expect(() => score.createLoupe({ gap: -1 })).toThrow();
		expect(host.loupes).toHaveLength(1);
	});

	it('reconfigures a loupe, keeping what the change leaves out', () => {
		const loupe = score.createLoupe({ width: 300 });
		loupe.configure({ zoom: 3, gap: 0 });
		expect(host.loupes[0]?.options).toEqual({
			...LOUPE_OPTIONS,
			width: 300,
			zoom: 3,
			gap: 0,
		});
		expect(() => loupe.configure({ height: 0 })).toThrow();
	});

	it("takes a paper color for a loupe, and null to go back to the score's", () => {
		const loupe = score.createLoupe({ paper: '#fdf6e3' });
		expect(host.loupes[0]?.options.paper).toBe('#fdf6e3');
		loupe.configure({ paper: null });
		expect(host.loupes[0]?.options.paper).toBeNull();
		expect(() => loupe.configure({ paper: 1 as unknown as string })).toThrow();
	});

	it('hands back the element index it was built with', () => {
		expect(score.getElements()).toBe(elements);
	});

	it('interpolates the playback time under a point, and reports the step nearest it', () => {
		// A measure at index 0 with two quarter notes (x 10 @ beat 0, x 20 @ beat 1) at 120bpm.
		const sequence = new SequenceFactory(
			new ScoreReader(new DynamicGlyphs()),
			new Gaps([], new GapInserter(new ScoreReader(new DynamicGlyphs()))),
		).createFromInput({
			measures: [
				{
					index: 0,
					beats: 2,
					tempoBpm: 120,
					jumps: [],
					systemRect: new Rect(0, 0, 1000, 100),
				},
			],
			notes: [
				{
					note: {} as Note,
					measureIndex: 0,
					measureBeat: 0,
					beats: 1,
					x: 10,
					tiedFrom: null,
				},
				{
					note: {} as Note,
					measureIndex: 0,
					measureBeat: 1,
					beats: 1,
					x: 20,
					tiedFrom: null,
				},
			],
		});
		index.result = measureBox(new Rect(0, 0, 1000, 100));
		const playback = new Score(
			host,
			elements,
			decorations,
			sequence,
			host.scroller,
			[],
		);

		// x 15 is halfway through step 0's glide (10 -> 20), so beat 0.5 = 250ms; closest step is 0.
		expect(playback.getTimeAt({ x: 15, y: 50 })).toEqual({
			ms: 250,
			beat: 0.5,
			stepMs: 0,
			stepBeat: 0,
			stepIndex: 0,
		});
		// Far right lands in step 1 (snapped to beat 1 / 500ms) and clamps to the measure end.
		expect(playback.getTimeAt({ x: 9999, y: 50 })).toEqual({
			ms: 1000,
			beat: 2,
			stepMs: 500,
			stepBeat: 1,
			stepIndex: 1,
		});

		index.result = null;
		expect(playback.getTimeAt({ x: 15, y: 50 })).toBeNull();
	});

	it('detaches every listener and tears down its decorations and host when disposed', () => {
		const target = measureBox(new Rect(0, 0, 10, 10));
		index.result = target;
		score.events.on('pointermove', () => {});
		score.events.on('resize', () => {});
		decorations.color.set(target, '#ff0000');

		score.dispose();

		expect(host.disposed).toBe(true);
		host.resize({ width: 100, height: 50 });
		expect(host.relayoutLayersCalls).toBe(0); // resize subscription released
		expect(decorations.color.has(target)).toBe(false); // decorations.dispose() ran
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 9, 9));
		expect(index.probes).toHaveLength(0); // pointer handler detached
	});

	it('forwards flush() to the host', () => {
		score.flush();
		expect(host.flushCalls).toBe(1);
	});

	it('paints a score-space region at the host pixel ratio by default and respects an explicit scale', () => {
		host.pixelRatio = 2;
		const ctx = {} as CanvasRenderingContext2D;
		const region = new Rect(10, 20, 300, 150);

		score.paintRegion(ctx, region);
		score.paintRegion(ctx, region, { scale: 3 });

		expect(host.paintedRegions).toEqual([
			{ ctx, region, scale: 2 },
			{ ctx, region, scale: 3 },
		]);
	});

	it('draws through the last measure of progressive systems intersecting the region before painting', () => {
		const events: string[] = [];
		const sys0 = systemWithMeasures(0, new Rect(0, 0, 500, 100), [0, 1]);
		const sys1 = systemWithMeasures(1, new Rect(0, 120, 500, 100), [2, 3]);
		const sys2 = systemWithMeasures(2, new Rect(0, 240, 500, 100), [4, 5]);
		const systemMap = new Map<number, System>([
			[0, sys0],
			[1, sys1],
			[2, sys2],
		]);
		class ShiftingDrawing extends FakeDrawing {
			override drawThroughMeasure(m: number): void {
				events.push(`draw:${m}`);
				super.drawThroughMeasure(m);
				if (m === 3) {
					systemMap.set(
						1,
						systemWithMeasures(1, new Rect(0, 120, 500, 50), [2, 3]),
					);
					systemMap.set(
						2,
						systemWithMeasures(2, new Rect(0, 180, 500, 100), [4, 5]),
					);
				}
			}
		}
		class RecordingHost extends FakeHost {
			override paintEngraving(
				c: CanvasRenderingContext2D,
				r: Rect,
				s: number,
			): void {
				events.push(`paint:${s}`);
				super.paintEngraving(c, r, s);
			}
		}
		const drawing = new ShiftingDrawing();
		const recordingHost = new RecordingHost();
		const progressiveElements = new ElementIndex(
			index,
			new Map(),
			new Map(),
			new Map(),
			[],
			[],
			[],
			systemMap,
		);
		const progressive = new Score(
			recordingHost,
			progressiveElements,
			decorations,
			EMPTY_SEQUENCE,
			recordingHost.scroller,
			[],
			{ drawing },
		);
		const ctx = {} as CanvasRenderingContext2D;

		const region = new Rect(0, 120, 500, 100);
		progressive.paintRegion(ctx, region);

		expect(events).toEqual(['draw:3', 'draw:5', 'paint:1']);
		expect(drawing.drawnThrough).toEqual([3, 5]);
		expect(recordingHost.paintedRegions).toEqual([{ ctx, region, scale: 1 }]);
	});

	it('throws without drawing or painting when paintRegion is called on a disposed score', () => {
		const drawing = new FakeDrawing();
		const sys0 = systemWithMeasures(0, new Rect(0, 0, 500, 100), [0, 1]);
		const progressiveElements = new ElementIndex(
			index,
			new Map(),
			new Map(),
			new Map(),
			[],
			[],
			[],
			new Map([[0, sys0]]),
		);
		const progressive = new Score(
			host,
			progressiveElements,
			decorations,
			EMPTY_SEQUENCE,
			host.scroller,
			[],
			{ drawing },
		);
		progressive.dispose();

		expect(() =>
			progressive.paintRegion(
				{} as CanvasRenderingContext2D,
				new Rect(0, 0, 500, 100),
			),
		).toThrow('vexml: the score was disposed');
		expect(drawing.drawnThrough).toEqual([]);
		expect(host.paintedRegions).toEqual([]);
	});
});

/* An empty timeline: these tests exercise events/layers/hover, not playback. */
const EMPTY_SEQUENCE = new SequenceFactory(
	new ScoreReader(new DynamicGlyphs()),
	new Gaps([], new GapInserter(new ScoreReader(new DynamicGlyphs()))),
).createFromInput({ measures: [], notes: [] });

const viewport = new FakeViewport();

// Wrap a HitTester into the ElementIndex Score takes; these tests don't enumerate.
function elementIndex(hitTester: HitTester): ElementIndex {
	return new ElementIndex(
		hitTester,
		new Map(),
		new Map(),
		new Map(),
		[],
		[],
		[],
		new Map(),
	);
}

// A bare hit-target measure box: an empty system, no per-part measures.
function measureBox(rect: Rect): MeasureBox {
	return new MeasureBox(
		rect,
		viewport,
		'1',
		0,
		[],
		new System(rect, viewport, 0, []),
		[],
	);
}

function systemWithMeasures(
	systemIndex: number,
	rect: Rect,
	measureIndices: number[],
): System {
	const boxes: MeasureBox[] = [];
	const system = new System(rect, viewport, systemIndex, boxes);
	for (const m of measureIndices) {
		boxes.push(
			new MeasureBox(rect, viewport, String(m + 1), m, [], system, []),
		);
	}
	return system;
}
