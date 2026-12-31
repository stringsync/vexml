import type { Note as MNote, Part } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { DEFAULT_TEMPO_BPM } from './constants';
import { isCueNote } from './cue-note';
import { ExpressionResolver } from './expression-resolver';
import {
	type FermataHold,
	fermataHoldRatio,
	fermataHolds,
} from './fermata-hold';
import type { Gaps } from './gaps';
import type { RawNote } from './geometry-collector';
import { MeasureSequenceIterator } from './measure-sequence-iterator';
import { MNoteFacts } from './mnote-facts';
import type { Note, NoteKey } from './note';
import { expandOrnament } from './ornament-playback';
import { type MeasurePedalMark, readPartPedals } from './part-directions';
import type { NoteExpression, PedalEvent } from './playback-expression';
import type { RawGeometry } from './score-drawer';
import type { ScoreReader, Swing } from './score-reader';
import {
	type Jump,
	type MeasureInfo,
	Sequence,
	type SequenceInput,
	type SequenceModel,
	type SequenceNote,
	type Step,
	type TempoChange,
	type TempoCue,
} from './sequence';
import {
	SequencePlacer,
	type SequenceSkeleton,
	type StepSkeleton,
} from './sequence-placer';
import { SoundingNotes } from './sounding-notes';
import { StavePlan, type StaveVisibility } from './stave-plan';
import { SwingWarp } from './swing-warp';
import { TempoMap, type TempoSegment } from './tempo-map';
import { type TempoPass, TempoPlanner } from './tempo-planner';
import { Timeline, type TimelineNote, type TimelineStep } from './timeline';

const BEAT_EPSILON = 1e-6;
// Fallback grace duration when make-time and steal-time-* are all absent (MuseScore's acciaccatura).
const GRACE_MS = 65;

type Span = { onset: number; end: number };

type UnrolledPass = TempoPass & { readonly fineEndBeat?: number };

// What buildInput asks of every note, read off the document once.
type NoteRead = { grace: boolean; chordMember: boolean; voice: string };

const EMPTY_GEOMETRY: RawGeometry = {
	bounds: new Rect(0, 0, 0, 0),
	notes: [],
	measures: [],
	chordDiagrams: [],
};

/*
 * Builds the playback timeline: bridges the parsed document (onsets, meter, tempo, repeats, ties)
 * and the engraved geometry (note x, system boxes) into `SequenceInput`, then assembles the
 * `Sequence` from it, expanding repeats/voltas into playback order via MeasureSequenceIterator.
 * `createFromInput` is public so tests drive the assembly through the pure data seam.
 */
export class SequenceFactory {
	constructor(
		private readonly reader: ScoreReader,
		private readonly gaps: Gaps,
	) {}

	/* Build the timeline for a rendered score: the parsed parts give onsets/meter/tempo/repeats/
	 * ties, the geometry gives note x and system boxes, and `notesByMnote` ties active notes to the
	 * same identities hit-testing returns (ElementIndex.noteLookup). */
	create(
		parts: Part[],
		geometry: RawGeometry,
		notesByMnote: ReadonlyMap<NoteKey, Note>,
		playbackOnlyNotes: readonly RawNote[] = [],
		staves?: StavePlan,
	): Sequence {
		const effectiveGeometry =
			playbackOnlyNotes.length > 0
				? { ...geometry, notes: [...geometry.notes, ...playbackOnlyNotes] }
				: geometry;
		const unpositioned =
			playbackOnlyNotes.length > 0
				? new Set(playbackOnlyNotes.map((rn) => rn.mnote))
				: undefined;
		return this.createFromInput(
			this.buildInput(
				parts,
				effectiveGeometry,
				notesByMnote,
				(mnote) => notesByMnote.get(mnote)?.isSwingExempt() ?? null,
				undefined,
				unpositioned,
				staves,
			),
		);
	}

	/* Rebuild a timeline from its model (Sequence.model), its note indexes resolved against
	 * `notes`, the score's notes in index order. */
	restore(model: SequenceModel, notes: readonly Note[]): Sequence {
		const tempo = new TempoMap(model.segments);
		const steps: Step[] = [];
		const firstStepOfNote = new Map<Note, number>();
		const firstStepOfMeasure = new Map<number, number>();
		for (const [i, step] of model.steps.entries()) {
			const active = step.active.flatMap((n) => notes[n] ?? []);
			steps.push({
				index: i,
				measureIndex: step.measureIndex,
				startBeat: step.startBeat,
				endBeat: step.endBeat,
				startMs: tempo.msAt(step.startBeat),
				endMs: tempo.msAt(step.endBeat),
				x: step.x,
				glideToX: step.glideToX,
				systemRect: step.systemRect,
				...(step.gap ? { gap: step.gap } : {}),
				active,
			});
			for (const note of active) {
				if (!firstStepOfNote.has(note)) {
					firstStepOfNote.set(note, i);
				}
			}
			if (!firstStepOfMeasure.has(step.measureIndex)) {
				firstStepOfMeasure.set(step.measureIndex, i);
			}
		}
		const tiedFrom = new Map<Note, Note>();
		for (const [n, from] of model.ties) {
			const note = notes[n];
			const prior = notes[from];
			if (note && prior) {
				tiedFrom.set(note, prior);
			}
		}
		const pedals: PedalEvent[] = (model.pedals ?? []).map((p) => ({
			partId: p.partId,
			beat: p.beat,
			timeMs: tempo.msAt(p.beat),
			pedal: p.pedal,
			depth: p.depth,
		}));
		return new Sequence(
			steps,
			tempo,
			model.durationBeats,
			model.measureCount,
			tiedFrom,
			firstStepOfNote,
			firstStepOfMeasure,
			pedals,
			new Map(model.multiRests ?? []),
		);
	}

	/* Assemble a Sequence from the pure data seam (what unit tests drive). */
	createFromInput(input: SequenceInput): Sequence {
		return new SequencePlacer(this.skeletonOf(input), new Map()).placeInput(
			input,
		);
	}

	/* Begin the timeline of a score drawn a system at a time: the placer places it on the
	 * geometry at hand now, and again on each system's drawn geometry later. `geometry` names
	 * every note that sounds (the layout's plan has them all, see ProvisionalGeometry). */
	begin(
		parts: Part[],
		geometry: RawGeometry,
		notesByMnote: ReadonlyMap<NoteKey, Note>,
		playbackOnlyNotes: readonly RawNote[] = [],
		staves?: StavePlan,
	): SequencePlacer {
		const effectiveGeometry =
			playbackOnlyNotes.length > 0
				? { ...geometry, notes: [...geometry.notes, ...playbackOnlyNotes] }
				: geometry;
		const unpositioned =
			playbackOnlyNotes.length > 0
				? new Set(playbackOnlyNotes.map((rn) => rn.mnote))
				: undefined;
		const input = this.buildInput(
			parts,
			effectiveGeometry,
			notesByMnote,
			(mnote) => notesByMnote.get(mnote)?.isSwingExempt() ?? null,
			undefined,
			unpositioned,
			staves,
		);
		return new SequencePlacer(this.skeletonOf(input), notesByMnote);
	}

