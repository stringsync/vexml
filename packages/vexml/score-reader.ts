import {
	type Barline,
	type BeamRun,
	Chord,
	Clef,
	Dashes,
	Direction,
	Dynamics,
	type EndingSystem,
	type Harmony,
	type Key,
	MElement,
	type Measure,
	type Metronome,
	type MetronomeNote,
	Note,
	type Part,
	type PartGroupSpan,
	type Score,
	Sound,
	type Time,
} from '@stringsync/mdom';
import { Appearance } from './appearance';
import type { ChordFrame } from './chord-diagram-glyph';
import { DEFAULT_TEMPO_BPM, EPSILON } from './constants';
import {
	ANY_STAFF,
	DocumentLayout,
	type LayoutBlock,
	type PageMargins,
} from './document-layout';
import type { DynamicGlyphs } from './dynamic-glyphs';
import { fontScaleOf } from './font-scale';
import {
	inferMeasureAccidentals,
	scoreInfersAccidentals,
} from './inferred-accidentals';
import type { ImageSourceRef } from './loaded-images';
import type { ModulationNote, TempoModulation } from './metronome-glyph';
import {
	isTechniqueLabel,
	type LabelledLine,
	type LineLabel,
	mergeVoiceLines,
	OpenLines,
} from './open-lines';
import type { PaintVoice } from './paint-op';
import {
	BEATER_GLYPHS,
	PERCUSSION_GLYPHS,
	STICK_GLYPHS,
	TIMPANI_GLYPH,
	TIP_INDEX,
} from './percussion-glyphs';
import type { Jump, TempoChange, TempoCue } from './sequence';
import { smuflGlyph } from './smufl';
import { readTempoWord } from './tempo-words';
import { ENCLOSURE_SHAPES, type EnclosureShape } from './text-enclosure';
import { fifthsKeySpec } from './theoretical-key';

interface NoteReads {
	beams: Note['beams'];
	technicals: Note['technicals'];
	lyrics: Note['lyrics'];
	ornaments: Note['ornaments'];
	accidentalMarks: MElement[];
	dots: number;
	accidental: Note['accidental'];
	ties: Note['ties'];
	chordMember: boolean;
}

export class ScoreReader {
	private readonly measureBeats = new Map<Note, number | null>();
	private readonly lengths = new Map<Note, number | null>();
	private readonly noteLists = new WeakMap<Measure, Note[]>();
	private readonly noteReads = new WeakMap<Note, Partial<NoteReads>>();
	private readonly pickupCache = new WeakMap<Measure, boolean>();
	// Read per measure and staff by the layout and every draw pass alike.
	private readonly midClefCache = new WeakMap<
		Measure,
		Map<string, { beat: number; clef: Clef }[]>
	>();
	private readonly midKeyCache = new WeakMap<
		Measure,
		Map<string, { beat: number; key: Key }[]>
	>();
	private readonly midTimeCache = new WeakMap<
		Measure,
		Map<string, { beat: number; time: Time }[]>
	>();
	private readonly staffVoiceCache = new WeakMap<
		Measure,
		Map<string, StaffVoice[]>
	>();
	private readonly voiceCache = new WeakMap<Measure, MeasureVoice[]>();
	private readonly divisionsByMeasure = new WeakMap<Measure, number>();
	// One staff's <measure-style> regions, walked once per part and staff (see staffStylesOf).
	private readonly staffStyleCache = new WeakMap<
		Part,
		Map<string, StaffStyle[]>
	>();
	private readonly wordFonts = new WeakMap<Score, MElement | null>();
	// Staves of a part that carry lyrics anywhere in the score, walked once per part.
	private readonly lyricStavesByPart = new WeakMap<Part, Set<string>>();
	private readonly directionLineCache = new WeakMap<
		Part,
		ReturnType<typeof mergeVoiceLines>
	>();
	private readonly tempoWordCache = new WeakMap<
		Measure,
		Map<Direction, Direction>
	>();
	private readonly inferredAccidentalScores = new WeakMap<Score, boolean>();
	private readonly inferredAccidentalCache = new WeakMap<
		Measure,
		Map<string, Map<Note, number>>
	>();

	// Only to answer whether a dynamic marking can be drawn as music (see dynamicsOf). The
	// spelling itself belongs to the draw pass, not to a read.
	constructor(private readonly dynamics: DynamicGlyphs) {}

	/*
	 * Note.measureBeat and Note.beats, read once per note. mdom finds a note's <divisions> by
	 * gathering the <attributes> of every earlier measure in the part, so each read costs the
	 * part's length. Layout, both draw passes and playback all ask about every note. A
	 * ScoreReader lives for one render, over a document that doesn't change under it.
	 */
	measureBeatOf(note: Note): number | null {
		if (!this.measureBeats.has(note)) {
			this.measureBeats.set(note, note.measureBeat);
		}
		return this.measureBeats.get(note) ?? null;
	}

	beatsOf(note: Note): number | null {
		if (!this.lengths.has(note)) {
			this.lengths.set(note, note.beats);
		}
		return this.lengths.get(note) ?? null;
	}

	notesOf(measure: Measure): Note[] {
		let notes = this.noteLists.get(measure);
		if (!notes) {
			notes = measure.notes;
			this.noteLists.set(measure, notes);
		}
		return notes;
	}

	private readNote<K extends keyof NoteReads>(
		note: Note,
		key: K,
		read: () => NoteReads[K],
	): NoteReads[K] {
		let reads = this.noteReads.get(note);
		if (!reads) {
			reads = {};
			this.noteReads.set(note, reads);
		}
		let value = reads[key];
		if (value === undefined) {
			value = read();
			reads[key] = value;
		}
		return value as NoteReads[K];
	}

	beamsOf(note: Note): Note['beams'] {
		return this.readNote(note, 'beams', () => note.beams);
	}

	technicalsOf(note: Note): Note['technicals'] {
		return this.readNote(note, 'technicals', () => note.technicals);
	}

	/*
	 * Whether `part` is a guitar or other fretted plucked-string part, where Behind Bars
	 * p. 373 places unplaced circled `<string>` numbers on whichever side of the stave is
	 * closest to the note (unlike bowed strings, p. 394, which default above the stave).
	 */
	isPluckedStringPart(part: Part): boolean {
		const cached = this.pluckedStringParts.get(part);
		if (cached !== undefined) {
			return cached;
		}
		const result = this.detectPluckedStringPart(part);
		this.pluckedStringParts.set(part, result);
		return result;
	}

	private readonly pluckedStringParts = new WeakMap<Part, boolean>();

	private detectPluckedStringPart(part: Part): boolean {
		const entry = part.score
			.child('part-list')
			?.childrenNamed('score-part')
			.find((scorePart) => scorePart.getAttribute('id') === part.id);
		const sounds =
			entry
				?.childrenNamed('score-instrument')
				.map((inst) => inst.child('instrument-sound')?.text?.trim() ?? '')
				.filter(Boolean) ?? [];
		if (
			sounds.some(
				(sound) =>
					sound.startsWith('pluck.') && !sound.startsWith('pluck.harp'),
			)
		) {
			return true;
		}
		const names = [
			entry?.child('part-name')?.text ?? '',
			entry?.child('part-abbreviation')?.text ?? '',
			...(entry
				?.childrenNamed('score-instrument')
				.map((inst) => inst.child('instrument-name')?.text ?? '') ?? []),
		];
		if (
			names.some((name) =>
				/\b(guitar|lute|banjo|mandolin|ukulele|vihuela|theorbo)\b/i.test(name),
			)
		) {
			return true;
		}
		const first = part.measures[0];
		if (!first) {
			return false;
		}
		let count = Math.max(part.staveCount, 1);
		while (first.getClef(String(count + 1))) {
			count++;
		}
		for (let s = 1; s <= count; s++) {
			if (first.getClef(String(s))?.sign === 'TAB') {
				return true;
			}
		}
		const firstClef = first.getClef('1');
		const isBowedOrVocal = sounds.some(
			(sound) => sound.startsWith('strings.') || sound.startsWith('voice.'),
		);
		return (
			!isBowedOrVocal &&
			firstClef?.sign === 'G' &&
			firstClef.octaveChange === -1
		);
	}

	/*
	 * Whether `note` sits on the lower stave of a two-stave notation grand staff (piano,
	 * keyboard, harp): staff 2 of a part with two non-TAB staves. Used for defaults such
	 * as left-hand fingering below the bass stave (Behind Bars p. 309).
	 */
	isLowerGrandStaff(note: Note): boolean {
		if (note.staff !== '2') {
			return false;
		}
		const part = note.measure.part;
		const first = part.measures[0];
		let count = Math.max(part.staveCount, 1);
		while (first?.getClef(String(count + 1))) {
			count++;
		}
		if (count !== 2) {
			return false;
		}
		return (
			first?.getClef('1')?.sign !== 'TAB' && first?.getClef('2')?.sign !== 'TAB'
		);
	}

	lyricsOf(note: Note): Note['lyrics'] {
		return this.readNote(note, 'lyrics', () => {
			// MusicXML 4.0: <lyric print-object> overrides <note print-lyric>, which
			// overrides <note print-object> (when print-object="no", print-lyric defaults to "no").
			const notePrintLyric = note.getAttribute('print-lyric');
			const defaultVisible =
				notePrintLyric !== null ? notePrintLyric !== 'no' : note.printObject;
			return note.lyrics.filter((lyric) => {
				const lyricPrint = lyric.getAttribute('print-object');
				return lyricPrint !== null ? lyricPrint !== 'no' : defaultVisible;
			});
		});
	}

	ornamentsOf(note: Note): Note['ornaments'] {
		return this.readNote(note, 'ornaments', () => note.ornaments);
	}

	/* Standalone <notations><accidental-mark> children outside any <ornaments> block. */
	accidentalMarksOf(note: Note): MElement[] {
		return this.readNote(note, 'accidentalMarks', () =>
			note
				.childrenNamed('notations')
				.flatMap((notations) => notations.childrenNamed('accidental-mark')),
		);
	}

	dotsOf(note: Note): number {
		return this.readNote(note, 'dots', () => note.dots);
	}

	accidentalOf(note: Note): Note['accidental'] {
		return this.readNote(note, 'accidental', () => note.accidental);
	}

	/*
	 * Whether `score` declares `<supports element="accidental" type="no"/>`, meaning printed
	 * accidentals should be inferred from `<pitch><alter>`, the key signature, and bar state.
	 */
	infersAccidentals(score: Score): boolean {
		let infers = this.inferredAccidentalScores.get(score);
		if (infers === undefined) {
			infers = scoreInfersAccidentals(score);
			this.inferredAccidentalScores.set(score, infers);
		}
		return infers;
	}

	/*
	 * The inferred printed accidental alteration for `note` when its score declares
	 * `<supports element="accidental" type="no"/>`, or undefined when no sign is inferred.
	 */
	inferredAccidentalOf(note: Note): number | undefined {
		const measure = note.measure;
		if (!this.infersAccidentals(measure.part.score)) {
			return undefined;
		}
		const staffNumber = note.staff;
		let byStaff = this.inferredAccidentalCache.get(measure);
		if (!byStaff) {
			byStaff = new Map();
			this.inferredAccidentalCache.set(measure, byStaff);
		}
		let byNote = byStaff.get(staffNumber);
		if (!byNote) {
			byNote = inferMeasureAccidentals(measure, staffNumber, this);
			byStaff.set(staffNumber, byNote);
		}
		return byNote.get(note);
	}

	tiesOf(note: Note): Note['ties'] {
		return this.readNote(note, 'ties', () => note.ties);
	}

	isChordMember(note: Note): boolean {
		return this.readNote(note, 'chordMember', () => note.isChordMember);
	}

	/*
	 * The beam groups of one voice's leads. A visible `<stem>none</stem>` note has no stem for a
	 * beam to join, so the run splits around it; a side left with one note has no beam and
	 * keeps its flag. Rests never have stems, and a hidden note draws nothing to protect, so
	 * neither splits a run.
	 */
	beamRuns(notes: Note[]): BeamRun[] {
		const runs: BeamRun[] = [];
		let main: BeamRun | null = null;
		let grace: BeamRun | null = null;
		for (const note of notes) {
			if (this.isChordMember(note)) {
				continue;
			}
			const isGrace = note.isGrace;
			if (!isGrace) {
				grace = null;
			}
			const beams = this.beamsOf(note);
			const value = beams.find((beam) => beam.number === '1')?.text ?? null;
			let current: BeamRun | null = isGrace ? grace : main;
			if (value === 'begin') {
				current = { notes: [note], breaksAfter: [] };
				runs.push(current);
			} else if (value !== null) {
				current?.notes.push(note);
			} else if (beams.length === 0 && note.isRest) {
				continue;
			} else {
				current = null;
			}
			if (isGrace) {
				grace = current;
			} else {
				main = current;
			}
			if (
				current &&
				beams.some((beam) => beam.number !== '1' && beam.text === 'end')
			) {
				current.breaksAfter.push(current.notes.length - 1);
			}
		}
		const split = runs.flatMap((run) => this.splitAtStemless(run));
		for (const run of split) {
			run.breaksAfter = run.breaksAfter.filter(
				(index) => index < run.notes.length - 1,
			);
		}
		return split;
	}

	private splitAtStemless(run: BeamRun): BeamRun[] {
		const pieces: BeamRun[] = [];
		let piece: BeamRun | null = null;
		for (const [index, note] of run.notes.entries()) {
			if (
				note.stem === 'none' &&
				!note.isRest &&
				note.printObject &&
				!this.noteStyleOf(note).hidden
			) {
				piece = null;
				continue;
			}
			if (!piece) {
				piece = { notes: [], breaksAfter: [] };
				pieces.push(piece);
			}
			piece.notes.push(note);
			if (run.breaksAfter.includes(index)) {
				piece.breaksAfter.push(piece.notes.length - 1);
			}
		}
		return pieces;
	}

	/*
	 * One staff's renderable content from a measure's voices; see {@link StaffVoice}.
	 *
	 * A voice is PROJECTED onto the staff rather than assigned to one: each chord keeps only
	 * the notes whose own `<staff>` names this staff. That is what makes cross-staff writing
	 * work: a piano voice that runs up out of the bass staff mid-beam has its upper notes
	 * drawn on the treble staff, where the composer put them, instead of climbing out of the
	 * bass staff on five ledger lines. A chord split across both staves lands as two partial
	 * chords, one per staff, sharing an onset.
	 *
	 * A voice with nothing on this staff drops out entirely (an empty voice would crash the
	 * formatter), and one that never leaves its own staff projects to itself unchanged: the
	 * single-staff case is untouched.
	 *
	 * The layout (measuring) and draw passes must select identically, so the projection lives
	 * here, read once per measure and staff: mdom rebuilds a measure's voices and chords on
	 * every read, and the layout, the stem planner and each draw pass all ask.
	 */
	staffVoices(measure: Measure, staffNumber: string): StaffVoice[] {
		let byStaff = this.staffVoiceCache.get(measure);
		if (!byStaff) {
			byStaff = new Map();
			this.staffVoiceCache.set(measure, byStaff);
		}
		let staffVoices = byStaff.get(staffNumber);
		if (!staffVoices) {
			staffVoices = this.projectVoices(this.voicesOf(measure), staffNumber);
			byStaff.set(staffNumber, staffVoices);
		}
		return staffVoices;
	}

	/*
	 * A measure's voices and their chords, read once: mdom rebuilds both on every read, and a
	 * measure is asked once per staff and again for its onsets.
	 */
	voicesOf(measure: Measure): MeasureVoice[] {
		let voices = this.voiceCache.get(measure);
		if (!voices) {
			voices = measure.voices.map((voice) => ({
				staff: voice.staff,
				chords: voice.chords,
			}));
			this.voiceCache.set(measure, voices);
		}
		return voices;
	}

	private projectVoices(
		voices: MeasureVoice[],
		staffNumber: string,
	): StaffVoice[] {
		const out: StaffVoice[] = [];
		for (const voice of voices) {
			const chords: Chord[] = [];
			for (const chord of voice.chords) {
				const notes = chord.notes.filter((note) => note.staff === staffNumber);
				// Keep the original Chord identity when the whole chord stays: it's the key
				// the hit index maps noteheads back through.
				if (notes.length === chord.notes.length) {
					chords.push(chord);
				} else if (notes.length > 0) {
					chords.push(new Chord(notes));
				}
			}
			if (chords.length > 0) {
				out.push({
					chords,
					// mdom sets a voice's staff from its FIRST note, so exactly one staff owns
					// each voice's beams: the run is grouped once and spans whatever staves its
					// notes landed on.
					beamChords: voice.staff === staffNumber ? voice.chords : null,
					run: voice.chords,
				});
			}
		}
		return out;
	}

	/*
	 * What a `<key>` prints, as an equality key: the string to compare against the previous
	 * measure's to spot a mid-piece key change, and the test for "does this staff draw a
	 * signature at all" (null when it draws nothing).
	 *
	 * Traditional and theoretical keys are identified by their `<fifths>` spec so modes sharing
	 * the same sharp/flat count do not trigger a false key change. A non-traditional key
	 * (<key-step>/<key-alter> instead of <fifths>) is identified by the alterations it lists,
	 * read positionally the way the drawing side reads them.
	 */
	keyIdentity(key: Key | null): string | null {
		if (!key) {
			return null;
		}
		const alterations = key.alterations ?? [];
		if (alterations.length === 0) {
			if (key.fifths !== null && key.fifths !== undefined) {
				return fifthsKeySpec(key.fifths);
			}
			if (key.rootNote) {
				return key.rootNote;
			}
			return null;
		}
		return alterations.map((a) => `${a.step}${a.alter}`).join(' ');
	}

	/*
	 * Whether a measure should be sized proportionally to its notes instead of padded to a full
	 * bar: any explicit `<measure implicit="yes">` (pickup bar or split-bar second half), or an
	 * incomplete opening measure 1 (`0 < beats < meter`, excluding empty bars and whole-measure
	 * rests) as exported by notation tools such as MuseScore. Evaluated across the score column
	 * so a resting sibling part does not pad an opening pickup back to a full bar.
	 */
	isPickupMeasure(measure: Measure): boolean {
		const cached = this.pickupCache.get(measure);
		if (cached !== undefined) {
			return cached;
		}
		const result = this.computeIsPickupMeasure(measure);
		this.pickupCache.set(measure, result);
		return result;
	}

	private computeIsPickupMeasure(measure: Measure): boolean {
		const index = measure.index;
		const column = measure.part.score.parts
			.map((part) => part.measures[index])
			.filter((m): m is Measure => m !== undefined);
		if (column.some((m) => m.isImplicit)) {
			return true;
		}
		if (index !== 0 || !column.some((m) => m.part.measures.length > 1)) {
			return false;
		}
		const nextColumn = measure.part.score.parts
			.map((part) => part.measures[1])
			.filter((m): m is Measure => m !== undefined);
		if (!this.columnFillsMeter(nextColumn)) {
			return false;
		}
		let hasMeter = false;
		let hasRealContent = false;
		for (const m of column) {
			const notes = this.notesOf(m).filter(
				(n) => !n.isGrace && !this.isChordMember(n),
			);
			const voiceCounts = new Map<string, number>();
			const voiceBeats = new Map<string, number>();
			const byStaff = new Map<string | undefined, Note[]>();
			for (const n of notes) {
				const voiceKey = `${n.staff ?? ''}:${n.voice}`;
				voiceCounts.set(voiceKey, (voiceCounts.get(voiceKey) ?? 0) + 1);
				const list = byStaff.get(n.staff);
				if (list) {
					list.push(n);
				} else {
					byStaff.set(n.staff, [n]);
				}
			}
			for (const [staff, staffNotes] of byStaff) {
				const meter = this.effectiveMeterBeats(m, staff);
				if (meter > 0) {
					hasMeter = true;
				}
				for (const n of staffNotes) {
					const voiceKey = `${n.staff ?? ''}:${n.voice}`;
					const voiceCount = voiceCounts.get(voiceKey) ?? 0;
					if (this.isWholeMeasureRest(n, voiceCount)) {
						continue;
					}
					hasRealContent = true;
					const duration = this.beatsOf(n) ?? 0;
					const total = (voiceBeats.get(voiceKey) ?? 0) + duration;
					voiceBeats.set(voiceKey, total);
					const end = Math.max((this.measureBeatOf(n) ?? 0) + duration, total);
					if (meter > 0 && end >= meter - EPSILON) {
						return false;
					}
				}
			}
		}
		return hasMeter && hasRealContent;
	}

	private columnFillsMeter(column: Measure[]): boolean {
		for (const m of column) {
			const notes = this.notesOf(m).filter(
				(n) => !n.isGrace && !this.isChordMember(n),
			);
			const voiceCounts = new Map<string, number>();
			const voiceBeats = new Map<string, number>();
			const byStaff = new Map<string | undefined, Note[]>();
			for (const n of notes) {
				const voiceKey = `${n.staff ?? ''}:${n.voice}`;
				voiceCounts.set(voiceKey, (voiceCounts.get(voiceKey) ?? 0) + 1);
				const list = byStaff.get(n.staff);
				if (list) {
					list.push(n);
				} else {
					byStaff.set(n.staff, [n]);
				}
			}
			for (const [staff, staffNotes] of byStaff) {
				const meter = this.effectiveMeterBeats(m, staff);
				if (meter <= 0) {
					continue;
				}
				for (const n of staffNotes) {
					const voiceKey = `${n.staff ?? ''}:${n.voice}`;
					const voiceCount = voiceCounts.get(voiceKey) ?? 0;
					if (this.isWholeMeasureRest(n, voiceCount)) {
						return true;
					}
					const duration = this.beatsOf(n) ?? 0;
					const total = (voiceBeats.get(voiceKey) ?? 0) + duration;
					voiceBeats.set(voiceKey, total);
					const end = Math.max((this.measureBeatOf(n) ?? 0) + duration, total);
					if (end >= meter - EPSILON) {
						return true;
					}
				}
			}
		}
		return false;
	}

	private isWholeMeasureRest(note: Note, voiceCount: number): boolean {
		if (!note.isRest) {
			return false;
		}
		if (note.isMeasureRest) {
			return true;
		}
		return voiceCount === 1 && (note.type === 'whole' || note.type === 'breve');
	}

	private effectiveMeterBeats(measure: Measure, staffNumber?: string): number {
		const beats = this.meterBeats(measure.getTime(staffNumber));
		if (beats === 0) {
			return 0;
		}
		const ratio = this.polymetreRatio(measure, staffNumber);
		return ratio ? (beats * ratio.normal) / ratio.actual : beats;
	}

	/*
	 * The beat length a measure's width is floored at (see meterBeats), except for a pickup or
	 * split-bar measure (see isPickupMeasure), which floors at 0 so it is sized to the music it
	 * actually holds instead of padded out to a full bar.
	 */
	meterFloor(measure: Measure, staffNumber?: string): number {
		if (this.isPickupMeasure(measure)) {
			return 0;
		}
		return this.effectiveMeterBeats(measure, staffNumber);
	}

	/*
	 * When every non-tuplet note on a staff carries the same unbracketed <time-modification>
	 * ratio and none is a tremolo (e.g. a 6/4 part scaled 3:2 against a 2/2 part with
	 * coinciding barlines, Behind Bars pp. 174–175), return that ratio so the bar's meter floor
	 * and note ticks scale proportionally. Returns null for ordinary bars, partial tuplets,
	 * cross-staff tuplets, and tremolo-only subdivisions.
	 */
	polymetreRatio(
		measure: Measure,
		staffNumber?: string,
	): { actual: number; normal: number } | null {
		const notes = this.notesOf(measure);
		// Pre-scan for unmatched <tuplet type="stop"> per voice: notes before one belong to a
		// cross-barline tuplet started in an earlier measure, not unbracketed polymetre.
		const unmatchedStopIndex = new Map<string, number>();
		const scanOpen = new Map<string, Set<string>>();
		notes.forEach((note, index) => {
			if (note.isGrace || this.isChordMember(note)) {
				return;
			}
			let open = scanOpen.get(note.voice);
			for (const tuplet of note.tuplets) {
				if (tuplet.tupletType === 'start') {
					if (!open) {
						open = new Set();
						scanOpen.set(note.voice, open);
					}
					open.add(tuplet.number);
				} else if (tuplet.tupletType === 'stop') {
					if (open?.has(tuplet.number)) {
						open.delete(tuplet.number);
					} else if (
						tuplet.partner &&
						tuplet.partner.note.measure !== note.measure
					) {
						unmatchedStopIndex.set(note.voice, index);
					}
				}
			}
		});
		const openTuplets = new Map<string, Set<string>>();
		let ratio: { actual: number; normal: number } | null = null;
		for (let index = 0; index < notes.length; index++) {
			const note = notes[index];
			if (!note || note.isGrace || this.isChordMember(note)) {
				continue;
			}
			// Track <tuplet> spans across all staves of the voice before filtering by staffNumber,
			// so a cross-staff tuplet whose start/stop sit on another staff isn't misread as
			// unbracketed time-modification on this staff.
			let open = openTuplets.get(note.voice);
			let inTuplet =
				(open?.size ?? 0) > 0 ||
				index <= (unmatchedStopIndex.get(note.voice) ?? -1);
			for (const tuplet of note.tuplets) {
				if (tuplet.tupletType === 'start') {
					if (!open) {
						open = new Set();
						openTuplets.set(note.voice, open);
					}
					open.add(tuplet.number);
					inTuplet = true;
				} else if (tuplet.tupletType === 'stop') {
					inTuplet = true;
					open?.delete(tuplet.number);
				}
			}
			if (staffNumber !== undefined && note.staff !== staffNumber) {
				continue;
			}
			if (inTuplet) {
				continue;
			}
			if (this.ornamentsOf(note).some((o) => o.ornamentType === 'tremolo')) {
				return null;
			}
			const tm = note.timeModification;
			if (!tm || tm.actual <= 0 || tm.normal <= 0) {
				return null;
			}
			if (ratio === null) {
				ratio = { actual: tm.actual, normal: tm.normal };
			} else if (
				Math.abs(ratio.normal / ratio.actual - tm.normal / tm.actual) > EPSILON
			) {
				return null;
			}
		}
		return ratio;
	}

	/*
	 * A meter's length in quarter-note beats (4/4 -> 4, 6/8 -> 3, 2/2 -> 4). 0 when
	 * unmetered or absent, so callers fall back to the content's own end. Flooring a
	 * measure's endBeat at this pads an underfull measure (e.g. a final fragment) with
	 * trailing ghosts, reserving the missing time as blank space instead of letting the
	 * formatter justify the last note flush against the end barline.
	 */
	meterBeats(time: Time | null): number {
		if (!time || time.isSenzaMisura) {
			return 0;
		}
		let total = 0;
		// A composite meter lists several beats/beat-type pairs (2/4 + 3/8); an additive one
		// writes a summed numerator in a single pair ("3+2" over 8). Both add up to the bar.
		for (const component of time.components) {
			const beatType = Number(component.beatType);
			if (!beatType) {
				return 0;
			}
			for (const term of component.beats.split('+')) {
				const beats = Number(term);
				if (!beats) {
					return 0;
				}
				total += (beats / beatType) * 4;
			}
		}
		return total;
	}

	/* The meter's beat in quarter-note beats (1 in 4/4, 1.5 in 6/8, 2 in 2/2). */
	beatUnit(time: Time | null): number {
		return beatUnit(time);
	}

	/*
	 * A measure's <barline location="middle"> dividers: the beat each one falls on and its
	 * <bar-style>. These are the barlines that land off the measure edge, such as a double bar or a
	 * dotted divider mid-bar, which MusicXML writes between two notes rather than at an
	 * edge. Left/right barlines are the measure's own edges and are read elsewhere.
	 */
	midBarlinesOf(measure: Measure): MidBarline[] {
		return measure.barlines
			.filter(
				(barline) =>
					barline.location === 'middle' &&
					isPrinted(barline) &&
					isPrinted(barline.child('bar-style')),
			)
			.map((barline) => ({
				beat: barline.measureBeat ?? 0,
				style: barline.barStyle ?? 'regular',
				color: barlineColorOf(barline),
				source: barline,
			}));
	}

	/* The explicit barline at one measure edge, if the document wrote one. */
	barlineAt(measure: Measure, location: 'left' | 'right'): Barline | null {
		return (
			measure.barlines.find((barline) => barline.location === location) ?? null
		);
	}

	private barlineLocationOf(barline: Barline): 'left' | 'right' | 'middle' {
		if (barline.location === 'left') {
			return 'left';
		}
		if (barline.location === 'middle') {
			return 'middle';
		}
		return 'right';
	}

	/*
	 * The fermatas a measure's `<barline>`s carry: a hold over a left, right, or middle bar
	 * line. mdom's Barline has no getter for them, so each `<fermata>` child is read off the
	 * element: its text is the shape (empty means normal) and type="inverted" puts it below.
	 * A barline may carry two, one upright and one inverted.
	 */
	barlineFermatasOf(measure: Measure): BarlineFermata[] {
		return measure.barlines.flatMap((barline) => {
			if (!isPrinted(barline)) {
				return [];
			}
			const location = this.barlineLocationOf(barline);
			return barline
				.childrenNamed('fermata')
				.filter((fermata) => isPrinted(fermata))
				.map((fermata) => {
					const color = colorOf(fermata) ?? colorOf(barline);
					return {
						location,
						shape: fermata.text?.trim() || 'normal',
						inverted: fermata.getAttribute('type') === 'inverted',
						fermata,
						...(color ? { color } : {}),
						...(location === 'middle' ? { source: barline } : {}),
					};
				});
		});
	}

	/*
	 * The `<wavy-line>` marks a measure's `<barline>`s carry (MusicXML 4.0 `<barline><wavy-line>`).
	 * Drawn at the barline's edge or middle divider, above the part's top stave (or below its
	 * bottom stave when `placement="below"`).
	 */
	barlineWavyLinesOf(measure: Measure): BarlineWavyLine[] {
		return measure.barlines.flatMap((barline) => {
			if (!isPrinted(barline)) {
				return [];
			}
			const location = this.barlineLocationOf(barline);
			return barline
				.childrenNamed('wavy-line')
				.filter((wavy) => isPrinted(wavy))
				.map((wavy) => ({
					location,
					placement:
						wavy.getAttribute('placement') === 'below' ? 'below' : 'above',
					glyph: smuflGlyph(wavy.getAttribute('smufl')) ?? '\uEAB0',
					color: colorOf(wavy) ?? colorOf(barline),
					position: this.positionOf(wavy),
					...(location === 'middle' ? { source: barline } : {}),
				}));
		});
	}

	/*
	 * A measure's mid-measure <clef> changes for one staff: Measure.clefChanges, minus any
	 * landing at beat 0 (which Measure.getClef already resolves as the staff's opening clef,
	 * including a post-<backup> beat-0 clef on a grand staff's lower staff).
	 */
	midClefsOf(
		measure: Measure,
		staffNumber: string,
	): { beat: number; clef: Clef }[] {
		let byStaff = this.midClefCache.get(measure);
		if (!byStaff) {
			byStaff = new Map();
			this.midClefCache.set(measure, byStaff);
		}
		let changes = byStaff.get(staffNumber);
		if (!changes) {
			changes = measure
				.clefChanges(staffNumber)
				// after-barline="yes" holds the clef back from the end of the measure to the
				// next one's opening, past the barline.
				.filter(
					(change) =>
						change.beat > EPSILON &&
						change.clef.getAttribute('after-barline') !== 'yes',
				);
			byStaff.set(staffNumber, changes);
		}
		return changes;
	}

	/*
	 * A measure's mid-measure <key> changes for one staff: Measure.keyChanges, minus beat-0
	 * declarations and hidden keys (`print-object="no"`).
	 */
	midKeysOf(
		measure: Measure,
		staffNumber: string,
	): { beat: number; key: Key }[] {
		let byStaff = this.midKeyCache.get(measure);
		if (!byStaff) {
			byStaff = new Map();
			this.midKeyCache.set(measure, byStaff);
		}
		let changes = byStaff.get(staffNumber);
		if (!changes) {
			changes = measure
				.keyChanges(staffNumber)
				.filter(
					(change) =>
						change.beat > EPSILON &&
						change.key.getAttribute('print-object') !== 'no',
				);
			byStaff.set(staffNumber, changes);
		}
		return changes;
	}

	/*
	 * A measure's mid-measure <time> changes for one staff: Measure.timeChanges, minus beat-0
	 * declarations and hidden times (`print-object="no"`).
	 */
	midTimesOf(
		measure: Measure,
		staffNumber: string,
	): { beat: number; time: Time }[] {
		let byStaff = this.midTimeCache.get(measure);
		if (!byStaff) {
			byStaff = new Map();
			this.midTimeCache.set(measure, byStaff);
		}
		let changes = byStaff.get(staffNumber);
		if (!changes) {
			changes = measure
				.timeChanges(staffNumber)
				.filter(
					(change) =>
						change.beat > EPSILON &&
						change.time.getAttribute('print-object') !== 'no',
				);
			byStaff.set(staffNumber, changes);
		}
		return changes;
	}

	/*
	 * The score's <measure-style><multiple-rest> runs: each lead measure's index mapped to how
	 * many measures it consolidates, plus the indexes those runs swallow. A multirest is drawn
	 * as ONE wide measure holding the thick horizontal bar, so the swallowed measures are given
	 * no box by the layout planner and the draw pass skips them (the document keeps them, so
	 * playback still counts the full rest).
	 *
	 * A run only collapses when EVERY part (and every staff within it; see multiRestCountOf)
	 * declares the same count at the same measure. Parts are laid out in one grid of measure
	 * columns, so collapsing three bars of a resting flute against three played bars of a violin
	 * would shear the two apart.
	 */
	multiRestsOf(parts: Part[]): {
		leads: Map<number, number>;
		hidden: Set<number>;
		symbols: Set<number>;
	} {
		const leads = new Map<number, number>();
		const hidden = new Set<number>();
		const symbols = new Set<number>();
		const measureCount = Math.max(
			0,
			...parts.map((part) => part.measures.length),
		);
		for (let m = 0; m < measureCount; m++) {
			if (hidden.has(m)) {
				continue;
			}
			const count = this.multiRestCountOf(parts[0]?.measures[m]);
			if (
				!count ||
				count < 2 ||
				!parts.every(
					(part) => this.multiRestCountOf(part.measures[m]) === count,
				)
			) {
				continue;
			}
			leads.set(m, count);
			if (this.multiRestUsesSymbols(parts[0]?.measures[m])) {
				symbols.add(m);
			}
			for (let swallowed = m + 1; swallowed < m + count; swallowed++) {
				hidden.add(swallowed);
			}
		}
		return { leads, hidden, symbols };
	}

