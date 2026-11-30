import type { Chord, Note } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Accidental,
	type BarNote,
	type ClefNote,
	GhostNote,
	type GraceNote,
	GraceNoteGroup,
	type Modifier,
	StaveNote,
	type StemmableNote,
	type Tickable,
	type Tuplet,
	Voice,
} from 'vexflow/core';
import { AfterGraceGroup } from './after-grace-group';
import type { Appearance } from './appearance';
import { AttributedClefNote } from './attributed-clef-note';
import type { BarlineTranslator } from './barline-translator';
import type { ChordTranslator } from './chord-translator';
import {
	EPSILON,
	GRACE_SPACING,
	STAVE_LINE_DISTANCE,
	TUPLET_NUMERAL_HALF_HEIGHT,
} from './constants';
import { DisplayTuplet } from './display-tuplet';
import type { DurationTranslator } from './duration-translator';
import { GraceHostGhostNote } from './grace-host-ghost-note';
import { MidKeyNote, type MidKeySpec } from './mid-key-note';
import { MidTimeNote, type MidTimeSpec } from './mid-time-note';
import {
	resolveMiddleLineStems,
	type StemDirection,
	type StemEntry,
	staffMiddleLine,
	stemFromKeyLines,
} from './middle-line-stem';
import type { ScoreReader } from './score-reader';
import {
	type MidClefSpec,
	scaleClefGlyph,
	setClefGlyph,
} from './signature-translator';

/** What a vexflow voice holds: its notes/rests/ghosts, plus the zero-duration BarNotes,
 * ClefNotes, MidKeyNotes, and MidTimeNotes a mid-measure divider or signature puts between them. */
export type VoiceTickable =
	| StemmableNote
	| BarNote
	| ClefNote
	| MidKeyNote
	| MidTimeNote;

/* The duration codes that draw a flag, and so can carry a beam instead. */
const FLAGGED_DURATIONS = new Set([
	'8',
	'16',
	'32',
	'64',
	'128',
	'256',
	'512',
	'1024',
]);

/*
 * Translates one voice's mdom chords to the vexflow tickables that draw them: a StaveNote per
 * chord in onset order, the zero-duration BarNotes and ClefNotes a mid-measure barline or clef
 * change puts between them, and invisible ghosts holding the time no chord covers.
 * ChordTranslator builds the notes themselves; this decides where each one lands and what goes
 * between.
 *
 * Its other methods are the vexflow plumbing that comes with those tickables: wrapping them
 * in a voice, and the font metric and modifier lookups their callers need. One instance per
 * render, shared by the layout (measuring) pass and the draw pass, so both build their
 * voices (and probe that metric) identically.
 */
export class VoiceTranslator {
	constructor(
		private readonly chords: ChordTranslator,
		private readonly durations: DurationTranslator,
		private readonly barlines: BarlineTranslator,
		private readonly reader: ScoreReader,
	) {}

	/* Draw the voices built from here on in the document's glyphs (Appearance.NONE for
	 * vexflow's own). The layout sets it before it measures, so both passes draw alike. */
	useAppearance(appearance: Appearance): void {
		this.chords.useAppearance(appearance);
	}

