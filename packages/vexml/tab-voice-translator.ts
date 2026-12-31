import type { Chord, Note, Part, WavyLine } from '@stringsync/mdom';
import {
	Element,
	GhostNote,
	GraceNoteGroup,
	GraceTabNote,
	Stem,
	type StemmableNote,
	TabNote,
	Vibrato,
} from 'vexflow/core';
import { AfterGraceGroup } from './after-grace-group';
import type { TabStemPlacement } from './config';
import {
	TAB_FRET_SCALE,
	TAB_GRACE_SCALE,
	TAB_GRACE_SPACING,
} from './constants';
import type { DurationTranslator } from './duration-translator';
import { GraceHostGhostNote } from './grace-host-ghost-note';
import { PartialFretTabNote } from './partial-fret-tab-note';
import type { ScoreReader } from './score-reader';
import { StaveFactory } from './stave-factory';
import { bendLabel, TabBend } from './tab-bend';
import { attachTabOnlyPlayingMarks } from './tab-playing-marks';
import { TabRestNote } from './tab-rest-note';
import { TabStemDot } from './tab-stem-dot';
import { TabTextAnnotation } from './tab-text-annotation';

/*
 * French lute tablature fret letters: fret 0 = a, 1 = b, ..., 8 = i, 9 = k (skipping 'j',
 * which Renaissance tablature merges with 'i').
 */
const LETTER_FRETS = 'abcdefghiklmnopqrstuvwxyz';

/*
 * Where a note sits on the fretboard when `<technical>` doesn't say. Some exporters give a
 * tab note only its pitch, leaving the string/fret to be derived from the staff tuning.
 * Without this it would print fret 0 on string 1 no matter what it sounds.
 *
 * Pick the highest string the note is reachable on, i.e. the smallest non-negative fret:
 * that is the ordinary first-position fingering and matches what MuseScore derives. A note
 * below every open string is unplayable as written; put it on the lowest string at fret 0
 * rather than dropping it, so the tab still shows something at that tick.
 *
 * `tuning` is indexed by string - 1 (see stringTuning). An explicit `<string>` wins; only
 * its fret is derived, so a hand-fingered voicing keeps the string the editor chose.
 */
const STEP_SEMITONES: Record<string, number> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

type FretElement = Element & { fontWeight: string };

/*
 * Translates one voice's mdom chords to the vexflow tickables that draw them on a tablature
 * staff: a TabNote per struck chord, sized and styled for the fret digits, with the rests and
 * held notes tab convention leaves unprinted reserved as invisible time.
 *
 * Separate from ChordTranslator because almost nothing carries over: a tab note has no clef,
 * key, accidental or notehead, and its digits are restyled through vexflow internals the
 * notation path never touches.
 */
export class TabVoiceTranslator {
	private readonly multiNoteWavyStarts = new WeakMap<
		Part,
		ReadonlySet<WavyLine>
	>();

	constructor(
		private readonly durations: DurationTranslator,
		private readonly reader: ScoreReader,
		// Whether/where TabNotes are built with stems (and flags/beams). See Config.tabStemPlacement.
		private readonly tabStemPlacement: TabStemPlacement,
	) {}

	/** Whether TabNotes on this translator are built with rhythm stems. */
	hasStems(): boolean {
		return this.tabStemPlacement !== 'none';
	}

	/* The held tail of a tie: the string isn't re-struck, so guitar tab omits its fret. */
	private isHeld(note: Chord['notes'][number]): boolean {
		return this.reader.tiesOf(note).some((tie) => tie.tieType === 'stop');
	}

