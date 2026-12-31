import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import { FakePaintProbe } from './fake-paint-probe';
import { GlyphColorOverrides } from './glyph-color-overrides';
import { Ink } from './ink';
import { PaintContext } from './paint-context';
import { PaintList } from './paint-list';
import { ScrollController } from './scroll-controller';
import { Stage } from './stage';
import { TileGrid } from './tile-grid';
import { TiledLayer } from './tiled-layer';
import { TiledSurface } from './tiled-surface';
import { VoiceFilter } from './voice-filter';

describe('Stage', () => {
	// Object.create skips the DOM-heavy constructor: the getter only touches the controller field.
	// Stage's DOM behavior (layers, transforms, real scrolling) is covered by the browser tests.
	it('lazily creates one ScrollController and returns it from scroller', () => {
		const stage = Object.create(Stage.prototype) as Stage;
		const scroller = stage.scroller;
		expect(scroller).toBeInstanceOf(ScrollController);
		expect(stage.scroller).toBe(scroller);
	});

	it('grows content layers to the base height but leaves viewport layers', () => {
		const grown: Record<string, number> = {};
		const fake = (kind: string) => {
			const layer = Object.create(TiledLayer.prototype) as {
				kind: string;
				surface: unknown;
			};
			layer.kind = kind;
			layer.surface = { grow: (h: number) => (grown[kind] = h) };
			return layer;
		};
		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.base = { style: { getPropertyValue: () => '2581px' } };
		stage.layers = new Set([fake('content'), fake('viewport')]);
		(stage as unknown as { growLayers(): void }).growLayers();
		expect(grown).toEqual({ content: 2581 });
	});

	it('places content layers and markers at unrounded sub-pixel offsets', () => {
		const placed: number[][] = [];
		const layer = Object.create(TiledLayer.prototype) as {
			kind: string;
			place: (l: number, t: number, w: number, h: number) => void;
		};
		layer.kind = 'content';
		layer.place = (l, t, w, h) => placed.push([l, t, w, h]);

		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.container = {
			clientLeft: 1,
			clientTop: 2,
			scrollLeft: 10,
			scrollTop: 20,
			getBoundingClientRect: () => ({ left: 100, top: 50 }),
		};
		stage.base = {
			offsetLeft: 23,
			offsetTop: 23,
			style: {
				getPropertyValue: (p: string) =>
					p === '--vexml-width' ? '900px' : '450px',
			},
			getBoundingClientRect: () => ({
				left: 114.375,
				top: 55.625,
				width: 346.75,
				height: 173.375,
			}),
		};
		stage.box = {
			renderedSize: () => ({ width: 346.75, height: 173.375 }),
		};

		(stage as unknown as { placeLayer(l: unknown): void }).placeLayer(layer);
		expect(placed).toEqual([[23.375, 23.625, 346.75, 173.375]]);

		const frame = (
			stage as unknown as {
				markerFrame(): { left: number; top: number; sx: number; sy: number };
			}
		).markerFrame();
		expect(frame.left).toBe(23.375);
		expect(frame.top).toBe(23.625);
	});

	it.each([0.25, 1, 1.5])(
		'places content layers, viewport layers, markers, and baseOffset in local CSS pixels under ancestor zoom %s',
		(zoom) => {
			const placed: number[][] = [];
			const contentLayer = Object.create(TiledLayer.prototype) as {
				kind: string;
				place: (l: number, t: number, w: number, h: number) => void;
			};
			contentLayer.kind = 'content';
			contentLayer.place = (l, t, w, h) => placed.push([l, t, w, h]);

			const viewportPlaced: number[][] = [];
			const viewportLayer = Object.create(TiledLayer.prototype) as {
				kind: string;
				place: (l: number, t: number, w: number, h: number) => void;
			};
			viewportLayer.kind = 'viewport';
			viewportLayer.place = (l, t, w, h) => viewportPlaced.push([l, t, w, h]);

			const rendered = { width: 960, height: 480 };
			const containerLeft = 100;
			const containerTop = 200;
			const padLeft = 24;
			const padTop = 120;
			const clientLeft = 2;
			const clientTop = 4;
			const scrollLeft = 10;
			const scrollTop = 30;
			const scrollerOffsetLeft = -16;
			const scrollerOffsetTop = -40;
			const scrollerClientLeft = 1;
			const scrollerClientTop = 3;
			const scrollerScrollLeft = 5;
			const scrollerScrollTop = 15;

			const stage = Object.create(Stage.prototype) as unknown as Record<
				string,
				unknown
			>;
			stage.container = {
				clientLeft,
				clientTop,
				scrollLeft,
				scrollTop,
				getBoundingClientRect: () => ({
					left: containerLeft,
					top: containerTop,
				}),
			};
			stage.scrollElement = {
				clientLeft: scrollerClientLeft,
				clientTop: scrollerClientTop,
				scrollLeft: scrollerScrollLeft,
				scrollTop: scrollerScrollTop,
				clientWidth: 960,
				clientHeight: 600,
				getBoundingClientRect: () => ({
					left: containerLeft + scrollerOffsetLeft * zoom,
					top: containerTop + scrollerOffsetTop * zoom,
				}),
			};
			stage.base = {
				offsetLeft: padLeft,
				offsetTop: padTop,
				style: {
					getPropertyValue: (p: string) =>
						p === '--vexml-width' ? '960px' : '480px',
				},
				getBoundingClientRect: () => ({
					left: containerLeft + (clientLeft + padLeft - scrollLeft) * zoom,
					top: containerTop + (clientTop + padTop - scrollTop) * zoom,
					width: rendered.width * zoom,
					height: rendered.height * zoom,
				}),
			};
			stage.box = { renderedSize: () => rendered };

			(stage as unknown as { placeLayer(l: unknown): void }).placeLayer(
				contentLayer,
			);
			expect(placed).toEqual([
				[padLeft, padTop, rendered.width, rendered.height],
			]);

			const frame = (
				stage as unknown as {
					markerFrame(): { left: number; top: number; sx: number; sy: number };
				}
			).markerFrame();
			expect(frame.left).toBeCloseTo(padLeft, 6);
			expect(frame.top).toBeCloseTo(padTop, 6);

			(stage as unknown as { placeLayer(l: unknown): void }).placeLayer(
				viewportLayer,
			);
			expect(viewportPlaced).toEqual([
				[
					scrollerOffsetLeft + scrollerClientLeft - clientLeft,
					scrollerOffsetTop + scrollerClientTop - clientTop,
					960,
					600,
				],
			]);

			const offset = (
				stage as unknown as {
					baseOffset(): { left: number; top: number };
				}
			).baseOffset();
			expect(offset.left).toBeCloseTo(
				clientLeft +
					padLeft -
					scrollLeft -
					scrollerOffsetLeft -
					scrollerClientLeft +
					scrollerScrollLeft,
				6,
			);
			expect(offset.top).toBeCloseTo(
				clientTop +
					padTop -
					scrollTop -
					scrollerOffsetTop -
					scrollerClientTop +
					scrollerScrollTop,
				6,
			);
		},
	);

	it('passes the snapped crop origin residual to TiledLayer surfaces', () => {
		let resized: unknown[] = [];
		const layer = Object.create(TiledLayer.prototype) as {
			surface: unknown;
		};
		layer.surface = {
			resize: (w: number, h: number, origin?: { x: number; y: number }) => {
				resized = [w, h, origin];
			},
		};
		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.base = {
			style: {
				getPropertyValue: (p: string) =>
					p === '--vexml-width' ? '900px' : '450px',
			},
		};
		stage.originShift = { x: -0.05, y: 0.06666666666666667 };

		(stage as unknown as { sizeBitmap(l: unknown): void }).sizeBitmap(layer);
		expect(resized).toEqual([900, 450, { x: -0.05, y: 0.06666666666666667 }]);
	});

	it('syncs and re-places content and background layers and markers on re-engrave', () => {
		const calls: string[] = [];
		const makeLayer = (kind: string) => {
			const layer = Object.create(TiledLayer.prototype) as {
				kind: string;
				surface: unknown;
				place: (l: number, t: number, w: number, h: number) => void;
			};
			layer.kind = kind;
			layer.surface = {
				rescale: (dpr: number) => calls.push(`${kind}:rescale:${dpr}`),
				sync: (w: number, h: number, o: { x: number; y: number }) =>
					calls.push(`${kind}:sync:${w}x${h}@${o.x},${o.y}`),
			};
			layer.place = (l, t, w, h) =>
				calls.push(`${kind}:place:${l},${t},${w}x${h}`);
			return layer;
		};
		const marker = {
			relayout: (f: { left: number; top: number; sx: number; sy: number }) =>
				calls.push(`marker:${f.left},${f.top},${f.sx},${f.sy}`),
		};

		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.container = {
			clientLeft: 0,
			clientTop: 0,
			scrollLeft: 0,
			scrollTop: 0,
			getBoundingClientRect: () => ({ left: 10, top: 20 }),
		};
		stage.base = {
			offsetLeft: 0,
			offsetTop: 0,
			style: {
				getPropertyValue: (p: string) =>
					p === '--vexml-width' ? '800px' : '200px',
			},
			getBoundingClientRect: () => ({
				left: 10,
				top: 20,
				width: 400,
				height: 100,
			}),
		};
		stage.box = { renderedSize: () => ({ width: 400, height: 100 }) };
		stage.originShift = { x: 0, y: -0.25 };
		stage.layers = new Set([
			makeLayer('background'),
			makeLayer('content'),
			makeLayer('viewport'),
		]);
		stage.markers = new Set([marker]);

		(stage as unknown as { syncLayers(dpr: number): void }).syncLayers(2);

		expect(calls).toEqual([
			'background:rescale:2',
			'background:sync:800x200@0,-0.25',
			'background:place:0,0,400x100',
			'content:rescale:2',
			'content:sync:800x200@0,-0.25',
			'content:place:0,0,400x100',
			'marker:0,0,0.5,0.5',
		]);
	});

	it.each([0.3, 1, 1.5])(
		'sizes and updates the sticky fold in local CSS pixels under ancestor zoom %s',
		(zoom) => {
			const localScale = 2;
			const intrinsic = { width: 2000, height: 100 };
			const rendered = {
				width: intrinsic.width * localScale,
				height: intrinsic.height * localScale,
			};
			const pad = 20;
			const clientLeft = 2;
			const scrollerLeft = 100;
			let scrollLeft = 0;

			const indexCalls: number[] = [];
			const element = { style: {} as Record<string, string> };
			const canvas = { width: 0, height: 0, getContext: () => null };
			const styles = new Map<unknown, Record<string, string>>();
			const ownerDocument = {
				defaultView: {
					getComputedStyle: (el: unknown) => styles.get(el) ?? {},
				},
			};
			const scrollElement = {
				clientLeft,
				ownerDocument,
				getBoundingClientRect: () => ({ left: scrollerLeft }),
			};
			const container = {
				clientHeight: rendered.height,
				ownerDocument,
			};
			styles.set(scrollElement, { paddingLeft: `${pad}px` });
			styles.set(container, { paddingTop: '0px', paddingBottom: '0px' });

			const stage = Object.create(Stage.prototype) as unknown as Record<
				string,
				unknown
			>;
			stage.fixedPixelRatio = 2;
			stage.scrollElement = scrollElement;
			stage.container = container;
			stage.base = {
				style: {
					getPropertyValue: (p: string) =>
						p === '--vexml-width'
							? `${intrinsic.width}px`
							: `${intrinsic.height}px`,
				},
				getBoundingClientRect: () => ({
					left: scrollerLeft + (clientLeft + pad - scrollLeft) * zoom,
					top: 0,
					width: rendered.width * zoom,
					height: rendered.height * zoom,
				}),
			};
			stage.box = { renderedSize: () => rendered };
			stage.fold = {
				fold: {
					left: 10,
					width: 40,
					height: 100,
					indexAt: (x: number) => {
						indexCalls.push(x);
						return 0;
					},
				},
				element,
				canvas,
				index: -1,
				shown: false,
				pad: 0,
			};

			(stage as unknown as { placeFold(): void }).placeFold();

			expect(element.style.width).toBe('80px');
			expect(element.style.height).toBe('200px');
			expect(element.style.marginLeft).toBe('0px');
			expect(element.style.marginRight).toBe('-100px');
			expect(element.style.paddingBottom).toBe('0px');
			expect(canvas.width).toBe(160);
			expect(canvas.height).toBe(400);
			expect(element.style.visibility).toBeUndefined();

			scrollLeft = 19;
			(stage as unknown as { updateFold(): void }).updateFold();
			expect(element.style.visibility).toBeUndefined();

			scrollLeft = 25;
			(stage as unknown as { updateFold(): void }).updateFold();
			expect(element.style.visibility).toBe('visible');
			expect(indexCalls).toEqual([52.5]);

			const inset = (stage as unknown as { leftInset(): number }).leftInset();
			expect(inset).toBeCloseTo((pad + 40 * localScale) * zoom, 6);
		},
	);

	it('aligns the sticky fold vertically with the engraving crop origin and pixel grid', () => {
		const dpr = 2;
		const sy = 1.5;
		const sx = 1.5;
		const intrinsic = { width: 1000, height: 100.3 };
		const rendered = {
			width: intrinsic.width * sx,
			height: intrinsic.height * sy,
		};
		const transforms: Array<readonly number[]> = [];
		const ctx = {
			setTransform: (
				a: number,
				b: number,
				c: number,
				d: number,
				e: number,
				f: number,
			) => {
				transforms.push([a, b, c, d, e, f]);
			},
			clearRect: () => {},
			beginPath: () => {},
			moveTo: () => {},
			lineTo: () => {},
			stroke: () => {},
			save: () => {},
			restore: () => {},
			setLineDash: () => {},
			strokeStyle: '',
			fillStyle: '',
			lineWidth: 1,
		};
		const element = { style: {} as Record<string, string> };
		const canvas = {
			width: 0,
			height: 0,
			style: {} as Record<string, string>,
			getContext: () => ctx,
		};
		const ownerDocument = {
			defaultView: {
				getComputedStyle: () => ({
					paddingLeft: '0px',
					paddingTop: '0px',
					paddingBottom: '0px',
				}),
			},
		};
		const scrollElement = {
			clientLeft: 0,
			ownerDocument,
			getBoundingClientRect: () => ({ left: 100 }),
		};
		const container = {
			clientHeight: rendered.height,
			ownerDocument,
		};

		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.fixedPixelRatio = dpr;
		stage.scrollElement = scrollElement;
		stage.container = container;
		stage.originShift = { x: 0, y: -0.35 };
		stage.ink = undefined;
		stage.probe = {
			measureText: () => ({
				width: 0,
				actualBoundingBoxLeft: 0,
				actualBoundingBoxRight: 0,
				actualBoundingBoxAscent: 0,
				actualBoundingBoxDescent: 0,
			}),
		};
		stage.base = {
			style: {
				getPropertyValue: (p: string) =>
					p === '--vexml-width'
						? `${intrinsic.width}px`
						: `${intrinsic.height}px`,
			},
			getBoundingClientRect: () => ({
				left: 40,
				top: 0,
				width: rendered.width,
				height: rendered.height,
			}),
		};
		stage.box = { renderedSize: () => rendered };
		stage.fold = {
			fold: {
				left: 10,
				width: 40,
				height: intrinsic.height,
				indexAt: () => 0,
				paint: (paintCtx: CanvasRenderingContext2D) => {
					paintCtx.beginPath();
					paintCtx.moveTo(10, 40);
					paintCtx.lineTo(50, 40);
					paintCtx.stroke();
				},
			},
			element,
			canvas,
			index: -1,
			shown: false,
			pad: 0,
		};

		(stage as unknown as { placeFold(): void }).placeFold();

		// Bitmap height rounds 100.3 * 1.5 * 2 = 300.9 -> 301; CSS height matches 1/dpr per bitmap px.
		expect(canvas.height).toBe(301);
		expect(canvas.style.height).toBe('150.5px');
		// Replay transform uses unrounded vertical scale sy * dpr = 3 and applies originShift.y * ky.
		const replayTransform = transforms.at(-1);
		expect(replayTransform).toBeDefined();
		expect(replayTransform?.[3]).toBeCloseTo(sy * dpr, 6);
		expect(replayTransform?.[5]).toBeCloseTo(-0.35 * sy * dpr, 6);
	});

	it('keeps sticky fold vertical scale locked to the placed canvas DPR across a DPR change', () => {
		const initialDpr = 2;
		const nextDpr = 1;
		const sy = 1.5;
		const sx = 1.5;
		const intrinsic = { width: 1000, height: 100.3 };
		const rendered = {
			width: intrinsic.width * sx,
			height: intrinsic.height * sy,
		};
		const transforms: Array<readonly number[]> = [];
		const ctx = {
			setTransform: (
				a: number,
				b: number,
				c: number,
				d: number,
				e: number,
				f: number,
			) => {
				transforms.push([a, b, c, d, e, f]);
			},
			clearRect: () => {},
			beginPath: () => {},
			moveTo: () => {},
			lineTo: () => {},
			stroke: () => {},
			save: () => {},
			restore: () => {},
			setLineDash: () => {},
			strokeStyle: '',
			fillStyle: '',
			lineWidth: 1,
		};
		const element = { style: {} as Record<string, string> };
		const canvas = {
			width: 0,
			height: 0,
			style: {} as Record<string, string>,
			getContext: () => ctx,
		};
		const ownerDocument = {
			defaultView: {
				getComputedStyle: () => ({
					paddingLeft: '0px',
					paddingTop: '0px',
					paddingBottom: '0px',
				}),
			},
		};
		const scrollElement = {
			clientLeft: 0,
			ownerDocument,
			getBoundingClientRect: () => ({ left: 100 }),
		};
		const container = {
			clientHeight: rendered.height,
			ownerDocument,
		};
		let stripIndex = 0;

		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.fixedPixelRatio = initialDpr;
		stage.scrollElement = scrollElement;
		stage.container = container;
		stage.originShift = { x: 0, y: -0.35 };
		stage.ink = undefined;
		stage.probe = {
			measureText: () => ({
				width: 0,
				actualBoundingBoxLeft: 0,
				actualBoundingBoxRight: 0,
				actualBoundingBoxAscent: 0,
				actualBoundingBoxDescent: 0,
			}),
		};
		stage.base = {
			style: {
				getPropertyValue: (p: string) =>
					p === '--vexml-width'
						? `${intrinsic.width}px`
						: `${intrinsic.height}px`,
			},
			getBoundingClientRect: () => ({
				left: 40,
				top: 0,
				width: rendered.width,
				height: rendered.height,
			}),
		};
		stage.box = { renderedSize: () => rendered };
		stage.fold = {
			fold: {
				left: 10,
				width: 40,
				height: intrinsic.height,
				indexAt: () => stripIndex,
				paint: (paintCtx: CanvasRenderingContext2D) => {
					paintCtx.beginPath();
					paintCtx.moveTo(10, 40);
					paintCtx.lineTo(50, 40);
					paintCtx.stroke();
				},
			},
			element,
			canvas,
			index: -1,
			shown: false,
			pad: 0,
		};

		(stage as unknown as { placeFold(): void }).placeFold();

		// Simulate devicePixelRatio changing without a relayout before the next strip repaint.
		stage.fixedPixelRatio = nextDpr;
		stripIndex = 1;
		transforms.length = 0;
		(stage as unknown as { updateFold(): void }).updateFold();

		const repainted = transforms.at(-1);
		expect(repainted).toBeDefined();
		expect(repainted?.[0]).toBeCloseTo(sx * initialDpr, 6);
		expect(repainted?.[3]).toBeCloseTo(sy * initialDpr, 6);
		expect(repainted?.[5]).toBeCloseTo(-0.35 * sy * initialDpr, 6);

		transforms.length = 0;
		(stage as unknown as { placeFold(): void }).placeFold();
		const relaidOut = transforms.at(-1);
		expect(canvas.height).toBe(Math.round(intrinsic.height * sy * nextDpr));
		expect(relaidOut?.[0]).toBeCloseTo(sx * nextDpr, 6);
		expect(relaidOut?.[3]).toBeCloseTo(sy * nextDpr, 6);
		expect(relaidOut?.[5]).toBeCloseTo(-0.35 * sy * nextDpr, 6);
	});

	it('flushes visible tiles, sticky fold, and viewport layers synchronously and cancels pending rAF', () => {
		const scheduled = new Map<number, FrameRequestCallback>();
		const cancelled: number[] = [];
		let nextId = 1;
		class FakeDOMRect {
			readonly right: number;
			readonly bottom: number;
			constructor(
				readonly left: number,
				readonly top: number,
				readonly width: number,
				readonly height: number,
			) {
				this.right = left + width;
				this.bottom = top + height;
			}
		}
		const ownerDocument = {
			defaultView: {
				innerWidth: 800,
				innerHeight: 600,
				DOMRect: FakeDOMRect,
				requestAnimationFrame: (cb: FrameRequestCallback) => {
					const id = nextId++;
					scheduled.set(id, cb);
					return id;
				},
				cancelAnimationFrame: (id: number) => {
					cancelled.push(id);
					scheduled.delete(id);
				},
			},
		};

		let scrollLeft = 0;
		let scrollTop = 0;
		const scrollElement = {
			clientLeft: 0,
			clientTop: 0,
			clientWidth: 300,
			clientHeight: 200,
			ownerDocument,
			get scrollLeft() {
				return scrollLeft;
			},
			get scrollTop() {
				return scrollTop;
			},
			getBoundingClientRect: () => ({
				left: 0,
				top: 0,
				right: 300,
				bottom: 200,
				width: 300,
				height: 200,
			}),
		};
		const container = {
			clientLeft: 0,
			clientTop: 0,
			scrollLeft: 0,
			scrollTop: 0,
			ownerDocument,
			getBoundingClientRect: () => ({
				left: -scrollLeft,
				top: -scrollTop,
				right: 2000 - scrollLeft,
				bottom: 1000 - scrollTop,
				width: 2000,
				height: 1000,
			}),
		};

		const engravingViews: Rect[] = [];
		const contentViews: Rect[] = [];
		const viewportPlacements: number[][] = [];
		const contentPlacements: number[][] = [];
		const foldIndices: number[] = [];

		const contentLayer = Object.create(TiledLayer.prototype) as {
			kind: string;
			surface: { show(view: Rect): void };
			place(l: number, t: number, w: number, h: number): void;
		};
		contentLayer.kind = 'content';
		contentLayer.surface = {
			show: (view: Rect) => contentViews.push(view),
		};
		contentLayer.place = (l, t, w, h) => contentPlacements.push([l, t, w, h]);

		const viewportLayer = {
			kind: 'viewport',
			place: (l: number, t: number, w: number, h: number) =>
				viewportPlacements.push([l, t, w, h]),
		};

		const foldElement = { style: {} as Record<string, string> };
		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.disposer = { disposed: false };
		stage.viewRequest = null;
		stage.container = container;
		stage.scrollElement = scrollElement;
		stage.engraving = {
			show: (view: Rect) => engravingViews.push(view),
		};
		stage.layers = new Set([contentLayer, viewportLayer]);
		stage.box = { renderedSize: () => ({ width: 2000, height: 1000 }) };
		stage.base = {
			style: {
				getPropertyValue: (p: string) =>
					p === '--vexml-width' ? '2000px' : '1000px',
			},
			getBoundingClientRect: () => ({
				left: -scrollLeft,
				top: -scrollTop,
				width: 2000,
				height: 1000,
			}),
		};
		stage.fold = {
			fold: {
				left: 10,
				width: 40,
				height: 100,
				indexAt: (x: number) => {
					foldIndices.push(x);
					return 0;
				},
			},
			element: foldElement,
			canvas: { width: 80, height: 200, getContext: () => null },
			index: -1,
			shown: false,
			pad: 0,
		};

		// Scrolling again after the rAF is queued proves flush reads the latest scroll offsets, not the queued ones.
		scrollLeft = 100;
		scrollTop = 50;
		(stage as unknown as { requestView(): void }).requestView();
		expect(scheduled.size).toBe(1);
		expect(engravingViews).toHaveLength(0);

		scrollLeft = 400;
		scrollTop = 120;
		(stage as unknown as Stage).flush();

		expect(cancelled).toEqual([1]);
		expect(scheduled.size).toBe(0);
		expect(stage.viewRequest).toBeNull();
		expect(engravingViews).toHaveLength(1);
		expect(contentViews).toHaveLength(1);
		// Viewport rect is inset by the sticky fold width (40px), so x0 = 40, w = 260;
		// updateView pads by 1 viewport width/height on each side: x = (40 - 260 - (-400)) = 180.
		expect(engravingViews[0]).toEqual(contentViews[0]);
		expect(engravingViews[0]?.x).toBe(180);
		expect(engravingViews[0]?.y).toBe(-80);
		expect(engravingViews[0]?.w).toBe(780);
		expect(engravingViews[0]?.h).toBe(600);
		expect(foldElement.style.visibility).toBe('visible');
		expect(foldIndices).toEqual([440]);
		expect(viewportPlacements).toEqual([[400, 120, 300, 200]]);
		expect(contentPlacements).toEqual([]);

		// Advancing any remaining rAF callbacks must not run updateView a second time.
		for (const cb of [...scheduled.values()]) {
			cb(16);
		}
		expect(engravingViews).toHaveLength(1);

		stage.disposer = { disposed: true };
		(stage as unknown as Stage).flush();
		expect(engravingViews).toHaveLength(1);
	});

	it('paints a score region with active voice focus and ink, defaults scale to pixelRatio, and throws when disposed', () => {
		const list = new PaintList();
		const paint = new PaintContext(list, new FakePaintProbe(), null);
		paint.setProp('fillStyle', Ink.NOTATION);
		list.pushVoice({ partId: 'P1', staff: 1, voiceId: '1' });
		paint.fillRect(10, 10, 20, 20);
		list.popVoice();
		list.pushVoice({ partId: 'P1', staff: 1, voiceId: '2' });
		paint.fillRect(40, 10, 20, 20);
		list.popVoice();

		const surface = Object.create(TiledSurface.prototype) as unknown as Record<
			string,
			unknown
		>;
		const grid = new TileGrid(200, 100, 100);
		for (const op of list.ops) {
			grid.append(op);
		}
		surface.grid = grid;
		surface.density = 1;
		surface.opts = {
			scale: 1,
			tileSize: 100,
			budget: 1_000_000,
			ink: new Ink('#112233', null),
			paperColor: () => '#ffffff',
		};
		surface.voiceFilter = new VoiceFilter({
			partId: 'P1',
			voiceId: '1',
			opacity: 0.25,
		});
		surface.glyphColors = new GlyphColorOverrides();
		surface.scoreOrigin = { x: 0, y: 0 };

		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.disposer = { disposed: false };
		stage.fixedPixelRatio = 2;
		stage.engraving = surface;

		const fills: Array<{ x: number; fillStyle: unknown }> = [];
		const ctx = {
			fillStyle: '#000000' as unknown,
			strokeStyle: '#000000' as unknown,
			globalAlpha: 1 as unknown,
			getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }),
			save() {},
			restore() {},
			beginPath() {},
			rect() {},
			clip() {},
			setTransform() {},
			setLineDash() {},
			fillRect(x: number) {
				fills.push({ x, fillStyle: ctx.fillStyle });
			},
		} as unknown as CanvasRenderingContext2D;

		const region = new Rect(0, 0, 100, 100);
		(stage as unknown as Stage).paintEngraving(ctx, region);

		expect(fills).toEqual([
			{ x: 40, fillStyle: 'rgb(196, 200, 204)' },
			{ x: 10, fillStyle: '#112233' },
		]);

		stage.disposer = { disposed: true };
		expect(() =>
			(stage as unknown as Stage).paintEngraving(ctx, region),
		).toThrow('vexml: the score was disposed');
	});
});

