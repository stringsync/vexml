import { inflateSync } from 'node:zlib';
import { Rect } from 'core/geometry';
import { PNG } from 'pngjs';

/**
 * A render's pixels reduced to what matters for a lint: which of them are ink. A linter
 * asking "did anything get drawn here?" works on any renderer's PNG without knowing its
 * colors or theme, so the map decides ink against the background it finds in the corner
 * pixel: on a transparent canvas ink is anything opaque; otherwise anything whose
 * luminance strays far enough from the background's.
 */
export class InkMap {
	static fromPng(png: Buffer): InkMap {
		const fast = decodeFastPng(png);
		if (fast) {
			return fast;
		}
		const image = PNG.sync.read(png);
		const { width, height, data } = image;
		const ink = new Uint8Array(width * height);
		// The corner is background in every renderer: each pads its capture by a margin.
		const transparent = (data[3] ?? 0) < OPAQUE;
		const background = luminance(data, 0);
		for (let i = 0; i < width * height; i++) {
			const at = i * 4;
			if ((data[at + 3] ?? 0) < OPAQUE) {
				continue;
			}
			ink[i] = Number(
				transparent || Math.abs(luminance(data, at) - background) >= CONTRAST,
			);
		}
		return new InkMap(width, height, ink);
	}

	/** A map from a picture of it: `#` is ink, anything else is not. Every row must be as
	 * wide as the first. */
	static fromRows(rows: readonly string[]): InkMap {
		const width = rows[0]?.length ?? 0;
		const ink = new Uint8Array(width * rows.length);
		rows.forEach((row, y) => {
			for (let x = 0; x < width; x++) {
				ink[y * width + x] = Number(row[x] === '#');
			}
		});
		return new InkMap(width, rows.length, ink);
	}

	constructor(
		readonly width: number,
		readonly height: number,
		private readonly ink: Uint8Array,
	) {}

	get bounds(): Rect {
		return new Rect(0, 0, this.width, this.height);
	}

	isInk(x: number, y: number): boolean {
		return this.ink[y * this.width + x] === 1;
	}

	get isBlank(): boolean {
		return !this.ink.includes(1);
	}

	/** How much of row `y` is ink, and the `[start, end)` x span it lies in; null for a
	 * row with none. */
	rowInk(y: number): { count: number; start: number; end: number } | null {
		let count = 0;
		let start = -1;
		let end = 0;
		for (let x = 0; x < this.width; x++) {
			if (!this.isInk(x, y)) {
				continue;
			}
			count++;
			start = start < 0 ? x : start;
			end = x + 1;
		}
		return start < 0 ? null : { count, start, end };
	}

	/** The ink runs along row `y`, as `[start, end)` x spans, longest first. */
	rowRuns(y: number): Array<[number, number]> {
		return runs(this.width, (x) => this.isInk(x, y));
	}

	/** The ink runs along column `x`, as `[start, end)` y spans, longest first. */
	columnRuns(x: number): Array<[number, number]> {
		return runs(this.height, (y) => this.isInk(x, y));
	}
}

// Alpha below this is "not drawn": the antialiased fringe of a shape, or nothing.
const OPAQUE = 128;
// Luminance distance (0..255) from the background that counts as ink. A staff line's
// antialiased edge sits closer than this; its core is well past it on any theme.
const CONTRAST = 64;

function luminance(data: Uint8Array, at: number): number {
	return (
		0.299 * (data[at] ?? 0) +
		0.587 * (data[at + 1] ?? 0) +
		0.114 * (data[at + 2] ?? 0)
	);
}

const PNG_SIG_HI = 0x89504e47;
const PNG_SIG_LO = 0x0d0a1a0a;
const CHUNK_IHDR = 0x49484452;
const CHUNK_IDAT = 0x49444154;
const CHUNK_IEND = 0x49454e44;
const CHUNK_TRNS = 0x74524e53;