	// Everything of the timeline but where its steps stand: the passes in playback order, each
	// step's beats and the notes that start and sound in it, the tempo map and the ties.
	private skeletonOf(input: SequenceInput): SequenceSkeleton {
		const notesByMeasure = new Map<number, SequenceNote[]>();
		for (const note of input.notes) {
			const list = notesByMeasure.get(note.measureIndex);
			if (list) {
				list.push(note);
			} else {
				notesByMeasure.set(note.measureIndex, [note]);
			}
		}

		// Walk the measure passes in playback order, collecting each note occurrence's absolute
		// [startBeat, endBeat) interval plus the onsets that seed steps.
		type Interval = { note: Note; startBeat: number; endBeat: number };
		type Onset = {
			measureIndex: number;
			kind: StepSkeleton['kind'];
			notes: Note[];
		};
		const intervals: Interval[] = [];
		const onsets = new Map<number, Onset>();
		const ends: Array<{ beat: number; measureIndex: number }> = [];
		const pedalsByMeasure = new Map<number, MeasurePedalMark[]>();
		for (const mark of input.pedals ?? []) {
			const list = pedalsByMeasure.get(mark.measureIndex) ?? [];
			list.push(mark);
			pedalsByMeasure.set(mark.measureIndex, list);
		}
		const pedalBeats: Array<{
			partId: string;
			beat: number;
			pedal: PedalEvent['pedal'];
			depth: number;
		}> = [];
		const { passes, segments, totalBeats } = this.unroll(input.measures);
		// Where each gap ends, so its step ends there even when the measure after it opens with
		// nothing drawn (a tab stave's rest): the gap plays exactly gapMs.
		const gapEnds: Array<{ beat: number; measureIndex: number }> = [];
		for (const [
			p,
			{ measure, startBeat: measureStart, playedBeats, fineEndBeat },
		] of passes.entries()) {
			// A gap has no notes to seed a step, so its step is synthesized here, spanning the
			// measure with nothing active: the cursor glides across its box and everything
			// sounding before it stops.
			if (measure.gapMs !== undefined) {
				onsets.set(measureStart, {
					measureIndex: measure.index,
					kind: 'gap',
					notes: [],
				});
				const next = passes[p + 1];
				if (next) {
					gapEnds.push({
						beat: next.startBeat,
						measureIndex: next.measure.index,
					});
				}
				continue;
			}
			for (const mark of pedalsByMeasure.get(measure.index) ?? []) {
				if (
					fineEndBeat !== undefined &&
					mark.measureBeat >= playedBeats - BEAT_EPSILON
				) {
					continue;
				}
				pedalBeats.push({
					partId: mark.partId,
					beat: measureStart + mark.measureBeat,
					pedal: mark.pedal,
					depth: mark.depth,
				});
			}
			let hasNotes = false;
			let hasOnsetAtStart = false;
			for (const sn of notesByMeasure.get(measure.index) ?? []) {
				let noteBeats = sn.beats;
				if (fineEndBeat !== undefined) {
					if (sn.measureBeat >= playedBeats - BEAT_EPSILON) {
						continue;
					}
					if (
						fineEndBeat > measure.beats + BEAT_EPSILON &&
						sn.measureBeat + sn.beats >= measure.beats - BEAT_EPSILON
					) {
						noteBeats = playedBeats - sn.measureBeat;
					} else {
						noteBeats = Math.min(sn.beats, playedBeats - sn.measureBeat);
					}
					if (noteBeats <= BEAT_EPSILON) {
						continue;
					}
				}
				hasNotes = true;
				const startBeat = measureStart + sn.measureBeat;
				if (sn.measureBeat <= BEAT_EPSILON) {
					hasOnsetAtStart = true;
				}
				if (!sn.silent) {
					intervals.push({
						note: sn.note,
						startBeat,
						endBeat: startBeat + noteBeats,
					});
					ends.push({
						beat: startBeat + noteBeats,
						measureIndex: measure.index,
					});
				}
				const existing = onsets.get(startBeat);
				if (existing) {
					existing.notes.push(sn.note);
				} else {
					onsets.set(startBeat, {
						measureIndex: measure.index,
						kind: 'notes',
						notes: [sn.note],
					});
				}
			}
			// Measures with no drawn notes (empty bars, multi-measure rests, rest-only TAB bars,
			// empty measure repeats, or cue-only bars) still need a measure-anchored step so the
			// cursor traverses their own box and click-to-time resolves anywhere in them. Measures
			// whose first drawn note sits after beat 0 (e.g. a TAB bar opening with an undrawn
			// rest) get a left-edge step so the cursor enters the bar on beat 0.
			if (playedBeats > BEAT_EPSILON && !onsets.has(measureStart)) {
				if (!hasNotes) {
					onsets.set(measureStart, {
						measureIndex: measure.index,
						kind: 'measure',
						notes: [],
					});
				} else if (!hasOnsetAtStart) {
					onsets.set(measureStart, {
						measureIndex: measure.index,
						kind: 'left',
						notes: [],
					});
				}
			}
		}

		const tiedFrom = new Map<Note, Note>();
		for (const sn of input.notes) {
			if (sn.tiedFrom) {
				tiedFrom.set(sn.note, sn.tiedFrom);
			}
		}

		// A voice can end before its measure does (no trailing rest; legal, and common in real
		// exports), leaving no onset at the note's end: without a step boundary there the note keeps
		// sounding until the next onset anywhere in the score. Seed a step at every note end that isn't
		// already an onset. Matching is epsilon-tolerant (see BEAT_EPSILON) via a quantized key;
		// an exact-equality test would seed a duplicate micro-step one ULP off a real onset.
		const quantize = (beat: number) => Math.round(beat / BEAT_EPSILON);
		for (const { beat, measureIndex } of gapEnds) {
			if (!onsets.has(beat)) {
				onsets.set(beat, { measureIndex, kind: 'left', notes: [] });
			}
		}
		const onsetKeys = new Set([...onsets.keys()].map(quantize));
		for (const end of ends) {
			const key = quantize(end.beat);
			if (
				end.beat >= totalBeats - BEAT_EPSILON ||
				onsetKeys.has(key - 1) ||
				onsetKeys.has(key) ||
				onsetKeys.has(key + 1)
			) {
				continue;
			}
			onsetKeys.add(key);
			onsets.set(end.beat, {
				measureIndex: end.measureIndex,
				kind: 'seed',
				notes: [],
			});
		}

		// Every rate change is in by now, so the map is complete and can date the steps.
		const tempo = new TempoMap(segments);
		const startBeats = [...onsets.keys()].sort((a, b) => a - b);
		// A step's active notes are the intervals sounding at its start. Steps ascend, so one
		// sweep over the intervals by start finds them: an interval joins once a step reaches its
		// start and leaves for good once one reaches its end. Indexes keep the walk's order.
		const byStart = intervals
			.map((_, i) => i)
			.sort(
				(a, b) =>
					(intervals[a] as Interval).startBeat -
					(intervals[b] as Interval).startBeat,
			);
		let joined = 0;
		let sounding: number[] = [];
		const steps: StepSkeleton[] = [];
		for (const [i, startBeat] of startBeats.entries()) {
			const onset = onsets.get(startBeat);
			if (!onset) {
				continue;
			}
			const endBeat = startBeats[i + 1] ?? totalBeats;
			while (
				joined < byStart.length &&
				(intervals[byStart[joined] as number] as Interval).startBeat <=
					startBeat
			) {
				sounding.push(byStart[joined] as number);
				joined++;
			}
			sounding = sounding.filter(
				(iv) => startBeat < (intervals[iv] as Interval).endBeat - BEAT_EPSILON,
			);
			const active = [...sounding]
				.sort((a, b) => a - b)
				.map((iv) => (intervals[iv] as Interval).note);
			steps.push({
				startBeat,
				endBeat,
				measureIndex: onset.measureIndex,
				kind: onset.kind,
				notes: onset.notes,
				active,
			});
		}
		const pedals: PedalEvent[] = pedalBeats.map((p) => ({
			...p,
			timeMs: tempo.msAt(p.beat),
		}));
		return {
			steps,
			tempo,
			totalBeats,
			measures: input.measures,
			tiedFrom,
			pedals,
		};
	}