	/*
	 * One voice's chords as tickables, in onset order. A voice placed by <backup>/<forward>
	 * needn't start at beat 0, be contiguous, or run to the measure's end, so each note lands
	 * at its chord's own measureBeat rather than where document order would put it, keeping it
	 * aligned with the other voices on the stave. GhostNotes hold the beats that leaves
	 * uncovered: before the first chord, between chords, and after the last one up to
	 * `opts.endBeat`. Without that trailing fill, a voice that stops early lets the formatter
	 * cram the other voices' later notes against its last note. See VoiceTickablesOptions for
	 * what the rest of the settings do.
	 */
	tickables(
		chords: Chord[],
		clef: string,
		opts: VoiceTickablesOptions,
	): VoiceTickable[] {
		const {
			endBeat = 0,
			run = [],
			recordStandIn,
			record,
			octaveShiftOf = () => 0,
			defaultStem,
			autoBeams = [],
			stemOf = () => undefined,
			barlines = [],
			midClefs = [],
			midKeys = [],
			midTimes = [],
			drawMidClefs = true,
			staffSpace = STAVE_LINE_DISTANCE,
			staffLines = 5,
		} = opts;
		const beamStems = this.beamStems(chords, clef, {
			autoBeams,
			midClefs,
			octaveShiftOf,
			staffLines,
		});
		const middleStems = defaultStem
			? new Map<Note, StemDirection>()
			: this.middleLineStems(chords, clef, {
					midClefs,
					octaveShiftOf,
					stemOf,
					beamStems,
					staffLines,
				});
		const inTuplet = tupletedLeads(run.length > 0 ? run : chords);
		const tickables: VoiceTickable[] = [];
		// Mid-measure clef changes, consumed the same way the dividers below are. `activeClef`
		// is what the notes after each one are positioned against.
		let activeClef = clef;
		let nextClef = 0;
		let lastClefClearance = 0;
		const flushClefs = (upTo: number) => {
			for (
				let change = midClefs[nextClef];
				change && change.beat <= upTo + EPSILON;
				change = midClefs[nextClef]
			) {
				activeClef = change.clef;
				if (drawMidClefs) {
					const note = new AttributedClefNote(
						change.drawn ?? change.clef,
						change.size.size,
						change.annotation,
						change.source ?? null,
					);
					setClefGlyph(note.getClef(), change.glyph);
					scaleClefGlyph(note.getClef(), change.size.scale);
					lastClefClearance = change.cue ? staffSpace * 0.6 : 0;
					note.setWidth(note.getClef().getWidth() + lastClefClearance);
					tickables.push(note);
				}
				nextClef++;
			}
		};
		// Mid-measure dividers, consumed in order as the cursor reaches each one's beat.
		let nextBarline = 0;
		const flushBarlines = (upTo: number) => {
			for (
				let bar = barlines[nextBarline];
				bar && bar.beat <= upTo + EPSILON;
				bar = barlines[nextBarline]
			) {
				tickables.push(this.barlines.midBarNote(bar.style, bar.color));
				nextBarline++;
			}
		};
		// Mid-measure key and time changes, consumed in engraving order after any divider/clef.
		let nextKey = 0;
		const flushKeys = (upTo: number) => {
			for (
				let change = midKeys[nextKey];
				change && change.beat <= upTo + EPSILON;
				change = midKeys[nextKey]
			) {
				tickables.push(new MidKeyNote(change));
				nextKey++;
			}
		};
		let nextTime = 0;
		const flushTimes = (upTo: number) => {
			for (
				let change = midTimes[nextTime];
				change && change.beat <= upTo + EPSILON;
				change = midTimes[nextTime]
			) {
				tickables.push(new MidTimeNote(change));
				nextTime++;
			}
		};
		const flushInline = (upTo: number) => {
			flushBarlines(upTo);
			flushClefs(upTo);
			flushKeys(upTo);
			flushTimes(upTo);
		};
		// A lone whole, breve, or explicit measure rest fills the whole measure; center its glyph (full-measure-rest convention).
		const soleLead = chords.filter((c) => !c.lead.isGrace).map((c) => c.lead);
		const lone = soleLead.length === 1 ? soleLead[0] : undefined;
		const loneCode = lone?.isRest ? this.durations.code(lone) : undefined;
		const centerWholeRest =
			Boolean(lone?.isMeasureRest) || loneCode === 'w' || loneCode === '1/2';
		let cursor = 0;
		// When `chords` is one staff's slice of a cross-staff `run`, map each grace note to the
		// non-grace chord it precedes in `run`. Graces whose host sits on another staff attach to
		// that host's stand-in ghost in `gapFill` instead of waiting for the next note on this
		// staff (which would collapse separate beats' grace groups together).
		const { graceHost, localRunLeads } = runGraceHosts(chords, run);
		const crossStaffGraces = new Map<Note, { note: GraceNote; lead: Note }[]>();
		// Grace notes steal no time, so they aren't tickables: they accumulate here and
		// attach to the next real note as a GraceNoteGroup modifier, drawn just left of it.
		let pendingGrace: { note: GraceNote; lead: Note }[] = [];
		// After-graces: a trailing cluster with no note left to lead decorates the note it
		// FOLLOWS instead, attaching to the previous tickable as a RIGHT-positioned group so it
		// draws past that notehead.
		const flushAfterGraces = (
			pendingAfter: { note: GraceNote; lead: Note }[],
		) => {
			const host = tickables.at(-1);
			if (!host || pendingAfter.length === 0) {
				return;
			}
			const group = new AfterGraceGroup(pendingAfter.map((g) => g.note));
			if (this.beamsGraceGroup(pendingAfter)) {
				group.beamNotes();
			}
			group.preFormat();
			host.addModifier(group, 0);
			for (const g of pendingAfter) {
				record?.(g.lead, g.note);
			}
		};
		for (const chord of chords) {
			if (chord.lead.isGrace) {
				const hostLead = graceHost.get(chord.lead);
				if (hostLead && !localRunLeads.has(hostLead)) {
					const hostOnset = this.reader.measureBeatOf(hostLead) ?? cursor;
					const entry = {
						note: this.chords.staveNote(
							chord,
							clefAtBeat(clef, midClefs, hostOnset),
							{
								octaveShift: octaveShiftOf(chord.lead),
								defaultStem,
							},
						) as GraceNote,
						lead: chord.lead,
					};
					const list = crossStaffGraces.get(hostLead);
					if (list) {
						list.push(entry);
					} else {
						crossStaffGraces.set(hostLead, [entry]);
					}
					continue;
				}
				pendingGrace.push({
					note: this.chords.staveNote(chord, activeClef, {
						octaveShift: octaveShiftOf(chord.lead),
						defaultStem,
					}) as GraceNote,
					lead: chord.lead,
				});
				continue;
			}
			const onset = this.reader.measureBeatOf(chord.lead) ?? cursor;
			// Flush anything landing at/before the current cursor ahead of ghost padding, then
			// flush anything landing at the note's own onset after the padding so it sits right
			// before the beat it precedes.
			if (onset > cursor + EPSILON) {
				flushInline(cursor);
				tickables.push(
					...this.gapFill(cursor, onset, run, {
						recordStandIn,
						inTuplet,
						crossStaffGraces,
						record,
						prev: tickables.at(-1),
					}),
				);
			}
			flushInline(onset);
			const opensSystem = Boolean(opts.opensSystem) && onset <= EPSILON;
			const staveNote = this.chords.staveNote(chord, activeClef, {
				alignCenter: centerWholeRest,
				staffSpace,
				staffLines,
				multipleVoices: opts.multipleVoices,
				octaveShift: octaveShiftOf(chord.lead),
				defaultStem,
				stem:
					stemOf(chord.lead) ??
					beamStems.get(chord.lead) ??
					middleStems.get(chord.lead),
				slashed: this.reader.isRhythmSlashed(chord.lead),
				styled: this.reader.noteStyleOf(chord.lead),
				opensSystem,
				keyAlters: opensSystem ? opts.keyAlters : undefined,
			});
			const tremoloRatio = this.tremoloTimeModification(
				chord.lead,
				inTuplet.has(chord.lead),
			);
			if (tremoloRatio) {
				staveNote.applyTickMultiplier(tremoloRatio.normal, tremoloRatio.actual);
			}
			const previous = tickables.at(-1);
			if (
				previous instanceof AttributedClefNote &&
				staveNote
					.getModifiers()
					.some((modifier) => modifier instanceof Accidental)
			) {
				// Keep room for the accidental in both the measured and drawn voice.
				previous.setWidth(
					previous.getClef().getWidth() +
						Math.max(lastClefClearance, staffSpace / 2),
				);
			}
			if (pendingGrace.length > 0) {
				const group = new GraceNoteGroup(pendingGrace.map((g) => g.note));
				// The main beam pass skips grace notes (they never enter `byLead`), so a grace
				// cluster beams itself.
				if (this.beamsGraceGroup(pendingGrace)) {
					group.beamNotes();
				}
				// preFormat now so the group's width is available to the layout pass (which reads
				// it to allocate the measure extra room) and stable for draw.
				group.preFormat();
				staveNote.addModifier(group, 0);
				// Give the grace cluster breathing room from the preceding note by padding that
				// note's RIGHT, which pushes the host (and its attached grace) right together so
				// the gap opens before the grace while it stays snug to its host. Inflating the
				// host's own left reservation instead would just let the grace drift left off it.
				// setRightDisplacedHeadPx survives format (only the constructor resets it), but
				// vexflow draws augmentation dots after that displaced-head gap, so skip a note
				// that carries dots, which would otherwise be flung out to the right.
				const prev = tickables.at(-1);
				const prevHasDots = prev
					?.getModifiers()
					.some((m) => m.getCategory() === 'Dot');
				if (prev && !prevHasDots) {
					prev.setRightDisplacedHeadPx(
						prev.getRightDisplacedHeadPx() + GRACE_SPACING,
					);
				}
				// Record grace leads too so a slur from a grace note to its main note
				// resolves in buildSlurs (the GraceNote is a valid Curve endpoint).
				for (const g of pendingGrace) {
					record?.(g.lead, g.note);
				}
				pendingGrace = [];
			}
			record?.(chord.lead, staveNote);
			tickables.push(staveNote);
			cursor = onset + (this.reader.beatsOf(chord.lead) ?? 0);
		}
		// Graces still pending at the end have no note left to lead, so they're after-graces of
		// the last one. Flushed before the trailing ghosts so they anchor to a real note rather
		// than to padding.
		flushAfterGraces(pendingGrace);
		pendingGrace = [];
		// When cross-staff graces remain after the last local note (or when this voice only
		// passes through this staff for its graces), emit their stand-in hosts ahead of any
		// trailing courtesy divider/clef so the courtesy mark still sits at the measure's end.
		if (crossStaffGraces.size > 0 && endBeat > cursor + EPSILON) {
			tickables.push(
				...this.gapFill(cursor, endBeat, run, {
					recordStandIn,
					inTuplet,
					crossStaffGraces,
					record,
					prev: tickables.at(-1),
				}),
			);
			cursor = endBeat;
		}
		// Any trailing divider, courtesy clef, or trailing signature sits after the last note
		// and before trailing ghost padding.
		flushInline(Number.POSITIVE_INFINITY);
		if (endBeat > cursor + EPSILON) {
			tickables.push(
				...this.gapFill(cursor, endBeat, run, {
					recordStandIn,
					inTuplet,
				}),
			);
		}
		return tickables;
	}

