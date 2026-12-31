import { type Chord, MElement, Measure, type Note } from '@stringsync/mdom';
import {
	Accidental,
	Dot,
	type Element,
	GraceNote,
	Modifier,
	Parenthesis,
	StaveNote,
	type StaveNoteStruct,
	Stem,
	VexFlow,
} from 'vexflow/core';
import { AlteredUnisonNote } from './altered-unison-note';
import { Appearance } from './appearance';
import { ChordDot } from './chord-dot';
import { ChordParenthesis } from './chord-parenthesis';
import { STAVE_LINE_DISTANCE } from './constants';
import {
	CUE_HEAD_SCALE,
	GRACE_CUE_HEAD_SCALE,
	isCueSized,
	isGraceCueSized,
	isLargeNote,
	LARGE_HEAD_SCALE,
} from './cue-note';
import type { DurationTranslator } from './duration-translator';
import { extraFlagStemPx } from './flag-stem';
import { isDiamondHarmonic, isTouchingPitchHarmonic } from './harmonic-kind';
import { isSameSpellingTie } from './inferred-accidentals';
import { InvisibleStaveNote } from './invisible-stave-note';
import { LowerVoiceDot } from './lower-voice-dot';
import { staffMiddleLine, stemFromKeyLines } from './middle-line-stem';
import type { NotationTranslator } from './notation-translator';
import { resolveCustomNoteheadGlyph } from './notehead-glyphs';
import { NoteheadText, type NoteheadTextRun } from './notehead-text';
import { RestParenthesis } from './rest-parenthesis';
import { colorOf, type NoteStyle, type ScoreReader } from './score-reader';
import { UnisonAccidental } from './unison-accidental';
import { VexmlGraceNote } from './vexml-grace-note';
import { VexmlStaveNote } from './vexml-stave-note';
import { wedgeRoomOf } from './wedge-room';

type VexmlNote = VexmlStaveNote | VexmlGraceNote;

/*
 * Translates one mdom chord (a lead note plus any <chord/> members) to the vexflow StaveNote
 * that draws it: its keys, noteheads, accidentals, dots, stem, and (in a later pass, once the
 * beams are settled) its colors. What hangs OFF the note once it exists (articulations,
 * ornaments, lyrics) is NotationTranslator's half.
 */
export class ChordTranslator {
	// Each note's vexflow key, spelled once: the layout and both draw passes build every note.
	private readonly keys = new Map<Note, string>();
	private readonly wedgeRooms = new WeakMap<
		Measure,
		ReadonlyMap<Note, number>
	>();
	// Each clef's middle-line key (see middleKey).
	private readonly middleKeys = new Map<string, string>();

	private appearance = Appearance.NONE;

	constructor(
		private readonly durations: DurationTranslator,
		private readonly notations: NotationTranslator,
		private readonly reader: ScoreReader,
	) {}

	useAppearance(appearance: Appearance): void {
		this.appearance = appearance;
	}

	private reserveWedgeRoom(note: StaveNote, lead: Note): void {
		const measure = lead.closest(Measure);
		if (!(note instanceof VexmlStaveNote) || !measure) {
			return;
		}
		let rooms = this.wedgeRooms.get(measure);
		if (!rooms) {
			rooms = wedgeRoomOf(this.reader, measure);
			this.wedgeRooms.set(measure, rooms);
		}
		note.wedgeRoom = rooms.get(lead) ?? 0;
	}

	/* The held tail of a tie: the note sounds on, but nothing about it is struck again. */
	private isHeld(note: Chord['notes'][number]): boolean {
		return this.reader.tiesOf(note).some((tie) => tie.tieType === 'stop');
	}