	/*
	 * A tab voice's tickables: one TabNote per non-rest chord, in onset order. Grace
	 * chords steal no time, so like VoiceTranslator.tickables they're held aside and
	 * attached to the next real note as a GraceNoteGroup modifier (drawn just left of
	 * it). A rest reserves its duration with invisible GhostNotes rather than a drawn
	 * rest glyph (tab convention omits rests), because without that reserved time, a tab note
	 * after a rest slides left and falls out of vertical alignment with the notation
	 * stave it's formatted against. `record` captures each chord's lead -> TabNote for
	 * later hammer-on/pull-off resolution; the layout pass reuses this to size tab
	 * measures and passes none. `tuning` is the staff's open-string pitches, used to
	 * derive the string/fret of a note whose `<technical>` omits them (see positions()).
	 * `recordGhost` captures where each unprinted rest or held note begins. It is separate
	 * from `record`, whose notes have their ticks rescaled by the tuplets they belong to.
	 */
	tickables(
		chords: Chord[],
		tuning: number[] | null,
		opts: TabTickablesOptions = {},
	): StemmableNote[] {
		const { record, recordGhost, notationScale = 1, tabOnly = false } = opts;
		const tickables: StemmableNote[] = [];
		let pendingGrace: { note: GraceTabNote; lead: Note }[] = [];
		let lastNonGraceIndex = -1;
		for (let i = chords.length - 1; i >= 0; i--) {
			if (!chords[i]?.lead.isGrace) {
				lastNonGraceIndex = i;
				break;
			}
		}
		const hasTrailingGrace =
			lastNonGraceIndex >= 0 && lastNonGraceIndex < chords.length - 1;
		// A lone whole, breve, or explicit measure rest fills the whole measure; center it.
		const soleLead = chords.filter((c) => !c.lead.isGrace).map((c) => c.lead);
		const lone = soleLead.length === 1 ? soleLead[0] : undefined;
		const loneCode = lone?.isRest ? this.durations.code(lone) : undefined;
		const centerWholeRest =
			Boolean(lone?.isMeasureRest) || loneCode === 'w' || loneCode === '1/2';
		const attachLeadingGraces = (host: StemmableNote) => {
			if (pendingGrace.length === 0) {
				return;
			}
			// No beamNotes() unlike the standard-notation path: tab grace notes have no
			// stem to anchor a beam, so beaming floats it off the staff; they render as
			// plain small fret numbers.
			const group = new GraceNoteGroup(pendingGrace.map((g) => g.note));
			// preFormat now so the width pad survives format()'s preFormatted guard.
			group.preFormat();
			group.setWidth(group.getWidth() + TAB_GRACE_SPACING * notationScale);
			host.addModifier(group, 0);
			// Record grace leads too so a slur from a grace note to its main note
			// resolves in buildHammerPulls (the GraceTabNote is a valid tie endpoint).
			for (const g of pendingGrace) {
				record?.(g.lead, g.note);
			}
			pendingGrace = [];
		};
		for (const [index, chord] of chords.entries()) {
			if (chord.lead.isGrace) {
				pendingGrace.push({
					note: this.tabGrace(chord, tuning, notationScale),
					lead: chord.lead,
				});
				continue;
			}
			// A rest or wholly tied-into (held) chord re-strikes no string, so guitar tab
			// convention omits every fret. Reserve its time with invisible ghosts (keeping
			// the tab aligned with the notation stave, which still draws the rests and tied
			// noteheads) rather than printing anything, unless a held note carries a <bend>,
			// in which case build a hidden-fret TabNote so only the bend draws from that string.
			const allHeld =
				!chord.lead.isRest && chord.notes.every((note) => this.isHeld(note));
			const hasHeldBend =
				allHeld &&
				chord.notes.some((note) => this.reader.bendOf(note) !== null);
			if (
				chord.lead.isRest &&
				this.hasStems() &&
				chord.lead.printObject !== false
			) {
				const rest = new TabRestNote({
					duration: this.durations.code(chord.lead),
					dots: chord.lead.isMeasureRest ? 0 : this.reader.dotsOf(chord.lead),
					alignCenter: centerWholeRest,
					notationScale,
				});
				attachLeadingGraces(rest);
				tickables.push(rest);
				record?.(chord.lead, rest);
				recordGhost?.(chord.lead, rest);
				continue;
			}
			if (chord.lead.isRest || (allHeld && !hasHeldBend)) {
				const needsLeadingHost = pendingGrace.length > 0;
				const needsTrailingHost =
					hasTrailingGrace && index === lastNonGraceIndex;
				if (chord.lead.timeModification) {
					// A tuplet rest or held note needs one duration-coded ghost so
					// buildTuplets and unbracketed time-modification scaling rescale its
					// ticks: a tuplet-sized hole isn't dyadic, so pushHeldTime would drop
					// a sub-128th remainder and drift every fret after it.
					const struct = {
						duration: this.durations.code(chord.lead),
						dots: this.reader.dotsOf(chord.lead),
					};
					const ghost =
						needsLeadingHost || needsTrailingHost
							? new GraceHostGhostNote(struct)
							: new GhostNote(struct);
					attachLeadingGraces(ghost);
					tickables.push(ghost);
					record?.(chord.lead, ghost);
					recordGhost?.(chord.lead, ghost);
				} else {
					// Outside a tuplet, keep the dyadic gap-fill: collapsing a compound duration
					// (e.g. a dotted held note) into one ghost would shift the softmax spacing of
					// neighboring notes (see grace_spacing).
					const firstGhost = this.pushHeldTime(
						chord.lead,
						tickables,
						recordGhost,
						needsLeadingHost,
						needsTrailingHost,
					);
					if (firstGhost) {
						attachLeadingGraces(firstGhost);
					}
				}
				continue;
			}
			const tabNote = this.tabChord(chord, tuning, notationScale, tabOnly);
			attachLeadingGraces(tabNote);
			record?.(chord.lead, tabNote);
			tickables.push(tabNote);
		}
		if (pendingGrace.length > 0) {
			const host = tickables.at(-1);
			if (host) {
				const group = new AfterGraceGroup(pendingGrace.map((g) => g.note));
				group.preFormat();
				host.addModifier(group, 0);
				for (const g of pendingGrace) {
					record?.(g.lead, g.note);
				}
			}
		}
		return tickables;
	}