	/*
	 * The direction each auto-stemmed beam group's notes take, by lead: vexflow's own rule
	 * (Beam's calculateStemDirection), summing every notehead's distance from the middle line,
	 * down when the group sits on or above it. Read off the staff lines the notes will have,
	 * so it runs before any of them is built. Each note is positioned against the clef in
	 * force at its onset, the same walk through the mid-measure clef changes tickables makes.
	 */
	private beamStems(
		chords: readonly Chord[],
		clef: string,
		opts: BeamStemOptions,
	): Map<Note, 'up' | 'down'> {
		const stems = new Map<Note, 'up' | 'down'>();
		if (opts.autoBeams.length === 0) {
			return stems;
		}
		if (opts.staffLines === 1) {
			const present = new Set(
				chords.filter((c) => !c.lead.isGrace).map((c) => c.lead),
			);
			for (const group of opts.autoBeams) {
				const leads = group.filter((lead) => present.has(lead));
				if (leads.length < 2) {
					continue;
				}
				for (const lead of leads) {
					stems.set(lead, 'up');
				}
			}
			return stems;
		}
		const middleLine = staffMiddleLine(opts.staffLines);
		const lines = new Map<Note, number>();
		let activeClef = clef;
		let nextClef = 0;
		let cursor = 0;
		for (const chord of chords) {
			if (chord.lead.isGrace) {
				continue;
			}
			const onset = this.reader.measureBeatOf(chord.lead) ?? cursor;
			for (
				let change = opts.midClefs[nextClef];
				change && change.beat <= onset + EPSILON;
				change = opts.midClefs[nextClef]
			) {
				activeClef = change.clef;
				nextClef++;
			}
			const sum = this.chords
				.keyLines(chord, activeClef, {
					octaveShift: opts.octaveShiftOf(chord.lead),
					slashed: this.reader.isRhythmSlashed(chord.lead),
				})
				.reduce((total, line) => total + line - middleLine, 0);
			lines.set(chord.lead, sum);
			cursor = onset + (this.reader.beatsOf(chord.lead) ?? 0);
		}
		for (const group of opts.autoBeams) {
			const leads = group.filter((lead) => lines.has(lead));
			// A lone note doesn't beam, so it keeps its own auto stem.
			if (leads.length < 2) {
				continue;
			}
			const sum = leads.reduce(
				(total, lead) => total + (lines.get(lead) ?? 0),
				0,
			);
			for (const lead of leads) {
				stems.set(lead, sum >= 0 ? 'down' : 'up');
			}
		}
		return stems;
	}