	/*
	 * Build a vexflow StaveNote for one chord (a lead note plus any <chord/> members;
	 * a single note is a one-member chord). Rests render as a centered rest glyph;
	 * grace notes (no <duration>) become small GraceNotes, slashed for an
	 * acciaccatura, which VoiceTranslator.tickables groups onto their host note; pitched
	 * notes stack their keys and carry each member's printed accidental, dots, stem
	 * direction, and articulations.
	 */
	staveNote(chord: Chord, clef: string, opts: VexflowChordOptions): StaveNote {
		const { octaveShift = 0 } = opts;
		const lead = chord.lead;
		// A hidden note builds as an InvisibleStaveNote: same formatting, no glyphs drawn.
		// ponytail: hiding is read off the lead only, so a chord with a mix of hidden and
		// visible members draws all of them; add per-notehead hiding if a fixture needs it.
		// A note a <beat-repeat> or <slash> stands in for is hidden the same way.
		const visible = lead.printObject && !opts.styled?.hidden;
		const NoteClass = visible ? VexmlStaveNote : InvisibleStaveNote;
		if (lead.isRest) {
			const cue = visible && isCueSized(lead);
			const struct = this.struct(chord, clef, opts);
			const rest = cue ? new VexmlGraceNote(struct) : new NoteClass(struct);
			this.dressRest(rest);
			if (rest instanceof VexmlGraceNote) {
				const customScale = this.appearance.noteSize(
					isGraceCueSized(lead) ? 'grace-cue' : 'cue',
				);
				if (customScale !== null) {
					rest.applyCustomScale(customScale);
				}
			} else if (visible && isLargeNote(lead)) {
				const largeScale =
					this.appearance.noteSize('large') ?? LARGE_HEAD_SCALE;
				for (const head of rest.noteHeads) {
					head.setFontSize(rest.fontSizeInPoints * largeScale);
				}
			}
			this.hideSpacing(rest, lead);
			this.reserveWedgeRoom(rest, lead);
			this.attachSign(rest, opts);
			this.addParentheses(rest, chord);
			if (!lead.isMeasureRest) {
				this.addDots(rest, chord);
			}
			this.notations.attachRest(rest, chord);
			return rest;
		}
		if (lead.isGrace) {
			// Behind Bars pp. 126–127: single-voice grace notes always stem up regardless of
			// stave position, while on a multi-voice stave the lower voice takes down-stems
			// (via defaultStem). An explicit <stem> in the MusicXML still wins.
			const direction = this.stemOf(lead, opts.defaultStem);
			const grace = new VexmlGraceNote({
				keys: chord.notes.map((note) => this.vexflowKey(note, opts.staffLines)),
				duration: this.durations.code(lead),
				// Without this vexflow falls back to 'treble' and a grace on any other stave
				// lands at the wrong staff position: a bass-clef G3 grace drops below the
				// stave on ledger lines instead of sitting on the top space.
				clef,
				octaveShift,
				// slash="yes" on the <grace> element marks an acciaccatura (a stroke
				// through the stem/flag); its absence is a plain appoggiatura.
				slash: lead.graceSlash && lead.stem !== 'none',
				stemDirection: direction ? STEM[direction] : Stem.UP,
			});
			this.applyStemNone(grace, lead);
			this.hideNoneNoteheads(grace, chord);
			this.applyCustomNoteheads(grace, chord);
			const graceScale = this.appearance.noteSize(
				isGraceCueSized(lead) ? 'grace-cue' : 'grace',
			);
			if (graceScale !== null) {
				grace.applyCustomScale(graceScale);
			}
			this.addAccidentals(grace, chord);
			this.addParentheses(grace, chord);
			this.notations.attachGrace(grace, chord);
			return grace;
		}
		// A cue note is a GraceNote that keeps its duration: vexflow sizes the head, stem,
		// flag, dots and accidentals of that category at two thirds, and a grace group is
		// only formed by VoiceTranslator for notes mdom calls grace. When only some members
		// of a chord are cue-sized (e.g. an inline ossia alternative pitch sharing a stem
		// with a full-sized preferred pitch), keep a full-sized StaveNote and scale only
		// the cue-sized noteheads and their modifiers.
		const struct = this.struct(chord, clef, opts);
		const cue = visible && chord.notes.every(isCueSized);
		const stemless =
			lead.stem === 'none' || !StaveNote.getGlyphProps(struct.duration).stem;
		const groups =
			visible && !opts.slashed && !cue ? alteredUnisons(chord) : [];
		let staveNote: VexmlNote;
		if (cue) {
			staveNote = new VexmlGraceNote(struct);
		} else if (stemless && groups.length > 0) {
			staveNote = new AlteredUnisonNote(struct, groups);
		} else {
			staveNote = new NoteClass(struct);
		}
		if (
			lead.stem === 'double' &&
			!stemless &&
			staveNote instanceof VexmlStaveNote
		) {
			staveNote.doubleStem = true;
		}
		this.hideSpacing(staveNote, lead);
		this.reserveWedgeRoom(staveNote, lead);
		this.attachSign(staveNote, opts);
		if (opts.slashed) {
			// Rhythmic slash notation: one slash on the middle line, carrying no pitch to spell.
			const slash = this.slashGlyph(chord);
			if (staveNote.keyProps[0]) {
				staveNote.keyProps[0].code = slash;
			}
			staveNote.noteHeads[0]?.setText(slash);
		} else {
			staveNote.keyAlters = chord.notes.map((note) => note.pitch?.alter);
			this.applyCustomNoteheads(staveNote, chord);
			if (cue && staveNote instanceof VexmlGraceNote) {
				const cueScale = this.appearance.noteSize(
					isGraceCueSized(lead) ? 'grace-cue' : 'cue',
				);
				if (cueScale !== null) {
					staveNote.applyCustomScale(cueScale);
				}
			} else if (!cue) {
				this.applyNoteHeadScales(staveNote, chord);
			}
			this.addAccidentals(staveNote, chord, groups, opts);
			if (staveNote instanceof AlteredUnisonNote) {
				staveNote.calcNoteDisplacements();
			}
			this.addParentheses(staveNote, chord);
			this.addLevel(staveNote, chord);
			this.addNoteheadText(staveNote, chord);
		}
		this.addDots(
			staveNote,
			chord,
			!opts.multipleVoices,
			!!opts.multipleVoices && staveNote.getStemDirection() === Stem.DOWN,
		);
		if (
			visible &&
			!cue &&
			!opts.multipleVoices &&
			chord.notes.length === 1 &&
			StaveNote.getGlyphProps(struct.duration).codeFlagUp === undefined &&
			Dot.getDots(staveNote).length > 0
		) {
			// VexFlow starts right-hand modifiers 2 px past the head. Reserve the
			// rest of the half-space in the first-dot indent so formatting sees it
			// and the intervals between successive dots stay the same.
			staveNote.extraDotGap = Math.max(
				0,
				(opts.staffSpace ?? STAVE_LINE_DISTANCE) / 2 - 2,
			);
		}
		this.hideLedgerLines(staveNote, lead);
		this.applyStemNone(staveNote, lead);
		this.shortenOutwardStem(staveNote, lead);
		this.extendFlaggedStem(staveNote, lead);
		this.extendTiedFlaggedStem(staveNote, chord);
		if (!opts.slashed) {
			this.hideNoneNoteheads(staveNote, chord);
		}
		this.notations.attach(staveNote, chord);
		return staveNote;
	}

	/* The beat sign a hidden note draws where it sits (see ScoreReader.noteStyleOf). */
	private attachSign(staveNote: StaveNote, opts: VexflowChordOptions): void {
		if (staveNote instanceof InvisibleStaveNote && opts.styled?.sign) {
			staveNote.sign = opts.styled.sign;
		}
	}

	/*
	 * A quarter rest in the document's quarter-rest glyph. Set as the key's own glyph code, the
	 * one a notehead is rebuilt from, so it survives the formatter moving the rest (setKeyLine
	 * rebuilds the heads).
	 */
	private dressRest(rest: StaveNote): void {
		const glyph = this.appearance.glyph('quarter-rest');
		const key = rest.keyProps[0];
		if (
			glyph !== null &&
			key &&
			rest.glyphProps.codeHead === VexFlow.Glyphs.restQuarter
		) {
			key.code = glyph;
			rest.reset();
		}
	}

	/* print-spacing="no" on a hidden note: it draws nothing and the measure closes up around it. */
	private hideSpacing(staveNote: StaveNote, note: Note): void {
		if (
			staveNote instanceof InvisibleStaveNote &&
			note.getAttribute('print-spacing') === 'no'
		) {
			staveNote.spacingHidden = true;
		}
	}

	/*
	 * The staff line of each key the chord's StaveNote would hold (vexflow's keyProps lines,
	 * 0 the bottom line), without building it: what a beam group's stem direction is decided
	 * from before its notes exist. Grace notes have none (they never join a main beam).
	 */
	keyLines(chord: Chord, clef: string, opts: VexflowChordOptions): number[] {
		if (chord.lead.isGrace) {
			return [];
		}
		const {
			keys,
			clef: keyClef,
			octaveShift = 0,
		} = this.struct(chord, clef, opts);
		// vexflow's own key -> line rule (StaveNote.calculateKeyProps), minus the octave
		// shift it applies there: seven half-line steps an octave.
		return keyLines(keys, keyClef, octaveShift);
	}

