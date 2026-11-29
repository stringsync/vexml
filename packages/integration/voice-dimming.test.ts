import { describe, expect, it } from 'bun:test';
import type { VexmlContext } from '@vexml/renderer';
import { testing } from './setup';

interface VoiceDimReport {
	sameCanvasNodes: boolean;
	restoredIdentical: boolean;
	clefDarkUnfocused: boolean;
	clefDarkVoice1: boolean;
	clefDarkVoice2: boolean;
	v1DarkUnfocused: number;
	v2DarkUnfocused: number;
	v1DarkWhenV1: number;
	v2DarkWhenV1: number;
	v2GreyWhenV1: number;
	v1DarkWhenV2: number;
	v1GreyWhenV2: number;
	v2DarkWhenV2: number;
}

describe('paint-time voice dimming', () => {
	it.concurrent('dims inactive voice notation in place while keeping shared structural ink crisp', async () => {
		const { result } = await testing.eval(
			'lyrics_two_voices.musicxml',
			{ width: 640 },
			inspectVoiceDimming,
		);

		expect(result.sameCanvasNodes).toBe(true);
		expect(result.restoredIdentical).toBe(true);
		// Shared clef/barline/staff furniture stays crisp black under every voice focus.
		expect(result.clefDarkUnfocused).toBe(true);
		expect(result.clefDarkVoice1).toBe(true);
		expect(result.clefDarkVoice2).toBe(true);
		// Unfocused: both voices paint dark ink.
		expect(result.v1DarkUnfocused).toBeGreaterThan(20);
		expect(result.v2DarkUnfocused).toBeGreaterThan(20);
		// Voice 1 active: voice 1 stays dark; voice 2 turns grey (dark pixels drop, grey pixels rise).
		expect(result.v1DarkWhenV1).toBeGreaterThan(20);
		expect(result.v2DarkWhenV1).toBeLessThan(result.v2DarkUnfocused * 0.25);
		expect(result.v2GreyWhenV1).toBeGreaterThan(20);
		// Voice 2 active: voice 2 stays dark; voice 1 turns grey.
		expect(result.v2DarkWhenV2).toBeGreaterThan(20);
		expect(result.v1DarkWhenV2).toBeLessThan(result.v1DarkUnfocused * 0.25);
		expect(result.v1GreyWhenV2).toBeGreaterThan(20);
	});
});