	/*
	 * Context-driven stem directions for unbeamed middle-line notes in a lone voice
	 * (Behind Bars pp. 13-14; see resolveMiddleLineStems). Runs before any StaveNote is
	 * built so each note takes its direction in the constructor.
	 */
	private middleLineStems(
		chords: readonly Chord[],
		clef: string,
		opts: MiddleStemOptions,
	): Map<Note, StemDirection> {
		// On a single-line stave, unstemmed notes default upward rather than taking
		// the 5-line middle-line downward fallback (Behind Bars p. 283).
		if (opts.staffLines === 1) {
			return new Map();
		}
		const middleLine = staffMiddleLine(opts.staffLines);
		const entries: StemEntry<Note>[] = [];
		let activeClef = clef;
		let nextClef = 0;
		let cursor = 0;
		let time: Note['time'] = null;
		for (const chord of chords) {
			const lead = chord.lead;
			if (lead.isGrace) {
				continue;
			}
			const onset = this.reader.measureBeatOf(lead) ?? cursor;
			for (
				let change = opts.midClefs[nextClef];
				change && change.beat <= onset + EPSILON;
				change = opts.midClefs[nextClef]
			) {
				activeClef = change.clef;
				nextClef++;
			}
			cursor = onset + (this.reader.beatsOf(lead) ?? 0);
			if (
				lead.isRest ||
				lead.printObject === false ||
				this.reader.noteStyleOf(lead)?.hidden ||
				this.durations.code(lead) === 'w' ||
				lead.stem === 'none'
			) {
				continue;
			}
			time ??= lead.time ?? null;
			const slashed = this.reader.isRhythmSlashed(lead);
			const lines = this.chords.keyLines(chord, activeClef, {
				octaveShift: opts.octaveShiftOf(lead),
				slashed,
			});
			if (lines.length === 0) {
				continue;
			}
			const explicit =
				lead.stem === 'up' || lead.stem === 'down' ? lead.stem : undefined;
			const fixed = explicit ?? opts.stemOf(lead) ?? opts.beamStems.get(lead);
			if (fixed) {
				entries.push({
					key: lead,
					onset,
					direction: fixed,
					onMiddleLine: false,
				});
			} else if (slashed) {
				entries.push({
					key: lead,
					onset,
					direction: 'up',
					onMiddleLine: false,
				});
			} else if (lines.length === 1 && lines[0] === middleLine) {
				entries.push({
					key: lead,
					onset,
					onMiddleLine: !lead.stem && lead.beams.length === 0,
				});
			} else {
				entries.push({
					key: lead,
					onset,
					direction: stemFromKeyLines(lines, middleLine),
					onMiddleLine: false,
				});
			}
		}
		return resolveMiddleLineStems(entries, {
			beat: this.reader.beatUnit(time),
			bar: this.reader.meterBeats(time),
		});
	}