	/*
	 * The StaveNote constructor settings for a rest or a pitched chord, stem included. The
	 * stem direction goes in here rather than through setStemDirection afterwards: vexflow
	 * rebuilds every notehead on each setStemDirection, so a note built with its direction
	 * builds them once.
	 */
	private struct(
		chord: Chord,
		clef: string,
		opts: VexflowChordOptions,
	): StaveNoteStruct & { keys: string[]; clef?: string } {
		const {
			alignCenter = false,
			octaveShift = 0,
			defaultStem,
			stem,
			staffLines = 5,
		} = opts;
		const lead = chord.lead;
		const duration = this.durations.code(lead);
		// Pass `dots` to the constructor so vexflow counts the dot(s) in the note's ticks
		// (Dot.buildAndAttach only draws the glyph, it never changes duration). Without it
		// a dotted note is one tick-position short and its voice falls out of alignment
		// with the others sharing the stave.
		if (lead.isRest) {
			const restKey = this.pitchedRestKey(lead);
			// A whole rest hangs from the fourth line (d/5 in vexflow's clef-independent
			// default treble coordinates), except on a one- or three-line stave where it
			// hangs from the middle line (b/4, Behind Bars pp. 284-285). A half rest sits
			// on the middle line (b/4) and a breve rest fills the space above it (Behind
			// Bars pp. 34-35).
			return {
				keys: [
					restKey ??
						(defaultStem ? VOICE_REST_KEY[defaultStem] : undefined) ??
						(duration === 'w' && staffLines !== 3 && staffLines !== 1
							? 'd/5'
							: 'b/4'),
				],
				duration: `${duration}r`,
				dots: lead.isMeasureRest ? 0 : this.reader.dotsOf(lead),
				// Only a display position resolves against the clef. The 'b/4' default and the
				// voice offsets around it are vexflow's centered line and must stay
				// clef-independent, or every bass-stave rest would jump to where B4 sits in
				// that clef.
				clef: restKey ? clef : undefined,
				// A whole rest alone in a measure is a full-measure rest: engraving convention
				// centers it horizontally (the formatter does the centering, see VoiceTranslator.tickables).
				alignCenter,
				// A rest stems up unless its beam group or explicit <stem> settled otherwise.
				stemDirection: (() => {
					const explicit =
						lead.stem === 'up' || lead.stem === 'down' ? lead.stem : undefined;
					const direction = stem ?? explicit;
					return direction ? STEM[direction] : undefined;
				})(),
			};
		}
		// A rhythm slash stems up unless written otherwise: its head always sits on the
		// middle line, where vexflow's own rule would turn it down.
		const keys = opts.slashed
			? [this.middleKey(clef)]
			: chord.notes.map((note) => this.vexflowKey(note, staffLines));
		let direction = opts.slashed
			? (this.stemOf(lead, defaultStem) ?? 'up')
			: (stem ?? this.stemOf(lead, defaultStem));
		// Single-line percussion staves default to upward stems (Behind Bars p. 283);
		// reduced multi-line staves (2–4 lines) stem toward the centre of their visible
		// lines instead of VexFlow's hardcoded 5-line middle (line 3). On 5-line staves,
		// a majority can only break the tie with at least three heads.
		if (!direction && !lead.stem) {
			if (staffLines === 1) {
				direction = 'up';
			} else if (staffLines < 5 || keys.length >= 3) {
				direction = stemFromKeyLines(
					keyLines(keys, clef, octaveShift),
					staffMiddleLine(staffLines),
				);
			}
		}
		return {
			keys,
			duration,
			dots: this.reader.dotsOf(lead),
			clef,
			octaveShift,
			stemDirection: direction ? STEM[direction] : undefined,
			// No direction from anywhere: let vexflow choose it from staff position.
			autoStem: !direction && !lead.stem,
		};
	}

	/*
	 * Honor an explicit <stem>up|down (e.g. to separate two voices on one stave). Absent, fall
	 * back to the voice's default direction (multi-voice staves stem apart even when the
	 * exporter omits <stem>), else none: the caller auto-picks from staff position. A written
	 * <stem>none or double has no direction either, and vexflow's default up stands.
	 */
	private stemOf(
		note: Note,
		defaultStem?: 'up' | 'down',
	): 'up' | 'down' | undefined {
		if (note.stem === 'up' || note.stem === 'down') {
			return note.stem;
		}
		return note.stem ? undefined : defaultStem;
	}

	/*
	 * The MusicXML color attributes a note carries, laid over the configured notation ink:
	 * <note color> covers everything the note draws, while <notehead color> and <stem color>
	 * each name one piece and win over it.
	 *
	 * Called from the draw pass rather than at build time because it has to run after the
	 * beams: joining a note into a Beam resets its stem direction, and vexflow rebuilds that
	 * note's noteheads from scratch when it does, dropping any style set before.
	 * ponytail: <beam color> and <lyric color> are ignored: a beam and a syllable each draw
	 * from their own element, so they'd need their own pass. No fixture asks for them yet.
	 */
	applyNoteColors(staveNote: StaveNote, chord: Chord): void {
		const lead = chord.lead;
		const noteColor = colorOf(lead);
		if (noteColor) {
			staveNote.setStyle({ fillStyle: noteColor, strokeStyle: noteColor });
			staveNote.setLedgerLineStyle({ strokeStyle: noteColor });
		}
		chord.notes.forEach((note, index) => {
			const color = colorOf(note.child('notehead')) ?? colorOf(note);
			if (color) {
				staveNote.noteHeads[index]?.setStyle({
					fillStyle: color,
					strokeStyle: color,
				});
			}
		});
		// The stem takes its color directly: vexflow's Metrics hand every Stem a hardcoded
		// strokeStyle, so it never inherits the note's ink (see the draw pass, which restyles
		// stems for the same reason).
		const stemColor = colorOf(lead.child('stem')) ?? noteColor;
		if (stemColor) {
			staveNote.getStem()?.setStyle({ strokeStyle: stemColor });
		}
	}

	/*
	 * A note's vexflow key, e.g. C#5 -> 'c/5'. An <unpitched> percussion note has no pitch at
	 * all: its <display-step>/<display-octave> pair names the staff position instead, which is
	 * how a kick, a snare and a hi-hat read as three different rows under one percussion clef.
	 * A harmonic appends the '/H' diamond code; a <notehead> with a supported alternate glyph
	 * appends its code (see NOTEHEAD_SUFFIX), which is how those three rows also get their own
	 * head shapes. Rests have neither; callers handle them.
	 */
	private vexflowKey(note: Note, staffLines = 5): string {
		if (staffLines === 1 && !note.pitch) {
			return this.spellKey(note, staffLines);
		}
		let key = this.keys.get(note);
		if (key === undefined) {
			key = this.spellKey(note, staffLines);
			this.keys.set(note, key);
		}
		return key;
	}

	private spellKey(note: Note, staffLines = 5): string {
		const pitch = note.pitch;
		const key = pitch
			? `${pitch.step.toLowerCase()}/${pitch.octave}`
			: this.unpitchedDisplayKey(note.unpitched, staffLines);
		if (!key) {
			return 'b/4';
		}
		if (isDiamondHarmonic(note, this.reader)) {
			if (isTouchingPitchHarmonic(note, this.reader)) {
				const code = this.durations.code(note);
				return code === 'w' || code === '1/2' ? `${key}/H` : `${key}/D1`;
			}
			return `${key}/H`;
		}
		const notehead = note.notehead;
		if (!notehead) {
			return key;
		}
		const filled = notehead.filled;
		const fill =
			filled === null ? null : own(NOTEHEAD_FILL_SUFFIX, notehead.value);
		const suffix =
			(fill && (filled ? fill.filled : fill.open)) ??
			this.noteheadSuffix(note, notehead.value);
		return suffix ? `${key}/${suffix}` : key;
	}

	/*
	 * The vexflow key suffix for a <notehead> with no explicit `filled` attribute.
	 * Half and whole cross heads take the thin-circled cross (X3, noteheadCircleX)
	 * so longer durations stay distinct from solid crosses (Behind Bars, p. 12).
	 */
	private noteheadSuffix(note: Note, value: string): string | undefined {
		if (value === 'x') {
			const code = this.durations.code(note);
			if (code === 'h' || code === 'w') {
				return 'X3';
			}
		}
		return own(NOTEHEAD_SUFFIX, value);
	}

