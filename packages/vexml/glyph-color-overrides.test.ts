import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import { Affine } from './affine';
import { ColorStyle } from './color-style';
import { DefaultDecoration } from './default-decoration';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ElementIndex } from './element-index';
import { FakeHitTester } from './fake-hit-tester';
import { FakeHost } from './fake-host';
import { FakeViewport } from './fake-viewport';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import {
	type ColoredGlyph,
	GlyphColorOverrides,
} from './glyph-color-overrides';
import { Ink } from './ink';
import type { PaintOp } from './paint-op';
import { PaintReplayer } from './paint-replayer';
import { PaintState } from './paint-state';
import { Score } from './score';
import { ScoreBox } from './score-box';
import { ScoreReader } from './score-reader';
import { SequenceFactory } from './sequence-factory';
import { Stage } from './stage';
import { TabPosition } from './tab-position';
import { TileGrid } from './tile-grid';
import { TiledLayer } from './tiled-layer';
import { TiledSurface } from './tiled-surface';
import { VoiceFilter } from './voice-filter';

describe('GlyphColorOverrides + PaintReplayer single-pass recolor', () => {
	it('substitutes fillStyle directly on matching glyphs without double-drawing or stroking', () => {
		const overrides = new GlyphColorOverrides();
		const entry: ColoredGlyph = {
			text: '9',
			x: 112,
			y: 80,
			bounds: new Rect(104, 70, 16, 16),
			color: '#ff3d9e',
		};
		const dirty = overrides.setChannel('decoration', [entry]);
		expect(dirty).toEqual([entry.bounds]);

		const { ctx, ops } = recordingCtx();
		const replayer = new PaintReplayer(
			ctx,
			Affine.IDENTITY,
			{ scale: 1, device: null },
			{
				ink: new Ink('#000000', '#000000'),
				glyphColors: overrides,
				// Snapped crop origin can differ from raw score origin by up to 0.5px.
				origin: { x: 0.3, y: -20.2 },
			},
		);
		replayer.replayAll([
			fillTextOp('7', 56, 100),
			fillTextOp('9', 112, 100),
			fillTextOp('5', 168, 100),
		]);
		replayer.finish();

		expect(ops).toEqual([
			{ kind: 'fillText', text: '7', fillStyle: '#000000', x: 56, y: 100 },
			{ kind: 'fillText', text: '9', fillStyle: '#ff3d9e', x: 112, y: 100 },
			{ kind: 'fillText', text: '5', fillStyle: '#000000', x: 168, y: 100 },
		]);
	});

	it('gives selection channel precedence over decoration and keeps channels independent', () => {
		const overrides = new GlyphColorOverrides();
		const bounds = new Rect(100, 70, 16, 16);
		overrides.setChannel('decoration', [
			{ text: '9', x: 112, y: 80, bounds, color: '#2962ff' },
		]);
		overrides.setChannel('selection', [
			{ text: '9', x: 112, y: 80, bounds, color: '#ff3d9e' },
		]);

		const op = fillTextOp('9', 112, 80);
		expect(overrides.resolve(op, { x: 0, y: 0 })).toBe('#ff3d9e');

		overrides.setChannel('decoration', []);
		expect(overrides.resolve(op, { x: 0, y: 0 })).toBe('#ff3d9e');

		overrides.setChannel('decoration', [
			{ text: '9', x: 112, y: 80, bounds, color: '#2962ff' },
		]);
		overrides.setChannel('selection', []);
		expect(overrides.resolve(op, { x: 0, y: 0 })).toBe('#2962ff');
	});

	it('paints a recolored glyph at full accent even inside a dimmed inactive voice', () => {
		const overrides = new GlyphColorOverrides();
		overrides.setChannel('selection', [
			{
				text: '4',
				x: 40,
				y: 50,
				bounds: new Rect(32, 40, 16, 16),
				color: '#ff3d9e',
			},
		]);
		const { ctx, ops } = recordingCtx();
		const replayer = new PaintReplayer(
			ctx,
			Affine.IDENTITY,
			{ scale: 1, device: null },
			{
				ink: new Ink('#000000', '#000000'),
				voiceFilter: new VoiceFilter({ partId: 'P1', voiceId: '1' }),
				paperColor: '#ffffff',
				glyphColors: overrides,
				origin: { x: 0, y: 0 },
			},
		);
		replayer.replayAll([
			fillTextOp('4', 40, 50, {
				voice: { partId: 'P1', staff: 1, voiceId: '2' },
			}),
		]);
		replayer.finish();

		expect(ops).toEqual([
			{ kind: 'fillText', text: '4', fillStyle: '#ff3d9e', x: 40, y: 50 },
		]);
	});
});