	/*
	 * Ghosts holding the beats from `from` to `to`: first a stand-in for each of the voice's
	 * notes sounding there on another staff, then a dyadic fill for whatever's left (a
	 * <forward>, or a voice that stops early).
	 */
	private gapFill(
		from: number,
		to: number,
		run: readonly Chord[],
		opts: GapFillOptions,
	): GhostNote[] {
		const { recordStandIn, inTuplet, crossStaffGraces, record } = opts;
		const ghosts: GhostNote[] = [];
		let cursor = from;
		for (const chord of run) {
			const lead = chord.lead;
			const onset = this.reader.measureBeatOf(lead);
			const beats = this.reader.beatsOf(lead);
			// Only a note starting right where the fill stands, so a stand-in never skips time,
			// and only one whose written value is known: the fallback code is a guess.
			if (
				lead.isGrace ||
				lead.type === null ||
				onset === null ||
				beats === null ||
				Math.abs(onset - cursor) > EPSILON ||
				onset + beats > to + EPSILON
			) {
				continue;
			}
			const struct = {
				duration: this.durations.code(lead),
				dots: this.reader.dotsOf(lead),
			};
			const graces = crossStaffGraces?.get(lead);
			const ghost =
				graces && graces.length > 0
					? new GraceHostGhostNote(struct)
					: new GhostNote(struct);
			const tremoloRatio = this.tremoloTimeModification(
				lead,
				inTuplet.has(lead),
			);
			if (tremoloRatio) {
				ghost.applyTickMultiplier(tremoloRatio.normal, tremoloRatio.actual);
			}
			if (ghost instanceof GraceHostGhostNote && graces) {
				const group = new GraceNoteGroup(graces.map((g) => g.note));
				if (this.beamsGraceGroup(graces)) {
					group.beamNotes();
				}
				group.preFormat();
				ghost.addModifier(group, 0);
				const prev = ghosts.at(-1) ?? opts.prev;
				const prevHasDots = prev
					?.getModifiers()
					.some((m) => m.getCategory() === 'Dot');
				if (prev && !prevHasDots) {
					prev.setRightDisplacedHeadPx(
						prev.getRightDisplacedHeadPx() + GRACE_SPACING,
					);
				}
				for (const g of graces) {
					record?.(g.lead, g.note);
				}
				crossStaffGraces?.delete(lead);
			}
			ghosts.push(ghost);
			recordStandIn?.(lead, ghost);
			cursor = onset + beats;
		}
		if (to > cursor + EPSILON) {
			ghosts.push(...this.durations.ghostNotes(to - cursor));
		}
		return ghosts;
	}

