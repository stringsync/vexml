import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type InkMask, renderers } from '@vexml/renderer';
import { InkMap } from '../vex/ink-map';

const NOTE_XML = readFileSync(
	join(import.meta.dir, '__data__/note.musicxml'),
	'utf8',
);

/** A mask replay must land on the pixels the complete render actually drew. */
describe('element ink masks', () => {
	it.concurrent('vexml masks line up with a complete note render', async () => {
		const { image, result } = await renderers
			.vexml({ musicXML: NOTE_XML })
			.eval((context) => context.inkMasks());
		const difference = compare(result, InkMap.fromPng(image));
		expect(result.length).toBeGreaterThan(0);
		expect(difference.pixels).toBeGreaterThan(50);
		expect(difference.outside).toBe(0);
	}, 30000);
	it.concurrent('vexml masks separate accent, strong-accent and tenuto glyphs', async () => {
		const articulations = readFileSync(
			join(import.meta.dir, '__data__/engraving/articulation-marks.musicxml'),
			'utf8',
		);
		const { image, result } = await renderers
			.vexml({ musicXML: articulations })
			.eval((context) => context.inkMasks({ separateNoteDots: true }));
		const count = (kind: string) =>
			result.filter((mask) => mask.kind === kind).length;
		expect(count('strong-accent')).toBe(4);
		expect(count('accent')).toBe(10);
		expect(count('staccato-dot')).toBe(4);
		expect(count('tenuto')).toBe(8);
		const difference = compare(result, InkMap.fromPng(image));
		expect(difference.outside).toBe(0);
	}, 30000);
	it.concurrent('osmd masks line up with a complete note render', async () => {
		const { image, result } = await renderers
			.osmd({ musicXML: NOTE_XML })
			.eval((context) => context.inkMasks());
		const difference = compare(result, InkMap.fromPng(image));
		expect(result.length).toBeGreaterThan(0);
		expect(difference.pixels).toBeGreaterThan(50);
		expect(difference.outside).toBe(0);
	}, 30000);
	it.concurrent('alphatab masks line up with a complete note render', async () => {
		const { image, result } = await renderers
			.alphatab({ musicXML: NOTE_XML })
			.eval((context) => context.inkMasks());
		const difference = compare(result, InkMap.fromPng(image));
		expect(result.length).toBeGreaterThan(0);
		expect(difference.pixels).toBeGreaterThan(50);
		expect(difference.outside).toBe(0);
	}, 30000);
});

function compare(
	masks: InkMask[],
	ink: InkMap,
): { pixels: number; outside: number } {
	let pixels = 0,
		outside = 0;
	for (const mask of masks) {
		for (let i = 0; i < mask.runs.length; i += 2) {
			const start = mask.runs[i] ?? 0,
				end = start + (mask.runs[i + 1] ?? 0);
			for (let p = start; p < end; p++) {
				pixels++;
				if (
					!ink.isInk(
						mask.x + (p % mask.width),
						mask.y + Math.floor(p / mask.width),
					)
				) {
					outside++;
				}
			}
		}
	}
	return { pixels, outside };
}
