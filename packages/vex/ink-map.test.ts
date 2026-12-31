import { describe, expect, it } from 'bun:test';
import { PNG } from 'pngjs';
import { InkMap } from './ink-map';

describe('InkMap', () => {
	it('reads dark pixels on a light background as ink', () => {
		const png = pngOf(4, 2, [255, 255, 255, 255], [[1, 0, [0, 0, 0, 255]]]);
		const ink = InkMap.fromPng(png);
		expect(ink.isInk(1, 0)).toBe(true);
		expect(ink.isInk(0, 0)).toBe(false);
		expect(ink.isInk(2, 1)).toBe(false);
	});

	it('reads light pixels on a dark background as ink', () => {
		const png = pngOf(4, 2, [20, 20, 20, 255], [[3, 1, [240, 240, 240, 255]]]);
		expect(InkMap.fromPng(png).isInk(3, 1)).toBe(true);
	});

	it('reads any opaque pixel on a transparent background as ink', () => {
		const png = pngOf(4, 2, [0, 0, 0, 0], [[2, 0, [255, 255, 255, 255]]]);
		expect(InkMap.fromPng(png).isInk(2, 0)).toBe(true);
	});

	it('ignores the antialiased fringe near the background color', () => {
		const png = pngOf(
			4,
			2,
			[255, 255, 255, 255],
			[[1, 1, [220, 220, 220, 255]]],
		);
		expect(InkMap.fromPng(png).isInk(1, 1)).toBe(false);
	});

	it('is blank when nothing was drawn', () => {
		expect(InkMap.fromPng(pngOf(3, 3, [255, 255, 255, 255], [])).isBlank).toBe(
			true,
		);
	});

	it('lists a row’s ink runs longest first', () => {
		const ink = InkMap.fromRows(['.#..####.']);
		expect(ink.rowRuns(0)).toEqual([
			[4, 8],
			[1, 2],
		]);
	});

	it('lists a column’s ink runs longest first', () => {
		const ink = InkMap.fromRows(['#', '.', '#', '#', '.']);
		expect(ink.columnRuns(0)).toEqual([
			[2, 4],
			[0, 1],
		]);
	});

	it('matches pngjs across all five PNG scanline filters and RGB/RGBA color types', () => {
		const png = new PNG({ width: 7, height: 5 });
		for (let y = 0; y < 5; y++) {
			for (let x = 0; x < 7; x++) {
				const at = (y * 7 + x) * 4;
				const dark = (x + y) % 3 === 1;
				const alpha = x === 6 && y === 4 ? 80 : 255;
				png.data[at] = dark ? 20 : 245;
				png.data[at + 1] = dark ? 40 : 240;
				png.data[at + 2] = dark ? 60 : 250;
				png.data[at + 3] = alpha;
			}
		}
		const actual: Array<{
			filterType: number;
			colorType: number;
			rows: string[];
		}> = [];
		const expected: Array<{
			filterType: number;
			colorType: number;
			rows: string[];
		}> = [];
		for (const filterType of [0, 1, 2, 3, 4]) {
			for (const colorType of [2, 6] as const) {
				const encoded = PNG.sync.write(png, { filterType, colorType });
				const fast = InkMap.fromPng(encoded);
				const ref = PNG.sync.read(encoded);
				const bgLum =
					0.299 * (ref.data[0] ?? 0) +
					0.587 * (ref.data[1] ?? 0) +
					0.114 * (ref.data[2] ?? 0);
				const fastRows: string[] = [];
				const refRows: string[] = [];
				for (let y = 0; y < ref.height; y++) {
					let fRow = '';
					let rRow = '';
					for (let x = 0; x < ref.width; x++) {
						const at = (y * ref.width + x) * 4;
						const lum =
							0.299 * (ref.data[at] ?? 0) +
							0.587 * (ref.data[at + 1] ?? 0) +
							0.114 * (ref.data[at + 2] ?? 0);
						const isRefInk =
							(ref.data[at + 3] ?? 0) >= 128 && Math.abs(lum - bgLum) >= 64;
						fRow += fast.isInk(x, y) ? '#' : '.';
						rRow += isRefInk ? '#' : '.';
					}
					fastRows.push(fRow);
					refRows.push(rRow);
				}
				actual.push({ filterType, colorType, rows: fastRows });
				expected.push({ filterType, colorType, rows: refRows });
			}
		}
		expect(actual).toEqual(expected);
	});
});

function pngOf(
	width: number,
	height: number,
	background: number[],
	pixels: Array<[number, number, number[]]>,
): Buffer {
	const png = new PNG({ width, height });
	for (let i = 0; i < width * height; i++) {
		png.data.set(background, i * 4);
	}
	for (const [x, y, rgba] of pixels) {
		png.data.set(rgba, (y * width + x) * 4);
	}
	return PNG.sync.write(png);
}
