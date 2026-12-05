import { describe, expect, it } from 'bun:test';
import { ScrollController } from './scroll-controller';
import { Stage } from './stage';
import { TileGrid } from './tile-grid';
import { TiledLayer } from './tiled-layer';
import { TiledSurface } from './tiled-surface';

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

			// Just before fold.left (10 score px = 20 local px): stays hidden.
			scrollLeft = 19;
			(stage as unknown as { updateFold(): void }).updateFold();
			expect(element.style.visibility).toBeUndefined();

			// Past fold.left to 25 local px: shows and indexes at the fold's right edge.
			scrollLeft = 25;
			(stage as unknown as { updateFold(): void }).updateFold();
			expect(element.style.visibility).toBe('visible');
			expect(indexCalls).toEqual([52.5]);

			const inset = (stage as unknown as { leftInset(): number }).leftInset();
			expect(inset).toBeCloseTo((pad + 40 * localScale) * zoom, 6);
		},
	);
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
		// 2 cols x 3 rows: row 0 = [0,1], row 1 = [2,3], row 2 = [4,5]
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

		// Shrink from 150px (3 rows) to 90px (2 rows): row 0 survives, rows 1 and 2 close.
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