describe('TiledSurface.sync', () => {
	it('shrinks height, closing dropped and new-bottom rows while keeping rows above', () => {
		const closed: number[] = [];
		let placed = 0;
		let refreshed = 0;
		const surface = Object.create(TiledSurface.prototype) as unknown as Record<
			string,
			unknown
		>;
		surface.grid = new TileGrid(100, 150, 50);
		surface.tiles = new Map([
			[0, {}],
			[2, {}],
			[4, {}],
		]);
		surface.close = (index: number) => {
			closed.push(index);
			(surface.tiles as Map<number, unknown>).delete(index);
		};
		surface.placePlane = () => {
			placed++;
		};
		surface.refresh = () => {
			refreshed++;
		};

		(surface as unknown as TiledSurface).sync(100, 90);

		expect((surface.grid as TileGrid).height).toBe(90);
		expect(closed).toEqual([2, 4]);
		expect([...(surface.tiles as Map<number, unknown>).keys()]).toEqual([0]);
		expect(placed).toBe(1);
		expect(refreshed).toBe(1);
	});

	it('resizes when width or crop origin changes', () => {
		const resized: unknown[] = [];
		const surface = Object.create(TiledSurface.prototype) as unknown as Record<
			string,
			unknown
		>;
		surface.grid = new TileGrid(100, 150, 50, { x: 0, y: 0 });
		surface.resize = (w: number, h: number, o?: { x: number; y: number }) => {
			resized.push([w, h, o]);
		};

		(surface as unknown as TiledSurface).sync(100, 150, { x: 0, y: -0.25 });
		(surface as unknown as TiledSurface).sync(200, 150, { x: 0, y: 0 });

		expect(resized).toEqual([
			[100, 150, { x: 0, y: -0.25 }],
			[200, 150, { x: 0, y: 0 }],
		]);
	});
});