	/*
	 * The vexflow key an `<unpitched>` `<display-step>/<display-octave>` pair names.
	 * On a single-line stave, StaveFactory draws the sole visible line at the 5-line middle
	 * (B4). Exporters encode on-the-line notes as either B4 (5-line middle, with A4/C5 either
	 * side) or E4 (line 1, with D4/F4 either side); shift line-1 coordinates up two lines
	 * (+4 diatonic steps: D4→A4, E4→B4, F4→C5) so both conventions sit on and around the line.
	 */
	private unpitchedDisplayKey(
		at: { step: string; octave: number } | null,
		staffLines: number,
	): string | null {
		if (!at) {
			return null;
		}
		const lower = at.step.toLowerCase();
		if (staffLines === 1) {
			const idx = DIATONIC_STEPS.indexOf(
				lower as (typeof DIATONIC_STEPS)[number],
			);
			if (idx >= 0) {
				const diatonic = at.octave * 7 + idx;
				if (diatonic <= SINGLE_LINE_BOTTOM_MAX_DIATONIC) {
					const shifted = diatonic + SINGLE_LINE_SHIFT_STEPS;
					const step = DIATONIC_STEPS[shifted % 7];
					const octave = Math.floor(shifted / 7);
					return `${step}/${octave}`;
				}
			}
		}
		return `${lower}/${at.octave}`;
	}

	/*
	 * The vexflow key a <display-step>/<display-octave> pair names, e.g. 'e/4'. Both <rest> and
	 * <unpitched> carry the pair, and in both it is a staff POSITION rather than a pitch: it
	 * says which line or space to draw the glyph on, not what sounds.
	 */
	private displayKey(
		at: { step: string; octave: number } | null,
	): string | null {
		return at ? `${at.step.toLowerCase()}/${at.octave}` : null;
	}

	/*
	 * A pitched rest's vexflow key, e.g. <display-step>E</display-step><display-octave>4 ->
	 * 'e/4'. Pinning a rest to a chosen line instead of the default centered one is standard in
	 * multi-voice writing, where the voices' rests are pushed apart. null when the rest carries
	 * no display position.
	 */
	private pitchedRestKey(note: Note): string | null {
		return this.displayKey(note.restPosition);
	}

	/*
	 * Stack each chord member's printed <accidental> onto its notehead. A dead/muted note
	 * (X notehead) has no definite pitch, so a printed accidental on it is meaningless;
	 * skip it. (Transcription exports sometimes emit one anyway; on a grace note it also
	 * collides with the cross glyph instead of sitting clear to its left.)
	 *
	 * A tie-stop note with the same written spelling as its tie-start already declared its
	 * accidental there, so skip it inside a system even when the MusicXML redundantly
	 * repeats it. When the spelling changes across the tie (an enharmonic tie such as F#
	 * to Gb), print the new accidental. When a tied-into note opens a new system, Behind
	 * Bars p. 80 repeats the accidental so the reader need not look back to the previous
	 * system: honor an explicit <accidental> if present, otherwise print a plain sign
	 * whenever the note's alteration differs from the new system's key signature.
	 *
	 * A cautionary (reminder) accidental is wrapped in round parentheses (unless it says
	 * parentheses="no") and an editorial one in square brackets: the two conventional "this is not from the composer" marks. Both flags
	 * on one accidental take the brackets only, rather than nesting one wrapper inside the other.
	 */
	private addAccidentals(
		staveNote: StaveNote,
		chord: Chord,
		groups: readonly number[][] = [],
		opts: Pick<VexflowChordOptions, 'opensSystem' | 'keyAlters'> = {},
	): void {
		// Hidden notes draw no accidental and must not reserve horizontal or vertical room for one.
		if (staveNote instanceof InvisibleStaveNote) {
			return;
		}
		const entries = chord.notes.map((note, index) => ({ note, index }));
		if (staveNote instanceof AlteredUnisonNote) {
			// On the same staff line, the formatter places the first sign nearest
			// the head. Read the resulting row from natural through flat to sharp.
			entries.sort(
				(a, b) => compactAccidentalRank(b.note) - compactAccidentalRank(a.note),
			);
		}
		entries.forEach(({ note, index: i }) => {
			if (!note.printObject) {
				return;
			}
			// A dead note prints no pitch, and a same-spelling tied-into one already showed
			// its sign at the tie start, so suppress it inside a system (only repeat when it
			// opens a new system). Enharmonic ties change spelling and keep their own sign.
			const held = this.isHeld(note);
			const carriedByTie = isSameSpellingTie(note, this.reader);
			if (note.notehead?.value === 'x' || (carriedByTie && !opts.opensSystem)) {
				return;
			}
			const printed = this.reader.accidentalOf(note);
			const group = groups.find((members) => members.includes(i));
			const pitch = note.pitch;
			let code = group && pitch ? UNISON_ACCIDENTALS[pitch.alter] : undefined;
			if (printed) {
				code =
					printed.value === 'other'
						? smuflGlyph(printed.getAttribute('smufl'))
						: own(ACCIDENTAL_CODES, printed.value);
			} else if (
				held &&
				opts.opensSystem &&
				pitch &&
				pitch.alter !== (opts.keyAlters?.get(pitch.step) ?? 0)
			) {
				code = UNISON_ACCIDENTALS[pitch.alter];
			} else if (!carriedByTie && pitch) {
				if (this.reader.infersAccidentals(note.measure.part.score)) {
					const inferred = this.reader.inferredAccidentalOf(note);
					if (inferred !== undefined) {
						code ??= UNISON_ACCIDENTALS[inferred];
					}
				} else if (!Number.isInteger(pitch.alter)) {
					// A quarter-tone alter prints its sign even when <accidental> is omitted, as
					// MuseScore does: vexml never infers the plain signs, but a microtone would
					// otherwise read as its natural.
					code ??= UNISON_ACCIDENTALS[pitch.alter];
				}
			}
			if (!code) {
				return;
			}
			// An editorial accidental prints the same as an explicit bracket="yes".
			const bracket = printed?.bracket || printed?.editorial;
			// vexflow only knows the parenthesized (cautionary) form, so brackets are drawn by
			// handing it a composed glyph string as the code: it passes through an unrecognized
			// code verbatim, which measures and renders the same way the real ones do. Wrapping
			// a throwaway Accidental's resolved text avoids a second name -> glyph map here.
			const glyph = bracket
				? ACCIDENTAL_BRACKET_LEFT +
					new Accidental(code).getText() +
					ACCIDENTAL_BRACKET_RIGHT
				: code;
			const accidental = group
				? new UnisonAccidental(glyph)
				: new Accidental(glyph);
			if (!bracket && printed && this.parenthesized(printed)) {
				accidental.setAsCautionary();
			}
			const fullAccidentalPt = accidental.fontSizeInPoints;
			staveNote.addModifier(accidental, i);
			const explicitScale = this.accidentalSizeScale(printed?.size ?? null);
			if (explicitScale !== null) {
				accidental.setFontSize(fullAccidentalPt * explicitScale);
			} else if (
				staveNote instanceof VexmlStaveNote &&
				staveNote.noteHeadScales.has(i)
			) {
				accidental.setFontSize(
					fullAccidentalPt * (staveNote.noteHeadScales.get(i) ?? 1),
				);
			} else if (
				staveNote instanceof VexmlGraceNote &&
				staveNote.customScale !== null
			) {
				accidental.setFontSize(fullAccidentalPt * staveNote.customScale);
			}
		});
	}

	/**
	 * An explicit parentheses="yes|no" decides; without it, a cautionary accidental takes
	 * parentheses (MusicXML 4.0: parentheses="no" prints a cautionary sign bare).
	 */
	private parenthesized(printed: NonNullable<Note['accidental']>): boolean {
		const parentheses = printed.getAttribute('parentheses');
		return parentheses === null ? printed.cautionary : parentheses === 'yes';
	}