	/** The `<multiple-rest>` element opening a consolidated rest in `measure`, or null. */
	multiRestSourceOf(
		measure: Measure | undefined,
		staffNumber: string,
	): MElement | null {
		if (!measure) {
			return null;
		}
		for (const attrs of measure.childrenNamed('attributes')) {
			for (const style of attrs.childrenNamed('measure-style')) {
				const number = style.getAttribute('number');
				if (number && number !== staffNumber) {
					continue;
				}
				const rest = style.child('multiple-rest');
				if (rest) {
					return rest;
				}
			}
		}
		return null;
	}

	/*
	 * Whether a measure's <multiple-rest> asks for old-style rest symbols (use-symbols="yes")
	 * instead of the thick bar. mdom keeps only the count, so the attribute is read off the raw
	 * element. The first staff speaks for the column, as multiRestCountOf does.
	 */
	private multiRestUsesSymbols(measure: Measure | undefined): boolean {
		for (const node of measure?.children ?? []) {
			if (!(node instanceof MElement) || node.tag !== 'attributes') {
				continue;
			}
			for (const style of node.childrenNamed('measure-style')) {
				const number = style.getAttribute('number');
				if (number !== null && number !== '1') {
					continue;
				}
				const rest = style.child('multiple-rest');
				if (rest?.getAttribute('use-symbols') === 'yes') {
					return true;
				}
			}
		}
		return false;
	}

	/*
	 * What one staff's <measure-style> draws in place of a measure's written-out notes, or
	 * null when the notes draw. MusicXML has the repeated music written out in full either
	 * way (so playback plays it as written); the style only says it is shown as a sign.
	 *
	 * A <measure-repeat> covers whole measures, from the measure its start sits in up to the
	 * one its stop sits in. A <beat-repeat>, or a <slash> without stems, replaces the notes
	 * as a whole only when its span covers the whole measure, excepts no voice, and carries
	 * no printed lyrics; any other span hides its notes one by one (see noteStyleOf) so
	 * excepted voices and lyrics still draw.
	 */
	measureStyleOf(
		measure: Measure,
		staffNumber: string,
	): MeasureStyleMark | null {
		const style = this.staffStylesOf(measure.part, staffNumber)[measure.index];
		if (!style) {
			return null;
		}
		if (style.repeat) {
			return { kind: 'measure-repeat', ...style.repeat };
		}
		const hasLyrics = this.notesOf(measure).some(
			(note) => note.staff === staffNumber && this.lyricsOf(note).length > 0,
		);
		if (hasLyrics) {
			return null;
		}
		const covers = (span: Span & { except: string[] }) =>
			span.from <= EPSILON &&
			span.to >= style.length - EPSILON &&
			span.except.length === 0;
		const beatRepeat = style.beatRepeats.find(covers);
		if (beatRepeat) {
			return {
				kind: 'beat-repeat',
				slashes: beatRepeat.slashes,
				dots: beatRepeat.dots,
				beats: beatsAcross(style.length, beatRepeat.unit),
				length: style.length,
			};
		}
		const slash = style.slashes.find((span) => !span.stems && covers(span));
		if (slash) {
			return {
				kind: 'beat-slash',
				unit: slash.unit,
				dots: slash.dots,
				beats: beatsAcross(style.length, slash.unit),
				length: style.length,
			};
		}
		return null;
	}

	/*
	 * What a beat-level span does to one note of a measure it only partly covers (or that
	 * excepts a voice): hides it, and, on the first hidden note of each of its beats, draws
	 * the sign standing for that beat. The notes stay in the voice, so their beams, ties and
	 * the other voices keep their places. One voice carries the signs, so voices sharing a
	 * span do not stack theirs; a voice named by <except-voice> is left alone.
	 */
	noteStyleOf(note: Note): NoteStyle {
		const measure = note.measure;
		const style = this.staffStylesOf(measure.part, note.staff)[measure.index];
		const onset = this.measureBeatOf(note);
		if (!style || onset === null || note.isGrace) {
			return NOT_STYLED;
		}
		const spanAt = (n: Note, at: number) =>
			[
				...style.beatRepeats.map((span) => ({
					...span,
					kind: 'beat-repeat' as const,
				})),
				...style.slashes
					.filter((span) => !span.stems)
					.map((span) => ({ ...span, kind: 'beat-slash' as const })),
			].find(
				(span) =>
					!span.except.includes(n.voice) &&
					at >= span.from - EPSILON &&
					at < span.to - EPSILON,
			);
		const span = spanAt(note, onset);
		if (!span) {
			return NOT_STYLED;
		}
		const covered = this.notesOf(measure)
			.filter((n) => n.staff === note.staff && !n.isGrace)
			.flatMap((n) => {
				const at = this.measureBeatOf(n);
				return at !== null && spanAt(n, at)?.from === span.from
					? [{ n, at }]
					: [];
			});
		const owner = covered[0]?.n.voice;
		const windowOf = (at: number) =>
			Math.floor((at - span.from + EPSILON) / span.unit);
		const first = covered.find(
			({ n, at }) => n.voice === owner && windowOf(at) === windowOf(onset),
		);
		const anchored =
			note.voice === owner && first !== undefined && first.at === onset;
		const { dots } = span;
		let sign: StyleSign | null = null;
		if (anchored) {
			sign =
				span.kind === 'beat-repeat'
					? { kind: 'beat-repeat', slashes: span.slashes, dots }
					: { kind: 'beat-slash', unit: span.unit, dots };
		}
		return { hidden: true, sign };
	}

	/*
	 * Whether a note sits under a <slash use-stems="yes">: rhythmic notation, its rhythm and
	 * stem kept but its pitch shown as a slash notehead on the middle line.
	 */
	/*
	 * A note's tab <bend> sequence, or null when it has none. Every <bend> element in
	 * <technical> becomes a stage in document order (multi-stage bends like ½ -> 1,
	 * bend -> release -> bend, or pre-bend -> release). The top-level fields mirror the
	 * first stage (with `release` true when a single- or two-stage bend releases) so
	 * existing single-stage callers keep working.
	 */
	bendOf(note: Note): TabBendMark | null {
		const elements = this.technicalsOf(note).filter(
			(t) => t.technicalType === 'bend',
		);
		if (elements.length === 0) {
			return null;
		}
		const stages: TabBendStage[] = elements.map((element) => {
			const bar = element.child('with-bar');
			return {
				semitones: Number(element.child('bend-alter')?.text ?? 0),
				release: element.child('release') !== null,
				preBend: element.child('pre-bend') !== null,
				shape: element.getAttribute('shape') === 'angled' ? 'angled' : 'curved',
				bar: bar ? (bar.text ?? '').trim() : null,
			};
		});
		const first = stages[0];
		if (!first) {
			return null;
		}
		return {
			semitones: first.semitones,
			release: first.release || stages.slice(1).some((stage) => stage.release),
			preBend: first.preBend,
			shape: first.shape,
			bar: first.bar,
			stages,
		};
	}

	isRhythmSlashed(note: Note): boolean {
		const measure = note.measure;
		const style = this.staffStylesOf(measure.part, note.staff)[measure.index];
		const onset = this.measureBeatOf(note) ?? 0;
		return (
			style?.slashes.some(
				(span) =>
					span.stems &&
					onset >= span.from - EPSILON &&
					onset < span.to - EPSILON,
			) ?? false
		);
	}

	/*
	 * Walk one staff's measures in order, carrying each <measure-style> region from its start
	 * to its stop. A <measure-repeat> starts and stops at measure granularity; a <beat-repeat>
	 * or <slash> at the beat its <attributes> block falls on, so its span in each measure is
	 * kept in beats. A region left open runs to the end of the part, as the spec allows.
	 */
	private staffStylesOf(part: Part, staffNumber: string): StaffStyle[] {
		let byStaff = this.staffStyleCache.get(part);
		if (!byStaff) {
			byStaff = new Map();
			this.staffStyleCache.set(part, byStaff);
		}
		const cached = byStaff.get(staffNumber);
		if (cached) {
			return cached;
		}
		const styles: StaffStyle[] = [];
		let repeat: { count: number; slashes: number; start: number } | null = null;
		let beatRepeat: (BeatRepeatStyle & { from: number }) | null = null;
		let slash: (SlashStyle & { from: number }) | null = null;
		for (const measure of part.measures) {
			const m = styles.length;
			const length = this.meterFloor(measure, staffNumber) || measure.endBeat;
			const unitOf = (style: MElement) =>
				slashUnit(style) ?? beatUnit(measure.getTime(staffNumber));
			const style: StaffStyle = {
				repeat: null,
				beatRepeats: [],
				slashes: [],
				length,
			};
			for (const { beat, element } of measureStyleEvents(
				measure,
				staffNumber,
			)) {
				const starts = element.getAttribute('type') === 'start';
				const slashes = Number(element.getAttribute('slashes') ?? 1) || 1;
				const dots = element.getAttribute('use-dots') === 'yes';
				const except = element
					.childrenNamed('except-voice')
					.flatMap((voice) => (voice.text ? [voice.text] : []));
				if (element.tag === 'measure-repeat') {
					repeat = starts
						? { count: Number(element.text) || 1, slashes, start: m }
						: null;
				} else if (element.tag === 'beat-repeat') {
					if (beatRepeat) {
						style.beatRepeats.push({ ...beatRepeat, to: beat });
					}
					beatRepeat = starts
						? { slashes, dots, except, unit: unitOf(element), from: beat }
						: null;
				} else if (element.tag === 'slash') {
					if (slash) {
						style.slashes.push({ ...slash, to: beat });
					}
					slash = starts
						? {
								stems: element.getAttribute('use-stems') === 'yes',
								dots,
								except,
								unit: unitOf(element),
								from: beat,
							}
						: null;
				}
			}
			if (repeat) {
				style.repeat = {
					count: repeat.count,
					slashes: repeat.slashes,
					bar: (m - repeat.start) % repeat.count,
				};
			}
			// Still open at the barline: the span runs to the end of this measure and on from
			// the start of the next.
			if (beatRepeat) {
				style.beatRepeats.push({ ...beatRepeat, to: length });
				beatRepeat = { ...beatRepeat, from: 0 };
			}
			if (slash) {
				style.slashes.push({ ...slash, to: length });
				slash = { ...slash, from: 0 };
			}
			styles.push(style);
		}
		byStaff.set(staffNumber, styles);
		return styles;
	}

	/*
	 * The <clef> in effect at the END of a measure for one staff: its last mid-measure change
	 * if it has one, else the clef it opened with. This is what the NEXT measure compares
	 * against to decide whether to reprint a clef: a change already stated inside a measure
	 * (or as its courtesy clef) must not be stated again at the next barline.
	 */
	clefAtEndOf(measure: Measure | undefined, staffNumber: string): Clef | null {
		if (!measure) {
			return null;
		}
		return (
			this.midClefsOf(measure, staffNumber).at(-1)?.clef ??
			measure.getClef(staffNumber)
		);
	}

	/*
	 * The <key> in effect at the END of a measure for one staff: its last mid-measure change
	 * if it has one, else the key it opened with. Prevents the next measure from reprinting
	 * a key signature that was already drawn mid-measure.
	 */
	keyAtEndOf(measure: Measure | undefined, staffNumber: string): Key | null {
		if (!measure) {
			return null;
		}
		return (
			this.midKeysOf(measure, staffNumber).at(-1)?.key ??
			measure.getKey(staffNumber)
		);
	}

	/*
	 * The <time> in effect at the END of a measure for one staff: its last mid-measure change
	 * if it has one, else the time signature it opened with. Prevents the next measure from
	 * reprinting a time signature that was already drawn mid-measure.
	 */
	timeAtEndOf(measure: Measure | undefined, staffNumber: string): Time | null {
		if (!measure) {
			return null;
		}
		return (
			this.midTimesOf(measure, staffNumber).at(-1)?.time ??
			measure.getTime(staffNumber)
		);
	}

	/*
	 * The player's own opening <clef> at `measureIndex` for `staffNumber`, ignoring any
	 * `additional="yes"` cue clef so a system opening retains the player's full-sized clef
	 * and positions its key signature against it (Behind Bars pp. 573–574).
	 */
	openingClefOf(
		part: Part,
		measureIndex: number,
		staffNumber: string,
	): Clef | null {
		const measure = part.measures[measureIndex];
		if (!measure) {
			return null;
		}
		const current = measure.getClef(staffNumber);
		if (current?.getAttribute('additional') !== 'yes') {
			return current;
		}
		const leadingNonAdditional = (target: Measure): Clef | null => {
			const children = target.children;
			const firstNote = target.notes[0];
			const limit = firstNote ? children.indexOf(firstNote) : children.length;
			for (let i = limit - 1; i >= 0; i--) {
				const node = children[i];
				if (!(node instanceof MElement) || node.tag !== 'attributes') {
					continue;
				}
				const clefs = node.childrenOfType(Clef);
				for (let j = clefs.length - 1; j >= 0; j--) {
					const clef = clefs[j];
					if (
						clef &&
						clef.staff === staffNumber &&
						clef.getAttribute('additional') !== 'yes'
					) {
						return clef;
					}
				}
			}
			return null;
		};
		const own = leadingNonAdditional(measure);
		if (own) {
			return own;
		}
		for (let k = measureIndex - 1; k >= 0; k--) {
			const prev = part.measures[k];
			if (!prev) {
				continue;
			}
			const mid = this.midClefsOf(prev, staffNumber);
			for (let j = mid.length - 1; j >= 0; j--) {
				const clef = mid[j]?.clef;
				if (clef && clef.getAttribute('additional') !== 'yes') {
					return clef;
				}
			}
			const leading = leadingNonAdditional(prev);
			if (leading) {
				return leading;
			}
		}
		return null;
	}

	/**
	 * The `<print><measure-numbering>` that leads `measure`, or null when its <print> sets none.
	 * It holds from here on in its part until the next one, which the caller carries forward.
	 * `system` (which part of the system shows the number) and `staff` (which of the part's
	 * staves the number rides) are null when absent.
	 */
	measureNumberingOf(measure: Measure): MeasureNumberingMark | null {
		const element = measure.print?.child('measure-numbering');
		if (!element) {
			return null;
		}
		const text = element.text?.trim();
		const value =
			text === 'none' || text === 'measure' || text === 'system'
				? text
				: 'system';
		const system = element.getAttribute('system');
		return {
			value,
			system: SYSTEM_RELATIONS.find((relation) => relation === system) ?? null,
			staff: element.getAttribute('staff'),
		};
	}

	/*
	 * A measure's metronome mark from the first <direction> that carries a
	 * <metronome>, or null when none does. MusicXML's <beat-unit> names ('quarter',
	 * 'eighth', 'half', ...) already match StaveTempo's duration codes. bpm comes from
	 * <per-minute>, falling back to the <sound tempo>, then to 120, so a metronome
	 * directive without a number still prints "= 120".
	 *
	 * A SECOND <beat-unit> is the metric-modulation form ("dotted quarter = dotted half"),
	 * which states a relation rather than a rate and so carries no <per-minute>; bpm keeps
	 * its fallback for the playback path, which has no way to read a relation.
	 *
	 * A <metronome> written in the <metronome-note> form carries no <beat-unit> at all and is
	 * skipped here: that shape is a note-group relation, read separately by
	 * {@link modulationOf} and drawn beside this mark.
	 */
	tempoOf(measure: Measure): TempoMark | null {
		for (const direction of measure.directions) {
			if (!isPrinted(direction)) {
				continue;
			}
			for (const metronome of direction.metronomes) {
				if (!isPrinted(metronome)) {
					continue;
				}
				const [first, second] = metronome.beatUnits;
				if (!first) {
					continue;
				}
				const shifted = this.offsetAnchorOf(direction, measure);
				const format = this.optionalFormatOf(
					metronome,
					this.wordFontOf(measure),
					direction,
				);
				const units = this.tiedUnitsOf(metronome)[0] ?? [first];
				const resolved = this.resolveMetronomeRate(
					metronome.perMinute,
					direction.soundTempo,
					units,
				);
				return {
					direction,
					duration: first.type,
					dots: first.dots,
					bpm: resolved.bpm,
					...(resolved.text !== String(resolved.bpm)
						? { bpmText: resolved.text }
						: {}),
					duration2: second?.type ?? null,
					dots2: second?.dots ?? 0,
					parenthesis: metronome.parentheses,
					justify: this.justifyOf(metronome),
					position: this.positionOf(metronome),
					...(format ? { format } : {}),
					...(shifted.lead ? { lead: shifted.lead } : {}),
					...(shifted.subBeat ? { subBeat: shifted.subBeat } : {}),
				};
			}
		}
		return null;
	}

	/*
	 * All metronome mark groups in `measure` (one per `<direction>` carrying `<metronome>`),
	 * supporting multiple metronomes per measure, `<metronome-arrows/>` on `<beat-unit>` forms,
	 * non-`=` `<metronome-relation>` text, and `<metronome>` font/color styling.
	 */
	temposOf(measure: Measure): TempoGroup[] {
		const groups: TempoGroup[] = [];
		const seen = new Set<string>();
		const wordFont = this.wordFontOf(measure);
		const firstNote = this.notesOf(measure).find((n) => !n.isGrace) ?? null;
		for (const direction of measure.directions) {
			if (!isPrinted(direction)) {
				continue;
			}
			const visible = direction.metronomes.filter((m) => isPrinted(m));
			if (visible.length === 0) {
				continue;
			}
			const shifted = this.offsetAnchorOf(direction, measure);
			const beat = shifted.beat;
			const opensBar = beat !== null && Math.abs(beat) < EPSILON;
			const closesBar =
				beat !== null && !opensBar && beat > measure.endBeat - EPSILON;
			const nextNote = direction.nextNote;
			const midMeasureLead = closesBar
				? undefined
				: (shifted.lead ??
					(nextNote && firstNote && nextNote !== firstNote
						? nextNote
						: undefined));
			const subBeat = closesBar ? undefined : shifted.subBeat;
			let tempo: TempoMark | null = null;
			const modulations: TempoModulation[] = [];
			let justify: 'left' | 'center' | 'right' | null = null;
			let position: DocumentPosition | null = null;
			let groupFormat: TextFormat | undefined;

			for (const metronome of visible) {
				const format =
					this.optionalFormatOf(metronome, wordFont, direction) ?? undefined;
				groupFormat ??= format;
				justify ??= this.justifyOf(metronome);
				position ??= this.positionOf(metronome);
				const hasArrows = metronome.child('metronome-arrows') !== null;
				const units = this.tiedUnitsOf(metronome);
				const [firstUnit, secondUnit] = units;
				if (firstUnit) {
					const hasTied = units.some((u) => u.length > 1);
					const hasLong = units.some((u) => u.some((b) => b.type === 'long'));
					const resolved = this.resolveMetronomeRate(
						metronome.perMinute,
						direction.soundTempo,
						firstUnit,
					);
					if (hasTied || hasArrows || hasLong) {
						modulations.push({
							left: this.unitNotesOf(firstUnit),
							right: secondUnit ? this.unitNotesOf(secondUnit) : [],
							rate: secondUnit ? null : resolved.text,
							parenthesis: metronome.parentheses,
							arrows: hasArrows,
							justify: this.justifyOf(metronome),
							position: this.positionOf(metronome),
							...(format ? { format } : {}),
							...(midMeasureLead ? { lead: midMeasureLead } : {}),
							...(subBeat ? { subBeat } : {}),
						});
					} else if (!tempo) {
						const [first, second] = metronome.beatUnits;
						if (first) {
							tempo = {
								direction,
								duration: first.type,
								dots: first.dots,
								bpm: resolved.bpm,
								...(resolved.text !== String(resolved.bpm)
									? { bpmText: resolved.text }
									: {}),
								duration2: second?.type ?? null,
								dots2: second?.dots ?? 0,
								parenthesis: metronome.parentheses,
								justify: this.justifyOf(metronome),
								position: this.positionOf(metronome),
								...(format ? { format } : {}),
								...(midMeasureLead ? { lead: midMeasureLead } : {}),
								...(subBeat ? { subBeat } : {}),
							};
						}
					}
					continue;
				}
				const relation = metronome.relation;
				if (!relation) {
					continue;
				}
				const left = this.modulationNotesOf(relation.left);
				const right = this.modulationNotesOf(relation.right);
				if (left.length === 0 || right.length === 0) {
					continue;
				}
				const relText =
					metronome.child('metronome-relation')?.text?.trim() ?? '';
				modulations.push({
					left,
					right,
					rate: null,
					parenthesis: metronome.parentheses,
					arrows: hasArrows,
					...(relText && relText !== 'equals' && relText !== '='
						? { relation: relText }
						: {}),
					...(format ? { format } : {}),
					justify: this.justifyOf(metronome),
					position: this.positionOf(metronome),
					...(midMeasureLead ? { lead: midMeasureLead } : {}),
					...(subBeat ? { subBeat } : {}),
				});
			}

			if (tempo || modulations.length > 0) {
				// Exporters routinely duplicate the same `<metronome>` back-to-back on the
				// same beat (e.g. once per voice or staff); keep only one copy per anchor.
				let anchorKey = `0:${subBeat?.fraction ?? ''}`;
				if (closesBar) {
					anchorKey = 'end';
				} else if (midMeasureLead) {
					anchorKey = `${this.measureBeatOf(midMeasureLead)}:${subBeat?.fraction ?? ''}`;
				}
				const tempoKey = tempo
					? `${tempo.duration}:${tempo.dots}:${tempo.bpmText ?? tempo.bpm}:${tempo.duration2 ?? ''}:${tempo.dots2}:${tempo.parenthesis ? 1 : 0}`
					: '';
				const modKey = modulations
					.map(
						(m) =>
							`${m.left.map((n) => `${n.type}.${n.dots}`).join('+')}=${m.right.map((n) => `${n.type}.${n.dots}`).join('+')}:${m.rate ?? ''}:${m.relation ?? ''}:${m.arrows ? 1 : 0}`,
					)
					.join('|');
				const dedupKey = `${anchorKey}#${tempoKey}#${modKey}`;
				if (!seen.has(dedupKey)) {
					seen.add(dedupKey);
					groups.push({
						direction,
						tempo,
						modulations,
						justify,
						position,
						...(groupFormat ? { format: groupFormat } : {}),
						...(midMeasureLead ? { lead: midMeasureLead } : {}),
						...(subBeat ? { subBeat } : {}),
						...(closesBar ? { closesBar: true } : {}),
					});
				}
			}
		}
		return groups;
	}

	/*
	 * A measure's metric modulation: the first <metronome> written in the <metronome-note>
	 * form, or null when none is. This is the note-GROUP shape ("two beamed eighths = a
	 * quarter-eighth triplet", i.e. a swing marking), which states a relation between two
	 * rhythms rather than a rate, and which the <beat-unit> form {@link tempoOf} reads cannot
	 * express.
	 *
	 * The two live side by side: an exporter routinely writes the rate in one <direction-type>
	 * and this in the next, of the same <direction>, so a measure can have both and both print.
	 *
	 * It is notation only. Nothing here reaches playback: a <sound><swing> is what makes the
	 * timing swing (see {@link swingOf}), and a score can carry this mark without one.
	 */
	modulationOf(measure: Measure): TempoModulation | null {
		for (const direction of measure.directions) {
			if (!isPrinted(direction)) {
				continue;
			}
			for (const metronome of direction.metronomes) {
				if (!isPrinted(metronome)) {
					continue;
				}
				// <metronome-relation> splits the notes into the two sides of the equation. With
				// no relation there is nothing to equate, so the mark states nothing and is skipped.
				const relation = metronome.relation;
				if (!relation) {
					continue;
				}
				const left = this.modulationNotesOf(relation.left);
				const right = this.modulationNotesOf(relation.right);
				if (left.length === 0 || right.length === 0) {
					continue;
				}
				const shifted = this.offsetAnchorOf(direction, measure);
				const relText =
					metronome.child('metronome-relation')?.text?.trim() ?? '';
				return {
					direction,
					left,
					right,
					rate: null,
					parenthesis: metronome.parentheses,
					arrows: metronome.child('metronome-arrows') !== null,
					...(relText && relText !== 'equals' && relText !== '='
						? { relation: relText }
						: {}),
					justify: this.justifyOf(metronome),
					position: this.positionOf(metronome),
					...(shifted.lead ? { lead: shifted.lead } : {}),
					...(shifted.subBeat ? { subBeat: shifted.subBeat } : {}),
				};
			}
		}
		return null;
	}

	/*
	 * The <beat-unit> form as note glyphs, for a mark StaveTempo cannot draw: one whose units
	 * carry <beat-unit-tied>, <metronome-arrows>, or <beat-unit>long</beat-unit> (StaveTempo
	 * draws a stemless square breve for long). Null for every other mark, which
	 * {@link tempoOf} hands to StaveTempo.
	 */
	rateModulationOf(measure: Measure): TempoModulation | null {
		for (const direction of measure.directions) {
			if (!isPrinted(direction)) {
				continue;
			}
			for (const metronome of direction.metronomes) {
				if (!isPrinted(metronome)) {
					continue;
				}
				const units = this.tiedUnitsOf(metronome);
				const [first, second] = units;
				const hasArrows = metronome.child('metronome-arrows') !== null;
				const hasLong = units.some((unit) =>
					unit.some((item) => item.type === 'long'),
				);
				if (
					!first ||
					(!units.some((unit) => unit.length > 1) && !hasArrows && !hasLong)
				) {
					continue;
				}
				const resolved = this.resolveMetronomeRate(
					metronome.perMinute,
					direction.soundTempo,
					first,
				);
				const shifted = this.offsetAnchorOf(direction, measure);
				return {
					direction,
					left: this.unitNotesOf(first),
					right: second ? this.unitNotesOf(second) : [],
					rate: second ? null : resolved.text,
					parenthesis: metronome.parentheses,
					arrows: hasArrows,
					justify: this.justifyOf(metronome),
					position: this.positionOf(metronome),
					...(shifted.lead ? { lead: shifted.lead } : {}),
					...(shifted.subBeat ? { subBeat: shifted.subBeat } : {}),
				};
			}
		}
		return null;
	}

	/*
	 * A <metronome>'s <beat-unit>s with the <beat-unit-tied>s that follow each, flattened to
	 * one run of notes per unit. mdom types only the units themselves, so this walks the raw
	 * children: the dots after a unit belong to it, and a tied unit carries its own.
	 */
	private tiedUnitsOf(
		metronome: Metronome,
	): Array<Array<{ type: string; dots: number }>> {
		const units: Array<Array<{ type: string; dots: number }>> = [];
		for (const node of metronome.children) {
			if (!(node instanceof MElement)) {
				continue;
			}
			if (node.tag === 'beat-unit') {
				units.push([{ type: node.text?.trim() ?? 'quarter', dots: 0 }]);
			} else if (node.tag === 'beat-unit-dot') {
				const note = units.at(-1)?.at(-1);
				if (note) {
					note.dots++;
				}
			} else if (node.tag === 'beat-unit-tied') {
				units.at(-1)?.push({
					type: node.child('beat-unit')?.text?.trim() ?? 'quarter',
					dots: node.childrenNamed('beat-unit-dot').length,
				});
			}
		}
		return units;
	}

	private unitNotesOf(
		unit: Array<{ type: string; dots: number }>,
	): ModulationNote[] {
		return unit.map((note, i) => ({
			type: note.type,
			dots: note.dots,
			beamed: false,
			beamsToNext: 0,
			tiesToNext: i < unit.length - 1,
			tuplet: null,
		}));
	}

	/*
	 * Separate a metronome's written `<per-minute>` text from its numeric playback rate:
	 * plain positive numbers drive playback directly; otherwise `<sound tempo>` (already
	 * quarter-note BPM) wins, then the first positive number in the text, then the default.
	 */
	private resolveMetronomeRate(
		perMinute: string | null,
		soundTempo: number | null,
		units: Array<{ type: string; dots: number }>,
	): { bpm: number; quarterBpm: number; text: string } {
		let quartersPerUnit = 0;
		for (const item of units) {
			const unit = own(QUARTERS_PER_BEAT_UNIT, item.type) ?? 1;
			const dotScale = item.dots > 0 ? 2 - 0.5 ** item.dots : 1;
			quartersPerUnit += unit * dotScale;
		}
		if (quartersPerUnit <= 0) {
			quartersPerUnit = 1;
		}
		const raw = perMinute ?? '';
		const trimmed = raw.trim();
		let bpm: number;
		let quarterBpm: number;
		if (/^\d+(?:\.\d+)?$/.test(trimmed) && Number(trimmed) > 0) {
			bpm = Number(trimmed);
			quarterBpm = bpm * quartersPerUnit;
		} else if (
			soundTempo != null &&
			Number.isFinite(soundTempo) &&
			soundTempo > 0
		) {
			quarterBpm = soundTempo;
			bpm = soundTempo / quartersPerUnit;
		} else {
			let firstNum: number | null = null;
			for (const match of trimmed.matchAll(/\d+(?:\.\d+)?/g)) {
				const n = Number(match[0]);
				if (Number.isFinite(n) && n > 0) {
					firstNum = n;
					break;
				}
			}
			bpm = firstNum ?? DEFAULT_TEMPO_BPM;
			quarterBpm = bpm * quartersPerUnit;
		}
		return {
			bpm,
			quarterBpm,
			text: trimmed !== '' ? raw : String(bpm),
		};
	}

	/* A <metronome>'s `justify`, which part of the mark sits on its anchor. */
	private justifyOf(metronome: Metronome): 'left' | 'center' | 'right' | null {
		const justify = metronome.getAttribute('justify');
		return justify === 'left' || justify === 'center' || justify === 'right'
			? justify
			: null;
	}

	/*
	 * A measure's PLAYBACK tempo, in quarter notes per minute (as a TempoMark). The
	 * visible <metronome> mark wins (via {@link tempoOf}); otherwise a <sound tempo>
	 * drives timing, whether co-located in a <direction> or standalone as a direct measure
	 * child (MusicXML's tempo is already quarter-note BPM). null means no mark here,
	 * so the previous tempo carries forward.
	 *
	 * <sound tempo> is playback-only: it engraves no metronome mark, so the visual
	 * path (draw-pass / layout-planner) stays on {@link tempoOf} and never sees it.
	 */
	playbackTempoOf(measure: Measure): TempoMark | null {
		const metronome = this.tempoOf(measure);
		if (metronome) {
			return metronome;
		}
		for (const sound of measure.sounds) {
			if (sound.tempo) {
				return { duration: 'quarter', bpm: sound.tempo };
			}
		}
		return null;
	}

	/*
	 * All playback tempo changes in `measure`, in document order, each positioned at its
	 * quarter-note beat offset (`sound.playbackBeat` / `direction.playbackBeat`, honoring
	 * `<sound><offset>` and `<direction><offset sound="yes">`) and carrying any `time-only`
	 * pass filter. A `<metronome>` mark wins over a co-located `<sound tempo>` in the same
	 * `<direction>`; standalone `<sound tempo>` elements and `<direction>`s without a
	 * `<metronome>` emit their own tempo changes.
	 */
	playbackTempoChangesOf(measure: Measure): TempoChange[] {
		const changes: TempoChange[] = [];
		for (const child of measure.children) {
			if (child instanceof Direction) {
				const metronome = child.metronomes.find(
					(m) => m.beatUnits[0] !== undefined,
				);
				const sound = child.sound;
				const passes = sound?.passes ?? undefined;
				if (metronome) {
					const first = metronome.beatUnits[0];
					if (first) {
						const units = this.tiedUnitsOf(metronome)[0] ?? [first];
						const resolved = this.resolveMetronomeRate(
							metronome.perMinute,
							child.soundTempo,
							units,
						);
						const beat = sound
							? this.soundPlaybackBeatOf(sound)
							: (child.playbackBeat ?? 0);
						changes.push({
							beat,
							bpm: resolved.quarterBpm,
							...(passes && passes.length > 0 ? { passes } : {}),
						});
					}
					continue;
				}
				if (sound?.tempo != null && sound.tempo > 0) {
					changes.push({
						beat: this.soundPlaybackBeatOf(sound),
						bpm: sound.tempo,
						...(passes && passes.length > 0 ? { passes } : {}),
					});
				}
			} else if (child instanceof Sound) {
				if (child.tempo != null && child.tempo > 0) {
					const passes = child.passes ?? undefined;
					changes.push({
						beat: this.soundPlaybackBeatOf(child),
						bpm: child.tempo,
						...(passes && passes.length > 0 ? { passes } : {}),
					});
				}
			}
		}
		return changes;
	}

	/*
	 * The words in `measure` that move the playback tempo without stating a rate ("rit.",
	 * "accel.", "a tempo"), positioned like {@link playbackTempoChangesOf}. A direction that also
	 * carries a `<metronome>` or a `<sound tempo>` says what it plays at, so its words add
	 * nothing. A `<dashes>` line opened with the words ends the change where the line stops.
	 */
	tempoCuesOf(measure: Measure): TempoCue[] {
		const cues: TempoCue[] = [];
		for (const direction of measure.directions) {
			const word = readTempoWord(direction.words.join(' '));
			if (
				!word ||
				direction.soundTempo !== null ||
				direction.metronomes.some((m) => m.beatUnits[0] !== undefined)
			) {
				continue;
			}
			const { sound } = direction;
			const passes = sound?.passes ?? [];
			const lineEnd = direction.dashes.find(
				(dashes) => dashes.getAttribute('type') === 'start',
			)?.partner;
			cues.push({
				...word,
				beat: sound
					? this.soundPlaybackBeatOf(sound)
					: (direction.playbackBeat ?? 0),
				...(passes.length > 0 ? { passes } : {}),
				...(lineEnd
					? {
							until: {
								measureIndex: lineEnd.measure.index,
								beat: lineEnd.direction.playbackBeat ?? 0,
							},
						}
					: {}),
			});
		}
		return cues;
	}

	/*
	 * Where in its measure playback takes `sound`, in quarter-note beats. Per MusicXML 4.0,
	 * when `<sound>` is inside a `<direction>` and carries its own `<offset>`, that offset
	 * overrides `<direction><offset sound="yes">` rather than adding to it.
	 */
	private soundPlaybackBeatOf(sound: Sound): number {
		const beat = sound.playbackBeat;
		if (beat === null) {
			return 0;
		}
		const parent = sound.parent;
		if (
			sound.offset !== null &&
			parent instanceof Direction &&
			parent.offset?.sound &&
			parent.offset.beats != null
		) {
			return beat - parent.offset.beats;
		}
		return beat;
	}

	/*
	 * A measure's <sound><swing> performance instruction, or null when it carries none, in
	 * which case the swing already in force carries forward, like tempo. This is the ONLY
	 * thing that makes playback swing; a <metronome> "two eighths = triplet quarter-eighth"
	 * mark states the same intent to a human reader but carries no timing (see
	 * {@link modulationOf}), so a score with the mark and no <swing> plays straight.
	 *
	 * <straight/> is the explicit "stop swinging" form; mdom normalizes it to an even 1:1 so
	 * that it cancels a carried swing rather than being mistaken for "no instruction here".
	 */
	swingOf(measure: Measure): Swing | null {
		for (const sound of measure.sounds) {
			if (sound.swing) {
				return sound.swing;
			}
		}
		return null;
	}