	/* Build the timeline's timing alone, with no geometry or note elements: every mdom note
	 * sounds and reads its swing exemption off the document, which is what the rendered notes
	 * report, so the numbers equal create()'s for the same parts and gaps. */
	timeline(parts: Part[], visibility?: StaveVisibility): Timeline {
		// No note is drawn, so each mdom note gets a stand-in that is only an identity: the
		// sequence reads nothing off a Note but who it is, and which ones tie.
		const notesByMnote = new Map<NoteKey, Note>();
		const sources = new Map<Note, MNote>();
		const rawNotes: RawNote[] = [];
		// The notes the render would draw, plus written notes inside measure styles (measure
		// repeats, beat repeats, and slashes) and tied-into tab bend continuations so headless
		// playback sounds them while multi-measure rests remain silent.
		const expressions = new ExpressionResolver(parts);
		const staves = new StavePlan(
			visibility ?? { showTabs: true, showNotation: true },
		);
		const sounding = new SoundingNotes(
			this.reader,
			staves,
			parts,
			expressions,
			true,
		);
		for (const [measureIndex] of (parts[0]?.measures ?? []).entries()) {
			for (const { mnote } of sounding.of(measureIndex)) {
				const stand = {} as Note;
				notesByMnote.set(mnote, stand);
				sources.set(stand, mnote);
				rawNotes.push({
					mnote,
					rect: new Rect(0, 0, 0, 0),
					ink: new Rect(0, 0, 0, 0),
					chord: [],
					measureIndex,
					tab: null,
					glyph: null,
				});
			}
		}
		const input = this.buildInput(
			parts,
			{ ...EMPTY_GEOMETRY, notes: rawNotes },
			notesByMnote,
			(mnote) => new MNoteFacts(mnote, []).swingExempt,
			expressions,
			undefined,
			staves,
		);
		const { measures } = input;
		const { passes, segments, totalBeats } = this.unroll(measures);
		const tempo = new TempoMap(segments);
		const bars = passes.map(({ measure, startBeat, endBeat }) => ({
			measureIndex: measure.index,
			startMs: tempo.msAt(startBeat),
			endMs: tempo.msAt(endBeat),
		}));
		// A gap's first pass, as create()'s gap step (Score.getGaps), in config order.
		const gaps = this.gaps.documentIndexes().map(({ gap, measureIndex }) => {
			const bar = bars.find((b) => b.measureIndex === measureIndex);
			return {
				measureIndex,
				label: gap.label ?? null,
				startMs: bar?.startMs ?? 0,
				endMs: bar?.endMs ?? 0,
			};
		});
		const { steps: skeleton, tiedFrom, pedals } = this.skeletonOf(input);
		const hasOrnament = [...sources.values()].some(
			(mnote) =>
				mnote.printObject && (expressions.of(mnote).ornament ?? null) !== null,
		);
		if (!hasOrnament) {
			const noteOf = (stand: Note): TimelineNote[] => {
				const mnote = sources.get(stand);
				const pitch = mnote ? new MNoteFacts(mnote, []).pitch : null;
				return mnote && pitch !== null
					? [
							{
								pitch,
								partId: mnote.part.id,
								expression: expressions.of(mnote),
							},
						]
					: [];
			};
			// Each step as the rendered sequence's classify(previous step, this step) sees it.
			const steps = skeleton.map((step, i): TimelineStep => {
				const { started, sustained } = Sequence.classifyTransition(
					i === 0 ? null : (skeleton[i - 1]?.active ?? null),
					step.active,
					tiedFrom,
				);
				return {
					startMs: tempo.msAt(step.startBeat),
					endMs: tempo.msAt(step.endBeat),
					started: started.flatMap(noteOf),
					sustained: sustained.flatMap(noteOf),
				};
			});
			return new Timeline(tempo, totalBeats, bars, gaps, steps, pedals);
		}
		const steps = expandTimelineSteps(
			skeleton,
			tempo,
			tiedFrom,
			sources,
			expressions,
		);
		return new Timeline(tempo, totalBeats, bars, gaps, steps, pedals);
	}

	/*
	 * Walk the measures in playback order (repeats and voltas expanded), one pass per time a
	 * measure plays, accumulating each pass's start beat, then time the passes (see
	 * TempoPlanner). A measure's tempo changes, words and holds apply on every pass their
	 * `time-only` filter allows: a back-jump re-applies marks as written. A gap plays for
	 * exactly gapMs, without touching the tempo carried across it.
	 */
	private unroll(measures: readonly MeasureInfo[]): {
		passes: UnrolledPass[];
		segments: TempoSegment[];
		totalBeats: number;
	} {
		const passes: UnrolledPass[] = [];
		let totalBeats = 0;
		for (const pass of new MeasureSequenceIterator(measures).passes()) {
			const measure = measures[pass.index];
			if (!measure) {
				continue;
			}
			const playedBeats =
				measure.gapMs === undefined
					? (pass.fineEndBeat ?? measure.beats)
					: measure.beats;
			const endBeat = totalBeats + playedBeats;
			passes.push({
				measure,
				visit: pass.visit,
				startBeat: totalBeats,
				endBeat,
				playedBeats,
				...(pass.fineEndBeat !== undefined
					? { fineEndBeat: pass.fineEndBeat }
					: {}),
			});
			totalBeats = endBeat;
		}
		return {
			passes,
			segments: new TempoPlanner(passes).segments(),
			totalBeats,
		};
	}