/**
 * Decodes standard 8-bit non-interlaced RGB/RGBA/grayscale PNGs directly into an InkMap
 * using native zlib inflate and a two-row rolling scanline buffer, avoiding pngjs's
 * full-frame JS decode overhead. Returns null for indexed, 16-bit, interlaced, or
 * tRNS-carrying PNGs so the caller falls back to pngjs.
 */
function decodeFastPng(buf: Buffer): InkMap | null {
	if (
		buf.length < 33 ||
		buf.readUInt32BE(0) !== PNG_SIG_HI ||
		buf.readUInt32BE(4) !== PNG_SIG_LO ||
		buf.readUInt32BE(8) !== 13 ||
		buf.readUInt32BE(12) !== CHUNK_IHDR
	) {
		return null;
	}
	const width = buf.readUInt32BE(16);
	const height = buf.readUInt32BE(20);
	const bitDepth = buf[24];
	const colorType = buf[25];
	const compression = buf[26];
	const filterMethod = buf[27];
	const interlace = buf[28];
	if (
		width === 0 ||
		height === 0 ||
		bitDepth !== 8 ||
		compression !== 0 ||
		filterMethod !== 0 ||
		interlace !== 0
	) {
		return null;
	}
	const bpp = bytesPerPixel(colorType);
	if (bpp === 0) {
		return null;
	}
	const hasAlpha = colorType === 6 || colorType === 4;
	const isGray = colorType === 0 || colorType === 4;
	const idats: Buffer[] = [];
	let pos = 8;
	while (pos + 12 <= buf.length) {
		const len = buf.readUInt32BE(pos);
		const type = buf.readUInt32BE(pos + 4);
		if (pos + 12 + len > buf.length) {
			return null;
		}
		if (type === CHUNK_TRNS && !hasAlpha) {
			return null;
		}
		if (type === CHUNK_IDAT) {
			idats.push(buf.subarray(pos + 8, pos + 8 + len));
		} else if (type === CHUNK_IEND) {
			break;
		}
		pos += 12 + len;
	}
	if (idats.length === 0) {
		return null;
	}
	let raw: Buffer;
	try {
		raw = inflateSync(
			idats.length === 1 ? (idats[0] as Buffer) : Buffer.concat(idats),
		);
	} catch {
		return null;
	}
	const stride = width * bpp;
	if (raw.length < height * (stride + 1)) {
		return null;
	}
	const ink = new Uint8Array(width * height);
	let prev = new Uint8Array(stride);
	let curr = new Uint8Array(stride);
	let transparent = false;
	let background = 0;

	for (let y = 0; y < height; y++) {
		const srcRow = y * (stride + 1);
		const filter = raw[srcRow];
		const srcStart = srcRow + 1;
		if (filter === 0) {
			curr.set(raw.subarray(srcStart, srcStart + stride));
		} else if (filter === 1) {
			for (let i = 0; i < bpp; i++) {
				curr[i] = raw[srcStart + i] as number;
			}
			for (let i = bpp; i < stride; i++) {
				curr[i] =
					((raw[srcStart + i] as number) + (curr[i - bpp] as number)) & 0xff;
			}
		} else if (filter === 2) {
			if (y === 0) {
				curr.set(raw.subarray(srcStart, srcStart + stride));
			} else {
				for (let i = 0; i < stride; i++) {
					curr[i] =
						((raw[srcStart + i] as number) + (prev[i] as number)) & 0xff;
				}
			}
		} else if (filter === 3) {
			if (y === 0) {
				for (let i = 0; i < bpp; i++) {
					curr[i] = raw[srcStart + i] as number;
				}
				for (let i = bpp; i < stride; i++) {
					curr[i] =
						((raw[srcStart + i] as number) + ((curr[i - bpp] as number) >> 1)) &
						0xff;
				}
			} else {
				for (let i = 0; i < bpp; i++) {
					curr[i] =
						((raw[srcStart + i] as number) + ((prev[i] as number) >> 1)) & 0xff;
				}
				for (let i = bpp; i < stride; i++) {
					curr[i] =
						((raw[srcStart + i] as number) +
							(((curr[i - bpp] as number) + (prev[i] as number)) >> 1)) &
						0xff;
				}
			}
		} else if (filter === 4) {
			if (y === 0) {
				for (let i = 0; i < bpp; i++) {
					curr[i] = raw[srcStart + i] as number;
				}
				for (let i = bpp; i < stride; i++) {
					curr[i] =
						((raw[srcStart + i] as number) + (curr[i - bpp] as number)) & 0xff;
				}
			} else {
				for (let i = 0; i < bpp; i++) {
					curr[i] =
						((raw[srcStart + i] as number) + (prev[i] as number)) & 0xff;
				}
				for (let i = bpp; i < stride; i++) {
					const a = curr[i - bpp] as number;
					const b = prev[i] as number;
					const c = prev[i - bpp] as number;
					const pr = paethPredictor(a, b, c);
					curr[i] = ((raw[srcStart + i] as number) + pr) & 0xff;
				}
			}
		} else {
			return null;
		}

		if (y === 0) {
			transparent = hasAlpha && (curr[bpp - 1] as number) < OPAQUE;
			background = isGray ? (curr[0] as number) : luminance(curr, 0);
		}
		const rowOffset = y * width;
		if (colorType === 6) {
			if (transparent) {
				for (let x = 0; x < width; x++) {
					if ((curr[x * 4 + 3] as number) >= OPAQUE) {
						ink[rowOffset + x] = 1;
					}
				}
			} else {
				for (let x = 0; x < width; x++) {
					const at = x * 4;
					if ((curr[at + 3] as number) < OPAQUE) {
						continue;
					}
					if (Math.abs(luminance(curr, at) - background) >= CONTRAST) {
						ink[rowOffset + x] = 1;
					}
				}
			}
		} else if (colorType === 2) {
			for (let x = 0; x < width; x++) {
				if (Math.abs(luminance(curr, x * 3) - background) >= CONTRAST) {
					ink[rowOffset + x] = 1;
				}
			}
		} else if (colorType === 4) {
			if (transparent) {
				for (let x = 0; x < width; x++) {
					if ((curr[x * 2 + 1] as number) >= OPAQUE) {
						ink[rowOffset + x] = 1;
					}
				}
			} else {
				for (let x = 0; x < width; x++) {
					const at = x * 2;
					if ((curr[at + 1] as number) < OPAQUE) {
						continue;
					}
					if (Math.abs((curr[at] as number) - background) >= CONTRAST) {
						ink[rowOffset + x] = 1;
					}
				}
			}
		} else {
			for (let x = 0; x < width; x++) {
				if (Math.abs((curr[x] as number) - background) >= CONTRAST) {
					ink[rowOffset + x] = 1;
				}
			}
		}

		const swap = prev;
		prev = curr;
		curr = swap;
	}
	return new InkMap(width, height, ink);
}

function bytesPerPixel(colorType: number | undefined): number {
	switch (colorType) {
		case 6:
			return 4;
		case 2:
			return 3;
		case 4:
			return 2;
		case 0:
			return 1;
		default:
			return 0;
	}
}

function paethPredictor(a: number, b: number, c: number): number {
	const p = a + b - c;
	const pa = p >= a ? p - a : a - p;
	const pb = p >= b ? p - b : b - p;
	const pc = p >= c ? p - c : c - p;
	if (pa <= pb && pa <= pc) {
		return a;
	}
	return pb <= pc ? b : c;
}

function runs(
	length: number,
	inkAt: (i: number) => boolean,
): Array<[number, number]> {
	const found: Array<[number, number]> = [];
	let start = -1;
	for (let i = 0; i <= length; i++) {
		const ink = i < length && inkAt(i);
		if (ink && start < 0) {
			start = i;
		} else if (!ink && start >= 0) {
			found.push([start, i]);
			start = -1;
		}
	}
	return found.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
}
