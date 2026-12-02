import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import { Affine } from './affine';
import type { PaintOp } from './paint-op';
import { PaintState } from './paint-state';
import { PaintTranslator } from './paint-translator';

describe('PaintTranslator', () => {
	const translator = new PaintTranslator();

	it('returns the exact same op array and references when dy is 0', () => {
		const op: PaintOp = {
			state: PaintState.INITIAL,
			path: null,
			call: { kind: 'fillRect', x: 10, y: 20, w: 30, h: 40 },
			bounds: new Rect(10, 20, 30, 40),
		};
		const ops = [op];
		expect(translator.translateOps(ops, 0)).toBe(ops);
	});

	it('shifts state matrices, path matrices, clips, and bounds while preserving shared PaintState identity', () => {
		const clipped = PaintState.INITIAL.withClip({
			path: [
				{
					kind: 'rect',
					args: [0, 0, 50, 50],
					matrix: Affine.translate(5, 10),
				},
			],
			matrix: Affine.translate(5, 10),
			fillRule: 'nonzero',
			rect: new Rect(5, 10, 50, 50),
		}).withMatrix(Affine.translate(2, 3));

		const ops: PaintOp[] = [
			{
				state: clipped,
				path: [
					{
						kind: 'moveTo',
						args: [1, 2],
						matrix: Affine.translate(2, 3),
					},
				],
				call: { kind: 'stroke' },
				bounds: new Rect(3, 5, 10, 10),
			},
			{
				state: clipped,
				path: null,
				call: { kind: 'fillText', text: 'a', x: 4, y: 8 },
				bounds: new Rect(6, 11, 8, 8),
			},
		];

		const shifted = translator.translateOps(ops, 25);
		expect(shifted).toHaveLength(2);
		expect(shifted[0]?.state).toBe(shifted[1]?.state as PaintState);
		expect(shifted[0]?.state.matrix.f).toBe(28);
		expect(shifted[0]?.state.matrix.e).toBe(2);
		expect(shifted[0]?.path?.[0]?.matrix.f).toBe(28);
		expect(shifted[0]?.bounds).toEqual(new Rect(3, 30, 10, 10));
		expect(shifted[1]?.bounds).toEqual(new Rect(6, 36, 8, 8));
		expect(shifted[0]?.state.clips[0]?.matrix.f).toBe(35);
		expect(shifted[0]?.state.clips[0]?.rect).toEqual(new Rect(5, 35, 50, 50));
		expect(shifted[0]?.state.clips[0]?.path).toEqual([
			{
				kind: 'rect',
				args: [0, 0, 50, 50],
				matrix: Affine.translate(5, 35),
			},
		]);
	});
});
