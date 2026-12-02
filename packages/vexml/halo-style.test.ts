import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import {
	HALO_MARGIN,
	PILL_HALO_PAD_X,
	PILL_HALO_PAD_Y,
	SLUR_HALO_WIDTH,
	WEDGE_HALO_WIDTH,
} from './constants';
import type { Decoratable, HaloShape } from './decoration';
import { HaloStyle } from './halo-style';
import type { MarkingCurve, MarkingWedge } from './marking';
import { RecordingContext } from './recording-context';

function targetWith(rect: Rect, shape?: HaloShape): Decoratable {
	return {
		rect,
		getBoundingClientRect: () => new DOMRect(rect.x, rect.y, rect.w, rect.h),
		drawColor() {},
		...(shape ? { getHaloShape: () => shape } : {}),
	};
}

describe('HaloStyle', () => {
	const halo = new HaloStyle();

	it('draws a crisp circle for noteheads and default targets', () => {
		const target = targetWith(new Rect(100, 50, 10, 10));
		const bounds = halo.bounds(target);
		const expectedRadius = 5 + HALO_MARGIN;
		expect(bounds).toEqual(
			new Rect(
				105 - expectedRadius,
				55 - expectedRadius,
				2 * expectedRadius,
				2 * expectedRadius,
			),
		);

		const ctx = new RecordingContext();
		halo.draw(ctx.ctx, target, '#155dfc');
		halo.drawOutline(ctx.ctx, target, '#155dfc');
		expect(ctx.ops).toEqual(['fill:arc:#155dfc', 'stroke:arc:#155dfc']);
	});

	it('draws a compact rounded pill for rests, wide tab frets, and box markings without inflating the short axis', () => {
		const tallRest = targetWith(new Rect(100, 50, 10, 28), {
			kind: 'pill',
			padX: PILL_HALO_PAD_X,
			padY: PILL_HALO_PAD_Y,
			radius: 8,
		});
		const bounds = halo.bounds(tallRest);
		expect(bounds).toEqual(new Rect(95, 46, 20, 36));
		// Much tighter horizontally than the old 44x44 single-circle halo.
		expect(bounds.w).toBeLessThan(bounds.h);

		const ctx = new RecordingContext();
		halo.draw(ctx.ctx, tallRest, '#155dfc');
		halo.drawOutline(ctx.ctx, tallRest, '#155dfc');
		expect(ctx.ops).toEqual([
			'fill:roundRect:#155dfc',
			'stroke:roundRect:#155dfc',
		]);
	});

	it('draws a stroked Bezier curve halo for slurs with bounds enclosing the full stroke', () => {
		const curve: MarkingCurve = {
			p0: { x: 100, y: 60 },
			cp1: { x: 130, y: 36 },
			cp2: { x: 170, y: 36 },
			p1: { x: 200, y: 60 },
			thickness: 2.2,
			dash: null,
		};
		const slur = targetWith(new Rect(100, 42, 100, 18), {
			kind: 'curve',
			curve,
		});
		const bounds = halo.bounds(slur);
		expect(bounds.x).toBeLessThan(100 - SLUR_HALO_WIDTH / 2);
		expect(bounds.right).toBeGreaterThan(200 + SLUR_HALO_WIDTH / 2);

		const ctx = new RecordingContext();
		halo.draw(ctx.ctx, slur, '#155dfc');
		halo.drawOutline(ctx.ctx, slur, '#155dfc');
		expect(ctx.ops).toEqual(['stroke:bezier:#155dfc', 'stroke:bezier:#155dfc']);
	});

	it('draws a V-wedge stroke halo for hairpins with bounds enclosing both arms', () => {
		const wedge: MarkingWedge = {
			topStart: { x: 100, y: 80 },
			topEnd: { x: 180, y: 74 },
			bottomStart: { x: 100, y: 80 },
			bottomEnd: { x: 180, y: 86 },
		};
		const hairpin = targetWith(new Rect(100, 74, 80, 12), {
			kind: 'wedge',
			wedge,
		});
		const bounds = halo.bounds(hairpin);
		const pad = WEDGE_HALO_WIDTH / 2 + 1;
		expect(bounds).toEqual(
			new Rect(100 - pad, 74 - pad, 80 + 2 * pad, 12 + 2 * pad),
		);

		const ctx = new RecordingContext();
		halo.draw(ctx.ctx, hairpin, 'rgba(255, 61, 158, 0.14)');
		expect(ctx.ops).toEqual(['stroke:line:rgba(255, 61, 158, 0.14)']);
		expect(ctx.lineWidth).toBe(WEDGE_HALO_WIDTH);
		expect(ctx.lineCap).toBe('round');
		expect(ctx.lineJoin).toBe('round');
	});
});