	/*
	 * A measure's <direction><direction-type><words> text directives (e.g. "ritardando",
	 * "dolce"), in document order. These are free-text expressions printed above the stave.
	 * `staffNumber` is the direction's <staff> ('1' when absent), so a multi-staff part
	 * prints each directive over the staff it was written for instead of piling every one
	 * of them onto the part's top staff.
	 * `lead` is the note the directive applies to: the next non-chord note after it (the
	 * same binding a pedal start uses), so per-note directives (guitar p-i-m-a fingering,
	 * picking marks) print over their own note instead of stacking on the measure's first.
	 * null when the direction trails the measure's last note, or falls at the bar's end.
	 * `placement` is the direction's placement attribute: 'below' prints under the staff (the
	 * convention for piano expression marks), anything else, including an absent attribute,
	 * keeps the above-staff default.
	 * `opensBar` says the direction falls on the measure's first beat, so it marks where the bar
	 * begins. `closesBar` says it falls where the bar's content runs out: written after a
	 * staff's last note (a "D.S. al Coda" before a <backup>), it applies to the barline, not to
	 * the next note in the file, which is another staff's from the bar's start.
	 * `format` is the <words> element's own formatting (see {@link TextFormat}), its style
	 * and weight falling back to the score's `<defaults><word-font>`.
	 * An <other-direction> rides along after its direction's words: `glyph` says its text is
	 * the SMuFL glyph its smufl attribute names, to draw in the notation font; without one
	 * (or with a name the font lacks) it is its own text, set like words.
	 * `position` is the element's own document position (see {@link positionOf}), null
	 * when it sets none.
	 * `tempoDirection` is the metronome mark the words lead into on one line, in their own
	 * direction or a separate one on the same beat (see {@link tempoWordsOf}), and
	 * `afterTempoDirection` the one they trail in their own direction.
	 * The label of a line merged into another voice's (see {@link directionLinesOf}) is left out.
	 */
	wordsOf(measure: Measure): {
		text: string;
		glyph: boolean;
		source?: MElement;
		direction?: Direction;
		directionOrder?: number;
		dynamicDirection?: Direction;
		subitoAfterDynamic?: boolean;
		tempoDirection?: Direction;
		afterTempoDirection?: Direction;
		staffNumber: string;
		lead: Note | null;
		subBeat?: SubBeatAnchor;
		placement: Placement;
		opensBar: boolean;
		closesBar: boolean;
		directive: boolean;
		tempo: boolean;
		explicitSize: boolean;
		format: TextFormat;
		position: DocumentPosition | null;
		voice?: PaintVoice;
	}[] {
		const wordFont = this.wordFontOf(measure);
		const tempoWords = this.tempoWordsOf(measure);
		const dynamicWords = this.dynamicWordsOf(measure, tempoWords, wordFont);
		const written = measure.directions.flatMap((d) => {
			if (!isPrinted(d)) {
				return [];
			}
			const staffNumber = d.staff;
			const voice = this.directionVoiceOf(d, measure.part);
			const placement = this.placementOf(d, 'above');
			const shifted = this.offsetAnchorOf(d, measure);
			const beat = shifted.beat;
			const opensBar = beat !== null && Math.abs(beat) < EPSILON;
			const closesBar =
				beat !== null && !opensBar && beat > measure.endBeat - EPSILON;
			let lead = closesBar ? null : d.nextNote;
			let subBeat: SubBeatAnchor | undefined;
			if (!closesBar && shifted.offset !== 0 && beat !== null) {
				lead = shifted.lead;
				subBeat = shifted.subBeat;
			}
			const directive = d.getAttribute('directive') === 'yes';
			const separateMetronome = tempoWords.get(d);
			const tempo =
				d.soundTempo !== null ||
				d.metronomes.length > 0 ||
				separateMetronome !== undefined;
			const types = d.childrenNamed('direction-type');
			const firstMetronomeIndex = types.findIndex(
				(type) => type.childrenNamed('metronome').length > 0,
			);
			const beforeMetronome =
				firstMetronomeIndex > 0
					? new Set(
							types
								.slice(0, firstMetronomeIndex)
								.flatMap((type) => type.childrenNamed('words')),
						)
					: null;
			const lastMetronomeIndex = types.findLastIndex((type) =>
				type.childrenNamed('metronome').some((mark) => isPrinted(mark)),
			);
			const afterMetronome =
				lastMetronomeIndex >= 0
					? new Set(
							types
								.slice(lastMetronomeIndex + 1)
								.flatMap((type) => type.childrenNamed('words')),
						)
					: null;
			const at = {
				source: d as MElement,
				staffNumber,
				lead,
				...(subBeat ? { subBeat } : {}),
				placement,
				opensBar,
				closesBar,
				directive,
				...(voice ? { voice } : {}),
			};
			const levelEl = d.child('level');
			let levelWrap: readonly [string, string] | null = null;
			if (levelEl && !levelEl.text?.trim()) {
				if (levelEl.getAttribute('parentheses') === 'yes') {
					levelWrap = ['(', ')'];
				} else if (levelEl.getAttribute('bracket') === 'yes') {
					levelWrap = ['[', ']'];
				}
			}
			const inlineOrder = this.inlineOrderOf(d);
			const printedDynamics = d.dynamics.filter(
				(dyn) => isPrinted(dyn) && dyn.marks.some(Boolean),
			);
			const separateDynamic =
				printedDynamics.length === 0 ? dynamicWords.get(d) : undefined;
			const targetDynamic =
				printedDynamics.length > 0 ? d : separateDynamic?.direction;
			const firstDynamicOrder =
				printedDynamics.length > 0
					? Math.min(
							...printedDynamics.map(
								(dyn) => inlineOrder.get(dyn) ?? Number.POSITIVE_INFINITY,
							),
						)
					: null;
			const words = d.wordsElements
				.filter(
					(words) =>
						isPrinted(words) &&
						words.text &&
						!this.repeatsVoiceLine(words, d, measure),
				)
				.map((words) => {
					const order = inlineOrder.get(words);
					const directionOrder =
						separateDynamic !== undefined
							? separateDynamic.orderOffset + (order ?? 0)
							: order;
					// Behind Bars p. 107 (dyn-subito-placement): a bare `sub.`/`subito`
					// before a dynamic still prints to the right of the dynamic so the
					// dynamic stays centered under its note.
					const subitoAfterDynamic =
						/^(sub\.|subito)$/i.test(words.text.trim()) &&
						(firstDynamicOrder !== null
							? order !== undefined && order < firstDynamicOrder
							: Boolean(separateDynamic?.beforeDynamic));
					return {
						...at,
						direction: d,
						...(directionOrder !== undefined ? { directionOrder } : {}),
						text: levelWrap
							? `${levelWrap[0]}${words.text}${levelWrap[1]}`
							: words.text,
						glyph: false,
						tempo,
						explicitSize: words.getAttribute('font-size') !== null,
						dynamicDirection: targetDynamic,
						...(subitoAfterDynamic ? { subitoAfterDynamic: true } : {}),
						tempoDirection: beforeMetronome?.has(words) ? d : separateMetronome,
						afterTempoDirection: afterMetronome?.has(words) ? d : undefined,
						format: this.formatOf(words, tempo ? null : wordFont, wordFont, d),
						position: this.positionOf(words, d),
					};
				});
			const others = d
				.childrenNamed('direction-type')
				.flatMap((type) => type.childrenNamed('other-direction'))
				.filter((other) => isPrinted(other))
				.flatMap((other) => {
					const glyph = smuflGlyph(other.getAttribute('smufl'));
					const text = glyph ?? other.text?.trim();
					return text
						? [
								{
									...at,
									text,
									glyph: glyph !== undefined,
									tempo: false,
									explicitSize: other.getAttribute('font-size') !== null,
									format: this.formatOf(other, wordFont, wordFont, d),
									position: this.positionOf(other, d),
								},
							]
						: [];
				});
			return [...words, ...others];
		});
		// An <attributes><directive> is text above the staff at the measure's start, like a
		// tempo word, so it reads as a words direction opening the bar.
		const lead = this.leadAtBeat(measure, 0, '1');
		const attributed = measure.childrenNamed('attributes').flatMap((attrs) =>
			attrs
				.childrenNamed('directive')
				.filter((el) => el.text)
				.map((el) => ({
					text: el.text ?? '',
					glyph: false,
					source: el,
					staffNumber: '1',
					lead,
					placement: 'above' as Placement,
					opensBar: true,
					closesBar: false,
					directive: true,
					tempo: false,
					explicitSize: el.getAttribute('font-size') !== null,
					format: this.formatOf(el, wordFont, wordFont),
					position: this.positionOf(el),
				})),
		);
		return [...attributed, ...written];
	}

	/* Whether `words` label a line merged into another voice's, which prints them. Only a
	 * technique can be, so no other words cost a walk over the part's lines. */
	private repeatsVoiceLine(
		words: MElement,
		direction: Direction,
		measure: Measure,
	): boolean {
		return (
			isTechniqueLabel(lineLabelOf(direction)) &&
			this.mergedLinesOf(measure.part).repeatedWords.has(words)
		);
	}

	/*
	 * The tempo words of a measure written in a `<direction>` of their own beside a metronome
	 * mark's, each with the metronome's direction: exporters split "Allegro ♩ = 120" in two. The
	 * pair shares a beat, staff and side. Words lead the mark whichever comes first in the file
	 * (Behind Bars p. 183), the ones before it winning.
	 */
	private tempoWordsOf(measure: Measure): Map<Direction, Direction> {
		const cached = this.tempoWordCache.get(measure);
		if (cached) {
			return cached;
		}
		const pairs = new Map<Direction, Direction>();
		this.tempoWordCache.set(measure, pairs);
		const directions = measure.directions.filter((d) => isPrinted(d));
		const isMark = (d: Direction) => d.metronomes.some((m) => isPrinted(m));
		if (!directions.some(isMark)) {
			return pairs;
		}
		const beatOf = (d: Direction) => this.offsetAnchorOf(d, measure).beat;
		for (const [at, mark] of directions.entries()) {
			if (
				!isMark(mark) ||
				mark.wordsElements.some((words) => isPrinted(words) && words.text)
			) {
				continue;
			}
			const beat = beatOf(mark);
			const partner = [
				...directions.slice(0, at).reverse(),
				...directions.slice(at + 1),
			].find((d) => {
				const other = isTempoText(d) && !pairs.has(d) ? beatOf(d) : null;
				return (
					other !== null &&
					beat !== null &&
					Math.abs(other - beat) < EPSILON &&
					d.staff === mark.staff &&
					this.placementOf(d, 'above') === this.placementOf(mark, 'above')
				);
			});
			if (partner) {
				pairs.set(partner, mark);
			}
		}
		return pairs;
	}

	/*
	 * Italic expression words (or bare `sub.`/`subito`) written in a separate `<direction>`
	 * from a dynamic on the same beat, staff, and side (e.g. `p` + `sempre`, `sub.` + `p`,
	 * `f` + `espr.`), mapped to their dynamic direction and a relative `directionOrder` offset
	 * so they lay out inline in document order like same-direction pairs. Roman technical
	 * instructions, tempo words, directives, character cues, rehearsal marks, line-anchored
	 * words, and words that would collide with a co-located hairpin start stay independent.
	 */
	private dynamicWordsOf(
		measure: Measure,
		tempoWords: Map<Direction, Direction>,
		wordFont: MElement | null,
	): Map<
		Direction,
		{ direction: Direction; orderOffset: number; beforeDynamic: boolean }
	> {
		const pairs = new Map<
			Direction,
			{ direction: Direction; orderOffset: number; beforeDynamic: boolean }
		>();
		const directions = measure.directions.filter((d) => isPrinted(d));
		const hasPrintedDynamics = (d: Direction) =>
			d.dynamics.some((dyn) => isPrinted(dyn) && dyn.marks.some(Boolean));
		if (!directions.some(hasPrintedDynamics)) {
			return pairs;
		}
		const beatOf = (d: Direction) => this.offsetAnchorOf(d, measure).beat;
		const dynamicSideOf = (d: Direction): Placement => {
			const hasLyrics = this.staffHasLyrics(measure.part, d.staff);
			const firstDyn = d.dynamics.find(
				(dyn) => isPrinted(dyn) && dyn.marks.some(Boolean),
			);
			const position = firstDyn ? this.positionOf(firstDyn, d) : null;
			return this.placementOf(
				d,
				hasLyrics ? (position?.side ?? 'above') : 'below',
			);
		};
		const hairpinStarts: {
			staff: string;
			beat: number;
			side: Placement;
		}[] = [];
		for (const d of directions) {
			const startWedge = d.wedges.find(
				(w) =>
					isPrinted(w) &&
					(w.wedgeType === 'crescendo' || w.wedgeType === 'diminuendo'),
			);
			if (!startWedge) {
				continue;
			}
			const beat = beatOf(d);
			if (beat === null) {
				continue;
			}
			const hasLyrics = this.staffHasLyrics(measure.part, d.staff);
			const position = this.positionOf(startWedge, d);
			const side = this.placementOf(
				d,
				hasLyrics ? (position?.side ?? 'above') : 'below',
			);
			hairpinStarts.push({ staff: d.staff, beat, side });
		}
		const hasHairpinStartAt = (
			staff: string,
			beat: number,
			side: Placement,
		): boolean =>
			hairpinStarts.some(
				(h) =>
					h.staff === staff &&
					h.side === side &&
					Math.abs(h.beat - beat) < EPSILON,
			);
		for (const [wIdx, wDir] of directions.entries()) {
			if (
				hasPrintedDynamics(wDir) ||
				wDir.getAttribute('directive') === 'yes' ||
				wDir.soundTempo !== null ||
				wDir.metronomes.length > 0 ||
				tempoWords.has(wDir) ||
				isTempoText(wDir) ||
				wDir.dashes.length > 0 ||
				wDir.brackets.length > 0 ||
				wDir
					.childrenNamed('direction-type')
					.some((type) => type.childrenNamed('rehearsal').length > 0)
			) {
				continue;
			}
			const printedWords = wDir.wordsElements.filter(
				(words) =>
					isPrinted(words) &&
					words.text &&
					!this.repeatsVoiceLine(words, wDir, measure),
			);
			if (printedWords.length === 0) {
				continue;
			}
			const isExpressionWords = printedWords.every((words) => {
				const trimmed = words.text?.trim() ?? '';
				if (/\b[A-Z]{2,}\b/.test(trimmed)) {
					return false;
				}
				return (
					/^(sub\.|subito)$/i.test(trimmed) ||
					this.formatOf(words, wordFont, wordFont, wDir).italic === true
				);
			});
			if (!isExpressionWords) {
				continue;
			}
			const wBeat = beatOf(wDir);
			if (wBeat === null) {
				continue;
			}
			const wSide = this.placementOf(wDir, 'above');
			const allSubito = printedWords.every((words) =>
				/^(sub\.|subito)$/i.test(words.text?.trim() ?? ''),
			);
			let bestIdx = -1;
			let bestDist = Number.POSITIVE_INFINITY;
			for (const [dIdx, dDir] of directions.entries()) {
				if (!hasPrintedDynamics(dDir) || dDir.staff !== wDir.staff) {
					continue;
				}
				const dBeat = beatOf(dDir);
				if (dBeat === null || Math.abs(wBeat - dBeat) >= EPSILON) {
					continue;
				}
				if (dynamicSideOf(dDir) !== wSide) {
					continue;
				}
				const printsAfterDynamic = wIdx > dIdx || allSubito;
				if (printsAfterDynamic && hasHairpinStartAt(dDir.staff, dBeat, wSide)) {
					continue;
				}
				const dist = Math.abs(dIdx - wIdx);
				if (dist < bestDist) {
					bestDist = dist;
					bestIdx = dIdx;
				}
			}
			if (bestIdx >= 0) {
				const dDir = directions[bestIdx];
				if (dDir) {
					pairs.set(wDir, {
						direction: dDir,
						orderOffset: (wIdx - bestIdx) * 1000,
						beforeDynamic: wIdx < bestIdx,
					});
				}
			}
		}
		return pairs;
	}

	private directionVoiceOf(
		direction: Direction,
		part: Part,
	): PaintVoice | undefined {
		const voiceId = direction.child('voice')?.text?.trim();
		if (!voiceId) {
			return undefined;
		}
		return {
			partId: part.id,
			staff: Number(direction.staff) || 1,
			voiceId,
		};
	}

	/*
	 * A direction's or harmony's `<offset>` in quarter-note beats, resolved against the
	 * `<divisions>` active at the element's position via mdom. 0 when absent or non-finite.
	 */
	private offsetBeatsOf(element: Direction | Harmony): number {
		const beats = element.offset?.beats;
		return beats != null && Number.isFinite(beats) ? beats : 0;
	}

	/*
	 * Resolve a `<direction>`'s offset beat, staff-aware anchor note, and optional sub-beat
	 * interpolation. When `<offset>` is absent or 0, `lead` is null so callers keep their
	 * native document-order binding (`nextNote` / `previousNote`).
	 */
	private offsetAnchorOf(
		direction: Direction,
		measure: Measure,
	): {
		offset: number;
		beat: number | null;
		lead: Note | null;
		subBeat?: SubBeatAnchor;
	} {
		const offset = this.offsetBeatsOf(direction);
		const beat =
			direction.measureBeat === null ? null : direction.measureBeat + offset;
		if (offset === 0 || beat === null) {
			return { offset, beat, lead: null };
		}
		const anchor = this.anchorAtBeat(measure, beat, direction.staff);
		return { offset, beat, ...anchor };
	}

	/* Divisions per quarter and total beats in `measure`, for converting `bezier-offset` divisions. */
	bezierScaleOf(measure: Measure): { divisions: number; beats: number } {
		return {
			divisions: this.divisionsAt(measure),
			beats: this.meterBeats(measure.getTime('1')),
		};
	}

	private divisionsAt(measure: Measure): number {
		const cached = this.divisionsByMeasure.get(measure);
		if (cached !== undefined) {
			return cached;
		}
		let divisions = 0;
		for (const m of measure.part.measures) {
			for (const attrs of m.childrenNamed('attributes')) {
				const value = Number(attrs.child('divisions')?.text);
				if (value > 0) {
					divisions = value;
				}
			}
			if (m === measure) {
				break;
			}
		}
		this.divisionsByMeasure.set(measure, divisions);
		return divisions;
	}

	/*
	 * The note a mark shifted to `beat` binds to, preferring `staffNumber` when provided and
	 * falling back to any staff in the measure: the lead of the last chord starting at or
	 * before `beat`, or the first chord when `beat` precedes them all. Also returns `subBeat`
	 * interpolation when `beat` lands strictly between that chord and the next (or `measure.endBeat`).
	 */
	private anchorAtBeat(
		measure: Measure,
		beat: number,
		staffNumber?: string,
	): { lead: Note | null; subBeat?: SubBeatAnchor } {
		const allChords = measure.chords
			.map(({ lead }) => ({ lead, at: this.measureBeatOf(lead) }))
			.filter((entry): entry is { lead: Note; at: number } => entry.at !== null)
			.sort((a, b) => a.at - b.at);
		if (allChords.length === 0) {
			return { lead: null };
		}
		const staffChords =
			staffNumber !== undefined
				? allChords.filter((entry) => entry.lead.staff === staffNumber)
				: allChords;
		const pool = staffChords.length > 0 ? staffChords : allChords;
		let chosen = pool[0];
		if (!chosen) {
			return { lead: null };
		}
		let next: { lead: Note; at: number } | null = null;
		for (const entry of pool) {
			if (entry.at <= beat + EPSILON) {
				chosen = entry;
				next = null;
			} else if (next === null) {
				next = entry;
				break;
			}
		}
		if (beat > chosen.at + EPSILON) {
			const endBeat = next ? next.at : measure.endBeat;
			if (endBeat > chosen.at + EPSILON) {
				const fraction = Math.max(
					0,
					Math.min(1, (beat - chosen.at) / (endBeat - chosen.at)),
				);
				if (fraction > EPSILON) {
					return {
						lead: chosen.lead,
						subBeat: { nextLead: next?.lead ?? null, fraction },
					};
				}
			}
		}
		return { lead: chosen.lead };
	}

	/*
	 * The note a mark shifted to `beat` binds to: the lead of the last chord starting at or
	 * before it on `staffNumber` (falling back to any staff), or the first when it lands before
	 * them all. null in an empty measure.
	 */
	private leadAtBeat(
		measure: Measure,
		beat: number,
		staffNumber?: string,
	): Note | null {
		return this.anchorAtBeat(measure, beat, staffNumber).lead;
	}

	/*
	 * Whether `staffNumber` in `part` carries lyrics anywhere in the part. Vocal staves default
	 * unplaced dynamics and hairpins above the stave so the space below stays clear for lyrics
	 * (Behind Bars p. 434).
	 */
	staffHasLyrics(part: Part, staffNumber: string): boolean {
		let staves = this.lyricStavesByPart.get(part);
		if (!staves) {
			staves = new Set<string>();
			for (const measure of part.measures) {
				for (const note of this.notesOf(measure)) {
					if (this.lyricsOf(note).length > 0) {
						staves.add(note.staff);
					}
				}
			}
			this.lyricStavesByPart.set(part, staves);
		}
		return staves.has(staffNumber);
	}

	/*
	 * A measure's `<direction><direction-type><dynamics>` and `<note><notations><dynamics>`
	 * markings (p, mf, sfz, …), in document order. MusicXML names the marking by the TAG
	 * (`<dynamics><sfz/>`), with `<other-dynamics>` carrying free text for anything outside
	 * the vocabulary, so the tag name is the text to print.
	 * `glyph` says the marking is spelled entirely out of the SMuFL dynamic letters and so
	 * draws in the notation font; an `<other-dynamics>` (or any tag with a stray letter)
	 * falls back to plain italic text.
	 * `staffNumber` and `lead` bind it the same way {@link wordsOf} binds a directive (or
	 * to the owning chord's lead note for `<notations><dynamics>`), and `format` is the
	 * `<dynamics>` element's own (see {@link TextFormat}), `position` its document position
	 * (see {@link positionOf}).
	 * Dynamics engrave BELOW the staff by convention, except on vocal staves carrying lyrics
	 * where they default ABOVE the staff (Behind Bars p. 434); an explicit placement or
	 * default-y side still wins.
	 */
	dynamicsOf(measure: Measure): {
		text: string;
		glyph: boolean;
		source: MElement;
		direction?: Direction;
		directionOrder?: number;
		staffNumber: string;
		lead: Note | null;
		subBeat?: SubBeatAnchor;
		closesBar: boolean;
		placement: Placement;
		format: TextFormat;
		position: DocumentPosition | null;
		voice?: PaintVoice;
	}[] {
		const wordFont = this.wordFontOf(measure);
		const musicFont =
			measure.part.score.child('defaults')?.child('music-font') ?? null;
		const base = (glyph: boolean) => (glyph ? musicFont : wordFont);
		const entries: {
			text: string;
			glyph: boolean;
			source: MElement;
			direction?: Direction;
			directionOrder?: number;
			staffNumber: string;
			lead: Note | null;
			subBeat?: SubBeatAnchor;
			closesBar: boolean;
			placement: Placement;
			format: TextFormat;
			position: DocumentPosition | null;
			voice?: PaintVoice;
		}[] = [];
		let lastLead: Note | null = null;
		for (const child of measure.children) {
			if (child instanceof Direction) {
				if (!isPrinted(child)) {
					continue;
				}
				const staffNumber = child.staff;
				const voice = this.directionVoiceOf(child, measure.part);
				const shifted = this.offsetAnchorOf(child, measure);
				const beat = shifted.beat;
				const opensBar = beat !== null && Math.abs(beat) < EPSILON;
				const closesBar =
					beat !== null && !opensBar && beat > measure.endBeat - EPSILON;
				let lead: Note | null = null;
				if (!closesBar) {
					lead =
						shifted.offset !== 0 && beat !== null
							? (shifted.lead ?? child.nextNote)
							: child.nextNote;
				}
				const subBeat =
					!closesBar && shifted.offset !== 0 && beat !== null
						? shifted.subBeat
						: undefined;
				const hasLyrics = this.staffHasLyrics(measure.part, staffNumber);
				const inlineOrder = this.inlineOrderOf(child);
				for (const dynamics of child.dynamics) {
					if (!isPrinted(dynamics)) {
						continue;
					}
					const position = this.positionOf(dynamics, child);
					const placement = this.placementOf(
						child,
						hasLyrics ? (position?.side ?? 'above') : 'below',
					);
					const order = inlineOrder.get(dynamics);
					const text = dynamics.marks.join('');
					if (!text) {
						continue;
					}
					const glyph = this.dynamics.canSpell(text);
					entries.push({
						text,
						source: child,
						direction: child,
						...(order !== undefined ? { directionOrder: order } : {}),
						glyph,
						format: this.formatOf(dynamics, null, base(glyph), child),
						staffNumber,
						lead,
						...(subBeat ? { subBeat } : {}),
						closesBar,
						placement,
						position,
						...(voice ? { voice } : {}),
					});
				}
			} else if (child instanceof Note) {
				if (!child.isChordMember) {
					lastLead = child;
				}
				const lead = child.isChordMember ? (lastLead ?? child) : child;
				const staffNumber = child.staff;
				const voice: PaintVoice = {
					partId: measure.part.id,
					staff: Number(staffNumber) || 1,
					voiceId: child.voice,
				};
				const hasLyrics = this.staffHasLyrics(measure.part, staffNumber);
				for (const notations of child.childrenNamed('notations')) {
					if (!isPrinted(notations)) {
						continue;
					}
					for (const dynamics of notations.childrenOfType(Dynamics)) {
						if (!isPrinted(dynamics)) {
							continue;
						}
						const position = this.positionOf(dynamics);
						const placement =
							dynamics.placement ??
							(hasLyrics ? (position?.side ?? 'above') : 'below');
						const text = dynamics.marks.join('');
						if (!text) {
							continue;
						}
						const glyph = this.dynamics.canSpell(text);
						entries.push({
							text,
							source: dynamics,
							glyph,
							format: this.formatOf(dynamics, null, base(glyph), child),
							staffNumber,
							lead,
							closesBar: false,
							placement,
							position,
							voice,
						});
					}
				}
			}
		}
		return entries;
	}

	/** Document-order index of each printed `<words>` and `<dynamics>` across a direction's `<direction-type>` blocks. */
	private inlineOrderOf(d: Direction): Map<MElement, number> {
		const order = new Map<MElement, number>();
		let index = 0;
		for (const type of d.childrenNamed('direction-type')) {
			for (const child of type.children) {
				if (
					child instanceof MElement &&
					(child.tag === 'words' || child.tag === 'dynamics') &&
					isPrinted(child)
				) {
					order.set(child, index++);
				}
			}
		}
		return order;
	}

	/*
	 * A measure's symbol-style direction types, in document order, each already resolved to
	 * the SMuFL string it engraves: <damp>, <damp-all>, <eyeglasses>, <string-mute>,
	 * <staff-divide>, <principal-voice> and the generic <symbol> (a SMuFL glyph name).
	 * `staffNumber`, `lead` and `placement` bind it like {@link wordsOf}; they engrave above
	 * the staff unless the direction says otherwise.
	 * ponytail: <principal-voice> draws its start sign (the Hauptstimme/Nebenstimme glyph
	 * or plain opening hook) and its stop hook anchored to the end of the phrase, with no
	 * line between them.
	 */
	symbolsOf(measure: Measure): {
		glyph: string;
		staffNumber: string;
		lead: Note | null;
		subBeat?: SubBeatAnchor;
		placement: Placement | null;
		isDamp: boolean;
		opensBar: boolean;
		anchorEnd: boolean;
		flipBelow: boolean;
		voice?: PaintVoice;
		color: string | null;
	}[] {
		return measure.directions.flatMap((d) => {
			if (!isPrinted(d)) {
				return [];
			}
			const voice = this.directionVoiceOf(d, measure.part);
			const shifted = this.offsetAnchorOf(d, measure);
			const beat = shifted.beat;
			const opensBar = beat !== null && Math.abs(beat) < EPSILON;
			const hasOffset = shifted.offset !== 0 && beat !== null;
			return d.childrenNamed('direction-type').flatMap((type) =>
				type.children
					.filter(
						(child): child is MElement =>
							child instanceof MElement && isPrinted(child),
					)
					.flatMap((child) => {
						const glyph = this.directionSymbolOf(child);
						if (!glyph) {
							return [];
						}
						const isDamp = child.tag === 'damp' || child.tag === 'damp-all';
						const isPrincipalVoice = child.tag === 'principal-voice';
						const pvType = isPrincipalVoice
							? (child.getAttribute('type') ?? '')
							: '';
						const pvSymbol = isPrincipalVoice
							? (child.getAttribute('symbol') ?? '')
							: '';
						const isStop = pvType === 'stop';
						const trailsNote =
							isStop && d.nextNote === null && d.previousNote !== null;
						const nativeLead = trailsNote ? d.previousNote : d.nextNote;
						const lead = hasOffset ? (shifted.lead ?? nativeLead) : nativeLead;
						const subBeat = hasOffset ? shifted.subBeat : undefined;
						return [
							{
								glyph,
								isDamp,
								staffNumber: d.staff,
								lead,
								...(subBeat ? { subBeat } : {}),
								placement: d.placement ?? null,
								opensBar,
								anchorEnd: !hasOffset && trailsNote,
								flipBelow:
									isPrincipalVoice &&
									(isStop ||
										(pvType === 'start' && pvSymbol !== 'Nebenstimme')),
								...(voice ? { voice } : {}),
								color: colorOf(child) ?? colorOf(d),
							},
						];
					}),
			);
		});
	}

	/** Every `<image>` direction and page-one `<credit-image>` source in `score`, so the
	 * image loader can decode them before layout and engraving. */
	imageSourcesOf(score: Score): ImageSourceRef[] {
		const sources: ImageSourceRef[] = [];
		for (const credit of score.childrenNamed?.('credit') ?? []) {
			if ((credit.getAttribute('page') ?? '1') !== '1') {
				continue;
			}
			for (const child of credit.childrenNamed('credit-image')) {
				if (!isPrinted(child)) {
					continue;
				}
				const source = child.getAttribute('source')?.trim() ?? '';
				if (!source) {
					continue;
				}
				sources.push({
					source,
					type: child.getAttribute('type')?.trim() || null,
				});
			}
		}
		for (const part of score.parts) {
			for (const measure of part.measures) {
				for (const image of this.imagesOf(measure)) {
					sources.push({ source: image.source, type: image.type });
				}
			}
		}
		return sources;
	}

	/** A measure's `<image>` directions, in document order, with dimensions in tenths (= px),
	 * alignment, staff/note anchoring, and optional document position. */
	imagesOf(measure: Measure): DirectionImage[] {
		return measure.directions.flatMap((d) => {
			if (!isPrinted(d)) {
				return [];
			}
			const voice = this.directionVoiceOf(d, measure.part);
			const shifted = this.offsetAnchorOf(d, measure);
			const beat = shifted.beat;
			const hasOffset = shifted.offset !== 0 && beat !== null;
			const lead = hasOffset ? (shifted.lead ?? d.nextNote) : d.nextNote;
			const subBeat = hasOffset ? shifted.subBeat : undefined;
			return d.childrenNamed('direction-type').flatMap((type) =>
				type.childrenNamed('image').flatMap((child) => {
					if (!isPrinted(child)) {
						return [];
					}
					const source = child.getAttribute('source')?.trim() ?? '';
					if (!source) {
						return [];
					}
					const rawWidth = this.tenthsOf(child, 'width');
					const rawHeight = this.tenthsOf(child, 'height');
					const rawHalign = child.getAttribute('halign');
					const rawValign = child.getAttribute('valign');
					return [
						{
							source,
							type: child.getAttribute('type')?.trim() || null,
							width: rawWidth !== null && rawWidth > 0 ? rawWidth : null,
							height: rawHeight !== null && rawHeight > 0 ? rawHeight : null,
							staffNumber: d.staff,
							lead,
							...(subBeat ? { subBeat } : {}),
							placement: d.placement ?? null,
							position: this.positionOf(child, d),
							halign:
								rawHalign === 'left' ||
								rawHalign === 'center' ||
								rawHalign === 'right'
									? rawHalign
									: null,
							valign:
								rawValign === 'top' ||
								rawValign === 'middle' ||
								rawValign === 'bottom'
									? rawValign
									: null,
							...(voice ? { voice } : {}),
						},
					];
				}),
			);
		});
	}

	// The SMuFL string a symbol-style direction-type child engraves, or '' when it is not one.
	private directionSymbolOf(child: MElement): string {
		const name = child.getAttribute('type') ?? '';
		const glyph = (glyphName: string | undefined) =>
			smuflGlyph(glyphName) ?? '';
		switch (child.tag) {
			case 'damp':
				return glyph('pluckedDamp');
			case 'damp-all':
				return glyph('pluckedDampAll');
			case 'eyeglasses':
				return glyph('miscEyeglasses');
			case 'string-mute':
				return (
					{
						on: glyph('stringsMuteOn'),
						off: glyph('stringsMuteOff'),
					}[name] ?? ''
				);
			case 'staff-divide':
				return (
					{
						down: glyph('staffDivideArrowDown'),
						up: glyph('staffDivideArrowUp'),
						'up-down': glyph('staffDivideArrowUpDown'),
					}[name] ?? ''
				);
			case 'principal-voice': {
				const symbol = child.getAttribute('symbol') ?? '';
				if (symbol === 'none') {
					return '';
				}
				if (name === 'stop') {
					return glyph('analyticsEndStimme');
				}
				if (name !== 'start') {
					return '';
				}
				return (
					{
						Hauptstimme: glyph('analyticsHauptstimme'),
						Nebenstimme: glyph('analyticsNebenstimme'),
					}[symbol] || glyph('analyticsStartStimme')
				);
			}
			case 'symbol':
				return glyph(child.text?.trim());
			default:
				return '';
		}
	}