	/*
	 * Two-note tremolos write each note at the tremolo's full duration with a
	 * <time-modification> (normally 2:1) halving its sounding ticks so the second note
	 * lands at the rhythmic midpoint (Behind Bars p. 227). Notes inside a <tuplet> span
	 * are left to TupletBuilder, which applies the tuplet's own tick multiplier.
	 */
	private tremoloTimeModification(
		lead: Note,
		inTuplet: boolean,
	): { actual: number; normal: number } | null {
		if (inTuplet) {
			return null;
		}
		const tm = lead.timeModification;
		if (!tm || tm.actual <= 0 || tm.normal <= 0) {
			return null;
		}
		const isTwoNoteTremolo = this.reader
			.ornamentsOf(lead)
			.some(
				(o) =>
					o.ornamentType === 'tremolo' &&
					(o.tremoloType === 'start' || o.tremoloType === 'stop'),
			);
		return isTwoNoteTremolo ? tm : null;
	}

	/*
	 * Wrap tickables in a SOFT-mode vexflow Voice at the score's softmax factor. The width-
	 * measuring pass (layout's measureNoteArea) and the draw pass (buildNotes/buildTabNotes)
	 * must build their voices identically, or the measured width and the drawn width disagree
	 * and notes shear; sharing this builder keeps the two passes in lockstep by construction.
	 */
	softVoice(tickables: Tickable[], softmaxFactor: number): Voice {
		return new Voice()
			.setMode(Voice.Mode.SOFT)
			.setSoftmaxFactor(softmaxFactor)
			.addTickables(tickables);
	}

	/*
	 * VexFlow draws a TabNote's fret digits, and the staff-line gap it clears behind them,
	 * centered on the note's start x, but a StaveNote anchors its notehead's LEFT edge there
	 * (the notehead's center sits half a glyph-width to the right). So a fret lines up under
	 * the notehead's left edge, not its center. SystemFormatter.formatAndDraw recenters by shifting the
	 * whole tab note area right by this; doing it there rather than via the fret's own xShift
	 * keeps the cleared gap moving with the digit (clearRect ignores xShift). The width is a
	 * font metric needing a live canvas, so probe it lazily off a throwaway StaveNote and
	 * cache the first non-zero read. The cache lives on this translator instance: one per
	 * render, so each render re-probes at most once against its own canvas.
	 */
	private noteheadHalfWidthCache = 0;

	noteheadHalfWidth(): number {
		if (this.noteheadHalfWidthCache === 0) {
			this.noteheadHalfWidthCache =
				new StaveNote({ keys: ['c/4'], duration: 'q' }).getGlyphWidth() / 2;
		}
		return this.noteheadHalfWidthCache;
	}

	/*
	 * The band a tuplet's bracket and numeral are drawn in. vexflow never positions a Tuplet's
	 * own bounding box, so this rebuilds it from getYPosition: the line Tuplet.draw puts the
	 * bracket on and centers the numeral over, spanning the notes the bracket reaches.
	 */
	tupletRect(tuplet: Tuplet): Rect {
		const notes = tuplet.getNotes();
		const xs = notes.map((note) => note.getAbsoluteX());
		const hw = this.noteheadHalfWidth();
		const left = Math.min(...xs) - hw;
		const range =
			tuplet instanceof DisplayTuplet ? tuplet.getBracketYRange() : null;
		const top =
			(range ? range.top : tuplet.getYPosition()) - TUPLET_NUMERAL_HALF_HEIGHT;
		const bottom =
			(range ? range.bottom : tuplet.getYPosition()) +
			TUPLET_NUMERAL_HALF_HEIGHT;
		return new Rect(left, top, Math.max(...xs) + hw - left, bottom - top);
	}

