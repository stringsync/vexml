import { describe, expect, it } from 'bun:test';
import { ScrollController } from './scroll-controller';
import { Stage } from './stage';
import { TiledLayer } from './tiled-layer';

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
});