	private pushHeldTime(
		lead: Note,
		tickables: StemmableNote[],
		recordGhost?: (lead: Note, ghost: StemmableNote) => void,
		hostFirst = false,
		hostLast = false,
	): GhostNote | undefined {
		const ghosts = this.durations.ghostNotes(lead.beats ?? 0);
		if (ghosts.length > 0) {
			if (hostFirst) {
				const first = ghosts[0];
				if (first) {
					ghosts[0] = new GraceHostGhostNote({
						duration: first.getDuration(),
					});
				}
			}
			if (hostLast) {
				const lastIndex = ghosts.length - 1;
				const last = ghosts[lastIndex];
				if (last && !(last instanceof GraceHostGhostNote)) {
					ghosts[lastIndex] = new GraceHostGhostNote({
						duration: last.getDuration(),
					});
				}
			}
		}
		tickables.push(...ghosts);
		if (ghosts[0]) {
			recordGhost?.(lead, ghosts[0]);
		}
		return ghosts[0];
	}

	/*
	 * Build a vexflow TabNote for one chord on a tablature stave: each member's
	 * <string>/<fret> becomes a position (string 1 = highest-pitched). Tab notes carry
	 * no clef or accidentals, just the fret numbers stacked on their strings, plus any
	 * bend/vibrato/annotation modifiers from <notations>, and a rhythm stem when
	 * tabStemPlacement asks for one and the note isn't <stem>none</stem>.
	 */
	private tabChord(
		chord: Chord,
		tuning: number[] | null,
		notationScale: number,
		tabOnly = false,
	): TabNote {
		const lead = chord.lead;
		const duration = this.durations.code(lead);
		const activeNotes = this.displayedNotes(chord);
		const hiddenIndices = new Set<number>();
		for (const [index, note] of activeNotes.entries()) {
			if (this.isHeld(note)) {
				hiddenIndices.add(index);
			}
		}
		const allHidden = hiddenIndices.size === activeNotes.length;
		const noteStruct = {
			positions: this.positionsFor(chord, activeNotes, tuning, hiddenIndices),
			duration,
			// Count the dot(s) in the note's ticks (as the notation path does) so a dotted
			// tab note isn't a tick-position short and drift out of alignment with the
			// notation stave it's formatted against. Tab omits the drawn dot glyph.
			dots: this.reader.dotsOf(lead),
			stemDirection: this.tabStemPlacement === 'above' ? Stem.UP : Stem.DOWN,
		};
		const drawStem =
			!allHidden && this.tabStemPlacement !== 'none' && lead.stem !== 'none';
		const tabNote =
			hiddenIndices.size > 0
				? new PartialFretTabNote(noteStruct, drawStem, hiddenIndices)
				: new TabNote(noteStruct, drawStem);
		this.styleFrets(tabNote, TAB_FRET_SCALE * notationScale, hiddenIndices);
		if (drawStem && noteStruct.dots > 0) {
			const stemDot = new TabStemDot(noteStruct.dots, notationScale);
			tabNote.addModifier(stemDot, 0);
			const dotSpan = stemDot.dotSpanWidth();
			if (dotSpan > tabNote.getRightDisplacedHeadPx()) {
				tabNote.setRightDisplacedHeadPx(dotSpan);
			}
		}
		this.addTabModifiers(
			tabNote,
			chord,
			activeNotes,
			allHidden,
			tabOnly,
			notationScale,
		);
		return tabNote;
	}

