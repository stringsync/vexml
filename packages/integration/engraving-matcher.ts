import { expect } from 'bun:test';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import { Engraving, type EngravingCheck } from './engraving';
import {
	type EngravingMark,
	type EngravingMarksFile,
	formatSpaces,
	renderMarkedImage,
} from './engraving-marks';

const ROOT = path.resolve(import.meta.dir, '../..');

/** Where engraving checks write `.marks.json` and `.marked.png` beside `__screenshots__/`. */
export const MARKS_DIR = path.resolve(import.meta.dir, './__marks__');

/** Tags each measurement mark with whether its value matched `expected`. */
export function applyPassFlags(
	marks: EngravingMark[],
	actual: unknown,
	expected: unknown,
	overallPass: boolean,
): EngravingMark[] {
	const actualLeaves = collectLeaves(actual);
	const expectedLeaves = collectLeaves(expected);
	const measureCount = marks.filter((m) => m.role === 'measure').length;
	const perLeaf =
		measureCount > 0 &&
		measureCount === actualLeaves.length &&
		actualLeaves.length === expectedLeaves.length;

	let measureIndex = 0;
	return marks.map((mark) => {
		if (mark.role !== 'measure') {
			return { ...mark };
		}
		const idx = measureIndex++;
		if (mark.pass !== undefined) {
			return { ...mark };
		}
		if (!perLeaf) {
			return { ...mark, pass: overallPass };
		}
		const got = actualLeaves[idx];
		const want = expectedLeaves[idx];
		const pass = Bun.deepEquals(got, want);
		if (!pass && typeof want === 'number' && mark.note) {
			return {
				...mark,
				pass,
				note: `${mark.note} (expected ${formatSpaces(want)})`,
			};
		}
		return { ...mark, pass };
	});
}

/**
 * Writes `engraving_<rule>.marked.png` into `dir`, and writes `engraving_<rule>.marks.json`
 * only when missing or when `update` (`UPDATE_SCREENSHOTS=1`) is enabled so normal test runs
 * never dirty committed mark files.
 */
export function writeEngravingMarks(
	engraving: Engraving,
	marks: EngravingMark[],
	dir = MARKS_DIR,
	update = process.env.UPDATE_SCREENSHOTS === '1',
): { jsonPath: string; pngPath: string } | null {
	return writeMarksFiles(engraving, marks, { dir, update, writePng: true });
}

interface WriteMarksOptions {
	dir: string;
	update: boolean;
	writePng: boolean;
}

let atomicSeq = 0;
function writeFileAtomic(dest: string, data: Buffer | string): void {
	const tmp = `${dest}.${process.pid}.${++atomicSeq}.tmp`;
	writeFileSync(tmp, data);
	renameSync(tmp, dest);
}

function writeMarksFiles(
	engraving: Engraving,
	marks: EngravingMark[],
	opts: WriteMarksOptions,
): { jsonPath: string; pngPath: string } | null {
	if (!engraving.rule || !engraving.image) {
		return null;
	}
	const base = `engraving_${engraving.rule}`;
	const jsonPath = path.join(opts.dir, `${base}.marks.json`);
	const pngPath = path.join(opts.dir, `${base}.marked.png`);
	const needJson = opts.update || !existsSync(jsonPath);
	const needPng = opts.writePng || needJson;
	if (!needJson && !needPng) {
		return { jsonPath, pngPath };
	}
	mkdirSync(opts.dir, { recursive: true });
	if (needJson) {
		const decoded = PNG.sync.read(engraving.image);
		const payload: EngravingMarksFile = {
			screenshot: `${base}.png`,
			width: decoded.width,
			height: decoded.height,
			marks,
		};
		writeFileAtomic(jsonPath, `${JSON.stringify(payload, null, '\t')}\n`);
	}
	if (needPng) {
		writeFileAtomic(pngPath, renderMarkedImage(engraving.image, marks));
	}
	return { jsonPath, pngPath };
}

expect.extend({
	/** Asserts an engraving check's measured values and writes its marks and marked PNG. */
	toMatchMeasurements(received: unknown, expected: unknown) {
		if (!isEngravingCheck(received)) {
			return {
				pass: false,
				message: () =>
					'toMatchMeasurements expects a value returned by engraving.check(...)',
			};
		}
		const pass = Bun.deepEquals(received.value, expected);
		const marks = applyPassFlags(
			received.engraving.exportMarks(),
			received.value,
			expected,
			pass,
		);
		const written = writeMarksFiles(received.engraving, marks, {
			dir: MARKS_DIR,
			update: process.env.UPDATE_SCREENSHOTS === '1',
			writePng: !pass,
		});
		return {
			pass,
			message: () => {
				const hint = written
					? `\nMarked render: ${path.relative(ROOT, written.pngPath)}`
					: '';
				return `expected ${JSON.stringify(received.value)} to equal ${JSON.stringify(expected)}${hint}`;
			},
		};
	},
});

declare module 'bun:test' {
	interface Matchers {
		toMatchMeasurements(expected: unknown): void;
	}
}

function isEngravingCheck(value: unknown): value is EngravingCheck<unknown> {
	return (
		typeof value === 'object' &&
		value !== null &&
		'engraving' in value &&
		'value' in value &&
		(value as { engraving: unknown }).engraving instanceof Engraving
	);
}

function collectLeaves(value: unknown): unknown[] {
	if (Array.isArray(value)) {
		return value.flatMap(collectLeaves);
	}
	return [value];
}