	/*
	 * A measure's <direction-type><harp-pedals> diagrams, in document order: the pedal
	 * settings written as SMuFL glyphs in the order a harpist reads them, D C B | E F G A.
	 * A pedal raised is a flat, centered a natural, lowered a sharp; a string the diagram
	 * does not name draws centered. The diagram binds to staff and lead note like a
	 * dynamic and sits above the staff unless it says otherwise; `position` is its document
	 * position (see {@link positionOf}).
	 */
	harpPedalsOf(measure: Measure): {
		glyphs: string;
		staffNumber: string;
		lead: Note | null;
		subBeat?: SubBeatAnchor;
		placement: Placement | null;
		position: DocumentPosition | null;
		voice?: PaintVoice;
		color: string | null;
	}[] {
		return measure.directions.flatMap((d) => {
			if (!isPrinted(d)) {
				return [];
			}
			const voice = this.directionVoiceOf(d, measure.part);
			const shifted = this.offsetAnchorOf(d, measure);
			const lead =
				shifted.offset !== 0 && shifted.beat !== null
					? (shifted.lead ?? d.nextNote)
					: d.nextNote;
			const subBeat =
				shifted.offset !== 0 && shifted.beat !== null
					? shifted.subBeat
					: undefined;
			return d.children
				.filter((node): node is MElement => node instanceof MElement)
				.filter((node) => node.tag === 'direction-type')
				.flatMap((type) => type.childrenNamed('harp-pedals'))
				.filter((pedals) => isPrinted(pedals))
				.map((pedals) => {
					const settings = new Map<string, string>();
					for (const tuning of pedals.childrenNamed('pedal-tuning')) {
						const step = tuning.child('pedal-step')?.text?.trim();
						const alter = Number(tuning.child('pedal-alter')?.text);
						if (step) {
							settings.set(
								step,
								HARP_PEDAL_GLYPHS[Math.sign(alter) + 1] ?? HARP_PEDAL_CENTERED,
							);
						}
					}
					const glyph = (step: string) =>
						settings.get(step) ?? HARP_PEDAL_CENTERED;
					return {
						glyphs:
							['D', 'C', 'B'].map(glyph).join('') +
							HARP_PEDAL_DIVIDER +
							['E', 'F', 'G', 'A'].map(glyph).join(''),
						staffNumber: d.staff,
						lead,
						...(subBeat ? { subBeat } : {}),
						placement: d.placement ?? null,
						position: this.positionOf(pedals, d),
						...(voice ? { voice } : {}),
						color: colorOf(pedals) ?? colorOf(d),
					};
				});
		});
	}

	/*
	 * A measure's <direction><direction-type><rehearsal> section headers (e.g. "A", "B",
	 * "Chorus"), in document order. These are the boxed letters a player navigates a chart
	 * by, printed at the measure's left edge above the system's top staff.
	 * `format` is the <rehearsal> element's own (see {@link TextFormat}), `position` its
	 * document position (see {@link positionOf}).
	 */
	rehearsalsOf(measure: Measure): {
		text: string;
		direction?: Direction;
		format: TextFormat;
		position: DocumentPosition | null;
		lead?: Note;
		subBeat?: SubBeatAnchor;
	}[] {
		const wordFont = this.wordFontOf(measure);
		return measure.directions.flatMap((d) => {
			if (!isPrinted(d)) {
				return [];
			}
			const shifted = this.offsetAnchorOf(d, measure);
			return d.rehearsals
				.filter((rehearsal) => isPrinted(rehearsal) && rehearsal.text)
				.map((rehearsal) => ({
					text: rehearsal.text,
					direction: d,
					format: this.formatOf(rehearsal, null, wordFont, d),
					position: this.positionOf(rehearsal),
					...(shifted.lead ? { lead: shifted.lead } : {}),
					...(shifted.subBeat ? { subBeat: shifted.subBeat } : {}),
				}));
		});
	}

	/*
	 * A measure's `<figured-bass>` stacks (the numerals a continuo player reads under or over
	 * the bass line), each bound to the first regular note that follows it in score order.
	 * Consecutive stacks sharing the same bound note advance by the previous stack's
	 * `<duration>` so figure changes over a sustained bass note space across its beats.
	 * One entry per `<figure>`, top of the stack first, with its `<prefix>` sign +
	 * `<figure-number>` + `<suffix>` sign (wrapped in parentheses when `parentheses="yes"`)
	 * and its optional `<extend>` continuation marker (`start` | `continue` | `stop` | `bare`).
	 *
	 * Stacks with `print-object="no"` are omitted after advancing the running beat offset, and
	 * stacks with no printable figure or extender at all (such as the empty `<figured-bass>`
	 * that lilypond_74a writes on purpose) are dropped rather than reserving a blank row.
	 */
	figuredBassesOf(measure: Measure): FiguredBassStack[] {
		const out: FiguredBassStack[] = [];
		const divisions = this.divisionsAt(measure);
		let prevBaseLead: Note | null = null;
		let runningOffsetBeats = 0;

		for (const stack of measure.figuredBasses) {
			const baseLead = stack.nextNote;
			if (!baseLead) {
				continue;
			}
			if (baseLead !== prevBaseLead) {
				prevBaseLead = baseLead;
				runningOffsetBeats = 0;
			}

			const durationText = stack.child('duration')?.text?.trim();
			const durationDivs = durationText
				? Number.parseFloat(durationText)
				: Number.NaN;
			const durationBeats =
				Number.isFinite(durationDivs) && durationDivs > 0 && divisions > 0
					? durationDivs / divisions
					: null;

			const startOffsetBeats = runningOffsetBeats;
			if (durationBeats !== null) {
				runningOffsetBeats += durationBeats;
			}

			if (stack.getAttribute('print-object') === 'no') {
				continue;
			}

			const figures: FiguredBassFigure[] = stack.figures
				.map((figure) => {
					const prefix = own(FIGURE_SIGN, figure.prefix ?? '') ?? '';
					const core = figure.number ?? '';
					const suffix = own(FIGURE_SIGN, figure.suffix ?? '') ?? '';
					const raw = prefix + core + suffix;
					const text = raw && stack.parentheses ? `(${raw})` : raw;
					const lead = raw && stack.parentheses ? `(${prefix}` : prefix;
					const extend: FiguredBassExtend | null = figure.extend
						? (figure.extendType ?? 'bare')
						: null;
					const aligned = core.length > 0 && (lead.length > 0 || text !== core);
					return aligned ? { text, lead, core, extend } : { text, extend };
				})
				.filter((f) => f.text.length > 0 || f.extend !== null);

			if (figures.length === 0) {
				continue;
			}

			const staffNumber = stack.child('staff')?.text?.trim() || baseLead.staff;
			const baseBeat = this.measureBeatOf(baseLead);
			let lead = baseLead;
			let subBeat: SubBeatAnchor | undefined;
			if (startOffsetBeats > EPSILON && baseBeat !== null) {
				const anchored = this.anchorAtBeat(
					measure,
					baseBeat + startOffsetBeats,
					staffNumber,
				);
				if (anchored.lead) {
					lead = anchored.lead;
					subBeat = anchored.subBeat;
				}
			}

			let extendEnd: FiguredBassExtendEnd | undefined;
			if (figures.some((f) => f.extend === 'bare') && baseBeat !== null) {
				const spanBeats = durationBeats ?? this.beatsOf(baseLead);
				if (spanBeats !== null && spanBeats > EPSILON) {
					const endBeat = baseBeat + startOffsetBeats + spanBeats;
					if (endBeat >= measure.endBeat - EPSILON) {
						extendEnd = { lead: null };
					} else {
						const anchoredEnd = this.anchorAtBeat(
							measure,
							endBeat,
							staffNumber,
						);
						if (anchoredEnd.lead) {
							extendEnd = {
								lead: anchoredEnd.lead,
								...(anchoredEnd.subBeat
									? { subBeat: anchoredEnd.subBeat }
									: {}),
								beforeLead: !anchoredEnd.subBeat,
							};
						}
					}
				}
			}

			const wordFont = this.wordFontOf(measure);
			const format = this.optionalFormatOf(stack, wordFont);
			out.push({
				lead,
				...(subBeat ? { subBeat } : {}),
				staffNumber,
				placement: stack.placement,
				figures,
				...(extendEnd ? { extendEnd } : {}),
				durationBeats,
				position: this.positionOf(stack),
				color: colorOf(stack),
				...(format ? { format } : {}),
			});
		}
		return out;
	}

	/*
	 * Non-note editorial `<footnote>` and `<level>` marks on `<measure>`, `<direction>`, and
	 * `<barline>` elements. Drawn as small editorial annotations above their anchor.
	 */
	editorialMarksOf(measure: Measure): EditorialMark[] {
		const wordFont = this.wordFontOf(measure);
		const marks: EditorialMark[] = [];
		const pushFrom = (
			parent: MElement,
			anchor: {
				staffNumber?: string;
				lead?: Note | null;
				subBeat?: SubBeatAnchor;
				barline?: Barline;
				location?: 'left' | 'right' | 'middle';
			},
		) => {
			for (const footnote of parent.childrenNamed('footnote')) {
				if (!isPrinted(footnote)) {
					continue;
				}
				const text = footnote.text?.trim();
				if (!text) {
					continue;
				}
				const format = this.optionalFormatOf(footnote, wordFont, parent);
				marks.push({
					text,
					...anchor,
					...(format ? { format } : {}),
				});
			}
			for (const level of parent.childrenNamed('level')) {
				const raw = level.text?.trim();
				const parens = level.getAttribute('parentheses') === 'yes';
				const bracket = level.getAttribute('bracket') === 'yes';
				if (!raw && !parens && !bracket) {
					continue;
				}
				if (!raw && parent.tag === 'direction') {
					// Handled by wrapping the direction's own text/dynamics when empty.
					continue;
				}
				const label = raw || 'ed.';
				let text = label;
				if (parens) {
					text = `(${label})`;
				} else if (bracket) {
					text = `[${label}]`;
				}
				marks.push({ text, ...anchor });
			}
		};
		pushFrom(measure, { location: 'left' });
		for (const direction of measure.directions) {
			if (!isPrinted(direction)) {
				continue;
			}
			const shifted = this.offsetAnchorOf(direction, measure);
			const lead =
				shifted.offset !== 0 && shifted.beat !== null
					? (shifted.lead ?? direction.nextNote)
					: direction.nextNote;
			pushFrom(direction, {
				staffNumber: direction.staff,
				lead,
				...(shifted.subBeat ? { subBeat: shifted.subBeat } : {}),
			});
		}
		for (const barline of measure.barlines) {
			if (!isPrinted(barline)) {
				continue;
			}
			const location = this.barlineLocationOf(barline);
			pushFrom(barline, {
				location,
				...(location === 'middle' ? { barline } : {}),
			});
		}
		return marks;
	}

	/*
	 * A measure's navigation signs: `<direction><direction-type><segno|coda>` and
	 * `<barline><segno|coda>`, in document order. These are the landmarks a D.S./D.C. jumps
	 * to. The words that drive them ("D.S. al Coda", "Fine") are ordinary `<words>` and
	 * already print via {@link wordsOf}; only the two GLYPHS are here.
	 * `position` is the sign's document position (see {@link positionOf}), null when it sets
	 * none.
	 */
	navigationsOf(measure: Measure): NavigationMark[] {
		const fromDirections: NavigationMark[] = measure.directions.flatMap((d) => {
			if (!isPrinted(d)) {
				return [];
			}
			const shifted = this.offsetAnchorOf(d, measure);
			const beat = shifted.beat;
			const hasOffset = shifted.offset !== 0 && beat !== null;
			const opensBar = beat !== null && Math.abs(beat) < EPSILON;
			const closesBar =
				beat !== null && !opensBar && beat > measure.endBeat - EPSILON;
			const midBar = hasOffset && !closesBar && beat !== null && beat > EPSILON;
			return d
				.childrenNamed('direction-type')
				.flatMap((type) => [
					...type
						.childrenNamed('segno')
						.filter((sign) => isPrinted(sign))
						.map((sign) => ({ kind: 'segno' as const, sign })),
					...type
						.childrenNamed('coda')
						.filter((sign) => isPrinted(sign))
						.map((sign) => ({ kind: 'coda' as const, sign })),
				])
				.map(({ kind, sign }) => ({
					kind,
					location: closesBar ? ('right' as const) : ('left' as const),
					position: this.positionOf(sign),
					color: colorOf(sign) ?? colorOf(d),
					element: d,
					...(midBar && shifted.lead ? { lead: shifted.lead } : {}),
					...(midBar && shifted.subBeat ? { subBeat: shifted.subBeat } : {}),
				}));
		});
		const fromBarlines: NavigationMark[] = measure.barlines.flatMap(
			(barline) => {
				if (!isPrinted(barline)) {
					return [];
				}
				const location = this.barlineLocationOf(barline);
				return [
					...barline
						.childrenNamed('segno')
						.filter((sign) => isPrinted(sign))
						.map((sign) => ({ kind: 'segno' as const, sign })),
					...barline
						.childrenNamed('coda')
						.filter((sign) => isPrinted(sign))
						.map((sign) => ({ kind: 'coda' as const, sign })),
				].map(({ kind, sign }) => ({
					kind,
					location,
					position: this.positionOf(sign),
					color: colorOf(sign) ?? colorOf(barline),
					element: sign,
					...(location === 'middle' ? { source: barline } : {}),
				}));
			},
		);
		return [...fromDirections, ...fromBarlines];
	}

	/*
	 * A measure's <percussion> pictograms, <accordion-registration> signs and <scordatura>
	 * tunings, in document order, each bound to its staff and lead note the way
	 * {@link wordsOf} binds a directive, and above the staff unless placed below.
	 * mdom types none of the three, so they are read off the <direction-type> children.
	 * A pictogram engraves as its SMuFL glyph (see percussion-glyphs.ts); an
	 * <other-percussion>, or a value the schema does not list, prints as its words. A
	 * scordatura prints as one line naming each retuned string's pitch.
	 * Explicit SMuFL names override the usual pictogram; stick enclosures combine around
	 * the beater head when requested.
	 */
	pictogramsOf(measure: Measure): {
		symbol: Pictogram;
		staffNumber: string;
		lead: Note | null;
		subBeat?: SubBeatAnchor;
		placement: Placement;
		voice?: PaintVoice;
		color: string | null;
	}[] {
		return measure.directions.flatMap((d) => {
			if (!isPrinted(d)) {
				return [];
			}
			const voice = this.directionVoiceOf(d, measure.part);
			const placement = this.placementOf(d, 'above');
			const shifted = this.offsetAnchorOf(d, measure);
			const lead =
				shifted.offset !== 0 && shifted.beat !== null
					? (shifted.lead ?? d.nextNote)
					: d.nextNote;
			const subBeat =
				shifted.offset !== 0 && shifted.beat !== null
					? shifted.subBeat
					: undefined;
			return d
				.childrenNamed('direction-type')
				.flatMap((type) => type.children)
				.filter(
					(child): child is MElement =>
						child instanceof MElement && isPrinted(child),
				)
				.flatMap((child) => {
					const symbol = this.pictogramElementOf(child);
					return symbol
						? [
								{
									symbol,
									staffNumber: d.staff,
									lead,
									...(subBeat ? { subBeat } : {}),
									placement,
									...(voice ? { voice } : {}),
									color: colorOf(child) ?? colorOf(d),
								},
							]
						: [];
				});
		});
	}

	/*
	 * A measure's pedal markers, in document order: a start (or a sostenuto or resume)
	 * binds to the next note (the pedal goes down there), a stop (or a discontinue) to the
	 * previous note (the last note still held), and a change to the note it re-pedals on.
	 * Directions sit between notes, so each marker reads the notes either side of it.
	 *
	 * The type is read raw because mdom types neither discontinue nor resume. A resume
	 * picks a line up without a new down mark and a discontinue drops it without a release
	 * mark, so both carry `unmarked`. A continue only restates a pedal across a system
	 * break, and is skipped like a wedge's.
	 */
	pedalsOf(measure: Measure): PedalMark[] {
		const out: PedalMark[] = [];
		for (const direction of measure.directions) {
			if (!isPrinted(direction)) {
				continue;
			}
			const voice = this.directionVoiceOf(direction, measure.part);
			const shifted = this.offsetAnchorOf(direction, measure);
			const hasOffset = shifted.offset !== 0 && shifted.beat !== null;
			const explicitStaff = direction.child('staff')?.text?.trim() || null;
			for (const pedal of direction.pedals) {
				if (!isPrinted(pedal)) {
					continue;
				}
				const raw = pedal.getAttribute('type');
				const type = own(PEDAL_TYPES, raw ?? '');
				if (!type) {
					continue;
				}
				const nativeLead =
					type === 'stop'
						? direction.previousNote
						: (direction.nextNote ??
							(type === 'change' ? direction.previousNote : null));
				let lead = hasOffset ? (shifted.lead ?? nativeLead) : nativeLead;
				let subBeat = hasOffset ? shifted.subBeat : undefined;
				if (
					!hasOffset &&
					explicitStaff !== null &&
					lead !== null &&
					lead.staff !== explicitStaff
				) {
					const beat = direction.measureBeat;
					if (beat !== null) {
						const anchored =
							type === 'stop'
								? this.stopAnchorAtBeat(measure, beat, explicitStaff)
								: this.anchorAtBeat(measure, beat, explicitStaff);
						if (anchored.lead) {
							lead = anchored.lead;
							subBeat = anchored.subBeat;
						}
					} else {
						lead =
							type === 'stop'
								? (this.lastOnStaff(measure, explicitStaff, lead) ?? lead)
								: this.onStaffOf(measure, explicitStaff, lead);
					}
				}
				if (!lead) {
					continue;
				}
				const line = pedal.line;
				const sign = pedal.getAttribute('sign');
				out.push({
					lead,
					...(subBeat ? { subBeat } : {}),
					type,
					number: pedal.number,
					line,
					// MusicXML: the signs show by default only when there is no line.
					sign: sign === null ? !line : sign === 'yes',
					abbreviated: pedal.getAttribute('abbreviated') === 'yes',
					sostenuto: raw === 'sostenuto',
					unmarked: raw === 'resume' || raw === 'discontinue',
					...(voice ? { voice } : {}),
					color: colorOf(pedal) ?? colorOf(direction),
				});
			}
		}
		return out;
	}

	/*
	 * The last chord on `staffNumber` held at `beat` (starting strictly before `beat`, or
	 * the first chord when `beat` is at the start of the bar), with `subBeat` when `beat`
	 * releases strictly before the next chord or bar end.
	 */
	private stopAnchorAtBeat(
		measure: Measure,
		beat: number,
		staffNumber: string,
	): { lead: Note | null; subBeat?: SubBeatAnchor } {
		const pool = measure.chords
			.map(({ lead }) => ({ lead, at: this.measureBeatOf(lead) }))
			.filter(
				(entry): entry is { lead: Note; at: number } =>
					entry.at !== null && entry.lead.staff === staffNumber,
			)
			.sort((a, b) => a.at - b.at);
		if (pool.length === 0) {
			return { lead: null };
		}
		let chosenIndex = 0;
		for (let i = 0; i < pool.length; i++) {
			const entry = pool[i];
			if (entry && entry.at < beat - EPSILON) {
				chosenIndex = i;
			} else {
				break;
			}
		}
		const chosen = pool[chosenIndex];
		if (!chosen) {
			return { lead: null };
		}
		const next = pool[chosenIndex + 1] ?? null;
		const endBeat = next ? next.at : measure.endBeat;
		if (beat > chosen.at + EPSILON && beat < endBeat - EPSILON) {
			const fraction = Math.max(
				0,
				Math.min(1, (beat - chosen.at) / (endBeat - chosen.at)),
			);
			if (fraction > EPSILON) {
				return {
					lead: chosen.lead,
					subBeat: { nextLead: next?.lead ?? null, fraction },
				};
			}
		}
		return { lead: chosen.lead };
	}

	/*
	 * A wedge belongs to its direction's staff, but the next note in document order can sit on
	 * another staff of a grand staff (a grace note, a voice in the other hand), which would draw
	 * the wedge under the wrong staff. Moves on to the first note from `note` on that is on
	 * `staff`, or keeps `note` when the rest of the measure has none.
	 */
	private onStaffOf(
		measure: Measure,
		staff: string,
		note: Note | null,
	): Note | null {
		if (!note || note.staff === staff) {
			return note;
		}
		const notes = this.notesOf(measure);
		const at = notes.indexOf(note);
		if (at < 0) {
			return note;
		}
		return notes.slice(at).find((n) => n.staff === staff && !n.isGrace) ?? note;
	}

	/* The last non-grace note at or before `note` on `staff`, or null when there is none. */
	private lastOnStaff(
		measure: Measure,
		staff: string,
		note: Note | null,
	): Note | null {
		const notes = this.notesOf(measure);
		const at = note ? notes.indexOf(note) : -1;
		if (at < 0) {
			return null;
		}
		return (
			notes
				.slice(0, at + 1)
				.reverse()
				.find((n) => n.staff === staff && !n.isGrace) ?? null
		);
	}

	/*
	 * A measure's wedge (hairpin) markers, in document order. A "crescendo"/"diminuendo"
	 * opens on the note that follows it. A "stop" sits at the moment the wedge finishes, so
	 * it closes on the note that FOLLOWS it too, unlike a pedal stop, which releases on the
	 * last note still held. An exporter that trails the stop after a measure's last note
	 * leaves no next note, so that case falls back to the previous one.
	 * The opening marker's type decides the direction, so a stop inherits it from its
	 * partner; a stop whose partner is missing (a malformed or sliced span) is dropped by
	 * the builder, not here.
	 * Hairpins engrave BELOW the staff by convention, so that's the placement default: an
	 * explicit placement="above" still wins.
	 * ponytail: a "continue" marker is ignored; it only re-states an open wedge mid-span.
	 */
	wedgesOf(measure: Measure): WedgeMark[] {
		const out: WedgeMark[] = [];
		for (const direction of measure.directions) {
			if (!isPrinted(direction)) {
				continue;
			}
			const voice = this.directionVoiceOf(direction, measure.part);
			const shifted = this.offsetAnchorOf(direction, measure);
			const hasOffset = shifted.offset !== 0 && shifted.beat !== null;
			for (const wedge of direction.wedges) {
				if (!isPrinted(wedge)) {
					continue;
				}
				const wedgeType = wedge.wedgeType;
				if (wedgeType === 'continue') {
					continue;
				}
				const type = wedgeType === 'stop' ? 'stop' : 'start';
				let lead: Note | null;
				let trailing: boolean;
				let subBeat: SubBeatAnchor | undefined;
				let downbeat: boolean;
				if (hasOffset && shifted.beat !== null) {
					const closesBar =
						type === 'stop' && shifted.beat >= measure.endBeat - EPSILON;
					trailing = closesBar;
					lead = closesBar
						? (this.lastOnStaff(
								measure,
								direction.staff,
								direction.previousNote,
							) ?? shifted.lead)
						: shifted.lead;
					subBeat = closesBar ? undefined : shifted.subBeat;
					downbeat =
						type === 'stop' && !trailing && Math.abs(shifted.beat) < EPSILON;
				} else {
					const next = this.onStaffOf(
						measure,
						direction.staff,
						direction.nextNote ??
							(type === 'stop' ? direction.previousNote : null),
					);
					// A stop trailing its staff's last note (after the measure's last note, with
					// only another staff's notes after it, or before a <backup> that rewinds to an
					// earlier beat for another voice) closes on its own staff's last note and runs
					// to the barline rather than collapsing onto an earlier note.
					const prev = direction.previousNote;
					const prevEnd =
						prev !== null && !prev.isGrace
							? (this.measureBeatOf(prev) ?? 0) + (this.beatsOf(prev) ?? 0)
							: null;
					const nextBeat = next !== null ? this.measureBeatOf(next) : null;
					const backedUp =
						prevEnd !== null &&
						nextBeat !== null &&
						nextBeat < prevEnd - EPSILON;
					const backedUpAtBarEnd =
						backedUp && prevEnd >= measure.endBeat - EPSILON;
					if (type === 'stop' && backedUp && !backedUpAtBarEnd) {
						const anchored = this.anchorAtBeat(
							measure,
							prevEnd,
							direction.staff,
						);
						lead = anchored.lead;
						subBeat = anchored.subBeat;
						trailing = false;
						downbeat =
							lead !== null &&
							subBeat === undefined &&
							this.measureBeatOf(lead) === 0;
					} else {
						const last =
							type === 'stop' &&
							(!direction.nextNote ||
								(next !== null && next.staff !== direction.staff) ||
								backedUpAtBarEnd)
								? this.lastOnStaff(
										measure,
										direction.staff,
										direction.previousNote,
									)
								: null;
						lead = last ?? next;
						trailing = last !== null;
						downbeat =
							type === 'stop' &&
							!trailing &&
							lead !== null &&
							this.measureBeatOf(lead) === 0;
					}
				}
				if (!lead) {
					continue;
				}
				// A stop carries no direction of its own; read it off the marker that opened
				// the pair. Falling back to crescendo keeps a half-open span drawable.
				const opener =
					type === 'start'
						? wedgeType
						: (wedge.members.find((m) => m.wedgeType !== 'stop')?.wedgeType ??
							'crescendo');
				const pos = this.positionOf(wedge, direction);
				const hasLyrics = this.staffHasLyrics(measure.part, direction.staff);
				out.push({
					lead,
					...(subBeat ? { subBeat } : {}),
					type,
					number: wedge.number,
					crescendo: opener === 'crescendo',
					placement: this.placementOf(
						direction,
						hasLyrics ? (pos?.side ?? 'above') : 'below',
					),
					dash: lineDashOf(wedge),
					niente: wedge.getAttribute('niente') === 'yes',
					spread: boundedWedgeSpread(wedge.getAttribute('spread')),
					trailing,
					downbeat,
					positioned: pos !== null && (pos.x !== null || pos.dx !== 0),
					...(voice ? { voice } : {}),
					color: colorOf(wedge) ?? colorOf(direction),
					source: direction,
				});
			}
		}
		return out;
	}