describe('TiledSurface clipped dirty-rect glyph repaint', () => {
	it('clips and replays only ops intersecting the recolored glyph bounds on the affected tile', () => {
		const surface = Object.create(TiledSurface.prototype) as unknown as Record<
			string,
			unknown
		>;
		const grid = new TileGrid(200, 200, 200, { x: 0, y: 0 });
		grid.append(fillTextOp('7', 20, 40));
		grid.append(fillTextOp('9', 110, 80));
		grid.append(fillTextOp('5', 180, 150));

		const { ctx, ops } = recordingCtx();
		const target = { scale: 2, device: { x: 0, y: 0 } };
		const base = new Affine(2, 0, 0, 2, 0, 0);
		surface.grid = grid;
		surface.density = 2;
		surface.opts = {
			scale: 2,
			tileSize: 200,
			budget: 1_000_000,
			ink: Ink.DEFAULT,
		};
		surface.voiceFilter = VoiceFilter.NONE;
		surface.glyphColors = new GlyphColorOverrides();
		surface.scoreOrigin = { x: 0, y: 0 };
		surface.adoptable = new Map();
		surface.tiles = new Map([
			[
				0,
				{
					canvas: { width: 400, height: 400 },
					ctx,
					base,
					target,
					replayer: new PaintReplayer(ctx, base, target),
				},
			],
		]);

		(surface as unknown as TiledSurface).setGlyphColors('decoration', [
			{
				text: '9',
				x: 110,
				y: 80,
				bounds: new Rect(102, 70, 18, 18),
				color: '#ff3d9e',
			},
		]);

		expect(ops.filter((op) => op.kind === 'clip')).toEqual([
			{ kind: 'clip', x: 203, y: 139, w: 38, h: 38 },
		]);
		expect(ops.filter((op) => op.kind === 'clearRect')).toEqual([
			{ kind: 'clearRect', x: 203, y: 139, w: 38, h: 38 },
		]);
		expect(ops.filter((op) => op.kind === 'fillText')).toEqual([
			{ kind: 'fillText', text: '9', fillStyle: '#ff3d9e', x: 110, y: 80 },
		]);
	});

	it('matches glyphs at low panoramic scale where snapped grid origin shifts by more than 1 score px', () => {
		const surface = Object.create(TiledSurface.prototype) as unknown as Record<
			string,
			unknown
		>;
		const rawOrigin = { x: 0, y: -30.5 };
		// At dpr = 0.36, snapping -30.5 shifts grid.origin.y to -30.555... or -27.777... (>1px off).
		const snappedOrigin = { x: 0, y: -27.8 };
		const grid = new TileGrid(200, 200, 200, snappedOrigin);
		// Recorded op at y=110.5 maps to raw score y = 110.5 - 30.5 = 80.
		grid.append(fillTextOp('5', 110, 110.5));

		const { ctx, ops } = recordingCtx();
		const target = { scale: 0.36, device: { x: 0, y: 0 } };
		const base = new Affine(0.36, 0, 0, 0.36, 0, 0).multiply(
			Affine.translate(snappedOrigin.x, snappedOrigin.y),
		);
		surface.grid = grid;
		surface.density = 0.36;
		surface.opts = {
			scale: 0.36,
			tileSize: 200,
			budget: 1_000_000,
			ink: Ink.DEFAULT,
		};
		surface.voiceFilter = VoiceFilter.NONE;
		surface.glyphColors = new GlyphColorOverrides();
		surface.scoreOrigin = rawOrigin;
		surface.adoptable = new Map();
		surface.tiles = new Map([
			[
				0,
				{
					canvas: { width: 100, height: 100 },
					ctx,
					base,
					target,
					replayer: new PaintReplayer(ctx, base, target),
				},
			],
		]);

		(surface as unknown as TiledSurface).setGlyphColors('decoration', [
			{
				text: '5',
				x: 110,
				y: 80,
				bounds: new Rect(102, 72, 16, 16),
				color: '#2962ff',
			},
		]);

		expect(ops.filter((op) => op.kind === 'fillText')).toEqual([
			{ kind: 'fillText', text: '5', fillStyle: '#2962ff', x: 110, y: 110.5 },
		]);
	});
});

