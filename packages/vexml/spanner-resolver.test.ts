import { beforeEach, describe, expect, it } from 'bun:test';
import type { Chord, Note } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import type {
	PedalMarking,
	RenderContext,
	Stave,
	StaveNote,
	TabNote,
} from 'vexflow/core';
import { Appearance } from './appearance';
import { HAIRPIN_CHAIN_GAP, WORDS_NOTE_CLEARANCE } from './constants';
import type { DirectionLineTask, DirectionPlacer } from './direction-placer';
import type { Hairpin } from './hairpin';
import type { DirectionLineSpan, PedalMark, WedgeMark } from './score-reader';
import type { SlideOptions } from './slide-builder';
import type { SpanScope } from './span-scope';
import type { SpannerBuilder } from './spanner-builder';
import {
	SpannerResolver,
	type SpannerResolverOptions,
} from './spanner-resolver';
import { SpillTracker } from './spill-tracker';
import type { TieOptions as BuildTieOptions } from './tie-builder';
import type { VoiceTranslator } from './voice-translator';

describe('SpannerResolver', () => {
	let s: Stave;
	let note: StaveNote;
	let offset: number | undefined;
	let wedge: Hairpin;

	beforeEach(() => {
		// The default stave: bottom line at 140, so the pedal baseline and bottom text baseline are 160.
		s = stave();
		note = {
			getStave: () => s,
			getTuplet: () => undefined,
			getAbsoluteX: () => 100,
		} as unknown as StaveNote;
		offset = undefined;
		wedge = {
			stave: s,
			above: false,
			rect: new Rect(20, 210, 30, 10),
			bounds: { top: 210, bottom: 220 },
			setOffset: (o: number) => {
				offset = o;
			},
			getOffset: () => offset ?? 0,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
	});

	// A drawable the builder fakes hand back: setContext(...).draw() logs its label, which
	// is all the resolver does with a built tie/slide/glissando/wavy line.
	const drawable = (drawn: string[], label: string) => ({
		setContext: () => ({ draw: () => drawn.push(label) }),
	});

	// The stave surface the real SpillTracker (and the pedal drop) reads.
	const stave = (opts: StaveOptions = {}) =>
		({
			getY: () => opts.y ?? 90,
			getYForLine: () => opts.lineTop ?? 100,
			getBottomLineY: () => opts.lineBottom ?? 140,
			getYForBottomText: () => (opts.lineBottom ?? 140) + 20,
			getSpacingBetweenLines: () => 10,
		}) as unknown as Stave;

	interface StaveOptions {
		y?: number;
		lineTop?: number;
		lineBottom?: number;
	}

	// A slur the way buildSlurs reports one: a curve to draw plus the bow's extent.
	const slur = (drawn: string[], opts: SlurOptions = {}) => ({
		curve: { setContext: () => ({ drawWithStyle: () => drawn.push('slur') }) },
		stave: opts.stave,
		endStave: opts.endStave,
		top: opts.top ?? 80,
		bottom: opts.bottom ?? 150,
		left: opts.left ?? 10,
		right: opts.right ?? 60,
		crossStave: opts.crossStave ?? false,
	});

	interface SlurOptions {
		stave?: Stave;
		endStave?: Stave;
		top?: number;
		bottom?: number;
		left?: number;
		right?: number;
		crossStave?: boolean;
	}

	// A tie the way buildTies reports one: a StaveTie from one B4 notehead (y=100) to the next,
	// bowing up (direction -1) with vexflow's default ribbon geometry.
	const tie = (drawn: string[], opts: TieOptions = {}) => ({
		setContext: () => ({ draw: () => drawn.push('tie') }),
		getNotes: () => ({
			firstNote: opts.stave && { checkStave: () => opts.stave },
		}),
		getFirstX: () => 10,
		getLastX: () => 60,
		getFirstYs: () => [100],
		getLastYs: () => [100],
		getDirection: () => -1,
		renderOptions: { cp2: 12, cp2Short: 8, shortTieCutoff: 10, yShift: 7 },
	});

	interface TieOptions {
		stave?: Stave;
	}

	// Every builder method answers empty so a test only overrides the paths it exercises.
	const builder = (overrides: Partial<SpannerBuilder> = {}) =>
		({
			buildTies: () => [],
			buildSlurs: () => [],
			buildHammerPulls: () => [],
			buildTabLetRingTies: () => [],
			buildSlides: () => [],
			buildGlissandos: () => [],
			buildWavyLines: () => [],
			buildCrossBarlineTuplets: () => [],
			buildWedges: () => [],
			buildPedals: () => [],
			...overrides,
		}) as unknown as SpannerBuilder;

	const resolverOf = (
		spanners: Partial<SpannerBuilder> = {},
		opts: Partial<SpannerResolverOptions> = {},
	) => {
		const spill = new SpillTracker();
		const directionLines: DirectionLineTask[] = [];
		// The crop growth and note obstacles the resolver reports back to its driver.
		const page = { top: Infinity, bottom: 0 };
		const obstacles = new Map<StaveNote, Rect>();
		const lyrics: Rect[] = [];
		const resolver = new SpannerResolver({
			context: { openGroup() {}, closeGroup() {} } as unknown as RenderContext,
			spanners: builder(spanners),
			translator: { noteheadHalfWidth: () => 5 } as unknown as VoiceTranslator,
			spill,
			directionPlacer: {
				drawDirectionLines: (tasks: readonly DirectionLineTask[]) => {
					directionLines.push(...tasks);
					return [];
				},
				belowWordsOn: () => [],
				aboveWordsOn: () => [],
				dynamicsOn: () => [],
			} as unknown as DirectionPlacer,
			reporter: {
				noteObstacle: (note: StaveNote) =>
					obstacles.get(note) ?? new Rect(0, 0, 0, 0),
				lyricObstacles: () => lyrics,
				dropLyricsBelow: () => {},
				growPageTop: (top: number) => {
					page.top = Math.min(page.top, top);
				},
				growPageBottom: (bottom: number) => {
					page.bottom = Math.max(page.bottom, bottom);
				},
			},
			octaveShiftSpans: [],
			directionLineSpans: [],
			showTabSlideText: true,
			scratchViewport: new Rect(0, 0, 1000, 1000),
			systemOfMeasure: () => 0,
			appearance: Appearance.NONE,
			notationFont: 'Bravura',
			...opts,
		});
		return { resolver, spill, directionLines, page, obstacles, lyrics };
	};

	const anchors = (
		byLead: Map<Note, StaveNote> = new Map(),
		byTabLead: Map<Note, TabNote> = new Map(),
	) => ({ byLead, byTabLead });

	it('hands every recorded chord and the lead map to the notation builders', () => {
		const drawn: string[] = [];
		const seen: Chord[][] = [];
		const byLead = new Map<Note, StaveNote>();
		const { resolver } = resolverOf({
			buildTies: (chords: Chord[], map: Map<Note, StaveNote>) => {
				seen.push([...chords]);
				expect(map).toBe(byLead);
				return [tie(drawn)];
			},
			buildGlissandos: () => [drawable(drawn, 'gliss')],
			buildWavyLines: () => [drawable(drawn, 'wavy')],
		} as unknown as Partial<SpannerBuilder>);
		const a = {} as Chord;
		const b = {} as Chord;
		const c = {} as Chord;
		resolver.addChords([a, b]);
		resolver.addChords([c]);
		resolver.resolve(anchors(byLead));
		expect(seen).toEqual([[a, b, c]]);
		expect(drawn).toEqual(['tie', 'gliss', 'wavy']);
	});

	it('routes tab chords, the tab lead map, and the slide-text flag to the tab builders', () => {
		const drawn: string[] = [];
		const byTabLead = new Map<Note, TabNote>();
		const tab = {} as Chord;
		let slideText: boolean | undefined;
		const { resolver } = resolverOf({
			buildHammerPulls: (chords: Chord[], map: Map<Note, TabNote>) => {
				expect(chords).toEqual([tab]);
				expect(map).toBe(byTabLead);
				return [drawable(drawn, 'hammer')];
			},
			buildSlides: (
				_chords: Chord[],
				_map: Map<Note, TabNote>,
				opts: SlideOptions,
			) => {
				slideText = opts.showText;
				return [drawable(drawn, 'slide')];
			},
		} as unknown as Partial<SpannerBuilder>);
		resolver.addTabChords([tab]);
		resolver.resolve(anchors(new Map(), byTabLead));
		expect(drawn).toEqual(['hammer', 'slide']);
		expect(slideText).toBe(true);
	});

	it('reports a slur bow as spill on its registered row and headroom on its system', () => {
		const drawn: string[] = [];
		const s = stave({ y: 90, lineTop: 100 });
		const { resolver, spill, page } = resolverOf({
			buildSlurs: () => [slur(drawn, { stave: s, top: 80, bottom: 150 })],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(s, 2, 1);
		spill.recordSystemTop(1, 95);
		resolver.resolve(anchors());
		expect(drawn).toEqual(['slur']);
		// The bow reached 20px over the top staff line, banded on system 1 / row 2.
		const rise = spill.observedStaveSpill().get(1)?.get(2)?.rise;
		expect(rise ? Math.max(...rise.values()) : undefined).toBe(20);
		// And 15px over the system's placed top, reserved against the system above.
		expect(spill.observedOverflow().get(1)).toBe(15);
		expect(page.top).toBe(80);
		expect(page.bottom).toBe(150);
	});

	it("reports a tie's arc as spill on its stave", () => {
		const drawn: string[] = [];
		const s = stave({ y: 90, lineTop: 100 });
		const { resolver, spill, page } = resolverOf({
			buildTies: () => [tie(drawn, { stave: s })],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(s, 2, 1);
		resolver.resolve(anchors());
		expect(drawn).toEqual(['tie']);
		// Each end starts yShift (7) over its notehead and the arc peaks cp2/2 (6) further:
		// 13px over the top staff line.
		const rise = spill.observedStaveSpill().get(1)?.get(2)?.rise;
		expect(rise ? Math.max(...rise.values()) : undefined).toBe(13);
		expect(page.top).toBe(87);
	});

	it('keeps a cross-stave bow out of the stave spill but in the page and headroom', () => {
		const drawn: string[] = [];
		const s = stave();
		const { resolver, spill, page } = resolverOf({
			buildSlurs: () => [
				slur(drawn, { stave: s, top: 80, bottom: 150, crossStave: true }),
			],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(s, 2, 1);
		spill.recordSystemTop(1, 95);
		resolver.resolve(anchors());
		expect(spill.observedStaveSpill().size).toBe(0);
		expect(spill.observedOverflow().get(1)).toBe(15);
		expect(page.top).toBe(80);
	});

	it('reports outer rise on the upper stave and outer drop on the lower stave for cross-stave slurs without inner-gap spill', () => {
		const drawn: string[] = [];
		const upper = stave({ y: 90, lineTop: 100, lineBottom: 140 });
		const lower = stave({ y: 190, lineTop: 200, lineBottom: 240 });

		{
			const { resolver, spill } = resolverOf({
				buildSlurs: () => [
					slur(drawn, {
						stave: upper,
						endStave: lower,
						top: 75,
						bottom: 215,
						crossStave: true,
					}),
				],
			} as unknown as Partial<SpannerBuilder>);
			resolver.registerStave(upper, 1, 0);
			resolver.registerStave(lower, 2, 0);
			resolver.resolve(anchors());
			const upperSpill = spill.observedStaveSpill().get(0)?.get(1);
			const lowerSpill = spill.observedStaveSpill().get(0)?.get(2);
			expect(upperSpill ? Math.max(...upperSpill.rise.values()) : 0).toBe(25);
			expect(upperSpill?.drop.size ?? 0).toBe(0);
			expect(lowerSpill?.rise.size ?? 0).toBe(0);
			expect(lowerSpill?.drop.size ?? 0).toBe(0);
		}

		{
			const { resolver, spill } = resolverOf({
				buildSlurs: () => [
					slur(drawn, {
						stave: lower,
						endStave: upper,
						top: 120,
						bottom: 270,
						crossStave: true,
					}),
				],
			} as unknown as Partial<SpannerBuilder>);
			resolver.registerStave(upper, 1, 0);
			resolver.registerStave(lower, 2, 0);
			resolver.resolve(anchors());
			const upperSpill = spill.observedStaveSpill().get(0)?.get(1);
			const lowerSpill = spill.observedStaveSpill().get(0)?.get(2);
			expect(upperSpill?.rise.size ?? 0).toBe(0);
			expect(upperSpill?.drop.size ?? 0).toBe(0);
			expect(lowerSpill?.rise.size ?? 0).toBe(0);
			expect(lowerSpill ? Math.max(...lowerSpill.drop.values()) : 0).toBe(30);
		}

		{
			const { resolver, spill } = resolverOf({
				buildSlurs: () => [
					slur(drawn, {
						stave: upper,
						endStave: lower,
						top: 110,
						bottom: 220,
						crossStave: true,
					}),
				],
			} as unknown as Partial<SpannerBuilder>);
			resolver.registerStave(upper, 1, 0);
			resolver.registerStave(lower, 2, 0);
			resolver.resolve(anchors());
			const upperSpill = spill.observedStaveSpill().get(0)?.get(1);
			const lowerSpill = spill.observedStaveSpill().get(0)?.get(2);
			expect(upperSpill?.rise.size ?? 0).toBe(0);
			expect(upperSpill?.drop.size ?? 0).toBe(0);
			expect(lowerSpill?.rise.size ?? 0).toBe(0);
			expect(lowerSpill?.drop.size ?? 0).toBe(0);
		}
	});

	it('pushes a below-stave wedge down past a slur bowing into its band', () => {
		const drawn: string[] = [];
		const { resolver } = resolverOf({
			// The bow dips to y=220 in the wedge's column, so the wedge must drop below it.
			buildSlurs: () => [slur(drawn, { stave: s, top: 190, bottom: 220 })],
			buildWedges: () => [wedge],
		} as unknown as Partial<SpannerBuilder>);
		resolver.addWedges([{} as WedgeMark]);
		resolver.resolve(anchors());
		// dropClear lands the wedge top a clearance gap under the bow's bottom.
		expect(offset).toBe(220 + WORDS_NOTE_CLEARANCE - 210);
	});

	it('clears only the redrawn bow once a system is drawn again lower down', () => {
		const before = stave();
		let slurs = [slur([], { stave: before, top: 145, bottom: 230 })];
		const { resolver } = resolverOf({
			buildSlurs: () => slurs,
			buildWedges: () => [wedge],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(before, 0, 0);
		resolver.registerStave(s, 0, 0);
		resolver.resolve(anchors());
		expect(offset).toBe(230 + WORDS_NOTE_CLEARANCE - 210);

		resolver.forgetSystem(0);
		slurs = [];
		resolver.registerStave(s, 0, 0);
		resolver.resolve(anchors());
		expect(offset).toBe(0);
	});

	it('leaves a wedge alone when the only bow sits on another stave', () => {
		const drawn: string[] = [];
		const { resolver } = resolverOf({
			buildSlurs: () => [
				slur(drawn, { stave: stave(), top: 190, bottom: 220 }),
			],
			buildWedges: () => [wedge],
		} as unknown as Partial<SpannerBuilder>);
		resolver.resolve(anchors());
		expect(offset).toBe(0);
	});

	it('drops a below-stave wedge under a ledger-line note it spans', () => {
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [wedge],
		} as unknown as Partial<SpannerBuilder>);
		// The note hangs to y=225 inside the wedge's column.
		obstacles.set(note, new Rect(30, 180, 10, 45));
		resolver.resolve(anchors(new Map([[{} as Note, note]])));
		expect(offset).toBe(225 + WORDS_NOTE_CLEARANCE - 210);
	});

	it('drops a below-stave wedge under a below-stave articulation on a spanned note', () => {
		const accentedNote = {
			getStave: () => s,
			getTuplet: () => undefined,
			getModifiers: () => [
				{
					getCategory: () => 'Articulation',
					getBoundingBox: () => ({
						getX: () => 28,
						getY: () => 212,
						getW: () => 14,
						getH: () => 10,
					}),
				},
			],
		} as unknown as StaveNote;
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [wedge],
		} as unknown as Partial<SpannerBuilder>);
		// The notehead itself stops above the wedge (y=200), but its below-stave accent reaches y=222.
		obstacles.set(accentedNote, new Rect(30, 180, 10, 20));
		resolver.resolve(anchors(new Map([[{} as Note, accentedNote]])));
		expect(offset).toBe(222 + WORDS_NOTE_CLEARANCE - 210);
	});

	it('lifts an above-stave wedge over an above-stave articulation on a spanned note', () => {
		let aboveOffset = 0;
		const aboveWedge = {
			stave: s,
			above: true,
			rect: new Rect(20, 80, 50, 10),
			bounds: { top: 80, bottom: 90 },
			setOffset: (o: number) => {
				aboveOffset = o;
			},
			getOffset: () => aboveOffset,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		const accentedNote = {
			getStave: () => s,
			getTuplet: () => undefined,
			getModifiers: () => [
				{
					getCategory: () => 'Articulation',
					getBoundingBox: () => ({
						getX: () => 28,
						getY: () => 74,
						getW: () => 14,
						getH: () => 10,
					}),
				},
			],
		} as unknown as StaveNote;
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [aboveWedge],
		} as unknown as Partial<SpannerBuilder>);
		// The notehead sits below the wedge (y=100..110), while its above-stave accent reaches y=74.
		obstacles.set(accentedNote, new Rect(30, 100, 10, 10));
		resolver.resolve(anchors(new Map([[{} as Note, accentedNote]])));
		expect(aboveOffset).toBe(80 - (74 - WORDS_NOTE_CLEARANCE - 10));
	});

	it('drops a below-stave wedge under lyrics on its stave', () => {
		const { resolver, lyrics } = resolverOf({
			buildWedges: () => [wedge],
		} as unknown as Partial<SpannerBuilder>);
		lyrics.push(new Rect(30, 200, 30, 25));
		resolver.resolve(anchors());
		expect(offset).toBe(225 + WORDS_NOTE_CLEARANCE - 210);
	});

	it('drops a below-stave cross-barline wedge under a lower note/beam in the second measure on the same row', () => {
		const secondStave = stave();
		const secondNote = {
			getStave: () => secondStave,
			getTuplet: () => undefined,
			getAbsoluteX: () => 240,
		} as unknown as StaveNote;
		let crossOffset = 0;
		const crossWedge = {
			stave: s,
			above: false,
			rect: new Rect(20, 210, 260, 10),
			bounds: { top: 210, bottom: 220 },
			setOffset: (o: number) => {
				crossOffset = o;
			},
			getOffset: () => crossOffset,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [crossWedge],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(s, 0, 0);
		resolver.registerStave(secondStave, 0, 0);
		obstacles.set(note, new Rect(30, 180, 10, 15));
		obstacles.set(secondNote, new Rect(235, 180, 10, 48));
		resolver.resolve(
			anchors(
				new Map([
					[{} as Note, note],
					[{} as Note, secondNote],
				]),
			),
		);
		expect(crossOffset).toBe(228 + WORDS_NOTE_CLEARANCE - 210);
	});

	it('lifts an above-stave cross-barline wedge over a higher note in the second measure on the same row', () => {
		const secondStave = stave();
		const secondNote = {
			getStave: () => secondStave,
			getTuplet: () => undefined,
			getAbsoluteX: () => 240,
		} as unknown as StaveNote;
		let aboveOffset = 0;
		const aboveWedge = {
			stave: s,
			above: true,
			rect: new Rect(20, 80, 260, 10),
			bounds: { top: 80, bottom: 90 },
			setOffset: (o: number) => {
				aboveOffset = o;
			},
			getOffset: () => aboveOffset,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [aboveWedge],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(s, 0, 0);
		resolver.registerStave(secondStave, 0, 0);
		obstacles.set(secondNote, new Rect(235, 72, 10, 30));
		resolver.resolve(anchors(new Map([[{} as Note, secondNote]])));
		expect(aboveOffset).toBe(80 - (72 - WORDS_NOTE_CLEARANCE - 10));
	});

	it('drops a cross-barline wedge under articulations, tuplets, and lyrics in a later measure on the same row', () => {
		const secondStave = stave();
		const tuplet = {} as never;
		const runCase = (opts: CrossBarlineObstacles) => {
			const articulationBottom = opts.articulationBottom;
			const secondNote = {
				getStave: () => secondStave,
				getTuplet: () => (opts.tupletBottom ? tuplet : undefined),
				getAbsoluteX: () => 240,
				getModifiers: () =>
					articulationBottom !== undefined
						? [
								{
									getCategory: () => 'Articulation',
									getBoundingBox: () => ({
										getX: () => 235,
										getY: () => articulationBottom - 10,
										getW: () => 12,
										getH: () => 10,
									}),
								},
							]
						: [],
			} as unknown as StaveNote;
			let crossOffset = 0;
			const crossWedge = {
				stave: s,
				above: false,
				rect: new Rect(20, 210, 260, 10),
				bounds: { top: 210, bottom: 220 },
				setOffset: (o: number) => {
					crossOffset = o;
				},
				getOffset: () => crossOffset,
				setContext() {
					return this;
				},
				draw() {},
			} as unknown as Hairpin;
			const { resolver, obstacles } = resolverOf(
				{
					buildWedges: () => [crossWedge],
				} as unknown as Partial<SpannerBuilder>,
				{
					translator: {
						noteheadHalfWidth: () => 5,
						tupletRect: () =>
							new Rect(230, (opts.tupletBottom ?? 0) - 12, 25, 12),
					} as unknown as VoiceTranslator,
					reporter: {
						noteObstacle: (n: StaveNote) =>
							obstacles.get(n) ?? new Rect(0, 0, 0, 0),
						lyricObstacles: (st: Stave) =>
							st === secondStave && opts.lyricBottom
								? [new Rect(200, opts.lyricBottom - 20, 30, 20)]
								: [],
						dropLyricsBelow: () => {},
						growPageTop: () => {},
						growPageBottom: () => {},
					},
				},
			);
			resolver.registerStave(s, 0, 0);
			resolver.registerStave(secondStave, 0, 0);
			obstacles.set(secondNote, new Rect(235, 180, 10, 15));
			resolver.resolve(anchors(new Map([[{} as Note, secondNote]])));
			return crossOffset;
		};

		expect(runCase({ articulationBottom: 222 })).toBe(
			222 + WORDS_NOTE_CLEARANCE - 210,
		);
		expect(runCase({ tupletBottom: 227 })).toBe(
			227 + WORDS_NOTE_CLEARANCE - 210,
		);
		expect(runCase({ lyricBottom: 234 })).toBe(
			234 + WORDS_NOTE_CLEARANCE - 210,
		);
	});

	interface CrossBarlineObstacles {
		articulationBottom?: number;
		tupletBottom?: number;
		lyricBottom?: number;
	}

	it('ignores notes on another row, another system, or outside the cross-barline wedge span', () => {
		const secondStave = stave();
		const otherRowStave = stave();
		const otherSystemStave = stave();
		const outsideNote = {
			getStave: () => secondStave,
			getTuplet: () => undefined,
			getAbsoluteX: () => 350,
		} as unknown as StaveNote;
		const otherRowNote = {
			getStave: () => otherRowStave,
			getTuplet: () => undefined,
			getAbsoluteX: () => 240,
		} as unknown as StaveNote;
		const otherSystemNote = {
			getStave: () => otherSystemStave,
			getTuplet: () => undefined,
			getAbsoluteX: () => 240,
		} as unknown as StaveNote;
		let crossOffset = 0;
		const crossWedge = {
			stave: s,
			above: false,
			rect: new Rect(20, 210, 260, 10),
			bounds: { top: 210, bottom: 220 },
			setOffset: (o: number) => {
				crossOffset = o;
			},
			getOffset: () => crossOffset,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		const { resolver, obstacles } = resolverOf(
			{ buildWedges: () => [crossWedge] } as unknown as Partial<SpannerBuilder>,
			{
				reporter: {
					noteObstacle: (n: StaveNote) =>
						obstacles.get(n) ?? new Rect(0, 0, 0, 0),
					lyricObstacles: (st: Stave) =>
						st === otherRowStave ? [new Rect(220, 200, 40, 30)] : [],
					dropLyricsBelow: () => {},
					growPageTop: () => {},
					growPageBottom: () => {},
				},
			},
		);
		resolver.registerStave(s, 0, 0);
		resolver.registerStave(secondStave, 0, 0);
		resolver.registerStave(otherRowStave, 1, 0);
		resolver.registerStave(otherSystemStave, 0, 1);
		obstacles.set(outsideNote, new Rect(340, 180, 10, 50));
		obstacles.set(otherRowNote, new Rect(235, 180, 10, 50));
		obstacles.set(otherSystemNote, new Rect(235, 180, 10, 50));
		resolver.resolve(
			anchors(
				new Map([
					[{} as Note, outsideNote],
					[{} as Note, otherRowNote],
					[{} as Note, otherSystemNote],
				]),
			),
		);
		expect(crossOffset).toBe(0);
	});

	it('separates a crescendo from its diminuendo and keeps both on one line', () => {
		const offsets = new Map<string, number>();
		const insets = new Map<string, [number, number]>();
		const wedge = (name: string, left: number) =>
			({
				stave: s,
				above: false,
				opens: name === 'cresc',
				rect: new Rect(left, 210, 30, 10),
				bounds: { top: 210, bottom: 220 },
				setOffset: (o: number) => {
					offsets.set(name, o);
				},
				getOffset: () => offsets.get(name) ?? 0,
				startsOnNote: true,
				endsOnNote: true,
				getStartInset: () => insets.get(name)?.[0] ?? 0,
				getEndInset: () => insets.get(name)?.[1] ?? 0,
				setStartInset: (start: number) => {
					const [, end] = insets.get(name) ?? [0, 0];
					insets.set(name, [start, end]);
				},
				setEndInset: (end: number) => {
					const [start] = insets.get(name) ?? [0, 0];
					insets.set(name, [start, end]);
				},
				setContext() {
					return this;
				},
				draw() {},
			}) as unknown as Hairpin;
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [wedge('cresc', 20), wedge('dim', 50)],
		} as unknown as Partial<SpannerBuilder>);
		// Only the crescendo's column has a low note; the diminuendo follows it down anyway.
		obstacles.set(note, new Rect(30, 180, 10, 45));
		resolver.resolve(anchors(new Map([[{} as Note, note]])));
		expect(insets.get('cresc')).toEqual([0, HAIRPIN_CHAIN_GAP / 2]);
		expect(insets.get('dim')).toEqual([HAIRPIN_CHAIN_GAP / 2, 0]);
		expect(offsets.get('cresc')).toBe(225 + WORDS_NOTE_CLEARANCE - 210);
		expect(offsets.get('dim')).toBe(offsets.get('cresc'));
	});

	it('preserves a dynamic start inset and aligns a chained swell vertically with the dynamic', () => {
		const offsets = new Map<string, number>();
		const insets = new Map<string, [number, number]>();
		const wedge = (name: string, left: number) =>
			({
				stave: s,
				above: false,
				opens: name === 'cresc',
				get rect() {
					const [start, end] = insets.get(name) ?? [0, 0];
					return new Rect(
						left + start,
						210 + (offsets.get(name) ?? 0),
						40 - start - end,
						10,
					);
				},
				get bounds() {
					const top = 210 + (offsets.get(name) ?? 0);
					return { top, bottom: top + 10 };
				},
				setOffset: (o: number) => {
					offsets.set(name, o);
				},
				getOffset: () => offsets.get(name) ?? 0,
				startsOnNote: true,
				endsOnNote: true,
				getStartInset: () => insets.get(name)?.[0] ?? 0,
				getEndInset: () => insets.get(name)?.[1] ?? 0,
				setStartInset: (start: number) => {
					const [, end] = insets.get(name) ?? [0, 0];
					insets.set(name, [start, end]);
				},
				setEndInset: (end: number) => {
					const [start] = insets.get(name) ?? [0, 0];
					insets.set(name, [start, end]);
				},
				setContext() {
					return this;
				},
				draw() {},
			}) as unknown as Hairpin;
		const dynamic = new Rect(20, 210, 12, 24);
		const { resolver } = resolverOf(
			{ buildWedges: () => [wedge('cresc', 20), wedge('dim', 60)] },
			{
				directionPlacer: {
					drawDirectionLines: () => [],
					belowWordsOn: () => [],
					aboveWordsOn: () => [],
					dynamicsOn: (st: Stave) => (st === s ? [dynamic] : []),
				} as unknown as DirectionPlacer,
			},
		);
		resolver.resolve(anchors());
		// Crescendo keeps its start inset past the dynamic AND its chain gap at the mouth.
		expect(insets.get('cresc')?.[0]).toBeGreaterThan(12);
		expect(insets.get('cresc')?.[1]).toBe(HAIRPIN_CHAIN_GAP / 2);
		expect(insets.get('dim')?.[0]).toBe(HAIRPIN_CHAIN_GAP / 2);
		// Both wedges drop to center on the dynamic's ink midline (234 - 6 = 228 vs natural 215).
		expect(offsets.get('cresc')).toBe(13);
		expect(offsets.get('dim')).toBe(13);
	});

	it('stops a crescendo at the barline before a nearby downbeat dynamic and other hairpins at the dynamic', () => {
		const nextStave = {
			getX: () => 200,
			getSpacingBetweenLines: () => 10,
		} as unknown as Stave;
		let endInset = 0;
		const barlineWedge = (
			overrides: Partial<{
				opens: boolean;
				isWrapped: boolean;
				endsOnDownbeat: boolean;
				hasPositionedEnd: boolean;
				right: number;
			}> = {},
		) => {
			endInset = 0;
			const right = overrides.right ?? 217;
			return {
				stave: s,
				endStave: nextStave,
				above: false,
				opens: overrides.opens ?? true,
				isWrapped: overrides.isWrapped ?? false,
				startsOnNote: true,
				endsOnNote: true,
				endsOnDownbeat: overrides.endsOnDownbeat ?? true,
				hasPositionedEnd: overrides.hasPositionedEnd ?? false,
				rect: new Rect(100, 210, right - 100, 10),
				bounds: { top: 210, bottom: 220 },
				setOffset() {},
				getOffset: () => 0,
				setHorizontalInsets() {},
				setEndInset: (end: number) => {
					endInset = end;
				},
				setContext() {
					return this;
				},
				draw() {},
			} as unknown as Hairpin;
		};
		const withDynamic = (
			w: Hairpin,
			dynamics: readonly Rect[] = [new Rect(212, 208, 12, 16)],
		) => {
			const { resolver } = resolverOf(
				{ buildWedges: () => [w] },
				{
					directionPlacer: {
						drawDirectionLines: () => [],
						belowWordsOn: () => [],
						aboveWordsOn: () => [],
						dynamicsOn: (st: Stave) => (st === nextStave ? dynamics : []),
					} as unknown as DirectionPlacer,
				},
			);
			resolver.resolve(anchors());
			return endInset;
		};

		// Reviewed exception: crescendo into a nearby downbeat dynamic stops at the barline (x=200).
		expect(withDynamic(barlineWedge())).toBe(17);
		expect(withDynamic(barlineWedge({ opens: false }))).toBe(8);
		expect(withDynamic(barlineWedge({ endsOnDownbeat: false }))).toBe(8);
		expect(
			withDynamic(barlineWedge({ right: 245 }), [new Rect(240, 208, 12, 16)]),
		).toBe(8);
		expect(withDynamic(barlineWedge(), [])).toBe(0);
		// Explicitly positioned stop endpoint is preserved.
		expect(withDynamic(barlineWedge({ hasPositionedEnd: true }))).toBe(0);
	});

	it('drops a pedal band below its own low notes and grows the crop under it', () => {
		let line: number | undefined;
		const marking = {
			setLine: (l: number) => {
				line = l;
			},
			setContext() {
				return this;
			},
			draw() {},
		};
		const { resolver, page, obstacles } = resolverOf({
			buildPedals: () => [{ marking, notes: [note] }],
		} as unknown as Partial<SpannerBuilder>);
		// A low note reaching to y=190, well under the pedal's natural band (136..160).
		obstacles.set(note, new Rect(95, 130, 10, 60));
		resolver.resolve(anchors());
		// The band top lands a clearance gap under the note (204), 68px below its natural
		// top at 136: 6.8 stave lines at 10px spacing.
		expect(line).toBe(6.8);
		// placed bottom (204 + 24 rise) plus the pedal bottom margin.
		expect(page.bottom).toBe(240);
	});

	it('drops a pedal band below lyrics on its stave', () => {
		let line: number | undefined;
		const marking = {
			setLine: (l: number) => {
				line = l;
			},
			setContext() {
				return this;
			},
			draw() {},
		};
		const { resolver, lyrics, page } = resolverOf({
			buildPedals: () => [{ marking, notes: [note] }],
		} as unknown as Partial<SpannerBuilder>);
		// A lyric reaching y=180 in the pedal's x-range.
		lyrics.push(new Rect(90, 160, 40, 20));
		resolver.resolve(anchors());
		// Band top lands at 180 + 14 = 194, 58px below natural top 136: 5.8 stave lines.
		expect(line).toBe(5.8);
		expect(page.bottom).toBe(194 + 24 + 12);
	});

	it('grows the bottom crop under every pedal marker lead', () => {
		const lead = {} as Note;
		const { resolver, page } = resolverOf();
		resolver.addPedals([{ lead } as PedalMark]);
		resolver.resolve(anchors(new Map([[lead, note]])));
		expect(page.bottom).toBe(160 + 12);
	});

	it('stacks simultaneous pedals vertically with damper above sostenuto regardless of build order', () => {
		let damperLine = -1;
		let sostenutoLine = -1;
		const makePedal = (record: (n: number) => void) => ({
			setLine(n: number) {
				record(n);
			},
			setContext() {
				return this;
			},
			draw() {},
		});
		const { resolver, page } = resolverOf({
			buildPedals: () => [
				{
					marking: makePedal((n) => {
						sostenutoLine = n;
					}) as unknown as PedalMarking,
					notes: [note],
					sostenuto: true,
				},
				{
					marking: makePedal((n) => {
						damperLine = n;
					}) as unknown as PedalMarking,
					notes: [note],
					sostenuto: false,
				},
			],
		} as unknown as Partial<SpannerBuilder>);
		resolver.resolve(anchors());
		// Damper stays on its natural row (line 0); sostenuto drops below it by rise (24) + clearance (14) = 3.8 lines.
		expect(damperLine).toBe(0);
		expect(sostenutoLine).toBe(3.8);
		expect(page.bottom).toBe(160 + 38 + 12);
	});

	it('keeps an open pedal in the window across a change before a system break', () => {
		const startLead = {} as Note;
		const changeLead = {} as Note;
		const stopLead = {} as Note;
		const { resolver } = resolverOf();
		resolver.beginSystem(0);
		resolver.addPedals([
			{ lead: startLead, type: 'start', number: '1' } as PedalMark,
			{ lead: changeLead, type: 'change', number: '1' } as PedalMark,
		]);
		expect(resolver.reachesPast(0)).toBe(true);
		resolver.beginSystem(1);
		resolver.addPedals([
			{ lead: stopLead, type: 'stop', number: '1' } as PedalMark,
		]);
		expect(resolver.reachesPast(1)).toBe(false);
	});

	it('resolves direction-line endpoints through the lead map', () => {
		const from = {} as Note;
		const to = {} as Note;
		const hidden = {} as Note;
		const start = {} as StaveNote;
		const stop = {} as StaveNote;
		const span = { from, to } as DirectionLineSpan;
		const half = { from, to: hidden } as DirectionLineSpan;
		const { resolver, directionLines } = resolverOf(
			{},
			{ directionLineSpans: [span, half] },
		);
		// A stop on a hidden staff has no note to reach, so that line is left out.
		resolver.resolve(
			anchors(
				new Map([
					[from, start],
					[to, stop],
				]),
			),
		);
		expect(directionLines).toEqual([{ span, start, stop }]);
	});

	it('answers system lookups only for registered staves', () => {
		const { resolver } = resolverOf();
		const s = stave();
		expect(resolver.systemOf(s)).toBeUndefined();
		resolver.registerStave(s, 0, 3);
		expect(resolver.systemOf(s)).toBe(3);
	});

	// Across a system break: two systems of one stave each, and a note on each, `a` closing
	// system 0 and `b` opening 1.
	const top = stave({ y: 90 });
	const bottom = stave({ y: 290 });
	const a = { measure: { index: 0 } } as unknown as Note;
	const b = { measure: { index: 1 } } as unknown as Note;
	const onTop = { getStave: () => top } as unknown as StaveNote;
	const onBottom = { getStave: () => bottom } as unknown as StaveNote;
	const systems = [
		{ stave: top, lead: a, note: onTop },
		{ stave: bottom, lead: b, note: onBottom },
	];
	let drawn: string[];
	let byLead: Map<Note, StaveNote>;

	beforeEach(() => {
		drawn = [];
		byLead = new Map();
	});

	// What the draw pass does per system: register its stave, record its chord, place its
	// note, then resolve. A system past the two only resolves.
	const drawSystem = (resolver: SpannerResolver, system: number) => {
		resolver.beginSystem(system);
		const placed = systems[system];
		if (placed) {
			resolver.registerStave(placed.stave, 0, system);
			resolver.addChords([
				{ lead: placed.lead, notes: [placed.lead] } as unknown as Chord,
			]);
			byLead.set(placed.lead, placed.note);
		}
		resolver.resolveSystem(system, anchors(byLead));
	};

	// a reaches b, a measure (and a system) later; every builder pairs only what both ends
	// of were drawn, and only what its scope owns.
	const pairs = (scope: SpanScope, map: Map<Note, StaveNote>) => {
		const from = map.get(a);
		const to = map.get(b);
		return !!from && !!to && scope.owns(from, to);
	};

	it('draws a tie across a system break once, with the system its stop lands on', () => {
		const pools: Note[][] = [];
		const { resolver } = resolverOf(
			{
				reach: () => 1,
				buildTies: (
					chords: Chord[],
					map: Map<Note, StaveNote>,
					opts: BuildTieOptions = {},
				) => {
					pools.push(chords.map((chord) => chord.lead));
					return opts.scope && pairs(opts.scope, map) ? [tie(drawn)] : [];
				},
			} as unknown as Partial<SpannerBuilder>,
			{ systemOfMeasure: (m: number) => m },
		);

		drawSystem(resolver, 0);
		drawSystem(resolver, 1);
		drawSystem(resolver, 2);

		// Drawn with system 1, its builders handed the start back from system 0; system 2
		// neither draws it again nor looks back for it.
		expect(drawn).toEqual(['tie']);
		expect(pools).toEqual([[a], [a, b], []]);
	});

	it('reaches back through a chain of systems, so a start two systems back stays in the window', () => {
		const pools: Note[][] = [];
		const { resolver } = resolverOf(
			{
				// a wraps onto system 1, and b wraps on onto system 2.
				reach: (note: Note) => (note === a ? 1 : 2),
				buildTies: (chords: Chord[]) => {
					pools.push(chords.map((chord) => chord.lead));
					return [];
				},
			} as unknown as Partial<SpannerBuilder>,
			{ systemOfMeasure: (m: number) => m },
		);

		drawSystem(resolver, 0);
		drawSystem(resolver, 1);
		drawSystem(resolver, 2);

		// System 2 draws what system 1 settles, and system 1 holds what system 0 opened
		// (a hairpin from a closing on b), so system 2's window starts at system 0.
		expect(pools[2]).toEqual([a, b]);
	});

	// A below-stave hairpin parked at y=210..220 on `on`, logging its draw and its offset.
	const hairpinOn = (on: Stave) => {
		const placed = { offset: 0 };
		const wedge = {
			stave: on,
			above: false,
			rect: new Rect(20, 210, 30, 10),
			bounds: { top: 210, bottom: 220 },
			setOffset: (o: number) => {
				placed.offset = o;
			},
			getOffset: () => placed.offset,
			setContext() {
				drawn.push('wedge');
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		return { wedge, placed };
	};

	it('holds a hairpin until the slur wrapping off its system is drawn', () => {
		const { wedge, placed } = hairpinOn(top);
		const { resolver } = resolverOf(
			{
				reach: () => 1,
				// The slur's first half dips into the wedge's band on the top system.
				buildSlurs: (
					_chords: Chord[],
					map: Map<Note, StaveNote>,
					{ scope }: { scope: SpanScope },
				) =>
					pairs(scope, map)
						? [slur(drawn, { stave: top, top: 190, bottom: 220 })]
						: [],
				// The hairpin sits under a alone, all on system 0.
				buildWedges: (
					_marks: WedgeMark[],
					map: Map<Note, StaveNote>,
					{ scope }: { scope: SpanScope },
				) => {
					const at = map.get(a);
					return at && scope.owns(at, at) ? [wedge] : [];
				},
			} as unknown as Partial<SpannerBuilder>,
			{ systemOfMeasure: (m: number) => m },
		);

		drawSystem(resolver, 0);
		expect(drawn).toEqual([]);
		drawSystem(resolver, 1);
		expect(drawn).toEqual(['slur', 'wedge']);
		expect(placed.offset).toBe(220 + WORDS_NOTE_CLEARANCE - 210);
	});

	it('records a hairpin band and rise spill when an above-stave hairpin overlaps above-stave words', () => {
		const aboveWedge = {
			stave: top,
			above: true,
			rect: new Rect(20, 70, 60, 12),
			bounds: { top: 70, bottom: 82 },
			setOffset() {},
			getOffset: () => 0,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		const { resolver, page } = resolverOf(
			{
				buildWedges: () => [aboveWedge],
			} as unknown as Partial<SpannerBuilder>,
			{
				directionPlacer: {
					drawDirectionLines: () => [],
					belowWordsOn: () => [],
					aboveWordsOn: (st: Stave) =>
						st === top ? [new Rect(24, 66, 36, 14)] : [],
					dynamicsOn: () => [],
				} as unknown as DirectionPlacer,
			},
		);

		resolver.registerStave(top, 0, 0);
		resolver.resolve(anchors());
		const bands = resolver.observedHairpinBands().get(0);
		expect(bands).toEqual([{ row: 0, rect: new Rect(20, -30, 60, 12) }]);
		expect(page.top).toBe(70 - WORDS_NOTE_CLEARANCE - 14);
	});

	it('records a slur band and rise spill when an above-stave slur crowds above-stave words on another stave in the same row', () => {
		const secondStave = {
			getX: () => 200,
			getWidth: () => 180,
			getYForLine: () => 100,
			getBottomLineY: () => 140,
			getSpacingBetweenLines: () => 10,
		} as unknown as Stave;
		const { resolver, page } = resolverOf(
			{
				buildSlurs: () => [
					slur([], {
						stave: top,
						left: 20,
						right: 360,
						top: 64,
						bottom: 80,
					}),
				],
			} as unknown as Partial<SpannerBuilder>,
			{
				directionPlacer: {
					drawDirectionLines: () => [],
					belowWordsOn: () => [],
					aboveWordsOn: (st: Stave) =>
						st === secondStave ? [new Rect(280, 72, 48, 14)] : [],
					dynamicsOn: () => [],
				} as unknown as DirectionPlacer,
			},
		);

		resolver.registerStave(top, 0, 0);
		resolver.registerStave(secondStave, 0, 0);
		resolver.resolve(anchors());
		const bands = resolver.observedSlurBands().get(0);
		expect(bands).toEqual([{ row: 0, rect: new Rect(20, -36, 340, 16) }]);
		expect(page.top).toBe(64 - WORDS_NOTE_CLEARANCE - 14);
	});

	it('clears an adjacent lower-row notehead under a below-staff wedge without jumping past the lower staff', () => {
		const treble = stave({ y: 90, lineTop: 100, lineBottom: 140 });
		const bass = stave({ y: 190, lineTop: 200, lineBottom: 240 });
		const bassNote = {
			getStave: () => bass,
			getTuplet: () => undefined,
			getAbsoluteX: () => 100,
		} as unknown as StaveNote;
		let wedgeOffset = 0;
		// Natural wedge sits at y=166..176 in the inter-stave gap (140..200).
		const belowWedge = {
			stave: treble,
			above: false,
			rect: new Rect(20, 166, 160, 10),
			bounds: { top: 166, bottom: 176 },
			setOffset: (o: number) => {
				wedgeOffset = o;
			},
			getOffset: () => wedgeOffset,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [belowWedge],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(treble, 0, 0);
		resolver.registerStave(bass, 1, 0);
		// Bass high/crossed-down A3 notehead reaches up to y=172, colliding with the wedge (166..176).
		obstacles.set(bassNote, new Rect(95, 172, 10, 32));
		resolver.resolve(anchors(new Map([[{} as Note, bassNote]])));
		// Shifts UP toward treble (negative offset) to clear y=172 by WORDS_NOTE_CLEARANCE (clamped at treble bottom + clearance).
		expect(wedgeOffset).toBeLessThan(0);
		expect(166 + wedgeOffset).toBeGreaterThanOrEqual(
			treble.getBottomLineY() + WORDS_NOTE_CLEARANCE,
		);
	});

	it('clears an adjacent upper-row notehead over an above-staff wedge in the opposite orientation', () => {
		const treble = stave({ y: 90, lineTop: 100, lineBottom: 140 });
		const bass = stave({ y: 210, lineTop: 220, lineBottom: 260 });
		const trebleNote = {
			getStave: () => treble,
			getTuplet: () => undefined,
			getAbsoluteX: () => 100,
		} as unknown as StaveNote;
		let wedgeOffset = 0;
		// Natural above-bass wedge sits at y=178..188.
		const aboveWedge = {
			stave: bass,
			above: true,
			rect: new Rect(20, 178, 160, 10),
			bounds: { top: 178, bottom: 188 },
			setOffset: (o: number) => {
				wedgeOffset = o;
			},
			getOffset: () => wedgeOffset,
			setContext() {
				return this;
			},
			draw() {},
		} as unknown as Hairpin;
		const { resolver, obstacles } = resolverOf({
			buildWedges: () => [aboveWedge],
		} as unknown as Partial<SpannerBuilder>);
		resolver.registerStave(treble, 0, 0);
		resolver.registerStave(bass, 1, 0);
		// Low treble note reaches down to y=184, overlapping the above-bass wedge.
		obstacles.set(trebleNote, new Rect(95, 140, 10, 44));
		resolver.resolve(anchors(new Map([[{} as Note, trebleNote]])));
		// Shifts DOWN toward bass (negative above offset) without crossing bass top line.
		expect(wedgeOffset).toBeLessThan(0);
		expect(188 - wedgeOffset).toBeLessThanOrEqual(
			bass.getYForLine(0) - WORDS_NOTE_CLEARANCE,
		);
	});

	it('drops a pedal band clear of a low ledger-line note sitting just above natural.y, while leaving higher notes untouched', () => {
		let droppedLine: number | undefined;
		let controlLine: number | undefined;
		const makeMarking = (cb: (l: number) => void) => ({
			setLine: cb,
			setContext() {
				return this;
			},
			draw() {},
		});
		const lowNote = {
			getStave: () => s,
			getTuplet: () => undefined,
			getAbsoluteX: () => 100,
			getNoteHeadBounds: () => ({ yTop: 140, yBottom: 150 }),
		} as unknown as StaveNote;
		const controlNote = {
			getStave: () => s,
			getTuplet: () => undefined,
			getAbsoluteX: () => 220,
			getNoteHeadBounds: () => ({ yTop: 100, yBottom: 115 }),
		} as unknown as StaveNote;
		const { resolver, obstacles } = resolverOf({
			buildPedals: () => [
				{
					marking: makeMarking((l) => {
						droppedLine = l;
					}),
					notes: [lowNote],
				},
				{
					marking: makeMarking((l) => {
						controlLine = l;
					}),
					notes: [controlNote],
				},
			],
		} as unknown as Partial<SpannerBuilder>);
		// Pedal natural.y = 160 - 24 = 136.
		// Low ledger-line note ends at 134 (2px above natural.y, inside WORDS_NOTE_CLEARANCE=14).
		obstacles.set(lowNote, new Rect(95, 110, 10, 24));
		// Control note sits well inside the staff (bottom=115 < 136 - 14).
		obstacles.set(controlNote, new Rect(215, 100, 10, 15));
		resolver.resolve(anchors());
		// Low note pushes pedal top to 134 + 14 = 148 (+12px = 1.2 lines).
		expect(droppedLine).toBeCloseTo(1.2, 5);
		// Control note stays at natural line 0.
		expect(controlLine).toBe(0);
	});
});
