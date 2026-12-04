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