// Runs in the page via toString(), so it stays self-contained.
function inspectVoiceDimming({
	score,
	container,
}: VexmlContext): VoiceDimReport {
	const base = container.querySelector('.vexml-canvas') as HTMLElement;
	const tileCanvases = () => Array.from(base.querySelectorAll('canvas'));
	const initialCanvases = tileCanvases();
	const tile = initialCanvases[0] as HTMLCanvasElement;
	const ctx = tile.getContext('2d') as CanvasRenderingContext2D;
	const dpr = tile.width / parseFloat(tile.style.width);
	const tileLeft = parseFloat(tile.style.left);
	const tileTop = parseFloat(tile.style.top);

	const snapshotTile = () =>
		new Uint8ClampedArray(ctx.getImageData(0, 0, tile.width, tile.height).data);

	const measure = score.getParts()[0]?.getMeasures()[0];
	const stave = measure?.getStaves()[0];
	const staffLines = stave ? stave.getLineYs() : [];
	const v1Notes =
		measure
			?.getVoices()
			.find((v) => v.getId() === '1')
			?.getNotes() ?? [];
	const v2Notes =
		measure
			?.getVoices()
			.find((v) => v.getId() === '2')
			?.getNotes() ?? [];

	const countInk = (
		rects: Array<{ x: number; y: number; w: number; h: number }>,
		skipStaffLines: boolean,
	) => {
		const data = ctx.getImageData(0, 0, tile.width, tile.height).data;
		let dark = 0;
		let grey = 0;
		for (const r of rects) {
			const x0 = Math.max(0, Math.floor((r.x - tileLeft) * dpr));
			const y0 = Math.max(0, Math.floor((r.y - tileTop) * dpr));
			const x1 = Math.min(tile.width, Math.ceil((r.x + r.w - tileLeft) * dpr));
			const y1 = Math.min(tile.height, Math.ceil((r.y + r.h - tileTop) * dpr));
			for (let py = y0; py < y1; py++) {
				if (skipStaffLines) {
					const scoreY = py / dpr + tileTop;
					if (staffLines.some((ly) => Math.abs(scoreY - ly) < 1.5)) {
						continue;
					}
				}
				for (let px = x0; px < x1; px++) {
					const i = (py * tile.width + px) * 4;
					const a = data[i + 3] ?? 0;
					if (a < 200) {
						continue;
					}
					const luma =
						0.299 * (data[i] ?? 0) +
						0.587 * (data[i + 1] ?? 0) +
						0.114 * (data[i + 2] ?? 0);
					if (luma < 60) {
						dark++;
					} else if (luma >= 120 && luma <= 220) {
						grey++;
					}
				}
			}
		}
		return { dark, grey };
	};

	const clefRect = stave
		? [
				{
					x: stave.getRect().x,
					y: (staffLines[0] ?? 0) - 10,
					w: Math.max(20, stave.getNoteStartX() - stave.getRect().x),
					h:
						(staffLines[staffLines.length - 1] ?? 40) -
						(staffLines[0] ?? 0) +
						20,
				},
			]
		: [];
	const v1Rects = v1Notes.map((n) => n.rect);
	const v2Rects = v2Notes.map((n) => n.rect);

	const initialBytes = snapshotTile();
	const clefUnfocused = countInk(clefRect, false);
	const v1Unfocused = countInk(v1Rects, true);
	const v2Unfocused = countInk(v2Rects, true);

	score.setVoiceFocus({ partId: 'P1', voiceId: '1' });
	const canvasesAfterV1 = tileCanvases();
	const clefV1 = countInk(clefRect, false);
	const v1WhenV1 = countInk(v1Rects, true);
	const v2WhenV1 = countInk(v2Rects, true);

	score.setVoiceFocus({ partId: 'P1', voiceId: '2' });
	const canvasesAfterV2 = tileCanvases();
	const clefV2 = countInk(clefRect, false);
	const v1WhenV2 = countInk(v1Rects, true);
	const v2WhenV2 = countInk(v2Rects, true);

	score.setVoiceFocus(null);
	const canvasesAfterClear = tileCanvases();
	const restoredBytes = snapshotTile();
	let restoredIdentical = initialBytes.length === restoredBytes.length;
	for (let i = 0; restoredIdentical && i < initialBytes.length; i++) {
		if (initialBytes[i] !== restoredBytes[i]) {
			restoredIdentical = false;
		}
	}

	const sameNodes = (a: HTMLCanvasElement[], b: HTMLCanvasElement[]) =>
		a.length === b.length && a.every((c, i) => c === b[i]);

	return {
		sameCanvasNodes:
			sameNodes(initialCanvases, canvasesAfterV1) &&
			sameNodes(initialCanvases, canvasesAfterV2) &&
			sameNodes(initialCanvases, canvasesAfterClear),
		restoredIdentical,
		clefDarkUnfocused: clefUnfocused.dark > 50,
		clefDarkVoice1: clefV1.dark > 50,
		clefDarkVoice2: clefV2.dark > 50,
		v1DarkUnfocused: v1Unfocused.dark,
		v2DarkUnfocused: v2Unfocused.dark,
		v1DarkWhenV1: v1WhenV1.dark,
		v2DarkWhenV1: v2WhenV1.dark,
		v2GreyWhenV1: v2WhenV1.grey,
		v1DarkWhenV2: v1WhenV2.dark,
		v1GreyWhenV2: v1WhenV2.grey,
		v2DarkWhenV2: v2WhenV2.dark,
	};
}
