import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import type { RenderContext, Stave, StaveNote } from 'vexflow/core';
import { CollisionResolver } from './collision-resolver';
import { LYRIC_FONT_SIZE, LYRIC_LINE_HEIGHT } from './constants';
import { FakeLyricExtendMark } from './fake-lyric-extend-mark';
import { FakeLyricMark } from './fake-lyric-mark';
import { LyricPlacer, type LyricPlacerOptions } from './lyric-placer';
import type { VoiceTranslator } from './voice-translator';

describe('LyricPlacer', () => {
	// The stave every note sits on: only its identity is read, as the syllable's stave.
	const stave = {
		getYForLine: () => 100,
		getBottomLineY: () => 140,
	} as unknown as Stave;
	const note = (x: number, modifiers: unknown[]) =>
		({
			getAbsoluteX: () => x,
			getNoteHeadBeginX: () => x,
			getNoteHeadEndX: () => x + 12,
			getModifiers: () => modifiers,
			checkStave: () => stave,
		}) as unknown as StaveNote;

	const makePlacer = (opts: Partial<LyricPlacerOptions> = {}) => {
		// Captures each stroked segment so a melisma line's endpoints and color are assertable.
		const lines: Array<{ x1: number; x2: number; y: number }> = [];
		const strokes: Array<string | undefined> = [];
		let strokeStyle: string | undefined;
		let pen = { x: 0, y: 0 };
		const context = {
			save() {},
			restore() {},
			setStrokeStyle(style: string) {
				strokeStyle = style;
			},
			setFillStyle() {},
			setLineWidth() {},
			beginPath() {},
			stroke() {
				strokes.push(strokeStyle);
			},
			moveTo(x: number, y: number) {
				pen = { x, y };
			},
			lineTo(x: number, y: number) {
				lines.push({ x1: pen.x, x2: x, y });
			},
		} as unknown as RenderContext;
		const resolver = new CollisionResolver(new Rect(0, 0, 2000, 2000), {});
		const translator = {
			noteheadHalfWidth: () => 6,
		} as unknown as VoiceTranslator;
		const placer = new LyricPlacer(translator, context, resolver, {
			notationColor: '#123456',
			...opts,
		});
		const obstacles = () => resolver.query(new Rect(0, 0, 2000, 2000));
		return { placer, lines, strokes, obstacles };
	};

	it('follows document verse baselines and keeps relative offsets local', () => {
		const { placer, lines } = makePlacer({ documentPositions: 'follow' });
		const first = new FakeLyricMark(0, {
			extend: true,
			position: { y: -80, dx: 10, dy: 5, side: null },
		});
		const next = new FakeLyricMark(0, {});
		placer.pin([note(100, [first]), note(150, []), note(200, [next])], 0, 160);
		placer.drawSystemMelismas(0);
		expect(first.baselineY).toBe(175);
		expect(next.baselineY).toBe(180);
		expect(placer.pinnedSyllables()[0]?.left).toBe(106);
		expect(lines[0]?.y).toBe(175.5);
		// A later measure needs more clearance: the whole verse follows it down.
		placer.pin([note(300, [next])], 0, 220);
		expect(next.baselineY).toBe(220);
	});

	it('strict pins each verse exactly', () => {
		const { placer } = makePlacer({ documentPositions: 'strict' });
		const first = new FakeLyricMark(0, {
			position: { y: -60, dx: 0, dy: -5, side: null },
		});
		const second = new FakeLyricMark(1, {
			position: { y: -100, dx: 0, dy: 0, side: null },
		});
		placer.pin([note(100, [first, second])], 0, 220);
		expect([first.baselineY, second.baselineY]).toEqual([165, 200]);
	});

	it('ignore keeps automatic rows and ignores relative offsets', () => {
		const { placer } = makePlacer();
		const first = new FakeLyricMark(0, {
			position: { y: -60, dx: 10, dy: -5, side: null },
		});
		const second = new FakeLyricMark(1, {
			position: { y: -100, dx: 0, dy: 0, side: null },
		});
		placer.pin([note(100, [first, second])], 0, 220);
		expect([first.baselineY, second.baselineY]).toEqual([
			220,
			220 + LYRIC_LINE_HEIGHT,
		]);
		expect(placer.pinnedSyllables()[0]?.left).toBe(96);
	});

	it('carries a later measure baseline back without requesting endless redraws', () => {
		const first = makePlacer({ documentPositions: 'strict' }).placer;
		const explicit = new FakeLyricMark(0, {
			position: { y: -80, dx: 0, dy: 0, side: null },
		});
		first.pin([note(100, [explicit])], 0, 220);
		expect(first.stepped(0)).toBe(true);
		const next = makePlacer({
			documentPositions: 'strict',
			lyricDrops: first.observedDrops(),
		}).placer;
		const implicit = new FakeLyricMark(0, {});
		next.pin([note(100, [implicit])], 0, 220);
		next.pin([note(200, [explicit])], 0, 220);
		expect(implicit.baselineY).toBe(180);
		expect(next.stepped(0)).toBe(false);
	});

	it('keeps the worst drop per row and flags a step when columns disagree', () => {
		const { placer } = makePlacer();
		placer.recordDrop(0, 0, 20);
		placer.recordDrop(0, 0, 20);
		placer.recordDrop(1, 0, 5);
		expect(placer.stepped(0)).toBe(false);
		placer.recordDrop(0, 0, 12);
		expect(placer.stepped(0)).toBe(true);
		expect(placer.observedDrops().get('0:0')).toBe(20);
		expect(placer.observedDrops().get('1:0')).toBe(5);
	});

	it('asks for a deeper verse only when a bow hangs below the one drawn', () => {
		const { placer } = makePlacer();
		placer.recordDrop(0, 0, 20);
		placer.requestDrop(0, 0, 20);
		expect(placer.stepped(0)).toBe(false);
		placer.requestDrop(0, 0, 45);
		expect(placer.stepped(0)).toBe(true);
		expect(placer.observedDrops().get('0:0')).toBe(45);
	});

	it('lines a syllable up with its notehead per justify', () => {
		const { placer, obstacles } = makePlacer();
		placer.pin(
			[
				note(100, [new FakeLyricMark(0, { width: 20, justify: 'left' })]),
				note(200, [new FakeLyricMark(0, { width: 20, justify: 'right' })]),
				note(300, [new FakeLyricMark(0, { width: 20 })]),
			],
			0,
			50,
		);
		expect(placer.pinnedSyllables().map((p) => p.left)).toEqual([
			100, 192, 296,
		]);
		expect(obstacles()).toHaveLength(3);
	});

	it('reads the previous pass drop for a system row, 0 when it reserved none', () => {
		const { placer } = makePlacer({ lyricDrops: new Map([['2:1', 14]]) });
		expect(placer.carriedDrop(2, 1)).toBe(14);
		expect(placer.carriedDrop(0, 1)).toBe(0);
	});

	it('pins each syllable one verse line below the baseline in the notation ink', () => {
		const { placer } = makePlacer();
		const v0 = new FakeLyricMark(0, {});
		const v1 = new FakeLyricMark(1, {});
		placer.pin([note(100, [v0, v1])], 3, 200);
		expect(v0.baselineY).toBe(200);
		expect(v1.baselineY).toBe(200 + LYRIC_LINE_HEIGHT);
		expect(v0.fillStyle).toBe('#123456');
		expect(v1.fillStyle).toBe('#123456');
	});

	it('registers each syllable as a lyric obstacle centered on its notehead', () => {
		const { placer, obstacles } = makePlacer();
		placer.pin([note(100, [new FakeLyricMark(0, { width: 20 })])], 3, 200);
		const [hit] = obstacles();
		expect(hit?.other).toMatchObject({ kind: 'lyric', band: 3 });
		// The notehead's center is half a notehead (6) right of its left edge.
		expect(hit?.other.rect).toMatchObject({
			x: 96,
			y: 200 - LYRIC_FONT_SIZE,
			w: 20,
			h: LYRIC_FONT_SIZE,
		});
	});

	it('keeps each pinned syllable with its stave, row, span and verse', () => {
		const { placer } = makePlacer();
		placer.pin(
			[
				note(100, [
					new FakeLyricMark(0, { width: 20 }),
					new FakeLyricMark(1, { width: 30 }),
				]),
			],
			3,
			200,
		);
		expect(
			placer.pinnedSyllables().map(({ lyric, ...pinned }) => pinned),
		).toEqual([
			{
				stave,
				system: 0,
				row: 3,
				left: 96,
				width: 20,
				rect: new Rect(96, 200 - LYRIC_FONT_SIZE, 20, LYRIC_FONT_SIZE),
				verseIndex: 0,
				textSize: LYRIC_FONT_SIZE,
			},
			{
				stave,
				system: 0,
				row: 3,
				left: 91,
				width: 30,
				rect: new Rect(
					91,
					200 + LYRIC_LINE_HEIGHT - LYRIC_FONT_SIZE,
					30,
					LYRIC_FONT_SIZE,
				),
				verseIndex: 1,
				textSize: LYRIC_FONT_SIZE,
			},
		]);
	});

	it('hangs a row at the worst drop seen this pass or carried from the last', () => {
		const { placer } = makePlacer({ lyricDrops: new Map([['0:1', 25]]) });
		placer.recordDrop(0, 1, 21);
		placer.recordDrop(0, 1, 31);
		placer.recordDrop(1, 1, 18);
		expect(placer.rowDrop(0, 1)).toBe(31);
		expect(placer.rowDrop(1, 1)).toBe(18);
		expect(placer.rowDrop(2, 1)).toBe(0);
	});

	it('ignores notes whose modifiers carry no lyrics', () => {
		const { placer, obstacles } = makePlacer();
		placer.pin(
			[
				note(100, [{ verseIndex: 0, textSize: LYRIC_FONT_SIZE }]),
				note(140, []),
			],
			0,
			200,
		);
		expect(obstacles()).toHaveLength(0);
	});

	const rest = (x: number, ticks: number) =>
		({
			getAbsoluteX: () => x,
			getNoteHeadBeginX: () => x,
			getNoteHeadEndX: () => x + 12,
			getModifiers: () => [],
			checkStave: () => stave,
			isRest: () => true,
			getTicks: () => ({ value: () => ticks }),
		}) as unknown as StaveNote;

	it('spreads hyphens across a gap wider than the hyphen distance', () => {
		const { placer } = makePlacer({ hyphenDistance: 30 });
		const al = new FakeLyricMark(0, { hyphenated: true });
		const near = new FakeLyricMark(0, { hyphenated: true, continues: true });
		placer.pin(
			[
				note(100, [al]),
				note(200, [near]),
				note(220, [new FakeLyricMark(0, { continues: true })]),
			],
			0,
			50,
		);
		placer.drawSystemHyphens(0);
		// From al's right ink (116 - 3) to near's left ink (196 + 3): 86px holds two
		// hyphens spaced evenly; near to the final syllable (133 to 216 -> 6px) gets one centred.
		expect(al.hyphens.map(Math.round)).toEqual([142, 170]);
		expect(near.hyphens.map(Math.round)).toEqual([216]);
	});

	it('centres a single hyphen between syllables without a hyphen distance', () => {
		const { placer } = makePlacer();
		const wa = new FakeLyricMark(0, { hyphenated: true });
		const ter = new FakeLyricMark(0, { continues: true });
		placer.pin([note(100, [wa]), rest(150, 2048), note(200, [ter])], 0, 50);
		placer.drawSystemHyphens(0);
		// Midpoint of (113, 199) is 156: one centred hyphen across the short eighth rest.
		expect(wa.hyphens.map(Math.round)).toEqual([156]);
		expect(ter.hyphens).toEqual([]);
	});

	it('spaces hyphens at regular default intervals across wide melismas and avoids intervening noteheads', () => {
		const { placer } = makePlacer();
		const re = new FakeLyricMark(0, { hyphenated: true });
		const joice = new FakeLyricMark(0, { continues: true });
		// Gap from 113 to 699 (586px) gets 5 hyphens (~98px step); place an intervening notehead
		// squarely on the ideal position of the second hyphen (~308) to verify it nudges clear.
		const intervening = [
			note(200, []),
			note(302, []),
			note(420, []),
			note(540, []),
		];
		placer.pin([note(100, [re]), ...intervening, note(700, [joice])], 0, 50);
		placer.drawSystemHyphens(0);
		expect(re.hyphens.length).toBe(5);
		const overlapping = re.hyphens.filter((x) =>
			intervening.some(
				(nh) => x > nh.getNoteHeadBeginX() - 4 && x < nh.getNoteHeadEndX() + 4,
			),
		);
		expect(overlapping).toEqual([]);
		// Hyphens remain strictly increasing across the gap.
		expect(re.hyphens).toEqual([...re.hyphens].sort((a, b) => a - b));
		expect(new Set(re.hyphens).size).toBe(re.hyphens.length);
	});

	it('places hyphens before and after extended rests without filling the rest passage', () => {
		const { placer } = makePlacer();
		const ter = new FakeLyricMark(0, { hyphenated: true });
		const fall = new FakeLyricMark(0, { continues: true });
		// Two half rests (8192 ticks each) across measures on the same system.
		placer.pin([note(100, [ter]), rest(160, 8192)], 0, 50);
		placer.pin([rest(260, 8192), note(340, [fall])], 0, 50);
		placer.drawSystemHyphens(0);
		expect(ter.hyphens.map(Math.round)).toEqual([125]);
		expect(fall.hyphens.map(Math.round)).toEqual([327]);
	});

	it('places trailing and leading hyphens across a system break', () => {
		const { placer } = makePlacer();
		const wa = new FakeLyricMark(0, { hyphenated: true });
		const ter = new FakeLyricMark(0, { continues: true });
		placer.pin([note(100, [wa])], 0, 50, { system: 0 });
		placer.drawSystemHyphens(0);
		placer.pin([note(100, [ter])], 0, 50, { system: 1 });
		placer.drawSystemHyphens(1);
		expect(wa.hyphens).toHaveLength(1);
		expect(ter.hyphens).toHaveLength(1);
		expect(wa.hyphens[0]).toBeGreaterThan(113);
		expect(ter.hyphens[0]).toBeLessThan(99);
	});

	it('places a hyphen after a melisma extender instead of over it', () => {
		const { placer } = makePlacer();
		const ov = new FakeLyricMark(0, {
			extend: true,
			hyphenated: true,
			width: 30,
		});
		const er = new FakeLyricMark(0, { continues: true });
		placer.pin([note(100, [ov]), note(150, []), note(220, [er])], 0, 50);
		placer.drawSystemMelismas(0);
		placer.drawSystemHyphens(0);
		// Melisma ends at 156 (150 + 6); er starts at 219 (216 + 3); midpoint is 187.5.
		expect(ov.hyphens.map(Math.round)).toEqual([188]);
	});

	it('draws a melisma line up to the note before the next syllable in its verse', () => {
		const { placer, lines } = makePlacer();
		const notes = [
			note(100, [new FakeLyricMark(0, { extend: true, width: 30 })]),
			note(140, []),
			note(180, [new FakeLyricMark(0, {})]),
		];
		placer.pin(notes, 0, 50);
		placer.drawSystemMelismas(0);
		// From the end of the syllable's ink to half a notehead past the held
		// note (the one before the next syllable), on the verse's own crisped row.
		expect(lines).toEqual([{ x1: 118, x2: 146, y: 50.5 }]);
	});

	it('runs a melisma with no following syllable to the last note of the stave', () => {
		const { placer, lines } = makePlacer();
		const notes = [
			note(100, [new FakeLyricMark(0, { extend: true, width: 30 })]),
			note(180, []),
		];
		placer.pin(notes, 0, 50);
		placer.drawSystemMelismas(0);
		expect(lines).toEqual([{ x1: 118, x2: 186, y: 50.5 }]);
	});

	it('stops a bare melisma at the last pitched note before a rest', () => {
		const { placer, lines } = makePlacer();
		const notes = [
			note(100, [new FakeLyricMark(0, { extend: true, width: 30 })]),
			note(150, []),
			rest(200, 4096),
		];
		placer.pin(notes, 0, 50);
		placer.drawSystemMelismas(0);
		expect(lines).toEqual([{ x1: 118, x2: 156, y: 50.5 }]);
	});

	it('skips a bare melisma immediately followed by a rest', () => {
		const { placer, lines } = makePlacer();
		const notes = [
			note(100, [new FakeLyricMark(0, { extend: true, width: 30 })]),
			rest(150, 4096),
		];
		placer.pin(notes, 0, 50);
		placer.drawSystemMelismas(0);
		expect(lines).toHaveLength(0);
	});

	it('skips a melisma whose syllable already sits on the held note', () => {
		const { placer, lines } = makePlacer();
		placer.pin([note(100, [new FakeLyricMark(0, { extend: true })])], 0, 50);
		placer.drawSystemMelismas(0);
		expect(lines).toHaveLength(0);
	});

	it('extends a bare melisma across a barline to the note before the next syllable', () => {
		const { placer, lines } = makePlacer();
		const ja = new FakeLyricMark(0, { extend: true, width: 30 });
		const tra = new FakeLyricMark(0, {});
		placer.pin([note(100, [ja])], 0, 50, { system: 0 });
		placer.pin([note(220, []), note(300, [tra])], 0, 50, { system: 0 });
		placer.drawSystemMelismas(0, { isLastSystem: true });
		expect(lines).toEqual([{ x1: 118, x2: 226, y: 50.5 }]);
	});

	it('continues an explicit melisma extender across a barline to its stop notehead', () => {
		const { placer, lines } = makePlacer();
		const call = new FakeLyricMark(0, {
			extend: true,
			extendType: 'start',
			width: 30,
		});
		const stop = new FakeLyricExtendMark(0, 'stop');
		placer.pin([note(200, [call])], 0, 50, { system: 0 });
		placer.pin([note(320, [stop]), rest(420, 8192)], 0, 50, { system: 0 });
		placer.drawSystemMelismas(0, { isLastSystem: true });
		// Starts at call's right ink (200 + 6 + 15 - 3 = 218), stops at stop notehead (320 + 6 = 326).
		expect(lines).toEqual([{ x1: 218, x2: 326, y: 50.5 }]);
	});

	it('stops an explicit extender at the system-end barline before cautionary signatures and resumes on the next system', () => {
		const { placer, lines } = makePlacer();
		const sys0Stave = {
			getYForLine: () => 100,
			getBottomLineY: () => 140,
			getX: () => 30,
			getWidth: () => 500,
			getTieEndX: () => 460,
		} as unknown as Stave;
		const sys1Stave = {
			getYForLine: () => 260,
			getBottomLineY: () => 300,
			getX: () => 30,
			getWidth: () => 300,
			getTieStartX: () => 95,
		} as unknown as Stave;
		const noteOn = (s: Stave, x: number, modifiers: unknown[]) =>
			({
				getAbsoluteX: () => x,
				getNoteHeadBeginX: () => x,
				getNoteHeadEndX: () => x + 12,
				getModifiers: () => modifiers,
				checkStave: () => s,
			}) as unknown as StaveNote;

		const ward = new FakeLyricMark(0, {
			extend: true,
			extendType: 'start',
			width: 30,
		});
		const stop = new FakeLyricExtendMark(0, 'stop');
		const now = new FakeLyricMark(0, {});

		placer.pin([noteOn(sys0Stave, 380, [ward])], 0, 170, { system: 0 });
		placer.drawSystemMelismas(0, { isLastSystem: false });

		placer.pin(
			[
				noteOn(sys1Stave, 110, []),
				noteOn(sys1Stave, 160, [stop]),
				noteOn(sys1Stave, 210, [now]),
			],
			0,
			330,
			{ system: 1 },
		);
		placer.drawSystemMelismas(1, { isLastSystem: true });

		expect(lines).toEqual([
			{ x1: 398, x2: 460, y: 170.5 },
			{ x1: 95, x2: 166, y: 330.5 },
		]);

		// Redrawing system 1 after forgetSystem still resumes the extender from system 0.
		lines.length = 0;
		placer.forgetSystem(1);
		placer.pin(
			[
				noteOn(sys1Stave, 110, []),
				noteOn(sys1Stave, 160, [stop]),
				noteOn(sys1Stave, 210, [now]),
			],
			0,
			335,
			{ system: 1 },
		);
		placer.drawSystemMelismas(1, { isLastSystem: true });
		expect(lines).toEqual([{ x1: 95, x2: 166, y: 335.5 }]);
	});

	it('pins above-placed lyrics above the stave and stacks extra above verses upward', () => {
		const { placer } = makePlacer();
		const above0 = new FakeLyricMark(0, { placement: 'above' });
		const above1 = new FakeLyricMark(1, { placement: 'above' });
		const below0 = new FakeLyricMark(0, { placement: 'below' });

		placer.pin([note(120, [above0, above1, below0])], 0, 200, {
			aboveBaseline: 80,
		});

		expect(above0.baselineY).toBe(80);
		expect(above1.baselineY).toBe(80 - LYRIC_LINE_HEIGHT);
		expect(below0.baselineY).toBe(200);
	});

	it('tracks above-stave rises separately and only steps systems that have above lyrics', () => {
		const { placer } = makePlacer();

		// System 0 has no above lyrics: disagreeing rises should not trigger a redraw.
		placer.recordRise(0, 0, 12);
		placer.recordRise(0, 0, 28);
		placer.pin([note(120, [new FakeLyricMark(0, {})])], 0, 200, {
			system: 0,
		});
		expect(placer.stepped(0)).toBe(false);
		expect(placer.rowRise(0, 0)).toBe(28);

		// System 1 has an above lyric: requestRise past the observed rise steps the system.
		placer.recordRise(1, 0, 14);
		placer.pin(
			[note(120, [new FakeLyricMark(0, { placement: 'above' })])],
			0,
			200,
			{ system: 1, aboveBaseline: 86 },
		);
		expect(placer.stepped(1)).toBe(false);
		placer.requestRise(1, 0, 32);
		expect(placer.stepped(1)).toBe(true);
		expect(placer.rowRise(1, 0)).toBe(32);
	});

	it('keeps hyphens and melismas isolated between above and below lyrics sharing a verse index', () => {
		const { placer, lines } = makePlacer();
		const aboveA = new FakeLyricMark(0, {
			placement: 'above',
			hyphenated: true,
			width: 20,
		});
		const aboveB = new FakeLyricMark(0, {
			placement: 'above',
			continues: true,
			width: 20,
		});
		const belowA = new FakeLyricMark(0, {
			placement: 'below',
			extend: true,
			width: 20,
		});

		placer.pin([note(100, [aboveA, belowA]), note(180, [aboveB])], 0, 200, {
			aboveBaseline: 80,
		});
		placer.drawSystemMelismas(0, { isLastSystem: true });
		placer.drawSystemHyphens(0);

		expect(aboveA.hyphens).toHaveLength(1);
		expect(aboveA.hyphens[0]).toBeCloseTo(146, 0);
		// Below melisma runs to the second note without being cut off by the above syllable.
		expect(lines).toEqual([{ x1: 113, x2: 186, y: 200.5 }]);
	});

	it('strokes bare and explicit extenders in their extendColor, carrying color across system breaks', () => {
		const { placer, strokes } = makePlacer();
		const sys0Stave = {
			getYForLine: () => 100,
			getBottomLineY: () => 140,
			getX: () => 30,
			getWidth: () => 500,
			getTieEndX: () => 460,
		} as unknown as Stave;
		const sys1Stave = {
			getYForLine: () => 260,
			getBottomLineY: () => 300,
			getX: () => 30,
			getWidth: () => 300,
			getTieStartX: () => 95,
		} as unknown as Stave;
		const noteOn = (s: Stave, x: number, modifiers: unknown[]) =>
			({
				getAbsoluteX: () => x,
				getNoteHeadBeginX: () => x,
				getNoteHeadEndX: () => x + 12,
				getModifiers: () => modifiers,
				checkStave: () => s,
			}) as unknown as StaveNote;

		const bareColored = new FakeLyricMark(0, {
			extend: true,
			extendColor: '#00AA00',
			width: 30,
		});
		const bareDefault = new FakeLyricMark(0, {
			extend: true,
			width: 30,
		});
		const explicitColored = new FakeLyricMark(1, {
			extend: true,
			extendType: 'start',
			extendColor: '#FF0000',
			width: 30,
		});
		const stop = new FakeLyricExtendMark(1, 'stop');

		placer.pin(
			[
				noteOn(sys0Stave, 100, [bareColored]),
				noteOn(sys0Stave, 160, []),
				noteOn(sys0Stave, 220, [bareDefault]),
				noteOn(sys0Stave, 280, []),
				noteOn(sys0Stave, 380, [explicitColored]),
			],
			0,
			170,
			{ system: 0 },
		);
		placer.drawSystemMelismas(0, { isLastSystem: false });

		placer.pin(
			[noteOn(sys1Stave, 110, []), noteOn(sys1Stave, 160, [stop])],
			0,
			330,
			{ system: 1 },
		);
		placer.drawSystemMelismas(1, { isLastSystem: true });

		expect(strokes).toEqual([
			'#00AA00',
			'#123456',
			'#FF0000',
			'#FF0000',
			'#123456',
		]);
	});

	it('carries a bare extender across a system break and stops before cautionary signatures', () => {
		const { placer, lines } = makePlacer();
		const sys0Stave = {
			getYForLine: () => 100,
			getBottomLineY: () => 140,
			getX: () => 30,
			getWidth: () => 500,
			getTieEndX: () => 460,
		} as unknown as Stave;
		const sys1Stave = {
			getYForLine: () => 260,
			getBottomLineY: () => 300,
			getX: () => 30,
			getWidth: () => 300,
			getTieStartX: () => 95,
		} as unknown as Stave;
		const noteOn = (s: Stave, x: number, modifiers: unknown[]) =>
			({
				getAbsoluteX: () => x,
				getNoteHeadBeginX: () => x,
				getNoteHeadEndX: () => x + 12,
				getModifiers: () => modifiers,
				checkStave: () => s,
			}) as unknown as StaveNote;

		const stars = new FakeLyricMark(0, { extend: true, width: 30 });
		placer.pin([noteOn(sys0Stave, 380, [stars])], 0, 170, { system: 0 });
		placer.drawSystemMelismas(0, {
			isLastSystem: false,
			continuesOnNextSystem: () => true,
		});

		placer.pin([noteOn(sys1Stave, 110, [])], 0, 330, { system: 1 });
		placer.drawSystemMelismas(1, { isLastSystem: true });

		expect(lines).toEqual([
			{ x1: 398, x2: 460, y: 170.5 },
			{ x1: 95, x2: 116, y: 330.5 },
		]);
	});
});
