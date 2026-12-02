import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { type IdProvider, UuidProvider } from 'core/id';
import { type Fs, NodeFs } from 'core/system';
import { bundle } from './bundle';
import type { InkMask } from './ink-mask';
import type { Image, Renderer } from './renderer';
import { tabPools } from './tab-pools';

/** A measure's box in the capture's pixels, one per MuseScore measure column, in score order. */
export interface MeasureBox {
	x: number;
	y: number;
	w: number;
	h: number;
}

// render.sh exports at this dpi and the .mpos is in pixels at it, while the SVG's
// units are a 30th of a dpi-pixel: 4.33 mpos pixels to the unit at 130.
const MPOS_PER_SVG_UNIT = 130 / 30;

export interface MusescoreInput {
	musicXML: string;
}

/**
 * Renders MusicXML to a PNG with MuseScore. Use it as a second opinion on an ambiguous
 * measure, not as ground truth: MuseScore has its own bugs and its own house style.
 * Unlike the browser renderers, it offers no eval.
 */
export class MusescoreRenderer implements Renderer {
	constructor(
		private readonly input: MusescoreInput,
		private readonly fs: Fs = new NodeFs(),
		private readonly ids: IdProvider = new UuidProvider(),
	) {}

	private async tempDir(prefix: string): Promise<string> {
		const dir = path.join(tmpdir(), `${prefix}${this.ids.next()}`);
		await this.fs.mkdir(dir);
		return dir;
	}

	async capture(): Promise<{
		image: Image;
		masks: InkMask[];
		measures: MeasureBox[];
	}> {
		const dir = await this.tempDir('vexml-musescore-ink-');
		try {
			const input = path.join(dir, 'score.musicxml'),
				output = path.join(dir, 'score.svg'),
				positions = path.join(dir, 'score.mpos');
			await this.fs.write(input, this.input.musicXML);
			const proc = Bun.spawn(
				[
					path.resolve(import.meta.dir, 'musescore/render.sh'),
					input,
					output,
					positions,
				],
				{ stdout: 'pipe', stderr: 'inherit' },
			);
			if ((await proc.exited) !== 0) {
				throw new Error('MuseScore SVG export failed');
			}
			if (!(await this.fs.exists(output))) {
				throw new Error(
					'MuseScore paginated the score; slice down to fewer measures',
				);
			}
			const svg = await this.fs.read(output);
			const boxes = svgUnitBoxes(svg, await this.fs.read(positions));
			const pool = tabPools.pool('musescore-svg', {
				html: '<body style="margin:0;background:white"><div id="screenshot" style="display:inline-block;overflow:hidden;vertical-align:top"></div></body>',
				scripts: async () => [
					await bundle(path.resolve(import.meta.dir, 'musescore-page.ts')),
				],
				width: 1100,
				height: 600,
			});
			return pool.withTab(async (tab) => {
				await tab.call('mount', { svg, boxes });
				const { masks, measures } = await tab.call<{
					masks: InkMask[];
					measures: MeasureBox[];
				}>('evaluate', { fnSrc: 'ctx => ctx' });
				return { image: await tab.screenshot('#screenshot'), masks, measures };
			});
		} finally {
			await this.fs.rm(dir, { recursive: true, force: true });
		}
	}

	async render(): Promise<Image> {
		// The one engine with no browser behind it: MuseScore runs in Docker (see
		// musescore/) at arm's length and keeps no live handle, which is why there's no eval.
		const dir = await this.tempDir('vexml-musescore-');
		try {
			const input = path.join(dir, 'score.musicxml');
			const output = path.join(dir, 'score.png');
			await this.fs.write(input, this.input.musicXML);
			const proc = Bun.spawn(
				[path.resolve(import.meta.dir, 'musescore/render.sh'), input, output],
				// stdout piped: render.sh narrates ("wrote ..."), which is its CLI past
				// talking. stderr through: the first run builds a ~740MB Docker image and
				// that progress is worth seeing.
				{ stdout: 'pipe', stderr: 'inherit' },
			);
			if ((await proc.exited) !== 0) {
				throw new Error('musescore render failed');
			}
			if (!(await this.fs.exists(output))) {
				// render.sh leaves score-1.png, score-2.png, … when MuseScore paginates.
				// ponytail: a single page is the designed use (a measure or two for a
				// second opinion); stitch pages together if whole-score renders matter.
				throw new Error(
					'MuseScore paginated the score; `vex slice` down to fewer measures',
				);
			}
			return Buffer.from(await this.fs.readBytes(output));
		} finally {
			await this.fs.rm(dir, { recursive: true, force: true });
		}
	}
}

/**
 * The .mpos measure rects in the SVG's units. The SVG is cropped to the ink, so its
 * origin isn't the page's; the first system's staff lines start at its first measure's
 * left and top, which pins one to the other.
 */
function svgUnitBoxes(svg: string, mpos: string): MeasureBox[] {
	const rects = [
		...mpos.matchAll(
			/<element\b[^>]*?\bx="([^"]+)"[^>]*?\by="([^"]+)"[^>]*?\bsx="([^"]+)"[^>]*?\bsy="([^"]+)"/g,
		),
	].map(([, x, y, w, h]) => ({
		x: Number(x) / MPOS_PER_SVG_UNIT,
		y: Number(y) / MPOS_PER_SVG_UNIT,
		w: Number(w) / MPOS_PER_SVG_UNIT,
		h: Number(h) / MPOS_PER_SVG_UNIT,
	}));
	const points = [
		...svg.matchAll(/class="StaffLines"[^>]*?points="([^"]+)"/g),
	].flatMap(([, list]) =>
		(list ?? '').split(/\s+/).map((pair) => pair.split(',').map(Number)),
	);
	const left = Math.min(...points.map(([x]) => x ?? Infinity));
	const top = Math.min(...points.map(([, y]) => y ?? Infinity));
	const first = rects[0];
	if (!first || !Number.isFinite(left) || !Number.isFinite(top)) {
		return [];
	}
	return rects.map((rect) => ({
		...rect,
		x: rect.x - first.x + left,
		y: rect.y - first.y + top,
	}));
}
