import type { Resource } from 'core/disposable';
import { Rect } from 'core/geometry';
import { Affine } from './affine';
import {
	type ColoredGlyph,
	type GlyphColorChannel,
	GlyphColorOverrides,
} from './glyph-color-overrides';
import type { Ink } from './ink';
import type { PaintOp } from './paint-op';
import { PaintReplayer } from './paint-replayer';
import type { PaintSink } from './paint-sink';
import { TileBudget } from './tile-budget';
import { type GridOrigin, TileGrid } from './tile-grid';
import { VoiceFilter, type VoiceFocus } from './voice-filter';

export interface TiledSurfaceOptions {
	// Device px per CSS px the tiles are painted at.
	scale: number;
	// A tile's side, in CSS px.
	tileSize: number;
	// Device px² of tiles kept painted (see TILE_BUDGET).
	budget: number;
	// The colors the ops' ink roles paint in; the default ink when not set.
	ink?: Ink;
	// Opaque paper color behind the surface, read when dimming inactive voices.
	paperColor?: () => string | null;
}

/*
 * A score-sized drawing surface made of small canvases. A single canvas the size of a long score
 * goes blank: browsers cap a canvas per side (Chrome 65535px, Firefox 32767px) and in area
 * (Safari 16.7M px). Here the score's ops are filed by tile (TileGrid) and each tile is its own
 * canvas, painted at full device resolution. While every tile fits the budget they're all
 * painted; past it, only those in or near the view are, and the rest wait in their op lists.
 *
 * A PaintContext over it records onto it: an op lands in the grid and is replayed at once onto
 * any painted tile it touches. The tiles sit on a plane laid out at the surface's CSS size, or at whatever box
 * fit() is given to show it at.
 */
export class TiledSurface implements PaintSink, Resource {
	private readonly plane: HTMLDivElement;
	private readonly tiles = new Map<number, Tile>();
	private readonly budget: TileBudget<number>;
	private grid: TileGrid;
	// The region in or near view, in surface px; null until the stage first measures it.
	private view: Rect | null = null;
	private whole = true;
	// How much fit() stretches the surface on screen, per axis.
	private shown = { sx: 1, sy: 1 };
	// Device px per CSS px the tiles are painted at (see rescale).
	private density: number;
	// Tiles painted elsewhere showing these same ops, by index, taken instead of painted (see adopt).
	private adoptable = new Map<number, HTMLCanvasElement>();
	// Active paint-time voice dimming filter; VoiceFilter.NONE paints every voice at full ink.
	private voiceFilter = VoiceFilter.NONE;
	// Active paint-time glyph color overrides, repainted into clipped dirty regions on open tiles.
	private readonly glyphColors = new GlyphColorOverrides();
	// Exact unsnapped origin mapping recorded op space to score space (matches NoteGlyph coords at any scale).
	private scoreOrigin: GridOrigin = { x: 0, y: 0 };

	constructor(
		readonly host: HTMLElement,
		private readonly opts: TiledSurfaceOptions,
	) {
		this.plane = document.createElement('div');
		this.plane.className = 'vexml-tiles';
		const style = this.plane.style;
		style.position = 'absolute';
		style.left = '0';
		style.top = '0';
		style.pointerEvents = 'none';
		// Ahead of what the host holds already: the base's strut is a canvas too.
		host.prepend(this.plane);
		this.density = opts.scale;
		this.budget = new TileBudget(opts.budget);
		this.grid = new TileGrid(0, 0, opts.tileSize);
	}

	get scale(): number {
		return this.density;
	}

	/* Paint the tiles at another density from now on: a surface shown scaled paints at the shown
	 * resolution rather than resampling a full-size one. Drops what is painted, as resize does. */
	rescale(scale: number): void {
		if (scale === this.density) {
			return;
		}
		for (const tile of [...this.tiles.keys()]) {
			this.close(tile);
		}
		this.density = scale;
		this.refresh();
	}

	get width(): number {
		return this.grid.width;
	}

	get height(): number {
		return this.grid.height;
	}