	private accidentalSizeScale(
		size: 'full' | 'cue' | 'grace-cue' | 'large' | null,
	): number | null {
		switch (size) {
			case 'full':
				return 1;
			case 'cue':
				return this.appearance.noteSize('cue') ?? CUE_HEAD_SCALE;
			case 'grace-cue':
				return this.appearance.noteSize('grace-cue') ?? GRACE_CUE_HEAD_SCALE;
			case 'large':
				return this.appearance.noteSize('large') ?? LARGE_HEAD_SCALE;
			default:
				return null;
		}
	}

	/*
	 * Scale cue-sized members inside a mixed full/cue chord and `<type size="large">` members.
	 * When every member of the chord is large, also scale the stem and flag proportionally.
	 */
	private applyNoteHeadScales(staveNote: VexmlNote, chord: Chord): void {
		if (!(staveNote instanceof VexmlStaveNote)) {
			return;
		}
		const cueHeads = new Set<number>();
		const scales = new Map<number, number>();
		chord.notes.forEach((note, i) => {
			if (isCueSized(note)) {
				cueHeads.add(i);
				const scale =
					this.appearance.noteSize(
						isGraceCueSized(note) ? 'grace-cue' : 'cue',
					) ?? CUE_HEAD_SCALE;
				scales.set(i, scale);
			} else if (isLargeNote(note)) {
				const scale = this.appearance.noteSize('large') ?? LARGE_HEAD_SCALE;
				scales.set(i, scale);
			}
		});
		if (scales.size > 0) {
			staveNote.cueNoteHeads = cueHeads;
			staveNote.noteHeadScales = scales;
			staveNote.applyNoteHeadScales();
		}
		if (chord.notes.length > 0 && chord.notes.every(isLargeNote)) {
			const largeScale = this.appearance.noteSize('large') ?? LARGE_HEAD_SCALE;
			staveNote.flagScale = largeScale;
			const flag = (staveNote as unknown as { flag?: Element }).flag;
			if (flag) {
				flag.setFontSize(flag.fontSizeInPoints * largeScale);
			}
			if (staveNote.hasStem()) {
				staveNote.setStemLength(Stem.HEIGHT * largeScale);
				staveNote.getStem()?.setExtension(staveNote.getStemExtension());
			}
		}
	}

	/*
	 * Wrap parenthesized noteheads and rests in round brackets. Stacked contiguous
	 * parenthesized noteheads in a chord share one tall pair of ChordParenthesis
	 * brackets (Behind Bars p. 469), while single notes, rests, and lone parenthesized
	 * members of a partially parenthesized chord keep a per-notehead Parenthesis.
	 */
	private addParentheses(staveNote: StaveNote, chord: Chord): void {
		const scales =
			staveNote instanceof VexmlStaveNote ? staveNote.noteHeadScales : null;
		if (chord.lead.isRest) {
			chord.notes.forEach((note, i) => {
				if (note.notehead?.parentheses) {
					const left = new RestParenthesis(Modifier.Position.LEFT);
					const right = new RestParenthesis(Modifier.Position.RIGHT);
					staveNote.addModifier(left, i);
					staveNote.addModifier(right, i);
					const headScale = scales?.get(i);
					if (headScale !== undefined) {
						left.setFontSize(left.fontSizeInPoints * headScale);
						right.setFontSize(right.fontSizeInPoints * headScale);
					}
				}
			});
			return;
		}
		// Group contiguous runs of parenthesized members in vertical staff-line order so a
		// chord with an unparenthesized middle note does not visually enclose that middle note.
		const ordered = chord.notes
			.map((note, i) => ({
				i,
				line: staveNote.keyProps[i]?.line ?? i,
				parenthesized: Boolean(note.notehead?.parentheses),
			}))
			.sort((a, b) => a.line - b.line);
		const runs: number[][] = [];
		let current: number[] = [];
		for (const entry of ordered) {
			if (entry.parenthesized) {
				current.push(entry.i);
			} else if (current.length > 0) {
				runs.push(current);
				current = [];
			}
		}
		if (current.length > 0) {
			runs.push(current);
		}
		for (const run of runs) {
			const anchor = run[0];
			if (anchor === undefined) {
				continue;
			}
			const left =
				run.length >= 2
					? new ChordParenthesis(Modifier.Position.LEFT, run)
					: new Parenthesis(Modifier.Position.LEFT);
			const right =
				run.length >= 2
					? new ChordParenthesis(Modifier.Position.RIGHT, run)
					: new Parenthesis(Modifier.Position.RIGHT);
			staveNote.addModifier(left, anchor);
			staveNote.addModifier(right, anchor);
			if (scales) {
				const runScales = run.map((i) => scales.get(i));
				if (runScales.every((s) => s !== undefined)) {
					const scale = Math.max(...runScales);
					left.setFontSize(left.fontSizeInPoints * scale);
					right.setFontSize(right.fontSizeInPoints * scale);
				}
			}
		}
	}

	/*
	 * <level parentheses="yes"> or bracket="yes": the editorial mark wraps every head of the
	 * chord, in round parentheses or square brackets (the brackets win when both are set).
	 * A head already parenthesized by its <notehead> keeps just that pair.
	 */
	private addLevel(staveNote: StaveNote, chord: Chord): void {
		const level = chord.lead.child('level');
		const bracket = level?.getAttribute('bracket') === 'yes';
		if (!level || (!bracket && level.getAttribute('parentheses') !== 'yes')) {
			return;
		}
		chord.notes.forEach((note, i) => {
			if (!bracket && note.notehead?.parentheses) {
				return;
			}
			for (const position of [
				Modifier.Position.LEFT,
				Modifier.Position.RIGHT,
			]) {
				const mark = new Parenthesis(position);
				if (bracket) {
					mark.setText(
						position === Modifier.Position.LEFT
							? NOTEHEAD_BRACKET_LEFT
							: NOTEHEAD_BRACKET_RIGHT,
					);
				}
				staveNote.addModifier(mark, i);
			}
		});
	}

	private hideLedgerLines(staveNote: VexmlNote, note: Note): void {
		if (note.getAttribute('print-leger') === 'no') {
			staveNote.ledgerLinesShown = false;
		}
	}

	/*
	 * <notehead-text>: its <display-text> and <accidental-text> runs, in order, centered in the
	 * member's notehead. mdom has no typed view of it, so it is read off the raw note.
	 */
	private addNoteheadText(staveNote: StaveNote, chord: Chord): void {
		chord.notes.forEach((note, i) => {
			const elements = note.child('notehead-text')?.children ?? [];
			const runs = elements
				.filter((run): run is MElement => run instanceof MElement)
				.map((run) => this.noteheadRun(run))
				.filter((run): run is NoteheadTextRun => run.text.length > 0);
			if (runs.length > 0) {
				staveNote.addModifier(
					new NoteheadText(runs, note.notehead?.filled ?? null),
					i,
				);
			}
		});
	}