	/*
	 * A part's <direction><octave-shift> spans (the 8va/8vb/15ma/15mb ottava brackets).
	 *
	 * MusicXML carries SOUNDING pitch, so an octave shift is a printing instruction: type="down"
	 * means print the notes an octave (or two, or three) LOWER than they sound and label the
	 * passage 8va, and type="up" is the mirror. `octaves` is signed the way vexflow's own
	 * octaveShift option reads it (positive draws lower), so it can be handed straight to the
	 * note builder.
	 *
	 * Marks are ordered by measure and onset before pairing so a `<backup>` that writes a
	 * `stop` ahead of its start in document order still pairs cleanly. Paired by staff and
	 * `number` across the part (falling back to `number` alone when a stop omits `<staff>`),
	 * and every non-chord note on the start direction's staff within the span's musical time
	 * range is shifted in onset order: a grand staff's other hand prints at its sounding pitch.
	 * ponytail: a start with no note after it in its own measure (or a stop with none before it)
	 * is dropped rather than reaching into the neighbouring measure, and a span that wraps onto a
	 * later system draws one bracket running right-to-left. Both need a fixture first.
	 */
	octaveShiftsOf(part: Part): OctaveShiftSpan[] {
		const comparePos = (
			left: { measure: number; beat: number },
			right: { measure: number; beat: number },
		): number => {
			if (left.measure !== right.measure) {
				return left.measure - right.measure;
			}
			const diff = left.beat - right.beat;
			return Math.abs(diff) <= EPSILON ? 0 : diff;
		};
		const positionedNotes = part.measures
			.flatMap((measure, measureIndex) =>
				this.notesOf(measure)
					.filter((note) => !this.isChordMember(note))
					.map((note) => ({
						note,
						measure: measureIndex,
						beat: this.measureBeatOf(note) ?? 0,
					})),
			)
			.sort(comparePos);
		const posOf = new Map(
			positionedNotes.map((entry) => [
				entry.note,
				{ measure: entry.measure, beat: entry.beat },
			]),
		);
		const finaleStopBefore = this.isFinaleSoftware(part.score);
		const entries: {
			measure: Measure;
			measureIndex: number;
			beat: number;
			direction: Direction;
			marker: Direction['octaveShifts'][number];
		}[] = [];
		part.measures.forEach((measure, measureIndex) => {
			for (const direction of measure.directions) {
				if (!isPrinted(direction)) {
					continue;
				}
				const beat = direction.playbackBeat ?? direction.measureBeat ?? 0;
				for (const marker of direction.octaveShifts) {
					if (!isPrinted(marker)) {
						continue;
					}
					entries.push({ measure, measureIndex, beat, direction, marker });
				}
			}
		});
		entries.sort((left, right) =>
			comparePos(
				{ measure: left.measureIndex, beat: left.beat },
				{ measure: right.measureIndex, beat: right.beat },
			),
		);
		const spans: OctaveShiftSpan[] = [];
		const open = new Map<
			string,
			{
				from: Note;
				size: number;
				down: boolean;
				staff: string;
				number: string;
				voice?: PaintVoice;
				color: string | null;
			}
		>();
		for (const { measure, measureIndex, beat, direction, marker } of entries) {
			const voice = this.directionVoiceOf(direction, part);
			const shifted = this.offsetAnchorOf(direction, measure);
			const hasOffset = shifted.offset !== 0 && shifted.beat !== null;
			const type = marker.octaveShiftType;
			if (type === 'up' || type === 'down') {
				// Pitch transposition only follows `<offset>` when `sound="yes"` (or a
				// positive forward offset); a negative print-only offset (as Finale
				// writes on 1-note ottavas) leaves the preceding note untransposed.
				const from =
					hasOffset && (direction.offset?.sound || shifted.offset > 0)
						? (shifted.lead ?? direction.nextNote)
						: direction.nextNote;
				if (from) {
					const staff = direction.staff;
					open.set(`${staff}:${marker.number}`, {
						from,
						size: marker.size,
						down: type === 'down',
						staff,
						number: marker.number,
						...(voice ? { voice } : {}),
						color: colorOf(marker) ?? colorOf(direction),
					});
				}
				continue;
			}
			if (type !== 'stop') {
				continue;
			}
			const staffKey = `${direction.staff}:${marker.number}`;
			let openKey = open.has(staffKey) ? staffKey : null;
			if (!openKey) {
				for (const [key, candidate] of open) {
					if (candidate.number === marker.number) {
						openKey = key;
						break;
					}
				}
			}
			const opened = openKey ? open.get(openKey) : undefined;
			if (openKey) {
				open.delete(openKey);
			}
			// Pitch transposition only follows `<offset>` when `sound="yes"`, or for
			// Finale's stop-before-note convention where a positive `<offset>` points
			// at the last shifted note. Otherwise (MuseScore / standard stop-after-note),
			// a print-only `<offset>` leaves the stop anchored to the preceding note.
			const to =
				hasOffset &&
				(direction.offset?.sound || (finaleStopBefore && shifted.offset > 0))
					? (shifted.lead ?? direction.previousNote)
					: direction.previousNote;
			if (!opened || !to) {
				continue;
			}
			const startPos = posOf.get(opened.from);
			const toPos = posOf.get(to);
			if (!startPos || !toPos) {
				continue;
			}
			const stopPos = { measure: measureIndex, beat };
			const stopBeforeNote = comparePos(toPos, stopPos) >= 0;
			const endPos = stopBeforeNote ? toPos : stopPos;
			let lo = 0;
			let hi = positionedNotes.length;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				const entry = positionedNotes[mid];
				if (entry && comparePos(entry, startPos) < 0) {
					lo = mid + 1;
				} else {
					hi = mid;
				}
			}
			const spanNotes: Note[] = [];
			for (let idx = lo; idx < positionedNotes.length; idx++) {
				const entry = positionedNotes[idx];
				if (!entry) {
					continue;
				}
				const cmpEnd = comparePos(entry, endPos);
				if (stopBeforeNote ? cmpEnd > 0 : cmpEnd >= 0) {
					break;
				}
				if (entry.note.staff === opened.staff) {
					spanNotes.push(entry.note);
				}
			}
			if (spanNotes.length === 0) {
				continue;
			}
			// <octave-shift size> is an interval (8, 15, 22), i.e. 1, 2 or 3 octaves.
			const octaves = Math.max(1, Math.round((opened.size - 1) / 7));
			// "8va"/"8vb" for one octave; two or three take the -ma/-mb suffixes.
			let suffix: string;
			if (octaves === 1) {
				suffix = opened.down ? 'va' : 'vb';
			} else {
				suffix = opened.down ? 'ma' : 'mb';
			}
			spans.push({
				notes: spanNotes,
				octaves: opened.down ? octaves : -octaves,
				label: String(opened.size),
				suffix,
				above: opened.down,
				...(opened.voice ? { voice: opened.voice } : {}),
				color: opened.color,
			});
		}
		return spans;
	}

	/*
	 * Whether `<identification><encoding><software>` names Finale, which places
	 * `<octave-shift type="stop"/>` before the last shifted note with a positive `<offset>`
	 * rather than after it (see W3C `33da` vs `33db`).
	 */
	private isFinaleSoftware(score: Score): boolean {
		return score
			.childrenNamed('identification')
			.flatMap((id) => id.childrenNamed('encoding'))
			.flatMap((enc) => enc.childrenNamed('software'))
			.some((sw) => /\bfinale\b/i.test(sw.text ?? ''));
	}

	/*
	 * A part's <direction-type><bracket> and <dashes> spans: the phrase/analysis brackets and
	 * the dashed line that trails a "cresc." or "rit.".
	 *
	 * Paired by type, `number`, staff and voice across the whole part, so a span can cross
	 * barlines and two voices can share a number. Both ends bind to the note that FOLLOWS the
	 * direction (the wedge convention, not the pedal one: a bracket's stop marks the moment the
	 * passage ends, and MusicXML writes it before the last note it covers). A stop trailing the
	 * measure's or voice's last note has no next note, so it falls back to the previous one. A
	 * span both of whose ends bind to one note runs to that note's end.
	 *
	 * A line without a placement takes the side of the words it continues, one whose last note is
	 * tied on holds through the tie, and a technique two voices share prints once (see
	 * {@link mergeVoiceLines}).
	 *
	 * `line-end` belongs to the end it is written on: the start element's names the opening
	 * hook, the stop element's the closing hook. A <dashes> carries neither and is a plain
	 * dashed line.
	 * ponytail: a span whose start has no note after it, or that never stops, is dropped;
	 * neither needs handling until a fixture has one.
	 */
	directionLinesOf(part: Part): DirectionLineSpan[] {
		return this.mergedLinesOf(part).spans;
	}

	private mergedLinesOf(part: Part): ReturnType<typeof mergeVoiceLines> {
		let merged = this.directionLineCache.get(part);
		if (!merged) {
			merged = mergeVoiceLines(
				this.labelledLinesOf(part).map((line) => this.heldOverTies(line)),
				(note) => {
					const onset = this.measureBeatOf(note) ?? 0;
					return {
						measure: note.measure.index,
						onset,
						end: onset + (this.beatsOf(note) ?? 0),
					};
				},
			);
			this.directionLineCache.set(part, merged);
		}
		return merged;
	}

	private labelledLinesOf(part: Part): LabelledLine[] {
		const lines: LabelledLine[] = [];
		const open = new OpenLines();
		const readEndLength = (element: MElement): number | null => {
			const value = Number(element.getAttribute('end-length'));
			return Number.isFinite(value) && value > 0 ? value : null;
		};
		const readBracketEnd = (mark: {
			getAttribute(name: string): string | null;
			lineEnd: LineEnd;
		}): LineEnd => {
			const raw = mark.getAttribute('line-end');
			if (
				raw === 'up' ||
				raw === 'down' ||
				raw === 'both' ||
				raw === 'arrow' ||
				raw === 'none'
			) {
				return raw;
			}
			return mark.lineEnd;
		};
		for (const measure of part.measures) {
			for (const direction of measure.directions) {
				if (!isPrinted(direction)) {
					continue;
				}
				const voice = this.directionVoiceOf(direction, part);
				const shifted = this.offsetAnchorOf(direction, measure);
				const hasOffset = shifted.offset !== 0 && shifted.beat !== null;
				for (const mark of [...direction.brackets, ...direction.dashes]) {
					if (!isPrinted(mark)) {
						continue;
					}
					// A <dashes> is the degenerate bracket: dashed, hookless, and typed
					// separately by mdom, so flatten the two into one shape here.
					const spec =
						mark instanceof Dashes
							? {
									kind: 'dashes' as const,
									type: mark.dashesType,
									lineEnd: 'none' as LineEnd,
									endLength: null as number | null,
									dash: lineDashOf(mark, 'dashed'),
								}
							: {
									kind: 'bracket' as const,
									type: mark.bracketType,
									lineEnd: readBracketEnd(mark),
									endLength: readEndLength(mark),
									dash: lineDashOf(mark),
								};
					const bound = this.lineNotesOf(direction, measure);
					const native =
						spec.type === 'stop' ? (bound.next ?? bound.previous) : bound.next;
					const note = hasOffset ? (shifted.lead ?? native) : native;
					const key = {
						number: mark.number,
						staff: direction.staff,
						voiceId:
							voice?.voiceId ?? (bound.next ?? bound.previous)?.voice ?? null,
					};
					if (spec.type === 'stop') {
						const opened = open.close({ ...key, kind: spec.kind });
						if (opened && note) {
							lines.push({
								...opened,
								span: {
									...opened.span,
									to: note,
									...(opened.span.from === note
										? { runsUntil: this.noteAfter(note) }
										: {}),
									stopEnd: spec.lineEnd,
									stopEndLength: spec.endLength,
								},
							});
						}
						continue;
					}
					// 'continue' only re-states an open span, so only a 'start' opens one.
					if (spec.type !== 'start' || !note) {
						continue;
					}
					const leading = this.lineWordsOf(direction, measure);
					const side = direction.placement ?? leading?.placement ?? 'above';
					open.open({
						...key,
						label: leading?.placement === side ? leading.label : null,
						span: {
							kind: spec.kind,
							from: note,
							above: side === 'above',
							...(leading?.placement === side ? { labelled: true } : {}),
							dash: spec.dash,
							startEnd: spec.lineEnd,
							startEndLength: spec.endLength,
							...(voice ? { voice } : {}),
							color: colorOf(mark) ?? colorOf(direction),
							source: direction,
						},
					});
				}
			}
		}
		return lines;
	}

	/*
	 * The notes either side of a line's direction. mdom reads them in document order, which a
	 * `<backup>` breaks: after a voice's last note the next one in the file is another voice's,
	 * back at an earlier beat. A direction naming a `<staff>` binds to that staff's note however
	 * the file orders the staves.
	 */
	private lineNotesOf(
		direction: Direction,
		measure: Measure,
	): { next: Note | null; previous: Note | null } {
		const beat = direction.measureBeat;
		const { nextNote, previousNote } = direction;
		const rewound =
			nextNote !== null &&
			beat !== null &&
			(this.measureBeatOf(nextNote) ?? beat) < beat - EPSILON;
		const next = rewound ? null : nextNote;
		const nearest = next ?? previousNote;
		if (
			beat !== null &&
			nearest !== null &&
			direction.child('staff') !== null &&
			nearest.staff !== direction.staff
		) {
			const lead = this.leadAtBeat(measure, beat, direction.staff);
			return beat < measure.endBeat - EPSILON
				? { next: lead, previous: null }
				: { next: null, previous: lead };
		}
		return { next, previous: previousNote };
	}

	/* The words a line's direction continues: its own, else those of the nearest direction on
	 * its beat and staff, the ones before it winning. */
	private lineWordsOf(
		direction: Direction,
		measure: Measure,
	): { placement: Placement; label: LineLabel } | null {
		const read = (d: Direction) => {
			const label = lineLabelOf(d);
			return label && { placement: this.placementOf(d, 'above'), label };
		};
		const own = read(direction);
		if (own) {
			return own;
		}
		const directions = measure.directions;
		const at = directions.indexOf(direction);
		const { beat } = this.offsetAnchorOf(direction, measure);
		for (const other of [
			...directions.slice(0, at).reverse(),
			...directions.slice(at + 1),
		]) {
			if (!isPrinted(other) || other.staff !== direction.staff) {
				continue;
			}
			const words = read(other);
			if (!words) {
				continue;
			}
			const otherBeat = this.offsetAnchorOf(other, measure).beat;
			if (
				beat !== null &&
				otherBeat !== null &&
				Math.abs(otherBeat - beat) < EPSILON
			) {
				return words;
			}
		}
		return null;
	}

	/* The lead of the next chord in `note`'s voice and staff once it has sounded, or null when
	 * it lasts to the barline. */
	private noteAfter(note: Note): Note | null {
		const end = (this.measureBeatOf(note) ?? 0) + (this.beatsOf(note) ?? 0);
		return (
			this.notesOf(note.measure).find(
				(other) =>
					!this.isChordMember(other) &&
					!other.isGrace &&
					other !== note &&
					other.staff === note.staff &&
					other.voice === note.voice &&
					(this.measureBeatOf(other) ?? 0) >= end - EPSILON,
			) ?? null
		);
	}

	/*
	 * `line` held through the ties leaving its last note, up to a note where something else
	 * begins: a "cresc." line stops at the dynamic it arrives at, however long that is tied.
	 */
	private heldOverTies(line: LabelledLine): LabelledLine {
		const { from, to } = line.span;
		let last = to;
		if (from === to || !this.concludesLine(to, line)) {
			for (
				let next = this.tiedOnto(last);
				next && !this.concludesLine(next, line);
				next = this.tiedOnto(last)
			) {
				last = next;
			}
		}
		return last === to
			? line
			: { ...line, span: { ...line.span, to: last, runsUntil: undefined } };
	}

	/* Whether a mark at `note` ends `line`: words or another line on its side of the staff, or,
	 * unless it is a held technique, a dynamic on either side. */
	private concludesLine(note: Note, line: LabelledLine): boolean {
		const measure = note.measure;
		const onset = this.measureBeatOf(note);
		return measure.directions.some((d) => {
			const hasDynamic = d.dynamics.some((mark) => isPrinted(mark));
			const starts =
				hasDynamic ||
				d.metronomes.length > 0 ||
				d.wordsElements.some((words) => isPrinted(words) && words.text) ||
				d.brackets.some((mark) => mark.bracketType === 'start') ||
				d.dashes.some((mark) => mark.dashesType === 'start');
			if (!starts || !isPrinted(d) || d.staff !== line.staff) {
				return false;
			}
			const { beat } = this.offsetAnchorOf(d, measure);
			if (
				beat === null ||
				onset === null ||
				Math.abs(beat - onset) >= EPSILON
			) {
				return false;
			}
			if (hasDynamic && !isTechniqueLabel(line.label)) {
				return true;
			}
			const above =
				this.placementOf(d, hasDynamic ? 'below' : 'above') === 'above';
			return above === line.span.above;
		});
	}

	/* The lead of the chord a tie from any note of `lead`'s chord holds into, or null. */
	private tiedOnto(lead: Note): Note | null {
		const chord = lead.measure.chords.find((c) => c.lead === lead);
		for (const note of chord?.notes ?? [lead]) {
			const target = this.tiesOf(note).find((tie) => tie.tieType === 'start')
				?.partner?.note;
			if (target && target.staff === lead.staff) {
				const held = target.measure.chords.find((c) =>
					c.notes.includes(target),
				);
				return held && held.lead !== lead ? held.lead : null;
			}
		}
		return null;
	}

	/*
	 * Each <harmony> in a measure paired with the lead note it sits above. A <harmony>
	 * applies to the note that follows it, resolved by Harmony.nextNote (the next
	 * non-<chord/> note). `frame` is the chord-diagram spec when the harmony carries a
	 * <frame>, else null. `source` is the Harmony element itself, kept for provenance.
	 * `placement` is the side the text prints on: the harmony's own placement, else below
	 * for a Roman numeral analysis (a <numeral> or <function>), which is where analysis
	 * sits, and above for a chord symbol.
	 *
	 * Deduplicated on (beat, text, frame): a <harmony> belongs to the part, but Guitar Pro
	 * repeats an identical one after every <backup> (once per voice), and drawing each
	 * copy stacks the same chord symbol/diagram on itself. The same chord genuinely
	 * restruck later in the measure lands on a different beat, so it survives.
	 *
	 * A `type="alternate"` harmony shares the anchor of the chord it follows, so the two
	 * stack; other consecutive harmonies before one note spread across its duration.
	 */
	harmoniesOf(measure: Measure): {
		lead: Note;
		subBeat?: SubBeatAnchor;
		beat: number | null;
		spread?: true;
		alternate?: true;
		staff: string;
		text: string;
		symbol: HarmonySymbol;
		frame: ChordFrame | null;
		framePosition: DocumentPosition | null;
		placement: Placement;
		source: Harmony;
		position: DocumentPosition | null;
		color: string | null;
		format: TextFormat;
	}[] {
		const wordFont = this.wordFontOf(measure);
		type HarmonyEntry = {
			lead: Note;
			subBeat?: SubBeatAnchor;
			beat: number | null;
			spread?: true;
			alternate?: true;
			staff: string;
			text: string;
			symbol: HarmonySymbol;
			frame: ChordFrame | null;
			framePosition: DocumentPosition | null;
			placement: Placement;
			source: Harmony;
			position: DocumentPosition | null;
			color: string | null;
			format: TextFormat;
		};
		const harmonies: HarmonyEntry[] = [];
		const offsetlessGroups = new Map<Note, Map<string, HarmonyEntry[]>>();
		const seen = new Map<string, HarmonyEntry>();
		let primary: { key: string; entry: HarmonyEntry } | null = null;
		const alternates: { entry: HarmonyEntry; primary: HarmonyEntry }[] = [];
		for (const harmony of measure.harmonies) {
			const isAlternate = harmony.getAttribute('type')?.trim() === 'alternate';
			if (!isAlternate) {
				primary = null;
			}
			if (!isPrinted(harmony)) {
				continue;
			}
			const staff = harmony.staff;
			const offset = this.offsetBeatsOf(harmony);
			const written = harmony.nextNote;
			const writtenBeat = written ? this.measureBeatOf(written) : null;
			const at = harmony.measureBeat ?? writtenBeat;
			const targetBeat = at === null ? null : at + offset;
			const resolvedByBeat =
				targetBeat !== null &&
				(offset !== 0 ||
					written === null ||
					(writtenBeat !== null &&
						Math.abs(targetBeat - writtenBeat) > EPSILON));
			let lead: Note | null;
			let subBeat: SubBeatAnchor | undefined;
			if (resolvedByBeat) {
				const anchored = this.anchorAtBeat(measure, targetBeat, staff);
				lead = anchored.lead ?? written;
				subBeat = anchored.subBeat;
			} else {
				const staffMatch =
					targetBeat === null
						? null
						: (measure.chords.find(
								({ lead: candidate }) =>
									candidate.staff === staff &&
									Math.abs(
										(this.measureBeatOf(candidate) ?? -1) - targetBeat,
									) <= EPSILON,
							)?.lead ?? null);
				lead = staffMatch ?? written;
			}
			if (!lead) {
				continue;
			}
			const analysis = this.analysisSymbol(harmony);
			const symbol = analysis ?? this.harmonySymbol(harmony);
			const text = symbol.text;
			const frame = this.frameOf(harmony);
			const frameElement = harmony.child('frame');
			if (!text && !frame) {
				continue;
			}
			const beatKey =
				targetBeat !== null
					? targetBeat.toFixed(4)
					: String(this.measureBeatOf(lead) ?? 0);
			// An alternate names the same moment as the chord it follows, so it takes that chord's
			// anchor even when the chord itself is spread or offset. Its own offset wins.
			const owner: { key: string; entry: HarmonyEntry } | null =
				isAlternate &&
				offset === 0 &&
				primary?.entry.staff === staff &&
				primary.entry.source.nextNote === written
					? primary
					: null;
			const ownKey = `${staff}|${beatKey}|${text}|${JSON.stringify(frame)}`;
			// Two chords spread over one note may carry the same alternate, so an alternate is a
			// duplicate only under the same primary.
			const key: string = isAlternate
				? `${ownKey}|alternate|${owner?.key ?? ''}`
				: ownKey;
			const duplicate = seen.get(key);
			if (duplicate) {
				if (!isAlternate) {
					primary = { key, entry: duplicate };
				}
				continue;
			}
			const placement = harmony.placement ?? (analysis ? 'below' : 'above');
			const entry: HarmonyEntry = {
				lead,
				...(subBeat ? { subBeat } : {}),
				...(isAlternate ? { alternate: true as const } : {}),
				beat: targetBeat ?? this.measureBeatOf(lead),
				staff,
				text,
				symbol,
				frame,
				framePosition: frameElement ? this.positionOf(frameElement) : null,
				placement,
				source: harmony,
				position: this.positionOf(harmony, harmony),
				color: colorOf(harmony),
				format: this.formatOf(harmony, null, wordFont),
			};
			harmonies.push(entry);
			seen.set(key, entry);
			if (!isAlternate) {
				primary = { key, entry };
			} else if (owner) {
				alternates.push({ entry, primary: owner.entry });
			}
			if (offset === 0 && !isAlternate && !subBeat) {
				let bySlot = offsetlessGroups.get(lead);
				if (!bySlot) {
					bySlot = new Map();
					offsetlessGroups.set(lead, bySlot);
				}
				const slotKey = `${staff}|${placement}`;
				const group = bySlot.get(slotKey);
				if (group) {
					group.push(entry);
				} else {
					bySlot.set(slotKey, [entry]);
				}
			}
		}
		// Multiple offsetless <harmony> elements before a single note represent harmony
		// changes during that note's duration; spread them evenly across the note's span.
		for (const bySlot of offsetlessGroups.values()) {
			for (const group of bySlot.values()) {
				if (group.length < 2) {
					continue;
				}
				const first = group[0];
				if (!first) {
					continue;
				}
				const leadBeat = this.measureBeatOf(first.lead);
				const noteBeats = this.beatsOf(first.lead);
				if (leadBeat === null || noteBeats === null || noteBeats <= EPSILON) {
					continue;
				}
				first.spread = true;
				for (let i = 1; i < group.length; i++) {
					const entry = group[i];
					if (!entry) {
						continue;
					}
					const spreadBeat = leadBeat + (i / group.length) * noteBeats;
					const anchored = this.anchorAtBeat(measure, spreadBeat, entry.staff);
					entry.spread = true;
					entry.beat = spreadBeat;
					if (anchored.lead) {
						entry.lead = anchored.lead;
						if (anchored.subBeat) {
							entry.subBeat = anchored.subBeat;
						} else {
							delete entry.subBeat;
						}
					}
				}
			}
		}
		for (const { entry, primary } of alternates) {
			entry.lead = primary.lead;
			entry.beat = primary.beat;
			if (primary.subBeat) {
				entry.subBeat = primary.subBeat;
			}
			if (primary.spread) {
				entry.spread = true;
			}
		}
		return harmonies;
	}

	/*
	 * Where `beat` falls on one staff of a measure, for a mark carried over from a staff the
	 * render hides. Null when the staff writes nothing in the measure.
	 */
	staffAnchorAt(
		measure: Measure,
		beat: number,
		staffNumber: string,
	): { lead: Note; subBeat?: SubBeatAnchor } | null {
		if (!measure.chords.some(({ lead }) => lead.staff === staffNumber)) {
			return null;
		}
		const { lead, subBeat } = this.anchorAtBeat(measure, beat, staffNumber);
		return lead?.staff === staffNumber
			? { lead, ...(subBeat ? { subBeat } : {}) }
			: null;
	}

	/*
	 * The beat a measure's voices run out to: the latest onset+duration across them.
	 * Voices that end before this (e.g. one silent on the final beat via <forward>)
	 * are padded out to it so every voice spans the same range; see the trailing
	 * fill in VoiceTranslator.tickables.
	 */
	endBeatOf(voices: { chords: Chord[] }[]): number {
		let end = 0;
		for (const { chords } of voices) {
			const last = chords.at(-1);
			if (last) {
				end = Math.max(
					end,
					(this.measureBeatOf(last.lead) ?? 0) + (this.beatsOf(last.lead) ?? 0),
				);
			}
		}
		return end;
	}

	/*
	 * The part boundaries a measure's barlines must NOT run across: entry `i` means the barline
	 * between rendered part `i` and part `i + 1` stops instead of continuing down.
	 *
	 * A barline runs through the staves of ONE part (that is what a part's brace/bracket means)
	 * and stops at every part boundary, which is how an engraver separates one instrument from the
	 * next (MuseScore draws this score exactly so: the singer's barline stops, the guitar's runs
	 * through its notation and TAB together). A `<part-group>` is what joins parts back up, and it
	 * does so unless it declares `<group-barline>no</group-barline>` (MusicXML defines no default
	 * for an absent one), so a declared group is read as asking for common barlines.
	 *
	 * A nested pair that disagrees resolves to "any 'no' covering the boundary breaks it", since
	 * the inner group is the one closest to the staves, hence the two passes rather than deleting
	 * from a running set, which would let an outer 'yes' erase an inner 'no'.
	 */
	barlineBreaks(score: Score): Set<number> {
		const joined = new Set<number>();
		const broken = new Set<number>();
		for (const group of score.partGroups) {
			for (let at = group.fromPartIndex; at < group.toPartIndex; at++) {
				(group.barline === 'no' || group.barline === 'Mensurstrich'
					? broken
					: joined
				).add(at);
			}
		}
		const breaks = new Set<number>();
		for (let at = 0; at < score.parts.length - 1; at++) {
			if (!joined.has(at) || broken.has(at)) {
				breaks.add(at);
			}
		}
		return breaks;
	}

	/*
	 * The `<part-group>` spans that declare `<group-barline>Mensurstrich</group-barline>`:
	 * ordinary barlines draw only in the gaps between staves, never through the staff lines.
	 */
	mensurstrichSpans(score: Score): Array<{ fromPart: number; toPart: number }> {
		return score.partGroups
			.filter(
				(group) =>
					group.barline === 'Mensurstrich' &&
					group.toPartIndex >= group.fromPartIndex,
			)
			.map((group) => ({
				fromPart: group.fromPartIndex,
				toPart: group.toPartIndex,
			}));
	}

	/*
	 * The `<part-group type="start">` markers per first part, in document order, which is
	 * outermost first, the order Score.partGroups lists spans that open on the same part. They
	 * carry what mdom has no getter for: display-text overrides and `<group-time>`.
	 */
	private groupStarts(score: Score): Map<number, MElement[]> {
		const starts = new Map<number, MElement[]>();
		let partCount = 0;
		for (const node of score.child('part-list')?.children ?? []) {
			if (!(node instanceof MElement)) {
				continue;
			}
			if (node.tag === 'score-part') {
				partCount++;
			} else if (
				node.tag === 'part-group' &&
				node.getAttribute('type') === 'start'
			) {
				starts.set(partCount, [...(starts.get(partCount) ?? []), node]);
			}
		}
		return starts;
	}

	/*
	 * The part runs of the `<part-group>`s that declare `<group-time/>`: their time signature
	 * prints once, large, across the whole run instead of on each stave. A group spanning a
	 * single part has nothing to span and keeps the plain signature.
	 */
	groupTimeSpans(score: Score): Array<{ fromPart: number; toPart: number }> {
		const starts = this.groupStarts(score);
		const taken = new Map<number, number>();
		return score.partGroups.flatMap((group) => {
			const k = taken.get(group.fromPartIndex) ?? 0;
			taken.set(group.fromPartIndex, k + 1);
			const marker = starts.get(group.fromPartIndex)?.[k];
			return marker?.child('group-time') &&
				group.toPartIndex > group.fromPartIndex
				? [{ fromPart: group.fromPartIndex, toPart: group.toPartIndex }]
				: [];
		});
	}

	/*
	 * The `<part-group>` spans that draw a connector or print a group label, outermost first.
	 *
	 * Groups whose `<group-symbol>` is absent or 'none' (and single-part `line` groups, which
	 * are redundant with the stave's own left barline) carry `symbol: null`: they draw no
	 * connector, and are kept only when they carry a `<group-name>` or `<group-abbreviation>`
	 * to print (barline rules are read separately by `barlineBreaks`). Single-part groups draw
	 * their connector when they declare a `brace` (single-stave organ manual, Behind Bars
	 * p. 343), `bracket` (single-stave orchestral or electronic section, pp. 516, 597), or
	 * `square`.
	 *
	 * Names resolve through the display override and print-object (see labelOf), and
	 * the abbreviation is the short name later systems carry.
	 */
	partGroups(score: Score): PartGroup[] {
		const starts = this.groupStarts(score);
		const taken = new Map<number, number>();
		const wordFont = score.child('defaults')?.child('word-font') ?? null;
		return score.partGroups
			.flatMap((group) => {
				const k = taken.get(group.fromPartIndex) ?? 0;
				taken.set(group.fromPartIndex, k + 1);
				const marker = starts.get(group.fromPartIndex)?.[k] ?? null;
				const rawSymbol = this.groupSymbol(group.symbol);
				const symbol =
					rawSymbol &&
					(group.toPartIndex > group.fromPartIndex || rawSymbol !== 'line')
						? rawSymbol
						: null;
				const nameSpans = this.labelSpansOf(
					marker?.child('group-name') ?? null,
					marker?.child('group-name-display') ?? null,
					group.name,
					wordFont,
				);
				const abbreviationSpans = this.labelSpansOf(
					marker?.child('group-abbreviation') ?? null,
					marker?.child('group-abbreviation-display') ?? null,
					group.abbreviation,
					wordFont,
				);
				const name = nameSpans ? nameSpans.map((s) => s.text).join('') : null;
				const abbreviation = abbreviationSpans
					? abbreviationSpans.map((s) => s.text).join('')
					: null;
				return symbol || name || abbreviation
					? [
							{
								fromPart: group.fromPartIndex,
								toPart: group.toPartIndex,
								symbol,
								depth: group.depth,
								name,
								abbreviation,
								nameSpans,
								abbreviationSpans,
							},
						]
					: [];
			})
			.sort((a, b) => a.depth - b.depth);
	}

	/*
	 * A part's printed names as styled spans, from its <score-part>: the full name for the first
	 * system and the abbreviation for the systems after it. Each is null when the part declares
	 * none or hides it with print-object="no".
	 */
	partLabelSpans(part: Part): {
		name: readonly LabelSpan[] | null;
		abbreviation: readonly LabelSpan[] | null;
	} {
		const entry = part.score
			.child('part-list')
			?.childrenNamed('score-part')
			.find((scorePart) => scorePart.getAttribute('id') === part.id);
		const wordFont = part.score.child('defaults')?.child('word-font') ?? null;
		return {
			name: this.labelSpansOf(
				entry?.child('part-name') ?? null,
				entry?.child('part-name-display') ?? null,
				null,
				wordFont,
			),
			abbreviation: this.labelSpansOf(
				entry?.child('part-abbreviation') ?? null,
				entry?.child('part-abbreviation-display') ?? null,
				null,
				wordFont,
			),
		};
	}

	/*
	 * A part's printed names, from its <score-part>: the full name for the first system and
	 * the abbreviation for the systems after it. Each is null when the part declares none or
	 * hides it with print-object="no".
	 */
	partLabels(part: Part): { name: string | null; abbreviation: string | null } {
		const spans = this.partLabelSpans(part);
		return {
			name: spans.name ? spans.name.map((s) => s.text).join('') : null,
			abbreviation: spans.abbreviation
				? spans.abbreviation.map((s) => s.text).join('')
				: null,
		};
	}

	partLabelFormat(
		part: Part,
		kind: 'name' | 'abbreviation',
	): TextFormat | null {
		const entry = part.score
			.child('part-list')
			?.childrenNamed('score-part')
			.find((scorePart) => scorePart.getAttribute('id') === part.id);
		const tag = kind === 'name' ? 'part-name' : 'part-abbreviation';
		const display = entry?.child(`${tag}-display`);
		const displayText = display?.childrenNamed('display-text')[0] ?? null;
		const el = displayText ?? entry?.child(tag) ?? null;
		if (!el) {
			return null;
		}
		const wordFont = part.score.child('defaults')?.child('word-font') ?? null;
		return this.optionalFormatOf(el, wordFont);
	}

	/*
	 * A part's printed label spans in effect at `measureIndex`, folding in any mid-score `<print>`
	 * `<part-name-display>` and `<part-abbreviation-display>` overrides up to that measure.
	 * `nameHere` is true when `measureIndex` itself declares `<part-name-display>` on its `<print>`.
	 */
	partLabelSpansAt(
		part: Part,
		measureIndex: number,
	): {
		name: readonly LabelSpan[] | null;
		abbreviation: readonly LabelSpan[] | null;
		nameHere: boolean;
	} {
		const base = this.partLabelSpans(part);
		const wordFont = part.score.child('defaults')?.child('word-font') ?? null;
		let name = base.name;
		let abbreviation = base.abbreviation;
		let nameHere = false;
		const limit = Math.min(measureIndex, part.measures.length - 1);
		for (let m = 0; m <= limit; m++) {
			const print = part.measures[m]?.print;
			if (!print) {
				continue;
			}
			const nameDisplay = print.child('part-name-display');
			if (nameDisplay) {
				name = this.labelSpansOf(null, nameDisplay, null, wordFont);
				if (m === measureIndex) {
					nameHere = true;
				}
			}
			const abbrevDisplay = print.child('part-abbreviation-display');
			if (abbrevDisplay) {
				abbreviation = this.labelSpansOf(null, abbrevDisplay, null, wordFont);
			}
		}
		return { name, abbreviation, nameHere };
	}

	/*
	 * A part's printed labels in effect at `measureIndex`, folding in any mid-score `<print>`
	 * `<part-name-display>` and `<part-abbreviation-display>` overrides up to that measure.
	 * `nameHere` is true when `measureIndex` itself declares `<part-name-display>` on its `<print>`.
	 */
	partLabelsAt(
		part: Part,
		measureIndex: number,
	): { name: string | null; abbreviation: string | null; nameHere: boolean } {
		const spans = this.partLabelSpansAt(part, measureIndex);
		return {
			name: spans.name ? spans.name.map((s) => s.text).join('') : null,
			abbreviation: spans.abbreviation
				? spans.abbreviation.map((s) => s.text).join('')
				: null,
			nameHere: spans.nameHere,
		};
	}

	/*
	 * Extra horizontal gap before `measureIndex` from `<print><measure-layout><measure-distance>`,
	 * in tenths (= px). The first part that specifies a positive distance wins; 0 when unset.
	 */
	measureDistanceOf(score: Score, measureIndex: number): number {
		for (const part of score.parts) {
			const text = part.measures[measureIndex]?.print
				?.child('measure-layout')
				?.child('measure-distance')
				?.text?.trim();
			const value = text ? Number(text) : Number.NaN;
			if (Number.isFinite(value) && value > 0) {
				return value;
			}
		}
		return 0;
	}

	/*
	 * The page, system and staff layout the document asks for (see DocumentLayout): its
	 * `<defaults>`, and the `<print>` layout each part leads a measure with.
	 */
	documentLayoutOf(score: Score): DocumentLayout {
		const prints = new Map<number, (LayoutBlock | null)[]>();
		score.parts.forEach((part, partIndex) => {
			part.measures.forEach((measure, m) => {
				const print = measure.print;
				if (!print) {
					return;
				}
				const row =
					prints.get(m) ??
					Array.from({ length: score.parts.length }, () => null);
				row[partIndex] = this.layoutBlockOf(
					print,
					print.newPage,
					this.blankPagesOf(print),
				);
				prints.set(m, row);
			});
		});
		return new DocumentLayout(
			this.layoutBlockOf(score.child('defaults'), false, 0),
			prints,
		);
	}

	/*
	 * Whether diagonal system dividers print between consecutive systems on a page
	 * (`<system-dividers>` in `<defaults><system-layout>` and `<print><system-layout>`).
	 * A `<print>` override affects only the system it starts; omitted sides fall back to
	 * `<defaults>`, and `print-object` defaults to `"yes"` when omitted on a divider element.
	 */
	systemDividersOf(score: Score): SystemDividersPlan {
		const read = (
			parent: MElement | null | undefined,
		): { left?: boolean; right?: boolean } | null => {
			const dividers = parent?.child('system-layout')?.child('system-dividers');
			if (!dividers) {
				return null;
			}
			const leftEl = dividers.child('left-divider');
			const rightEl = dividers.child('right-divider');
			return {
				left: leftEl ? leftEl.getAttribute('print-object') !== 'no' : undefined,
				right: rightEl
					? rightEl.getAttribute('print-object') !== 'no'
					: undefined,
			};
		};
		const defaults = read(score.child('defaults'));
		const defaultLeft = defaults?.left ?? false;
		const defaultRight = defaults?.right ?? false;
		const overrides = new Map<number, { left?: boolean; right?: boolean }>();
		for (const part of score.parts) {
			part.measures.forEach((measure, m) => {
				if (overrides.has(m)) {
					return;
				}
				const override = read(measure.print);
				if (override) {
					overrides.set(m, override);
				}
			});
		}
		return {
			forMeasure(measureIndex: number): SystemDividers {
				const override = overrides.get(measureIndex);
				return {
					left: override?.left ?? defaultLeft,
					right: override?.right ?? defaultRight,
				};
			},
		};
	}

	/*
	 * The engraving sizes and glyphs the document's `<defaults><appearance>` sets (see
	 * Appearance), tenths read as px. A size that is no positive number is left out.
	 */
	appearanceOf(score: Score): Appearance {
		const appearance = score.child('defaults')?.child('appearance');
		const sizes = (tag: string) => {
			const sizes = new Map<string, number>();
			for (const element of appearance?.childrenNamed(tag) ?? []) {
				const type = element.getAttribute('type')?.trim();
				const value = Number(element.text?.trim() || Number.NaN);
				if (type && Number.isFinite(value) && value > 0) {
					sizes.set(type, value);
				}
			}
			return sizes;
		};
		const glyphs = new Map<string, string>();
		for (const element of appearance?.childrenNamed('glyph') ?? []) {
			const type = element.getAttribute('type')?.trim();
			const name = element.text?.trim();
			if (type && name) {
				glyphs.set(type, name);
			}
		}
		return new Appearance(
			sizes('line-width'),
			sizes('distance'),
			glyphs,
			sizes('note-size'),
		);
	}

	// The layout children of a `<defaults>` or `<print>`, tenths read as px (see DocumentLayout).
	private layoutBlockOf(
		element: MElement | null,
		newPage: boolean,
		blankPages: number,
	): LayoutBlock {
		const number = (parent: MElement | null | undefined, tag: string) => {
			const text = parent?.child(tag)?.text?.trim();
			const value = text ? Number(text) : Number.NaN;
			return Number.isFinite(value) ? value : null;
		};
		const page = element?.child('page-layout');
		// Odd-page margins first (page one is odd), then margins for both, then untyped; even
		// pages take their own when there are any.
		const margins = page?.childrenNamed('page-margins') ?? [];
		const pageMargins =
			margins.find((m) => m.getAttribute('type') === 'odd') ??
			margins.find((m) => m.getAttribute('type') === 'both') ??
			margins.find((m) => m.getAttribute('type') === null) ??
			null;
		const evenMargins =
			margins.find((m) => m.getAttribute('type') === 'even') ?? null;
		const system = element?.child('system-layout');
		const systemMargins = system?.child('system-margins');
		const staffDistances = new Map<string, number>();
		for (const staff of element?.childrenNamed('staff-layout') ?? []) {
			const distance = number(staff, 'staff-distance');
			if (distance !== null) {
				staffDistances.set(staff.getAttribute('number') ?? ANY_STAFF, distance);
			}
		}
		const rawPageNumber = element?.getAttribute('page-number')?.trim() ?? '';
		const measureDistance = number(
			element?.child('measure-layout'),
			'measure-distance',
		);
		return {
			pageWidth: number(page, 'page-width'),
			pageHeight: number(page, 'page-height'),
			pageMargins: pageMargins ? this.pageMarginsOf(pageMargins) : null,
			evenPageMargins: evenMargins ? this.pageMarginsOf(evenMargins) : null,
			systemLeft: number(systemMargins, 'left-margin'),
			systemRight: number(systemMargins, 'right-margin'),
			systemDistance: number(system, 'system-distance'),
			topSystemDistance: number(system, 'top-system-distance'),
			staffDistances,
			measureDistance:
				measureDistance !== null && measureDistance > 0
					? measureDistance
					: null,
			newPage,
			blankPages,
			pageNumber: rawPageNumber || null,
		};
	}

	// A `<print blank-page>`, a count of whole pages; a malformed one is none. mdom keeps it raw.
	private blankPagesOf(print: MElement): number {
		const count = Number(print.getAttribute('blank-page'));
		return Number.isInteger(count) && count > 0 ? count : 0;
	}

	private pageMarginsOf(margins: MElement): PageMargins {
		const side = (tag: string) => Number(margins.child(tag)?.text) || 0;
		return {
			left: side('left-margin'),
			right: side('right-margin'),
			top: side('top-margin'),
			bottom: side('bottom-margin'),
		};
	}

	/*
	 * The heading printed above the first system: a centered title and subtitles, the
	 * lyricist's lines at the left, the composer's at the right, and any page-one
	 * `<credit-image>` graphics. Null when the score names none of them.
	 *
	 * The page-one `<credit>`s win when there are any: they are what the editor printed,
	 * opus numbers and arranger lines included, while `<work>` and `<identification>` are
	 * catalog data. A credit lands by its `<credit-type>` when it has one, else by the side
	 * its text hangs from (halign, then justify, then default-x against the page width).
	 * A `rights` credit becomes the footer; other footers are dropped: page numbers by type, a
	 * bare number by its text, and anything in the page's lower half by its default-y. The topmost centered line is the
	 * title, the rest of the centered lines its subtitles. mdom has no getters for credits,
	 * so they are read off the elements.
	 */
	headerOf(score: Score): ScoreHeader | null {
		const { header } = this.readHeader(score);
		return header;
	}

	/** Per-line `<credit-words>` styling and document coordinates for `score`'s header, or null. */
	headerStylesOf(score: Score): ScoreHeaderStyles | null {
		return this.readHeader(score).styles;
	}

	private readHeader(score: Score): {
		header: ScoreHeader | null;
		styles: ScoreHeaderStyles | null;
	} {
		const credit = this.creditHeader(score);
		const header = credit?.header ?? this.catalogHeader(score);
		if (header.footer.length === 0) {
			header.footer = this.identificationRights(score);
		}
		const empty =
			!header.title &&
			header.subtitles.length === 0 &&
			header.left.length === 0 &&
			header.right.length === 0 &&
			header.symbols.length === 0 &&
			(header.images?.length ?? 0) === 0 &&
			header.footer.length === 0;
		return empty
			? { header: null, styles: null }
			: { header, styles: credit?.styles ?? null };
	}

	private creditHeader(score: Score): {
		header: ScoreHeader;
		styles: ScoreHeaderStyles | null;
	} | null {
		const wordFont = score.child('defaults')?.child('word-font') ?? null;
		const layout = score
			.childrenNamed('defaults')[0]
			?.childrenNamed('page-layout')[0];
		const pageWidth = Number(layout?.childrenNamed('page-width')[0]?.text);
		const pageHeight = Number(layout?.childrenNamed('page-height')[0]?.text);
		const styleOfWord = (el: MElement): CreditStyle | null => {
			const rawX = el.getAttribute('default-x');
			const rawY = el.getAttribute('default-y');
			const x = rawX !== null ? Number(rawX) : Number.NaN;
			const y = rawY !== null ? Number(rawY) : Number.NaN;
			const rawSize = Number(el.getAttribute('font-size'));
			const fontSize =
				Number.isFinite(rawSize) && rawSize > 0
					? Math.max(4, Math.min(144, rawSize))
					: undefined;
			const rawWeight = el.getAttribute('font-weight');
			let explicitBold: boolean | undefined;
			if (rawWeight === 'bold') {
				explicitBold = true;
			} else if (rawWeight === 'normal') {
				explicitBold = false;
			}
			const format = this.optionalFormatOf(el, wordFont);
			const docX = Number.isFinite(x) ? x : null;
			const docY = Number.isFinite(y) ? y : null;
			return format ||
				fontSize !== undefined ||
				explicitBold !== undefined ||
				docX !== null ||
				docY !== null
				? {
						...(format ? { format } : {}),
						...(fontSize !== undefined ? { fontSize } : {}),
						...(explicitBold !== undefined ? { explicitBold } : {}),
						...(docX !== null ? { defaultX: docX } : {}),
						...(docY !== null ? { defaultY: docY } : {}),
					}
				: null;
		};
		const credits = score
			.childrenNamed('credit')
			.filter((credit) => (credit.getAttribute('page') ?? '1') === '1')
			.map((credit) => {
				const words = credit
					.childrenNamed('credit-words')
					.filter((el) => isPrinted(el));
				const first = words[0];
				const symbols = credit
					.childrenNamed('credit-symbol')
					.filter((el) => isPrinted(el))
					.map((symbol) => smuflGlyph(symbol.text?.trim() ?? '') || undefined)
					.filter((glyph): glyph is string => glyph !== undefined);
				const images: CreditImage[] = credit
					.childrenNamed('credit-image')
					.filter((el) => isPrinted(el))
					.flatMap((el) => {
						const source = el.getAttribute('source')?.trim() ?? '';
						if (!source) {
							return [];
						}
						const rawWidth = this.tenthsOf(el, 'width');
						const rawHeight = this.tenthsOf(el, 'height');
						const rawHalign = el.getAttribute('halign');
						const rawValign = el.getAttribute('valign');
						const rawDefX = this.tenthsOf(el, 'default-x');
						const rawDefY = this.tenthsOf(el, 'default-y');
						const rawRelX = this.tenthsOf(el, 'relative-x') ?? 0;
						const rawRelY = this.tenthsOf(el, 'relative-y') ?? 0;
						const defaultX = rawDefX !== null ? rawDefX + rawRelX : undefined;
						const defaultY = rawDefY !== null ? rawDefY + rawRelY : undefined;
						return [
							{
								source,
								type: el.getAttribute('type')?.trim() || null,
								width: rawWidth !== null && rawWidth > 0 ? rawWidth : null,
								height: rawHeight !== null && rawHeight > 0 ? rawHeight : null,
								side: this.creditSide(el, pageWidth),
								halign:
									rawHalign === 'left' ||
									rawHalign === 'center' ||
									rawHalign === 'right'
										? rawHalign
										: null,
								valign:
									rawValign === 'top' ||
									rawValign === 'middle' ||
									rawValign === 'bottom'
										? rawValign
										: null,
								...(defaultX !== undefined ? { defaultX } : {}),
								...(defaultY !== undefined ? { defaultY } : {}),
							},
						];
					});
				const rawFirstY =
					first?.getAttribute('default-y') ??
					credit.childrenNamed('credit-image')[0]?.getAttribute('default-y') ??
					null;
				const y = rawFirstY !== null ? Number(rawFirstY) : Number.NaN;
				const docY = Number.isFinite(y) ? y : null;
				// Track the `<credit-words>` element that starts each output line so sibling
				// runs with different font-size/color inside one `<credit>` keep their own style.
				const styledLines: { text: string; style: CreditStyle | null }[] = [];
				let currentText = '';
				let currentStyle: CreditStyle | null = null;
				const flushLine = () => {
					const trimmed = currentText.trim();
					if (trimmed && !/^\d+$/.test(trimmed)) {
						styledLines.push({ text: trimmed, style: currentStyle });
					}
					currentText = '';
					currentStyle = null;
				};
				for (const run of words) {
					const runStyle = styleOfWord(run);
					const raw = run.text?.trim() ? run.text : '\n';
					const parts = raw.split('\n');
					parts.forEach((part, idx) => {
						if (idx > 0) {
							flushLine();
						}
						if (currentText.trim() === '' && part.trim() !== '') {
							if (idx > 0 && runStyle?.defaultY !== undefined) {
								const { defaultY: _, ...rest } = runStyle;
								currentStyle = Object.keys(rest).length > 0 ? rest : null;
							} else {
								currentStyle = runStyle;
							}
						}
						currentText += part;
					});
				}
				flushLine();
				return {
					type: credit.childrenNamed('credit-type')[0]?.text?.trim() ?? null,
					lines: styledLines.map((item) => item.text),
					lineStyles: styledLines.map((item) => item.style),
					symbols,
					images,
					side: this.creditSide(first, pageWidth),
					y: docY,
				};
			});
		const footerCredits = credits.filter((credit) => credit.type === 'rights');
		const footer = footerCredits.flatMap((credit) => credit.lines);
		const footerStyles = footerCredits.flatMap((credit) => credit.lineStyles);
		const placed = credits.filter(
			(credit) =>
				credit.type !== 'rights' &&
				(credit.lines.length > 0 ||
					credit.symbols.length > 0 ||
					credit.images.length > 0) &&
				(CREDIT_ROLES.has(credit.type ?? '') ||
					!(
						credit.y !== null &&
						Number.isFinite(pageHeight) &&
						credit.y < pageHeight / 2
					)),
		);
		// MusicXML's y runs up the page, so the highest default-y prints first. Sorted only when
		// every credit is placed; otherwise document order is the only order there is.
		if (placed.every((credit) => credit.y !== null)) {
			placed.sort((a, b) => (b.y ?? 0) - (a.y ?? 0));
		}
		const header: ScoreHeader = {
			title: null,
			subtitles: [],
			left: [],
			right: [],
			symbols: [],
			footer,
		};
		const creditImages: CreditImage[] = [];
		let titleStyle: CreditStyle | null = null;
		const subtitleStyles: (CreditStyle | null)[] = [];
		const leftStyles: (CreditStyle | null)[] = [];
		const rightStyles: (CreditStyle | null)[] = [];
		const centered: { text: string; style: CreditStyle | null }[] = [];
		for (const credit of placed) {
			header.symbols.push(...credit.symbols);
			creditImages.push(...credit.images);
			const role = CREDIT_ROLES.get(credit.type ?? '') ?? null;
			if (credit.type !== null && !role) {
				continue;
			}
			switch (role ?? credit.side) {
				case 'title':
					if (header.title === null && credit.lines[0] !== undefined) {
						header.title = credit.lines[0];
						titleStyle = credit.lineStyles[0] ?? null;
					}
					credit.lines.slice(1).forEach((line, idx) => {
						header.subtitles.push(line);
						subtitleStyles.push(credit.lineStyles[idx + 1] ?? null);
					});
					break;
				case 'subtitle':
					credit.lines.forEach((line, idx) => {
						header.subtitles.push(line);
						subtitleStyles.push(credit.lineStyles[idx] ?? null);
					});
					break;
				case 'center':
					credit.lines.forEach((line, idx) => {
						centered.push({
							text: line,
							style: credit.lineStyles[idx] ?? null,
						});
					});
					break;
				case 'left':
					credit.lines.forEach((line, idx) => {
						header.left.push(line);
						leftStyles.push(credit.lineStyles[idx] ?? null);
					});
					break;
				case 'right':
					credit.lines.forEach((line, idx) => {
						header.right.push(line);
						rightStyles.push(credit.lineStyles[idx] ?? null);
					});
					break;
			}
		}
		if (header.title === null && centered.length > 0) {
			const first = centered.shift();
			header.title = first?.text ?? null;
			titleStyle = first?.style ?? null;
		}
		header.subtitles.unshift(...centered.map((item) => item.text));
		subtitleStyles.unshift(...centered.map((item) => item.style));
		if (creditImages.length > 0) {
			header.images = creditImages;
		}
		const hasStyle =
			titleStyle !== null ||
			subtitleStyles.some((s) => s !== null) ||
			leftStyles.some((s) => s !== null) ||
			rightStyles.some((s) => s !== null) ||
			footerStyles.some((s) => s !== null) ||
			(Number.isFinite(pageHeight) &&
				(header.images?.some((img) => img.defaultY !== undefined) ?? false));
		const styles: ScoreHeaderStyles | null = hasStyle
			? {
					title: titleStyle,
					subtitles: subtitleStyles,
					left: leftStyles,
					right: rightStyles,
					footer: footerStyles,
					...(Number.isFinite(pageHeight) ? { pageHeight } : {}),
				}
			: null;
		return placed.length > 0 || footer.length > 0 ? { header, styles } : null;
	}

	private creditSide(
		words: MElement | undefined,
		pageWidth: number,
	): 'left' | 'center' | 'right' {
		const align =
			words?.getAttribute('halign') ?? words?.getAttribute('justify') ?? null;
		if (align === 'left' || align === 'center' || align === 'right') {
			return align;
		}
		const x = Number(words?.getAttribute('default-x'));
		if (!Number.isFinite(x) || !Number.isFinite(pageWidth)) {
			return 'left';
		}
		if (x < pageWidth / 3) {
			return 'left';
		}
		return x > (2 * pageWidth) / 3 ? 'right' : 'center';
	}

	/* The header the catalog fields give, for a score with no credits. */
	private catalogHeader(score: Score): ScoreHeader {
		const creators = score
			.childrenNamed('identification')
			.flatMap((identification) => identification.childrenNamed('creator'))
			.flatMap((creator) => {
				const role = CREDIT_ROLES.get(creator.getAttribute('type') ?? '');
				const side = role === 'left' ? 'left' : 'right';
				return (creator.text ?? '')
					.split('\n')
					.map((line) => line.trim())
					.filter(Boolean)
					.map((text) => ({ text, role: side }));
			});
		// A movement of a larger work prints under the work's title; either alone is the title.
		const work =
			score
				.childrenNamed('work')[0]
				?.childrenNamed('work-title')[0]
				?.text?.trim() || null;
		const movementTitle =
			score.childrenNamed('movement-title')[0]?.text?.trim() || null;
		const movementNumber =
			score.childrenNamed('movement-number')[0]?.text?.trim() || null;
		// A numeral or digits read as an ordinal ("2. Andante"); anything else ("No. 3") as a prefix.
		let movement = movementTitle ?? movementNumber;
		if (movementTitle && movementNumber) {
			const dot = /^[\dIVXLC]+$/i.test(movementNumber) ? '.' : '';
			movement = `${movementNumber}${dot} ${movementTitle}`;
		}
		const workNumber =
			score
				.childrenNamed('work')[0]
				?.childrenNamed('work-number')[0]
				?.text?.trim() || null;
		const title = work ?? movement;
		const subtitles = [
			...(work && workNumber ? [workNumber] : []),
			...(work && movement && movementTitle !== work ? [movement] : []),
		];
		return {
			title,
			subtitles,
			left: creators.filter((c) => c.role === 'left').map((c) => c.text),
			right: creators.filter((c) => c.role === 'right').map((c) => c.text),
			symbols: [],
			footer: [],
		};
	}

	/* The <identification><rights> lines, the copyright a score without a rights credit prints. */
	private identificationRights(score: Score): string[] {
		return score
			.childrenNamed('identification')
			.flatMap((identification) => identification.childrenNamed('rights'))
			.flatMap((rights) => (rights.text ?? '').split('\n'))
			.map((line) => line.trim())
			.filter(Boolean);
	}

	/*
	 * One printed name: the <*-display> element's text runs when there is one (it overrides the
	 * plain name, so it carries the formatting a score wants), else the plain element's text,
	 * else `fallback`. Null when the winning element says print-object="no" or has no text.
	 * <accidental-text> runs print as their Unicode sign.
	 */
	private labelSpansOf(
		plain: MElement | null,
		display: MElement | null,
		fallback: string | null,
		wordFont: MElement | null,
	): readonly LabelSpan[] | null {
		const source = display ?? plain;
		if (source?.getAttribute('print-object') === 'no') {
			return null;
		}
		if (display) {
			const spans: LabelSpan[] = [];
			for (const run of display.children) {
				if (!(run instanceof MElement)) {
					continue;
				}
				let text = '';
				if (run.tag === 'accidental-text') {
					text = own(ACCIDENTAL_TEXT, run.text?.trim() ?? '') ?? '';
				} else if (run.tag === 'display-text') {
					text = (run.text ?? '').replace(/\r\n?/g, '\n');
				}
				if (text.length > 0) {
					spans.push({
						text,
						format: this.optionalFormatOf(run, wordFont),
					});
				}
			}
			if (
				spans
					.map((s) => s.text)
					.join('')
					.trim().length > 0
			) {
				return spans;
			}
		}
		if (plain?.getAttribute('xml:space') === 'preserve') {
			const preserved = (plain.text ?? '').replace(/\r\n?/g, '\n');
			if (preserved.trim()) {
				return [
					{
						text: preserved,
						format: this.optionalFormatOf(plain, wordFont),
					},
				];
			}
		}
		const plainText =
			plain?.text?.replace(/\r\n?/g, '\n').trim() ||
			fallback?.replace(/\r\n?/g, '\n') ||
			null;
		if (!plainText) {
			return null;
		}
		return [
			{
				text: plainText,
				format: plain ? this.optionalFormatOf(plain, wordFont) : null,
			},
		];
	}

	/*
	 * The repeat and volta (ending) structure a document's `<barline>`s describe, resolved
	 * for every measure in one document-order pass. The renderer (repeat dots, volta
	 * brackets) and the playback sequence (jump expansion) must agree about where a repeat
	 * block or an ending begins and ends, so the resolution lives here.
	 *
	 * An ending spans measures and MusicXML only marks its edges, so the middle of a run is
	 * only knowable in document order. Two encodings appear in the wild and both resolve
	 * here: the standard one marks `start` on the run's first measure and `stop` on its
	 * last, while some exporters restate `start`/`stop` on every measure of the run. A
	 * `stop` the next measure immediately reopens with the same number is that restatement:
	 * one bracket over the whole run and one ending for playback, not a pile of adjacent
	 * one-measure endings.
	 */
	measureRepeats(measures: readonly Measure[]): MeasureRepeat[] {
		const read = measures.map((measure) => this.readBarlines(measure));
		const out: MeasureRepeat[] = [];
		let open: string | null = null;
		let text: string | null = null;
		let system: EndingSystem | null = null;
		let hidden = false;
		for (const [i, r] of read.entries()) {
			if (r.started !== null) {
				text = r.startText;
				system = r.startSystem;
				hidden = r.startHidden;
			}
			// A measure with no `start` of its own inherits the run already open over it.
			const number: string | null = r.started ?? open;
			const first = number !== null && open === null;
			const restated: boolean =
				r.closed === 'stop' &&
				!r.repeatEnd &&
				number !== null &&
				number.trim() !== '' &&
				read[i + 1]?.started === number;
			const last: boolean = r.closed !== null && !restated;
			open = number === null || last ? null : number;
			out.push({
				repeatBegin: r.repeatBegin,
				repeatEnd: r.repeatEnd,
				repeatTimes: r.repeatTimes,
				repeatAfterJump: r.repeatAfterJump,
				geometry: r.geometry,
				ending:
					number === null
						? null
						: {
								number,
								text,
								system,
								first,
								last,
								hidden,
								// An ending closes with a down hook only when something jumps back from it, or
								// when the piece stops there. `discontinue` asks for an open bracket outright;
								// otherwise the backward repeat is the signal: a final ending runs on into
								// the music, so its bracket stays open even though exporters routinely still
								// write `type="stop"` on it. At the last measure there's nothing to run into.
								open:
									last &&
									(r.closed === 'discontinue' ||
										(!r.repeatEnd && i < read.length - 1)),
							},
			});
		}
		return out;
	}

	/* The repeat/volta jumps for every measure, mapped from the shared repeat structure
	 * (measureRepeats, which the renderer reads too). An ending supersedes a co-located backward
	 * repeat: the iterator drives the back-jump off the ending instead. */
	measureJumps(measures: readonly Measure[]): Jump[][] {
		const repeats = this.measureRepeats(measures);
		let runHasRepeatEnd = false;
		return repeats.map(
			({ repeatBegin, repeatEnd, repeatTimes, repeatAfterJump, ending }, i) => {
				if (ending?.first) {
					runHasRepeatEnd = false;
					for (let j = i; j < repeats.length; j++) {
						const row = repeats[j];
						if (!row?.ending) {
							break;
						}
						if (row.repeatEnd) {
							runHasRepeatEnd = true;
						}
						if (row.ending.last) {
							break;
						}
					}
				} else if (!ending) {
					runHasRepeatEnd = false;
				}
				const jumps: Jump[] = [];
				const measure = measures[i];
				if (measure) {
					jumps.push(...this.navigationJumps(measure));
				}
				const impliedForwardRepeat =
					measure?.sounds.some((sound) => sound.forwardRepeat) ?? false;
				if (repeatBegin || impliedForwardRepeat) {
					jumps.push({ type: 'repeatstart' });
				}
				if (ending) {
					jumps.push({
						type: 'repeatending',
						times: runHasRepeatEnd ? this.endingPasses(ending.number) : 0,
						last: ending.last,
						number: this.endingFirstPass(ending.number),
						...(repeatEnd && repeatAfterJump ? { afterJump: true } : {}),
					});
				} else if (repeatEnd) {
					jumps.push({
						type: 'repeatend',
						times: Math.max(0, (repeatTimes ?? 2) - 1),
						...(repeatAfterJump ? { afterJump: true } : {}),
					});
				}
				return jumps;
			},
		);
	}

	/* The `<sound>` navigation attributes of a measure: landmarks (`segno`, `coda`), the jumps
	 * (`dacapo`, `dalsegno`, `tocoda`) and `fine`, with any `time-only` pass filters and numeric
	 * `fine` final-note durations. Words like "D.C. al Fine" are not read: the attributes are
	 * what drive playback, and exporters that write the words write these too. */
	private navigationJumps(measure: Measure): Jump[] {
		const jumps: Jump[] = [];
		for (const sound of measure.sounds) {
			const passes = sound.passes;
			const passOpt = passes && passes.length > 0 ? { passes } : {};
			const segno = sound.getAttribute('segno');
			if (segno !== null) {
				jumps.push({ type: 'segno', id: segno });
			}
			const coda = sound.getAttribute('coda');
			if (coda !== null) {
				jumps.push({ type: 'coda', id: coda });
			}
			const fine = sound.getAttribute('fine');
			if (fine !== null && fine !== 'no') {
				const numeric = Number(fine);
				if (Number.isFinite(numeric) && numeric > 0) {
					const divisions = sound.divisions ?? (this.divisionsAt(measure) || 1);
					const durationBeats = numeric / divisions;
					const beat =
						sound.playbackBeat !== null
							? this.soundPlaybackBeatOf(sound)
							: undefined;
					jumps.push({
						type: 'fine',
						...passOpt,
						durationBeats,
						...(beat !== undefined ? { beat } : {}),
					});
				} else {
					jumps.push({ type: 'fine', ...passOpt });
				}
			}
			const tocoda = sound.getAttribute('tocoda');
			if (tocoda !== null) {
				jumps.push({ type: 'tocoda', id: tocoda, ...passOpt });
			}
			if (sound.getAttribute('dacapo') === 'yes') {
				jumps.push({ type: 'dacapo', ...passOpt });
			}
			const dalsegno = sound.getAttribute('dalsegno');
			if (dalsegno !== null) {
				jumps.push({ type: 'dalsegno', id: dalsegno, ...passOpt });
			}
		}
		return jumps;
	}

	/** How many passes an ending covers, from its `<ending number>` ("1", "1,2", "1-3"). */
	private endingPasses(numberAttr: string | null): number {
		if (!numberAttr) {
			return 1;
		}
		let total = 0;
		for (const part of numberAttr.split(',')) {
			const range = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
			if (range) {
				total += Math.max(1, Number(range[2]) - Number(range[1]) + 1);
			} else if (part.trim()) {
				total += 1;
			}
		}
		return Math.max(1, total);
	}
	/** The FIRST pass an ending covers ("1" -> 1, "2,3" -> 2, "3-4" -> 3). Playback compares
	 * this across adjacent runs: a number that doesn't climb means the volta group restarted,
	 * i.e. the new run belongs to an enclosing repeat block. Defaults to 1 for a malformed or
	 * absent attribute, which reads as a restart and so errs toward splitting rather than
	 * merging two unrelated groups. */
	private endingFirstPass(numberAttr: string | null): number {
		return Number(numberAttr?.split(/[,-]/)[0]?.trim()) || 1;
	}
	/**
	 * One side of a metric modulation, as the drawing side wants it. Beams are counted rather
	 * than tracked as a run: a 'begin'/'continue' marker means that beam level carries on to the
	 * NEXT note, so counting them gives the beams to draw in the gap, while an 'end'/'backward
	 * hook' marker only says this note is beamed at all.
	 */
	private modulationNotesOf(notes: MetronomeNote[]): ModulationNote[] {
		return notes.map((note) => ({
			type: note.type,
			dots: note.dots,
			beamed: note.beams.length > 0,
			tiesToNext:
				note.child('metronome-tied')?.getAttribute('type') === 'start',
			beamsToNext: note.beams.filter(
				(beam) => beam === 'begin' || beam === 'continue',
			).length,
			tuplet: note.tuplet
				? { actual: note.tuplet.actual, type: note.tuplet.type }
				: null,
		}));
	}

	/**
	 * A `<direction>`'s placement attribute. MusicXML leaves it optional and the default is
	 * renderer's choice, so each caller names the fallback it wants: 'above' keeps an unmarked
	 * directive where it has always drawn, and the ones that engrave BELOW by convention
	 * (dynamics, wedges) say so.
	 */
	private placementOf(direction: Direction, fallback: Placement): Placement {
		return direction.placement ?? fallback;
	}

	/* One <direction-type> child as a {@link Pictogram}, or null when it is none of
	 * the three (words, dynamics and the rest have their own readers). */
	private pictogramElementOf(element: MElement): Pictogram | null {
		if (element.tag === 'percussion') {
			const pictogram = element.children.find((c) => c instanceof MElement);
			return pictogram ? this.pictogramOf(pictogram) : null;
		}
		if (element.tag === 'accordion-registration') {
			const middle = element.child('accordion-middle');
			return {
				kind: 'accordion',
				high: element.child('accordion-high') !== null,
				middle: middle ? Math.min(3, Number(middle.text) || 1) : 0,
				low: element.child('accordion-low') !== null,
			};
		}
		if (element.tag === 'scordatura') {
			const strings = element
				.childrenNamed('accord')
				.map((accord) => {
					const step = accord.child('tuning-step')?.text?.trim();
					if (!step) {
						return null;
					}
					const alter = Math.round(
						Number(accord.child('tuning-alter')?.text ?? 0) || 0,
					);
					const sign = (alter < 0 ? '♭' : '♯').repeat(Math.abs(alter));
					return `${accord.getAttribute('string') ?? '?'} = ${step}${sign}`;
				})
				.filter((text) => text !== null);
			return strings.length > 0
				? { kind: 'text', text: `Scordatura: ${strings.join(', ')}` }
				: null;
		}
		return null;
	}

	/* One <percussion> child as its glyph, or as its words when SMuFL has no glyph for it. */
	private pictogramOf(element: MElement): Pictogram | null {
		const value = element.text?.trim() ?? '';
		const tip = TIP_INDEX[element.getAttribute('tip') ?? ''] ?? 0;
		let glyph: string | undefined;
		const named = smuflGlyph(element.getAttribute('smufl'));
		if (named) {
			return { kind: 'glyph', glyph: named };
		}
		if (element.tag === 'timpani') {
			glyph = TIMPANI_GLYPH;
		} else if (element.tag === 'beater') {
			const beater = BEATER_GLYPHS[value];
			glyph = Array.isArray(beater) ? (beater[tip] ?? beater[0]) : beater;
		} else if (element.tag === 'stick') {
			const type = element.child('stick-type')?.text?.trim() ?? '';
			const material = element.child('stick-material')?.text?.trim() ?? '';
			const sticks = STICK_GLYPHS[type]?.[material];
			glyph = sticks?.[tip] ?? sticks?.[0];
			if (!glyph) {
				const text = `${material} ${type}`.trim();
				return text ? { kind: 'text', text } : null;
			}
			const enclosures = [
				element.getAttribute('parentheses') === 'yes' ? '\uE7E9' : '',
				element.getAttribute('dashed-circle') === 'yes' ? '\uE7EA' : '',
			].filter(Boolean);
			if (enclosures.length && sticks?.[0]) {
				return {
					kind: 'glyph',
					glyph,
					enclosure: {
						glyphs: enclosures,
						head: sticks[0],
						tip: sticks[tip] ? tip : 0,
					},
				};
			}
		} else {
			glyph = PERCUSSION_GLYPHS[element.tag]?.[value];
		}
		if (glyph) {
			return { kind: 'glyph', glyph };
		}
		return value ? { kind: 'text', text: value } : null;
	}

	/* A supplied measure box, in tenths read as px, when finite and positive. */
	measureWidthOf(measure: Measure): number | null {
		const raw = measure.getAttribute('width');
		const width = Number(raw);
		return raw !== null && Number.isFinite(width) && width > 0 ? width : null;
	}

	/*
	 * Where the document puts a mark, from MusicXML's position attributes: `y` its default-y,
	 * the text baseline in px above the staff's top line (null when unset), `dx` and `dy` its
	 * relative-x and relative-y, px right and up of wherever it lands (0 when unset). Tenths
	 * are read as px, as {@link documentLayoutOf} does. Null for an element setting none of
	 * the four. `side` is the side a default-y puts the mark on when its direction (`host`)
	 * names no placement: at or above the top line is above, under the bottom line below,
	 * and null in between or with a placement given, which then stands.
	 * `x` is default-x, in px from the measure start.
	 */

	positionOf(
		element: MElement,
		host: { placement: Placement | null } | null = null,
	): DocumentPosition | null {
		const read = (name: string) => {
			const value = element.getAttribute(name);
			const number = Number(value);
			return value !== null && Number.isFinite(number) ? number : null;
		};
		const x = read('default-x');
		const y = read('default-y');
		const dx = read('relative-x');
		const dy = read('relative-y');
		if (x === null && y === null && dx === null && dy === null) {
			return null;
		}
		let side: Placement | null = null;
		if (y !== null && host !== null && host.placement === null) {
			if (y >= 0) {
				side = 'above';
			} else if (y < -STAFF_LINES_SPAN) {
				side = 'below';
			}
		}
		return { x, y, dx: dx ?? 0, dy: dy ?? 0, side };
	}

	/* The score's `<defaults><word-font>`, read once per score. */
	private wordFontOf(measure: Measure): MElement | null {
		const score = measure.part.score;
		if (!this.wordFonts.has(score)) {
			this.wordFonts.set(
				score,
				score.child('defaults')?.child('word-font') ?? null,
			);
		}
		return this.wordFonts.get(score) ?? null;
	}

	/*
	 * A text element's formatting attributes. `fallback` supplies the face, style and weight
	 * the element leaves out (the word-font, for words). A size is read against `sizeBase`'s
	 * font-size, the document's default text size, so vexml keeps its own text sizes and a
	 * size the document raises or lowers scales them by the same ratio.
	 */
	private optionalFormatOf(
		element: MElement,
		sizeBase: MElement | null,
		colorFallback: MElement | null = null,
	): TextFormat | null {
		const format = this.formatOf(element, null, sizeBase, colorFallback);
		if (
			format.family !== null ||
			format.italic !== null ||
			format.bold !== null ||
			format.scale !== 1 ||
			format.enclosure !== null ||
			format.underline > 0 ||
			(format.overline ?? 0) > 0 ||
			(format.lineThrough ?? 0) > 0 ||
			format.letterSpacing !== undefined ||
			format.lineHeight !== undefined ||
			format.dir !== undefined ||
			format.color !== undefined
		) {
			return format;
		}
		return null;
	}

	private formatOf(
		element: MElement,
		fallback: MElement | null,
		sizeBase: MElement | null,
		colorFallback: MElement | null = null,
	): TextFormat {
		const attr = (name: string) =>
			element.getAttribute(name) ?? fallback?.getAttribute(name) ?? null;
		const style = attr('font-style');
		const weight = attr('font-weight');
		const enclosure = element.getAttribute('enclosure');
		const align =
			element.getAttribute('halign') ?? element.getAttribute('justify');
		const valign = element.getAttribute('valign');
		const underline = Number(element.getAttribute('underline') ?? 0);
		const overline = Number(element.getAttribute('overline') ?? 0);
		const lineThrough = Number(element.getAttribute('line-through') ?? 0);
		const rawSpacing = element.getAttribute('letter-spacing');
		const letterSpacing =
			rawSpacing && rawSpacing !== 'normal' ? Number(rawSpacing) : Number.NaN;
		const rawLineHeight = element.getAttribute('line-height');
		const lineHeightPct =
			rawLineHeight && rawLineHeight !== 'normal'
				? Number(rawLineHeight)
				: Number.NaN;
		const dir = element.getAttribute('dir');
		const rotation = Number(element.getAttribute('rotation') ?? 0);
		const color = colorOf(element) ?? colorOf(colorFallback);
		const clampedOverline = Number.isInteger(overline)
			? Math.min(Math.max(overline, 0), MAX_UNDERLINES)
			: 0;
		const clampedLineThrough = Number.isInteger(lineThrough)
			? Math.min(Math.max(lineThrough, 0), MAX_UNDERLINES)
			: 0;
		return {
			valign:
				valign === 'top' ||
				valign === 'middle' ||
				valign === 'bottom' ||
				valign === 'baseline'
					? valign
					: null,
			family: attr('font-family'),
			italic: style === null ? null : style === 'italic',
			bold: weight === null ? null : weight === 'bold',
			scale: fontScaleOf(
				element.getAttribute('font-size'),
				sizeBase?.getAttribute('font-size') ?? null,
			),
			enclosure:
				enclosure === 'none' || isEnclosureShape(enclosure) ? enclosure : null,
			underline: Number.isInteger(underline)
				? Math.min(Math.max(underline, 0), MAX_UNDERLINES)
				: 0,
			...(clampedOverline > 0 ? { overline: clampedOverline } : {}),
			...(clampedLineThrough > 0 ? { lineThrough: clampedLineThrough } : {}),
			...(Number.isFinite(letterSpacing) && letterSpacing !== 0
				? { letterSpacing }
				: {}),
			...(Number.isFinite(lineHeightPct) && lineHeightPct > 0
				? { lineHeight: lineHeightPct / 100 }
				: {}),
			...(dir === 'ltr' || dir === 'rtl' || dir === 'lro' || dir === 'rlo'
				? { dir }
				: {}),
			rotation: Number.isFinite(rotation)
				? Math.min(Math.max(rotation, -180), 180)
				: 0,
			align:
				align === 'left' || align === 'center' || align === 'right'
					? align
					: null,
			...(color ? { color } : {}),
		};
	}

	/*
	 * Swap the ASCII accidentals a <kind text="…"> suffix carries for an extension (e.g.
	 * "7(b9#11)") for the real Unicode signs ("7(♭9♯11)"), so they match the root's ♭/♯
	 * and pick up drawHarmony's smaller accidental sizing. An accidental in an extension
	 * always sits before its scale-degree number, so the digit lookahead avoids touching
	 * any letter that just happens to be a "b" (none of the suffix words use one, but the
	 * lookahead keeps it unambiguous).
	 */
	private harmonyExtensionSigns(kind: string): string {
		return kind.replace(/b(?=\d)/g, '♭').replace(/#(?=\d)/g, '♯');
	}

	/*
	 * A <harmony>'s printed chord symbol, e.g. "G7", "C", "F♯m": the <root-step> plus
	 * any <root-alter> sign, then the <kind text="…"> suffix MusicXML carries for
	 * exactly this (a major triad's text is empty, so it prints the bare root), falling
	 * back to the kind's conventional suffix when the exporter omits the attribute, or to
	 * its symbol form ("CΔ7", "C-7", "Cø7") under <kind use-symbols="yes">, then the
	 * <degree>s ("add9", "♭5", "no3"), stacked when <kind stack-degrees="yes">. A <bass>
	 * (slash chord) appends its <bass-separator> ("/" when absent) and
	 * "<bass-step><bass-alter>", e.g. "E♭/B♭"; with no <bass>, an <inversion> names the
	 * chord tone in the bass instead, e.g. "C/E".
	 */
	private harmonySymbol(harmony: Harmony): HarmonySymbol {
		const chords = harmony.chords;
		if (chords.length > 1) {
			const parts = chords.map((chord, idx) =>
				this.harmonyChordSymbol(harmony, chord, idx),
			);
			const first = parts[0] as HarmonySymbol;
			return {
				...first,
				text: parts.map((p) => p.text).join('/'),
				polychord: parts,
			};
		}
		return this.harmonyChordSymbol(harmony, chords[0] ?? null, 0);
	}

	private harmonyChordSymbol(
		harmony: Harmony,
		chord: Harmony['chords'][number] | null,
		chordIndex: number,
	): HarmonySymbol {
		const kindEl = harmony.childrenNamed('kind')[chordIndex] ?? null;
		const kindValue =
			chord?.kind?.value ?? harmony.kind?.value ?? kindEl?.text?.trim() ?? '';
		// MusicXML 4.0: kind="none" encodes the absence of harmony; any <root> carries no
		// musical meaning and must not print.
		if (kindValue === 'none') {
			const text = chord?.kind?.text ?? kindEl?.getAttribute('text') ?? 'N.C.';
			return {
				text,
				head: text,
				stack: [],
				tail: '',
				hang: false,
			};
		}
		const root = chord?.root ?? harmony.root;
		const step = root?.text ?? root?.step ?? '';
		const rootEl = harmony.childrenNamed('root')[chordIndex];
		const alter = this.harmonyAlter(rootEl?.child('root-alter'));
		const symbols = kindEl?.getAttribute('use-symbols') === 'yes';
		const kind = this.harmonyExtensionSigns(
			(symbols ? own(HARMONY_KIND_SYMBOLS, kindValue) : undefined) ??
				chord?.kind?.text ??
				(kindEl ? (own(HARMONY_KIND_SUFFIX, kindValue) ?? '') : ''),
		);
		const degrees =
			chordIndex === 0
				? this.degreeTexts(harmony)
				: (chord?.degrees ?? [])
						.filter((d) => d.printObject !== false)
						.map((d) => {
							const sign = this.alterSign(d.alter);
							let prefix = '';
							if (d.type === 'subtract') {
								prefix = 'no';
							} else if (d.type === 'add' && !sign) {
								prefix = 'add';
							}
							return `${prefix}${sign}${d.value}`;
						});
		const [open, close] = this.degreeBrackets(kindEl, degrees.length > 0);
		const stacked =
			degrees.length > 0 && kindEl?.getAttribute('stack-degrees') === 'yes';
		const inline = degrees.join(open ? ',' : '');
		let bass = '';
		if (chordIndex === 0) {
			bass = this.bassText(harmony);
		} else if (chord?.bass) {
			bass = `${chord.bass.separator ?? '/'}${chord.bass.text ?? chord.bass.step}${this.alterSign(chord.bass.alter)}`;
		}
		const head = step + alter + kind + open;
		const tail = close + bass;
		const rawValign = kindEl?.getAttribute('valign');
		const rawHalign = kindEl?.getAttribute('halign');
		const kindValign: 'top' | 'middle' | 'bottom' | 'baseline' | null =
			rawValign === 'top' ||
			rawValign === 'middle' ||
			rawValign === 'bottom' ||
			rawValign === 'baseline'
				? rawValign
				: null;
		const kindHalign: 'left' | 'center' | 'right' | null =
			rawHalign === 'left' || rawHalign === 'center' || rawHalign === 'right'
				? rawHalign
				: null;
		const kindPart =
			kind && (kindValign || kindHalign)
				? {
						root: step + alter,
						kind,
						rest: stacked ? open : open + inline + tail,
						halign: kindHalign,
						valign: kindValign,
					}
				: undefined;
		return {
			text: head + inline + tail,
			head: stacked ? head : head + inline + tail,
			stack: stacked ? degrees : [],
			tail: stacked ? tail : '',
			hang: false,
			...(kindPart ? { kindPart } : {}),
		};
	}

	private alterSign(alter: number | null | undefined): string {
		if (!alter || !Number.isFinite(alter)) {
			return '';
		}
		const count = Math.min(4, Math.max(0, Math.round(Math.abs(alter))));
		return alter > 0 ? '♯'.repeat(count) : '♭'.repeat(count);
	}

	/*
	 * A <harmony>'s Roman numeral analysis, or null for a chord symbol: a <numeral>, or the
	 * deprecated <function> that holds the numeral as written ("V", "ii", or a T/S/D
	 * function letter). A <numeral-root> prints its text attribute when there is one, else
	 * its degree as a Roman numeral, lowercase for a minor or diminished kind; its
	 * <numeral-alter> sign goes on the side its location names. The kind adds its quality
	 * (° + ø, M for a major seventh), or its text attribute when the exporter spells it,
	 * then the figures for the inversion stack after it: 6 or 6/4 for a triad, 7, 6/5, 4/3
	 * or 4/2 for a seventh, or the <inversion text>. A <numeral-key> names the key the
	 * numeral reads in ahead of it, "G: IV", uppercase for major and lowercase for minor.
	 * <degree>s follow inline, as on a chord symbol.
	 */
	private analysisSymbol(harmony: Harmony): HarmonySymbol | null {
		const numeral = harmony.child('numeral');
		const fn = harmony.child('function');
		if (!numeral && !fn) {
			return null;
		}
		const kindEl = harmony.child('kind');
		const kindValue = harmony.kind?.value ?? '';
		const quality = own(NUMERAL_QUALITY, kindValue);
		const tones = own(HARMONY_KIND_TONES, kindValue) ?? [];
		const seventh = tones.length === 3 && tones[2]?.[0] === 7;
		const kindText = kindEl?.getAttribute('text');
		const suffix =
			kindText ?? quality?.suffix ?? own(HARMONY_KIND_SUFFIX, kindValue) ?? '';
		const inversionEl = harmony.child('inversion');
		const inversion = Number(inversionEl?.text ?? 0);
		const figures =
			inversionEl?.getAttribute('text')?.split('') ??
			(seventh
				? (SEVENTH_FIGURES[inversion] ?? [])
				: (TRIAD_FIGURES[inversion] ?? []));
		// The kind's text already spells a root-position seventh ("V7"); only an inversion's
		// figures replace it.
		const stack = kindText && inversion === 0 ? [] : figures;
		const degrees = this.degreeTexts(harmony).join('');
		const head = `${this.numeralKeyText(numeral)}${this.numeralText(numeral, fn, quality?.lower ?? false)}${suffix}`;
		return {
			text: head + stack.join('') + degrees,
			head: stack.length > 0 ? head : head + degrees,
			stack: [...stack].reverse(),
			tail: stack.length > 0 ? degrees : '',
			hang: true,
		};
	}

	/*
	 * The numeral itself: a <function>'s text as written, else the <numeral-root> (its text
	 * attribute, or its degree in Roman numerals, lowercased for a minor quality) with its
	 * <numeral-alter> sign, left of it unless location="right", and none when the alteration
	 * has print-object="no" (the raised 6 or 7 a minor key's numeral implies).
	 */
	private numeralText(
		numeral: ReturnType<Harmony['child']>,
		fn: ReturnType<Harmony['child']>,
		lower: boolean,
	): string {
		const rootEl = numeral?.child('numeral-root');
		if (!rootEl) {
			return fn?.text?.trim() ?? '';
		}
		const degree = Number(rootEl.text ?? 0);
		const roman = ROMAN_NUMERALS[degree - 1] ?? '';
		const root =
			rootEl.getAttribute('text') ?? (lower ? roman.toLowerCase() : roman);
		const alterEl = numeral?.child('numeral-alter');
		if (!alterEl || alterEl.getAttribute('print-object') === 'no') {
			return root;
		}
		const semitones = Number(alterEl.text ?? 0);
		const sign = (semitones > 0 ? '♯' : '♭').repeat(Math.abs(semitones));
		return alterEl.getAttribute('location') === 'right'
			? root + sign
			: sign + root;
	}

	/*
	 * A <numeral-key>'s key name and colon ahead of the numeral, "G: " or "e: ", spelled
	 * from its <numeral-fifths> like a key signature's tonic, and lowercase for any minor
	 * <numeral-mode>. Nothing without one, or when it has print-object="no".
	 */
	private numeralKeyText(numeral: ReturnType<Harmony['child']>): string {
		const keyEl = numeral?.child('numeral-key');
		if (!keyEl || keyEl.getAttribute('print-object') === 'no') {
			return '';
		}
		const fifths = Number(keyEl.child('numeral-fifths')?.text ?? 0);
		const minor =
			keyEl.child('numeral-mode')?.text?.trim().endsWith('minor') ?? false;
		const tonic = minor
			? MINOR_TONICS[fifths + 7]?.toLowerCase()
			: MAJOR_TONICS[fifths + 7];
		return tonic ? `${tonic}: ` : '';
	}

	/*
	 * The brackets <kind parentheses-degrees> or bracket-degrees wraps a harmony's degrees
	 * in, comma-separating them; none when there are no degrees to wrap.
	 */
	private degreeBrackets(
		kindEl: ReturnType<Harmony['child']>,
		any: boolean,
	): [string, string] {
		if (any && kindEl?.getAttribute('parentheses-degrees') === 'yes') {
			return ['(', ')'];
		}
		if (any && kindEl?.getAttribute('bracket-degrees') === 'yes') {
			return ['[', ']'];
		}
		return ['', ''];
	}

	/*
	 * The <degree>s a harmony prints after its kind suffix, in order, each as its type ("add",
	 * "no", or nothing for an alteration, unless <degree-type text> says otherwise), its
	 * <degree-alter> sign (+/- when plus-minus="yes") and its <degree-value> (or that
	 * value's text), behind the <degree-value symbol> glyph when there is one ("Δ7"). A
	 * degree with print-object="no" is already spelled by the kind text, which is how most
	 * exporters write it, so it adds nothing. When a visible <frame> chord diagram is
	 * present, an unspelled subtracted degree adds nothing either: the diagram shows what is
	 * left out.
	 */
	private degreeTexts(harmony: Harmony): string[] {
		const hasFrame = Boolean(
			harmony.frame && harmony.getAttribute('print-frame') !== 'no',
		);
		return harmony
			.childrenNamed('degree')
			.filter((degree) => degree.getAttribute('print-object') !== 'no')
			.map((degree) => {
				const valueEl = degree.child('degree-value');
				const alterEl = degree.child('degree-alter');
				const typeEl = degree.child('degree-type');
				const type = typeEl?.text?.trim() ?? 'alter';
				const spelled = typeEl?.getAttribute('text') ?? null;
				if (type === 'subtract' && spelled === null && hasFrame) {
					return '';
				}
				const typeText = spelled ?? own(DEGREE_TYPE_TEXT, type) ?? '';
				const semitones = Number(alterEl?.text ?? 0);
				const plusMinus = alterEl?.getAttribute('plus-minus') === 'yes';
				const signs = plusMinus ? DEGREE_PLUS_MINUS : DEGREE_SIGNS;
				const repeatCount = Number.isFinite(semitones)
					? Math.min(4, Math.max(0, Math.round(Math.abs(semitones))))
					: 0;
				const sign = (semitones > 0 ? signs.up : signs.down).repeat(
					repeatCount,
				);
				const symbol =
					own(HARMONY_SYMBOLS, valueEl?.getAttribute('symbol') ?? '') ?? '';
				const value =
					valueEl?.getAttribute('text') ?? valueEl?.text?.trim() ?? '';
				return typeText + sign + symbol + value;
			})
			.filter((text) => text !== '');
	}

	private harmonyAlter(element: MElement | null | undefined): string {
		const print = element?.getAttribute('print-object');
		const alter = element?.text?.trim() ?? '';
		if (print === 'no' || !alter || (Number(alter) === 0 && print !== 'yes')) {
			return '';
		}
		return own(HARMONY_ALTER, String(Number(alter))) ?? '';
	}

	/*
	 * What a harmony prints after its chord for the bass note: a <bass> as its
	 * <bass-separator> (an empty one prints nothing between them) then the bass note; else
	 * an <inversion> as "/" and the chord tone it puts in the bass, spelled up from the root
	 * by the kind's intervals (inversion 1 of C major is E, of Cm is E♭), or its
	 * <inversion text> when the exporter spells it. Root position, or a kind with no
	 * stacked intervals to count up (Neapolitan, pedal, other), prints nothing.
	 */
	private bassText(harmony: Harmony): string {
		const bass = harmony.bass;
		if (bass?.step) {
			const separatorEl = harmony.child('bass')?.child('bass-separator');
			const separator = separatorEl ? (separatorEl.text ?? '') : '/';
			return `${separator}${bass.text ?? bass.step}${this.harmonyAlter(harmony.child('bass')?.child('bass-alter'))}`;
		}
		const inversionEl = harmony.child('inversion');
		const inversion = Number(inversionEl?.text ?? 0);
		if (!inversionEl || !(inversion > 0)) {
			return '';
		}
		const text = inversionEl.getAttribute('text');
		if (text !== null) {
			return `/${text}`;
		}
		const root = harmony.root;
		const tone = own(HARMONY_KIND_TONES, harmony.kind?.value ?? '')?.[
			inversion - 1
		];
		const rootIndex = STEPS.indexOf(root?.step ?? '');
		if (!root || !tone || rootIndex < 0) {
			return '';
		}
		const [degree, semitones] = tone;
		const step = STEPS[(rootIndex + degree - 1) % 7] as string;
		const target =
			(STEP_SEMITONES[rootIndex] as number) + (root.alter ?? 0) + semitones;
		const natural = STEP_SEMITONES[STEPS.indexOf(step)] as number;
		const alter = ((((target - natural) % 12) + 18) % 12) - 6;
		return `/${step}${alter === 0 ? '' : (own(HARMONY_ALTER, String(alter)) ?? '')}`;
	}

	/*
	 * The chord-diagram (<frame>) carried by a <harmony>, parsed into the ChordDiagramGlyph
	 * spec. MusicXML <fret>s are absolute, so they're shifted to be relative to
	 * <first-fret> (the top displayed fret line, drawn as the position label). Strings
	 * with no <frame-note> are muted ('x'); fret 0 is an open string. A <barre> spans
	 * from its `start` frame-note's string to its `stop` frame-note's string, at the
	 * shared (relative) fret. `fretCount` is <frame-frets>, the box's rows, and `unplayed`
	 * the <frame unplayed> text over a string with no frame-note, when the frame says.
	 * Returns null when the harmony carries no <frame>, or hides it with print-frame="no".
	 * MusicXML numbers strings high-to-low (1 = highest), matching the ChordDiagramGlyph's
	 * left-to-right (string 1 rightmost) convention.
	 */
	private frameOf(harmony: Harmony): ChordFrame | null {
		const frame = harmony.frame;
		if (!frame || harmony.getAttribute('print-frame') === 'no') {
			return null;
		}
		const numStrings = frame.strings;
		const frameNotes = frame.frameNotes;

		// Fret 0 is an open string, which is why `fretted` leaves it out.
		const absFret = new Map<number, number>();
		for (const fn of frameNotes) {
			absFret.set(fn.string, fn.fret);
		}
		const fretted = [...absFret.values()].filter((f) => f > 0);

		// <first-fret> is the absolute fret of the box's top line. Lead sheets often omit it, so
		// derive it: a chord with no open strings whose lowest fretted note is past the nut
		// starts the box at that fret instead of drawing a tall, mostly-empty box down from the
		// nut. Open strings pin the box to the nut (firstFret 1).
		const hasOpen = [...absFret.values()].includes(0);
		const firstFret =
			frame.firstFret ??
			(fretted.length > 0 && !hasOpen ? Math.min(...fretted) : 1);
		const toRelative = (abs: number) => (abs === 0 ? 0 : abs - firstFret + 1);

		const played = new Map<number, number>(); // string -> relative fret
		const fingerings = new Map<number, string>(); // string -> fingering label
		const barreStart = new Map<number, number>(); // relative fret -> from string
		const barres: ChordFrame['barres'] = [];
		for (const fn of frameNotes) {
			const relFret = toRelative(fn.fret);
			played.set(fn.string, relFret);
			const fingering = fn.fingering?.trim();
			if (fingering) {
				fingerings.set(fn.string, fingering);
			}
			if (fn.barre === 'start') {
				barreStart.set(relFret, fn.string);
			} else if (fn.barre === 'stop') {
				const from = barreStart.get(relFret);
				if (from !== undefined) {
					barres?.push({
						fromString: from,
						toString: fn.string,
						fret: relFret,
					});
				}
			}
		}

		// Position label, for movable shapes only (box not at the nut). Its number is the fret of
		// the lowest-sounding fretted string (the highest played string number), drawn beside
		// that note's row rather than at the box top: guitarists finger from the lowest string
		// up, so the number marks where the hand sits. The box layout still keys off firstFret
		// (the lowest fret), so the dots stay compact regardless of where the label lands.
		let position = firstFret;
		let positionText = 0;
		if (firstFret > 1 && fretted.length > 0) {
			const lowString = Math.max(
				...[...absFret].filter(([, f]) => f > 0).map(([s]) => s),
			);
			const lowFret = absFret.get(lowString) as number;
			position = lowFret;
			positionText = lowFret - firstFret;
		}

		const chord: ChordFrame['chord'] = [];
		for (let s = 1; s <= numStrings; s += 1) {
			const fret = played.has(s) ? (played.get(s) as number) : 'x';
			const fingering = fingerings.get(s);
			chord.push(fingering ? [s, fret, fingering] : [s, fret]);
		}
		const unplayed = frame.getAttribute('unplayed');
		return {
			chord,
			position,
			positionText,
			barres,
			fretCount: frame.frets,
			...(unplayed === null ? {} : { unplayed }),
		};
	}

	/*
	 * The <multiple-rest> count every staff of a measure agrees on, or null when they disagree (or
	 * when there is none). Collapsing removes the whole measure COLUMN, so a run declared on only
	 * some of a part's staves must not collapse: the others' music would be swallowed with it.
	 *
	 * A <measure-style> with no `number` applies to every staff, so an ordinary multirest agrees
	 * trivially; only an explicit per-staff disagreement trips this.
	 * ponytail: no fixture covers that case; no score in tmp/ writes one, and both hands of a
	 * piano rest together. It's here because the failure it prevents is deleting played music.
	 */
	private multiRestCountOf(measure: Measure | undefined): number | null {
		if (!measure) {
			return null;
		}
		const count = measure.getMultiRestCount('1');
		for (let staff = 2; staff <= measure.staveCount; staff++) {
			if (measure.getMultiRestCount(String(staff)) !== count) {
				return null;
			}
		}
		return count;
	}

	/** MusicXML `<group-symbol>` -> the connector vexml draws. null means "draw nothing". */
	private groupSymbol(
		symbol: PartGroupSpan['symbol'],
	): PartGroup['symbol'] | null {
		switch (symbol) {
			case 'brace':
				return 'brace';
			case 'bracket':
				return 'bracket';
			case 'square':
				return 'square';
			case 'line':
				return 'line';
			default:
				return null;
		}
	}

	/* One measure's `<barline>`s flattened: MusicXML allows several (a left repeat and a right one),
	 * and the edge each sits on is already implied by its repeat direction and ending type. */
	private readBarlines(measure: Measure): BarlineRead {
		const read: BarlineRead = {
			repeatBegin: false,
			repeatEnd: false,
			repeatTimes: null,
			repeatAfterJump: false,
			started: null,
			startText: null,
			startSystem: null,
			startHidden: false,
			closed: null,
			geometry: { ...NO_BARLINE_GEOMETRY },
		};
		for (const barline of measure.barlines) {
			const winged = this.wingedOf(barline.childrenNamed('repeat')[0]);
			if (barline.repeat === 'forward') {
				read.repeatBegin = true;
				read.geometry.beginWinged = winged;
			} else if (barline.repeat === 'backward') {
				read.repeatEnd = true;
				read.repeatTimes = barline.repeatTimes;
				read.repeatAfterJump = barline.afterJump;
				read.geometry.endWinged = winged;
			}
			const ending = barline.ending;
			const endingElement = barline.childrenNamed('ending')[0];
			const jog = this.tenthsOf(endingElement, 'end-length');
			if (ending?.type === 'start') {
				read.started = ending.number;
				const rawText = endingElement?.text?.trim() ?? '';
				read.startText = rawText === '' ? null : rawText;
				read.startSystem = ending.system;
				read.startHidden = endingElement?.getAttribute('print-object') === 'no';
				read.geometry.startJog = jog;
				read.geometry.textX = this.tenthsOf(endingElement, 'text-x');
			} else if (ending) {
				read.closed = ending.type;
				read.geometry.endJog = jog;
			}
		}
		return read;
	}

	/* A `<repeat winged>`, or 'none' (the MusicXML default) when absent or unknown. */
	private wingedOf(repeat: MElement | undefined): Winged {
		const value = repeat?.getAttribute('winged');
		return WINGED.find((w) => w === value) ?? 'none';
	}

	/* A tenths attribute, or null when absent or not a number. */
	private tenthsOf(element: MElement | undefined, name: string): number | null {
		const raw = element?.getAttribute(name);
		const value = raw == null ? Number.NaN : Number(raw);
		return Number.isFinite(value) ? value : null;
	}
}