	get painted(): number {
		return this.tiles.size;
	}

	getVoiceFocus(): VoiceFocus | null {
		return this.voiceFilter.focus;
	}

	/* Dim non-active voices at paint time and repaint every currently painted tile in place
	 * without re-allocating canvases or re-engraving. Pass null to restore full ink. */
	setVoiceFocus(focus: VoiceFocus | null): void {
		const next = new VoiceFilter(focus);
		if (this.voiceFilter.equals(next)) {
			return;
		}
		this.voiceFilter = next;
		// Adopted tiles were painted without this filter; drop any still waiting.
		this.discard();
		for (const [index, tile] of this.tiles) {
			this.repaintTile(index, tile);
		}
	}

	/* Replace paint-time glyph color overrides for `channel` and repaint only the clipped dirty
	 * regions on currently open tiles that changed, leaving all other pixels untouched. */
	setGlyphColors(
		channel: GlyphColorChannel,
		entries: readonly ColoredGlyph[],
	): void {
		const dirty = this.glyphColors.setChannel(channel, entries);
		if (dirty.length === 0) {
			return;
		}
		this.discard();
		for (const region of dirty) {
			this.repaintRegion(region);
		}
	}

	/* Clear every paint-time glyph color override and restore the affected dirty regions. */
	clearGlyphColors(): void {
		const dirty = this.glyphColors.clear();
		if (dirty.length === 0) {
			return;
		}
		this.discard();
		for (const region of dirty) {
			this.repaintRegion(region);
		}
	}

	/* Repaint every currently open tile in place (e.g. after deferred snapshot images finish decoding). */
	repaint(): void {
		for (const [index, tile] of this.tiles) {
			this.repaintTile(index, tile);
		}
	}

	/* Size the surface in CSS px, dropping everything drawn on it, as resizing a canvas does.
	 * `origin` is where recorded space's (0, 0) lands on the surface. */
	resize(width: number, height: number, origin?: GridOrigin): void {
		for (const tile of [...this.tiles.keys()]) {
			this.close(tile);
		}
		this.grid = new TileGrid(width, height, this.opts.tileSize, origin);
		this.placePlane();
	}

	/* Make the surface taller, keeping what is painted: the tiles above stay, those of the old
	 * bottom row (cut short at the old edge) are painted again at full height, and the rows
	 * below open as paint reaches them. */
	grow(height: number): void {
		if (height <= this.grid.height) {
			return;
		}
		const lastRow = this.grid.rows - 1;
		for (const tile of [...this.tiles.keys()]) {
			if (Math.floor(tile / this.grid.cols) === lastRow) {
				this.close(tile);
			}
		}
		this.grid = this.grid.grown(height);
		this.placePlane();
		this.refresh();
	}

	/* Align the surface's intrinsic frame with a re-engraved score: keeps surviving tiles when
	 * only height grows or shrinks (closing affected bottom/dropped rows), and resets the grid
	 * when width or crop origin changes. */
	sync(
		width: number,
		height: number,
		origin: GridOrigin = { x: 0, y: 0 },
	): void {
		if (
			width !== this.grid.width ||
			origin.x !== this.grid.origin.x ||
			origin.y !== this.grid.origin.y
		) {
			this.resize(width, height, origin);
			return;
		}
		if (height === this.grid.height) {
			return;
		}
		if (height > this.grid.height) {
			this.grow(height);
			return;
		}
		const next = this.grid.resizedHeight(height);
		const lastRow = next.rows - 1;
		for (const tile of [...this.tiles.keys()]) {
			if (Math.floor(tile / this.grid.cols) >= lastRow) {
				this.close(tile);
			}
		}
		this.grid = next;
		this.placePlane();
		this.refresh();
	}