	private buildInput(
		parts: Part[],
		geometry: RawGeometry,
		notesByMnote: ReadonlyMap<NoteKey, Note>,
		// A note's swing exemption, or null when it doesn't sound (has no rendered note).
		swingExemptOf: (mnote: MNote) => boolean | null,
		expressions?: ExpressionResolver,
		unpositionedNotes?: ReadonlySet<MNote>,
		staves?: StavePlan,
	): SequenceInput {
		const systemRectByIndex = new Map<number, Rect>();
		const gapCardByIndex = new Map<number, { rect: Rect; radius: number }>();
		for (const measure of geometry.measures) {
			systemRectByIndex.set(measure.index, measure.rect);
			if (measure.gapCard) {
				gapCardByIndex.set(measure.index, measure.gapCard);
			}
		}
		const multiRestLeadByIndex = new Map<number, number>();
		for (const [lead, count] of this.reader.multiRestsOf(parts).leads) {
			for (let swallowed = lead + 1; swallowed < lead + count; swallowed++) {
				multiRestLeadByIndex.set(swallowed, lead);
			}
		}

		const gaps = this.gaps.byMeasureIndex();
		const measureCount = parts[0]?.measures.length ?? 0;
		// Repeats and endings apply across the system, so they're read from the first part.
		const jumps = this.reader.measureJumps(parts[0]?.measures ?? []);
		// Swing warps the beat axis per measure; identity everywhere no <sound><swing> is in force.
		const swings = this.swingWarps(parts);
		const swung = (index: number, beat: number): number =>
			swings[index]?.at(beat) ?? beat;
		// Tempo changes across all parts per measure (gaps set none), and the BPM in effect at
		// each measure's start in document order to turn a grace's fixed time into beats.
		const rawTempoChanges: TempoChange[][] = Array.from(
			{ length: measureCount },
			(_, i) => (gaps.get(i) ? [] : this.tempoChangesAt(parts, i)),
		);
		const bpms: number[] = [];
		let runningBpm = DEFAULT_TEMPO_BPM;
		for (const changes of rawTempoChanges) {
			const startChange = changes.find(
				(c) => !c.passes && c.beat <= BEAT_EPSILON,
			);
			const measureStartBpm = startChange?.bpm ?? runningBpm;
			bpms.push(measureStartBpm);
			for (const c of changes) {
				if (!c.passes) {
					runningBpm = c.bpm;
				}
			}
		}

		// Each note -> its chord's members, so a chord tie can re-resolve to the matching pitch. A
		// non-<chord/> note starts a group; each following <chord/> member joins it (the array grows
		// in place, so every member ends up referencing the whole chord).
		// mdom reads a note's children afresh on each property, and the passes below ask about each
		// note several times, so what they ask is read once here, with each part's notes by measure.
		const chordSiblings = new Map<MNote, readonly MNote[]>();
		const reads = new Map<MNote, NoteRead>();
		const notesOf = parts.map((part) =>
			part.measures.map((measure) => {
				const notes = this.reader.notesOf(measure);
				let chord: MNote[] = [];
				for (const n of notes) {
					const read = {
						grace: n.isGrace,
						chordMember: this.reader.isChordMember(n),
						voice: n.voice,
					};
					reads.set(n, read);
					if (read.chordMember && chord.length > 0) {
						chord.push(n);
					} else {
						chord = [n];
					}
					chordSiblings.set(n, chord);
				}
				return notes;
			}),
		);
		const readOf = (n: MNote) =>
			reads.get(n) ?? {
				grace: n.isGrace,
				chordMember: this.reader.isChordMember(n),
				voice: n.voice,
			};

		// A note's played span within its measure, warped by swing. Warp onset and end through the
		// same function, then take the duration as the difference: a swung note's length falls out
		// of where its neighbors land, so it can never drift out of step with them or with the
		// measure's own length.
		// A note is only ever asked about in its own measure, so its span is kept by note.
		const spans = new Map<MNote, Span | null>();
		const span = (mnote: MNote, measureIndex: number): Span | null => {
			const known = spans.get(mnote);
			if (known !== undefined) {
				return known;
			}
			const measureBeat = this.reader.measureBeatOf(mnote);
			const beats = this.reader.beatsOf(mnote);
			const exempt = swingExemptOf(mnote);
			let played: Span | null = null;
			if (exempt !== null && measureBeat !== null && beats !== null) {
				const warp = exempt
					? (beat: number) => beat
					: (beat: number) => swung(measureIndex, beat);
				played = { onset: warp(measureBeat), end: warp(measureBeat + beats) };
			}
			spans.set(mnote, played);
			return played;
		};

		// Graces take their time from a neighbor, so a chord can play shorter than written: `starts`
		// delays a chord past the graces before it, `ends` cuts a chord short ahead of graces that
		// play before the next beat or close it out as after-graces. Both are keyed by chord lead. A run that makes time instead
		// adds beats to its measure at its anchor's onset (`made`, per measure: onset -> beats,
		// the longest when parts make time at one onset), and is placed after the shift below.
		const graceSpans = new Map<MNote, Span>();
		const madeGraces = new Map<MNote, { at: number; offset: number }>();
		const starts = new Map<MNote, number>();
		const ends = new Map<MNote, number>();
		const made = new Map<number, Map<number, number>>();
		for (const measures of notesOf) {
			for (const [measureIndex, measureNotes] of measures.entries()) {
				const bpm = bpms[measureIndex] ?? DEFAULT_TEMPO_BPM;
				const previousByVoice = new Map<string, MNote>();
				// Graces not yet followed by a note in their voice; those left at the measure's end
				// are after-graces of the note before them.
				const pendingByVoice = new Map<string, MNote[]>();
				for (const n of measureNotes) {
					const { grace, chordMember, voice } = readOf(n);
					if (grace) {
						pendingByVoice.set(voice, [
							...(pendingByVoice.get(voice) ?? []),
							n,
						]);
						continue;
					}
					if (chordMember) {
						continue;
					}
					const graces = pendingByVoice.get(voice) ?? [];
					pendingByVoice.delete(voice);
					const previous = previousByVoice.get(voice) ?? null;
					previousByVoice.set(voice, n);
					if (graces.length === 0) {
						continue;
					}
					const anchorSpan = span(n, measureIndex);
					if (!anchorSpan) {
						continue;
					}
					const previousSpan = previous ? span(previous, measureIndex) : null;
					const placed = this.placeGraces(
						graces,
						anchorSpan,
						previousSpan,
						bpm,
					);
					for (const [grace, graceSpan] of placed.spans) {
						graceSpans.set(grace, graceSpan);
					}
					if (placed.madeBeats > 0) {
						const inMeasure =
							made.get(measureIndex) ?? new Map<number, number>();
						const at = anchorSpan.onset;
						inMeasure.set(
							at,
							Math.max(inMeasure.get(at) ?? 0, placed.madeBeats),
						);
						made.set(measureIndex, inMeasure);
						for (const [grace, offset] of placed.madeOffsets) {
							madeGraces.set(grace, { at, offset });
						}
					}
					if (placed.previousEnd !== null && previous) {
						ends.set(previous, placed.previousEnd);
					}
					if (placed.anchorStart !== null) {
						starts.set(n, placed.anchorStart);
					}
				}
				// After-graces close out the note they follow, stealing the end of its time (or
				// making time at its end when `make-time` is set).
				for (const [voice, graces] of pendingByVoice) {
					const host = previousByVoice.get(voice);
					const hostSpan = host ? span(host, measureIndex) : null;
					if (!host || !hostSpan) {
						continue;
					}
					const placed = this.placeAfterGraces(graces, hostSpan, bpm);
					for (const [grace, graceSpan] of placed.spans) {
						graceSpans.set(grace, graceSpan);
					}
					if (placed.madeBeats > 0) {
						const inMeasure =
							made.get(measureIndex) ?? new Map<number, number>();
						const at = hostSpan.end;
						inMeasure.set(
							at,
							Math.max(inMeasure.get(at) ?? 0, placed.madeBeats),
						);
						made.set(measureIndex, inMeasure);
						for (const [grace, offset] of placed.madeOffsets) {
							madeGraces.set(grace, { at, offset });
						}
					}
					if (placed.hostEnd !== null) {
						ends.set(host, placed.hostEnd);
					}
				}
			}
		}

		// The beats made earlier in a measure than `beat`: strictly before it for an end (a note
		// ending where time is made is released, not held through it), and at it too for an onset (a
		// note starting there waits out the made time).
		const madeBefore = (
			measureIndex: number,
			beat: number,
			inclusive: boolean,
		) => {
			let beats = 0;
			for (const [at, extra] of made.get(measureIndex) ?? []) {
				if (
					at < beat - BEAT_EPSILON ||
					(inclusive && at <= beat + BEAT_EPSILON)
				) {
					beats += extra;
				}
			}
			return beats;
		};

		// The measure's fermata holds, off the document's notes rather than the drawn ones: a tab
		// stave draws no rest, and a hold must last as long however the score is shown.
		const holdsIn = (i: number): FermataHold[] => {
			const notes = notesOf.flatMap((partMeasures) =>
				(partMeasures[i] ?? []).filter((n) => !readOf(n).grace),
			);
			const ratios = new Map(notes.map((n) => [n, fermataHoldRatio(n)]));
			if (![...ratios.values()].some((ratio) => ratio !== null)) {
				return [];
			}
			return fermataHolds(
				notes.flatMap((n) => {
					const onset = this.reader.measureBeatOf(n);
					const beats = this.reader.beatsOf(n);
					if (onset === null || beats === null) {
						return [];
					}
					const warp = (beat: number) =>
						new MNoteFacts(n, []).swingExempt ? beat : swung(i, beat);
					const from = warp(onset);
					const to = warp(onset + beats);
					return [
						{
							onset: from + madeBefore(i, from, true),
							end: to + madeBefore(i, to, false),
							holdRatio: ratios.get(n) ?? null,
						},
					];
				}),
			);
		};

		const measures: MeasureInfo[] = [];
		for (let i = 0; i < measureCount; i++) {
			const gap = gaps.get(i);
			const changes = (rawTempoChanges[i] ?? []).map((c) => ({
				...c,
				beat: swung(i, c.beat) + madeBefore(i, c.beat, false),
			}));
			const cues = gap
				? []
				: this.tempoCuesAt(parts, i).map((cue) => ({
						...cue,
						beat: swung(i, cue.beat) + madeBefore(i, cue.beat, false),
						...(cue.until
							? {
									until: {
										measureIndex: cue.until.measureIndex,
										beat:
											swung(cue.until.measureIndex, cue.until.beat) +
											madeBefore(cue.until.measureIndex, cue.until.beat, false),
									},
								}
							: {}),
					}));
			const holds = gap ? [] : holdsIn(i);
			const startTempo =
				changes.find((c) => !c.passes && c.beat <= BEAT_EPSILON)?.bpm ?? null;
			const measureJumps = this.resolveFineJumps(
				jumps[i] ?? [],
				parts,
				i,
				(beat) => swung(i, beat) + madeBefore(i, beat, false),
			);
			// A gap's beats are nominal (1): createFromInput maps them to gapMs through the
			// gap's own tempo segment, so its musical length never depends on the meter the
			// empty measure inherits.
			const multiRestLead = multiRestLeadByIndex.get(i);
			measures.push({
				index: i,
				beats: gap
					? 1
					: swung(i, this.measureBeats(parts, i)) +
						madeBefore(i, Number.POSITIVE_INFINITY, false),
				tempoBpm: startTempo,
				...(changes.length > 0 ? { tempoChanges: changes } : {}),
				...(cues.length > 0 ? { tempoCues: cues } : {}),
				...(holds.length > 0 ? { holds } : {}),
				jumps: measureJumps,
				systemRect:
					systemRectByIndex.get(multiRestLead ?? i) ?? new Rect(0, 0, 0, 0),
				...(gap ? { gapMs: gap.durationMs } : {}),
				...(gapCardByIndex.has(i) ? { gapCard: gapCardByIndex.get(i) } : {}),
				...(multiRestLead !== undefined ? { multiRestLead } : {}),
			});
		}

		const notes: SequenceNote[] = [];
		for (const rn of geometry.notes) {
			const note = notesByMnote.get(rn.mnote);
			// A cue note holds its place in the measure but makes no sound.
			if (!note || isCueNote(rn.mnote)) {
				continue;
			}
			let played: Span | null;
			const madeGrace = madeGraces.get(rn.mnote);
			const graceSpan = graceSpans.get(rn.mnote);
			if (madeGrace && graceSpan) {
				const onset =
					madeGrace.at +
					madeBefore(rn.measureIndex, madeGrace.at, false) +
					madeGrace.offset;
				played = { onset, end: onset + graceSpan.end - graceSpan.onset };
			} else if (readOf(rn.mnote).grace) {
				played = graceSpan ?? null;
			} else {
				const written = span(rn.mnote, rn.measureIndex);
				const lead = chordSiblings.get(rn.mnote)?.[0] ?? rn.mnote;
				played = written && {
					onset: Math.max(written.onset, starts.get(lead) ?? written.onset),
					end: Math.min(written.end, ends.get(lead) ?? written.end),
				};
			}
			if (played && !madeGrace) {
				played = {
					onset: played.onset + madeBefore(rn.measureIndex, played.onset, true),
					end: played.end + madeBefore(rn.measureIndex, played.end, false),
				};
			}
			// Graces stealing from both ends of one note can leave it no time at all.
			if (!played || played.end <= played.onset) {
				continue;
			}
			const silent = rn.mnote.printObject === false;
			notes.push({
				note,
				measureIndex: rn.measureIndex,
				measureBeat: played.onset,
				beats: played.end - played.onset,
				x: unpositionedNotes?.has(rn.mnote) ? null : rn.rect.x,
				tiedFrom: silent
					? null
					: this.tiedFromOf(rn.mnote, notesByMnote, chordSiblings),
				...(silent ? { silent: true } : {}),
			});
		}

		const visiblePartIds = staves
			? new Set(
					parts
						.filter((part) => staves.visibleNumbers(part).length > 0)
						.map((part) => part.id),
				)
			: null;
		const rawPedals = expressions
			? Array.from({ length: measureCount }, (_, i) =>
					expressions.pedalsOf(i),
				).flat()
			: readPartPedals(parts);
		const pedals: MeasurePedalMark[] = [];
		for (const mark of rawPedals) {
			if (
				gaps.has(mark.measureIndex) ||
				(visiblePartIds && !visiblePartIds.has(mark.partId))
			) {
				continue;
			}
			pedals.push({
				...mark,
				measureBeat:
					swung(mark.measureIndex, mark.measureBeat) +
					madeBefore(mark.measureIndex, mark.measureBeat, true),
			});
		}

		return { measures, notes, pedals };
	}

