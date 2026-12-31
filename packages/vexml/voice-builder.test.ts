import { beforeEach, describe, expect, it } from 'bun:test';
import {
	Barline,
	type Chord,
	groupBeamRuns,
	type Measure,
	type Note,
} from '@stringsync/mdom';
import {
	BarNote,
	GhostNote,
	Stave,
	type StaveNote,
	Stem,
	type TabNote,
	type TabStave,
} from 'vexflow/core';
import { FakeLyricMark } from './fake-lyric-mark';
import type { ScoreReader, StaffVoice } from './score-reader';
import type { SpannerBuilder } from './spanner-builder';
import type { PendingStave } from './system-formatter';
import type { TabVoiceTranslator } from './tab-voice-translator';
import {
	type BuildNotesOptions,
	crossStaffStems,
	VoiceBuilder,
} from './voice-builder';
import type {
	VoiceTickablesOptions,
	VoiceTranslator,
} from './voice-translator';

describe('VoiceBuilder', () => {
	// The lead-note surface the builder reads: registry keys, tie/grace/chord-member
	// routing, and the beam markers groupBeamRuns folds (it reads number/text/isRest).
	const lead = (overrides: Record<string, unknown> = {}) =>
		({
			voice: '1',
			measureBeat: 0,
			ties: [],
			beams: [],
			tuplets: [],
			isGrace: false,
			isChordMember: false,
			isRest: false,
			...overrides,
		}) as unknown as Note;

	const chordOf = (l: Note, measureBeat: number) =>
		({ lead: l, notes: [l], measureBeat }) as unknown as Chord;

	const staffVoice = (
		chords: Chord[],
		beamChords: Chord[] | null = null,
	): StaffVoice => ({ chords, beamChords, run: beamChords ?? chords });

	const staveNote = (
		mods: unknown[] = [],
		heads = 1,
		built = 0,
		tuplets: unknown[] = [],
	) => {
		const note = {
			stemDirections: [] as number[],
			multipliers: [] as [number, number][],
			getModifiers: () => mods,
			getKeyProps: () => Array.from({ length: heads }, () => ({ line: 3 })),
			// `built` is the direction the note was constructed with (0: none settled yet).
			getStemDirection: () => note.stemDirections.at(-1) ?? built,
			setStemDirection: (direction: number) => {
				note.stemDirections.push(direction);
			},
			getTupletStack: () => tuplets,
			applyTickMultiplier: (numerator: number, denominator: number) => {
				note.multipliers.push([numerator, denominator]);
			},
		};
		return note as unknown as StaveNote & {
			stemDirections: number[];
			multipliers: [number, number][];
		};
	};

	// Real vexflow tickables: the builder groups them with instanceof, and a BarNote's
	// identity is what the divider assertions follow.
	const barNote = () => new BarNote();
	const ghostNote = () => new GhostNote('q');

	type TickablesCall = {
		chords: Chord[];
		clef: string;
		opts: VoiceTickablesOptions;
	};

	// The translator surface buildNotes drives. The default per-voice behavior mirrors
	// the real one's contract: one recorded note per chord, in chord order. softVoice
	// wraps without vexflow so each voice's tickables stay inspectable.
	const fakeTranslator = (
		tickablesFor?: (call: TickablesCall, voiceIndex: number) => unknown[],
	) => {
		const calls: TickablesCall[] = [];
		return {
			calls,
			tickables(chords: Chord[], clef: string, opts: VoiceTickablesOptions) {
				const call = { chords, clef, opts };
				calls.push(call);
				if (tickablesFor) {
					return tickablesFor(call, calls.length - 1);
				}
				return chords.map((chord) => {
					const note = staveNote();
					opts.record?.(chord.lead, note);
					return note;
				});
			},
			softVoice: (tickables: unknown[], softmaxFactor: number) => ({
				tickables,
				softmaxFactor,
			}),
		};
	};

	const fakeSpanners = () => {
		const order: string[] = [];
		const beamCalls: Array<{
			groups: unknown[];
			byLead: Map<Note, StaveNote>;
			stem: string | undefined;
			notesByLead: Map<Note, StaveNote[]> | undefined;
		}> = [];
		const tabBeamCalls: Array<{
			groups: unknown[];
			byTabLead: Map<Note, TabNote>;
		}> = [];
		const tupletCalls: Array<{ chords: Chord[]; map: Map<Note, unknown> }> = [];
		return {
			order,
			beamCalls,
			tabBeamCalls,
			tupletCalls,
			buildBeams(
				groups: unknown[],
				byLead: Map<Note, StaveNote>,
				opts: BuildBeamsOptions = {},
			) {
				order.push('beams');
				beamCalls.push({
					groups,
					byLead,
					stem: opts.defaultStem,
					notesByLead: opts.notesByLead,
				});
				return [{ built: 'beam' }];
			},
			buildTabBeams(groups: unknown[], byTabLead: Map<Note, TabNote>) {
				order.push('tabBeams');
				tabBeamCalls.push({ groups, byTabLead });
				return [{ built: 'tabBeam' }];
			},
			buildTuplets(chords: Chord[], map: Map<Note, unknown>) {
				order.push('tuplets');
				tupletCalls.push({ chords, map });
				return [{ built: 'tuplet' }];
			},
			buildTremolos() {
				return [];
			},
		};
	};

	const makeBuilder = (
		overrides: {
			translator?: unknown;
			tab?: unknown;
			spanners?: unknown;
			endBeat?: number;
			octaveShiftByNote?: Map<Note, number>;
			byLead?: Map<Note, StaveNote>;
			byTabLead?: Map<Note, TabNote>;
			staffVoices?: (staffNumber: string) => StaffVoice[];
		} = {},
	) =>
		new VoiceBuilder(
			(overrides.translator ?? fakeTranslator()) as VoiceTranslator,
			(overrides.tab ?? {}) as TabVoiceTranslator,
			{
				endBeatOf: () => overrides.endBeat ?? 0,
				measureBeatOf: (note: Note) => note.measureBeat,
				tiesOf: (note: Note) => note.ties,
				beamRuns: (notes: Note[]) => groupBeamRuns(notes),
				isChordMember: (note: Note) => note.isChordMember,
				isRhythmSlashed: () => false,
				ornamentsOf: () => [],
				staffVoices: (_voices: unknown, staffNumber: string) =>
					overrides.staffVoices?.(staffNumber) ?? [],
			} as unknown as ScoreReader,
			(overrides.spanners ?? fakeSpanners()) as unknown as SpannerBuilder,
			{
				softmaxFactor: 100,
				octaveShiftByNote: overrides.octaveShiftByNote ?? new Map(),
				byLead: overrides.byLead ?? new Map(),
				byTabLead: overrides.byTabLead ?? new Map(),
				byTabGhost: new Map(),
			},
		);

	let spanners: ReturnType<typeof fakeSpanners>;

	beforeEach(() => {
		spanners = fakeSpanners();
	});

	const stave = new Stave(0, 0, 100);
	const buildNotes = (
		builder: VoiceBuilder,
		voices: StaffVoice[],
		opts: BuildNotesOptions = {},
	) => builder.buildNotes(stave, 3, voices, 'treble', opts);

	it('records each built note into the shared registry and the pending stave', () => {
		const plain = lead();
		const tied = lead({ ties: [{}] });
		const grace = lead({ isGrace: true });
		const chords = [chordOf(plain, 0), chordOf(tied, 0), chordOf(grace, 0)];
		const byLead = new Map<Note, StaveNote>();
		const pending = buildNotes(makeBuilder({ byLead }), [
			staffVoice(chords, chords),
		]);

		expect(pending.stave).toBe(stave);
		expect(pending.row).toBe(3);
		expect(pending.isTab).toBe(false);
		expect(pending.staveNotes).toHaveLength(3);
		expect([...byLead.keys()]).toEqual([plain, tied, grace]);
		expect(pending.noteChords.map((n) => n.chord.lead)).toEqual([plain, tied]);
		expect(pending.graceChords.map((n) => n.chord.lead)).toEqual([grace]);
		expect([...pending.tiedNotes]).toEqual([byLead.get(tied) as StaveNote]);
		expect(pending.tupletChords).toEqual([chords]);
		expect(pending.tabChords).toEqual([]);
		expect(pending.midBars).toEqual([]);
	});

	it('floors the voice run-out beat at the meter', () => {
		const translator = fakeTranslator();
		const builder = makeBuilder({ translator, endBeat: 3 });
		buildNotes(builder, [staffVoice([])], { meterFloor: 4 });
		buildNotes(builder, [staffVoice([])], { meterFloor: 2 });
		expect(translator.calls.map((c) => c.opts.endBeat)).toEqual([4, 3]);
	});

	it('offsets each note by the clef octave plus its own octave-shift span', () => {
		const shifted = lead();
		const unshifted = lead();
		const translator = fakeTranslator();
		buildNotes(
			makeBuilder({
				translator,
				octaveShiftByNote: new Map([[shifted, 2]]),
			}),
			[staffVoice([])],
			{ clefOctaveShift: 1 },
		);
		const { octaveShiftOf } = translator.calls[0]?.opts ?? {};
		expect(octaveShiftOf?.(shifted)).toBe(3);
		expect(octaveShiftOf?.(unshifted)).toBe(1);
	});

	it('auto-stems a lone voice and stems shared-stave voices apart', () => {
		const translator = fakeTranslator();
		const builder = makeBuilder({ translator });
		buildNotes(builder, [staffVoice([])]);
		buildNotes(builder, [
			staffVoice([], []),
			staffVoice([], []),
			staffVoice([]),
		]);
		expect(translator.calls.map((c) => c.opts.defaultStem)).toEqual([
			undefined,
			'up',
			'down',
			'down',
		]);
	});

	it('routes mid-measure dividers and clef glyphs through the first voice only', () => {
		const translator = fakeTranslator();
		const barlines = [
			{
				beat: 1,
				style: 'dashed',
				source: new Barline(),
			},
		];
		const midClefs = [
			{
				beat: 1,
				clef: 'bass',
				annotation: undefined,
				size: { size: 'small' as const, scale: 1 },
				glyph: null,
			},
		];
		makeBuilder({ translator }).buildNotes(
			stave,
			0,
			[staffVoice([]), staffVoice([])],
			'treble',
			{ barlines, midClefs },
		);
		const [first, second] = translator.calls;
		expect(first?.opts.barlines).toBe(barlines);
		expect(first?.opts.drawMidClefs).toEqual(new Set(midClefs));
		expect(second?.opts.barlines).toEqual([]);
		expect(second?.opts.drawMidClefs).toEqual(new Set());
		expect(second?.opts.midClefs).toBe(midClefs);
	});

	it('queues every divider with its source for geometry and custom painting', () => {
		const custom = barNote();
		const styled = barNote();
		const customSource = new Barline();
		const styledSource = new Barline();
		// The real translator interleaves BarNotes with the notes, in barline order.
		const translator = fakeTranslator(() => [custom, styled]);
		const pending = makeBuilder({ translator }).buildNotes(
			stave,
			0,
			[staffVoice([])],
			'treble',
			{
				barlines: [
					{ beat: 1, style: 'dashed', source: customSource },
					{ beat: 2, style: 'light-light', source: styledSource },
				],
			},
		);
		expect(pending.midBars).toEqual([
			{ note: custom, style: 'dashed', source: customSource },
			{ note: styled, style: 'light-light', source: styledSource },
		]);
	});

	it('stacks a later voice’s verses beneath the rows already used', () => {
		const upper = new FakeLyricMark(1, {});
		const low = new FakeLyricMark(0, {});
		const translator = fakeTranslator(({ opts, chords }, voiceIndex) =>
			chords.map((chord) => {
				const note = staveNote(voiceIndex === 0 ? [upper] : [low]);
				opts.record?.(chord.lead, note);
				return note;
			}),
		);
		buildNotes(makeBuilder({ translator }), [
			staffVoice([chordOf(lead(), 0)]),
			staffVoice([chordOf(lead({ voice: '2' }), 0)]),
		]);
		// Voice 1 used rows 0-1, so voice 2's first verse starts on row 2.
		expect(upper.verseIndex).toBe(1);
		expect(low.verseIndex).toBe(2);
	});

	it('plans beam groups off the beam-owning staff and keeps the voice stem', () => {
		const begin = lead({ beams: [{ number: '1', text: 'begin' }] });
		const end = lead({ beams: [{ number: '1', text: 'end' }] });
		const pending = buildNotes(makeBuilder(), [
			staffVoice([], [chordOf(begin, 0), chordOf(end, 0)]),
			// beamChords is null on the staves that don't own the voice, so no plan here.
			staffVoice([], null),
		]);
		expect(pending.beamPlans).toEqual([
			{
				groups: [{ notes: [begin, end], breaksAfter: [] }],
				defaultStem: 'up',
			},
		]);
		expect(pending.beams).toEqual([]);
	});

	const pendingStave = (over: Partial<PendingStave>): PendingStave => ({
		stave,
		row: 0,
		isTab: false,
		vexVoices: [],
		beams: [],
		beamPlans: [],
		tuplets: [],
		tremolos: [],
		tupletChords: [],
		staveNotes: [],
		tiedNotes: new Set(),
		noteChords: [],
		graceChords: [],
		tabChords: [],
		graceTabChords: [],
		midBars: [],
		...over,
	});

	const beamPlan = (notes: Note[], defaultStem?: 'up' | 'down') => ({
		groups: [{ notes, breaksAfter: [] }],
		defaultStem,
	});

	it('builds queued beams then tuplets, consuming both plans', () => {
		const a = lead();
		const b = lead();
		const noteA = staveNote();
		const noteB = staveNote();
		const byLead = new Map<Note, StaveNote>([
			[a, noteA],
			[b, noteB],
		]);
		const chords = [chordOf(a, 0), chordOf(b, 0)];
		const pending = pendingStave({
			staveNotes: [noteA, noteB],
			beamPlans: [beamPlan([a, b])],
			tupletChords: [chords],
		});
		const builder = makeBuilder({ spanners, byLead });
		builder.buildPartBeams([pending]);

		// Tuplets after beams, never before: a tuplet hides its bracket when its notes
		// are already beamed.
		expect(spanners.order).toEqual(['beams', 'tuplets']);
		expect(pending.beams as unknown[]).toEqual([{ built: 'beam' }]);
		expect(pending.tuplets as unknown[]).toEqual([{ built: 'tuplet' }]);
		expect(pending.beamPlans).toEqual([]);
		expect(pending.tupletChords).toEqual([]);
		expect(spanners.tupletCalls[0]?.chords).toBe(chords);
		// A same-stave group keeps auto-stemming: no forced directions, no cross-stave set.
		expect(spanners.beamCalls[0]?.stem).toBeUndefined();
		expect(noteA.stemDirections).toEqual([]);
		expect(builder.crossStaveNotes().size).toBe(0);
	});

	it('stems a single-voice cross-staff group inward, marking all stems as crossing the gap', () => {
		const a = lead();
		const b = lead();
		const noteA = staveNote();
		const noteB = staveNote();
		const byLead = new Map<Note, StaveNote>([
			[a, noteA],
			[b, noteB],
		]);
		const top = pendingStave({
			staveNotes: [noteA],
			beamPlans: [beamPlan([a, b])],
		});
		const bottom = pendingStave({ row: 1, staveNotes: [noteB] });
		const builder = makeBuilder({ spanners, byLead });
		builder.buildPartBeams([top, bottom]);

		expect(noteA.stemDirections).toEqual([Stem.DOWN]);
		expect(noteB.stemDirections).toEqual([Stem.UP]);
		expect(spanners.beamCalls[0]?.stem).toBeUndefined();
		expect([...builder.crossStaveNotes()]).toEqual([noteA, noteB]);
	});

	it('stems a single-voice cross-staff group inward regardless of which stave holds more chords', () => {
		const a = lead();
		const b = lead();
		const c = lead();
		const noteA = staveNote();
		const noteB = staveNote();
		const noteC = staveNote();
		const spanners = fakeSpanners();
		const builder = makeBuilder({
			spanners,
			byLead: new Map([
				[a, noteA],
				[b, noteB],
				[c, noteC],
			]),
		});
		builder.buildPartBeams([
			pendingStave({ staveNotes: [noteB] }),
			pendingStave({
				row: 1,
				staveNotes: [noteA, noteC],
				beamPlans: [beamPlan([a, b, c])],
			}),
		]);

		expect(noteA.stemDirections).toEqual([Stem.UP]);
		expect(noteB.stemDirections).toEqual([Stem.DOWN]);
		expect(noteC.stemDirections).toEqual([Stem.UP]);
		expect(spanners.beamCalls[0]?.stem).toBeUndefined();
		expect([...builder.crossStaveNotes()]).toEqual([noteA, noteB, noteC]);
	});

	it('sides a split chord with the stave holding most of its noteheads', () => {
		const main = lead({ measureBeat: 1 });
		const next = lead({ measureBeat: 2 });
		const member = lead({ measureBeat: 1, isChordMember: true });
		// Beat 1 puts one notehead on the bottom stave and three on the top, so it sides with
		// the top, and beat 2's lone bottom note only ties it: the group stems down.
		const mainNote = staveNote();
		const halfNote = staveNote([], 3);
		const nextNote = staveNote();
		const spanners = fakeSpanners();
		const builder = makeBuilder({
			spanners,
			byLead: new Map([
				[main, mainNote],
				[next, nextNote],
			]),
		});
		builder.buildPartBeams([
			pendingStave({
				staveNotes: [halfNote],
				noteChords: [{ note: halfNote, chord: chordOf(member, 1) }],
			}),
			pendingStave({
				row: 1,
				staveNotes: [mainNote, nextNote],
				beamPlans: [beamPlan([main, next])],
			}),
		]);

		expect(spanners.beamCalls[0]?.stem).toBe('down');
	});

	it('leaves a note built with the group’s stem alone', () => {
		const a = lead();
		const b = lead();
		const noteA = staveNote([], 1, Stem.DOWN);
		const noteB = staveNote([], 1, Stem.UP);
		const builder = makeBuilder({
			spanners,
			byLead: new Map([
				[a, noteA],
				[b, noteB],
			]),
		});
		builder.buildPartBeams([
			pendingStave({ staveNotes: [noteA], beamPlans: [beamPlan([a, b])] }),
			pendingStave({ row: 1, staveNotes: [noteB] }),
		]);

		// Already pointing inward: a re-stem would only rebuild the noteheads.
		expect(noteA.stemDirections).toEqual([]);
		expect(noteB.stemDirections).toEqual([]);
		expect(spanners.beamCalls[0]?.stem).toBeUndefined();
	});

	it('plans a cross-staff group’s stems before either staff is built', () => {
		const begin = lead({ staff: '1', beams: [{ number: '1', text: 'begin' }] });
		const member = lead({ staff: '2', isChordMember: true });
		const other = lead({ staff: '2', isChordMember: true });
		const end = lead({ staff: '2', beams: [{ number: '1', text: 'end' }] });
		const first = {
			lead: begin,
			notes: [begin, member, other],
		} as unknown as Chord;
		const last = { lead: end, notes: [end] } as unknown as Chord;
		const translator = fakeTranslator();
		const builder = makeBuilder({
			translator,
			staffVoices: (staff) =>
				staff === '1' ? [staffVoice([first], [first, last])] : [],
		});
		builder.planStems({} as Measure, ['1', '2']);
		buildNotes(builder, [staffVoice([first])]);

		// Both chords hold most of their noteheads on the bottom stave: the stems rise from it.
		const stemOf = translator.calls[0]?.opts.stemOf;
		expect([begin, member, other, end].map((note) => stemOf?.(note))).toEqual([
			'up',
			'up',
			'up',
			'up',
		]);
	});

	it('stems an unplaced cross-staff beamed tuplet upward even when most notes sit on the upper stave', () => {
		const a = lead({
			staff: '2',
			beams: [{ number: '1', text: 'begin' }],
			tuplets: [{ number: '1', tupletType: 'start', placement: null }],
		});
		const b = lead({
			staff: '1',
			beams: [{ number: '1', text: 'continue' }],
		});
		const c = lead({
			staff: '1',
			beams: [{ number: '1', text: 'end' }],
			tuplets: [{ number: '1', tupletType: 'stop', placement: null }],
		});
		const noteA = staveNote();
		const noteB = staveNote();
		const noteC = staveNote();
		const chordA = chordOf(a, 0);
		const chordB = chordOf(b, 1);
		const chordC = chordOf(c, 2);
		const chords = [chordA, chordB, chordC];
		const translator = fakeTranslator();
		const planBuilder = makeBuilder({
			translator,
			staffVoices: (staff) =>
				staff === '1' ? [staffVoice([chordB, chordC], chords)] : [],
		});
		planBuilder.planStems({} as Measure, ['1', '2']);
		buildNotes(planBuilder, [staffVoice([chordB, chordC])]);
		const stemOf = translator.calls[0]?.opts.stemOf;
		expect([a, b, c].map((note) => stemOf?.(note))).toEqual(['up', 'up', 'up']);

		const builder = makeBuilder({
			spanners,
			byLead: new Map([
				[a, noteA],
				[b, noteB],
				[c, noteC],
			]),
		});
		builder.buildPartBeams([
			pendingStave({
				staveNotes: [noteB, noteC],
				beamPlans: [beamPlan([a, b, c])],
				tupletChords: [chords],
			}),
			pendingStave({ row: 1, staveNotes: [noteA] }),
		]);
		expect(spanners.beamCalls[0]?.stem).toBe('up');
		expect(noteA.stemDirections).toEqual([Stem.UP]);
		expect(noteB.stemDirections).toEqual([Stem.UP]);
		expect(noteC.stemDirections).toEqual([Stem.UP]);
		expect([...builder.crossStaveNotes()]).toEqual([noteA]);
	});

	it('does not force upward stems on a cross-staff beamed tuplet with explicit placement="below"', () => {
		const a = lead({
			staff: '2',
			beams: [{ number: '1', text: 'begin' }],
			tuplets: [{ number: '1', tupletType: 'start', placement: 'below' }],
		});
		const b = lead({
			staff: '1',
			beams: [{ number: '1', text: 'continue' }],
		});
		const c = lead({
			staff: '1',
			beams: [{ number: '1', text: 'end' }],
			tuplets: [{ number: '1', tupletType: 'stop', placement: null }],
		});
		const noteA = staveNote();
		const noteB = staveNote();
		const noteC = staveNote();
		const chords = [chordOf(a, 0), chordOf(b, 1), chordOf(c, 2)];
		const builder = makeBuilder({
			spanners,
			byLead: new Map([
				[a, noteA],
				[b, noteB],
				[c, noteC],
			]),
		});
		builder.buildPartBeams([
			pendingStave({
				staveNotes: [noteB, noteC],
				beamPlans: [beamPlan([a, b, c])],
				tupletChords: [chords],
			}),
			pendingStave({ row: 1, staveNotes: [noteA] }),
		]);
		expect(spanners.beamCalls[0]?.stem).toBeUndefined();
		expect(noteA.stemDirections).toEqual([Stem.UP]);
		expect(noteB.stemDirections).toEqual([Stem.DOWN]);
		expect(noteC.stemDirections).toEqual([Stem.DOWN]);
	});

	it('hands the translator a lone voice’s same-staff unstemmed beam groups', () => {
		const begin = lead({ staff: '1', beams: [{ number: '1', text: 'begin' }] });
		const end = lead({ staff: '1', beams: [{ number: '1', text: 'end' }] });
		const stemmed = lead({
			staff: '1',
			stem: 'up',
			beams: [{ number: '1', text: 'begin' }],
		});
		const close = lead({ staff: '1', beams: [{ number: '1', text: 'end' }] });
		const chords = [begin, end, stemmed, close].map((l) => chordOf(l, 0));
		const translator = fakeTranslator();
		buildNotes(makeBuilder({ translator }), [staffVoice(chords, chords)]);

		// The written <stem> keeps the second group's notes their own.
		expect(translator.calls[0]?.opts.autoBeams).toEqual([[begin, end]]);
	});

	it('honors a shared-stave voice’s up stem across the staves', () => {
		const a = lead();
		const b = lead();
		const noteA = staveNote();
		const noteB = staveNote();
		const builder = makeBuilder({
			spanners,
			byLead: new Map([
				[a, noteA],
				[b, noteB],
			]),
		});
		builder.buildPartBeams([
			pendingStave({
				staveNotes: [noteA],
				beamPlans: [beamPlan([a, b], 'up')],
			}),
			pendingStave({ row: 1, staveNotes: [noteB] }),
		]);
		expect(noteA.stemDirections).toEqual([Stem.UP]);
		expect(spanners.beamCalls[0]?.stem).toBe('up');
	});

	it('orders a split chord’s halves top staff first for the beam', () => {
		const main = lead({ measureBeat: 1 });
		const next = lead({ measureBeat: 2 });
		const member = lead({ measureBeat: 1, isChordMember: true });
		const mainNote = staveNote();
		const halfNote = staveNote();
		const nextNote = staveNote();
		const builder = makeBuilder({
			spanners,
			byLead: new Map([
				[main, mainNote],
				[next, nextNote],
			]),
		});
		const top = pendingStave({
			staveNotes: [halfNote],
			noteChords: [{ note: halfNote, chord: chordOf(member, 1) }],
		});
		const bottom = pendingStave({
			row: 1,
			staveNotes: [mainNote, nextNote],
			beamPlans: [beamPlan([main, next])],
		});
		builder.buildPartBeams([top, bottom]);

		const notesByLead = spanners.beamCalls[0]?.notesByLead;
		expect(notesByLead?.get(main)).toEqual([halfNote, mainNote]);
		expect(notesByLead?.has(next)).toBe(false);
		// Both halves stem with the group, so neither draws a flag beside the beam.
		expect(halfNote.stemDirections).toEqual([Stem.DOWN]);
		expect(mainNote.stemDirections).toEqual([Stem.DOWN]);
	});

	it('records struck tab notes into the shared tab registry and skips ghosts', () => {
		const rest = lead({ isRest: true });
		const struck = lead();
		const grace = lead({ isGrace: true });
		const ghost = ghostNote();
		const byTabLead = new Map<Note, TabNote>();
		const tuning = [64, 59, 55];
		const tab = {
			hasStems: () => false,
			tickables: (
				chords: Chord[],
				gotTuning: number[] | null,
				{ record }: { record?: (l: Note, tickable: unknown) => void },
			) => {
				expect(gotTuning).toBe(tuning);
				return chords.map((chord) => {
					const tickable = chord.lead.isRest ? ghost : staveNote();
					record?.(chord.lead, tickable);
					return tickable;
				});
			},
		};
		const voice = staffVoice([
			chordOf(rest, 0),
			chordOf(struck, 0),
			chordOf(grace, 0),
		]);
		const pending = makeBuilder({
			tab,
			spanners,
			byTabLead,
		}).buildTabNotes({} as TabStave, 2, [voice], tuning);

		expect(pending.isTab).toBe(true);
		expect(pending.row).toBe(2);
		expect([...byTabLead.keys()]).toEqual([struck, grace]);
		expect(pending.tabChords.map((t) => t.chord.lead)).toEqual([struck]);
		expect(pending.graceTabChords.map((t) => t.chord.lead)).toEqual([grace]);
		expect(pending.staveNotes).toEqual([]);
		expect(pending.noteChords).toEqual([]);
		// The tab tuplets are built (rescaling ticks) over EVERY tickable, ghosts
		// included, but discarded: the bracket draws on the notation staff.
		expect(spanners.tupletCalls[0]?.chords).toBe(voice.chords);
		expect(spanners.tupletCalls[0]?.map.get(rest)).toBe(ghost);
		expect(pending.tuplets).toEqual([]);
		expect(pending.tupletChords).toEqual([]);
		const withBrackets = makeBuilder({
			tab,
			spanners,
			byTabLead,
		}).buildTabNotes({} as TabStave, 2, [voice], tuning, true);
		expect(withBrackets.tuplets).toHaveLength(1);
		expect(spanners.tabBeamCalls).toHaveLength(0);
		expect(pending.beams).toEqual([]);
	});

	it('builds tab beams before tuplets when tab stems are enabled', () => {
		const spanners = fakeSpanners();
		const byTabLead = new Map<Note, TabNote>();
		const first = lead();
		const second = lead();
		const tab = {
			hasStems: () => true,
			tickables: (
				chords: Chord[],
				_tuning: number[] | null,
				{ record }: { record?: (l: Note, tickable: unknown) => void },
			) =>
				chords.map((chord) => {
					const tickable = staveNote();
					record?.(chord.lead, tickable);
					return tickable;
				}),
		};
		const voice = staffVoice([chordOf(first, 0), chordOf(second, 0.5)]);
		const pending = makeBuilder({
			tab,
			spanners,
			byTabLead,
		}).buildTabNotes({} as TabStave, 1, [voice], [64, 59, 55]);

		expect(spanners.order).toEqual(['tabBeams', 'tuplets']);
		expect(spanners.tabBeamCalls).toHaveLength(1);
		expect(spanners.tabBeamCalls[0]?.byTabLead).toBe(byTabLead);
		expect(pending.beams as unknown[]).toEqual([{ built: 'tabBeam' }]);
	});

	it('wraps every voice at the shared softmax factor', () => {
		const pending = buildNotes(makeBuilder(), [staffVoice([]), staffVoice([])]);
		expect(
			(pending.vexVoices as unknown as Array<{ softmaxFactor: number }>).map(
				(v) => v.softmaxFactor,
			),
		).toEqual([100, 100]);
	});

	it('scales ticks for unbracketed time-modification notes and skips tupleted ones', () => {
		const scaledLead = lead({ timeModification: { actual: 3, normal: 2 } });
		const tupletedLead = lead({ timeModification: { actual: 3, normal: 2 } });
		const scaledNote = staveNote();
		const tupletedNote = staveNote([], 1, 0, [{ built: 'tuplet' }]);
		const noteByLead = new Map<Note, StaveNote>([
			[scaledLead, scaledNote],
			[tupletedLead, tupletedNote],
		]);
		let voiceBuilds = 0;
		const translator = {
			tickables(chords: Chord[], _clef: string, opts: VoiceTickablesOptions) {
				return chords.map((chord) => {
					const note = noteByLead.get(chord.lead) ?? staveNote();
					opts.record?.(chord.lead, note);
					return note;
				});
			},
			softVoice(tickables: unknown[], softmaxFactor: number) {
				voiceBuilds++;
				return {
					getTickables: () => tickables,
					softmaxFactor,
				};
			},
		};
		const noTuplets = {
			buildBeams: () => [],
			buildTuplets: () => [],
			buildTremolos: () => [],
		};
		const builder = makeBuilder({ translator, spanners: noTuplets });
		const chords = [chordOf(scaledLead, 0), chordOf(tupletedLead, 1)];
		const pending = buildNotes(builder, [staffVoice(chords, chords)], {
			polymetreRatio: { actual: 3, normal: 2 },
		});
		expect(voiceBuilds).toBe(1);

		builder.buildPartBeams([pending]);

		expect(scaledNote.multipliers).toEqual([[2, 3]]);
		expect(tupletedNote.multipliers).toEqual([]);
		expect(voiceBuilds).toBe(2);
	});

	it('propagates explicit stems across every staff of beamed and unbeamed cross-staff chords', () => {
		const s1a = lead({
			staff: '1',
			stem: 'up',
			beams: [{ number: '1', text: 'begin' }],
		});
		const s2a = lead({ staff: '2', isChordMember: true });
		const s3a = lead({ staff: '3', isChordMember: true });
		const s2b = lead({
			staff: '2',
			stem: 'up',
			beams: [{ number: '1', text: 'end' }],
		});
		const s1b = lead({ staff: '1', isChordMember: true });
		const s3b = lead({ staff: '3', isChordMember: true });
		const u1 = lead({ staff: '1', stem: 'up' });
		const u2 = lead({ staff: '2', isChordMember: true });
		const u3 = lead({ staff: '3', isChordMember: true });
		const chords = [
			{ lead: s1a, notes: [s1a, s2a, s3a], measureBeat: 0 },
			{ lead: s2b, notes: [s2b, s1b, s3b], measureBeat: 0.5 },
			{ lead: u1, notes: [u1, u2, u3], measureBeat: 1 },
		] as unknown as Chord[];
		const reader = {
			staffVoices: (_m: Measure, staff: string) =>
				staff === '1' ? [staffVoice(chords, chords)] : [],
			beamRuns: (notes: Note[]) => groupBeamRuns(notes),
			ornamentsOf: () => [],
		} as unknown as ScoreReader;

		const stems = crossStaffStems(reader, {} as Measure, ['1', '2', '3']);
		expect(
			[s1a, s2a, s3a, s2b, s1b, s3b, u1, u2, u3].map((note) => stems.get(note)),
		).toEqual(['up', 'up', 'up', 'up', 'up', 'up', 'up', 'up', 'up']);
	});

	it('assigns a consistent stem direction to unstemmed unbeamed cross-staff chords regardless of XML note order', () => {
		const a1 = lead({ staff: '1' });
		const a2 = lead({ staff: '2', isChordMember: true });
		const a3 = lead({ staff: '3', isChordMember: true });
		const b3 = lead({ staff: '3' });
		const b2 = lead({ staff: '2', isChordMember: true });
		const b1 = lead({ staff: '1', isChordMember: true });
		const chords = [
			{ lead: a1, notes: [a1, a2, a3], measureBeat: 0 },
			{ lead: b3, notes: [b3, b2, b1], measureBeat: 0.5 },
		] as unknown as Chord[];
		const reader = {
			staffVoices: (_m: Measure, staff: string) =>
				staff === '1' ? [staffVoice(chords, chords)] : [],
			beamRuns: (notes: Note[]) => groupBeamRuns(notes),
			ornamentsOf: () => [],
		} as unknown as ScoreReader;

		const stems = crossStaffStems(reader, {} as Measure, ['1', '2', '3']);
		expect(stems.get(a1)).toBe('down');
		expect(stems.get(a2)).toBe('down');
		expect(stems.get(a3)).toBe('down');
		expect(stems.get(b3)).toBe('down');
		expect(stems.get(b2)).toBe('down');
		expect(stems.get(b1)).toBe('down');
	});
});

interface BuildBeamsOptions {
	defaultStem?: string;
	notesByLead?: Map<Note, StaveNote[]>;
}
