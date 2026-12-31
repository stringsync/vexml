import { afterAll, expect } from 'bun:test';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import * as path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { ConsoleLogger, color } from 'core/log';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { layoutOf } from './testing';

// The screenshot half of the tests: a `toMatchScreenshot` matcher that pixel-diffs a PNG
// against its committed baseline in `__screenshots__/`, writes a side-by-side composite to
// `__diffs__/` on mismatch (and beside it a `.json` naming the test that asked and, for a
// Testing.render image, where its notation landed, which reviews read), regenerates baselines under UPDATE_SCREENSHOTS=1, and prints an
// added/updated/deleted report at the end of the run. Imported once by setup.ts (the
// preload), so its afterAll cleanups scope to the whole run.

const SCREENSHOTS_DIR = path.resolve(import.meta.dir, './__screenshots__');
const DIFF_DIR = path.resolve(import.meta.dir, './__diffs__');
const ROOT = path.resolve(import.meta.dir, '../..');
const UPDATE = process.env.UPDATE_SCREENSHOTS === '1';
const SHARD_STATE_PATH = process.env.VEX_TEST_SHARD_STATE;

const log = new ConsoleLogger();

let atomicSeq = 0;
function writeFileAtomic(dest: string, data: Buffer | string): void {
	const tmp = `${dest}.${process.pid}.${++atomicSeq}.tmp`;
	writeFileSync(tmp, data);
	renameSync(tmp, dest);
}

// Every diff written this run; stale ones are whatever's left over in DIFF_DIR.
const seenDiffs = new Set<string>();

// Every baseline touched this run; orphans are whatever's left over in SCREENSHOTS_DIR.
const seen = new Set<string>();

// Baseline changes this run, for the end-of-run report.
const added = new Set<string>();
const updated = new Set<string>();
const deleted = new Set<string>();

if (SHARD_STATE_PATH) {
	// Under sharded runs, each worker exports what it saw and lets the coordinator clean stale
	// diffs / orphaned baselines once across the merged union and print one report.
	afterAll(() => {
		mkdirSync(path.dirname(SHARD_STATE_PATH), { recursive: true });
		writeFileAtomic(
			SHARD_STATE_PATH,
			JSON.stringify({
				seen: [...seen],
				seenDiffs: [...seenDiffs],
				added: [...added],
				updated: [...updated],
			}),
		);
	});
} else {
	afterAll(() => {
		if (!existsSync(DIFF_DIR)) {
			return;
		}
		for (const f of readdirSync(DIFF_DIR)) {
			const png = f.replace(/\.json$/, '.png');
			if ((f.endsWith('.png') || f.endsWith('.json')) && !seenDiffs.has(png)) {
				rmSync(path.join(DIFF_DIR, f));
				if (f.endsWith('.png')) {
					log.info(`removed stale diff ${f}`);
				}
			}
		}
		// vex test bind-mounts this directory; removing the mount point fails with EBUSY.
	});

	if (process.env.CLEANUP_ORPHANED_SCREENSHOTS === '1') {
		afterAll(() => {
			if (existsSync(SCREENSHOTS_DIR)) {
				for (const f of readdirSync(SCREENSHOTS_DIR)) {
					if (f.endsWith('.png') && !seen.has(f)) {
						rmSync(path.join(SCREENSHOTS_DIR, f));
						deleted.add(f);
					}
				}
			}
		});
	}

	// Report registered last so it runs after the cleanup afterAll above.
	afterAll(() => {
		let first = true;
		const report = (
			icon: string,
			label: string,
			set: Set<string>,
			dir: string,
		) => {
			if (set.size === 0) {
				return;
			}
			if (!first) {
				log.info('');
			}
			first = false;
			log.info(`${icon} ${label} ${set.size} screenshot(s):`);
			for (const f of [...set].sort()) {
				log.info(`    ${path.relative(ROOT, path.join(dir, f))}`);
			}
		};
		log.info(color.bold('\nScreenshot report'));
		report(color.green('✓'), 'added', added, SCREENSHOTS_DIR);
		report(color.yellow('↻'), 'updated', updated, SCREENSHOTS_DIR);
		report(color.red('✗'), 'deleted', deleted, SCREENSHOTS_DIR);
		report(color.red('Δ'), 'diffed', seenDiffs, DIFF_DIR);
		if (added.size + updated.size + deleted.size === 0) {
			log.info(`${color.green('✓')} no screenshot changes`);
		}
	});
}