describe('DefaultDecoration paint-time routing', () => {
	it('recolors TabPosition via host.setGlyphColors without creating a content overlay layer', () => {
		const host = new FakeHost();
		const color = new DefaultDecoration(host, new ColorStyle());
		const tab = new TabPosition(new Rect(100, 74, 10, 12), new FakeViewport(), {
			string: 1,
			fret: 9,
			note: {} as never,
			decorations: { color, halo: color },
			glyph: { text: '9', font: 'bold 12px sans-serif', x: 102, y: 83 },
		});

		tab.color.on('#ff3d9e');
		expect(host.created).toHaveLength(0);
		expect(host.glyphColors.get('decoration')).toEqual([
			{
				text: '9',
				x: 102,
				y: 83,
				bounds: new Rect(96, 70, 18, 20),
				color: '#ff3d9e',
			},
		]);

		tab.color.off();
		expect(host.glyphColors.get('decoration')).toEqual([]);
		expect(host.created).toHaveLength(0);
	});

	it('exposes Score.setSelectionColors on the selection channel without colliding with decoration', () => {
		const host = new FakeHost();
		const color = new DefaultDecoration(host, new ColorStyle());
		const tab = new TabPosition(new Rect(100, 74, 10, 12), new FakeViewport(), {
			string: 1,
			fret: 9,
			note: {} as never,
			decorations: { color, halo: color },
			glyph: { text: '9', font: 'bold 12px sans-serif', x: 102, y: 83 },
		});
		const reader = new ScoreReader(new DynamicGlyphs());
		const emptySequence = new SequenceFactory(
			reader,
			new Gaps([], new GapInserter(reader)),
		).createFromInput({ measures: [], notes: [] });
		const score = new Score(
			host,
			new ElementIndex(
				new FakeHitTester(null),
				new Map(),
				new Map(),
				new Map(),
				[],
				[],
				[],
				new Map(),
			),
			{ dispose() {} },
			emptySequence,
			host.scroller,
			[],
		);

		tab.color.on('#2962ff');
		score.setSelectionColors([{ element: tab, color: '#ff3d9e' }]);

		expect(host.glyphColors.get('decoration')?.[0]?.color).toBe('#2962ff');
		expect(host.glyphColors.get('selection')?.[0]?.color).toBe('#ff3d9e');

		score.setSelectionColors([]);
		expect(host.glyphColors.get('selection')).toEqual([]);
		expect(host.glyphColors.get('decoration')?.[0]?.color).toBe('#2962ff');
		score.dispose();
	});
});