	/* Group consecutive grace notes into simultaneous chord flicks (only chord leads carry timing). */
	private groupGraceChords(graces: readonly MNote[]): MNote[][] {
		const groups: MNote[][] = [];
		for (const grace of graces) {
			if (groups.length > 0 && this.reader.isChordMember(grace)) {
				groups.at(-1)?.push(grace);
			} else {
				groups.push([grace]);
			}
		}
		return groups;
	}

	/*
	 * Place a run of grace notes preceding `anchorSpan` (with optional `previousSpan`):
	 * - `make-time` adds its own beats at `anchorSpan.onset` (inserted for every part by the caller).
	 * - `steal-time-previous` steals that clamped percentage (`0..100`) from `previousSpan`'s end.
	 * - `steal-time-following` steals that clamped percentage (`0..100`) from `anchorSpan`'s start.
	 * - Graces carrying none of the three fall back to a `GRACE_MS` flick at `anchorSpan`'s start,
	 *   squeezed to at most half of the remaining anchor duration so the principal note still sounds.
	 */
	private placeGraces(
		graces: readonly MNote[],
		anchorSpan: Span,
		previousSpan: Span | null,
		bpm: number,
	): {
		spans: Map<MNote, Span>;
		madeBeats: number;
		madeOffsets: Map<MNote, number>;
		previousEnd: number | null;
		anchorStart: number | null;
	} {
		const groups = this.groupGraceChords(graces);
		const defaultFlick = (GRACE_MS * bpm) / 60000;
		const prevDuration = previousSpan
			? Math.max(0, previousSpan.end - previousSpan.onset)
			: 0;
		const anchorDuration = Math.max(0, anchorSpan.end - anchorSpan.onset);

		const prevFlicks: { group: MNote[]; beats: number }[] = [];
		const makeFlicks: { group: MNote[]; beats: number }[] = [];
		const followFlicks: {
			group: MNote[];
			explicitBeats: number | null;
		}[] = [];

		for (const group of groups) {
			const lead = group[0] as MNote;
			const makeTime = lead.graceMakeTime;
			const stealPrev = lead.graceStealTimePrevious;
			const stealFollow = lead.graceStealTimeFollowing;
			if (makeTime != null) {
				makeFlicks.push({ group, beats: Math.max(0, makeTime) });
			} else if (stealPrev != null && previousSpan !== null) {
				prevFlicks.push({
					group,
					beats: (clampPercent(stealPrev) / 100) * prevDuration,
				});
			} else if (stealFollow != null) {
				followFlicks.push({
					group,
					explicitBeats: (clampPercent(stealFollow) / 100) * anchorDuration,
				});
			} else {
				followFlicks.push({ group, explicitBeats: null });
			}
		}

		const spans = new Map<MNote, Span>();
		const madeOffsets = new Map<MNote, number>();
		let previousEnd: number | null = null;
		let anchorStart: number | null = null;
		let madeBeats = 0;

		if (prevFlicks.length > 0 && previousSpan !== null) {
			const rawTotal = prevFlicks.reduce((sum, f) => sum + f.beats, 0);
			const scale =
				rawTotal > prevDuration && rawTotal > 0 ? prevDuration / rawTotal : 1;
			const total = rawTotal * scale;
			let at = previousSpan.end - total;
			previousEnd = at;
			for (const flick of prevFlicks) {
				const beats = flick.beats * scale;
				for (const grace of flick.group) {
					spans.set(grace, { onset: at, end: at + beats });
				}
				at += beats;
			}
		}

		if (makeFlicks.length > 0) {
			let offset = 0;
			for (const flick of makeFlicks) {
				for (const grace of flick.group) {
					spans.set(grace, {
						onset: anchorSpan.onset + offset,
						end: anchorSpan.onset + offset + flick.beats,
					});
					madeOffsets.set(grace, offset);
				}
				offset += flick.beats;
			}
			madeBeats = offset;
		}

		if (followFlicks.length > 0) {
			const rawExplicit = followFlicks.reduce(
				(sum, f) => sum + (f.explicitBeats ?? 0),
				0,
			);
			const explicitScale =
				rawExplicit > anchorDuration && rawExplicit > 0
					? anchorDuration / rawExplicit
					: 1;
			const scaledExplicit = rawExplicit * explicitScale;
			const defaultCount = followFlicks.filter(
				(f) => f.explicitBeats === null,
			).length;
			const remainingRoom = Math.max(0, anchorDuration - scaledExplicit) / 2;
			const fallbackBeats =
				defaultCount > 0
					? Math.min(defaultFlick, remainingRoom / defaultCount)
					: 0;

			let at = anchorSpan.onset;
			for (const flick of followFlicks) {
				const beats =
					flick.explicitBeats !== null
						? flick.explicitBeats * explicitScale
						: fallbackBeats;
				for (const grace of flick.group) {
					spans.set(grace, { onset: at, end: at + beats });
				}
				at += beats;
			}
			anchorStart = at;
		}

		return { spans, madeBeats, madeOffsets, previousEnd, anchorStart };
	}