	/*
	 * Find a note's first attached modifier of a given vexflow category (a GraceNoteGroup,
	 * Bend, Vibrato, …), or undefined. vexflow types getModifiers() loosely, so the find needs
	 * a cast; centralizing it keeps that one unsafe cast in a single auditable place instead of
	 * hand-copied at each call site, including across modules, since layout can't import draw
	 * and its graceWidthOf would otherwise re-roll the same find.
	 */
	findModifier<T extends Modifier>(
		note: { getModifiers(): { getCategory(): string }[] },
		category: string,
	): T | undefined {
		return note.getModifiers().find((m) => m.getCategory() === category) as
			| T
			| undefined;
	}

	/*
	 * Whether a cluster of grace notes beams: two or more of them, all of flagged value. A run of
	 * small notes is beamed together whether or not the exporter wrote <beam> markers (both
	 * MuseScore and LilyPond engrave lilypond_24d's unmarked 16th cluster with a beam), so the
	 * markers only matter for telling a beamed run from a genuinely flagged one, which no
	 * fixture writes.
	 */
	private beamsGraceGroup(graces: ReadonlyArray<{ lead: Note }>): boolean {
		return (
			graces.length > 1 &&
			graces.every((g) => FLAGGED_DURATIONS.has(this.durations.code(g.lead)))
		);
	}
}

/* Lead notes covered by any <tuplet> start..stop span in a voice run. */
function tupletedLeads(chords: readonly Chord[]): Set<Note> {
	const open = new Set<string>();
	const inside = new Set<Note>();
	for (const { lead } of chords) {
		if (lead.isGrace) {
			continue;
		}
		let inSpan = open.size > 0;
		for (const tuplet of lead.tuplets) {
			if (tuplet.tupletType === 'start') {
				open.add(tuplet.number);
				inSpan = true;
			} else if (tuplet.tupletType === 'stop') {
				inSpan = true;
				open.delete(tuplet.number);
			}
		}
		if (inSpan) {
			inside.add(lead);
		}
	}
	return inside;
}

/*
 * Map each grace note in `run` to the lead note of the non-grace chord it precedes, and collect
 * the `run` leads that are drawn on this staff (`chords`). A grace whose host is not in
 * `localRunLeads` leads a main note on another staff and attaches to its stand-in ghost.
 */
function runGraceHosts(
	chords: readonly Chord[],
	run: readonly Chord[],
): { graceHost: Map<Note, Note>; localRunLeads: Set<Note> } {
	const graceHost = new Map<Note, Note>();
	const localRunLeads = new Set<Note>();
	if (run.length === 0) {
		return { graceHost, localRunLeads };
	}
	const runLeadOf = new Map<Note, Note>();
	let pending: Note[] = [];
	for (const chord of run) {
		if (chord.lead.isGrace) {
			for (const note of chord.notes) {
				pending.push(note);
			}
		} else {
			for (const note of chord.notes) {
				runLeadOf.set(note, chord.lead);
			}
			for (const note of pending) {
				graceHost.set(note, chord.lead);
			}
			pending = [];
		}
	}
	for (const chord of chords) {
		if (!chord.lead.isGrace) {
			localRunLeads.add(runLeadOf.get(chord.lead) ?? chord.lead);
		}
	}
	return { graceHost, localRunLeads };
}

/* The clef in effect at `beat`, after walking any mid-measure clef changes up to it. */
function clefAtBeat(
	openingClef: string,
	midClefs: readonly MidClefSpec[],
	beat: number,
): string {
	let active = openingClef;
	for (const change of midClefs) {
		if (change.beat <= beat + EPSILON) {
			active = change.clef;
		} else {
			break;
		}
	}
	return active;
}

interface GapFillOptions {
	recordStandIn?: (lead: Note, ghost: GhostNote) => void;
	inTuplet: ReadonlySet<Note>;
	crossStaffGraces?: Map<Note, { note: GraceNote; lead: Note }[]>;
	record?: (lead: Note, staveNote: StaveNote) => void;
	prev?: VoiceTickable;
}