	/*
	 * A grace TabNote (small fret numbers) for one grace chord, grouped onto the real
	 * note it precedes by tickables. GraceTabNote already applies vexflow's grace fontScale
	 * (2/3), so divide it out to land cleanly on TAB_GRACE_SCALE of the main fret size.
	 */
	private tabGrace(
		chord: Chord,
		tuning: number[] | null,
		notationScale: number,
	): GraceTabNote {
		const duration = this.durations.code(chord.lead);
		const grace = new GraceTabNote({
			positions: this.positions(chord, tuning),
			duration,
		});
		this.styleFrets(
			grace,
			TAB_FRET_SCALE * (TAB_GRACE_SCALE / grace.getFontScale()) * notationScale,
		);
		return grace;
	}

	/*
	 * Each chord member's <string>/<fret> as a vexflow tab position (string 1 =
	 * highest-pitched, an open string is fret 0). A natural harmonic is notated as the fret
	 * in angle brackets, e.g. <12>; vexflow renders the fret string verbatim.
	 *
	 * A member with no <technical> carries only a pitch; `tuning` (the staff's
	 * <staff-tuning>, null when it declares none) derives its string/fret: see
	 * derivePosition.
	 *
	 * A tie-stop fret is the held tail of a tie: the string isn't re-struck, so guitar tab
	 * convention omits its number (unlike a slur/hammer-on/pull-off, which changes fret and
	 * is drawn). Filter those out; a wholly-held chord never reaches here (tickables
	 * replaces it with a ghost note), but keep an all-members fallback so the grace path (which
	 * also calls this) can never hand vexflow an empty position list.
	 */
	/*
	 * Chord members that get a TabNote position: every struck note, plus any held
	 * (tie-stop) note that carries a <bend> (so its bend anchors on its string with its
	 * fret hidden). Falls back to all members so the grace path never passes an empty list.
	 */
	private displayedNotes(chord: Chord): Chord['notes'] {
		const active = chord.notes.filter(
			(note) => !this.isHeld(note) || this.reader.bendOf(note) !== null,
		);
		return active.length > 0 ? active : chord.notes;
	}

	private positions(chord: Chord, tuning: number[] | null) {
		const struck = chord.notes.filter((note) => !this.isHeld(note));
		const notes = struck.length > 0 ? struck : chord.notes;
		return this.positionsFor(chord, notes, tuning);
	}

	private positionsFor(
		chord: Chord,
		notes: Chord['notes'],
		tuning: number[] | null,
		hiddenIndices?: ReadonlySet<number>,
	) {
		const letters =
			StaveFactory.effectiveStaffDetails(chord.lead.measure, chord.lead.staff)
				?.showFrets === 'letters';
		const formatFret = (fret: number): string | number => {
			if (!letters) {
				return fret;
			}
			return fret >= 0 && fret < LETTER_FRETS.length
				? (LETTER_FRETS[fret] ?? fret)
				: fret;
		};
		return notes.map((note, index) => {
			const derived =
				tuning && note.fret == null ? this.derivePosition(note, tuning) : null;
			const str = note.string ?? derived?.str ?? 1;
			if (hiddenIndices?.has(index)) {
				return { str, fret: '' };
			}
			const fret = note.fret ?? derived?.fret ?? 0;
			const displayFret = formatFret(fret);
			// A dead note (<notehead>x</notehead>) prints "X" on its string instead of a fret;
			// a harmonic angle-brackets its fret. vexflow renders the fret string verbatim.
			let fretText: string | number = displayFret;
			if (note.notehead?.value === 'x') {
				// A dingbat "✕" (U+2715), not an ASCII "X": the notation font (Bravura) draws an
				// ornate glyph for "X" and would win the CSS font fallthrough, but it lacks this
				// dingbat, so the fret falls through to the plain text font like the fret digits do.
				fretText = '✕';
			} else if (note.isHarmonic) {
				fretText = `<${displayFret}>`;
			} else if (note.notehead?.parentheses) {
				// A ghost/optional fret reads as "(2)". vexflow renders the fret string verbatim.
				fretText = `(${displayFret})`;
			}
			return { str, fret: fretText };
		});
	}