	/* Replace everything with already recorded ops: the engraving, once its crop is known. When
	 * dimensions and origin hold steady (a live edit or cached undo), keep open tiles whose ops
	 * are reference-identical and repaint only changed tiles in place. */
	load(
		ops: readonly PaintOp[],
		width: number,
		height: number,
		origin: GridOrigin,
		scoreOrigin: GridOrigin = origin,
	): void {
		this.scoreOrigin = scoreOrigin;
		const sameFrame =
			this.tiles.size > 0 &&
			this.adoptable.size === 0 &&
			width === this.grid.width &&
			height === this.grid.height &&
			origin.x === this.grid.origin.x &&
			origin.y === this.grid.origin.y;
		if (!sameFrame) {
			this.resize(width, height, origin);
			for (const op of ops) {
				this.grid.append(op);
			}
			this.refresh();
			return;
		}
		const prevGrid = this.grid;
		const nextGrid = new TileGrid(width, height, this.opts.tileSize, origin);
		for (const op of ops) {
			nextGrid.append(op);
		}
		this.grid = nextGrid;
		for (const [index, tile] of [...this.tiles.entries()]) {
			if (nextGrid.isEmpty(index)) {
				this.close(index);
			} else if (!prevGrid.sameOps(index, nextGrid)) {
				this.repaintTile(index, tile);
			}
		}
		this.refresh();
	}

	/* Stretch the tiles over the box the host is shown at, in CSS px. */
	fit(width: number, height: number): void {
		// A box at full size can come back a rounding error off (a height derived from
		// aspect-ratio), and any scale at all resamples every tile. The tiles are laid out at the
		// scaled size rather than transformed: a transform makes the plane a composited layer,
		// which Chrome resamples one way or another depending on load, so a fit score drew
		// differently from run to run.
		const sx = scaleOf(width, this.width);
		const sy = scaleOf(height, this.height);
		if (sx === this.shown.sx && sy === this.shown.sy) {
			return;
		}
		this.shown = { sx, sy };
		this.placePlane();
		for (const [index, tile] of this.tiles) {
			this.place(index, tile.canvas);
		}
	}

	/* Paint the tiles a surface-px region needs and let the budget drop the others. */
	show(view: Rect): void {
		this.view = view;
		this.refresh();
		this.discard();
	}

	/* Take the tiles in `plane`, which another surface painted from these same ops at this
	 * density, rather than paint them again: each tile the next load and show open that it
	 * holds is used as it is, and the rest go once the surface first shows. */
	adopt(plane: HTMLElement): void {
		plane
			.querySelectorAll<HTMLCanvasElement>(`:scope > canvas[${TILE_INDEX}]`)
			.forEach((canvas) => {
				this.adoptable.set(Number(canvas.getAttribute(TILE_INDEX)), canvas);
			});
	}

	paint(op: PaintOp): void {
		let opened = false;
		for (const index of this.grid.append(op)) {
			const tile = this.tiles.get(index);
			if (tile) {
				if (this.voiceFilter.active) {
					this.repaintTile(index, tile);
				} else {
					tile.replayer.replay(op);
				}
			} else if (this.wants(index)) {
				this.open(index);
				opened = true;
			}
		}
		// Drawing over a part that was blank can tip a surface painted whole past its budget.
		if (opened && this.budget.used > this.budget.limit) {
			this.refresh();
		}
	}

	read(sx: number, sy: number, sw: number, sh: number): ImageData {
		const canvas = document.createElement('canvas');
		canvas.width = sw;
		canvas.height = sh;
		const ctx = canvas.getContext('2d');
		if (!ctx) {
			throw new Error('vexml: 2D context unavailable');
		}
		const s = this.scale;
		const base = Affine.translate(-sx, -sy)
			.multiply(Affine.scale(s))
			.multiply(Affine.translate(this.grid.origin.x, this.grid.origin.y));
		const replayer = new PaintReplayer(
			ctx,
			base,
			{ scale: s, device: { x: sx, y: sy } },
			this.replayerOptions(),
		);
		replayer.replayAll(
			this.grid.opsIn(new Rect(sx / s, sy / s, sw / s, sh / s)),
		);
		replayer.finish();
		const data = ctx.getImageData(0, 0, sw, sh);
		canvas.width = 0;
		canvas.height = 0;
		return data;
	}