/**
 * A chord symbol laid out for drawing: `head` (root, kind, any opening bracket), a
 * column of degrees stacked bottom-up beside it, then `tail` (closing bracket, bass).
 * Inline degrees ride in `head`, leaving `stack` and `tail` empty. `text` is the whole
 * symbol on one line, as a fret-box title prints it. A Roman numeral's inversion figures
 * ride in `stack` too, with `hang` set: the column hangs from the numeral's top, so a lone
 * 7 reads as a superscript and a 6/5 straddles the baseline, where a chord symbol's
 * degrees stand on it.
 */
export type HarmonySymbol = {
	text: string;
	head: string;
	stack: string[];
	tail: string;
	hang: boolean;
	/** Stacked sub-chords of a polychord (`harmony.chords[0..]`), top chord first. */
	polychord?: HarmonySymbol[];
	/** Split root/kind when `<kind halign/valign>` positions the suffix separately. */
	kindPart?: {
		root: string;
		kind: string;
		rest: string;
		halign: 'left' | 'center' | 'right' | null;
		valign: 'top' | 'middle' | 'bottom' | 'baseline' | null;
	};
};

/**
 * A metronome mark: the beat-unit's vexflow duration code plus its bpm. The optional
 * fields are the printed variants: augmentation dots on either unit, a second unit for
 * the note-equals-note metric modulation, and the parenthesized form. Only the drawing
 * path reads them; playback needs `bpm` alone.
 */
