import { describe, expect, it } from 'bun:test';
import type { Measure } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { Element, type RenderContext, type Stave } from 'vexflow/core';
import { CollisionResolver } from './collision-resolver';
import {
	ENCLOSURE_PADDING,
	REHEARSAL_FONT_SIZE,
	REHEARSAL_PADDING,
	WORDS_FONT_SIZE,
} from './constants';
import { DirectionPlacer } from './direction-placer';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FormattedText } from './formatted-text';
import { GeometryCollector } from './geometry-collector';
import { ScoreReader, type TextFormat } from './score-reader';
import { SpillTracker } from './spill-tracker';

describe('FormattedText enclosed sizing', () => {
	it.each([
		['default size (control)', REHEARSAL_FONT_SIZE, 'A', REHEARSAL_PADDING],
		[
			'font-size 24 rehearsal',
			REHEARSAL_FONT_SIZE * 2.4,
			'BIG 24',
			REHEARSAL_PADDING,
		],
		[
			'font-size 30 rehearsal',
			REHEARSAL_FONT_SIZE * 3.0,
			'BIG 30',
			REHEARSAL_PADDING,
		],
		['font-size 28 words', WORDS_FONT_SIZE * 2.8, 'Solo', ENCLOSURE_PADDING],
		[
			'font-size 28 words with descender',
			WORDS_FONT_SIZE * 2.8,
			'Solo (p)',
			ENCLOSURE_PADDING,
		],
	])(
		'centers ink with even top and bottom padding in a rectangle for %s',
		(_label, sizePt, text, padding) => {
			withPtMetrics(() => {
				const { context, texts } = makeRecordingContext();
				const font = {
					family: 'Source Sans 3',
					size: sizePt,
					weight: 'bold',
					fontStyle: 'normal',
				};
				context.setFont(font.family, font.size, font.weight, font.fontStyle);
				const formatted = new FormattedText(context, text, {
					font,
					textHeight: sizePt,
					enclosure: 'rectangle',
					padding,
				});
				const placed = new Rect(10, 20, formatted.w, formatted.h);
				formatted.draw(placed);

				const drawn = texts[0];
				expect(drawn).toBeDefined();
				const { ascent, descent } = inkVerticalOf(sizePt, text);
				const inkTop = (drawn?.y ?? 0) - ascent;
				const inkBottom = (drawn?.y ?? 0) + descent;
				const topAir = inkTop - placed.y;
				const bottomAir = placed.bottom - inkBottom;

				expect(topAir).toBeCloseTo(bottomAir, 5);
				expect(topAir).toBeGreaterThanOrEqual(padding);
			});
		},
	);

	it.each([
		['default size (control)', REHEARSAL_FONT_SIZE, 'A'],
		['font-size 24', REHEARSAL_FONT_SIZE * 2.4, 'B'],
		['font-size 30', REHEARSAL_FONT_SIZE * 3.0, 'B'],
	])(
		'centers ink vertically in a circle enclosure for %s',
		(_label, sizePt, text) => {
			withPtMetrics(() => {
				const { context, texts } = makeRecordingContext();
				const font = {
					family: 'Source Sans 3',
					size: sizePt,
					weight: 'bold',
					fontStyle: 'normal',
				};
				context.setFont(font.family, font.size, font.weight, font.fontStyle);
				const formatted = new FormattedText(context, text, {
					font,
					textHeight: sizePt,
					enclosure: 'circle',
					padding: REHEARSAL_PADDING,
				});
				const placed = new Rect(10, 20, formatted.w, formatted.h);
				formatted.draw(placed);

				const drawn = texts[0];
				expect(drawn).toBeDefined();
				const { ascent, descent } = inkVerticalOf(sizePt, text);
				const inkTop = (drawn?.y ?? 0) - ascent;
				const inkBottom = (drawn?.y ?? 0) + descent;
				const topAir = inkTop - placed.y;
				const bottomAir = placed.bottom - inkBottom;

				expect(topAir).toBeCloseTo(bottomAir, 5);
				expect(topAir).toBeGreaterThanOrEqual(REHEARSAL_PADDING);
			});
		},
	);

	it('keeps the default-size rehearsal box height within 1px of its nominal size', () => {
		withPtMetrics(() => {
			const { context } = makeRecordingContext();
			const font = {
				family: 'Source Sans 3',
				size: REHEARSAL_FONT_SIZE,
				weight: 'bold',
				fontStyle: 'normal',
			};
			context.setFont(font.family, font.size, font.weight, font.fontStyle);
			const formatted = new FormattedText(context, 'A', {
				font,
				textHeight: REHEARSAL_FONT_SIZE,
				enclosure: 'rectangle',
				padding: REHEARSAL_PADDING,
			});
			const nominal = REHEARSAL_FONT_SIZE + 2 * REHEARSAL_PADDING;
			expect(formatted.h).toBe(nominal);
		});
	});

	it('centers multi-line enclosed text from first-line ascent to last-line descent', () => {
		withPtMetrics(() => {
			const { context, texts } = makeRecordingContext();
			const sizePt = WORDS_FONT_SIZE * 2.5;
			const font = {
				family: 'Source Sans 3',
				size: sizePt,
				weight: 'normal',
				fontStyle: 'normal',
			};
			context.setFont(font.family, font.size, font.weight, font.fontStyle);
			const formatted = new FormattedText(context, 'Line 1\nLine g', {
				font,
				textHeight: sizePt,
				enclosure: 'rectangle',
				padding: ENCLOSURE_PADDING,
			});
			const placed = new Rect(0, 0, formatted.w, formatted.h);
			formatted.draw(placed);

			expect(texts).toHaveLength(2);
			const first = texts[0];
			const last = texts[1];
			const { ascent } = inkVerticalOf(sizePt, 'Line 1');
			const { descent } = inkVerticalOf(sizePt, 'Line g');
			const topAir = (first?.y ?? 0) - ascent - placed.y;
			const bottomAir = placed.bottom - ((last?.y ?? 0) + descent);
			expect(topAir).toBeCloseTo(bottomAir, 5);
			expect(topAir).toBeGreaterThanOrEqual(ENCLOSURE_PADDING);
		});
	});

	it('centers large compound rehearsal marks inside their shared enclosure box', () => {
		withPtMetrics(() => {
			const { context, texts, strokePoints } = makeRecordingContext();
			const scale = 3.0;
			const sizePt = REHEARSAL_FONT_SIZE * scale;
			const sharedDirection = {} as never;
			const reader = Object.assign(new ScoreReader(new DynamicGlyphs()), {
				rehearsalsOf: () => [
					{
						text: '12',
						format: { ...PLAIN_FORMAT, scale },
						position: null,
						direction: sharedDirection,
					},
					{
						text: 'bis',
						format: { ...PLAIN_FORMAT, scale, italic: true },
						position: null,
						direction: sharedDirection,
					},
				],
				navigationsOf: () => [],
			});

			const placer = new DirectionPlacer(
				context,
				reader,
				new CollisionResolver(new Rect(0, 0, 2000, 2000), {}),
				new GeometryCollector(),
				new SpillTracker(),
				{
					rowOf: () => 0,
					recordAnnotationSpill: () => {},
					recordAnnotationDrop: () => {},
					dropLyricsBelow: () => {},
					growPageTop: () => {},
					growPageBottom: () => {},
				},
				{
					labelFont: 'Source Sans 3',
					notationFont: 'Bravura',
					notationColor: '#000',
					textColor: '#000',
					scratchViewport: new Rect(0, 0, 800, 600),
				},
			);
			const stave = {
				getX: () => 40,
				getWidth: () => 300,
				getNoteStartX: () => 60,
				getNoteEndX: () => 340,
				getYForLine: (line: number) => 100 + line * 10,
				getBottomLineY: () => 140,
				getSpacingBetweenLines: () => 10,
				getYForTopText: () => 80,
				getYForBottomText: () => 160,
				getModifiers: () => [],
			} as unknown as Stave;

			placer.placeColumn({
				measureIndex: 0,
				systemIndex: 0,
				isSystemStart: false,
				topStave: stave,
				measure: {} as Measure,
				repeatTimesLabel: null,
				fermatas: [],
				words: [],
				dynamics: [],
				symbols: [],
				pictograms: [],
				figuredBasses: [],
				harpPedals: [],
				harmonies: [],
				tempos: [],
				capos: [],
			});

			expect(texts.map((t) => t.text)).toEqual(['12', 'bis']);
			const boxTop = Math.min(...strokePoints.map((p) => p.y));
			const boxBottom = Math.max(...strokePoints.map((p) => p.y));
			const { ascent, descent } = inkVerticalOf(sizePt, '12');
			const baseline = texts[0]?.y ?? 0;

			const topAir = baseline - ascent - boxTop;
			const bottomAir = boxBottom - (baseline + descent);
			expect(topAir).toBeCloseTo(bottomAir, 5);
			expect(topAir).toBeGreaterThanOrEqual(REHEARSAL_PADDING);
		});
	});
});