	private derivePosition(
		note: Chord['notes'][number],
		tuning: number[],
	): { str: number; fret: number } | null {
		const pitch = note.pitch;
		if (!pitch) {
			return null;
		}
		const midi = this.midiOf(pitch.step, pitch.octave, pitch.alter ?? 0);
		if (note.string != null) {
			const open = tuning[note.string - 1];
			return open == null
				? null
				: { str: note.string, fret: Math.max(0, midi - open) };
		}
		let best: { str: number; fret: number } | null = null;
		for (const [index, open] of tuning.entries()) {
			const fret = midi - open;
			if (fret >= 0 && (best === null || fret < best.fret)) {
				best = { str: index + 1, fret };
			}
		}
		return best ?? { str: tuning.length, fret: 0 };
	}

	private midiOf(step: string, octave: number, alter: number): number {
		return (
			(octave + 1) * 12 + (STEP_SEMITONES[step.toUpperCase()] ?? 0) + alter
		);
	}

	/*
	 * Attach tablature articulations to a TabNote, reading straight from <notations>:
	 * every chord member's <bend> (anchored to its own string index), the lead's
	 * free-text <other-technical>, and single-note <ornaments><wavy-line> vibratos
	 * (unpaired starts or same-chord start+stop, read from every chord member). Multi-note
	 * paired vibrato spans resolve in TabVibratoBuilder so they cross barlines, ties, and
	 * system breaks. All modifiers attached here size measures during the layout pass.
	 * (<harmonic> is drawn as an angle-bracketed fret in positions(), not a modifier.)
	 */
	private addTabModifiers(
		tabNote: TabNote,
		chord: Chord,
		notes: Chord['notes'],
		allHidden: boolean,
		tabOnly: boolean,
		notationScale: number,
	): void {
		const lead = chord.lead;
		for (const [index, note] of notes.entries()) {
			const bend = this.reader.bendOf(note);
			if (bend) {
				tabNote.addModifier(
					new TabBend(bendLabel(bend.semitones), bend),
					index,
				);
			}
		}
		if (allHidden) {
			return;
		}
		const noteWidth = (tabNote as unknown as { width: number }).width;
		for (const other of lead.otherTechnical) {
			if (other) {
				tabNote.addModifier(this.tabAnnotation(other, noteWidth), 0);
			}
		}
		const multiNote = this.multiNoteWavyStartsOf(lead.measure?.part);
		const hasSingleNoteVibrato = chord.notes.some((member) =>
			member.wavyLines.some(
				(w) => w.wavyLineType === 'start' && !multiNote.has(w),
			),
		);
		if (hasSingleNoteVibrato) {
			tabNote.addModifier(new Vibrato(), 0);
		}
		if (tabOnly && !this.hidesNotations(lead)) {
			attachTabOnlyPlayingMarks(
				tabNote,
				chord,
				notes,
				this.reader,
				notationScale,
			);
		}
	}

	private hidesNotations(note: Note): boolean {
		const groups = note.childrenNamed('notations');
		return (
			groups.length > 0 &&
			groups.every((group) => group.getAttribute('print-object') === 'no')
		);
	}

	private multiNoteWavyStartsOf(part: Part | undefined): ReadonlySet<WavyLine> {
		if (!part) {
			return new Set();
		}
		const cached = this.multiNoteWavyStarts.get(part);
		if (cached) {
			return cached;
		}
		const result = new Set<WavyLine>();
		const open = new Map<string, { wavy: WavyLine; chordId: number }>();
		let chordId = 0;
		const lastChordByStaffVoice = new Map<string, number>();
		for (const measure of part.measures) {
			lastChordByStaffVoice.clear();
			for (const note of measure.notes) {
				const svKey = `${note.staff}:${note.voice}`;
				let id = lastChordByStaffVoice.get(svKey);
				if (!note.isChordMember || id === undefined) {
					id = ++chordId;
					lastChordByStaffVoice.set(svKey, id);
				}
				if (note.wavyLines.length === 0) {
					continue;
				}
				for (const wavy of note.wavyLines) {
					const key = `${note.staff}:${wavy.number}`;
					if (wavy.wavyLineType === 'stop') {
						const prev = open.get(key);
						if (prev && prev.chordId !== id) {
							result.add(prev.wavy);
							open.delete(key);
						}
					}
				}
				for (const wavy of note.wavyLines) {
					const key = `${note.staff}:${wavy.number}`;
					if (wavy.wavyLineType === 'start') {
						open.set(key, { wavy, chordId: id });
					} else if (wavy.wavyLineType === 'stop') {
						const prev = open.get(key);
						if (prev && prev.chordId === id) {
							open.delete(key);
						}
					}
				}
			}
		}
		this.multiNoteWavyStarts.set(part, result);
		return result;
	}