	/* Place trailing after-graces at the end of `hostSpan` (stealing from its end, or making time
	 * at its end when `make-time` is set). */
	private placeAfterGraces(
		graces: readonly MNote[],
		hostSpan: Span,
		bpm: number,
	): {
		spans: Map<MNote, Span>;
		madeBeats: number;
		madeOffsets: Map<MNote, number>;
		hostEnd: number | null;
	} {
		const groups = this.groupGraceChords(graces);
		const defaultFlick = (GRACE_MS * bpm) / 60000;
		const hostDuration = Math.max(0, hostSpan.end - hostSpan.onset);

		const makeFlicks: { group: MNote[]; beats: number }[] = [];
		const stealFlicks: {
			group: MNote[];
			explicitBeats: number | null;
		}[] = [];

		for (const group of groups) {
			const lead = group[0] as MNote;
			const makeTime = lead.graceMakeTime;
			const stealPrev = lead.graceStealTimePrevious;
			if (makeTime != null) {
				makeFlicks.push({ group, beats: Math.max(0, makeTime) });
			} else if (stealPrev != null) {
				stealFlicks.push({
					group,
					explicitBeats: (clampPercent(stealPrev) / 100) * hostDuration,
				});
			} else {
				stealFlicks.push({ group, explicitBeats: null });
			}
		}

		const spans = new Map<MNote, Span>();
		const madeOffsets = new Map<MNote, number>();
		let hostEnd: number | null = null;
		let madeBeats = 0;

		if (stealFlicks.length > 0) {
			const rawExplicit = stealFlicks.reduce(
				(sum, f) => sum + (f.explicitBeats ?? 0),
				0,
			);
			const explicitScale =
				rawExplicit > hostDuration && rawExplicit > 0
					? hostDuration / rawExplicit
					: 1;
			const scaledExplicit = rawExplicit * explicitScale;
			const defaultCount = stealFlicks.filter(
				(f) => f.explicitBeats === null,
			).length;
			const remainingRoom = Math.max(0, hostDuration - scaledExplicit) / 2;
			const fallbackBeats =
				defaultCount > 0
					? Math.min(defaultFlick, remainingRoom / defaultCount)
					: 0;

			const resolved = stealFlicks.map((f) => ({
				group: f.group,
				beats:
					f.explicitBeats !== null
						? f.explicitBeats * explicitScale
						: fallbackBeats,
			}));
			const total = resolved.reduce((sum, f) => sum + f.beats, 0);
			let at = hostSpan.end - total;
			hostEnd = at;
			for (const flick of resolved) {
				for (const grace of flick.group) {
					spans.set(grace, { onset: at, end: at + flick.beats });
				}
				at += flick.beats;
			}
		}

		if (makeFlicks.length > 0) {
			let offset = 0;
			for (const flick of makeFlicks) {
				for (const grace of flick.group) {
					spans.set(grace, {
						onset: hostSpan.end + offset,
						end: hostSpan.end + offset + flick.beats,
					});
					madeOffsets.set(grace, offset);
				}
				offset += flick.beats;
			}
			madeBeats = offset;
		}

		return { spans, madeBeats, madeOffsets, hostEnd };
	}

