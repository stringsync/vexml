import { describe, expect, it } from 'bun:test';
import { type RenderContext, Stave, StaveNote } from 'vexflow/core';
import { CrispCurve } from './crisp-curve';

describe('CrispCurve weight', () => {
	it('keeps a steep curve as heavy as a level one when its weight is square', () => {
		const level = tipWidth({ dx: 100, dy: 0, squareWeight: true });
		expect(tipWidth({ dx: 20, dy: 100, squareWeight: true })).toBeCloseTo(
			level,
		);
		expect(tipWidth({ dx: 20, dy: -100, squareWeight: true })).toBeCloseTo(
			level,
		);
	});

	it('thins a steep curve when its weight is laid straight up and down', () => {
		expect(tipWidth({ dx: 20, dy: 100, squareWeight: false })).toBeLessThan(
			tipWidth({ dx: 100, dy: 0, squareWeight: false }) / 2,
		);
	});
});

/** How wide the painted curve's last end is, measured square to the line joining its ends. */
function tipWidth({
	dx,
	dy,
	squareWeight,
}: {
	dx: number;
	dy: number;
	squareWeight: boolean;
}): number {
	const note = new StaveNote({ keys: ['a/4'], duration: 'q' }).setStave(
		new Stave(0, 0, 200),
	);
	const cut: Array<{ x: number; y: number }> = [];
	const curve = new CrispCurve(note, note, { squareWeight });
	curve.setContext({
		beginPath: () => {},
		moveTo: () => {},
		bezierCurveTo: (...args: number[]) => {
			cut.push({ x: args[4] ?? 0, y: args[5] ?? 0 });
		},
		lineTo: (x: number, y: number) => {
			cut.push({ x, y });
		},
		closePath: () => {},
		fill: () => {},
	} as unknown as RenderContext);
	curve.renderCurve({
		firstX: 0,
		lastX: dx,
		firstY: 0,
		lastY: dy,
		direction: 1,
	});
	const [near = { x: 0, y: 0 }, far = { x: 0, y: 0 }] = cut;
	const cross = (far.x - near.x) * dy - (far.y - near.y) * dx;
	return Math.abs(cross) / Math.hypot(dx, dy);
}
