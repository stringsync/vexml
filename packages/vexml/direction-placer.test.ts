import { describe, expect, it } from 'bun:test';
import type { Direction, Measure } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Barline,
	Element,
	type RenderContext,
	type Stave,
	StaveModifierPosition,
	StaveNote,
	TabNote,
	TickContext,
	TimeSignature,
} from 'vexflow/core';
import { openingRepeatLeftOffset } from './barline-widths';
import { CollisionResolver } from './collision-resolver';
import {
	DIRECTION_LINE_HOOK,
	DIRECTION_LINE_WORD_GAP,
	ENCLOSED_BASELINE,
	HARMONY_ACCIDENTAL_KERN,
	REHEARSAL_FONT_SIZE,
	REHEARSAL_PADDING,
	TEMPO_SCALE,
	TEMPO_WORD_METRONOME_GAP,
	TEMPO_WORDS_FONT_SIZE,
	WORDS_FONT_SIZE,
	WORDS_NOTE_CLEARANCE,
	WORDS_Y_OFFSET,
} from './constants';
import {
	type DirectionColumn,
	type DirectionLineTask,
	DirectionPlacer,
	type DirectionPlacerOptions,
} from './direction-placer';
import { DynamicGlyphs } from './dynamic-glyphs';
import { GeometryCollector } from './geometry-collector';
import {
	type DirectionLineSpan,
	ScoreReader,
	type TextFormat,
} from './score-reader';
import { SpillTracker } from './spill-tracker';