	/* Per measure index, the beat-axis warp swing puts on that measure: identity where none is
	 * in force. A <sound><swing> carries forward from the measure that declares it until another
	 * one changes it, like tempo, and is read from the first part: swing is a performance
	 * instruction for the whole score, the same way repeats and endings are. */
	private swingWarps(parts: Part[]): SwingWarp[] {
		const measures = parts[0]?.measures ?? [];
		const warps: SwingWarp[] = [];
		let swing: Swing | null = null;
		for (const [index, measure] of measures.entries()) {
			swing = this.reader.swingOf(measure) ?? swing;
			warps.push(
				new SwingWarp(swing, {
					playedBeats: this.measureBeats(parts, index),
					meterBeats: this.measureMeterBeats(parts, index),
				}),
			);
		}
		return warps;
	}

	/* Longest declared meter across every part and staff at measure `index`, in quarter-note
	 * beats (0 when no staff declares a time signature). Honors per-staff `<time number="...">`
	 * polymeters instead of reading only staff 1 of part 0. */
	private measureMeterBeats(parts: Part[], index: number): number {
		let maxBeats = 0;
		for (const part of parts) {
			const measure = part.measures[index];
			if (!measure) {
				continue;
			}
			const staves = Math.max(1, measure.staveCount);
			for (let staff = 1; staff <= staves; staff++) {
				maxBeats = Math.max(
					maxBeats,
					this.reader.meterBeats(measure.getTime(String(staff))),
				);
			}
		}
		return maxBeats;
	}

	/* Collect playback tempo changes at measure `index` across all parts, ordered by beat.
	 * Within a single part, a later mark at the same beat and pass filter overrides an earlier
	 * one; across parts, earlier parts (starting with parts[0]) take priority on exact ties. */
	private tempoChangesAt(parts: Part[], index: number): TempoChange[] {
		const byKey = new Map<string, TempoChange>();
		const keyOf = (c: TempoChange) =>
			`${Math.round(c.beat / BEAT_EPSILON)}:${c.passes ? c.passes.join(',') : '*'}`;
		for (const part of parts) {
			const measure = part.measures[index];
			if (!measure) {
				continue;
			}
			const partByKey = new Map<string, TempoChange>();
			for (const change of this.reader.playbackTempoChangesOf(measure)) {
				partByKey.set(keyOf(change), change);
			}
			for (const [key, change] of partByKey) {
				if (!byKey.has(key)) {
					byKey.set(key, change);
				}
			}
		}
		return [...byKey.values()].sort((a, b) => a.beat - b.beat);
	}

	/* The tempo words at measure `index`. A score prints one over every part it speaks to, so the
	 * same instruction at the same beat counts once. */
	private tempoCuesAt(parts: Part[], index: number): TempoCue[] {
		const byKey = new Map<string, TempoCue>();
		for (const part of parts) {
			const measure = part.measures[index];
			for (const cue of measure ? this.reader.tempoCuesOf(measure) : []) {
				const key = `${cue.type}:${Math.round(cue.beat / BEAT_EPSILON)}:${cue.passes ?? '*'}`;
				if (!byKey.has(key)) {
					byKey.set(key, cue);
				}
			}
		}
		return [...byKey.values()];
	}

	/* Resolve numeric `<sound fine="..."/>` jumps to their measure-local `endBeat`: the onset of
	 * the final note/rest before the `<sound fine>` (or the measure's last note when placed at
	 * beat 0) plus `durationBeats`. */
	private resolveFineJumps(
		jumps: Jump[],
		parts: Part[],
		measureIndex: number,
		mapBeat: (beat: number) => number,
	): Jump[] {
		if (
			!jumps.some((j) => j.type === 'fine' && j.durationBeats !== undefined)
		) {
			return jumps;
		}
		const onsets: number[] = [];
		for (const part of parts) {
			const measure = part.measures[measureIndex];
			if (!measure) {
				continue;
			}
			for (const note of this.reader.notesOf(measure)) {
				const onset = this.reader.measureBeatOf(note);
				if (onset !== null) {
					onsets.push(onset);
				}
			}
		}
		return jumps.map((jump) => {
			if (jump.type !== 'fine' || jump.durationBeats === undefined) {
				return jump;
			}
			let anchor = 0;
			if (onsets.length > 0) {
				const cutoff =
					jump.beat !== undefined && jump.beat > BEAT_EPSILON
						? jump.beat - BEAT_EPSILON
						: Number.POSITIVE_INFINITY;
				const prior = onsets.filter((o) => o < cutoff);
				anchor = prior.length > 0 ? Math.max(...prior) : Math.max(...onsets);
			}
			return {
				...jump,
				endBeat: mapBeat(anchor) + jump.durationBeats,
			};
		});
	}

	/* A measure's played length in quarter-note beats: the latest note end across all parts (so
	 * pickups and ragged voices are honored), falling back to the meter. */
	private measureBeats(parts: Part[], index: number): number {
		let maxEnd = 0;
		for (const part of parts) {
			const measure = part.measures[index];
			if (!measure) {
				continue;
			}
			for (const note of this.reader.notesOf(measure)) {
				const onset = this.reader.measureBeatOf(note);
				const beats = this.reader.beatsOf(note);
				if (onset !== null && beats !== null) {
					maxEnd = Math.max(maxEnd, onset + beats);
				}
			}
		}
		if (maxEnd > 0) {
			return maxEnd;
		}
		return this.measureMeterBeats(parts, index);
	}

	/* Pitch alone picks a tie's other end out of a chord, since a tie's two ends always match. */
	private samePitch(a: MNote, b: MNote): boolean {
		return (
			!!a.pitch &&
			!!b.pitch &&
			a.pitch.step === b.pitch.step &&
			a.pitch.octave === b.pitch.octave &&
			a.pitch.alter === b.pitch.alter
		);
	}

	/* The note a tied note continues from (the start side of a tie ending here), or null. mdom pairs a
	 * chord's ties by their shared <tied> number, so tie.partner lands on some member of the right chord
	 * but not necessarily the matching pitch; re-resolve to the same-pitch member (as the renderer
	 * does), so a tied chord links member-to-member instead of collapsing onto one note. */
	private tiedFromOf(
		mnote: MNote,
		notesByMnote: ReadonlyMap<NoteKey, Note>,
		chordSiblings: ReadonlyMap<MNote, readonly MNote[]>,
	): Note | null {
		for (const tie of this.reader.tiesOf(mnote)) {
			if (tie.tieType !== 'stop') {
				continue;
			}
			const partner = tie.partner?.note;
			if (!partner) {
				continue;
			}
			const member =
				(chordSiblings.get(partner) ?? [partner]).find((n) =>
					this.samePitch(n, mnote),
				) ?? partner;
			if (member.printObject === false) {
				continue;
			}
			const target = notesByMnote.get(member);
			if (target) {
				return target;
			}
		}
		return null;
	}
}

