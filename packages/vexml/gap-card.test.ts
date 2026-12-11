import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import {
	estimateGapCardWidth,
	formatGapDuration,
	GAP_CARD_COMPACT_RADIUS,
	GAP_CARD_EDGE_INSET,
	GAP_CARD_MAX_AUTO_WIDTH,
	GAP_CARD_MID_INSET,
	GAP_CARD_MIN_WIDTH,
	GAP_CARD_RADIUS,
	GAP_CARD_TALL_MIN_WIDTH,
	GAP_HATCH_EDGE_RADIUS,
	GAP_PILL_RADIUS,
	gapCardBox,
	resolveGapOptions,
	resolveGapText,
	withColorAlpha,
	wrapGapLines,
} from './gap-card';
import { drawGapCard } from './gap-card-painter';
import { Gaps } from './gaps';
import type { MeasureInfo } from './sequence';
import { SequenceFactory } from './sequence-factory';

describe('gap-card', () => {
	it('formats gap durations as m:ss clock strings', () => {
		expect(formatGapDuration(0)).toBe('0:00');
		expect(formatGapDuration(4000)).toBe('0:04');
		expect(formatGapDuration(26000)).toBe('0:26');
		expect(formatGapDuration(65000)).toBe('1:05');
	});

	it('resolves default durations on unlabeled and named gaps, with opt-out for pause marks', () => {
		expect(resolveGapText({ durationMs: 4000 })).toEqual({
			label: null,
			sublabel: '0:04',
		});
		expect(
			resolveGapText({ durationMs: 18000, label: 'Chord breakdown' }),
		).toEqual({
			label: 'Chord breakdown',
			sublabel: '0:18',
		});
		expect(resolveGapText({ durationMs: 4000, showDuration: false })).toEqual({
			label: null,
			sublabel: null,
		});
		expect(
			resolveGapText({ durationMs: 4000, label: 'Talk', sublabel: '' }),
		).toEqual({
			label: 'Talk',
			sublabel: null,
		});
		expect(
			resolveGapText({ durationMs: 4000, label: 'Intro', sublabel: '4s' }),
		).toEqual({
			label: 'Intro',
			sublabel: '4s',
		});
		expect(resolveGapText({ durationMs: 26000, label: '0:26' })).toEqual({
			label: '0:26',
			sublabel: null,
		});
	});

	it('computes flush mid-score hatch geometry and rounded edge/card boxes', () => {
		const midHatch = gapCardBox(
			{ left: 100, right: 220, top: 20, bottom: 140 },
			'mid',
		);
		expect(midHatch.appearance).toBe('hatch');
		expect(midHatch.compact).toBe(false);
		expect(midHatch.radius).toBe(0);
		expect(midHatch.rect).toEqual(new Rect(100.5, 20, 119, 120));

		const trailingHatch = gapCardBox(
			{ left: 300, right: 380, top: 20, bottom: 140 },
			'trailing',
		);
		expect(trailingHatch.radius).toBe(GAP_HATCH_EDGE_RADIUS);
		expect(trailingHatch.rect.x).toBe(300 + GAP_CARD_EDGE_INSET);
		expect(trailingHatch.rect.w).toBe(80 - GAP_CARD_EDGE_INSET);

		const midCard = gapCardBox(
			{ left: 100, right: 220, top: 20, bottom: 140 },
			'mid',
			{ appearance: 'card' },
		);
		expect(midCard.radius).toBe(GAP_CARD_RADIUS);
		expect(midCard.rect).toEqual(
			new Rect(100 + GAP_CARD_MID_INSET, 23, 120 - GAP_CARD_MID_INSET * 2, 114),
		);

		const compact = gapCardBox(
			{ left: 0, right: 70, top: 20, bottom: 60 },
			'leading',
			{ appearance: 'card' },
		);
		expect(compact.compact).toBe(true);
		expect(compact.radius).toBe(GAP_CARD_COMPACT_RADIUS);
		expect(compact.rect).toEqual(new Rect(0, 21, 70, 38));
	});

	it('wraps multi-word gap labels up to maxLines and ellipsizes overflow', () => {
		const fixedMeasure = (s: string) => s.length * 7;
		expect(wrapGapLines('Chord breakdown', 80, 2, fixedMeasure)).toEqual([
			'Chord',
			'breakdown',
		]);
		expect(
			wrapGapLines('Explanation of the bridge modulation', 90, 2, fixedMeasure),
		).toEqual(['Explanation', 'of the brid…']);
		expect(wrapGapLines('Intro talk', 56, 1, fixedMeasure)).toEqual([
			'Intro t…',
		]);
	});

	it('floors narrow gaps at GAP_CARD_MIN_WIDTH and caps long wrapped labels', () => {
		expect(
			estimateGapCardWidth({ beforeMeasureIndex: 0, durationMs: 4000 }),
		).toBe(GAP_CARD_MIN_WIDTH);
		expect(
			estimateGapCardWidth(
				{ beforeMeasureIndex: 0, durationMs: 4000 },
				undefined,
				true,
			),
		).toBe(GAP_CARD_TALL_MIN_WIDTH);
		expect(
			estimateGapCardWidth(
				{ beforeMeasureIndex: 0, durationMs: 4000 },
				{ appearance: 'legacy' },
				true,
			),
		).toBe(0);
		expect(
			estimateGapCardWidth({
				beforeMeasureIndex: 0,
				durationMs: 12000,
				label: 'A very long spoken commentary explaining the chorus harmony',
			}),
		).toBeLessThanOrEqual(GAP_CARD_MAX_AUTO_WIDTH);
	});

	it('merges score-wide gapStyle defaults and supports hatch, veil, card, pill, and legacy geometry', () => {
		expect(resolveGapOptions({})).toEqual({
			appearance: 'hatch',
			showDuration: true,
			style: {},
		});
		expect(
			resolveGapOptions(
				{},
				{ appearance: 'pill', showDuration: false, fill: '#eee' },
			),
		).toEqual({
			appearance: 'pill',
			showDuration: false,
			style: { fill: '#eee' },
		});
		expect(resolveGapOptions({}, { appearance: 'legacy' }).showDuration).toBe(
			false,
		);
		expect(
			resolveGapOptions(
				{ style: { hatch: { spacing: 12, opacity: 0.2 } } },
				{ hatch: { pattern: 'cross', color: '#2563eb' }, staffOpacity: 0.4 },
			).style,
		).toEqual({
			hatch: {
				pattern: 'cross',
				color: '#2563eb',
				spacing: 12,
				opacity: 0.2,
			},
			staffOpacity: 0.4,
		});
		expect(
			resolveGapOptions(
				{ style: { hatch: false } },
				{ hatch: { pattern: 'cross' } },
			).style.hatch,
		).toBe(false);

		const pill = gapCardBox(
			{ left: 100, right: 220, top: 20, bottom: 180 },
			'mid',
			{ appearance: 'pill', hasLabel: true, hasSublabel: true },
		);
		expect(pill.radius).toBe(GAP_PILL_RADIUS);
		expect(pill.rect.h).toBe(56);
		expect(pill.rect.y).toBe(72);

		const legacy = gapCardBox(
			{ left: 0, right: 100, top: 20, bottom: 180 },
			'leading',
			{ appearance: 'legacy' },
		);
		expect(legacy.radius).toBe(0);
		expect(legacy.rect).toEqual(new Rect(0, 20, 100, 160));
	});

	it('derives alpha colors cleanly from hex and rgb strings', () => {
		expect(withColorAlpha('#2563eb', 0.14)).toBe('rgba(37, 99, 235, 0.14)');
		expect(withColorAlpha('rgb(0, 0, 0)', 0.5)).toBe('rgba(0, 0, 0, 0.5)');
	});

	it('reports CursorGap progress across a gap step and survives snapshot model round-trip', () => {
		const factory = new SequenceFactory({} as never, new Gaps([], {} as never));
		const measures: MeasureInfo[] = [
			{
				index: 0,
				beats: 1,
				tempoBpm: null,
				jumps: [],
				systemRect: new Rect(0, 20, 80, 120),
				gapMs: 4000,
			},
			{
				index: 1,
				beats: 4,
				tempoBpm: 120,
				jumps: [],
				systemRect: new Rect(90, 20, 200, 120),
			},
		];
		const seq = factory.createFromInput({ measures, notes: [] });
		expect(seq.gapAt(1000)).toEqual({
			measureIndex: 0,
			rect: new Rect(0, 20, 80, 120),
			radius: GAP_HATCH_EDGE_RADIUS,
			progress: 0.25,
		});
		expect(seq.gapAt(4500)).toBeNull();

		const restored = factory.restore(seq.model(new Map()), []);
		expect(restored.gapAt(2000)).toEqual({
			measureIndex: 0,
			rect: new Rect(0, 20, 80, 120),
			radius: GAP_HATCH_EDGE_RADIUS,
			progress: 0.5,
		});
		expect(restored.gapAt(4500)).toBeNull();
	});

	it('draws a solid hairline border on default hatch edge gaps without calling setLineDash', () => {
		const dashes: number[][] = [];
		const alphas: number[] = [];
		let strokes = 0;
		const noop = () => {};
		const context = {
			save: noop,
			restore: noop,
			beginPath: noop,
			closePath: noop,
			moveTo: noop,
			lineTo: noop,
			quadraticCurveTo: noop,
			stroke: () => {
				strokes += 1;
			},
			fill: noop,
			fillText: noop,
			setStrokeStyle: noop,
			setFillStyle: noop,
			setLineWidth: noop,
			setFont: noop,
			measureText: () => ({ width: 24 }),
		};
		const card = gapCardBox(
			{ left: 0, right: 80, top: 20, bottom: 140 },
			'leading',
		);
		drawGapCard({ beforeMeasureIndex: 0, durationMs: 3000 }, card, {
			context: context as never,
			setAlpha: (a) => alphas.push(a),
			setLineCap: noop,
			setLineJoin: noop,
			setLineDash: (segments) => dashes.push(segments),
			setComposite: noop,
			clip: noop,
			strokeText: noop,
			labelFont: 'sans-serif',
			textColor: '#18181b',
		});
		expect(dashes).toEqual([]);
		expect(strokes).toBeGreaterThanOrEqual(2);
		expect(alphas).toContain(0.16);
	});
});