/** Where a part's measure numbers go, from its `<print><measure-numbering>`. */
export type MeasureNumberingMark = {
	/** 'none' numbers nothing, 'measure' every measure, 'system' each system's first. */
	value: 'none' | 'measure' | 'system';
	system: SystemRelation | null;
	staff: string | null;
};

/** MusicXML's system-relation-number: which part of the system shows the number. */
export type SystemRelation = (typeof SYSTEM_RELATIONS)[number];

const SYSTEM_RELATIONS = [
	'only-top',
	'only-bottom',
	'also-top',
	'also-bottom',
	'none',
] as const;

/**
 * Sub-beat interpolation when a `<direction>` or `<harmony>` `<offset>` lands strictly
 * between two note onsets (or between the last note and the barline).
 */
export type SubBeatAnchor = {
	/** The next chord's lead note in the measure, or null to interpolate to the measure's end. */
	nextLead: Note | null;
	/** Position between the anchor note (0) and `nextLead` / measure end (1). */
	fraction: number;
};

export type TempoMark = {
	/** The `<direction>` holding this metronome, used to place it inline after preceding
	 * tempo `<words>` in the same direction. */
	direction?: Direction;
	duration: string;
	bpm: number;
	/** Written `<per-minute>` text when it differs from `String(bpm)` (e.g. `"c. 108"`, `"108-112"`). */
	bpmText?: string;
	dots?: number;
	duration2?: string | null;
	dots2?: number;
	parenthesis?: boolean;
	justify?: 'left' | 'center' | 'right' | null;
	/** The `<metronome>`'s document position (see ScoreReader.positionOf). */
	position?: DocumentPosition | null;
	/** Offset-shifted anchor note when `<direction><offset>` moves the mark off beat 0. */
	lead?: Note;
	/** Sub-beat interpolation when `<direction><offset>` lands between notes. */
	subBeat?: SubBeatAnchor;
	/** Optional font/color formatting on `<metronome>` or its `<direction>`. */
	format?: TextFormat;
};

/** One `<direction>`'s metronome marks (rate and/or note-group modulations). */
export type TempoGroup = {
	direction: Direction;
	tempo: TempoMark | null;
	modulations: TempoModulation[];
	justify: 'left' | 'center' | 'right' | null;
	position: DocumentPosition | null;
	format?: TextFormat;
	lead?: Note;
	subBeat?: SubBeatAnchor;
	closesBar?: boolean;
};

/** A non-note editorial `<footnote>` or `<level>` mark on a measure, direction, or barline. */
export type EditorialMark = {
	text: string;
	staffNumber?: string;
	lead?: Note | null;
	subBeat?: SubBeatAnchor;
	location?: 'left' | 'right' | 'middle';
	barline?: Barline;
	format?: TextFormat;
};

/**
 * A `<sound><swing>` instruction: the on-beat:off-beat duration ratio (`first`:`second`)
 * and `unit`, the swung note value in quarter-note beats (eighth = 0.5, 16th = 0.25). An
 * even `first === second` is straight time.
 */
export type Swing = { first: number; second: number; unit: number };

/*
 * One voice as ONE staff draws it (see ScoreReader.staffVoices). `chords` is the voice
 * restricted to the notes that sit on this staff; `beamChords` is the voice's full,
 * unrestricted chord list on the staff that owns it and null everywhere else, so a beamed run
 * crossing staves is grouped exactly once (off the notes the `<beam>` markers were written
 * on), and the beam then spans both staves instead of breaking at the staff change.
 */
/** One of a measure's voices: the staff mdom gives it (its first note's) and its chords. */
export type MeasureVoice = {
	staff: string;
	chords: Chord[];
};

export type StaffVoice = {
	chords: Chord[];
	beamChords: Chord[] | null;
	/* The whole voice, every staff's share of it: what a staff it only partly sits on
	 * holds the rest of its time with (see VoiceTickablesOptions.run). */
	run: Chord[];
};

/** Which side of the staff a `<direction>` prints on. */
export type Placement = 'above' | 'below';

/** Continuation line marker on a `<figured-bass><figure><extend>`. */
export type FiguredBassExtend = 'start' | 'continue' | 'stop' | 'bare';

/** One row of a `<figured-bass>` stack. */
export type FiguredBassFigure = {
	/** Printed text (prefix sign + numeral + suffix sign), or empty for an extend-only row. */
	text: string;
	/** Leading characters before the numeral (opening parenthesis and/or prefix accidental)
	 * when the row aligns on `core` rather than centering the whole string. */
	lead?: string;
	/** Numeral core centered on the anchor column, when present with a prefix, suffix, or parentheses. */
	core?: string;
	/** Continuation line marker, or null when absent. */
	extend: FiguredBassExtend | null;
};

/** Where a bare `<extend/>` line stops within its measure. */
export type FiguredBassExtendEnd = {
	/** Anchor note at or before the end beat, or null to run to the stave's noteEndX. */
	lead: Note | null;
	/** Sub-beat interpolation past `lead` when the end beat falls between chords. */
	subBeat?: SubBeatAnchor;
	/** True when the end beat lands at `lead`'s onset (stop just before its notehead). */
	beforeLead?: boolean;
};

/** One `<figured-bass>` stack read from a measure. */
export type FiguredBassStack = {
	lead: Note;
	subBeat?: SubBeatAnchor;
	staffNumber: string;
	placement: Placement | null;
	figures: FiguredBassFigure[];
	extendEnd?: FiguredBassExtendEnd;
	durationBeats: number | null;
	position: DocumentPosition | null;
	color?: string | null;
	format?: TextFormat;
};

/**
 * Where a document puts a mark, from its position attributes (see ScoreReader.positionOf):
 * `y` the default-y baseline in px above the staff's top line, or null for none; `dx` and
 * `dy` the relative-x and relative-y, px right and up of the position that applies; `side`
 * the side the default-y implies when the direction names no placement, else null.
 */
export type DocumentPosition = {
	/** Default-x from the measure start (frame offsets use the musical anchor). */
	x?: number | null;
	y: number | null;
	dx: number;
	dy: number;
	side: Placement | null;
};

// The staff's five lines span four spaces, 40 tenths: a default-y under this is below the staff.
const STAFF_LINES_SPAN = 40;

/*
 * The formatting a text element (<words>, <dynamics>, <rehearsal>) asks for. A null field is
 * one the document leaves to the element's own default: a rehearsal mark is bold and boxed
 * unless told otherwise, a words direction upright and bare.
 */
export type TextFormat = {
	/** The text's vertical alignment on default-y under documentLayout. */
	valign: 'top' | 'middle' | 'bottom' | 'baseline' | null;
	/** The MusicXML font-family the document names, a comma-separated list of faces; null for
	 * none. Drawn only under Config.documentFonts. */
	family: string | null;
	italic: boolean | null;
	bold: boolean | null;
	/** The size as a ratio to the element's usual size; 1 when the document sets none. */
	scale: number;
	enclosure: EnclosureShape | 'none' | null;
	/** How many lines run under the text; 0 for none. */
	underline: number;
	/** How many lines run over the text; absent means 0. */
	overline?: number;
	/** How many strike-through lines run through the text; absent means 0. */
	lineThrough?: number;
	/** Extra character spacing in ems; absent means normal. */
	letterSpacing?: number;
	/** Multi-line height multiplier; absent means normal. */
	lineHeight?: number;
	/** MusicXML `@dir` text directionality. */
	dir?: 'ltr' | 'rtl' | 'lro' | 'rlo';
	/** Degrees clockwise the text turns, -180 to 180; 0 for upright. */
	rotation: number;
	/** Where the text sits on its anchor x, from halign, else justify. */
	align: 'left' | 'center' | 'right' | null;
	/** Explicit MusicXML `@color` (CSS-normalized), or null to use the theme ink role. */
	color?: string | null;
};

// SMuFL harpPedalRaised, harpPedalCentered, harpPedalLowered, indexed by the sign of the
// pedal-alter plus one (a flat is raised, a sharp lowered), and harpPedalDivider.
const HARP_PEDAL_GLYPHS = ['\uE680', '\uE681', '\uE682'];
const HARP_PEDAL_CENTERED = '\uE681';
const HARP_PEDAL_DIVIDER = '\uE683';

// More underlines than this is no longer a line under the text but a block.
const MAX_UNDERLINES = 3;

function isEnclosureShape(value: string | null): value is EnclosureShape {
	return (ENCLOSURE_SHAPES as readonly (string | null)[]).includes(value);
}

export type DirectionImage = {
	/** Trimmed MusicXML `source` attribute (data URI or `.mxl` archive-relative path). */
	source: string;
	/** Optional MusicXML `type` attribute (MIME type). */
	type: string | null;
	/** Explicit width in tenths (= px), or null when omitted or non-positive. */
	width: number | null;
	/** Explicit height in tenths (= px), or null when omitted or non-positive. */
	height: number | null;
	staffNumber: string;
	lead: Note | null;
	subBeat?: SubBeatAnchor;
	placement: Placement | null;
	position: DocumentPosition | null;
	halign: 'left' | 'center' | 'right' | null;
	valign: 'top' | 'middle' | 'bottom' | null;
	voice?: PaintVoice;
};

/*
 * What a <percussion>, <accordion-registration> or <scordatura> direction draws: a SMuFL
 * glyph, plain text, or the accordion's register circle with a dot for each rank it sounds
 * (`middle` counts its 0 to 3 dots). See ScoreReader.pictogramsOf.
 */
export type Pictogram =
	| {
			kind: 'glyph';
			glyph: string;
			enclosure?: { glyphs: string[]; head: string; tip: number };
	  }
	| { kind: 'text'; text: string }
	| { kind: 'accordion'; high: boolean; middle: number; low: boolean };

// A <direction><direction-type><pedal> spanner marker, bound to the lead note it
// anchors. `line` is line="yes" (a bracket line rather than the "Ped…*" signs) and `sign`
// whether the signs print, with the line or instead of it; `abbreviated` prints "P." for
// "Ped.". `sostenuto` marks a start that downs the sostenuto pedal ("Sost. Ped."), and
// `unmarked` an end drawn with no sign or hook: a resume's start or a discontinue's stop.
export type PedalMark = {
	lead: Note;
	subBeat?: SubBeatAnchor;
	type: 'start' | 'change' | 'stop';
	number: string;
	line: boolean;
	sign: boolean;
	abbreviated: boolean;
	sostenuto: boolean;
	unmarked: boolean;
	voice?: PaintVoice;
	color?: string | null;
};

// Each MusicXML <pedal type> as the end of a span it marks.
const PEDAL_TYPES: Record<string, PedalMark['type'] | undefined> = {
	start: 'start',
	sostenuto: 'start',
	resume: 'start',
	change: 'change',
	stop: 'stop',
	discontinue: 'stop',
};

// A <direction><direction-type><wedge> (hairpin) marker, bound to the lead note it anchors
// the same way a PedalMark is. `crescendo` is carried on every marker of the pair so the
// stop knows which way its hairpin opens; `placement` likewise, so both ends agree on the
// side of the staff.
export type WedgeMark = {
	lead: Note;
	subBeat?: SubBeatAnchor;
	type: 'start' | 'stop';
	number: string;
	crescendo: boolean;
	placement: Placement;
	dash: number[] | null;
	/* The hairpin's point is a circle, not a vertex (<wedge niente="yes"> on its point end). */
	niente: boolean;
	// <wedge spread> in tenths, or null when this end doesn't say. MusicXML puts the mouth's
	// spread on the crescendo's stop or the diminuendo's start and 0 on the point's end.
	spread: number | null;
	// A stop with no note of its staff after it, closed on the staff's last note: the wedge
	// then runs to the end of its stave.
	trailing: boolean;
	// A stop anchored on the first beat of its measure.
	downbeat?: boolean;
	// True when the wedge sets an explicit horizontal position (default-x or relative-x).
	positioned?: boolean;
	voice?: PaintVoice;
	color?: string | null;
	source?: MElement;
};

/*
 * One <octave-shift> span: the notes it covers, how far to shift them when drawing (signed
 * the way vexflow's octaveShift option reads it: positive draws lower), and the bracket
 * label that goes over or under them ("8" + "va", "15" + "mb", …). See ScoreReader.octaveShiftsOf.
 */
export type OctaveShiftSpan = {
	notes: Note[];
	octaves: number;
	label: string;
	suffix: string;
	above: boolean;
	voice?: PaintVoice;
	color?: string | null;
};

/** How a <bracket> terminates at one of its ends. */
export type LineEnd = 'up' | 'down' | 'both' | 'arrow' | 'none';

/*
 * One <direction-type><bracket> or <dashes> span: the notes it runs between, the side of the
 * staff it prints on, its stroke pattern (null = solid, else a canvas dash array) and the hook
 * each end terminates in. A <dashes> is the degenerate bracket (dashed, hookless), which is
 * why the two share a span type. See ScoreReader.directionLinesOf.
 */
export type DirectionLineSpan = {
	/** Which element drew it, the `<line-width>` type it is drawn at. */
	kind: 'bracket' | 'dashes';
	from: Note;
	to: Note;
	/** Set on a line that runs to the end of `to` rather than to its notehead: the note it
	 * stops short of, or null when `to` lasts to the barline. */
	runsUntil?: Note | null;
	above: boolean;
	/** Whether words on its side and beat lead into the line ("rit. - - -"). */
	labelled?: boolean;
	dash: number[] | null;
	startEnd: LineEnd;
	stopEnd: LineEnd;
	startEndLength?: number | null;
	stopEndLength?: number | null;
	voice?: PaintVoice;
	color?: string | null;
	source?: MElement;
};

/* A `line-type` attribute (<bracket>, <slur>, …) -> the canvas dash array to stroke it
 * with; null is a solid line.
 * ponytail: 'wavy' falls back to solid; a wavy line needs the SMuFL squiggle run that
 * VibratoBracket draws for trills, not a dash pattern. No fixture asks for one. */