describe('DirectionPlacer', () => {
	// A text element that asks for no formatting of its own.
	const PLAIN: TextFormat = {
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

	// The staff-line and note-area geometry every side-text placement reads. One shape
	// serves notation and direction-line tests; the y anchors are round numbers so the
	// offset math stays legible in the expectations.
	const stave = (
		modifiers: Array<{
			position: StaveModifierPosition;
			category: string;
			x: number;
		}> = [],
	) =>
		({
			getX: () => 40,
			getWidth: () => 300,
			getYForLine: () => 100,
			getBottomLineY: () => 140,
			getNoteStartX: () => 60,
			getNoteEndX: () => 340,
			getSpacingBetweenLines: () => 10,
			getYForTopText: () => 80,
			getYForBottomText: () => 160,
			getModifiers: (position?: StaveModifierPosition, category?: string) =>
				modifiers
					.filter(
						(m) =>
							(position === undefined || m.position === position) &&
							(category === undefined || m.category === category),
					)
					.map((m) => ({
						getX: () => m.x,
						getCategory: () => m.category,
						getPosition: () => m.position,
					})),
		}) as unknown as Stave;

	// A centered note is a whole-measure rest, drawn mid-bar whatever its tick x.
	const note = (x: number, anchorStave: Stave, centered = false) =>
		({
			isCenterAligned: () => centered,
			getAbsoluteX: () => x,
			getGlyphWidth: () => 10,
			checkStave: () => anchorStave,
			getStave: () => anchorStave,
		}) as unknown as StaveNote;

	// A real tab note, laid out at `x` by a tick context: the placer centers text over a
	// tab anchor, and it tells one apart from a notation note by class.
	const tabNote = (x: number) => {
		const note = new TabNote({
			positions: [{ str: 2, fret: '5' }],
			duration: 'q',
		});
		const context = new TickContext();
		context.addTickable(note);
		context.setX(x);
		return note.setTickContext(context);
	};

	const column = (
		overrides: Partial<DirectionColumn> = {},
	): DirectionColumn => ({
		measureIndex: 0,
		systemIndex: 0,
		isSystemStart: false,
		topStave: undefined,
		measure: undefined,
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
		...overrides,
	});

	// A real reader with the case's canned answers layered over it. The placer calls reader
	// methods a given case says nothing about, so a bare object literal leaves holes.
	const makePlacer = (
		overrides: Partial<ScoreReader> = {},
		options: Pick<DirectionPlacerOptions, 'documentPositions'> = {},
	) => {
		const reader = Object.assign(
			new ScoreReader(new DynamicGlyphs()),
			overrides,
		);
		// Captures every typed string with the ink it was typed in, and every stroked
		// segment, so placements and direction-line paths are assertable.
		const texts: Array<{ text: string; x: number; y: number; fill: string }> =
			[];
		const fonts: Array<{
			text: string;
			family?: string;
			size?: number | string;
			weight?: string | number;
			style?: string;
		}> = [];
		const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> =
			[];
		let fill = '';
		let font: {
			family?: string;
			size?: number | string;
			weight?: string | number;
			style?: string;
		} = {};
		let pen = { x: 0, y: 0 };
		const context = {
			openGroup() {},
			closeGroup() {},
			save() {},
			restore() {},
			scale() {},
			setFont(
				family?: string,
				size?: number | string,
				weight?: string | number,
				style?: string,
			) {
				font = { family, size, weight, style };
			},
			setFillStyle(style: string) {
				fill = style;
			},
			setStrokeStyle() {},
			setLineWidth() {},
			setLineDash() {},
			beginPath() {},
			closePath() {},
			stroke() {},
			moveTo(x: number, y: number) {
				pen = { x, y };
			},
			lineTo(x: number, y: number) {
				segments.push({ x1: pen.x, y1: pen.y, x2: x, y2: y });
				pen = { x, y };
			},
			measureText(text: string) {
				return { width: text.length * 10 };
			},
			fillText(text: string, x: number, y: number) {
				texts.push({ text, x, y, fill });
				fonts.push({ text, ...font });
			},
		} as unknown as RenderContext;
		const spills: Rect[] = [];
		const drops: Rect[] = [];
		const lyricDrops: Array<{ system: number; stave: Stave; rect: Rect }> = [];
		const pageTops: number[] = [];
		const pageBottoms: number[] = [];
		const resolver = new CollisionResolver(new Rect(0, 0, 2000, 2000), {});
		const spill = new SpillTracker();
		const placer = new DirectionPlacer(
			context,
			reader,
			resolver,
			new GeometryCollector(),
			spill,
			{
				rowOf: () => 3,
				recordAnnotationSpill: (_stave, rect) => {
					spills.push(rect);
				},
				recordAnnotationDrop: (_stave, rect) => {
					drops.push(rect);
				},
				dropLyricsBelow: (system, stave, rect) => {
					lyricDrops.push({ system, stave, rect });
				},
				growPageTop: (top) => {
					pageTops.push(top);
				},
				growPageBottom: (bottom) => {
					pageBottoms.push(bottom);
				},
			},
			{
				labelFont: 'Arial',
				notationFont: 'Bravura',
				notationColor: '#000001',
				textColor: '#000002',
				scratchViewport: new Rect(0, 0, 2000, 2000),
				...options,
			},
		);
		return {
			placer,
			context,
			texts,
			fonts,
			segments,
			spills,
			drops,
			lyricDrops,
			pageTops,
			pageBottoms,
			resolver,
			spill,
		};
	};

	it('suppresses a sustained dynamic restated within the gap', () => {
		const { placer } = makePlacer();
		expect(placer.suppressesDynamic('0:1', 'p', 0)).toBe(false);
		expect(placer.suppressesDynamic('0:1', 'p', 1)).toBe(true);
	});

	it('prints a sustained dynamic restated beyond the gap', () => {
		const { placer } = makePlacer();
		expect(placer.suppressesDynamic('0:1', 'p', 0)).toBe(false);
		expect(placer.suppressesDynamic('0:1', 'p', 3)).toBe(false);
	});

	it('keeps an unbroken per-measure restatement chain suppressed end to end', () => {
		const { placer } = makePlacer();
		expect(placer.suppressesDynamic('0:1', 'f', 0)).toBe(false);
		expect(placer.suppressesDynamic('0:1', 'f', 1)).toBe(true);
		// The suppressed statement still stamped the run, so the next measure's copy
		// measures its distance from measure 1, not measure 0.
		expect(placer.suppressesDynamic('0:1', 'f', 2)).toBe(true);
	});

	it('always prints per-note accents, however often they repeat', () => {
		const { placer } = makePlacer();
		expect(placer.suppressesDynamic('0:1', 'sfz', 0)).toBe(false);
		expect(placer.suppressesDynamic('0:1', 'sfz', 0)).toBe(false);
	});

	it('tracks the sounding level per staff key', () => {
		const { placer } = makePlacer();
		expect(placer.suppressesDynamic('0:1', 'mp', 0)).toBe(false);
		expect(placer.suppressesDynamic('0:2', 'mp', 0)).toBe(false);
	});

	it('tracks above- and below-stave dynamics independently at the same onset', () => {
		const { placer } = makePlacer();
		expect(placer.suppressesDynamic('0:1:above', 'pp', 0)).toBe(false);
		expect(placer.suppressesDynamic('0:1:below', 'pp', 0)).toBe(false);
		expect(placer.suppressesDynamic('0:1:above', 'pp', 1)).toBe(true);
		expect(placer.suppressesDynamic('0:1:below', 'pp', 1)).toBe(true);
	});

	it('prints a repeated dynamic after resetDynamic clears the sounding level', () => {
		const { placer } = makePlacer();
		expect(placer.suppressesDynamic('0:1:below', 'p', 0)).toBe(false);
		placer.resetDynamic('0:1:below');
		expect(placer.suppressesDynamic('0:1:below', 'p', 1)).toBe(false);
	});

	it('left-anchors an above-stave directive at its note and reports the rise', () => {
		const { placer, texts, spills, pageTops, spill } = makePlacer();
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'rit.',
						anchor: note(200, stave()),
						placement: 'above',
					},
				],
			}),
		);
		// Baseline one words offset over the top line; the box is one font size tall.
		expect(texts).toEqual([{ text: 'rit.', x: 200, y: 86, fill: '#000002' }]);
		expect(spills[0]?.y).toBe(73);
		expect(pageTops).toEqual([73]);
		expect(spill.decorationTopOf(0)).toBe(73);
	});

	it('starts a directive over a whole-measure rest at the bar start, not the rest', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'Andantino',
						anchor: note(200, stave(), true),
						placement: 'above',
						opensBar: true,
					},
				],
			}),
		);
		// The stave's first note position (60), not the rest's x.
		expect(texts).toEqual([
			{ text: 'Andantino', x: 60, y: 86, fill: '#000002' },
		]);
	});

	it('keeps a directive later in a resting bar on the rest', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'D.S. al Coda',
						anchor: note(200, stave(), true),
						placement: 'above',
						opensBar: false,
					},
				],
			}),
		);
		expect(texts).toEqual([
			{ text: 'D.S. al Coda', x: 200, y: 86, fill: '#000002' },
		]);
	});

	it('ends a directive closing the bar at the right barline', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'D.S. al Coda',
						anchor: undefined,
						placement: 'above',
						closesBar: true,
					},
				],
			}),
		);
		// The barline is at 340 (stave x 40 + width 300) and the text is 120 wide.
		expect(texts).toEqual([
			{ text: 'D.S. al Coda', x: 220, y: 86, fill: '#000002' },
		]);
	});

	it('drops a below-placement directive under the stave without lifting the crop', () => {
		const { placer, texts, drops, spills, pageTops } = makePlacer();
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'dolce',
						anchor: note(200, stave()),
						placement: 'below',
					},
				],
			}),
		);
		expect(texts[0]?.y).toBe(140 + WORDS_Y_OFFSET + 13);
		expect(drops).toHaveLength(1);
		expect(spills).toHaveLength(0);
		expect(pageTops).toHaveLength(0);
	});

	it('centers tab-anchored text on its fret column', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'let.',
						anchor: tabNote(200),
						placement: 'above',
					},
				],
			}),
		);
		expect(texts[0]?.x).toBe(200 - 20);
	});

	it('keeps centered text right of the note area over a first-column anchor', () => {
		const { placer, texts } = makePlacer();
		// Centered on the very first fret column, the left half would reach back into the
		// clef/key area; the note-start x is the bound.
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'let.',
						anchor: tabNote(60),
						placement: 'above',
					},
				],
			}),
		);
		expect(texts[0]?.x).toBe(60);
	});

	it('lifts an above-stave directive clear of a note in its column', () => {
		const { placer, texts, pageTops, resolver } = makePlacer();
		resolver.add({ rect: new Rect(190, 60, 30, 30), kind: 'note' });
		placer.placeColumn(
			column({
				words: [
					{
						stave: stave(),
						text: 'rit.',
						anchor: note(200, stave()),
						placement: 'above',
					},
				],
			}),
		);
		// The baseline rises until the box bottom clears the notehead by the words gap.
		expect(texts[0]?.y).toBe(60 - WORDS_NOTE_CLEARANCE);
		expect(pageTops).toEqual([60 - WORDS_NOTE_CLEARANCE - 13]);
	});

	// A words direction the document puts 30 tenths over the top line: its baseline.
	const placedWords = (
		position: { x?: number | null; y: number | null; dx: number; dy: number },
		side: 'above' | 'below' | null = null,
		format?: TextFormat,
	) =>
		column({
			words: [
				{
					stave: stave(),
					text: 'rit.',
					anchor: note(200, stave()),
					placement: 'above',
					position: { ...position, side },
					format,
				},
			],
		});

	it('ignores a document position unless the layout follows the document', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(placedWords({ x: 85, y: 30, dx: 5, dy: 0 }));
		expect(texts[0]?.y).toBe(100 - WORDS_Y_OFFSET);
		expect(texts[0]?.x).toBe(200);
	});

	it("stands words on the document's default-y when following it", () => {
		const { placer, texts } = makePlacer({}, { documentPositions: 'follow' });
		placer.placeColumn(placedWords({ y: 30, dx: 0, dy: 0 }));
		expect(texts[0]?.y).toBe(70);
		expect(texts[0]?.x).toBe(200);
	});

	it.each([
		['follow', 'top', 43],
		['strict', 'top', 43],
		['follow', 'middle', 38],
		['strict', 'middle', 38],
		['follow', 'bottom', 33],
		['strict', 'bottom', 33],
		['follow', 'baseline', 35],
		['strict', 'baseline', 35],
	] as const)('aligns text ink in %s on its %s', (mode, valign, expected) => {
		const { placer, texts } = makePlacer({}, { documentPositions: mode });
		const task = placedWords({ y: 60, dx: 0, dy: 5 }, null, {
			...PLAIN,
			valign,
		});
		const canvas = {
			getContext: () => ({
				font: '',
				measureText: () => ({
					width: 20,
					actualBoundingBoxAscent: 8,
					actualBoundingBoxDescent: 2,
				}),
			}),
		};
		Element.setTextMeasurementCanvas(canvas as unknown as HTMLCanvasElement);
		try {
			placer.placeColumn(task);
		} finally {
			Element.setTextMeasurementCanvas(
				undefined as unknown as HTMLCanvasElement,
			);
		}
		expect(texts.map(({ y }) => y)).toEqual([expected]);
	});

	it.each([undefined, 'follow'] as const)(
		'keeps automatic valign under %s without default-y',
		(mode) => {
			const { placer, texts } = makePlacer({}, { documentPositions: mode });
			const task = placedWords({ y: mode ? null : 60, dx: 0, dy: 0 }, null, {
				...PLAIN,
				valign: 'top',
			});
			placer.placeColumn(task);
			expect(texts.map(({ y }) => y)).toEqual([100 - WORDS_Y_OFFSET]);
		},
	);

	it.each(['follow', 'strict'] as const)(
		'places default-x from the measure start in %s',
		(mode) => {
			const { placer, texts } = makePlacer({}, { documentPositions: mode });
			placer.placeColumn(placedWords({ x: 85, y: 30, dx: 5, dy: 0 }));
			expect(texts[0]?.x).toBe(130);
		},
	);

	it.each(['follow', 'strict'] as const)(
		'keeps a zero default-x at the barline in %s',
		(mode) => {
			const { placer, texts } = makePlacer({}, { documentPositions: mode });
			placer.placeColumn(placedWords({ x: 0, y: 30, dx: 0, dy: 0 }));
			expect(texts[0]?.x).toBe(40);
		},
	);

	it('lifts a followed position clear of a note, but keeps a strict one', () => {
		const follow = makePlacer({}, { documentPositions: 'follow' });
		follow.resolver.add({ rect: new Rect(190, 60, 30, 30), kind: 'note' });
		follow.placer.placeColumn(placedWords({ y: 30, dx: 0, dy: 0 }));
		expect(follow.texts[0]?.y).toBe(60 - WORDS_NOTE_CLEARANCE);

		const strict = makePlacer({}, { documentPositions: 'strict' });
		strict.resolver.add({ rect: new Rect(190, 60, 30, 30), kind: 'note' });
		strict.placer.placeColumn(placedWords({ y: 30, dx: 0, dy: 0 }));
		expect(strict.texts[0]?.y).toBe(70);
		// Pinned, it still stands in the way of what vexml places after it.
		expect(
			strict.resolver
				.query(new Rect(200, 65, 1, 1))
				.filter((c) => c.other.kind === 'tempo').length,
		).toBe(1);
	});

	it("moves vexml's own position by the relative offsets", () => {
		const { placer, texts } = makePlacer({}, { documentPositions: 'follow' });
		placer.placeColumn(placedWords({ y: null, dx: 5, dy: -8 }));
		expect(texts[0]?.y).toBe(100 - WORDS_Y_OFFSET + 8);
		expect(texts[0]?.x).toBe(205);
	});

	it('takes the side a default-y implies for a direction naming none', () => {
		const { placer, texts, drops } = makePlacer(
			{},
			{ documentPositions: 'follow' },
		);
		placer.placeColumn(placedWords({ y: -70, dx: 0, dy: 0 }, 'below'));
		// Standing text under the staff: its baseline is the box bottom, on the default-y.
		expect(texts[0]?.y).toBe(170);
		expect(drops.length).toBe(1);
	});

	it('engraves a SMuFL dynamic in the notation ink, centered on its note', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(
			column({
				dynamics: [
					{
						stave: stave(),
						text: 'p',
						glyph: true,
						anchor: note(200, stave()),
						placement: 'below',
					},
				],
			}),
		);
		const glyph = new DynamicGlyphs().spell('p');
		expect(texts).toEqual([
			{
				text: glyph,
				x: 200 - (glyph.length * 10) / 2,
				y: 140 + WORDS_Y_OFFSET + 24,
				fill: '#000001',
			},
		]);
	});

	it('moves a below dynamic beside a cross-staff stem instead of under it', () => {
		const { placer, texts, resolver } = makePlacer();
		resolver.add({ rect: new Rect(195, 140, 2, 100), kind: 'stem' });
		placer.placeColumn(
			column({
				dynamics: [
					{
						stave: stave(),
						text: 'p',
						glyph: true,
						anchor: note(200, stave()),
						placement: 'below',
					},
				],
			}),
		);
		expect(texts[0]?.x).toBe(197 + WORDS_NOTE_CLEARANCE);
		expect(texts[0]?.y).toBe(140 + WORDS_Y_OFFSET + 24);
	});

	it('stacks figured-bass rows downward off each other', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(
			column({
				figuredBasses: [
					{
						stave: stave(),
						figures: [
							{ text: '6', extend: null },
							{ text: '4', extend: null },
						],
						anchor: note(200, stave()),
					},
				],
			}),
		);
		// The first row hangs at the below-stave baseline; the second drop-clears it.
		expect(texts.map((t) => t.y)).toEqual([
			167,
			167 + WORDS_NOTE_CLEARANCE + 13,
		]);
		expect(texts.map((t) => t.x)).toEqual([195, 195]);
	});

	it('stacks figured-bass rows top-to-bottom when placed above the stave', () => {
		const { placer, texts, pageTops } = makePlacer();
		const s = stave();
		placer.placeColumn(
			column({
				figuredBasses: [
					{
						stave: s,
						placement: 'above',
						figures: [
							{ text: '6', extend: null },
							{ text: '4', extend: null },
						],
						anchor: note(200, s),
					},
				],
			}),
		);
		// Row 1 ('4') sits closest to the stave; row 0 ('6') lifts above it.
		const six = texts.find((t) => t.text === '6');
		const four = texts.find((t) => t.text === '4');
		expect(six).toBeDefined();
		expect(four).toBeDefined();
		expect(six?.y).toBeLessThan(four?.y ?? Number.NEGATIVE_INFINITY);
		expect(pageTops.length).toBeGreaterThan(0);
	});

	it('draws figured-bass start/stop extender lines and keeps sibling rows aligned', () => {
		const { placer, texts, segments } = makePlacer();
		const s = stave();
		const n1 = note(140, s);
		const n2 = note(240, s);
		placer.placeColumn(
			column({
				figuredBasses: [
					{
						stave: s,
						staffKey: '0:1',
						figures: [
							{ text: '6', extend: 'start' },
							{ text: '4', extend: null },
						],
						anchor: n1,
					},
					{
						stave: s,
						staffKey: '0:1',
						figures: [
							{ text: '', extend: 'stop' },
							{ text: '3', extend: null },
						],
						anchor: n2,
					},
				],
			}),
		);
		const four = texts.find((t) => t.text === '4');
		const three = texts.find((t) => t.text === '3');
		expect(four).toBeDefined();
		expect(three).toBeDefined();
		// '3' clears the row-0 extender band so it lands at the exact same baseline as '4'.
		expect(three?.y).toBe(four?.y);
		expect(segments.length).toBe(1);
		expect(segments[0]?.x1).toBeGreaterThan(140);
		expect(segments[0]?.x2).toBeGreaterThanOrEqual(240);
	});

	it('draws bare figured-bass extenders across the figure span and caps before the next stack', () => {
		const { placer, segments } = makePlacer();
		const s = stave();
		const n1 = note(140, s);
		const n2 = note(260, s);
		placer.placeColumn(
			column({
				figuredBasses: [
					{
						stave: s,
						staffKey: '0:1',
						figures: [{ text: '6', extend: 'bare' }],
						anchor: n1,
						extendEnd: { anchor: n2, beforeLead: true },
					},
					{
						stave: s,
						staffKey: '0:1',
						figures: [{ text: '5', extend: null }],
						anchor: n2,
					},
				],
			}),
		);
		expect(segments.length).toBe(1);
		expect(segments[0]?.x1).toBeGreaterThan(140);
		expect(segments[0]?.x2).toBeLessThan(260);
	});

	it('continues an open figured-bass extender across a system break to its stop', () => {
		const { placer, segments } = makePlacer();
		const s1 = stave();
		const s2 = stave();
		placer.placeColumn(
			column({
				systemIndex: 0,
				staveByStaffKey: new Map([['0:1', s1]]),
				figuredBasses: [
					{
						stave: s1,
						staffKey: '0:1',
						figures: [{ text: '6', extend: 'start' }],
						anchor: note(150, s1),
					},
				],
			}),
		);
		placer.finishSystem(0);
		expect(segments.length).toBe(1);
		expect(segments[0]?.x2).toBe(s1.getX() + s1.getWidth() - 4);

		placer.placeColumn(
			column({
				systemIndex: 1,
				staveByStaffKey: new Map([['0:1', s2]]),
				figuredBasses: [
					{
						stave: s2,
						staffKey: '0:1',
						figures: [{ text: '', extend: 'stop' }],
						anchor: note(180, s2),
					},
				],
			}),
		);
		expect(segments.length).toBe(2);
		expect(segments[1]?.x1).toBe(s2.getNoteStartX());
		expect(segments[1]?.x2).toBeGreaterThanOrEqual(180);
	});

	it('lines up stacked figured-bass numerals in one column with hanging prefixes and suffixes', () => {
		const { placer, texts } = makePlacer();
		const s = stave();
		placer.placeColumn(
			column({
				figuredBasses: [
					{
						stave: s,
						figures: [
							{ text: '♭6', lead: '♭', core: '6', extend: null },
							{ text: '4', extend: null },
						],
						anchor: note(62, s),
					},
					{
						stave: s,
						figures: [
							{ text: '6/', lead: '', core: '6', extend: null },
							{ text: '♯4', lead: '♯', core: '4', extend: null },
						],
						anchor: note(160, s),
					},
					{
						stave: s,
						placement: 'above',
						figures: [
							{ text: '(♭6)', lead: '(♭', core: '6', extend: null },
							{ text: '4', extend: null },
						],
						anchor: note(220, s),
					},
					{
						stave: s,
						figures: [{ text: '♯', extend: null }],
						anchor: note(280, s),
					},
				],
			}),
		);

		const flatSix = texts.find((t) => t.text === '♭6');
		const beatOneFour = texts.find((t) => t.text === '4' && t.x < 100);
		expect(flatSix).toBeDefined();
		expect(beatOneFour).toBeDefined();
		expect((flatSix?.x ?? 0) + 15).toBe(62);
		expect((beatOneFour?.x ?? 0) + 5).toBe(62);

		const sixSlash = texts.find((t) => t.text === '6/');
		const sharpFour = texts.find((t) => t.text === '♯4');
		expect(sixSlash).toBeDefined();
		expect(sharpFour).toBeDefined();
		expect((sixSlash?.x ?? 0) + 5).toBe(160);
		expect((sharpFour?.x ?? 0) + 15).toBe(160);

		const parenFlatSix = texts.find((t) => t.text === '(♭6)');
		const aboveFour = texts.find((t) => t.text === '4' && t.x > 180);
		expect(parenFlatSix).toBeDefined();
		expect(aboveFour).toBeDefined();
		expect((parenFlatSix?.x ?? 0) + 25).toBe(220);
		expect((aboveFour?.x ?? 0) + 5).toBe(220);
		expect(parenFlatSix?.y).toBeLessThan(aboveFour?.y ?? 0);

		const standaloneSharp = texts.find((t) => t.text === '♯');
		expect(standaloneSharp).toBeDefined();
		expect((standaloneSharp?.x ?? 0) + 5).toBe(280);
	});

	it('shifts a figured-bass stack together when a hanging prefix would hit a begin-repeat barline', () => {
		const { placer, texts } = makePlacer();
		const repeat = new Barline(Barline.type.REPEAT_BEGIN);
		repeat.setX(40);
		const s = {
			...stave(),
			getModifiers: (position?: StaveModifierPosition) =>
				position === StaveModifierPosition.BEGIN ? [repeat] : [],
		} as unknown as Stave;
		placer.placeColumn(
			column({
				figuredBasses: [
					{
						stave: s,
						figures: [
							{ text: '♭6', lead: '♭', core: '6', extend: null },
							{ text: '4', extend: null },
						],
						anchor: note(55, s),
					},
				],
			}),
		);

		const flatSix = texts.find((t) => t.text === '♭6');
		const four = texts.find((t) => t.text === '4');
		expect(flatSix).toBeDefined();
		expect(four).toBeDefined();
		const repeatRight = repeat.getX() + repeat.getWidth();
		expect(flatSix?.x).toBeGreaterThanOrEqual(repeatRight);
		expect((flatSix?.x ?? 0) + 15).toBe((four?.x ?? 0) + 5);
	});

	it('kerns a chord-symbol accidental tight against its root letter', () => {
		const { placer, texts, spills, pageTops } = makePlacer();
		placer.placeColumn(
			column({
				harmonies: [
					{
						staveNote: note(200, stave()),
						text: 'B♭',
						symbol: {
							text: 'B♭',
							head: 'B♭',
							stack: [],
							tail: '',
							hang: false,
						},
						frame: null,
						placement: 'above',
						source: {} as never,
					},
				],
			}),
		);
		// The flat pulls in by the kern instead of advancing a full glyph width.
		expect(texts.map((t) => t.x)).toEqual([
			200,
			200 + 10 - HARMONY_ACCIDENTAL_KERN,
		]);
		expect(texts.map((t) => t.y)).toEqual([86, 86]);
		expect(spills).toHaveLength(1);
		expect(pageTops).toEqual([73]);
	});

	it('centers segno and coda signs over the opening barline above the top stave', () => {
		const { placer, texts, spills, pageTops } = makePlacer({
			navigationsOf: () => [
				{ kind: 'segno', position: null },
				{ kind: 'coda', position: null },
			],
			rehearsalsOf: () => [],
		});
		placer.placeColumn(column({ topStave: stave(), measure: {} as Measure }));
		// Each single-character glyph measures 10px wide, so centering on stave.getX() = 40 puts x at 35.
		expect(texts.map((t) => ({ text: t.text, x: t.x, fill: t.fill }))).toEqual([
			{ text: '\uE047', x: 35, fill: '#000001' },
			{ text: '\uE048', x: 35, fill: '#000001' },
		]);
		expect(texts[0]?.y).toBe(100 - WORDS_Y_OFFSET);
		expect(spills).toHaveLength(2);
		expect(pageTops).toHaveLength(2);
	});

	it('boxes a rehearsal mark at the measure left edge over the top stave', () => {
		Element.setTextMeasurementCanvas(undefined as unknown as HTMLCanvasElement);
		const { placer, texts, spills, pageTops } = makePlacer({
			navigationsOf: () => [],
			rehearsalsOf: () => [{ text: 'A', format: PLAIN, position: null }],
		});
		placer.placeColumn(column({ topStave: stave(), measure: {} as Measure }));
		expect(texts).toEqual([
			{
				text: 'A',
				x: 40 + REHEARSAL_PADDING,
				y: expect.any(Number),
				fill: '#000002',
			},
		]);
		// Enclosed text stands a little up from its box's bottom, so it sits centered in it.
		expect(texts[0]?.y).toBeCloseTo(
			100 -
				8 -
				REHEARSAL_PADDING -
				REHEARSAL_FONT_SIZE * (1 - ENCLOSED_BASELINE),
		);
		expect(spills).toHaveLength(1);
		expect(pageTops).toHaveLength(1);
	});

	it('right-aligns the repeat-times label on the closing barline', () => {
		const { placer, texts } = makePlacer();
		placer.placeColumn(column({ topStave: stave(), repeatTimesLabel: '3x' }));
		expect(texts).toEqual([
			{ text: '3x', x: 340 - 20, y: 86, fill: '#000002' },
		]);
	});

	it('skips direction lines missing an endpoint or running backwards', () => {
		const { placer, segments, pageTops } = makePlacer();
		const span = {
			kind: 'bracket',
			above: true,
			dash: null,
			startEnd: 'none',
			stopEnd: 'none',
		} as unknown as DirectionLineSpan;
		const lines: DirectionLineTask[] = [
			{ span, start: undefined, stop: note(200, stave()) },
			// A span wrapping onto a later system runs right-to-left and is dropped.
			{ span, start: note(300, stave()), stop: note(100, stave()) },
		];
		placer.drawDirectionLines(lines);
		expect(segments).toHaveLength(0);
		expect(pageTops).toHaveLength(0);
	});

	it('hooks an above-stave bracket down toward the staff at both ends', () => {
		const { placer, segments, pageTops, pageBottoms } = makePlacer();
		const span = {
			kind: 'bracket',
			above: true,
			dash: null,
			startEnd: 'down',
			stopEnd: 'down',
		} as unknown as DirectionLineSpan;
		placer.drawDirectionLines([
			{ span, start: note(100, stave()), stop: note(200, stave()) },
		]);
		expect(segments).toEqual([
			{ x1: 100, y1: 80 + DIRECTION_LINE_HOOK, x2: 100, y2: 80 },
			{ x1: 100, y1: 80, x2: 210, y2: 80 },
			{ x1: 210, y1: 80, x2: 210, y2: 80 + DIRECTION_LINE_HOOK },
		]);
		expect(pageTops).toEqual([80 - DIRECTION_LINE_HOOK]);
		expect(pageBottoms).toEqual([80 + DIRECTION_LINE_HOOK]);
	});

	it('drops a below-stave bracket clear of words pushed onto its row', () => {
		const { placer, segments, resolver, drops, pageBottoms } = makePlacer();
		const anchorStave = stave();
		resolver.add({
			rect: new Rect(100, 150, 100, 20),
			kind: 'note',
		});
		placer.placeColumn(
			column({
				words: [
					{
						stave: anchorStave,
						text: 'cresc.',
						anchor: note(100, anchorStave),
						placement: 'below',
					},
				],
			}),
		);
		placer.drawDirectionLines([
			{
				span: {
					kind: 'bracket',
					above: false,
					dash: null,
					startEnd: 'none',
					stopEnd: 'none',
				} as unknown as DirectionLineSpan,
				start: note(100, anchorStave),
				stop: note(200, anchorStave),
			},
		]);
		const y = (drops[0]?.bottom ?? 0) + WORDS_NOTE_CLEARANCE;
		expect(segments).toEqual([{ x1: 100, y1: y, x2: 210, y2: y }]);
		expect(pageBottoms).toEqual([y + DIRECTION_LINE_HOOK]);
	});

	it('keeps below-stave dashes without a word outside lyrics on a further row', () => {
		const { placer, segments } = makePlacer();
		const anchorStave = stave();
		const lyric = new Rect(100, 180, 90, 20);
		placer.drawDirectionLines(
			[
				{
					span: {
						kind: 'dashes',
						above: false,
						dash: [5, 5],
						startEnd: 'none',
						stopEnd: 'none',
					} as unknown as DirectionLineSpan,
					start: note(100, anchorStave),
					stop: note(200, anchorStave),
				},
			],
			{ obstaclesOn: () => [{ rect: lyric, kind: 'lyric' }] },
		);
		expect(segments[0]?.y1).toBe(lyric.bottom + WORDS_NOTE_CLEARANCE);
	});

	it('drops a below-stave bracket and dashes clear of lyrics, including upward hooks', () => {
		const { placer, segments } = makePlacer();
		const anchorStave = stave();
		const lyric = new Rect(100, 145, 90, 20);
		placer.drawDirectionLines(
			[
				{
					span: {
						kind: 'dashes',
						above: false,
						dash: [5, 5],
						startEnd: 'none',
						stopEnd: 'none',
					} as unknown as DirectionLineSpan,
					start: note(100, anchorStave),
					stop: note(200, anchorStave),
				},
				{
					span: {
						kind: 'bracket',
						above: false,
						dash: null,
						startEnd: 'down',
						stopEnd: 'down',
					} as unknown as DirectionLineSpan,
					start: note(100, anchorStave),
					stop: note(200, anchorStave),
				},
			],
			{ obstaclesOn: () => [{ rect: lyric, kind: 'lyric' }] },
		);
		const dashY = lyric.bottom + WORDS_NOTE_CLEARANCE;
		const bracketY = lyric.bottom + WORDS_NOTE_CLEARANCE + DIRECTION_LINE_HOOK;
		expect(segments).toEqual([
			{ x1: 100, y1: dashY, x2: 210, y2: dashY },
			{ x1: 100, y1: bracketY - DIRECTION_LINE_HOOK, x2: 100, y2: bracketY },
			{ x1: 100, y1: bracketY, x2: 210, y2: bracketY },
			{ x1: 210, y1: bracketY, x2: 210, y2: bracketY - DIRECTION_LINE_HOOK },
		]);
	});

	it.each(['above', 'below'] as const)(
		'starts dashes after a leading word on its line (%s the stave)',
		(placement) => {
			const { placer, segments, spills, drops } = makePlacer();
			const anchorStave = stave();
			placer.placeColumn(
				column({
					words: [
						{
							stave: anchorStave,
							text: 'cresc.',
							anchor: note(100, anchorStave),
							placement,
						},
					],
				}),
			);
			placer.drawDirectionLines([
				{
					span: {
						kind: 'dashes',
						above: placement === 'above',
						dash: [5, 5],
						startEnd: 'none',
						stopEnd: 'none',
					} as unknown as DirectionLineSpan,
					start: note(100, anchorStave),
					stop: note(200, anchorStave),
				},
			]);
			const word = (placement === 'above' ? spills : drops)[0];
			expect(word).toBeDefined();
			const expectedX1 = (word?.right ?? 0) + DIRECTION_LINE_WORD_GAP;
			const expectedY = (word?.bottom ?? 0) - (word?.h ?? 0) * 0.28;
			expect(segments).toEqual([
				{ x1: expectedX1, y1: expectedY, x2: 210, y2: expectedY },
			]);
		},
	);

	it('starts a dashed hookless-start bracket inline after a leading word and keeps its end hook', () => {
		const { placer, segments, spills } = makePlacer();
		const anchorStave = stave();
		placer.placeColumn(
			column({
				words: [
					{
						stave: anchorStave,
						text: 'sul G',
						anchor: note(100, anchorStave),
						placement: 'above',
					},
				],
			}),
		);
		placer.drawDirectionLines([
			{
				span: {
					kind: 'bracket',
					above: true,
					dash: [5, 5],
					startEnd: 'none',
					stopEnd: 'down',
				} as unknown as DirectionLineSpan,
				start: note(100, anchorStave),
				stop: note(200, anchorStave),
			},
		]);
		const word = spills[0];
		expect(word).toBeDefined();
		const expectedX1 = (word?.right ?? 0) + DIRECTION_LINE_WORD_GAP;
		const expectedY = (word?.bottom ?? 0) - (word?.h ?? 0) * 0.28;
		expect(segments).toEqual([
			{ x1: expectedX1, y1: expectedY, x2: 210, y2: expectedY },
			{
				x1: 210,
				y1: expectedY,
				x2: 210,
				y2: expectedY + DIRECTION_LINE_HOOK,
			},
		]);
	});

	it('defaults tempo words to bold upright type larger than ordinary words, letting explicit attributes win', () => {
		const { placer, fonts } = makePlacer();
		const anchorStave = stave();
		placer.placeColumn(
			column({
				words: [
					{
						stave: anchorStave,
						text: 'Allegro',
						anchor: note(100, anchorStave),
						placement: 'above',
						tempo: true,
						format: PLAIN,
					},
					{
						stave: anchorStave,
						text: 'rubato',
						anchor: note(200, anchorStave),
						placement: 'above',
						tempo: true,
						explicitSize: true,
						format: { ...PLAIN, bold: false, italic: true, scale: 0.9 },
					},
				],
			}),
		);
		expect(fonts).toEqual([
			{
				text: 'Allegro',
				family: 'Arial',
				size: TEMPO_WORDS_FONT_SIZE,
				weight: 'bold',
				style: 'normal',
			},
			{
				text: 'rubato',
				family: 'Arial',
				size: WORDS_FONT_SIZE * 0.9,
				weight: 'normal',
				style: 'italic',
			},
		]);
	});

	it('records above-stave words on their stave for ottava clearance while leaving below words out', () => {
		const { placer } = makePlacer();
		const anchorStave = stave();
		const anchor = note(100, anchorStave);
		placer.placeColumn(
			column({
				words: [
					{
						stave: anchorStave,
						text: 'Allegro',
						anchor,
						placement: 'above',
						tempo: true,
						format: PLAIN,
					},
					{
						stave: anchorStave,
						text: 'espressivo',
						anchor,
						placement: 'below',
						format: PLAIN,
					},
				],
			}),
		);
		expect(placer.aboveAnnotationsOn(anchorStave)).toHaveLength(1);
	});

	it('aligns a bar-opening tempo word with a coinciding BEGIN time signature, ignoring END cautionary ones and mid-bar tempos', () => {
		const { placer, texts } = makePlacer();
		const opening = stave([
			{
				position: StaveModifierPosition.BEGIN,
				category: TimeSignature.CATEGORY,
				x: 92,
			},
		]);
		const cautionary = stave([
			{
				position: StaveModifierPosition.END,
				category: TimeSignature.CATEGORY,
				x: 310,
			},
		]);
		placer.placeColumn(
			column({
				words: [
					{
						stave: opening,
						text: 'Allegro',
						anchor: note(140, opening),
						placement: 'above',
						opensBar: true,
						tempo: true,
					},
					{
						stave: opening,
						text: 'Vivace',
						anchor: note(220, opening),
						placement: 'above',
						opensBar: false,
						tempo: true,
					},
					{
						stave: cautionary,
						text: 'Presto',
						anchor: note(140, cautionary),
						placement: 'above',
						opensBar: true,
						tempo: true,
					},
				],
			}),
		);
		expect(texts.map(({ text, x }) => ({ text, x }))).toEqual([
			{ text: 'Allegro', x: 92 },
			{ text: 'Vivace', x: 220 },
			{ text: 'Presto', x: 140 },
		]);
	});

	it('aligns a metronome mark with a coinciding BEGIN time signature, ignoring END cautionary ones', () => {
		const { placer, spills } = makePlacer();
		const noopContext = {
			save() {},
			restore() {},
			setFont() {},
			fillText() {},
		};
		const opening = Object.assign(
			stave([
				{
					position: StaveModifierPosition.BEGIN,
					category: TimeSignature.CATEGORY,
					x: 92,
				},
			]),
			{ getModifierXShift: () => 50, checkContext: () => noopContext },
		);
		const cautionary = Object.assign(
			stave([
				{
					position: StaveModifierPosition.END,
					category: TimeSignature.CATEGORY,
					x: 310,
				},
			]),
			{ getModifierXShift: () => 50, checkContext: () => noopContext },
		);
		placer.placeColumn(
			column({
				tempos: [
					{
						stave: opening,
						tempo: {
							duration: 'q',
							dots: 0,
							bpm: 96,
							duration2: null,
							dots2: 0,
							parenthesis: false,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
					{
						stave: cautionary,
						tempo: {
							duration: 'q',
							dots: 0,
							bpm: 96,
							duration2: null,
							dots2: 0,
							parenthesis: false,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
				],
			}),
		);
		expect(spills.map((s) => s.x)).toEqual([92, 40 + 50 + 10]);
	});

	it('aligns a bar-opening tempo word and metronome mark with a system-opening forward repeat sign, not a mid-system one', () => {
		const repeatModifier = (x: number) => {
			const barline = new Barline(Barline.type.REPEAT_BEGIN);
			barline.setPosition(StaveModifierPosition.BEGIN);
			barline.setX(x);
			return barline;
		};
		const noopContext = {
			save() {},
			restore() {},
			setFont() {},
			fillText() {},
		};
		const repeatStave = (x: number, withTimeSignature = false) => {
			const modifiers: Array<{
				getX: () => number;
				getCategory: () => string;
				getPosition: () => StaveModifierPosition;
			}> = [repeatModifier(x)];
			if (withTimeSignature) {
				modifiers.push({
					getX: () => 88,
					getCategory: () => TimeSignature.CATEGORY,
					getPosition: () => StaveModifierPosition.BEGIN,
				});
			}
			return Object.assign(stave(), {
				getModifierXShift: () => 50,
				checkContext: () => noopContext,
				getModifiers: (position?: StaveModifierPosition, category?: string) =>
					modifiers.filter(
						(m) =>
							(position === undefined || m.getPosition() === position) &&
							(category === undefined || m.getCategory() === category),
					),
			}) as unknown as Stave;
		};

		const { placer, texts, spills } = makePlacer();
		const systemStart = repeatStave(104);
		const midSystem = repeatStave(104);
		const withTime = repeatStave(104, true);

		// System-opening repeat sign: tempo word and metronome mark align with its heavy bar's left edge.
		placer.placeColumn(
			column({
				isSystemStart: true,
				words: [
					{
						stave: systemStart,
						text: 'Animando',
						anchor: note(140, systemStart),
						placement: 'above',
						opensBar: true,
						tempo: true,
					},
					{
						stave: withTime,
						text: 'Allegro',
						anchor: note(140, withTime),
						placement: 'above',
						opensBar: true,
						tempo: true,
					},
				],
				tempos: [
					{
						stave: systemStart,
						tempo: {
							duration: 'q',
							dots: 0,
							bpm: 120,
							duration2: null,
							dots2: 0,
							parenthesis: false,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
				],
			}),
		);

		// Mid-system repeat sign acts as a barline: tempo word and metronome mark keep their note anchor.
		placer.placeColumn(
			column({
				isSystemStart: false,
				words: [
					{
						stave: midSystem,
						text: 'Più mosso',
						anchor: note(140, midSystem),
						placement: 'above',
						opensBar: true,
						tempo: true,
					},
				],
				tempos: [
					{
						stave: midSystem,
						tempo: {
							duration: 'q',
							dots: 0,
							bpm: 132,
							duration2: null,
							dots2: 0,
							parenthesis: false,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
				],
			}),
		);

		const repeatLeft = 104 + openingRepeatLeftOffset();
		expect(texts.map(({ text, x }) => ({ text, x }))).toEqual([
			{ text: 'Animando', x: repeatLeft },
			{ text: 'Allegro', x: 88 },
			{ text: 'Più mosso', x: 140 },
		]);
		expect(spills.filter((_, i) => i === 2 || i === 4).map((s) => s.x)).toEqual(
			[repeatLeft, 40 + 50 + 10],
		);
	});

	it('places a metronome mark inline on the same baseline after a preceding tempo word in the same direction', () => {
		const { placer, spills } = makePlacer();
		const noopContext = {
			save() {},
			restore() {},
			setFont() {},
			fillText() {},
		};
		const s = Object.assign(stave(), {
			getModifierXShift: () => 50,
			checkContext: () => noopContext,
		});
		const sharedDirection = {} as Direction;
		placer.placeColumn(
			column({
				words: [
					{
						stave: s,
						text: 'Tempo I',
						anchor: note(100, s),
						placement: 'above',
						opensBar: true,
						tempo: true,
						tempoDirection: sharedDirection,
					},
				],
				tempos: [
					{
						stave: s,
						direction: sharedDirection,
						tempo: {
							duration: 'q',
							dots: 0,
							bpm: 72,
							duration2: null,
							dots2: 0,
							parenthesis: true,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
				],
			}),
		);
		const [wordSpill, tempoSpill] = spills;
		expect(wordSpill).toBeDefined();
		expect(tempoSpill).toBeDefined();
		expect(tempoSpill?.x).toBe(
			(wordSpill?.right ?? 0) + TEMPO_WORD_METRONOME_GAP,
		);
		// Without an obstacle under the metronome, its baseline stays at wordSpill.bottom
		// instead of stacking vertically above Tempo I.
		expect(tempoSpill?.bottom).toBeCloseTo(wordSpill?.bottom ?? 0, 5);
	});

	it('centres the equals sign of a mid-system tempo equation over the barline, leaving system-start equations aligned normally', () => {
		const drawnEquals: number[] = [];
		const recordingContext = {
			save() {},
			restore() {},
			scale() {},
			setFont() {},
			fillText(text: string, x: number) {
				if (text === '=') {
					drawnEquals.push(x);
				}
			},
		};
		const withTimeSig = Object.assign(
			stave([
				{
					position: StaveModifierPosition.BEGIN,
					category: TimeSignature.CATEGORY,
					x: 92,
				},
			]),
			{ getModifierXShift: () => 50, checkContext: () => recordingContext },
		);
		const eqWidth = new Element('StaveTempo').setText('=').getWidth();
		const { placer, spills } = makePlacer();
		// Mid-system beat-unit equation: "=" centred over stave.getX() (40), even with a time signature.
		placer.placeColumn(
			column({
				isSystemStart: false,
				tempos: [
					{
						stave: withTimeSig,
						tempo: {
							duration: 'half',
							dots: 0,
							bpm: 120,
							duration2: 'quarter',
							dots2: 0,
							parenthesis: false,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
				],
			}),
		);
		placer.placeColumn(
			column({
				isSystemStart: true,
				tempos: [
					{
						stave: withTimeSig,
						tempo: {
							duration: 'half',
							dots: 0,
							bpm: 120,
							duration2: 'quarter',
							dots2: 0,
							parenthesis: false,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
				],
			}),
		);
		// Mid-system equation sits straddling the barline at x = 40; system-start sits at x = 92.
		expect(spills[0]?.x).toBeLessThan(40);
		expect(spills[0]?.right).toBeGreaterThan(40);
		expect(spills[1]?.x).toBe(92);
		// The mid-system "=" centre in canvas coordinates lands on the barline at x = 40.
		expect(drawnEquals[0]).toBeDefined();
		expect(((drawnEquals[0] ?? 0) + eqWidth / 2) * TEMPO_SCALE).toBeCloseTo(
			40,
			5,
		);
	});

	it('places a below-stave dynamic above lyrics and asks the lyrics to drop below it', () => {
		const { placer, drops, lyricDrops, resolver } = makePlacer();
		const anchorStave = stave();
		// A lyric syllable already pinned below the stave in band 3.
		resolver.add({
			rect: new Rect(90, 150, 30, 11),
			kind: 'lyric',
			band: 3,
		});
		placer.placeColumn(
			column({
				dynamics: [
					{
						stave: anchorStave,
						text: 'p',
						glyph: true,
						anchor: note(100, anchorStave),
						placement: 'below',
					},
				],
			}),
		);
		// Dynamic sits at its natural below-stave offset instead of dropping below the lyric.
		expect(drops[0]?.y).toBe(140 + WORDS_Y_OFFSET);
		expect(lyricDrops).toHaveLength(1);
		expect(lyricDrops[0]?.stave).toBe(anchorStave);
		expect(lyricDrops[0]?.rect).toEqual(drops[0]);
	});

	it('stacks above-stave words above co-located above-stave dynamics while preserving word order', () => {
		const { placer, texts } = makePlacer();
		const anchorStave = stave();
		const beat1 = note(100, anchorStave);
		const beat3 = note(220, anchorStave);
		placer.placeColumn(
			column({
				words: [
					{
						stave: anchorStave,
						text: 'Lights dim.',
						anchor: beat1,
						placement: 'above',
					},
					{
						stave: anchorStave,
						text: 'Allegro molto',
						anchor: beat1,
						placement: 'above',
					},
					{
						stave: anchorStave,
						text: 'ANN (to Jack)',
						anchor: beat3,
						placement: 'above',
					},
				],
				dynamics: [
					{
						stave: anchorStave,
						text: 'pp',
						glyph: true,
						anchor: beat3,
						placement: 'above',
					},
				],
			}),
		);
		const byText = (t: string) => texts.find((entry) => entry.text === t);
		const pp = byText(new DynamicGlyphs().spell('pp'));
		const ann = byText('ANN (to Jack)');
		const lights = byText('Lights dim.');
		const allegro = byText('Allegro molto');
		expect(pp).toBeDefined();
		expect(ann).toBeDefined();
		expect(lights).toBeDefined();
		expect(allegro).toBeDefined();
		if (!pp || !ann || !lights || !allegro) {
			throw new Error('expected all directions to be drawn');
		}
		// Character text sits above pp (smaller y), while Allegro molto stacks above Lights dim.
		expect(ann.y).toBeLessThan(pp.y);
		expect(allegro.y).toBeLessThan(lights.y);
	});

	it('centers grand-staff harp pedal diagrams between staves and clears low upper notes', () => {
		const upper = stave();
		const lower = {
			...stave(),
			getYForLine: () => 200,
			getBottomLineY: () => 240,
		} as unknown as Stave;
		const anchor = note(120, upper);
		const glyphs = '\uE680\uE681\uE682\uE683\uE681\uE682\uE680\uE681';

		// Open gap: upper bottom line 140, lower top line 200 -> midpoint 170.
		const clean = makePlacer();
		clean.placer.placeColumn(
			column({
				harpPedals: [
					{
						stave: upper,
						lowerStave: lower,
						glyphs,
						anchor,
						placement: 'below',
					},
				],
			}),
		);
		expect(clean.drops).toHaveLength(1);
		const cleanBox = clean.drops[0];
		expect(cleanBox).toBeDefined();
		if (!cleanBox) {
			throw new Error('expected harp pedal drop rect');
		}
		expect(cleanBox.y).toBeGreaterThan(upper.getBottomLineY());
		expect(cleanBox.bottom).toBeLessThan(lower.getYForLine(0));
		expect(cleanBox.y + cleanBox.h / 2).toBeCloseTo(170, 1);

		// Low upper-stave note reaching down to y=170 pushes the diagram down and reports the drop.
		const crowded = makePlacer();
		crowded.resolver.add({
			rect: new Rect(100, 140, 40, 30),
			kind: 'note',
			band: 3,
		});
		crowded.placer.placeColumn(
			column({
				harpPedals: [
					{
						stave: upper,
						lowerStave: lower,
						glyphs,
						anchor,
						placement: 'below',
					},
				],
			}),
		);
		const crowdedBox = crowded.drops[0];
		expect(crowdedBox).toBeDefined();
		if (!crowdedBox) {
			throw new Error('expected crowded harp pedal drop rect');
		}
		expect(crowdedBox.y).toBeGreaterThanOrEqual(170 + WORDS_NOTE_CLEARANCE);
	});

	it('centers grand-staff harp damping signs between staves and anchors downbeat whole-rest damp after the barline', () => {
		const upper = stave();
		const lower = {
			...stave(),
			getYForLine: () => 200,
			getBottomLineY: () => 240,
		} as unknown as Stave;

		const midBar = makePlacer();
		midBar.placer.placeColumn(
			column({
				symbols: [
					{
						stave: upper,
						lowerStave: lower,
						glyph: '\uE639',
						anchor: note(160, upper),
						placement: 'below',
						opensBar: false,
					},
				],
			}),
		);
		const midBox = midBar.drops[0];
		expect(midBox).toBeDefined();
		if (!midBox) {
			throw new Error('expected damp-all drop rect');
		}
		expect(midBox.y).toBeGreaterThan(upper.getBottomLineY());
		expect(midBox.bottom).toBeLessThan(lower.getYForLine(0));
		expect(midBox.y + midBox.h / 2).toBeCloseTo(170, 1);

		// Downbeat <damp/> on a centered whole-measure rest (x=220) anchors at getNoteStartX() (60).
		const downbeat = makePlacer();
		downbeat.placer.placeColumn(
			column({
				symbols: [
					{
						stave: upper,
						lowerStave: lower,
						glyph: '\uE638',
						anchor: note(220, upper, true),
						placement: 'below',
						opensBar: true,
					},
				],
			}),
		);
		const downbeatBox = downbeat.drops[0];
		expect(downbeatBox).toBeDefined();
		if (!downbeatBox) {
			throw new Error('expected downbeat damp drop rect');
		}
		expect(downbeatBox.y).toBeGreaterThan(upper.getBottomLineY());
		expect(downbeatBox.bottom).toBeLessThan(lower.getYForLine(0));
		expect(downbeatBox.x).toBe(upper.getNoteStartX());
	});

	it('starts chord symbols over a centered whole-bar rest at getNoteStartX and interpolates sub-beats from there', () => {
		const s = stave();
		const wholeRest = note(200, s, true);
		const { placer, spills } = makePlacer();
		placer.placeColumn(
			column({
				harmonies: [
					{
						staveNote: wholeRest,
						stave: s,
						text: 'C',
						symbol: { text: 'C', head: 'C', stack: [], tail: '', hang: false },
						frame: null,
						placement: 'above',
						source: {} as never,
					},
					{
						staveNote: wholeRest,
						stave: s,
						subBeat: { fraction: 0.5 },
						text: 'G7',
						symbol: {
							text: 'G7',
							head: 'G7',
							stack: [],
							tail: '',
							hang: false,
						},
						frame: null,
						placement: 'above',
						source: {} as never,
					},
				],
			}),
		);
		expect(spills).toHaveLength(2);
		expect(spills[0]?.x).toBe(s.getNoteStartX());
		expect(spills[1]?.x).toBe((s.getNoteStartX() + s.getNoteEndX()) / 2);
	});

	it('places above-stave words below a volta obstacle and lifts rehearsal marks above both', () => {
		const top = stave();
		const { placer, resolver, texts } = makePlacer({
			navigationsOf: () => [],
			rehearsalsOf: () => [
				{
					text: 'A',
					format: {
						family: null,
						italic: null,
						bold: null,
						scale: 1,
						underline: 0,
						enclosure: 'square',
						align: null,
						valign: null,
						rotation: 0,
					},
					position: null,
				},
			],
		});
		const volta = new Rect(40, 66, 200, 20);
		resolver.add({ rect: volta, kind: 'volta', band: 0 });
		placer.placeColumn(
			column({
				topStave: top,
				measure: {} as Measure,
				words: [
					{
						stave: top,
						text: 'Più mosso',
						anchor: note(60, top),
						placement: 'above',
						opensBar: true,
						closesBar: false,
						directive: false,
						format: {
							family: null,
							italic: false,
							bold: true,
							scale: 1,
							underline: 0,
							enclosure: null,
							align: null,
							valign: null,
							rotation: 0,
						},
					},
				],
			}),
		);
		const tempoText = texts.find((t) => t.text === 'Più mosso');
		const rehearsalText = texts.find((t) => t.text === 'A');
		expect(tempoText).toBeDefined();
		expect(rehearsalText).toBeDefined();
		// Tempo words stay at their natural baseline below the volta rather than lifting above it.
		expect(tempoText?.y).toBe(100 - WORDS_Y_OFFSET);
		// Rehearsal mark lifts above the volta bracket.
		expect(rehearsalText?.y).toBeLessThan(volta.y);
		// Tempo words register as 'tempo' so observeVoltaLift raises the volta above them.
		expect(
			resolver
				.query(new Rect(65, 100 - WORDS_Y_OFFSET - 5, 1, 1))
				.some((c) => c.other.kind === 'tempo'),
		).toBe(true);
	});

	it('anchors a principal-voice stop hook at the notehead end and flips below the stave', () => {
		const s = stave();
		const scales: Array<[number, number]> = [];
		const { placer, texts, context } = makePlacer();
		(context as unknown as { context2D: unknown }).context2D = {
			save: () => {},
			restore: () => {},
			translate: () => {},
			rotate: () => {},
			scale: (x: number, y: number) => scales.push([x, y]),
		};
		const anchor = Object.create(StaveNote.prototype) as StaveNote;
		Object.assign(anchor, {
			isCenterAligned: () => false,
			getAbsoluteX: () => 200,
			getNoteHeadBeginX: () => 200,
			getNoteHeadEndX: () => 212,
			getGlyphWidth: () => 12,
			checkStave: () => s,
			getStave: () => s,
		});
		placer.placeColumn(
			column({
				symbols: [
					{
						stave: s,
						glyph: '\uE863',
						anchor,
						placement: 'above',
						anchorEnd: true,
						flipBelow: true,
					},
					{
						stave: s,
						glyph: '\uE863',
						anchor,
						placement: 'below',
						anchorEnd: true,
						flipBelow: true,
					},
				],
			}),
		);
		expect(texts).toHaveLength(2);
		expect(texts[0]?.x).toBe(212);
		expect(texts[1]?.x).toBe(212);
		expect(scales).toEqual([[1, -1]]);
	});

	it('lays out compound words + dynamics, words + words, and rehearsals inline on one baseline', () => {
		const s = stave();
		const dynDir = {} as Direction;
		const wordsDir = {} as Direction;
		const rehDir = {} as Direction;
		const { placer, texts } = makePlacer({
			navigationsOf: () => [],
			rehearsalsOf: () => [
				{ text: '12', direction: rehDir, format: PLAIN, position: null },
				{
					text: 'bis',
					direction: rehDir,
					format: { ...PLAIN, italic: true },
					position: null,
				},
			],
		});
		placer.placeColumn(
			column({
				topStave: s,
				measure: {} as Measure,
				dynamics: [
					{
						direction: dynDir,
						directionOrder: 1,
						stave: s,
						text: 'f',
						glyph: true,
						anchor: note(160, s),
						placement: 'above',
					},
				],
				words: [
					{
						direction: dynDir,
						dynamicDirection: dynDir,
						directionOrder: 0,
						stave: s,
						text: 'molto ',
						anchor: note(160, s),
						placement: 'above',
					},
					{
						direction: wordsDir,
						directionOrder: 0,
						stave: s,
						text: 'bold',
						anchor: note(220, s),
						placement: 'below',
						format: { ...PLAIN, bold: true },
					},
					{
						direction: wordsDir,
						directionOrder: 1,
						stave: s,
						text: 'italic',
						anchor: note(220, s),
						placement: 'below',
						format: { ...PLAIN, italic: true },
					},
				],
			}),
		);
		const molto = texts.find((t) => t.text === 'molto ');
		const f = texts.find((t) => t.text === '\uE522');
		const bold = texts.find((t) => t.text === 'bold');
		const italic = texts.find((t) => t.text === 'italic');
		const twelve = texts.find((t) => t.text === '12');
		const bis = texts.find((t) => t.text === 'bis');
		if (!molto || !f || !bold || !italic || !twelve || !bis) {
			throw new Error('expected all compound direction texts to be drawn');
		}
		expect(molto.y).toBeCloseTo(f.y);
		expect(molto.x).toBeLessThan(f.x);
		expect(bold.y).toBeCloseTo(italic.y);
		expect(italic.x).toBe(bold.x + 40);
		expect(twelve.y).toBeCloseTo(bis.y);
		expect(bis.x).toBe(twelve.x + 20);
	});

	it('lifts above-stave words to keep full clearance over a ledger-line note just under the default baseline', () => {
		const { placer, resolver, texts } = makePlacer();
		const s = stave();
		// Top staff line is y=100, default words baseline is 100 - WORDS_Y_OFFSET (86).
		// A note one ledger line above (y=90) stops 4px below the baseline, so it still
		// requires the full WORDS_NOTE_CLEARANCE lift instead of sitting right under the text.
		resolver.add({ rect: new Rect(155, 90, 10, 40), kind: 'note' });
		placer.placeColumn(
			column({
				topStave: s,
				words: [
					{
						stave: s,
						text: 'ritard.',
						anchor: note(160, s),
						placement: 'above',
						format: { ...PLAIN, italic: true },
					},
				],
			}),
		);
		const ritard = texts.find((t) => t.text === 'ritard.');
		expect(ritard?.y).toBe(90 - WORDS_NOTE_CLEARANCE);
	});

	it('anchors directive words at the BEGIN time signature without double-adding stave x, ignoring END cautionary ones', () => {
		const { placer, texts } = makePlacer();
		const margined = Object.assign(
			stave([
				{
					position: StaveModifierPosition.BEGIN,
					category: TimeSignature.CATEGORY,
					x: 152,
				},
			]),
			{ getX: () => 100, getNoteStartX: () => 176 },
		);
		const cautionaryOnly = stave([
			{
				position: StaveModifierPosition.END,
				category: TimeSignature.CATEGORY,
				x: 310,
			},
		]);
		const noTimeSig = stave();
		placer.placeColumn(
			column({
				words: [
					{
						stave: margined,
						text: 'Allegretto vivace',
						anchor: note(200, margined),
						placement: 'above',
						directive: true,
					},
					{
						stave: cautionaryOnly,
						text: 'Andante',
						anchor: note(140, cautionaryOnly),
						placement: 'above',
						directive: true,
					},
					{
						stave: noTimeSig,
						text: 'Largo',
						anchor: note(140, noTimeSig),
						placement: 'above',
						directive: true,
					},
				],
			}),
		);
		expect(texts.map(({ text, x }) => ({ text, x }))).toEqual([
			{ text: 'Allegretto vivace', x: 152 },
			{ text: 'Andante', x: 60 },
			{ text: 'Largo', x: 60 },
		]);
	});

	it('keeps a separate-direction metronome mark on the same line after a directive word on a margined stave with a wider key signature', () => {
		const { placer, spills, texts } = makePlacer();
		const noopContext = {
			save() {},
			restore() {},
			setFont() {},
			fillText() {},
		};
		const margined = Object.assign(
			stave([
				{
					position: StaveModifierPosition.BEGIN,
					category: TimeSignature.CATEGORY,
					x: 160,
				},
			]),
			{
				getX: () => 100,
				getWidth: () => 250,
				getNoteStartX: () => 185,
				getNoteEndX: () => 340,
				getModifierXShift: () => 85,
				checkContext: () => noopContext,
			},
		);
		const restAnchor = note(210, margined, true);
		placer.placeColumn(
			column({
				topStave: margined,
				words: [
					{
						stave: margined,
						text: 'Allegretto vivace',
						anchor: restAnchor,
						placement: 'above',
						directive: true,
					},
				],
				tempos: [
					{
						stave: margined,
						anchor: restAnchor,
						subBeat: { fraction: 1, nextAnchor: undefined },
						tempo: {
							duration: 'q',
							dots: 1,
							bpm: 126,
							duration2: null,
							dots2: 0,
							parenthesis: true,
							justify: null,
							position: null,
						},
						modulations: [],
						justify: null,
						position: null,
					},
				],
			}),
		);
		const word = texts.find((t) => t.text === 'Allegretto vivace');
		const wordSpill = spills[0];
		const metroSpill = spills[1];
		expect(word?.x).toBe(160);
		if (!wordSpill || !metroSpill) {
			throw new Error('expected both directive word and metronome spills');
		}
		// Metronome stays on the same horizontal band instead of lifting above the tempo text.
		expect(metroSpill.bottom).toBeGreaterThan(wordSpill.y);
		expect(metroSpill.x).toBeGreaterThanOrEqual(wordSpill.right);
	});
});