describe('Fitted tile density', () => {
	it('computes native displayed scale for .vexml-fit containers and falls back before layout', () => {
		expect(ScoreBox.fittedScale(900, 720, 1)).toBeCloseTo(0.8, 6);
		expect(ScoreBox.fittedScale(900, 350, 1)).toBeCloseTo(350 / 900, 6);
		expect(ScoreBox.fittedScale(900, 900.01, 1)).toBe(1);
		expect(ScoreBox.fittedScale(900, 0, 1.5)).toBe(1.5);
	});

	it('rescales engraving and tiled layers when fitEngraving sees a new fitted width', () => {
		const rescaled: string[] = [];
		const layer = Object.create(TiledLayer.prototype) as {
			kind: string;
			surface: unknown;
		};
		layer.kind = 'background';
		layer.surface = {
			rescale: (dpr: number) => rescaled.push(`layer:${dpr}`),
		};

		const stage = Object.create(Stage.prototype) as unknown as Record<
			string,
			unknown
		>;
		stage.fixedPixelRatio = 2;
		stage.scale = 1;
		stage.base = {
			style: {
				getPropertyValue: (p: string) =>
					p === '--vexml-width' ? '900px' : '450px',
			},
		};
		stage.box = { renderedSize: () => ({ width: 720, height: 360 }) };
		stage.engraving = {
			scale: 2,
			rescale: (dpr: number) => rescaled.push(`engraving:${dpr}`),
			fit: () => {},
		};
		stage.layers = new Set([layer]);

		(stage as unknown as { fitEngraving(): void }).fitEngraving();

		expect(rescaled).toEqual(['engraving:1.6', 'layer:1.6']);
	});
});

interface FillTextOpOptions {
	dx?: number;
	voice?: { partId: string; staff: number; voiceId: string };
}

function fillTextOp(
	text: string,
	x: number,
	y: number,
	opts?: FillTextOpOptions,
): PaintOp {
	let state = PaintState.INITIAL.with('fillStyle', Ink.NOTATION);
	if (opts?.dx) {
		state = state.withMatrix(Affine.translate(opts.dx, 0));
	}
	return {
		state,
		path: null,
		call: { kind: 'fillText', text, x, y },
		bounds: new Rect(x + (opts?.dx ?? 0) - 4, y - 10, 14, 14),
		...(opts?.voice ? { voice: opts.voice } : {}),
	};
}

function recordingCtx() {
	const ops: Array<
		| {
				kind: 'fillText';
				text: string;
				fillStyle: unknown;
				x: number;
				y: number;
		  }
		| { kind: 'clearRect'; x: number; y: number; w: number; h: number }
		| { kind: 'clip'; x: number; y: number; w: number; h: number }
	> = [];
	let fillStyle: unknown = '#000';
	let lastRect: { x: number; y: number; w: number; h: number } | null = null;
	const ctx = {
		get fillStyle() {
			return fillStyle;
		},
		set fillStyle(v: unknown) {
			fillStyle = v;
		},
		strokeStyle: '#000',
		globalAlpha: 1,
		font: 'bold 12px sans-serif',
		textAlign: 'left',
		textBaseline: 'alphabetic',
		lineWidth: 1,
		lineCap: 'butt',
		lineJoin: 'miter',
		miterLimit: 10,
		lineDashOffset: 0,
		shadowBlur: 0,
		shadowColor: 'rgba(0, 0, 0, 0)',
		shadowOffsetX: 0,
		shadowOffsetY: 0,
		globalCompositeOperation: 'source-over',
		direction: 'inherit',
		filter: 'none',
		imageSmoothingEnabled: true,
		imageSmoothingQuality: 'low',
		letterSpacing: '0px',
		wordSpacing: '0px',
		fontKerning: 'auto',
		fontStretch: 'normal',
		fontVariantCaps: 'normal',
		textRendering: 'auto',
		save() {},
		restore() {},
		beginPath() {
			lastRect = null;
		},
		rect(x: number, y: number, w: number, h: number) {
			lastRect = { x, y, w, h };
		},
		clip() {
			if (lastRect) {
				ops.push({ kind: 'clip', ...lastRect });
			}
		},
		clearRect(x: number, y: number, w: number, h: number) {
			ops.push({ kind: 'clearRect', x, y, w, h });
		},
		setTransform() {},
		setLineDash() {},
		fillText(text: string, x: number, y: number) {
			ops.push({ kind: 'fillText', text, fillStyle, x, y });
		},
		strokeText() {
			throw new Error(
				'single-pass paint-time recolor must not call strokeText',
			);
		},
	} as unknown as CanvasRenderingContext2D;
	return { ctx, ops };
}