const PT_TO_PX = 4 / 3;
const CAP_RATIO = 0.72;
const DESCENT_RATIO = 0.2;

type DrawnText = { text: string; x: number; y: number };
type StrokePoint = { x: number; y: number };

const PLAIN_FORMAT: TextFormat = {
	family: null,
	italic: null,
	bold: null,
	scale: 1,
	enclosure: null,
	underline: 0,
	rotation: 0,
	align: null,
	valign: null,
};

function withPtMetrics<T>(fn: () => T): T {
	const ctx = {
		font: '',
		measureText(text: string): TextMetrics {
			const pt = Number.parseFloat(
				/(\d+(?:\.\d+)?)pt/.exec(ctx.font)?.[1] ?? '10',
			);
			const px = pt * PT_TO_PX;
			const width = px * 0.6 * text.length;
			const descent = /[gjpqy]/.test(text) ? px * DESCENT_RATIO : 0;
			return {
				width,
				actualBoundingBoxLeft: 0,
				actualBoundingBoxRight: width,
				actualBoundingBoxAscent: px * CAP_RATIO,
				actualBoundingBoxDescent: descent,
			} as TextMetrics;
		},
	};
	Element.setTextMeasurementCanvas({
		getContext: () => ctx,
	} as unknown as HTMLCanvasElement);
	try {
		return fn();
	} finally {
		Element.setTextMeasurementCanvas(undefined as unknown as HTMLCanvasElement);
	}
}