expect.extend({
	/** Diff a screenshot against its baseline; record when missing or UPDATE_SCREENSHOTS=1. */
	toMatchScreenshot(received: unknown, filename: string) {
		const buf = received as Buffer;
		seen.add(filename);
		const baseline = path.join(SCREENSHOTS_DIR, filename);

		if (UPDATE || !existsSync(baseline)) {
			if (!existsSync(baseline)) {
				added.add(filename);
			} else if (!buf.equals(readFileSync(baseline))) {
				updated.add(filename);
			}
			mkdirSync(SCREENSHOTS_DIR, { recursive: true });
			writeFileAtomic(baseline, buf);
			return { pass: true, message: () => `wrote baseline ${filename}` };
		}

		const baselineBytes = readFileSync(baseline);
		if (buf.equals(baselineBytes)) {
			return { pass: true, message: () => `${filename} matches baseline` };
		}

		const baselinePng = PNG.sync.read(baselineBytes);
		const gotPng = PNG.sync.read(buf);

		// A size mismatch is diffed on both images padded (transparent) to the larger size, so
		// it lands in __diffs__ like any other mismatch.
		const sizeMismatch =
			gotPng.width !== baselinePng.width ||
			gotPng.height !== baselinePng.height;
		const width = Math.max(baselinePng.width, gotPng.width);
		const height = Math.max(baselinePng.height, gotPng.height);
		const expected = sizeMismatch
			? pad(baselinePng, width, height)
			: baselinePng;
		const got = sizeMismatch ? pad(gotPng, width, height) : gotPng;

		const diff = new PNG({ width, height });
		const mismatch = pixelmatch(
			expected.data,
			got.data,
			diff.data,
			width,
			height,
			{ threshold: 0.01 },
		);

		if (mismatch > 0 || sizeMismatch) {
			seenDiffs.add(filename);
			mkdirSync(DIFF_DIR, { recursive: true });
			writeFileAtomic(
				path.join(DIFF_DIR, filename),
				composite(expected, diff, got, width, height),
			);
			writeFileAtomic(
				path.join(DIFF_DIR, filename.replace(/\.png$/, '.json')),
				JSON.stringify({
					...caller(),
					mismatch,
					width,
					height,
					layout: layoutOf(buf),
				}),
			);
			return {
				pass: false,
				message: () =>
					`${filename}: ${
						sizeMismatch
							? `size ${gotPng.width}x${gotPng.height} != baseline ${baselinePng.width}x${baselinePng.height}, ${mismatch} pixels differ`
							: `${mismatch} pixels differ`
					}. Read this image to inspect: ${path.relative(ROOT, path.join(DIFF_DIR, filename))} (3 panels left-to-right: old, diff, new)`,
			};
		}

		return { pass: true, message: () => `${filename} matches baseline` };
	},
});

declare module 'bun:test' {
	interface Matchers {
		toMatchScreenshot(filename: string): void;
	}
}

// The test file and line that called the matcher, from the stack: the first frame in a
// *.test.ts file. Null when none is found (a matcher called from a helper elsewhere).
function caller(): { test: string | null; line: number | null } {
	for (const frame of new Error().stack?.split('\n') ?? []) {
		const match = /([^/\s(]+\.test\.ts):(\d+)/.exec(frame);
		if (match) {
			return { test: match[1] ?? null, line: Number(match[2]) };
		}
	}
	return { test: null, line: null };
}

// [old][diff][new] side by side, each captioned, returned as a PNG buffer.
//
// Side by side, not stacked: 2D canvas surfaces cap out at 32767px on
// either axis, and baselines are tall and narrow. A whole score runs to ~12,000px tall but
// no baseline is wider than the 1598px of layout_panoramic. Stacking tripled the dimension
// that was already large and threw on the score cases; laying the panels out along the
// short axis triples ~1600px at worst. Aligning the panels horizontally also happens to be
// the easier read for a tall score, since the same system lands at the same y in all three.
function composite(
	expected: PNG,
	diff: PNG,
	got: PNG,
	w: number,
	h: number,
): Buffer {
	const header = 32;
	const canvas = createCanvas(w * 3, h + header);
	const ctx = canvas.getContext('2d');
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, w * 3, header);
	ctx.font = '24px sans-serif';
	const panels: [string, PNG][] = [
		['old', expected],
		['diff', diff],
		['new', got],
	];
	panels.forEach(([label, png], i) => {
		ctx.fillStyle = '#000';
		ctx.fillText(label, i * w + 4, 24);
		const img = ctx.createImageData(w, h);
		img.data.set(png.data);
		ctx.putImageData(img, i * w, header);
	});
	return canvas.toBuffer('image/png');
}

function pad(png: PNG, w: number, h: number): PNG {
	if (png.width === w && png.height === h) {
		return png;
	}
	const out = new PNG({ width: w, height: h });
	PNG.bitblt(png, out, 0, 0, png.width, png.height, 0, 0);
	return out;
}