	reset(): void {
		for (const tile of [...this.tiles.keys()]) {
			this.close(tile);
		}
		this.grid.clear();
	}

	/* Paint a surface-px region into a context whose transform already maps surface px to its
	 * pixels: straight from the ops, so a magnified view stays sharp. `scale` is that context's
	 * device px per surface px, where the ops need it (the surface's own by default). */
	paintInto(
		ctx: CanvasRenderingContext2D,
		region: Rect,
		scale = this.scale,
	): void {
		const ops = this.grid.opsIn(region);
		if (
			ops.some(
				(op) =>
					op.call.kind === 'clearRect' ||
					op.state.props.globalCompositeOperation === 'destination-out',
			)
		) {
			this.composite(ctx, region, ops, scale);
		} else {
			this.replay(ctx, region, ops, scale);
		}
	}

	dispose(): void {
		this.reset();
		this.discard();
		this.plane.remove();
	}

	// A clear erases only this surface's own pixels on screen (its tiles are their own canvases),
	// but replayed straight into a shared context it would erase whatever was painted there first:
	// the loupe's paper, the layers under this one. So ops with a clear replay onto a scratch
	// canvas covering the region's device box, which is then drawn over the target.
	private composite(
		ctx: CanvasRenderingContext2D,
		region: Rect,
		ops: PaintOp[],
		scale: number,
	): void {
		const t = ctx.getTransform();
		const box = new Affine(t.a, t.b, t.c, t.d, t.e, t.f).mapBox(
			region.x,
			region.y,
			region.right,
			region.bottom,
		);
		const x0 = Math.max(0, Math.floor(box.x));
		const y0 = Math.max(0, Math.floor(box.y));
		const x1 = Math.min(ctx.canvas.width, Math.ceil(box.right));
		const y1 = Math.min(ctx.canvas.height, Math.ceil(box.bottom));
		if (x1 <= x0 || y1 <= y0) {
			return;
		}
		const canvas = document.createElement('canvas');
		canvas.width = x1 - x0;
		canvas.height = y1 - y0;
		const scratch = canvas.getContext('2d');
		if (!scratch) {
			return;
		}
		scratch.setTransform(t.a, t.b, t.c, t.d, t.e - x0, t.f - y0);
		this.replay(scratch, region, ops, scale);
		ctx.save();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.drawImage(canvas, x0, y0);
		ctx.restore();
		// Free the bitmap now rather than at the next GC (see Stage.dispose).
		canvas.width = 0;
		canvas.height = 0;
	}

	private replay(
		ctx: CanvasRenderingContext2D,
		region: Rect,
		ops: PaintOp[],
		scale: number,
	): void {
		const t = ctx.getTransform();
		const base = new Affine(t.a, t.b, t.c, t.d, t.e, t.f).multiply(
			Affine.translate(this.grid.origin.x, this.grid.origin.y),
		);
		ctx.save();
		ctx.beginPath();
		ctx.rect(region.x, region.y, region.w, region.h);
		ctx.clip();
		const replayer = new PaintReplayer(
			ctx,
			base,
			{ scale, device: null },
			this.replayerOptions(),
		);
		replayer.replayAll(ops);
		replayer.finish();
		ctx.restore();
	}

	private refresh(): void {
		const filled: number[] = [];
		let area = 0;
		for (let index = 0; index < this.grid.size; index++) {
			if (!this.grid.isEmpty(index)) {
				filled.push(index);
				area += this.areaOf(index);
			}
		}
		this.whole = area <= this.budget.limit;
		const wanted = filled.filter((index) => this.wants(index));
		for (const index of wanted) {
			if (this.tiles.has(index)) {
				this.budget.use(index, this.areaOf(index));
			} else {
				this.open(index);
			}
		}
		for (const index of this.budget.trim(new Set(wanted))) {
			this.close(index);
		}
	}

	private wants(index: number): boolean {
		if (this.grid.isEmpty(index)) {
			return false;
		}
		if (this.whole) {
			return true;
		}
		return this.view?.intersects(this.grid.tileRect(index)) ?? false;
	}