	/*
	 * A run's text and font kind: <display-text> as written; <accidental-text> keeps the crisp
	 * Unicode sign for sharp/flat/natural, and resolves every other MusicXML accidental (plus
	 * `other` with `@smufl`) to its Bravura SMuFL glyph via ACCIDENTAL_CODES.
	 */
	private noteheadRun(run: MElement): NoteheadTextRun {
		const text = run.text ?? '';
		if (run.tag !== 'accidental-text') {
			return { kind: 'text', text };
		}
		const plain = own(ACCIDENTAL_SIGNS, text);
		if (plain) {
			return { kind: 'text', text: plain };
		}
		const code =
			text === 'other'
				? smuflGlyph(run.getAttribute('smufl'))
				: own(ACCIDENTAL_CODES, text);
		if (code) {
			return { kind: 'glyph', text: new Accidental(code).getText() };
		}
		return { kind: 'text', text };
	}

	private addDots(
		staveNote: StaveNote,
		chord: Chord,
		placeAdjacentRows = false,
		lowerVoice = false,
	): void {
		const count = this.reader.dotsOf(chord.lead);
		if (count === 0) {
			return;
		}
		// print-dot="no" keeps the duration but omits the augmentation dot on that notehead.
		const dottedIndices: number[] = [];
		for (let i = 0; i < staveNote.keys.length; i++) {
			const member = chord.notes[i] ?? chord.lead;
			if (member.getAttribute('print-dot') !== 'no') {
				dottedIndices.push(i);
			}
		}
		if (dottedIndices.length === 0) {
			return;
		}
		if (
			dottedIndices.length > 1 &&
			ChordDot.attach(staveNote, count, placeAdjacentRows, dottedIndices)
		) {
			return;
		}
		if (lowerVoice) {
			LowerVoiceDot.attach(staveNote, count, dottedIndices);
			return;
		}
		for (let i = 0; i < count; i++) {
			for (const index of dottedIndices) {
				staveNote.addModifier(new Dot(), index);
			}
		}
	}

	/*
	 * <stem>none: bare noteheads, as in a rhythm/chord chart. vexflow gates the stem on
	 * glyphProps.stem and the flag on glyphProps.codeFlagUp, so clearing both drops each.
	 * Replace the object rather than mutating it: it can be the shared entry from vexflow's
	 * duration table (see Note.getGlyphProps).
	 * ponytail: <stem>double is left alone: no double stems in vexflow.
	 */
	private applyStemNone(staveNote: StaveNote, note: Note): void {
		if (note.stem === 'none') {
			staveNote.glyphProps = {
				...staveNote.glyphProps,
				stem: false,
				codeFlagUp: undefined,
			};
		}
	}

	/*
	 * Behind Bars pp. 14-15: stems pointing away from the stave (e.g. in two-part writing or
	 * wide chords) shorten progressively as the note nearest the open end moves outside the
	 * stave, from 3½ to 3 to 2½ stave-spaces, never shorter than 2½. Notes with two or more
	 * tails (16th and shorter) keep the full stem for flag room; beamed notes are sized by
	 * their Beam; grace/cue notes keep their scaled stems.
	 */
	private shortenOutwardStem(staveNote: StaveNote, note: Note): void {
		if (
			staveNote instanceof GraceNote ||
			!staveNote.hasStem() ||
			note.beams.length > 0 ||
			(staveNote.getBeamCount() ?? 0) > 1
		) {
			return;
		}
		const lines = staveNote.getKeyProps().map((k) => k.line);
		if (lines.length === 0) {
			return;
		}
		const direction = staveNote.getStemDirection();
		const outside =
			direction === Stem.UP
				? Math.max(...lines) - TOP_LINE
				: BOTTOM_LINE - Math.min(...lines);
		if (outside <= 0) {
			return;
		}
		const minSpaces = staveNote.hasFlag()
			? MIN_FLAGGED_OUTWARD_STEM_SPACES
			: MIN_OUTWARD_STEM_SPACES;
		const spaces = Math.max(minSpaces, STANDARD_STEM_SPACES - 0.5 * outside);
		staveNote.setStemLength(spaces * (Stem.HEIGHT / STANDARD_STEM_SPACES));
		staveNote.getStem()?.setExtension(staveNote.getStemExtension());
	}

	/*
	 * Behind Bars pp. 15-16 (with the ledger-line house-style decision in ledger/decisions.md):
	 * eighth and sixteenth stems stay 3½ spaces while each further tail lengthens the stem by
	 * extraFlagStemPx. StaveNote.getStemExtension() adds the beyond-middle-line
	 * reach on top of this override, so ledger-line 8th/16th stems stop at the middle line and
	 * 32nd/64th extend past it by the extra-flag increment.
	 */
	private extendFlaggedStem(staveNote: StaveNote, note: Note): void {
		if (
			staveNote instanceof GraceNote ||
			!staveNote.hasStem() ||
			!staveNote.hasFlag() ||
			note.beams.length > 0
		) {
			return;
		}
		const extraFlagPx = extraFlagStemPx(staveNote);
		if (extraFlagPx <= 0) {
			return;
		}
		staveNote.setStemLength(Stem.HEIGHT + extraFlagPx);
		staveNote.getStem()?.setExtension(staveNote.getStemExtension());
	}

	/*
	 * Behind Bars p. 61 (tie-flag-clear): a flagged chord with a starting tie on the stem side
	 * lengthens its stem so the flag clears the outer tie. A space note's chord tie sits half a
	 * space further off its head than a line note's (see DashedTie.offHead), so it takes half a
	 * space more stem.
	 */
	private extendTiedFlaggedStem(staveNote: StaveNote, chord: Chord): void {
		if (
			staveNote instanceof GraceNote ||
			!staveNote.hasStem() ||
			!staveNote.hasFlag() ||
			chord.lead.beams.length > 0 ||
			!this.hasStemSideTieStart(chord, staveNote.getStemDirection())
		) {
			return;
		}
		const lines = staveNote.getKeyProps().map((k) => k.line);
		if (lines.length === 0) {
			return;
		}
		const outerLine =
			staveNote.getStemDirection() === Stem.UP
				? Math.max(...lines)
				: Math.min(...lines);
		const tieClearSpaces = Number.isInteger(outerLine)
			? TIED_FLAG_LINE_EXTENSION_SPACES
			: TIED_FLAG_SPACE_EXTENSION_SPACES;
		const extraFlagPx = extraFlagStemPx(staveNote);
		const targetLength =
			Stem.HEIGHT +
			extraFlagPx +
			tieClearSpaces * (Stem.HEIGHT / STANDARD_STEM_SPACES);
		const currentLength = staveNote.getStemLength();
		if (currentLength >= targetLength) {
			return;
		}
		// Subtract VexFlow's middle-line reach, which getStemExtension() adds back on top of
		// setStemLength(), so the final stem lands at targetLength rather than overshooting.
		const reach = Math.max(0, currentLength - (Stem.HEIGHT + extraFlagPx));
		staveNote.setStemLength(targetLength - reach);
		staveNote.getStem()?.setExtension(staveNote.getStemExtension());
	}

	private hasStemSideTieStart(chord: Chord, stemDirection: number): boolean {
		const heads = chord.notes.length;
		const middle = (heads - 1) / 2;
		const stemSide = stemDirection === Stem.UP ? -1 : 1;
		return chord.notes.some((note, index) =>
			this.reader.tiesOf(note).some((tie) => {
				if (tie.tieType !== 'start') {
					return false;
				}
				const orientation = tie.getAttribute('orientation');
				let direction: number;
				if (orientation === 'over') {
					direction = -1;
				} else if (orientation === 'under') {
					direction = 1;
				} else if (heads > 1 && index !== middle) {
					direction = index > middle ? -1 : 1;
				} else {
					direction = -stemSide;
				}
				return direction === stemSide;
			}),
		);
	}