	/*
	 * A tab-stave text Annotation (palm mute "P.M.", "Slap", "Pop", …), pinned cleanly above
	 * the top TAB line and any string-1 fret digits by SystemFormatter.pinTabAnnotations.
	 */
	private tabAnnotation(text: string, noteWidth: number): TabTextAnnotation {
		const annotation = new TabTextAnnotation(text);
		// Keep xShift for unpinned fallback paths; pinned draw centers directly on the fret x.
		annotation.setXShift(noteWidth / 2);
		return annotation;
	}

	/*
	 * Restyle a TabNote's fret digits in place. VexFlow has no public API to set the
	 * 'TabNote.text' metric globally (Metrics isn't exported), so override each fret Element
	 * built in the constructor; fretElement is protected, hence the cast. Resizing rebuilds
	 * each digit's vertical centering and the note width off the new glyphs so the formatter
	 * reserves the right horizontal space. Grace notes pass a smaller scale.
	 */
	private styleFrets(
		tabNote: TabNote | GraceTabNote,
		scale: number,
		hiddenIndices?: ReadonlySet<number>,
	): void {
		const note = tabNote as unknown as {
			fretElement: FretElement[];
			width: number;
		};
		let width = 0;
		for (const [index, el] of note.fretElement.entries()) {
			if (hiddenIndices?.has(index)) {
				continue;
			}
			if (el.getText().includes('<')) {
				this.styleHarmonicFret(el, scale);
			} else {
				this.boldFret(el, scale);
			}
			width = Math.max(el.getWidth(), width);
		}
		note.width = width;
	}

	/*
	 * A natural harmonic fret reads as "<12>": the angle brackets stay thin/unbolded while the
	 * fret number inside is bold like an ordinary fret. VexFlow draws one fillText per Element,
	 * so a single element can't mix weights; make the parent hold the bold digits and hang the
	 * two thin brackets off it as child Elements (renderText draws children with their own
	 * font). The pieces lay out left-to-right within the parent's reported width, which
	 * drawPositions centers on the note x and clears the staff line behind.
	 */
	private styleHarmonicFret(el: FretElement, scale: number): void {
		el.setText(el.getText().replace(/[<>]/g, ''));
		this.boldFret(el, scale);
		const fontSize = el.fontSizeInPoints;
		const open = this.harmonicBracket('<', fontSize);
		const close = this.harmonicBracket('>', fontSize);
		const openWidth = open.getWidth();
		const digitsWidth = el.getWidth();
		open.setX(0);
		el.setXShift(openWidth);
		close.setX(openWidth + digitsWidth);
		el.addChild(open);
		el.addChild(close);
		// Set width last: any font/text change reinvalidates and would recompute it to the bare
		// digit width, dropping the brackets from centering and the cleared background.
		el.setWidth(openWidth + digitsWidth + close.getWidth());
	}

	/*
	 * One thin (non-bold) angle bracket, sized to match the bolded digits it flanks. Mirrors
	 * VexFlow's TabNote.tabToElement so it picks up the default 'TabNote.text' font. The +1
	 * drops the bracket a pixel below dead-center so it sits optically level with the heavier
	 * bold digits (the thin glyph otherwise reads as floating high).
	 */
	private harmonicBracket(glyph: '<' | '>', fontSizeInPoints: number): Element {
		const el = new Element('TabNote.text');
		el.setText(glyph);
		el.setFontSize(fontSizeInPoints);
		el.setYShift(el.getHeight() / 2 + 1);
		return el;
	}

	private boldFret(el: FretElement, scale: number): void {
		el.fontWeight = 'bold';
		el.setFontSize(el.fontSizeInPoints * scale);
		el.setYShift(el.getHeight() / 2);
	}
}

/** Settings for TabVoiceTranslator.tickables; every one has a default. */
export interface TabTickablesOptions {
	record?: (lead: Note, tickable: StemmableNote) => void;
	/* Print tuplet brackets on this stave, so its rests need tickables to span. */
	showTabTuplets?: boolean;
	/* Called with each unprinted rest or held note (or drawn TAB rest) and its tickable. */
	recordGhost?: (lead: Note, ghost: StemmableNote) => void;
	/* The stave's share of full size (`<staff-size>`), which its frets draw at. */
	notationScale?: number;
	/* True when no notation stave is visible above this TAB stave, enabling TAB-only playing marks. */
	tabOnly?: boolean;
}