const clampPercent = (value: number): number =>
	Math.min(100, Math.max(0, value));

const TIMELINE_MS_EPSILON = 1e-3;

interface NoteOccurrence {
	readonly note: Note;
	readonly startMs: number;
	endMs: number;
	readonly tiedInFrom: Note | null;
}

interface ExpandedInterval {
	readonly startMs: number;
	readonly endMs: number;
	readonly pitch: string;
	readonly partId: string;
	readonly expression: NoteExpression;
	readonly sustainedOnStart: boolean;
}

function expandTimelineSteps(
	skeleton: readonly StepSkeleton[],
	tempo: TempoMap,
	tiedFrom: ReadonlyMap<Note, Note>,
	sources: ReadonlyMap<Note, MNote>,
	expressions: ExpressionResolver,
): TimelineStep[] {
	if (skeleton.length === 0) {
		return [];
	}

	const occurrences: NoteOccurrence[] = [];
	const open = new Map<Note, NoteOccurrence>();
	const rawBoundaries: number[] = [];
	let prevActiveSet = new Set<Note>();

	for (const step of skeleton) {
		const startMs = tempo.msAt(step.startBeat);
		const endMs = tempo.msAt(step.endBeat);
		rawBoundaries.push(startMs, endMs);

		const currActiveSet = new Set(step.active);
		const onsetSet = new Set(step.notes);

		for (const [note, occ] of open) {
			if (!currActiveSet.has(note) || onsetSet.has(note)) {
				occ.endMs = startMs;
				occurrences.push(occ);
				open.delete(note);
			}
		}

		for (const note of step.active) {
			const existing = open.get(note);
			if (existing) {
				existing.endMs = endMs;
				continue;
			}
			const prior = tiedFrom.get(note) ?? null;
			const tiedInFrom =
				prior !== null && prior !== note && prevActiveSet.has(prior)
					? prior
					: null;
			open.set(note, { note, startMs, endMs, tiedInFrom });
		}

		prevActiveSet = currActiveSet;
	}
	for (const occ of open.values()) {
		occurrences.push(occ);
	}
	occurrences.sort((a, b) => a.startMs - b.startMs);

	// Expand ornamented occurrences into sub-note intervals while keeping unornamented notes intact.
	const intervals: ExpandedInterval[] = [];
	const lastPitchByNote = new Map<Note, string>();
	const pitchCache = new Map<MNote, string | null>();
	const pitchOf = (mnote: MNote): string | null => {
		let cached = pitchCache.get(mnote);
		if (cached === undefined) {
			cached = new MNoteFacts(mnote, []).pitch;
			pitchCache.set(mnote, cached);
		}
		return cached;
	};

	for (const occ of occurrences) {
		const mnote = sources.get(occ.note);
		const pitch = mnote ? pitchOf(mnote) : null;
		if (!mnote || pitch === null || occ.endMs <= occ.startMs) {
			continue;
		}
		const partId = mnote.part.id;
		const expression = expressions.of(mnote);
		const ornament = expression.ornament ?? null;

		if (!ornament) {
			const sustainedOnStart =
				occ.tiedInFrom !== null &&
				(lastPitchByNote.get(occ.tiedInFrom) ?? pitch) === pitch;
			intervals.push({
				startMs: occ.startMs,
				endMs: occ.endMs,
				pitch,
				partId,
				expression,
				sustainedOnStart,
			});
			lastPitchByNote.set(occ.note, pitch);
			continue;
		}

		const spanMs = occ.endMs - occ.startMs;
		let flipStart = false;
		if (ornament.kind === 'trill' && occ.tiedInFrom !== null) {
			const prevPitch = lastPitchByNote.get(occ.tiedInFrom) ?? null;
			const firstCandidate =
				expandOrnament(pitch, ornament, spanMs)[0]?.pitches[0] ?? null;
			flipStart = prevPitch !== null && firstCandidate === prevPitch;
		}

		const subNotes = expandOrnament(pitch, ornament, spanMs, { flipStart });
		for (const [idx, sub] of subNotes.entries()) {
			const isLast = idx === subNotes.length - 1;
			const subStart = occ.startMs + sub.startMs;
			const subEnd = isLast
				? occ.endMs
				: occ.startMs + sub.startMs + sub.durationMs;
			if (subEnd <= subStart) {
				continue;
			}
			rawBoundaries.push(subStart, subEnd);
			const subExpression: NoteExpression = {
				...expression,
				onsetDelayMs: idx === 0 ? expression.onsetDelayMs : 0,
				gate: isLast ? expression.gate : 1,
				attack:
					idx === 0 || ornament.kind === 'tremolo'
						? expression.attack
						: 'legato',
				letRing: isLast ? expression.letRing : false,
				pitchCurve: isLast ? expression.pitchCurve : [],
				vibrato: isLast ? expression.vibrato : null,
				ornament: null,
			};
			for (const subPitch of sub.pitches) {
				intervals.push({
					startMs: subStart,
					endMs: subEnd,
					pitch: subPitch,
					partId,
					expression: subExpression,
					sustainedOnStart: false,
				});
			}
			if (isLast && sub.pitches.length > 0) {
				lastPitchByNote.set(occ.note, sub.pitches[0] ?? pitch);
			}
		}
	}

	rawBoundaries.sort((a, b) => a - b);
	const boundaries: number[] = [];
	for (const t of rawBoundaries) {
		const prev = boundaries.at(-1);
		if (prev === undefined || t - prev > TIMELINE_MS_EPSILON) {
			boundaries.push(t);
		}
	}

	intervals.sort((a, b) => a.startMs - b.startMs);
	const steps: TimelineStep[] = [];
	let joined = 0;
	let active: ExpandedInterval[] = [];

	for (let i = 0; i < boundaries.length - 1; i++) {
		const startMs = boundaries[i];
		const endMs = boundaries[i + 1];
		if (
			startMs === undefined ||
			endMs === undefined ||
			endMs - startMs <= TIMELINE_MS_EPSILON
		) {
			continue;
		}
		while (
			joined < intervals.length &&
			(intervals[joined] as ExpandedInterval).startMs <=
				startMs + TIMELINE_MS_EPSILON
		) {
			active.push(intervals[joined] as ExpandedInterval);
			joined++;
		}
		active = active.filter((iv) => iv.endMs > startMs + TIMELINE_MS_EPSILON);

		const started: TimelineNote[] = [];
		const sustained: TimelineNote[] = [];
		for (const iv of active) {
			const note: TimelineNote = {
				pitch: iv.pitch,
				partId: iv.partId,
				expression: iv.expression,
			};
			if (Math.abs(iv.startMs - startMs) <= TIMELINE_MS_EPSILON) {
				if (iv.sustainedOnStart) {
					sustained.push(note);
				} else {
					started.push(note);
				}
			} else {
				sustained.push(note);
			}
		}
		steps.push({ startMs, endMs, started, sustained });
	}

	return steps;
}