	private open(index: number): void {
		const rect = this.grid.tileRect(index);
		const s = this.scale;
		// Snap the tile's edges to device pixels so neighbours meet without a seam or overlap.
		const x0 = Math.round(rect.x * s);
		const y0 = Math.round(rect.y * s);
		const width = Math.round(rect.right * s) - x0;
		const height = Math.round(rect.bottom * s) - y0;
		const adopted = this.adoptable.get(index);
		this.adoptable.delete(index);
		const painted =
			!this.voiceFilter.active &&
			this.glyphColors.isEmpty &&
			adopted?.width === width &&
			adopted.height === height;
		if (adopted && !painted) {
			free(adopted);
		}
		let canvas: HTMLCanvasElement;
		if (adopted && painted) {
			canvas = adopted;
		} else {
			// Only a new canvas is sized: setting a canvas's size, even to what it is, clears it.
			canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
		}
		canvas.style.position = 'absolute';
		canvas.style.display = 'block';
		canvas.setAttribute(TILE_INDEX, String(index));
		this.place(index, canvas);
		const ctx = canvas.getContext('2d');
		if (!ctx) {
			throw new Error('vexml: 2D context unavailable for a tile');
		}
		const base = new Affine(s, 0, 0, s, -x0, -y0).multiply(
			Affine.translate(this.grid.origin.x, this.grid.origin.y),
		);
		const target = { scale: s, device: { x: x0, y: y0 } };
		const replayer = new PaintReplayer(
			ctx,
			base,
			target,
			this.replayerOptions(),
		);
		if (!painted) {
			replayer.replayAll(this.grid.ops(index));
		}
		this.plane.appendChild(canvas);
		this.tiles.set(index, { canvas, ctx, base, target, replayer });
		this.budget.use(index, canvas.width * canvas.height);
	}

	private repaintTile(index: number, tile: Tile): void {
		tile.replayer.finish();
		tile.ctx.setTransform(1, 0, 0, 1, 0, 0);
		tile.ctx.clearRect(0, 0, tile.canvas.width, tile.canvas.height);
		const replayer = new PaintReplayer(
			tile.ctx,
			tile.base,
			tile.target,
			this.replayerOptions(),
		);
		replayer.replayAll(this.grid.ops(index));
		tile.replayer = replayer;
	}

	private repaintRegion(dirty: Rect): void {
		const s = this.scale;
		const { x: ox, y: oy } = this.grid.origin;
		// Shift from raw score space into the tile's snapped surface space.
		const shiftX = ox - this.scoreOrigin.x;
		const shiftY = oy - this.scoreOrigin.y;
		const surfaceDirty = dirty.translate(shiftX, shiftY);
		for (const index of this.grid.tilesIn(surfaceDirty)) {
			const tile = this.tiles.get(index);
			if (!tile) {
				continue;
			}
			// Snap outward to whole device pixels so clearRect and clip cut cleanly on pixel edges.
			const dx0 = Math.max(
				0,
				Math.floor(surfaceDirty.x * s) - tile.target.device.x - 1,
			);
			const dy0 = Math.max(
				0,
				Math.floor(surfaceDirty.y * s) - tile.target.device.y - 1,
			);
			const dx1 = Math.min(
				tile.canvas.width,
				Math.ceil(surfaceDirty.right * s) - tile.target.device.x + 1,
			);
			const dy1 = Math.min(
				tile.canvas.height,
				Math.ceil(surfaceDirty.bottom * s) - tile.target.device.y + 1,
			);
			if (dx1 <= dx0 || dy1 <= dy0) {
				continue;
			}
			const rx0 = (tile.target.device.x + dx0) / s - ox;
			const ry0 = (tile.target.device.y + dy0) / s - oy;
			const rx1 = (tile.target.device.x + dx1) / s - ox;
			const ry1 = (tile.target.device.y + dy1) / s - oy;
			const recordedDirty = new Rect(rx0, ry0, rx1 - rx0, ry1 - ry0);
			const ops = this.grid
				.ops(index)
				.filter(
					(op) => op.bounds === null || op.bounds.intersects(recordedDirty),
				);
			tile.replayer.finish();
			tile.ctx.save();
			tile.ctx.setTransform(1, 0, 0, 1, 0, 0);
			tile.ctx.beginPath();
			tile.ctx.rect(dx0, dy0, dx1 - dx0, dy1 - dy0);
			tile.ctx.clip();
			tile.ctx.clearRect(dx0, dy0, dx1 - dx0, dy1 - dy0);
			const replayer = new PaintReplayer(
				tile.ctx,
				tile.base,
				tile.target,
				this.replayerOptions(),
			);
			replayer.replayAll(ops);
			replayer.finish();
			tile.ctx.restore();
			tile.replayer = new PaintReplayer(
				tile.ctx,
				tile.base,
				tile.target,
				this.replayerOptions(),
			);
		}
	}