/* The settings VoiceTranslator.tickables applies to one voice. */
export interface VoiceTickablesOptions {
	/* Pad the voice with ghost notes out to this beat, so an underfull measure still
	 * reserves the trailing space the meter asks for. */
	endBeat?: number;
	/* Called with each lead note and the StaveNote built for it, as they are built, so a
	 * caller can index them. */
	// vet-ignore objects-over-callbacks: this fires DURING the call, handing back what the
	// call is building, and one VoiceTranslator is shared by the layout pass and the draw pass
	// (their measured and drawn widths have to match). An Events surface on it would deliver
	// the layout pass's notes to the draw pass's listener and back, which is the bug this
	// per-call collector cannot have.
	record?: (lead: Note, staveNote: StaveNote) => void;
	/* Per-note octave shift, since a mid-measure clef change can vary it note by note
	 * rather than it being one value for the stave. */
	octaveShiftOf?: (lead: Note) => number;
	/* The whole voice, across every staff, when `chords` is only this staff's share of it.
	 * A note the voice drew on another staff leaves a hole here, held by a ghost of that
	 * note's own written value (see standIns) rather than by a dyadic fill: a triplet 16th
	 * isn't dyadic, and each staff has to count the voice's time in the same notes the
	 * voice is written in. */
	run?: readonly Chord[];
	/* Called with each stand-in ghost and the lead it holds the place of, so a caller can
	 * put it under the same tuplet as that note. */
	// vet-ignore objects-over-callbacks: per-call, for the reason `record` is.
	recordStandIn?: (lead: Note, ghost: GhostNote) => void;
	/* Stem direction for notes without an explicit <stem>. */
	defaultStem?: 'up' | 'down';
	/* The beam groups (their lead notes) whose stems point wherever vexflow's beam would
	 * point them: one direction for the whole group, from where its noteheads sit. Each
	 * group's notes are built stemmed that way, so the Beam has nothing to re-stem. */
	autoBeams?: readonly (readonly Note[])[];
	/* A direction settled for a note before its staff was built (a beam crossing staves,
	 * see VoiceBuilder.planStems), winning over everything else. */
	stemOf?: (lead: Note) => 'up' | 'down' | undefined;
	/* The measure's mid-measure dividers (see ScoreReader.midBarlinesOf), each inserted as
	 * a zero-duration BarNote just before the first note at or past its beat. */
	barlines?: readonly { beat: number; style: string; color?: string | null }[];
	/* The measure's mid-measure clef changes (see ScoreReader.midClefsOf). Each one re-aims
	 * every LATER note's staff position. */
	midClefs?: readonly MidClefSpec[];
	/* Mid-measure key changes (see ScoreReader.midKeysOf), drawn on the first voice. */
	midKeys?: readonly MidKeySpec[];
	/* Mid-measure time changes (see ScoreReader.midTimesOf), drawn on the first voice. */
	midTimes?: readonly MidTimeSpec[];
	/* Also emit the small ClefNote glyph for each midClef. Like a divider, the glyph belongs
	 * to the measure, so it rides on the first voice only. */
	drawMidClefs?: boolean;
	staffSpace?: number;
	/* Number of visible staff lines on this notation stave (1–5; default 5). */
	staffLines?: number;
	multipleVoices?: boolean;
	/* This measure opens a new system (system > 0), so a tied-into note at beat 0 repeats
	 * its accidental (Behind Bars p. 80). */
	opensSystem?: boolean;
	/* The new system's opening key signature alterations by step. */
	keyAlters?: ReadonlyMap<string, number>;
}

/* What VoiceTranslator.beamStems reads besides the chords and the opening clef. */
interface BeamStemOptions {
	/* The auto-stemmed beam groups, by lead. */
	autoBeams: readonly (readonly Note[])[];
	/* The measure's clef changes, walked by onset as tickables walks them. */
	midClefs: readonly MidClefSpec[];
	/* How far off its sounding pitch each lead is drawn. */
	octaveShiftOf: (lead: Note) => number;
	/* Number of visible staff lines on this notation stave (1–5). */
	staffLines: number;
}

/* What VoiceTranslator.middleLineStems reads besides the chords and the opening clef. */
interface MiddleStemOptions {
	midClefs: readonly MidClefSpec[];
	octaveShiftOf: (lead: Note) => number;
	stemOf: (lead: Note) => StemDirection | undefined;
	beamStems: ReadonlyMap<Note, StemDirection>;
	staffLines: number;
}