export const LINE_TYPE_DASH: Record<string, number[] | null> = {
	solid: null,
	dashed: [5, 5],
	dotted: [1, 3],
	wavy: null,
};

/* The canvas dash array an element's `line-type`, `dash-length` and `space-length` ask for,
 * or null for a solid line. The lengths are in tenths of a staff space, drawn at one pixel
 * each (a staff space is ten). dash-length shapes only a dashed line; space-length the gap
 * of a dashed or dotted one. */
export function lineDashOf(
	element: {
		getAttribute(name: string): string | null;
	},
	defaultLineType = 'solid',
): number[] | null {
	const lineType = element.getAttribute('line-type') ?? defaultLineType;
	const base = own(LINE_TYPE_DASH, lineType) ?? null;
	if (!base) {
		return null;
	}
	const length = (name: string): number | null => {
		const value = Number(element.getAttribute(name));
		return value > 0 ? value : null;
	};
	const dash = lineType === 'dashed' ? length('dash-length') : null;
	const space = length('space-length');
	return [dash ?? base[0] ?? 5, space ?? base[1] ?? 5];
}

// Chord accidentals use real Unicode music symbols. Zero prints a natural only
// when print-object="yes" is explicit; exporters often write zero for plain roots.
const HARMONY_ALTER: Record<string, string> = {
	'2': '𝄪',
	'1': '♯',
	'0': '♮',
	'-1': '♭',
	'-2': '𝄫',
};

// <degree-type> value -> the word printed before the degree when <degree-type text> is
// absent: "Cadd9", "C7no3", and an alteration prints just its sign ("C7♭5").
const DEGREE_TYPE_TEXT: Record<string, string> = {
	add: 'add',
	subtract: 'no',
	alter: '',
};

// A <degree-alter> sign per semitone, as accidentals or, with plus-minus="yes", as +/-.
const DEGREE_SIGNS = { up: '♯', down: '♭' };
const DEGREE_PLUS_MINUS = { up: '+', down: '-' };

// The diatonic steps and their semitones above C, for spelling an <inversion>'s bass note.
const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

// The chord tones above the root, bottom up, as [scale degree, semitones], per <kind>:
// inversion n puts tone n in the bass. Kinds with no stacked tones to count (the augmented
// sixths, Neapolitan, pedal, Tristan, other, none) are left out, so their inversions print
// no bass note.
const THIRD: [number, number] = [3, 4];
const FLAT_THIRD: [number, number] = [3, 3];
const FIFTH: [number, number] = [5, 7];
const SEVENTH: [number, number] = [7, 10];
const MAJOR_SEVENTH: [number, number] = [7, 11];
const HARMONY_KIND_TONES: Record<string, [number, number][]> = {
	major: [THIRD, FIFTH],
	minor: [FLAT_THIRD, FIFTH],
	augmented: [THIRD, [5, 8]],
	diminished: [FLAT_THIRD, [5, 6]],
	dominant: [THIRD, FIFTH, SEVENTH],
	'major-seventh': [THIRD, FIFTH, MAJOR_SEVENTH],
	'minor-seventh': [FLAT_THIRD, FIFTH, SEVENTH],
	'diminished-seventh': [FLAT_THIRD, [5, 6], [7, 9]],
	'augmented-seventh': [THIRD, [5, 8], SEVENTH],
	'half-diminished': [FLAT_THIRD, [5, 6], SEVENTH],
	'major-minor': [FLAT_THIRD, FIFTH, MAJOR_SEVENTH],
	'major-sixth': [THIRD, FIFTH, [6, 9]],
	'minor-sixth': [FLAT_THIRD, FIFTH, [6, 9]],
	'dominant-ninth': [THIRD, FIFTH, SEVENTH, [9, 14]],
	'major-ninth': [THIRD, FIFTH, MAJOR_SEVENTH, [9, 14]],
	'minor-ninth': [FLAT_THIRD, FIFTH, SEVENTH, [9, 14]],
	'dominant-11th': [THIRD, FIFTH, SEVENTH, [9, 14], [11, 17]],
	'major-11th': [THIRD, FIFTH, MAJOR_SEVENTH, [9, 14], [11, 17]],
	'minor-11th': [FLAT_THIRD, FIFTH, SEVENTH, [9, 14], [11, 17]],
	'dominant-13th': [THIRD, FIFTH, SEVENTH, [9, 14], [11, 17], [13, 21]],
	'major-13th': [THIRD, FIFTH, MAJOR_SEVENTH, [9, 14], [11, 17], [13, 21]],
	'minor-13th': [FLAT_THIRD, FIFTH, SEVENTH, [9, 14], [11, 17], [13, 21]],
	'suspended-second': [[2, 2], FIFTH],
	'suspended-fourth': [[4, 5], FIFTH],
	power: [FIFTH],
};

// The Roman numerals for scale degrees 1 to 7.
const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

// How a <kind> reads on a Roman numeral: lowercase for a minor third, and the quality sign
// after it. A kind left out falls back to its chord-symbol suffix in HARMONY_KIND_SUFFIX.
const NUMERAL_QUALITY: Record<string, { lower: boolean; suffix: string }> = {
	major: { lower: false, suffix: '' },
	minor: { lower: true, suffix: '' },
	augmented: { lower: false, suffix: '+' },
	diminished: { lower: true, suffix: '°' },
	dominant: { lower: false, suffix: '' },
	'major-seventh': { lower: false, suffix: 'M' },
	'minor-seventh': { lower: true, suffix: '' },
	'diminished-seventh': { lower: true, suffix: '°' },
	'augmented-seventh': { lower: false, suffix: '+' },
	'half-diminished': { lower: true, suffix: 'ø' },
	'major-minor': { lower: true, suffix: 'M' },
};

// The figures an <inversion> stacks after a Roman numeral, top first: a triad's root
// position prints none, a seventh chord's prints its 7.
const TRIAD_FIGURES: string[][] = [[], ['6'], ['6', '4']];
const SEVENTH_FIGURES: string[][] = [['7'], ['6', '5'], ['4', '3'], ['4', '2']];

// The major and minor tonic per <numeral-fifths>, from 7 flats (index 0) to 7 sharps.
const MAJOR_TONICS = [
	'C♭',
	'G♭',
	'D♭',
	'A♭',
	'E♭',
	'B♭',
	'F',
	'C',
	'G',
	'D',
	'A',
	'E',
	'B',
	'F♯',
	'C♯',
];
const MINOR_TONICS = [
	'A♭',
	'E♭',
	'B♭',
	'F',
	'C',
	'G',
	'D',
	'A',
	'E',
	'B',
	'F♯',
	'C♯',
	'G♯',
	'D♯',
	'A♯',
];

// The harmony symbols <kind use-symbols> and <degree-value symbol> draw in place of
// letters, as the spec spells them: a triangle for major, then - + ° ø.
const HARMONY_SYMBOLS: Record<string, string> = {
	major: '△',
	minor: '-',
	augmented: '+',
	diminished: '°',
	'half-diminished': 'ø',
};

// The suffix per <kind> value under use-symbols="yes". A kind with no symbol to draw
// (dominant, sus, the function kinds) is left out and keeps its letters. major-minor
// draws only the minor symbol: the spec has the major seventh come from a <degree-value
// symbol="major">.
const HARMONY_KIND_SYMBOLS: Record<string, string> = {
	minor: '-',
	augmented: '+',
	diminished: '°',
	'major-seventh': '△7',
	'minor-seventh': '-7',
	'diminished-seventh': '°7',
	'augmented-seventh': '+7',
	'half-diminished': 'ø7',
	'major-minor': '-',
	'minor-sixth': '-6',
	'major-ninth': '△9',
	'minor-ninth': '-9',
	'major-11th': '△11',
	'minor-11th': '-11',
	'major-13th': '△13',
	'minor-13th': '-13',
};

// Fallback suffix per <kind> value, for the exporters that omit the text attribute;
// without it a D power chord prints as a bare "D", which reads as a major triad.
// An empty string is the right answer for 'major' (the bare root) and for Roman numeral
// analysis with kind='none'; chord symbols handle kind='none' as 'N.C.' before this lookup.
const HARMONY_KIND_SUFFIX: Record<string, string> = {
	major: '',
	minor: 'm',
	augmented: '+',
	diminished: 'dim',
	dominant: '7',
	'major-seventh': 'maj7',
	'minor-seventh': 'm7',
	'diminished-seventh': 'dim7',
	'augmented-seventh': '+7',
	'half-diminished': 'm7♭5',
	'major-minor': 'mMaj7',
	'major-sixth': '6',
	'minor-sixth': 'm6',
	'dominant-ninth': '9',
	'major-ninth': 'maj9',
	'minor-ninth': 'm9',
	'dominant-11th': '11',
	'major-11th': 'maj11',
	'minor-11th': 'm11',
	'dominant-13th': '13',
	'major-13th': 'maj13',
	'minor-13th': 'm13',
	'suspended-second': 'sus2',
	'suspended-fourth': 'sus4',
	Neapolitan: 'N',
	Italian: 'It',
	French: 'Fr',
	German: 'Ger',
	pedal: 'ped',
	power: '5',
	Tristan: 'Tr',
	other: '',
	none: '',
};

/*
 * A <figured-bass><figure>'s <prefix>/<suffix> value -> the sign printed beside its numeral,
 * in the same real Unicode accidentals HARMONY_ALTER uses so the two faces match.
 * ponytail: 'slash'/'back-slash' ask for a stroke THROUGH the numeral (the continuo sign for a
 * raised third) and print as a trailing solidus instead: striking a glyph needs a drawn line
 * over measured text, not a character, and SMuFL's pre-slashed figbass glyphs exist only for a
 * few specific numerals (not lilypond_74a's "127"). Draw the stroke if a real continuo score
 * makes the difference matter.
 */
const FIGURE_SIGN: Record<string, string> = {
	sharp: '♯',
	flat: '♭',
	natural: '♮',
	'double-sharp': '𝄪',
	'sharp-sharp': '♯♯',
	'flat-flat': '𝄫',
	slash: '/',
	'back-slash': '\\',
};

/*
 * Reads score semantics straight off the mdom: staff voice selection, meter lengths,
 * and the direction/harmony markers a measure carries. Stateless: the layout
 * (measuring) and draw passes must read identically, so the predicates live here.
 */

/* Which kinds of stave a render shows, from Config.showTabs/showNotation. Both are asked
 * together everywhere a part's stave rows are derived, so they travel as one value. */
/* The Unicode sign of each <accidental-text> value a name's display runs may carry. */
const ACCIDENTAL_TEXT: Record<string, string> = {
	sharp: '\u266F',
	flat: '\u266D',
	natural: '\u266E',
	'double-sharp': '\uD834\uDD2A',
	'flat-flat': '\uD834\uDD2B',
};

/** One styled run within a part or part-group label (`<display-text>`, `<accidental-text>`, or plain name). */
export type LabelSpan = {
	text: string;
	format: TextFormat | null;
};

/** A `<part-group>` span: the run of parts it brackets, and the connector to draw. */
export type PartGroup = {
	/** Index into the rendered `parts` array of the group's first and last part. */
	fromPart: number;
	toPart: number;
	/** Connector drawn at system start; null for a label-only group without a symbol. */
	symbol: 'brace' | 'bracket' | 'square' | 'line' | null;
	/** Nesting depth: 0 is outermost, and each level draws further left of the system. */
	depth: number;
	/** The group's `<group-name>`, printed left of its symbol; null when it declares none. */
	name: string | null;
	/** The group's `<group-abbreviation>`, printed in its place on systems after the first. */
	abbreviation: string | null;
	/** Per-span styled `<group-name>` / `<group-name-display>` runs, when resolved from MusicXML. */
	nameSpans?: readonly LabelSpan[] | null;
	/** Per-span styled `<group-abbreviation>` / `<group-abbreviation-display>` runs, when resolved from MusicXML. */
	abbreviationSpans?: readonly LabelSpan[] | null;
};

/** How many nested connector-bearing `<part-group>` levels sit inside `group` (0 when none). */
export function partGroupInnerDepth(
	group: PartGroup,
	groups: readonly PartGroup[],
): number {
	let maxInner = 0;
	for (const other of groups) {
		if (
			other.symbol !== null &&
			other.depth > group.depth &&
			other.fromPart <= group.toPart &&
			other.toPart >= group.fromPart
		) {
			maxInner = Math.max(maxInner, 1 + partGroupInnerDepth(other, groups));
		}
	}
	return maxInner;
}

/** A part's `<part-symbol>` declaration, read from the first measure that sets one. */
export type RawPartSymbol = {
	kind: 'none' | 'line' | 'bracket' | 'brace' | 'square';
	topStaff: string | null;
	bottomStaff: string | null;
};

const PART_SYMBOL_KINDS = new Set<RawPartSymbol['kind']>([
	'none',
	'line',
	'bracket',
	'brace',
	'square',
]);

/** First `<part-symbol>` declared in `part`'s attributes, or null when never declared. */
export function partSymbolOf(part: Part): RawPartSymbol | null {
	for (const measure of part.measures) {
		for (const attrs of measure.childrenNamed('attributes')) {
			const node = attrs.child('part-symbol');
			if (!node) {
				continue;
			}
			const raw = node.text?.trim() ?? '';
			const kind = PART_SYMBOL_KINDS.has(raw as RawPartSymbol['kind'])
				? (raw as RawPartSymbol['kind'])
				: 'brace';
			const topStaff = node.getAttribute('top-staff')?.trim() || null;
			const bottomStaff = node.getAttribute('bottom-staff')?.trim() || null;
			return { kind, topStaff, bottomStaff };
		}
	}
	return null;
}

/** Styling and document position carried by a `<credit-words>` element. */
export type CreditStyle = {
	format?: TextFormat;
	/** Explicit numeric `font-size` in points from `<credit-words font-size>`, when set. */
	fontSize?: number;
	/** Explicit `font-weight` (`bold` / `normal`) when declared on `<credit-words>`. */
	explicitBold?: boolean;
	defaultX?: number;
	defaultY?: number;
};

/** Per-line `<credit-words>` styling and document coordinates for a `ScoreHeader`. */
export type ScoreHeaderStyles = {
	title: CreditStyle | null;
	subtitles: (CreditStyle | null)[];
	left: (CreditStyle | null)[];
	right: (CreditStyle | null)[];
	footer: (CreditStyle | null)[];
	pageHeight?: number;
};

/** One `<credit-image>` read from a page-one `<credit>`. */
export type CreditImage = {
	/** Trimmed MusicXML `source` attribute (data URI or `.mxl` archive-relative path). */
	source: string;
	/** Optional MusicXML `type` attribute (MIME type). */
	type: string | null;
	/** Explicit width in tenths (= px), or null when omitted or non-positive. */
	width: number | null;
	/** Explicit height in tenths (= px), or null when omitted or non-positive. */
	height: number | null;
	/** Side in the fixed header layout: from `halign`, else `default-x` third, else `'left'`. */
	side: 'left' | 'center' | 'right';
	/** Explicit `halign` attribute, or null when omitted. */
	halign: 'left' | 'center' | 'right' | null;
	/** Explicit `valign` attribute, or null when omitted. */
	valign: 'top' | 'middle' | 'bottom' | null;
	/** Optional `default-x` (+ `relative-x`) in tenths (= px). */
	defaultX?: number;
	/** Optional `default-y` (+ `relative-y`) in tenths (= px). */
	defaultY?: number;
};

/** The heading above the first system (see ScoreReader.headerOf). */
export type ScoreHeader = {
	title: string | null;
	/** Centered under the title, top to bottom. */
	subtitles: string[];
	/** Lyricist, poet and translator lines, printed at the left. */
	left: string[];
	/** Composer and arranger lines, printed at the right. */
	right: string[];
	/** SMuFL glyphs from `<credit-symbol>`, centered in a row under the subtitles. */
	symbols: string[];
	/** Graphics from page-one `<credit-image>` elements. */
	images?: CreditImage[];
	/** The copyright lines, centered at the foot of the score. */
	footer: string[];
};

/* Where a `<credit-type>` or `<creator type>` prints in the header; a type missing here
 * (rights, page number) prints nothing (rights prints as the footer). */
const CREDIT_ROLES = new Map<string, 'title' | 'subtitle' | 'left' | 'right'>([
	['title', 'title'],
	['subtitle', 'subtitle'],
	['part name', 'left'],
	['composer', 'right'],
	['arranger', 'right'],
	['lyricist', 'left'],
	['poet', 'left'],
	['translator', 'left'],
]);

export interface MidBarline {
	beat: number;
	style: string;
	color?: string | null;
	source: Barline;
}

/** A `<barline><fermata>`: the edge or divider it sits on, its shape, and whether it hangs below. */
export type BarlineFermata = {
	location: 'left' | 'right' | 'middle';
	shape: string;
	inverted: boolean;
	/** The `<fermata>` element inside the `<barline>`. */
	fermata?: MElement;
	color?: string | null;
	/** Explicit middle barline, used to anchor on its formatted BarNote x. */
	source?: Barline;
};

/** A `<barline><wavy-line>`: the edge or divider it sits on, placement, glyph, color, and position. */
export type BarlineWavyLine = {
	location: 'left' | 'right' | 'middle';
	placement: Placement;
	glyph: string;
	color: string | null;
	position: DocumentPosition | null;
	/** Explicit middle barline, used to anchor on its formatted BarNote x. */
	source?: Barline;
};

/** A navigation landmark (`<segno>` or `<coda>`) from a `<direction>` or `<barline>`. */
export type NavigationMark = {
	kind: 'segno' | 'coda';
	location?: 'left' | 'right' | 'middle';
	/** Explicit middle barline, used to anchor on its formatted BarNote x. */
	source?: Barline;
	/** Offset-shifted anchor note when `<direction><offset>` moves the sign mid-bar. */
	lead?: Note;
	/** Sub-beat interpolation when `<direction><offset>` lands between notes. */
	subBeat?: SubBeatAnchor;
	position: DocumentPosition | null;
	color?: string | null;
	/** Owning mdom element (`<direction>` or `<barline>`'s `<segno>`/`<coda>`), for provenance. */
	element?: MElement;
};

export type MeasureRepeat = {
	/** A left `<repeat direction="forward"/>`: the measure opens a repeat block. */
	repeatBegin: boolean;
	/** A right `<repeat direction="backward"/>`: the measure closes one. */
	repeatEnd: boolean;
	/** How many times a backward repeat plays the block; null when there is no repeat end. */
	repeatTimes: number | null;
	/** Whether a backward repeat replays after a D.C./D.S. jump (`after-jump="yes"`). */
	repeatAfterJump?: boolean;
	/** The ending (volta) run covering this measure, or null when it's outside one. */
	ending: MeasureEnding | null;
	/** How this measure's own repeat signs and ending bracket are shaped. */
	geometry: BarlineGeometry;
};

/** The `<repeat winged>` values: extensions above and below a repeat sign's thick line. */
export const WINGED = [
	'none',
	'straight',
	'curved',
	'double-straight',
	'double-curved',
] as const;
export type Winged = (typeof WINGED)[number];

/**
 * The shape attributes on one measure's `<repeat>` and `<ending>` elements. Each is read
 * off the measure's own barlines: an ending's start jog and label offset sit on its
 * `start`, its end jog on its `stop`, so the run's first and last measures carry them.
 * Lengths are in tenths; null means the attribute is absent.
 */
export type BarlineGeometry = {
	beginWinged: Winged;
	endWinged: Winged;
	/** `end-length` on this measure's `start` ending: the bracket's left jog. */
	startJog: number | null;
	/** `end-length` on this measure's `stop` ending: the bracket's right jog. */
	endJog: number | null;
	/** `text-x` on this measure's `start` ending: the label's x from the bracket's start. */
	textX: number | null;
};

export const NO_BARLINE_GEOMETRY: BarlineGeometry = {
	beginWinged: 'none',
	endWinged: 'none',
	startJog: null,
	endJog: null,
	textX: null,
};

export type MeasureEnding = {
	/** The raw `<ending number>`: a list or range like `"1"`, `"1,2"`, `"1-3"`. */
	number: string;
	/** Custom printed text from `<ending>` element content, or null to format `number`. */
	text?: string | null;
	/** Which staves in a multi-part system display this ending (`system` attribute), or null. */
	system?: EndingSystem | null;
	/** Whether the run starts here (its bracket's left hook). */
	first: boolean;
	/** Whether the run ends here (its bracket's right hook, and where playback jumps). */
	last: boolean;
	/** The bracket stays open on the right, with no down hook. */
	open: boolean;
	/** `<ending print-object="no">` on the run's start: it still plays, but no bracket is drawn. */
	hidden: boolean;
};

type BarlineRead = {
	repeatBegin: boolean;
	repeatEnd: boolean;
	repeatTimes: number | null;
	repeatAfterJump: boolean;
	started: string | null;
	/** Custom text content of the starting `<ending>`, or null when empty. */
	startText: string | null;
	/** The `system` attribute of the starting `<ending>`, or null when absent. */
	startSystem: EndingSystem | null;
	/** The starting `<ending print-object="no">`: the bracket is not drawn. */
	startHidden: boolean;
	closed: 'stop' | 'discontinue' | null;
	geometry: BarlineGeometry;
};

// MusicXML <beat-unit> (a note type) -> quarter notes, for normalizing metronome marks to quarter BPM.
const QUARTERS_PER_BEAT_UNIT: Record<string, number> = {
	whole: 4,
	half: 2,
	quarter: 1,
	eighth: 0.5,
	'16th': 0.25,
	'32nd': 0.125,
	'64th': 0.0625,
	'128th': 0.03125,
	'256th': 0.015625,
	'512th': 0.0078125,
	'1024th': 0.00390625,
};

/* The sign a beat-level span draws on a beat, in place of that beat's notes (see noteStyleOf). */
export type StyleSign =
	| { kind: 'beat-repeat'; slashes: number; dots: boolean }
	| { kind: 'beat-slash'; unit: number; dots: boolean };

/* One <bend> element inside a note's <technical> block (see bendOf). */
export type TabBendStage = {
	/** <bend-alter>: 2 is a whole step; negative bends the pitch down or releases. */
	semitones: number;
	release: boolean;
	/** <pre-bend/>: bent before the string is struck. */
	preBend: boolean;
	/** The angled legs of standard notation, or the curved ones of tab (the default). */
	shape: 'curved' | 'angled';
	/** The trimmed <with-bar> text ("dip", "scoop", free text, often empty); null when absent. */
	bar: string | null;
};

/* A tab <bend> sequence as the file spells it (see bendOf). */
export type TabBendMark = TabBendStage & {
	/** Every <bend> element on this note in document order. */
	stages: readonly TabBendStage[];
};

/* What a span does to one note: hide it, and maybe stand a sign where it was. */
export type NoteStyle = { hidden: boolean; sign: StyleSign | null };

const NOT_STYLED: NoteStyle = { hidden: false, sign: null };

/* What a staff's <measure-style> draws in place of one measure's notes (see measureStyleOf). */
export type MeasureStyleMark =
	| {
			kind: 'measure-repeat';
			/** How many measures the repeated pattern holds (the element's text). */
			count: number;
			/** How many slashes the sign carries; 1 unless the document says otherwise. */
			slashes: number;
			/** Which measure of the pattern this is, 0 the first. */
			bar: number;
	  }
	| {
			kind: 'beat-repeat';
			slashes: number;
			/** Dots either side of the slashes (`use-dots="yes"`). */
			dots: boolean;
			/** The quarter-note beat each sign starts on. */
			beats: number[];
			/** The measure's length in quarter-note beats. */
			length: number;
	  }
	| {
			kind: 'beat-slash';
			/** How long each slash stands for, in quarter-note beats. */
			unit: number;
			/** An augmentation dot after each slash of a dotted unit (`use-dots="yes"`). */
			dots: boolean;
			beats: number[];
			length: number;
	  };

type BeatRepeatStyle = {
	slashes: number;
	dots: boolean;
	unit: number;
	/** The <except-voice>s, which keep drawing their notes under the style. */
	except: string[];
};
type SlashStyle = {
	stems: boolean;
	dots: boolean;
	unit: number;
	except: string[];
};
type Span = { from: number; to: number };

/* One staff's <measure-style> regions within one measure (see ScoreReader.staffStylesOf). */
type StaffStyle = {
	repeat: { count: number; slashes: number; bar: number } | null;
	beatRepeats: Array<BeatRepeatStyle & Span>;
	slashes: Array<SlashStyle & Span>;
	/** The measure's length in quarter-note beats: its meter, else its content. */
	length: number;
};

/*
 * A measure's <measure-style> children for one staff, in document order, each at the beat
 * its <attributes> block falls on: the next note's onset, or the measure's end when no note
 * follows (the same rule Measure.clefChanges uses).
 */
function measureStyleEvents(
	measure: Measure,
	staffNumber: string,
): Array<{ beat: number; element: MElement }> {
	const events: Array<{ beat: number; element: MElement }> = [];
	const children = measure.children;
	children.forEach((node, index) => {
		if (!(node instanceof MElement) || node.tag !== 'attributes') {
			return;
		}
		const styles = node.childrenNamed('measure-style').filter((style) => {
			const number = style.getAttribute('number');
			return number === null || number === staffNumber;
		});
		if (styles.length === 0) {
			return;
		}
		const next = children
			.slice(index + 1)
			.find(
				(child): child is Note =>
					child instanceof MElement && child.tag === 'note',
			);
		const beat = next?.measureBeat ?? measure.endBeat;
		for (const style of styles) {
			for (const element of style.children) {
				if (element instanceof MElement && STYLE_TAGS.has(element.tag)) {
					events.push({ beat, element });
				}
			}
		}
	});
	return events;
}

const STYLE_TAGS = new Set(['measure-repeat', 'beat-repeat', 'slash']);

// A <slash-type> note type -> its length in quarter-note beats.
const NOTE_TYPE_BEATS: Record<string, number> = {
	breve: 8,
	whole: 4,
	half: 2,
	quarter: 1,
	eighth: 0.5,
	'16th': 0.25,
	'32nd': 0.125,
};

/*
 * How long each sign of a <beat-repeat> or <slash> stands for, from its <slash-type> and
 * <slash-dot>s, in quarter-note beats; null when it names no type, so the meter decides.
 */
function slashUnit(style: MElement): number | null {
	const type = style.child('slash-type')?.text;
	const beats = type ? own(NOTE_TYPE_BEATS, type) : undefined;
	if (!beats) {
		return null;
	}
	let unit = beats;
	let dot = beats / 2;
	for (const _ of style.childrenNamed('slash-dot')) {
		unit += dot;
		dot /= 2;
	}
	return unit;
}

/*
 * The meter's beat in quarter-note beats: the beat-type's note, or a dotted one in a
 * compound meter (6/8, 9/8, 12/8 count in dotted quarters). A quarter with no meter.
 */
function beatUnit(time: Time | null): number {
	const beats = Number(time?.beats);
	const beatType = Number(time?.beatType);
	if (!beats || !beatType) {
		return 1;
	}
	const unit = 4 / beatType;
	return beatType >= 8 && beats > 3 && beats % 3 === 0 ? unit * 3 : unit;
}

/* The onset of each `unit`-long sign across a measure `length` beats long. */
function beatsAcross(length: number, unit: number): number[] {
	const beats: number[] = [];
	for (let beat = 0; beat < length - EPSILON; beat += unit) {
		beats.push(beat);
	}
	return beats;
}

/* Offsets from each endpoint, right and up in tenths (px at the document's staff
 * scale). Only a continuation's outgoing point uses x2/y2/offset2. */
export type BezierPoint = {
	x: number | null;
	y: number | null;
	offsetFraction?: number | null;
};
export type DocumentBezier = { start: BezierPoint; end: BezierPoint };

export function bezierPointOf(
	element: MElement,
	outgoing = false,
	scale?: (() => { divisions: number; beats: number } | null) | null,
): BezierPoint {
	const suffix =
		outgoing &&
		(element.tag === 'slur' || element.tag === 'tied') &&
		element.getAttribute('type') === 'continue'
			? '2'
			: '';
	const read = (name: string): number | null => {
		const value = element.getAttribute(name);
		return value !== null &&
			value.trim() !== '' &&
			Number.isFinite(Number(value))
			? Number(value)
			: null;
	};
	const x = read(`bezier-x${suffix}`);
	const y = read(`bezier-y${suffix}`);
	let offsetFraction: number | null = null;
	if (x === null) {
		const rawOffset = read(`bezier-offset${suffix}`);
		if (rawOffset !== null && scale) {
			const resolved = scale();
			if (resolved && resolved.divisions > 0 && resolved.beats > 0) {
				offsetFraction = rawOffset / (resolved.divisions * resolved.beats);
			}
		}
	}
	return offsetFraction !== null ? { x, y, offsetFraction } : { x, y };
}

/* mdom owns pairing and onset order, including across backup and system breaks. */
export function curveSegmentOf<
	T extends MElement & { members: T[]; partner: T | null; note?: Note },
>(
	marker: T,
	scaleOf?: (measure: Measure) => { divisions: number; beats: number },
): {
	end: T;
	bezier: DocumentBezier | null;
} | null {
	const span = marker.members;
	const opener = span[0];
	const closer =
		marker.getAttribute('type') === 'start' ? marker.partner : span.at(-1);
	// members includes every same-number marker between the paired ends, including
	// overlapping slurs in another voice. Only split at this span's continuations.
	const members = span.filter(
		(candidate) =>
			candidate === marker ||
			candidate === closer ||
			(candidate.getAttribute('type') === 'continue' &&
				candidate.members[0] === opener),
	);
	const end = members[members.indexOf(marker) + 1];
	if (!end) {
		return null;
	}
	const startScale =
		scaleOf && marker.note
			? () => scaleOf((marker.note as Note).measure)
			: null;
	const endScale =
		scaleOf && end.note ? () => scaleOf((end.note as Note).measure) : null;
	const startPoint = bezierPointOf(marker, true, startScale);
	const endPoint = bezierPointOf(end, false, endScale);
	const bezier = [
		startPoint.x,
		startPoint.y,
		startPoint.offsetFraction ?? null,
		endPoint.x,
		endPoint.y,
		endPoint.offsetFraction ?? null,
	].some((v) => v !== null)
		? { start: startPoint, end: endPoint }
		: null;
	return { end, bezier };
}

/** Whether diagonal system dividers print at the left and/or right margins above a system. */
export interface SystemDividers {
	left: boolean;
	right: boolean;
}

/** Score-wide `<defaults>` and per-measure `<print>` overrides for `<system-dividers>`. */
export interface SystemDividersPlan {
	forMeasure(measureIndex: number): SystemDividers;
}

/**
 * Normalize a MusicXML `@color` attribute (`#RRGGBB` or `#AARRGGBB`, alpha first) to a CSS
 * color string, or null when absent. Preserves paint-time Ink roles when callers fall back on null.
 * MuseScore exports 8-digit colors alpha-last (`#RRGGBBAA`), so scores whose
 * `<identification><encoding><software>` starts with `MuseScore` are read that way.
 */
export function colorOf(element: MElement | null | undefined): string | null {
	const raw = element?.getAttribute('color')?.trim();
	if (!raw) {
		return null;
	}
	if (/^#[0-9a-fA-F]{8}$/.test(raw)) {
		const [rgb, alpha] =
			element && isMuseScoreSoftware(element)
				? [raw.slice(1, 7), raw.slice(7, 9)]
				: [raw.slice(3), raw.slice(1, 3)];
		return alpha.toUpperCase() === 'FF' ? `#${rgb}` : `#${rgb}${alpha}`;
	}
	if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6})$/.test(raw)) {
		return raw;
	}
	return null;
}

const MUSE_SCORE_CACHE = new WeakMap<MElement, boolean>();

function isMuseScoreSoftware(element: MElement): boolean {
	let root = element;
	while (root.parent) {
		root = root.parent;
	}
	const cached = MUSE_SCORE_CACHE.get(root);
	if (cached !== undefined) {
		return cached;
	}
	const result = root
		.childrenNamed('identification')
		.flatMap((id) => id.childrenNamed('encoding'))
		.flatMap((enc) => enc.childrenNamed('software'))
		.some((sw) => /^\s*musescore\b/i.test(sw.text ?? ''));
	MUSE_SCORE_CACHE.set(root, result);
	return result;
}

function own<T>(
	table: Readonly<Record<string, T>>,
	key: string,
): T | undefined {
	return Object.hasOwn(table, key) ? table[key] : undefined;
}

function boundedWedgeSpread(raw: string | null): number | null {
	const value = Number.parseFloat(raw ?? '');
	if (!Number.isFinite(value) || value <= 0) {
		return null;
	}
	return Math.min(200, value);
}

/* The words `direction` prints, as the label of a line they lead into, or null without any. */
function lineLabelOf(direction: Direction): LineLabel | null {
	const words = direction.wordsElements.filter(
		(element) => isPrinted(element) && element.text?.trim(),
	);
	return words.length > 0
		? {
				text: words
					.map((element) => element.text)
					.join('')
					.trim(),
				words,
			}
		: null;
}

/* Whether `direction` is tempo text a metronome mark elsewhere may join: words that set the
 * playback tempo, are marked a directive, are set in the bold type tempo marks take, or name a
 * tempo. Boxed words are section labels, and jumps ("D.C. al Coda") are bold without being one. */
function isTempoText(direction: Direction): boolean {
	const words = direction.wordsElements.filter(
		(element) => isPrinted(element) && element.text?.trim(),
	);
	if (
		words.length === 0 ||
		direction.metronomes.length > 0 ||
		direction.dynamics.length > 0 ||
		direction.dashes.length > 0 ||
		direction.brackets.length > 0 ||
		words.some((element) => {
			const enclosure = element.getAttribute('enclosure');
			return enclosure !== null && enclosure !== 'none';
		})
	) {
		return false;
	}
	const text = words.map((element) => element.text).join('');
	if (JUMP_WORDS.test(text)) {
		return false;
	}
	return (
		direction.soundTempo !== null ||
		direction.getAttribute('directive') === 'yes' ||
		words.some((element) => element.getAttribute('font-weight') === 'bold') ||
		TEMPO_WORDS.test(text)
	);
}

const JUMP_WORDS = /\b(d\. ?[cs]\.|da capo|dal segno|fine|(to )?coda|segno)/i;
const TEMPO_WORDS =
	/\b(tempo|grave|larg(o|hetto|amente)|lento|adagi(o|etto)|andant(e|ino)|moderato|allegr(o|etto)|viva(ce|cissimo)|prest(o|issimo)|langsam|schnell|lebhaft)\b/i;

/** True unless `element` explicitly sets `print-object="no"`. */
export function isPrinted(element: MElement | null | undefined): boolean {
	return element?.getAttribute('print-object') !== 'no';
}

/** Color of a `<barline>` or its `<bar-style>` child, CSS-normalized, or null. */
export function barlineColorOf(
	barline: Barline | null | undefined,
): string | null {
	return colorOf(barline?.child('bar-style')) ?? colorOf(barline);
}