	private replayerOptions() {
		return {
			ink: this.opts.ink,
			voiceFilter: this.voiceFilter,
			paperColor: this.opts.paperColor?.() ?? null,
			glyphColors: this.glyphColors,
			origin: this.scoreOrigin,
		};
	}

	// Lay the plane out at the surface's size as fit() shows it.
	private placePlane(): void {
		const { sx, sy } = this.shown;
		this.plane.style.width = `${this.grid.width * sx}px`;
		this.plane.style.height = `${this.grid.height * sy}px`;
	}

	// Lay a tile out over its part of the plane: its device-snapped edges (see open), scaled as
	// fit() shows the surface.
	private place(index: number, canvas: HTMLCanvasElement): void {
		const rect = this.grid.tileRect(index);
		const s = this.scale;
		const { sx, sy } = this.shown;
		const x0 = Math.round(rect.x * s);
		const y0 = Math.round(rect.y * s);
		const style = canvas.style;
		style.left = `${(x0 / s) * sx}px`;
		style.top = `${(y0 / s) * sy}px`;
		style.width = `${(canvas.width / s) * sx}px`;
		style.height = `${(canvas.height / s) * sy}px`;
	}

	private close(index: number): void {
		const tile = this.tiles.get(index);
		if (!tile) {
			return;
		}
		free(tile.canvas);
		this.tiles.delete(index);
		this.budget.drop(index);
	}

	// The adopted tiles no show wanted.
	private discard(): void {
		for (const canvas of this.adoptable.values()) {
			free(canvas);
		}
		this.adoptable.clear();
	}

	private areaOf(index: number): number {
		const rect = this.grid.tileRect(index);
		return Math.round(rect.w * this.scale) * Math.round(rect.h * this.scale);
	}
}

// Marks a tile canvas with its index, for a surface that adopts it.
const TILE_INDEX = 'data-vexml-tile';

// Drop a tile and free its bitmap now, not at the next GC: iOS WebKit counts a dropped canvas
// against its memory limit until it's collected.
function free(canvas: HTMLCanvasElement): void {
	canvas.remove();
	canvas.width = 0;
	canvas.height = 0;
}

interface Tile {
	readonly canvas: HTMLCanvasElement;
	readonly ctx: CanvasRenderingContext2D;
	readonly base: Affine;
	readonly target: {
		readonly scale: number;
		readonly device: { readonly x: number; readonly y: number };
	};
	replayer: PaintReplayer;
}

// Relative. Chrome lays out a height from aspect-ratio a little off, more the longer the score
// (half a px on a 25000px one), and stretching the tiles to close that gap would resample every
// one of them and make the plane a composited layer, which Chrome won't raster much past 8000px
// in a capture. A real fit to a narrower box scales by far more.
const FIT_TOLERANCE = 1e-4;

function scaleOf(shown: number, intrinsic: number): number {
	return intrinsic <= 0 || Math.abs(shown / intrinsic - 1) < FIT_TOLERANCE
		? 1
		: shown / intrinsic;
}