	/*
	 * Replace each slash-head chord member's glyph with the SMuFL slash bar. A later
	 * setStemDirection would rebuild the noteheads from scratch and wipe the override, which is
	 * why every stem direction, a beam group's included, is settled at construction.
	 */
	/* The slash notehead for the chord's duration: open for a half or whole, else filled. */
	private slashGlyph(chord: Chord): string {
		return (
			own(SLASH_GLYPHS, this.durations.code(chord.lead)) ?? SLASH_GLYPH_FILLED
		);
	}

	/* The key on the middle line of `clef`, where a rhythm slash sits whatever the pitch. */
	private middleKey(clef: string): string {
		let key = this.middleKeys.get(clef);
		if (key === undefined) {
			key =
				MIDDLE_KEY_CANDIDATES.find(
					(candidate) =>
						VexFlow.keyProperties(candidate, clef).line === MIDDLE_LINE,
				) ?? 'b/4';
			this.middleKeys.set(clef, key);
		}
		return key;
	}

	/* <notehead>none</notehead>: omit the head glyph while keeping stems, beams, and modifiers. */
	private hideNoneNoteheads(staveNote: VexmlNote, chord: Chord): void {
		const hidden = new Set<number>();
		chord.notes.forEach((note, i) => {
			if (note.notehead?.value === 'none') {
				hidden.add(i);
			}
		});
		if (hidden.size > 0) {
			staveNote.hiddenNoteHeads = hidden;
		}
	}

	/*
	 * Apply custom SMuFL notehead glyphs (shapes VexFlow's key-suffix table lacks, `@filled`
	 * overrides on shapes VexFlow doesn't split, and `@smufl` overrides) by writing both
	 * `keyProps[i].code` (so any later `buildNoteHeads()` rebuild keeps the glyph) and
	 * `noteHeads[i].setText(...)` (so the current head's text and measured width update at once).
	 */
	private applyCustomNoteheads(staveNote: StaveNote, chord: Chord): void {
		const durationCode = this.durations.code(chord.lead);
		const noteHeads = staveNote.noteHeads;
		chord.notes.forEach((note, i) => {
			const notehead = note.notehead;
			if (!notehead || isDiamondHarmonic(note, this.reader)) {
				return;
			}
			const smufl = note.child('notehead')?.getAttribute('smufl') ?? null;
			const glyph = resolveCustomNoteheadGlyph(
				notehead.value,
				durationCode,
				notehead.filled,
				smufl,
			);
			if (!glyph) {
				return;
			}
			if (staveNote.keyProps[i]) {
				staveNote.keyProps[i].code = glyph;
			}
			noteHeads[i]?.setText(glyph);
		});
	}
}

/* Keep perfect unisons on the ordinary path. Within one written pitch, only the
 * altered members need a left-to-right chromatic order. */
function alteredUnisons(chord: Chord): number[][] {
	const pitches = new Map<string, { index: number; alter: number }[]>();
	chord.notes.forEach((note, index) => {
		const pitch = note.pitch;
		if (pitch) {
			const key = `${pitch.step}/${pitch.octave}`;
			const members = pitches.get(key) ?? [];
			members.push({ index, alter: pitch.alter });
			pitches.set(key, members);
		}
	});
	return [...pitches.values()]
		.filter((members) =>
			members.some(({ alter }) => alter !== members[0]?.alter),
		)
		.map((members) =>
			members.sort((a, b) => a.alter - b.alter).map(({ index }) => index),
		);
}

function compactAccidentalRank(note: Note): number {
	const alter = note.pitch?.alter ?? 0;
	return alter === 0 ? -2 : Math.sign(alter);
}

const UNISON_ACCIDENTALS: Readonly<Record<number, string>> = {
	[-3]: '\uE266',
	[-2]: 'bb',
	[-1.5]: 'db',
	[-1]: 'b',
	[-0.5]: 'd',
	0: 'n',
	0.5: '+',
	1: '#',
	1.5: '++',
	2: '##',
	3: '\uE265',
};

const ACCIDENTAL_SIGNS: Readonly<Record<string, string>> = {
	sharp: '\u266F',
	flat: '\u266D',
	natural: '\u266E',
};

/*
 * MusicXML <accidental> glyph name -> vexflow accidental code. Forms with no vexflow code
 * (the courtesy forms, the arrows, the triples, the Turkish commas) pass their SMuFL glyph
 * straight through: Tables.accidentalCodes returns an unrecognized code verbatim, and
 * the accidental is drawn in the music font either way. The -up/-down values are the
 * Gould arrow quarter-tone glyphs (U+E270-E27B), which SMuFL lays out one per MusicXML
 * value. `other` has no entry: its glyph is named only by @smufl, resolved by smuflGlyph.
 */
export const ACCIDENTAL_CODES: Record<string, string> = {
	sharp: '#',
	flat: 'b',
	natural: 'n',
	'double-sharp': '##',
	'sharp-sharp': '##',
	'flat-flat': 'bb',
	'natural-sharp': '\uE268', // accidentalNaturalSharp
	'natural-flat': '\uE267', // accidentalNaturalFlat
	'quarter-sharp': '+',
	'quarter-flat': 'd',
	'three-quarters-sharp': '++',
	'three-quarters-flat': 'db',
	'sharp-down': '\uE275', // accidentalQuarterToneSharpArrowDown
	'sharp-up': '\uE274', // accidentalThreeQuarterTonesSharpArrowUp
	'natural-down': '\uE273', // accidentalQuarterToneFlatNaturalArrowDown
	'natural-up': '\uE272', // accidentalQuarterToneSharpNaturalArrowUp
	'flat-down': '\uE271', // accidentalThreeQuarterTonesFlatArrowDown
	'flat-up': '\uE270', // accidentalQuarterToneFlatArrowUp
	'double-sharp-down': '\uE277', // accidentalThreeQuarterTonesSharpArrowDown
	'double-sharp-up': '\uE276', // accidentalFiveQuarterTonesSharpArrowUp
	'flat-flat-down': '\uE279', // accidentalFiveQuarterTonesFlatArrowDown
	'flat-flat-up': '\uE278', // accidentalThreeQuarterTonesFlatArrowUp
	'arrow-down': '\uE27B', // accidentalArrowDown
	'arrow-up': '\uE27A', // accidentalArrowUp
	'triple-sharp': '\uE265', // accidentalTripleSharp
	'triple-flat': '\uE266', // accidentalTripleFlat
	'slash-quarter-sharp': '+-', // accidentalKucukMucennebSharp
	'slash-sharp': '++-', // accidentalBuyukMucennebSharp
	'slash-flat': 'bs', // accidentalBakiyeFlat
	'double-slash-flat': 'bss', // accidentalBuyukMucennebFlat
	'sharp-1': '\uE450', // accidental1CommaSharp
	'sharp-2': '\uE451', // accidental2CommaSharp
	'sharp-3': '\uE452',
	'sharp-5': '\uE453', // accidental5CommaSharp
	'flat-1': '\uE454',
	'flat-2': '\uE455', // accidental2CommaFlat
	'flat-3': '\uE456', // accidental3CommaFlat
	'flat-4': '\uE457', // accidental4CommaFlat
	sori: 'o',
	koron: 'k',
};