function makeRecordingContext(): {
	context: RenderContext;
	texts: DrawnText[];
	strokePoints: StrokePoint[];
} {
	const texts: DrawnText[] = [];
	const strokePoints: StrokePoint[] = [];
	let currentFont = '';
	const context = {
		save: () => context,
		restore: () => context,
		openGroup: () => undefined,
		closeGroup: () => undefined,
		setFont: (
			family: string,
			size: number,
			weight = 'normal',
			style = 'normal',
		) => {
			currentFont = `${style} ${weight} ${size}pt ${family}`;
			return context;
		},
		setFillStyle: () => context,
		setStrokeStyle: () => context,
		setLineWidth: () => context,
		measureText: (text: string) => {
			const pt = Number.parseFloat(
				/(\d+(?:\.\d+)?)pt/.exec(currentFont)?.[1] ?? '10',
			);
			return { width: pt * PT_TO_PX * 0.6 * text.length };
		},
		fillText: (text: string, x: number, y: number) => {
			texts.push({ text, x, y });
			return context;
		},
		beginPath: () => context,
		moveTo: (x: number, y: number) => {
			strokePoints.push({ x, y });
			return context;
		},
		lineTo: (x: number, y: number) => {
			strokePoints.push({ x, y });
			return context;
		},
		bezierCurveTo: (
			_cp1x: number,
			_cp1y: number,
			_cp2x: number,
			_cp2y: number,
			x: number,
			y: number,
		) => {
			strokePoints.push({ x, y });
			return context;
		},
		closePath: () => context,
		stroke: () => context,
	} as unknown as RenderContext;
	return { context, texts, strokePoints };
}

function inkVerticalOf(
	sizePt: number,
	text: string,
): {
	ascent: number;
	descent: number;
} {
	const px = sizePt * PT_TO_PX;
	return {
		ascent: px * CAP_RATIO,
		descent: /[gjpqy]/.test(text) ? px * DESCENT_RATIO : 0,
	};
}