/*
 * A SMuFL glyph name (<accidental smufl="accidentalWilsonPlus">) -> its codepoint, from
 * vexflow's Glyphs table. An unknown or missing name draws nothing rather than throwing.
 */
export function smuflGlyph(name: string | null): string | undefined {
	const glyphs: Record<string, string> = VexFlow.Glyphs;
	return name && Object.hasOwn(glyphs, name) ? glyphs[name] : undefined;
}

function own<T>(
	table: Readonly<Record<string, T>>,
	key: string,
): T | undefined {
	return Object.hasOwn(table, key) ? table[key] : undefined;
}

/* The settings ChordTranslator.staveNote applies to one chord. */
interface VexflowChordOptions {
	/* Center the glyph in the measure, as a whole-measure rest is drawn. */
	alignCenter?: boolean;
	/* Space between staff lines, in pixels, for both width planning and drawing. */
	staffSpace?: number;
	/* Number of visible staff lines on this notation stave (1–5; default 5). */
	staffLines?: number;
	/* Voices sharing this staff need their dots placed in relation to one another. */
	multipleVoices?: boolean;
	/* <clef-octave-change>: shifts every notehead's staff position by that many octaves
	 * (e.g. -1 for a treble-8vb guitar clef draws sounding pitches an octave higher).
	 * vexflow's own StaveNote option; keys stay at their sounding octave. */
	octaveShift?: number;
	/* Stem direction for notes without an explicit <stem>, set when multiple voices
	 * share the stave (voice 1 up, the rest down) so the voices stem apart. */
	defaultStem?: 'up' | 'down';
	/* The direction the note's beam group settled on, which wins over both of the above: a
	 * beam stems its notes one way (see VoiceTranslator.tickables, VoiceBuilder.planStems). */
	stem?: 'up' | 'down';
	/* Under a <slash use-stems="yes">: a slash notehead on the middle line in place of the
	 * chord's pitches, its rhythm and stem kept (see ScoreReader.isRhythmSlashed). */
	slashed?: boolean;
	/* Under a <beat-repeat> or <slash> sign: hidden, and maybe the one that draws the sign. */
	styled?: NoteStyle;
	/* This chord opens a new system (beat 0 of a measure starting system > 0), so a tied-into
	 * note repeats its accidental (Behind Bars p. 80). */
	opensSystem?: boolean;
	/* The new system's opening key signature alterations by step, used when a tied-into note
	 * opening a new system omits an explicit <accidental>. */
	keyAlters?: ReadonlyMap<string, number>;
}

const STEM = { up: Stem.UP, down: Stem.DOWN } as const;
const DIATONIC_STEPS = ['c', 'd', 'e', 'f', 'g', 'a', 'b'] as const;
// F4 (space above line 1 in treble/percussion coordinates): the upper bound of bottom-line
// 1-line unpitched coordinates (D4/E4/F4) shifted +4 diatonic steps onto A4/B4/C5.
const SINGLE_LINE_BOTTOM_MAX_DIATONIC = 4 * 7 + 3;
const SINGLE_LINE_SHIFT_STEPS = 4;

function keyLines(
	keys: readonly string[],
	clef: string | undefined,
	octaveShift: number,
): number[] {
	return keys.map(
		(key) => VexFlow.keyProperties(key, clef).line - 3.5 * octaveShift,
	);
}

// vexflow's staff lines for a five-line stave (keyProperties counts C4 in treble as 0).
const BOTTOM_LINE = 1;
const MIDDLE_LINE = 3;
const TOP_LINE = 5;
const STANDARD_STEM_SPACES = 3.5;
const MIN_OUTWARD_STEM_SPACES = 2.5;
// Bravura's single flag is ~3 spaces tall; Behind Bars p. 16 lengthens a stem shorter than
// 3 spaces when a longer tail would otherwise overshoot the notehead.
const MIN_FLAGGED_OUTWARD_STEM_SPACES = 3;
// Behind Bars p. 61: extra stem length to lift a chord's flag clear of a stem-side tie.
const TIED_FLAG_LINE_EXTENSION_SPACES = 1;
const TIED_FLAG_SPACE_EXTENSION_SPACES = 1.5;
// Every natural from C2 to B5: one of them sits on the middle line of any clef vexflow has.
const MIDDLE_KEY_CANDIDATES = [2, 3, 4, 5].flatMap((octave) =>
	['c', 'd', 'e', 'f', 'g', 'a', 'b'].map((step) => `${step}/${octave}`),
);

// Raw SMuFL codepoints (accidentalBracketLeft, accidentalBracketRight) because vexflow has no
// bracketed accidental of its own (see ChordTranslator.addAccidentals).
const NOTEHEAD_BRACKET_LEFT = '\uE26C';
const NOTEHEAD_BRACKET_RIGHT = '\uE26D';
const ACCIDENTAL_BRACKET_LEFT = '\uE26C';
const ACCIDENTAL_BRACKET_RIGHT = '\uE26D';

// Slash noteheads (see NoteReader.isSlashNotehead) follow the notehead convention: a whole or
// half is hollow (noteheadSlashWhiteWhole, noteheadSlashWhiteHalf) and anything shorter solid
// (noteheadSlashVerticalEnds).
export const SLASH_GLYPHS: Record<string, string> = {
	'1/2': '\uE10A',
	w: '\uE102',
	h: '\uE103',
};
export const SLASH_GLYPH_FILLED = '\uE100';

/*
 * MusicXML <notehead> values handled directly by VexFlow's key-suffix glyph codes (see vexflowKey).
 * Every other MusicXML shape, `@smufl` override, and `@filled` variant is resolved in
 * `notehead-glyphs.ts` and applied by `applyCustomNoteheads`; `none` is omitted by
 * `hideNoneNoteheads`.
 */
const NOTEHEAD_SUFFIX: Record<string, string> = {
	x: 'X2', // cross (half/whole routed to X3 in noteheadSuffix)
	diamond: 'DI',
	triangle: 'TU', // point-up triangle
	square: 'SQ',
};

/*
 * Open and filled VexFlow key-suffix codes for the four shapes in NOTEHEAD_SUFFIX so an
 * explicit `filled` attribute overrides the duration's default. All other shapes' `@filled`
 * variants live in `notehead-glyphs.ts`.
 */
const NOTEHEAD_FILL_SUFFIX: Record<string, { open: string; filled: string }> = {
	x: { open: 'X1', filled: 'X2' },
	diamond: { open: 'D1', filled: 'D2' },
	triangle: { open: 'T1', filled: 'T2' },
	square: { open: 'S1', filled: 'S2' },
};

/*
 * Where an unpitched rest sits when voices share a stave: one line above the centered
 * line for the up-stemmed voice, one below for the down-stemmed ones, so two voices
 * resting on the same beat don't stack their glyphs on the same spot. Read against
 * vexflow's default treble positioning (the caller leaves `clef` unset), so these are
 * offsets from the middle line rather than real pitches. 'b/4' is the lone-voice center.
 */
const VOICE_REST_KEY = { up: 'd/5', down: 'g/4' } as const;
