import type {
	BeamRun,
	Chord,
	Barline as MBarline,
	Note,
} from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Accidental,
	Barline,
	BarNote,
	Beam,
	Bend,
	Clef,
	ClefNote,
	Dot,
	GhostNote,
	GraceNote,
	GraceNoteGroup,
	getBottomY,
	getInitialOffset,
	KeySignature,
	Modifier,
	type NoteHead,
	type RenderContext,
	Stave,
	type StaveModifier,
	StaveModifierPosition,
	StaveNote,
	Stem,
	type StemmableNote,
	Stroke,
	type TabNote,
	type TabStave,
	type Tickable,
	TickContext,
	TimeSignature,
	Tuplet,
	type Note as VexNote,
	Vibrato,
	type Voice,
} from 'vexflow/core';
import { AfterGraceGroup } from './after-grace-group';
import { AlignedFormatter } from './aligned-formatter';
import { BAR_STYLE_TYPES } from './barline-translator';
import { tuckChordAccidentals } from './chord-accidental-overlap';
import type { ChordTranslator } from './chord-translator';
import { CollisionResolver } from './collision-resolver';
import type { ConnectorDrawer } from './connector-drawer';
import {
	FAR,
	GRACE_GROUP_SPACING_STAVE,
	GRACE_SPACING,
	LYRIC_ABOVE_NOTE_CLEARANCE,
	LYRIC_ABOVE_Y_OFFSET,
	LYRIC_NOTE_CLEARANCE,
	LYRIC_Y_OFFSET,
	STAVE_LINE_DISTANCE,
	TAB_CURVE_RISE,
	TECHNICAL_EDGE_GAP,
	TECHNICAL_ROW_GAP,
	TIE_APEX_RISE,
	TUPLET_NUMERAL_HALF_HEIGHT,
	TUPLET_SLUR_GAP,
} from './constants';
import { DisplayTuplet } from './display-tuplet';
import { FingeringAnnotation } from './fingering-annotation';
import { beatKey } from './harmony-spacing';
import { Ink } from './ink';
import { InvisibleStaveNote } from './invisible-stave-note';
import type { LyricPlacer } from './lyric-placer';
import { MidKeyNote } from './mid-key-note';
import { MidTimeNote } from './mid-time-note';
import type { PaintVoice } from './paint-op';
import { PauseMark } from './pause-mark';
import { RecordingCanvasContext } from './recording-canvas-context';
import type { ScoreReader } from './score-reader';
import { SpacedBeam } from './spaced-beam';
import type { SpannerBuilder } from './spanner-builder';
import type { SpillTracker } from './spill-tracker';
import { notationScaleOf } from './staff-key-signature';
import { StaffScaler } from './staff-scaler';
import { StaveArticulation } from './stave-articulation';
import { StaveOrnament } from './stave-ornament';
import { StemWidth } from './stem-width';
import { TabBend } from './tab-bend';
import { pinTabPlayingMarks } from './tab-playing-marks';
import { TechnicalAnnotation } from './technical-annotation';
import { isTechnicalMark } from './technical-mark';
import { VexmlStaveNote } from './vexml-stave-note';
import { VoiceArticulationPlacer } from './voice-articulation-placer';
import { offsetAdjacentVoices, type VoiceTieEnds } from './voice-note-offset';
import type { VoiceTranslator } from './voice-translator';

/*
 * Justifies and draws one system's pending staves once its measure column completes: the
 * shared vexflow format that aligns same-tick notes across the column's staves, and the
 * measurement/pinning that has to ride on it: lyric baselines, technical columns, tab
 * bend/vibrato stretching, and the collision obstacles for everything just drawn. One
 * instance lives and dies with its DrawPass.
 */
export class SystemFormatter {
	private readonly context: RenderContext;
	private readonly translator: VoiceTranslator;
	private readonly chords: ChordTranslator;
	private readonly spanners: SpannerBuilder;
	private readonly connectorDrawer: ConnectorDrawer;
	private readonly lyricPlacer: LyricPlacer;
	private readonly collisionResolver: CollisionResolver;
	private readonly spill: SpillTracker;
	private readonly reporter: SystemReporter;
	private readonly softmaxFactor: number;
	private readonly notationColor: string;
	private readonly byLead: ReadonlyMap<Note, StaveNote>;
	private readonly noteVoices:
		| ReadonlyMap<StaveNote | TabNote, PaintVoice>
		| undefined;
	private readonly crossStaveNotes: ReadonlySet<StaveNote>;
	private readonly scaler = new StaffScaler();
	private readonly stemWidth = new StemWidth();
	private readonly articulationPlacer = new VoiceArticulationPlacer();

	constructor(private readonly opts: SystemFormatterOptions) {
		this.context = opts.context;
		this.translator = opts.translator;
		this.chords = opts.chords;
		this.spanners = opts.spanners;
		this.connectorDrawer = opts.connectorDrawer;
		this.lyricPlacer = opts.lyricPlacer;
		this.collisionResolver = opts.collisionResolver;
		this.spill = opts.spill;
		this.reporter = opts.reporter;
		this.softmaxFactor = opts.softmaxFactor;
		this.notationColor = opts.notationColor;
		this.byLead = opts.byLead;
		this.noteVoices = opts.noteVoices;
		this.crossStaveNotes = opts.crossStaveNotes;
	}

	private voiceOfNote(
		note: StaveNote | TabNote | undefined,
	): PaintVoice | null {
		return (note && this.noteVoices?.get(note)) ?? null;
	}

	/*
	 * Square up the opening repeat sign and the time signature across a measure's staves, and
	 * return the repeat's x (null when the measure opens with none).
	 *
	 * Both belong to the MEASURE rather than to one stave, so they should read as one vertical
	 * column, but vexflow lays each stave's begin modifiers out on its own, so they shear apart
	 * whenever the glyphs ahead of them differ in width: a treble clef plus a time signature is
	 * wider than a bare "TAB" glyph, and a grand staff can carry a different key per stave
	 * (staves_different_keys), or a key on one stave and none on another (transpose). The widest
	 * stave wins and the rest are pushed out to match.
	 *
	 * The clef and key are deliberately NOT squared up, which is where this parts company with
	 * vexflow's own Stave.formatBegModifiers: a key signature is engraved flush after its own
	 * clef, so those already sit where they belong, and equalizing them would pad every
	 * multi-stave system's opening for nothing. The note start is unified separately, in
	 * formatAndDraw.
	 *
	 * One pass for both, because Stave.format() reassigns every modifier's x, and running two
	 * alignments in sequence would have the second one's format() undo the first.
	 */
	alignBegModifiers(staves: readonly Stave[]): number | null {
		const repeats: StaveModifier[] = [];
		const timeSignatures: StaveModifier[] = [];
		for (const stave of staves) {
			stave.format(); // modifier x isn't assigned until the stave lays itself out
			for (const modifier of stave.getModifiers(StaveModifierPosition.BEGIN)) {
				if (
					modifier instanceof Barline &&
					modifier.getType() === Barline.type.REPEAT_BEGIN
				) {
					repeats.push(modifier);
				} else if (modifier.getCategory() === TimeSignature.CATEGORY) {
					timeSignatures.push(modifier);
				}
			}
		}
		this.squareUp(timeSignatures);
		return repeats.length > 0 ? this.squareUp(repeats) : null;
	}

	/*
	 * Format a system's staves together and draw their notes. A note's absolute x is its
	 * (shared) tick-context x plus its own stave's note-start x, so two things must hold
	 * for same-tick notes to line up across staves: a single Formatter shares the tick
	 * contexts, and every stave starts its note area at the same x. Staves are equalized
	 * to the widest note start (a treble clef is wider than the "TAB" glyph); otherwise
	 * the columns shear apart even when the ticks match. Returns the topmost/lowest y any
	 * content reaches so the page can grow to fit high notes and deep ledger lines.
	 */
	private voiceTieEnds(
		noteChords: ReadonlyArray<{ note: StaveNote; chord: Chord }>,
	): VoiceTieEnds {
		const starts = new Set<StaveNote>();
		const stops = new Set<StaveNote>();
		for (const { note, chord } of noteChords) {
			for (const member of chord.notes) {
				for (const tie of this.opts.reader.tiesOf(member)) {
					if (tie.tieType === 'start') {
						starts.add(note);
					} else if (tie.tieType === 'stop') {
						stops.add(note);
					}
				}
			}
		}
		return { starts, stops };
	}

	formatAndDraw(
		pending: PendingStave[],
		column: FormatColumn,
	): {
		top: number;
		bottom: number;
	} {
		if (pending.length === 0) {
			return { top: Infinity, bottom: 0 };
		}

		// The leading pad sits inside the stave but off-limits to the formatter, the mirror of
		// the trailing one below: the first note starts clear of the barline so a directive
		// centered on it prints in the gap instead of over the divider.
		const paddedStartX =
			Math.max(...pending.map((p) => p.stave.getNoteStartX())) +
			column.measureLeadingPad;
		const noteEndX = Math.min(...pending.map((p) => p.stave.getNoteEndX()));
		for (const p of pending) {
			p.stave.setNoteStartX(paddedStartX);
			for (const vexVoice of p.vexVoices) {
				vexVoice.setStave(p.stave);
				// Voice.setStave doesn't reach the tickables; Voice.draw does that, which is
				// too late for a cross-staff beam: it draws with its owning stave's row, before
				// the lower row's voices have drawn, so its notes a stave away still sit at the
				// stave-less origin and their stems shoot off the top of the page. Setting each
				// note's stave here is what Voice.draw would do anyway, just early enough for
				// every beam to read real y's.
				for (const note of vexVoice.getTickables()) {
					note.setStave(p.stave);
					this.scaler.scaleNote(note, notationScaleOf(p.stave));
				}
			}
		}

		for (const p of pending) {
			for (const beam of p.beams) {
				this.scaler.scaleBeam(beam, beamScale(beam));
			}
		}

		// joinVoices per stave (voices on one stave share accidental/stem columns), then
		// format every voice at once to share tick contexts across staves. The note area
		// was sized to a global px-per-tick, so spacing stays consistent across measures.
		const rightLimit =
			noteEndX - Stave.defaultPadding - column.measureTrailingPad;
		const availableWidth = Math.max(1, rightLimit - paddedStartX);
		let harmonySpans: Map<Tickable, number> | undefined;
		if (column.harmonyBeatSpans && column.harmonyBeatSpans.size > 0) {
			harmonySpans = new Map();
			for (const p of pending) {
				for (const { note, chord } of [...p.noteChords, ...p.tabChords]) {
					const beat = this.opts.reader.measureBeatOf(chord.lead);
					const span =
						beat !== null
							? column.harmonyBeatSpans.get(beatKey(beat))
							: undefined;
					if (span === undefined || span <= 0) {
						continue;
					}
					// Skip beats whose natural softmax share already clears the symbol so
					// spacious bars keep their exact default note x positions.
					const voice = note.getVoice();
					const expected = voice
						? voice.softmax(note.getTicks().value()) * availableWidth
						: 0;
					if (expected < span + 8) {
						harmonySpans.set(note, span);
					}
				}
			}
			if (harmonySpans.size === 0) {
				harmonySpans = undefined;
			}
		}
		const formatter = new AlignedFormatter({
			softmaxFactor: this.softmaxFactor,
			harmonySpans,
		});
		for (const p of pending) {
			this.articulationPlacer.place(p.vexVoices, p.defaultStems);
			this.prepareMergedRestFermatas(p);
			formatter.joinVoices(p.vexVoices);
			this.pinSimultaneousPitchedRests(p);
			offsetAdjacentVoices(
				p.vexVoices,
				p.vexVoices.length > 1 ? this.voiceTieEnds(p.noteChords) : undefined,
			);
			tuckChordAccidentals(p.vexVoices);
		}
		for (const p of pending) {
			this.stackScaledMarks(p);
		}
		const allVoices = pending.flatMap((p) => p.vexVoices);
		// The trailing pad is inside the stave but off-limits to the formatter, so the last
		// note stops short of the barline and its words directive prints in the gap.
		let startX = paddedStartX;
		const desiredStartX = this.desiredNoteStart(pending, column, startX);
		if (desiredStartX > startX) {
			// Use only spare width for the larger gap in a tightly set measure.
			// Moving the note start any farther can push notes over the far barline.
			const minimum = formatter.preCalculateMinTotalWidth(allVoices);
			startX = Math.max(startX, Math.min(desiredStartX, rightLimit - minimum));
			for (const { stave } of pending) {
				stave.setNoteStartX(startX);
			}
		}
		const justifyWidth = rightLimit - startX;
		formatter.format(allVoices, Math.max(1, justifyWidth), {
			context: this.context,
		});
		this.closeHiddenGaps(allVoices);
		if (this.opts.documentPositions) {
			const placements: {
				note: VexNote;
				x: number;
				formatted: number;
				target: number;
			}[] = [];
			for (const p of pending) {
				for (const { note, chord } of [...p.noteChords, ...p.tabChords]) {
					const position = this.opts.reader.positionOf(chord.lead);
					if (position?.x !== null && position?.x !== undefined) {
						const formatted = note.getTickContext().getX();
						const target = p.stave.getX() + position.x + position.dx;
						const x =
							formatted + target - note.getAbsoluteX() - note.getXShift();
						placements.push({ note, x, formatted, target });
					}
				}
			}
			// A default-x was measured against the document's own opening clef, key and time.
			// When an edit widens that opening (a key with more sharps, say), the stored x
			// would land the first notes on the signature and squeeze their graces, so the
			// whole measure moves right until its first notes clear the opening as vexml set it.
			// Strict keeps the document's x even then.
			const firstFormatted = Math.min(...placements.map((p) => p.formatted));
			const shift =
				this.opts.documentPositions === 'strict'
					? 0
					: Math.max(
							0,
							...placements
								.filter((p) => p.formatted === firstFormatted)
								.map((p) => p.formatted - p.x),
						);
			// Keep the formatter's shared beat positions for the entire column if
			// clearing the opening would push any imported note through the barline.
			const fits =
				this.opts.documentPositions === 'strict' ||
				placements.every(({ note, target }) => {
					const { notePx, rightDisplacedHeadPx, modRightPx } =
						note.getMetrics();
					return (
						target + shift + notePx + rightDisplacedHeadPx + modRightPx <=
						rightLimit
					);
				});
			if (fits) {
				for (const { note, x } of placements) {
					// Give this note its own context: changing the shared one would move
					// unpositioned notes at the same tick on other staves too.
					const context = new TickContext().addTickable(note).preFormat();
					context.setX(x + shift);
				}
			}
		}
		this.pushAfterGraces(allVoices, noteEndX);
		this.placePauseMarks(pending, noteEndX);
		for (const p of pending) {
			this.orderFermatasOutsideOrnaments(p);
			this.applyTrillLifts(p, column.trillLifts);
			this.placeRests(p);
			this.moveRestsOffBeams(p);
		}

		let bottom = 0;
		// Track how high content rises above the staves from each note's noteheads and its
		// (beam-extended) stem tip. Deliberately NOT note.getBoundingBox().getY(): that
		// unions in attached modifiers, and a GraceNoteGroup's box reports a bogus near-
		// origin y that would wrongly claim the note reaches the top of the page. Beams/
		// tuplets sit a hair higher than the stem; the PAGE_MARGIN_TOP buffer the crop keeps
		// above this top covers them (their own getBoundingBox is unreliable too).
		let top = Infinity;
		// A notation grace group's placement, keyed by its main note's (shared) tick context, so
		// a tab grace group at the same tick can match its notation counterpart by identity.
		const notationGraces = new Map<unknown, GracePlacement>();
		const notationAfterGraces = new Map<unknown, number>();
		const maxNotationModLeft = this.maxNotationModLeftByTick(pending);
		for (const p of pending) {
			if (p.isTab) {
				continue;
			}
			this.alignStaveGraces(p.vexVoices);
			this.closeStaveGraces(p.vexVoices, maxNotationModLeft);
			for (const vexVoice of p.vexVoices) {
				for (const note of vexVoice.getTickables() as StaveNote[]) {
					for (const mod of note.getModifiers()) {
						if (mod instanceof AfterGraceGroup) {
							notationAfterGraces.set(note.getTickContext(), mod.getReach());
						} else if (mod instanceof GraceNoteGroup) {
							const pullback = this.releaseGraces(note, mod);
							notationGraces.set(note.getTickContext(), {
								width: mod.getWidth(),
								pullback,
							});
						}
					}
				}
			}
		}
		// One lyric baseline per stave row, shared by every measure of the system: a verse is a
		// line of text, so its syllables all have to hang at the same height. Measured here as
		// a DROP below the bottom staff line: how far this column's lowest note pushes the
		// verse past LYRIC_Y_OFFSET, so a note on ledger lines below the stave doesn't print
		// through its own syllable. The column can only see its own measure, so the drop the
		// rest of the system needs arrives from the previous pass (see LyricPlacer);
		// on the first pass each column still rides its own notes and the verse steps.
		const lyricDrops = new Map<number, number>();
		const lyricRises = new Map<number, number>();
		for (const p of pending) {
			if (p.isTab) {
				continue;
			}
			for (const note of p.staveNotes) {
				// The stave reaches the notes via Voice.draw, which hasn't run yet; the note
				// bounds need it now. Setting it early is what draw would do anyway.
				note.setStave(p.stave);
			}
		}
		for (const p of pending) {
			if (p.isTab) {
				continue;
			}
			const floorY = p.stave.getBottomLineY();
			const ceilY = p.stave.getYForLine(0);
			let drop = Math.max(lyricDrops.get(p.row) ?? 0, LYRIC_Y_OFFSET);
			let rise = Math.max(lyricRises.get(p.row) ?? 0, LYRIC_ABOVE_Y_OFFSET);
			// Extend two-note tremolo stems now that all staves and x positions are set, so
			// cross-staff pairs see both staves and lyric drops/spill see final stem tips.
			for (const tremolo of p.tremolos) {
				tremolo.extendStems();
				tremolo.placeFermatas();
			}
			// Extend unbeamed cross-staff chord stems to reach the far stave's outermost notehead.
			for (const { tip, base } of p.crossStaffChords ?? []) {
				const baseYs = base.getYs();
				if (baseYs.length > 0) {
					tip.crossStaffStemBaseY =
						tip.getStemDirection() === Stem.UP
							? Math.max(...baseYs)
							: Math.min(...baseYs);
				}
			}
			for (const note of p.staveNotes) {
				if (this.isHidden(note)) {
					continue;
				}
				drop = Math.max(
					drop,
					this.noteBottom(note) + LYRIC_NOTE_CLEARANCE - floorY,
				);
				rise = Math.max(
					rise,
					ceilY - (this.noteGlyphTop(note) - LYRIC_ABOVE_NOTE_CLEARANCE),
				);
				// Marks stacked under the stave sit where the verse hangs: clear their bottom
				// edge too. Their y comes from format state, so this is exact on pass one.
				const marksBottom = this.belowMarksBottom(note, p.stave, p.beams);
				if (marksBottom !== null) {
					drop = Math.max(drop, marksBottom + LYRIC_NOTE_CLEARANCE - floorY);
				}
				const marksTop = this.aboveMarksTop(note, p.stave, p.beams);
				if (marksTop !== null) {
					rise = Math.max(
						rise,
						ceilY - (marksTop - LYRIC_ABOVE_NOTE_CLEARANCE),
					);
				}
			}
			lyricDrops.set(p.row, drop);
			this.lyricPlacer.recordDrop(column.systemIndex, p.row, drop);
			lyricRises.set(p.row, rise);
			this.lyricPlacer.recordRise(column.systemIndex, p.row, rise);
		}
		for (const p of pending) {
			if (p.isTab) {
				// setStave before stretching so each note's getAbsoluteX() is in true stave
				// coordinates: the stretch helpers compare it against stave.getNoteEndX().
				const tabStave = p.stave as TabStave;
				// Center each fret (and its cleared staff-line gap) under the notation
				// notehead, which is left-anchored at the shared start x: shift the tab note
				// area right by half a notehead. Safe post-format: the column's staves are
				// already drawn before the format pass and the formatter never reads
				// getAbsoluteX, so only the notes, their gaps, and note-anchored modifiers
				// (bends/annotations) move.
				tabStave.setNoteStartX(startX + this.translator.noteheadHalfWidth());
				for (const vexVoice of p.vexVoices) {
					for (const note of vexVoice.getTickables()) {
						note.setStave(tabStave);
					}
				}
				this.stretchVibratos(tabStave, p.vexVoices);
				this.stretchBends(tabStave, p.vexVoices);
				this.pinTabAnnotations(tabStave, p);
				this.alignTabGraces(p, notationGraces, notationAfterGraces, noteEndX);
			} else {
				this.stretchBends(p.stave, p.vexVoices);
				this.stackMultiVoiceArticulations(p);
				this.clearRestFermatas(p);
			}
			this.pinTechnicals(p);
			// Exclude grace notes from lyric placement and melisma bounds: a grace note
			// belongs to its following host syllable rather than extending a prior melisma.
			const graceNotes =
				p.graceChords.length > 0
					? new Set(p.graceChords.map((entry) => entry.note))
					: null;
			this.lyricPlacer.pin(
				graceNotes
					? p.staveNotes.filter((note) => !graceNotes.has(note))
					: p.staveNotes,
				p.row,
				p.stave.getBottomLineY() +
					Math.max(
						lyricDrops.get(p.row) ?? LYRIC_Y_OFFSET,
						this.lyricPlacer.carriedDrop(column.systemIndex, p.row),
					),
				{
					system: column.systemIndex,
					aboveBaseline:
						p.stave.getYForLine(0) -
						Math.max(
							lyricRises.get(p.row) ?? LYRIC_ABOVE_Y_OFFSET,
							this.lyricPlacer.carriedRise(column.systemIndex, p.row),
						),
				},
			);
			for (const vexVoice of p.vexVoices) {
				for (const note of vexVoice.getTickables()) {
					// A mid-measure BarNote or ClefNote has no stem and no ledger lines to
					// restyle; both draw in the context ink like the stave does.
					if (
						note instanceof BarNote ||
						note instanceof ClefNote ||
						note instanceof MidKeyNote ||
						note instanceof MidTimeNote
					) {
						continue;
					}
					// VexFlow's Metrics hand every Stem a hardcoded strokeStyle:'black' that its
					// drawWithStyle lays over the context ink, so stems ignore notation.color while
					// the noteheads/staves/clefs it colors don't. Restyle each note's stem to match.
					// Covers beamed stems too: the beam renders this same Stem object.
					(note as StemmableNote).getStem()?.setStyle({
						strokeStyle: this.notationColor,
					});
					// Ledger lines use the stave's hardcoded defaultLedgerLineStyle (gray #444),
					// overriding the context ink the same way. Their own ink role keeps that gray
					// until a notation color is set (see Ink); lineWidth is left to the stave
					// default.
					if (note instanceof StaveNote) {
						note.setLedgerLineStyle({ strokeStyle: Ink.LEDGER });
					}
				}
			}
			// The score's own per-element colors (<note color>, <notehead color>, <stem color>)
			// go on last so they win over the configured notation ink above.
			for (const { note, chord } of [...p.noteChords, ...p.graceChords]) {
				this.chords.applyNoteColors(note, chord);
			}
			p.vexVoices.forEach((vexVoice, index) => {
				RecordingCanvasContext.withVoice(
					this.context,
					p.voiceTags?.[index] ?? null,
					() =>
						this.stemWidth.drawScaled(notationScaleOf(p.stave), () =>
							vexVoice.draw(this.context, p.stave),
						),
				);
			});
			// The mid-measure dividers vexflow drew nothing for: their BarNote reserved the
			// width and now has a formatted x, so paint the real stroke over it.
			for (const { note, style } of p.midBars) {
				if (BAR_STYLE_TYPES[style] === undefined) {
					this.connectorDrawer.paintBarStyle(
						p.stave,
						note.getAbsoluteX(),
						style,
					);
				}
			}
			for (const beam of p.beams) {
				const notes = beam.getNotes() as Array<StaveNote | TabNote>;
				RecordingCanvasContext.withVoice(
					this.context,
					this.voiceOfNote(notes[0]),
					() =>
						this.stemWidth.drawScaled(beamScale(beam), () =>
							beam.setContext(this.context).drawWithStyle(),
						),
				);
				if (p.isTab) {
					const left = notes[0]?.getStemX() ?? 0;
					const right = notes.at(-1)?.getStemX() ?? left;
					const beamY = beam.getBeamYToDraw();
					const dir = beam.getStemDirection();
					const beamEdge = beamY + beam.renderOptions.beamWidth * dir;
					const ys = notes.flatMap((note) => {
						const { topY, baseY } = note.getStemExtents();
						return [topY, baseY];
					});
					const topY = Math.min(beamY, beamEdge, ...ys);
					const botY = Math.max(beamY, beamEdge, ...ys);
					const rect = new Rect(left, topY, right - left, botY - topY);
					top = Math.min(top, topY);
					bottom = Math.max(bottom, botY);
					this.recordStaveSpill(p, rect);
					this.collisionResolver.add({ rect, kind: 'note', band: p.row });
					continue;
				}
				const staveNotes = notes as StaveNote[];
				// A cross-staff beam parks outside one of its staves, over notes whose own spill
				// leaves out the stems crossing the gap (see crossStaveNotes). Nothing else
				// reports the beam's span there, so the lyrics hanging over that stave would
				// sit on it; report the beam itself to the stave it stands outside of.
				if (staveNotes.some((note) => this.crossStaveNotes.has(note))) {
					const left = staveNotes[0]?.getStemX() ?? 0;
					const right = staveNotes[staveNotes.length - 1]?.getStemX() ?? left;
					const singleSided =
						new Set(staveNotes.map((note) => note.getStemDirection())).size ===
						1;
					let rect: Rect;
					if (singleSided) {
						// A single-sided outer cross-staff beam sits outside one stave; measure
						// the beam bar itself (not the un-extended stem tips across both staves,
						// which would form a tall wall across the inter-staff gap).
						const y0 = beam.getBeamYToDraw();
						const y1 = beam.getSlopeY(right, left, y0, beam.slope);
						const dir = beam.getStemDirection();
						const levelDist =
							beam instanceof SpacedBeam
								? beam.levelDistance()
								: beam.renderOptions.beamWidth * 1.5;
						const depth =
							beam.renderOptions.beamWidth +
							Math.max(beam.getBeamCount() - 1, 0) * levelDist;
						const topY = Math.min(y0, y1, y0 + depth * dir, y1 + depth * dir);
						const botY = Math.max(y0, y1, y0 + depth * dir, y1 + depth * dir);
						rect = new Rect(left, topY, right - left, botY - topY);
					} else {
						const tips = staveNotes.map((note) => note.getStemExtents().topY);
						rect = new Rect(
							left,
							Math.min(...tips),
							right - left,
							Math.max(...tips) - Math.min(...tips),
						);
					}
					const host = this.spillHost(rect, staveNotes, pending, p);
					this.recordStaveSpill(host, rect);
					// Register the cross-staff beam as an obstacle so dynamics and words clear
					// it. An outer beam sits beside its host stave only; a between-staves beam
					// spans the gap and is registered on every stave it connects.
					if (singleSided) {
						this.collisionResolver.add({
							rect,
							kind: 'note',
							band: host.row,
						});
					} else {
						const slices = (beam instanceof SpacedBeam
							? beam.crossStaffBeamSlices()
							: null) ?? [
							new Rect(
								rect.x,
								rect.y,
								rect.w,
								Math.max(rect.h, beam.renderOptions.beamWidth),
							),
						];
						const beamStaves = new Set(
							staveNotes.map((note) => note.getStave()),
						);
						for (const candidate of pending) {
							if (beamStaves.has(candidate.stave)) {
								for (const slice of slices) {
									this.collisionResolver.add({
										rect: slice,
										kind: 'cross-beam',
										band: candidate.row,
									});
								}
							}
						}
					}
				}
			}
			for (const tremolo of p.tremolos) {
				RecordingCanvasContext.withVoice(
					this.context,
					this.voiceOfNote(tremolo.from),
					() => tremolo.setContext(this.context).draw(),
				);
			}
			this.offsetTupletsOverArticulations(p);
			this.offsetTupletsOverTechnicals(p);
			this.offsetTupletsOverSlurs(p);
			this.separateOverlappingTuplets(p);
			for (const tuplet of p.tuplets) {
				RecordingCanvasContext.withVoice(
					this.context,
					this.voiceOfNote(tuplet.getNotes()[0] as StaveNote | undefined),
					() => tuplet.setContext(this.context).draw(),
				);
				// The numeral (and bracket) sits in the band the above- and below-stave text
				// drawn next lands in, and it can't move off its notes, so it's an obstacle.
				// It also stands past the stem tips and beam the note boxes below measure, so
				// report it as spill too: the gap to the neighbouring stave (and the lyrics
				// hanging under it) has to hold the bracket.
				const rect = this.translator.tupletRect(tuplet);
				const host = this.spillHost(rect, tuplet.getNotes(), pending, p);
				this.collisionResolver.add({ rect, kind: 'note', band: host.row });
				this.recordStaveSpill(host, rect);
				// A below-stave tuplet numeral or bracket hangs in the band lyrics use;
				// drop the row's lyric baseline clear of it on the next pass.
				const hostPending =
					pending.find((candidate) => candidate.row === host.row) ?? p;
				const hostHasLyrics = hostPending.noteChords.some(({ chord }) =>
					this.opts.reader.staffHasLyrics(chord.lead.part, chord.lead.staff),
				);
				if (
					hostHasLyrics &&
					tuplet instanceof DisplayTuplet &&
					tuplet.getLocation() === Tuplet.LOCATION_BOTTOM &&
					rect.bottom > host.stave.getBottomLineY()
				) {
					const drop =
						rect.bottom + LYRIC_Y_OFFSET - host.stave.getBottomLineY();
					this.lyricPlacer.requestDrop(column.systemIndex, host.row, drop);
				} else if (
					hostHasLyrics &&
					tuplet instanceof DisplayTuplet &&
					tuplet.getLocation() === Tuplet.LOCATION_TOP &&
					rect.top < host.stave.getYForLine(0)
				) {
					const rise =
						host.stave.getYForLine(0) - (rect.top - LYRIC_ABOVE_Y_OFFSET);
					this.lyricPlacer.requestRise(column.systemIndex, host.row, rise);
				}
			}
			if (column.trillLifts && column.trillLifts.size > 0) {
				for (const { note, chord } of p.noteChords) {
					if (!column.trillLifts.has(chord.lead)) {
						continue;
					}
					for (const mod of note.getModifiers()) {
						if (mod instanceof StaveOrnament && mod.isTrill) {
							top = Math.min(top, mod.getBoundingBox().getY());
						}
					}
				}
			}
			for (const note of p.staveNotes) {
				if (this.isHidden(note)) {
					continue;
				}
				const box = note.getBoundingBox();
				bottom = Math.max(bottom, box.getY() + box.getH());
				top = Math.min(top, this.noteTop(note), this.accidentalTop(note));
				// The page still has to fit a cross-staff stem (hence `top`/`bottom` above
				// reading it), but the gap between the staves does not; see crossStaveNotes.
				const heads = this.crossStaveNotes.has(note)
					? note.getNoteHeadBounds()
					: null;
				const spillTop = heads ? heads.yTop : this.noteTop(note);
				const spillBottom = heads ? heads.yBottom : box.getY() + box.getH();
				// The note's own x span, so the gap only opens where this note actually sits
				// over (or under) the neighbouring stave's music, not everywhere in the system.
				this.recordStaveSpill(
					p,
					new Rect(box.getX(), spillTop, box.getW(), spillBottom - spillTop),
				);
				// Register each note as a collision obstacle now that its position is final, so the
				// above-stave annotations drawn next can be nudged clear of it (and of high ties).
				// A cross-staff stem is a separate obstacle: vertical clearance would carry
				// a dynamic past the far stave, so side text moves beside it instead.
				this.collisionResolver.add({
					rect: heads
						? new Rect(box.getX(), spillTop, box.getW(), spillBottom - spillTop)
						: this.noteRect(note),
					kind: 'note',
					band: p.row,
				});
				// Register note fermatas by their actual drawn ink bounds so below-stave words
				// drop past an inverted fermata and above-stave marks clear the full arc width.
				for (const mod of note.getModifiers()) {
					if (mod instanceof StaveArticulation && mod.fermata) {
						const fb = mod.inkBounds(true);
						if (fb.w > 0 && fb.h > 0) {
							this.collisionResolver.add({
								rect: new Rect(fb.x, fb.y, fb.w, fb.h),
								kind: 'note',
								band: p.row,
							});
						}
					}
				}
				if (heads && note.hasStem()) {
					const { topY, baseY } = note.getStemExtents();
					this.collisionResolver.add({
						rect: new Rect(
							note.getStemX() - Stem.WIDTH / 2,
							Math.min(topY, baseY),
							Stem.WIDTH,
							Math.abs(baseY - topY),
						),
						kind: 'stem',
					});
				}
				if (p.tiedNotes.has(note) && note.getStemDirection() === Stem.DOWN) {
					this.collisionResolver.add({
						rect: this.tieApexRect(note),
						kind: 'tie',
						band: p.row,
					});
				}
				// Below-stave ornaments (such as a lower-voice trill) sit between the note and any
				// below-stave dynamic; register their drawn bounds so dynamics drop clear of them.
				for (const mod of note.getModifiers()) {
					if (
						mod.getCategory() === 'Ornament' &&
						mod.getPosition() === Modifier.Position.BELOW
					) {
						const mbox = mod.getBoundingBox();
						const mrect = new Rect(
							mbox.getX(),
							mbox.getY(),
							mbox.getW(),
							mbox.getH(),
						);
						bottom = Math.max(bottom, mrect.bottom);
						this.recordStaveSpill(p, mrect);
						this.collisionResolver.add({
							rect: mrect,
							kind: 'note',
							band: p.row,
						});
					} else if (
						mod.getCategory() === 'Ornament' &&
						mod.getPosition() === Modifier.Position.ABOVE
					) {
						// Above-stave ornaments (and any stacked accidentals they carry) reach
						// above the notehead/stem; report their top and stave spill so the system
						// reserves upward headroom against the system above and opens intra-system
						// gaps when needed.
						const mbox = mod.getBoundingBox();
						const mrect = new Rect(
							mbox.getX(),
							mbox.getY(),
							mbox.getW(),
							mbox.getH(),
						);
						top = Math.min(top, mrect.y);
						this.recordStaveSpill(p, mrect);
						this.collisionResolver.add({
							rect: mrect,
							kind: 'note',
							band: p.row,
						});
					} else if (mod instanceof PauseMark) {
						const mbox = mod.getBoundingBox();
						const mrect = new Rect(
							mbox.getX(),
							mbox.getY(),
							mbox.getW(),
							mbox.getH(),
						);
						this.collisionResolver.add({
							rect: mrect,
							kind: 'note',
							band: p.row,
						});
					}
				}
			}
			for (const { note } of p.noteChords) {
				for (const rect of this.tabBendRects(note)) {
					this.collisionResolver.add({ rect, kind: 'note', band: p.row });
				}
			}
			for (const { note, chord } of p.tabChords) {
				const rect = this.tabArcApexRect(p.stave, note, chord.lead);
				if (rect) {
					this.collisionResolver.add({ rect, kind: 'tie', band: p.row });
				}
				for (const bend of this.tabBendRects(note)) {
					this.collisionResolver.add({ rect: bend, kind: 'note', band: p.row });
				}
			}
			// A slur bows into the same band the above-stave annotations drawn next sit in,
			// and it can't yield: it's pinned to its noteheads, so it's an obstacle, the
			// way a tie's apex is. The real curves are built (and drawn) in
			// SpannerResolver.resolve; this rebuilds them over this stave's own chords just
			// to measure the bow.
			//
			// ponytail: within-measure slurs only. A bow crossing a barline has one endpoint
			// outside `noteChords`, so slurSpans never pairs it and it registers nothing.
			// Widen to the system's chords if a wrapping bow ever collides with text.
			const hasBelowLyrics = p.noteChords.some(({ chord }) =>
				chord.notes.some((note) =>
					this.opts.reader
						.lyricsOf(note)
						.some((lyric) => lyric.placement !== 'above'),
				),
			);
			const hasAboveLyrics = p.noteChords.some(({ chord }) =>
				chord.notes.some((note) =>
					this.opts.reader
						.lyricsOf(note)
						.some((lyric) => lyric.placement === 'above'),
				),
			);
			if (hasAboveLyrics) {
				const ceilY = p.stave.getYForLine(0);
				for (const note of p.staveNotes) {
					if (this.isHidden(note)) {
						continue;
					}
					const noteRise =
						ceilY - (this.noteTop(note) - LYRIC_ABOVE_NOTE_CLEARANCE);
					this.lyricPlacer.requestRise(column.systemIndex, p.row, noteRise);
				}
			}
			for (const slur of this.spanners.buildSlurs(
				p.noteChords.map(({ chord }) => chord),
				this.byLead,
			)) {
				if (slur.stave === p.stave && !slur.crossStave) {
					this.collisionResolver.add({
						rect: new Rect(
							slur.left,
							slur.top,
							slur.right - slur.left,
							slur.bottom - slur.top,
						),
						kind: 'tie',
						band: p.row,
					});
					// A bow under the stave hangs where the verse does: the verse drops clear
					// of it the way it does of a low note. The bow is only known now, after the
					// verse was pinned, so it lands on the next pass (see LyricPlacer).
					// Only a bow reaching past the notes' own drop records one: recording the
					// same drop again reads as columns disagreeing and costs a pass.
					const drop =
						slur.bottom + LYRIC_NOTE_CLEARANCE - p.stave.getBottomLineY();
					if (
						hasBelowLyrics &&
						drop > (lyricDrops.get(p.row) ?? LYRIC_Y_OFFSET)
					) {
						this.lyricPlacer.recordDrop(column.systemIndex, p.row, drop);
					}
					const rise =
						p.stave.getYForLine(0) - (slur.top - LYRIC_ABOVE_NOTE_CLEARANCE);
					if (
						hasAboveLyrics &&
						slur.top < p.stave.getYForLine(0) &&
						rise > (lyricRises.get(p.row) ?? LYRIC_ABOVE_Y_OFFSET)
					) {
						this.lyricPlacer.requestRise(column.systemIndex, p.row, rise);
					}
				}
			}
		}
		// Register cross-staff slur curves as tight slices along the bezier so inter-staff
		// dynamics avoid them without blocking the entire gap with one bounding rectangle.
		if (pending.length > 1) {
			const rowOf = new Map(pending.map((p) => [p.stave, p.row]));
			const allChords = pending.flatMap((p) =>
				p.noteChords.map(({ chord }) => chord),
			);
			for (const slur of this.spanners.buildSlurs(allChords, this.byLead)) {
				if (
					!slur.crossStave ||
					!slur.stave ||
					!slur.endStave ||
					!slur.curveSlices
				) {
					continue;
				}
				const fromRow = rowOf.get(slur.stave);
				const toRow = rowOf.get(slur.endStave);
				if (fromRow === undefined || toRow === undefined || fromRow === toRow) {
					continue;
				}
				const band = slur.bulgeUp
					? Math.max(fromRow, toRow)
					: Math.min(fromRow, toRow);
				for (const slice of slur.curveSlices()) {
					this.collisionResolver.add({
						rect: new Rect(slice.x, slice.y, slice.w, slice.h),
						kind: 'cross-slur',
						band,
					});
				}
			}
		}
		return { top, bottom };
	}

	/*
	 * vexflow places a rest's fermata off the line the rest sits on, not its glyph, so a tall
	 * rest pushed off centre by another voice runs into it. Move the fermata past the glyph.
	 */
	private clearRestFermatas(p: PendingStave): void {
		const gap = p.stave.getSpacingBetweenLines() / 4;
		for (const rest of p.staveNotes) {
			const ink = rest.isRest() ? rest.getHeadInk()[0] : undefined;
			if (!ink || rest.renderOptions.draw === false) {
				continue;
			}
			for (const mod of rest.getModifiers()) {
				if (!(mod instanceof StaveArticulation && mod.fermata)) {
					continue;
				}
				const box = mod.inkBounds(true);
				const shift =
					mod.getPosition() === Modifier.Position.BELOW
						? Math.max(0, ink.y + ink.h + gap - box.y)
						: Math.min(0, ink.y - gap - (box.y + box.h));
				if (shift !== 0) {
					mod.setStackShiftY(mod.getStackShiftY() + shift);
				}
			}
		}
	}

	/*
	 * Ensure same-side articulations across multiple voices sharing a tick never collide
	 * with each other or with a simultaneous voice's taller stem/beam. Identical same-side
	 * marks were already deduplicated in VoiceArticulationPlacer; this pass handles distinct
	 * marks (e.g. staccato + accent) and stem-tip clearance after formatting settles stems.
	 */
	private stackMultiVoiceArticulations(p: PendingStave): void {
		if (p.isTab || p.vexVoices.length < 2) {
			return;
		}
		const byTick = new Map<unknown, StaveNote[]>();
		for (const note of p.staveNotes) {
			if (note.isRest() || note.renderOptions.draw === false) {
				continue;
			}
			const tc = note.getTickContext();
			const list = byTick.get(tc);
			if (list) {
				list.push(note);
			} else {
				byTick.set(tc, [note]);
			}
		}
		const stemGap = 4;
		const markGap = 3;
		for (const notes of byTick.values()) {
			if (notes.length < 2) {
				continue;
			}
			for (const side of [Modifier.Position.ABOVE, Modifier.Position.BELOW]) {
				const above = side === Modifier.Position.ABOVE;
				const entries: Array<{
					note: StaveNote;
					art: StaveArticulation;
					bounds: { x: number; y: number; w: number; h: number };
				}> = [];
				for (const note of notes) {
					for (const mod of note.getModifiers()) {
						if (
							mod instanceof StaveArticulation &&
							mod.getPosition() === side
						) {
							entries.push({ note, art: mod, bounds: mod.inkBounds(true) });
						}
					}
				}
				if (entries.length === 0) {
					continue;
				}
				const distinctNotes = new Set(entries.map((e) => e.note));
				entries.sort((a, b) =>
					above
						? b.bounds.y + b.bounds.h - (a.bounds.y + a.bounds.h)
						: a.bounds.y - b.bounds.y,
				);
				let cursor: number | null = null;
				for (const entry of entries) {
					let otherEdge = above ? Infinity : -Infinity;
					const ownBeam = entry.note.getBeam();
					for (const other of notes) {
						if (other === entry.note) {
							continue;
						}
						const otherBeam = other.getBeam();
						const beamExt =
							otherBeam && otherBeam !== ownBeam
								? this.beamExtentsForNote(
										other,
										[otherBeam],
										entry.bounds.w / 2,
									)
								: { top: null, bottom: null };
						if (above) {
							otherEdge = Math.min(
								otherEdge,
								this.noteGlyphTop(other),
								beamExt.top ?? Infinity,
							);
						} else {
							otherEdge = Math.max(
								otherEdge,
								this.noteBottom(other),
								beamExt.bottom ?? -Infinity,
							);
						}
					}
					let delta = 0;
					if (above) {
						let limit = otherEdge - stemGap;
						if (cursor !== null && distinctNotes.size > 1) {
							limit = Math.min(limit, cursor);
						}
						const bottom = entry.bounds.y + entry.bounds.h;
						if (Number.isFinite(limit) && bottom > limit) {
							delta = limit - bottom;
						}
						cursor = Math.min(
							cursor ?? Infinity,
							entry.bounds.y + delta - markGap,
						);
					} else {
						let limit = otherEdge + stemGap;
						if (cursor !== null && distinctNotes.size > 1) {
							limit = Math.max(limit, cursor);
						}
						const top = entry.bounds.y;
						if (Number.isFinite(limit) && top < limit) {
							delta = limit - top;
						}
						cursor = Math.max(
							cursor ?? -Infinity,
							entry.bounds.y + entry.bounds.h + delta + markGap,
						);
					}
					if (delta !== 0) {
						entry.art.setStackShiftY(entry.art.getStackShiftY() + delta);
					}
				}
			}
		}
	}

	/*
	 * Ensure every tuplet bracket/numeral clears same-side articulations on any voice whose
	 * horizontal ink overlaps the tuplet span (VexFlow only checks the tuplet's own notes).
	 */
	private offsetTupletsOverArticulations(p: PendingStave): void {
		if (p.isTab || p.tuplets.length === 0) {
			return;
		}
		const space = p.stave.getSpacingBetweenLines();
		for (const tuplet of p.tuplets) {
			if (!(tuplet instanceof DisplayTuplet)) {
				continue;
			}
			const notes = tuplet.getNotes();
			const first = notes[0];
			const last = notes[notes.length - 1];
			if (!first || !last) {
				continue;
			}
			const bracketed = tuplet.isBracketed();
			const tLeft = bracketed ? first.getTieLeftX() - 5 : first.getAbsoluteX();
			const tRight = bracketed ? last.getTieRightX() + 5 : last.getAbsoluteX();
			const above = tuplet.getLocation() === Tuplet.LOCATION_TOP;
			const side = above ? Modifier.Position.ABOVE : Modifier.Position.BELOW;
			const hook = bracketed ? 10 : TUPLET_NUMERAL_HALF_HEIGHT;
			const pad = hook + space / 4;
			const yPos = tuplet.getYPosition();
			let delta = 0;
			for (const note of p.staveNotes) {
				if (note.isRest() || note.renderOptions.draw === false) {
					continue;
				}
				for (const mod of note.getModifiers()) {
					if (
						!(mod instanceof StaveArticulation) ||
						mod.getPosition() !== side
					) {
						continue;
					}
					const box = mod.inkBounds(true);
					if (box.x + box.w <= tLeft - 2 || box.x >= tRight + 2) {
						continue;
					}
					if (above) {
						const target = box.y - pad;
						delta = Math.min(delta, target - yPos);
					} else {
						const target = box.y + box.h + pad;
						delta = Math.max(delta, target - yPos);
					}
				}
			}
			if (delta !== 0) {
				tuplet.shiftYOffset(delta);
			}
		}
	}

	/*
	 * Ensure every tuplet bracket/numeral clears same-side technical marks (fingerings,
	 * <pluck> letters, string numbers) on any voice or grace note whose horizontal ink
	 * overlaps the tuplet span (DisplayTuplet.getYPosition only checks the tuplet's own notes).
	 */
	private offsetTupletsOverTechnicals(p: PendingStave): void {
		if (p.isTab || p.tuplets.length === 0) {
			return;
		}
		const allNotes: StaveNote[] = [...p.staveNotes];
		const seenNotes = new Set<StaveNote>(p.staveNotes);
		for (const voice of p.vexVoices) {
			for (const tickable of voice.getTickables()) {
				for (const mod of tickable.getModifiers()) {
					if (mod instanceof GraceNoteGroup) {
						for (const grace of mod.getGraceNotes()) {
							if (grace instanceof StaveNote && !seenNotes.has(grace)) {
								seenNotes.add(grace);
								allNotes.push(grace);
							}
						}
					}
				}
			}
		}
		const space = p.stave.getSpacingBetweenLines();
		for (const tuplet of p.tuplets) {
			if (!(tuplet instanceof DisplayTuplet)) {
				continue;
			}
			const notes = tuplet.getNotes();
			const first = notes[0];
			const last = notes[notes.length - 1];
			if (!first || !last) {
				continue;
			}
			const ownNotes = new Set<object>(notes);
			const bracketed = tuplet.isBracketed();
			const tLeft = bracketed ? first.getTieLeftX() - 5 : first.getAbsoluteX();
			const tRight = bracketed ? last.getTieRightX() + 5 : last.getAbsoluteX();
			const above = tuplet.getLocation() === Tuplet.LOCATION_TOP;
			const hook = bracketed ? 10 : TUPLET_NUMERAL_HALF_HEIGHT;
			const pad = hook + space / 4;
			const nestingOffset = tuplet.getNestingOffset();
			let delta = 0;
			for (const note of allNotes) {
				if (
					ownNotes.has(note) ||
					note.isRest() ||
					note.renderOptions.draw === false
				) {
					continue;
				}
				for (const mod of note.getModifiers()) {
					if (!(mod instanceof TechnicalAnnotation) || mod.below !== !above) {
						continue;
					}
					const bounds = mod.inkVerticalBounds();
					if (!bounds) {
						continue;
					}
					const centerX = note.getModifierStartXY(
						Modifier.Position.ABOVE,
						mod.getIndex() ?? 0,
					).x;
					const halfW = mod.inkHalfWidth();
					if (centerX + halfW <= tLeft - 2 || centerX - halfW >= tRight + 2) {
						continue;
					}
					const baseY = tuplet.bracketYAt(centerX) - nestingOffset;
					if (above) {
						const target = bounds.top - pad;
						delta = Math.min(delta, target - baseY);
					} else {
						const target = bounds.bottom + pad;
						delta = Math.max(delta, target - baseY);
					}
				}
			}
			if (delta !== 0) {
				tuplet.shiftYOffset(delta);
			}
		}
	}

	/*
	 * Separate horizontally overlapping same-side bracketed tuplets from different voices
	 * (such as simultaneous 3:4 and 7:4 polyrhythms) so their brackets and numerals stay clear.
	 */
	private separateOverlappingTuplets(p: PendingStave): void {
		if (p.isTab || p.vexVoices.length < 2 || p.tuplets.length < 2) {
			return;
		}
		const placed: Array<{
			left: number;
			right: number;
			yPos: number;
			above: boolean;
			voice: string | null;
		}> = [];
		const minStep = 16;
		for (const tuplet of p.tuplets) {
			if (!(tuplet instanceof DisplayTuplet) || !tuplet.isBracketed()) {
				continue;
			}
			const notes = tuplet.getNotes();
			const first = notes[0];
			const last = notes[notes.length - 1];
			if (!first || !last) {
				continue;
			}
			const voice = this.voiceOfNote(first as StaveNote)?.voiceId ?? null;
			const left = first.getTieLeftX() - 5;
			const right = last.getTieRightX() + 5;
			const above = tuplet.getLocation() === Tuplet.LOCATION_TOP;
			let yPos = tuplet.getYPosition();
			let shifted = 0;
			let moved =
				Number.isFinite(yPos) && Number.isFinite(minStep) && minStep > 0;
			const maxIter = placed.length + 1;
			for (let iter = 0; moved && iter < maxIter; iter++) {
				moved = false;
				for (const other of placed) {
					if (other.above !== above) {
						continue;
					}
					if (voice !== null && other.voice === voice) {
						continue;
					}
					if (other.right <= left || other.left >= right) {
						continue;
					}
					if (Math.abs(yPos - other.yPos) < minStep) {
						const target = above ? other.yPos - minStep : other.yPos + minStep;
						if (!Number.isFinite(target)) {
							moved = false;
							break;
						}
						shifted += target - yPos;
						yPos = target;
						moved = true;
					}
				}
			}
			if (shifted !== 0) {
				tuplet.shiftYOffset(shifted);
			}
			placed.push({ left, right, yPos, above, voice });
		}
	}

	/*
	 * Behind Bars p. 198: a tuplet bracket longer than (or intersecting) a slur on the same
	 * side sits outside the slur. Shorter brackets stay put so the longer spanning slur can
	 * arch outside them instead (see SlurNesting.shorterTuplets).
	 */
	private offsetTupletsOverSlurs(p: PendingStave): void {
		if (
			p.isTab ||
			!p.tuplets.some((t) => t instanceof DisplayTuplet && t.isBracketed())
		) {
			return;
		}
		const slurs = this.spanners.buildSlurs(
			p.noteChords.map(({ chord }) => chord),
			this.byLead,
		);
		if (slurs.length === 0) {
			return;
		}
		for (const tuplet of p.tuplets) {
			if (!(tuplet instanceof DisplayTuplet) || !tuplet.isBracketed()) {
				continue;
			}
			const notes = tuplet.getNotes();
			const first = notes[0];
			const last = notes[notes.length - 1];
			if (!first || !last) {
				continue;
			}
			const tLeft = first.getAbsoluteX();
			const tRight = last.getAbsoluteX();
			const above = tuplet.getLocation() === Tuplet.LOCATION_TOP;
			const yPos = tuplet.getYPosition();
			let delta = 0;
			for (const slur of slurs) {
				if (
					slur.stave !== p.stave ||
					slur.crossStave ||
					slur.bulgeUp !== above
				) {
					continue;
				}
				if (slur.right <= tLeft + 1 || slur.left >= tRight - 1) {
					continue;
				}
				const slurStrictlyLonger =
					tLeft >= slur.left - 1 &&
					tRight <= slur.right + 1 &&
					tRight - tLeft < slur.right - slur.left - 1;
				if (slurStrictlyLonger) {
					continue;
				}
				if (above) {
					const target =
						slur.top - TUPLET_NUMERAL_HALF_HEIGHT - TUPLET_SLUR_GAP;
					delta = Math.min(delta, target - yPos);
				} else {
					const target =
						slur.bottom + TUPLET_NUMERAL_HALF_HEIGHT + TUPLET_SLUR_GAP;
					delta = Math.max(delta, target - yPos);
				}
			}
			if (delta !== 0) {
				tuplet.shiftYOffset(delta);
			}
		}
	}

	/*
	 * The collision obstacle for a tab arc (a <slur>, or a <hammer-on>/<pull-off> drawn as
	 * one): the band it bows into above the fret digits it springs from. Same problem
	 * tieApexRect solves: the arc is a spanner drawn in the finish pass, so there's no glyph
	 * for the above-stave annotations to clear when they're placed here, and the same
	 * answer, reconstructed from the rise TabCurve.draw bows by.
	 *
	 * Only an arc on the top string gets one: TabCurve caps an inner-string arc under the
	 * line above it, where no above-stave text can reach. Returns null when there's no arc.
	 *
	 * ponytail: registered at the notes that carry the slur marker (its two ends), not at
	 * the notes in between, and at the arc's full height whatever it scales down to. Widen
	 * to the drawn span if a chord symbol ever lands mid-arc.
	 */
	private tabArcApexRect(stave: Stave, note: TabNote, lead: Note): Rect | null {
		if (!lead.slurs.length && !lead.hammerOns.length && !lead.pullOffs.length) {
			return null;
		}
		const y = Math.min(...note.getYs());
		if (y - stave.getSpacingBetweenLines() >= stave.getYForLine(0)) {
			return null;
		}
		const hw = this.translator.noteheadHalfWidth();
		return new Rect(
			note.getAbsoluteX() - hw,
			y - TAB_CURVE_RISE,
			2 * hw,
			TAB_CURVE_RISE,
		);
	}

	/*
	 * The collision obstacles for every tab <bend> on a note. Same problem tabArcApexRect
	 * solves: a Bend is a note modifier that vexflow gives no bounding box, so above-stave
	 * words placed later see nothing there and print straight through the arrow.
	 * TabBend.inkRect rebuilds each one from its own draw geometry, after stretchBends has
	 * set the leg widths.
	 */
	private tabBendRects(note: StemmableNote): Rect[] {
		return note
			.getModifiersByType(Bend.CATEGORY)
			.filter((mod): mod is TabBend => mod instanceof TabBend)
			.map((bend) => bend.inkRect());
	}

	private desiredNoteStart(
		pending: PendingStave[],
		column: FormatColumn,
		startX: number,
	): number {
		if (!column.isSystemStart) {
			return Math.max(
				startX,
				...pending.map(({ stave }) => this.signatureNoteStart(stave, false)),
			);
		}
		// Supplied note x is fixed, so widening the opening would shift only the unpositioned
		// notes off the beat they share with positioned ones.
		if (this.opts.documentPositions) {
			return startX;
		}
		return this.openingNoteStart(pending, startX);
	}

	// The first beat is shared across staves. Keep the closer opening when any voice starts
	// with accidentals, grace notes or an arpeggio line, whose ink occupies the gap.
	private openingNoteStart(pending: PendingStave[], startX: number): number {
		let minimumStartX = startX;
		for (const row of pending) {
			const openingNotes = row.vexVoices
				.map((voice) => voice.getTickables()[0])
				.filter(
					(note): note is StaveNote =>
						note instanceof StaveNote &&
						!(note instanceof InvisibleStaveNote) &&
						!note.isRest(),
				);
			if (openingNotes.length === 0) {
				continue;
			}
			if (
				openingNotes.some((note) =>
					note
						.getModifiers()
						.some(
							(modifier) =>
								modifier.getCategory() === Accidental.CATEGORY ||
								modifier.getCategory() === GraceNoteGroup.CATEGORY ||
								modifier.getCategory() === Stroke.CATEGORY,
						),
				)
			) {
				return startX;
			}
			minimumStartX = Math.max(
				minimumStartX,
				this.signatureNoteStart(row.stave, true),
			);
		}
		return minimumStartX;
	}

	private signatureNoteStart(stave: Stave, isSystemStart: boolean): number {
		const notePadding = Stave.defaultPadding - Stave.rightPadding;
		let minimumStartX = stave.getNoteStartX();
		for (const modifier of stave.getModifiers(StaveModifierPosition.BEGIN)) {
			const category = modifier.getCategory();
			if (
				modifier.getWidth() <= 0 ||
				(category !== TimeSignature.CATEGORY &&
					category !== KeySignature.CATEGORY &&
					category !== Clef.CATEGORY)
			) {
				continue;
			}
			let spaces = 2;
			if (category !== TimeSignature.CATEGORY && isSystemStart) {
				spaces = 2.5;
			} else if (category === Clef.CATEGORY) {
				spaces = 1;
			}
			minimumStartX = Math.max(
				minimumStartX,
				modifier.getX() +
					modifier.getWidth() +
					spaces * stave.getSpacingBetweenLines() -
					notePadding,
			);
		}
		return minimumStartX;
	}

	/*
	 * Close the slot of every tick context that only holds print-spacing="no" notes. The
	 * formatter spaces by tick, so such a note keeps its gap however narrow it is; here the
	 * context's slot is cut out and the rest are stretched back over the justified width, so
	 * the last note still lands where it did.
	 */
	private closeHiddenGaps(voices: Voice[]): void {
		const contexts = new Map<TickContext, boolean>();
		for (const voice of voices) {
			for (const note of voice.getTickables()) {
				const context = note.checkTickContext();
				const hidden = note instanceof InvisibleStaveNote && note.spacingHidden;
				contexts.set(context, (contexts.get(context) ?? true) && hidden);
			}
		}
		const sorted = [...contexts.keys()].sort((a, b) => a.getX() - b.getX());
		if (![...contexts.values()].some(Boolean) || sorted.length < 2) {
			return;
		}
		const xs = sorted.map((c) => c.getX());
		const first = xs[0] ?? 0;
		const last = xs[xs.length - 1] ?? 0;
		const removed: number[] = [];
		let cut = 0;
		for (const [i, context] of sorted.entries()) {
			removed.push(cut);
			const next = sorted[i + 1];
			if (contexts.get(context) && next) {
				cut += (xs[i + 1] ?? 0) - (xs[i] ?? 0);
			}
		}
		const span = last - first;
		if (span <= 0 || cut >= span) {
			return;
		}
		const scale = span / (span - cut);
		for (const [i, context] of sorted.entries()) {
			context.setX(first + ((xs[i] ?? 0) - first - (removed[i] ?? 0)) * scale);
		}
	}

	/*
	 * Let each after-grace cluster slide right until it ends just short of whatever follows its
	 * note (the next tickable, or `areaEndX`, the stave's note end, for the measure's last note),
	 * where an engraver puts it: after-graces close out their note's time, so they sit at its end
	 * rather than against its head. The cluster never moves left of where vexflow put it.
	 */
	private pushAfterGraces(voices: Voice[], areaEndX: number): void {
		for (const voice of voices) {
			const tickables = voice.getTickables();
			for (const [i, note] of tickables.entries()) {
				for (const group of note.getModifiers()) {
					if (!(group instanceof AfterGraceGroup)) {
						continue;
					}
					const next = tickables[i + 1];
					const endX = next ? next.getAbsoluteX() : areaEndX;
					group.setReach(
						endX - GRACE_SPACING - group.getWidth() - note.getAbsoluteX(),
					);
				}
			}
		}
	}

	/*
	 * Place each breath comma and caesura just before the next visible note or barline
	 * (Behind Bars p. 187), falling back to the midpoint of the gap when space is tight.
	 */
	private placePauseMarks(pending: PendingStave[], areaEndX: number): void {
		for (const p of pending) {
			if (p.isTab) {
				continue;
			}
			const space = p.stave.getSpacingBetweenLines();
			for (const voice of p.vexVoices) {
				const tickables = voice.getTickables();
				for (const [i, note] of tickables.entries()) {
					const marks = note
						.getModifiers()
						.filter((m): m is PauseMark => m instanceof PauseMark);
					if (marks.length === 0) {
						continue;
					}
					const next = tickables
						.slice(i + 1)
						.find(
							(t) =>
								!(t instanceof InvisibleStaveNote) && !(t instanceof GhostNote),
						);
					const hostRightX =
						note.getAbsoluteX() +
						(note instanceof StaveNote
							? note.getGlyphWidth() + note.getMetrics().modRightPx
							: note.getWidth());
					let targetX = areaEndX;
					if (next) {
						targetX =
							next instanceof StaveNote
								? next.getAbsoluteX() - next.getMetrics().modLeftPx
								: next.getAbsoluteX();
					}
					const avail = targetX - hostRightX;
					for (const mark of marks) {
						const w = mark.widthSpaces() * space;
						const gap = (next && mark.kind !== 'caesura' ? 0.75 : 0.6) * space;
						const desiredLeft = targetX - gap - w;
						const minLeft = hostRightX + 0.3 * space;
						const x =
							desiredLeft >= minLeft
								? desiredLeft
								: hostRightX + Math.max(0.2 * space, (avail - w) / 2);
						mark.setDrawX(x);
					}
				}
			}
		}
	}

	/*
	 * Raise any trill sign whose wavy line had to lift clear of spanned grace notes on the
	 * pass before this one, carrying any above-side fermata on the same note up with it so
	 * fermatas stay outside the trill.
	 */
	private applyTrillLifts(
		p: PendingStave,
		trillLifts?: ReadonlyMap<Note, number>,
	): void {
		if (p.isTab || !trillLifts || trillLifts.size === 0) {
			return;
		}
		const space = p.stave.getSpacingBetweenLines();
		for (const { note, chord } of p.noteChords) {
			const lift = trillLifts.get(chord.lead);
			if (!lift || lift <= 0) {
				continue;
			}
			const delta = lift / space;
			let lifted = false;
			for (const mod of note.getModifiers()) {
				if (
					mod instanceof StaveOrnament &&
					mod.isTrill &&
					mod.getPosition() !== Modifier.Position.BELOW
				) {
					mod.setTextLine(mod.getLine() + delta);
					lifted = true;
				}
			}
			if (!lifted) {
				continue;
			}
			for (const mod of note.getModifiers()) {
				if (
					mod instanceof StaveArticulation &&
					mod.fermata &&
					mod.getPosition() === Modifier.Position.ABOVE
				) {
					mod.setTextLine(mod.getLine() + delta);
				}
			}
		}
	}

	/*
	 * VexFlow's ModifierContext formats Articulations before Ornaments, which puts a fermata
	 * closer to the note than a trill on the same beat. Behind Bars p. 135 places `tr` closer
	 * to the note than a fermata (while staying outside articulation marks). Re-stack any
	 * note that carries both on the same side so ornaments take the fermata's slot and the
	 * fermata sits outside them, and ensure below-stave ornaments clear the bottom staff line.
	 */
	private orderFermatasOutsideOrnaments(p: PendingStave): void {
		if (p.isTab) {
			return;
		}
		const numLines = p.stave.getNumLines();
		const space = p.stave.getSpacingBetweenLines();
		const bottomLineY = p.stave.getBottomLineY();
		for (const note of p.staveNotes) {
			for (const side of [Modifier.Position.ABOVE, Modifier.Position.BELOW]) {
				const ornaments = note
					.getModifiers()
					.filter(
						(mod): mod is StaveOrnament =>
							mod instanceof StaveOrnament && mod.getPosition() === side,
					);
				if (ornaments.length === 0) {
					continue;
				}
				const fermatas = note
					.getModifiers()
					.filter(
						(mod): mod is StaveArticulation =>
							mod instanceof StaveArticulation &&
							mod.fermata &&
							mod.getPosition() === side,
					);
				if (fermatas.length > 0) {
					let line = Math.min(...fermatas.map((f) => f.getLine()));
					if (side === Modifier.Position.ABOVE) {
						let curTop = note.getLineNumber(true) + line;
						const stem = note.getStem();
						if (stem && note.getStemDirection() === Stem.UP) {
							curTop += Math.abs(stem.getHeight()) / space;
						}
						if (curTop < numLines) {
							line += numLines - curTop;
						}
					}
					for (const ornament of ornaments) {
						ornament.setTextLine(line);
						line += 2;
					}
					for (const fermata of fermatas) {
						fermata.setTextLine(line);
						line += 2;
					}
				}
				if (side === Modifier.Position.BELOW) {
					const initialOffset = getInitialOffset(note, Modifier.Position.BELOW);
					const minBaselineY = bottomLineY + 2 * space;
					let shift = 0;
					for (const ornament of ornaments) {
						const t = ornament.getLine() + shift;
						const baselineY =
							getBottomY(note, t) + (t + initialOffset + 1.5) * space;
						if (baselineY < minBaselineY) {
							shift += (minBaselineY - baselineY) / space;
						}
						if (shift > 0) {
							ornament.setTextLine(ornament.getLine() + shift);
						}
					}
					if (shift > 0) {
						for (const fermata of fermatas) {
							fermata.setTextLine(fermata.getLine() + shift);
						}
					}
				}
			}
		}
	}

	/*
	 * The highest y a single note reaches: its top notehead and, when it has a stem,
	 * the stem tip, which a beam extends up to its beam line. Excludes modifiers on
	 * purpose (see formatAndDraw). Falls back to the notehead bound if the stem
	 * extents aren't available (e.g. a stemless whole note).
	 */
	private noteTop(note: StaveNote, includeStem = true): number {
		let top = includeStem
			? this.noteGlyphTop(note)
			: note.getNoteHeadBounds().yTop;
		// Clear articulations sitting above the notehead too (e.g. a staccato dot on a
		// stem-down note), and the stacked <technical> marks, since a chord's fingering column
		// reaches much further than any single glyph does. They're drawn before the
		// harmony/words/tempo pass, so their bounding box is final; the notehead and stem
		// alone miss them, which would let a chord symbol land on the dot and would crop the
		// page through the top of the column. Only above-side marks raise the top;
		// below-side ones ride the note's own bounding box instead.
		for (const mod of note.getModifiers()) {
			if (isTechnicalMark(mod)) {
				if (!mod.below) {
					top = Math.min(top, mod.getBoundingBox().getY());
				}
			} else if (
				mod instanceof StaveOrnament &&
				mod.getPosition() === Modifier.Position.ABOVE &&
				mod.getStackShiftY() < 0
			) {
				top = Math.min(top, mod.getBoundingBox().getY());
			} else if (
				mod.getCategory() === 'Articulation' &&
				mod.getPosition() === Modifier.Position.ABOVE
			) {
				top = Math.min(top, mod.getBoundingBox().getY());
			} else if (mod instanceof PauseMark && mod.placement === 'above') {
				top = Math.min(top, mod.getBoundingBox().getY());
			}
		}
		return top;
	}

	/*
	 * The top of a note's accidentals, or Infinity when it has none. A flat's ascender climbs
	 * well past the notehead it belongs to, so a volta bracket lifted to clear the noteheads
	 * alone still slices through it.
	 *
	 * Deliberately NOT folded into {@link noteTop}: that also builds the note's collision
	 * obstacle (see noteRect), which is one notehead wide and centered on the notehead: an
	 * accidental sits to its LEFT, so widening the box upward there claims height at an x the
	 * accidental never occupies, and below-stave spanners resolving against it shift for a
	 * glyph that isn't over them.
	 */
	private accidentalTop(note: StaveNote): number {
		if (note instanceof InvisibleStaveNote) {
			return Infinity;
		}
		let top = Infinity;
		for (const mod of note.getModifiers()) {
			if (mod.getCategory() === 'Accidental') {
				top = Math.min(top, mod.getBoundingBox().getY());
			}
		}
		return top;
	}

	/*
	 * The top of a note's own glyphs: its top notehead and the stem tip when it has one.
	 * Modifier-free, so it is readable BEFORE the note draws (which {@link noteTop} is not,
	 * since a modifier's bounding box is only final once it's drawn).
	 */
	private noteGlyphTop(note: StaveNote): number {
		let top = note.getNoteHeadBounds().yTop;
		if (note.getStem()) {
			const { topY, baseY } = note.getStemExtents();
			top = Math.min(top, topY, baseY);
		}
		if (note instanceof VexmlStaveNote) {
			const opposite = note.getOppositeStemExtents();
			if (opposite) {
				top = Math.min(top, opposite.topY, opposite.baseY);
			}
		}
		return top;
	}

	/*
	 * The lowest y a single note reaches, the mirror of {@link noteTop}: its bottom
	 * notehead, and the stem tip when it stems down. Modifiers are excluded on purpose,
	 * lyrics included: a lyric's own baseline is what this feeds, so reading it back would
	 * ratchet the row down a little further on every render pass.
	 */
	private noteBottom(note: StaveNote): number {
		let bottom = note.getNoteHeadBounds().yBottom;
		if (note.getStem()) {
			const { topY, baseY } = note.getStemExtents();
			bottom = Math.max(bottom, topY, baseY);
		}
		if (note instanceof VexmlStaveNote) {
			const opposite = note.getOppositeStemExtents();
			if (opposite) {
				bottom = Math.max(bottom, opposite.topY, opposite.baseY);
			}
		}
		return bottom;
	}

	/*
	 * The lowest y the marks hung under a note reach: below articulations (bows, heel, toe)
	 * and the below column of <technical> labels (as pinTechnicals will stack it). Null when
	 * the note has none.
	 */
	private belowMarksBottom(
		note: StaveNote,
		stave: Stave,
		beams: PendingStave['beams'] = [],
	): number | null {
		let bottom: number | null = null;
		let column = 0;
		let maxHalfWidth = 0;
		for (const mod of note.getModifiers()) {
			if (isTechnicalMark(mod)) {
				if (mod.below) {
					column += mod.rowHeight();
					maxHalfWidth = Math.max(maxHalfWidth, mod.getWidth() / 2);
				}
			} else if (
				mod instanceof StaveArticulation &&
				mod.getPosition() === Modifier.Position.BELOW
			) {
				bottom = Math.max(bottom ?? -Infinity, mod.belowBottomY());
			}
		}
		if (column > 0) {
			const beamExtents = this.beamExtentsForNote(note, beams, maxHalfWidth);
			const edge = Math.max(
				stave.getBottomLineY(),
				this.noteBottom(note),
				beamExtents.bottom ?? -Infinity,
			);
			bottom = Math.max(
				bottom ?? -Infinity,
				edge + TECHNICAL_EDGE_GAP + column,
			);
		}
		return bottom;
	}

	/* Above-stave mirror of {@link belowMarksBottom}: the highest y reached by above
	 * <technical> labels stacked over `note`. Null when the note has none. */
	private aboveMarksTop(
		note: StaveNote,
		stave: Stave,
		beams: PendingStave['beams'] = [],
	): number | null {
		let column = 0;
		let maxHalfWidth = 0;
		for (const mod of note.getModifiers()) {
			if (isTechnicalMark(mod) && !mod.below) {
				column += mod.rowHeight();
				maxHalfWidth = Math.max(maxHalfWidth, mod.getWidth() / 2);
			}
		}
		if (column === 0) {
			return null;
		}
		const beamExtents = this.beamExtentsForNote(note, beams, maxHalfWidth);
		const edge = Math.min(
			stave.getYForLine(0),
			this.noteGlyphTop(note),
			beamExtents.top ?? Infinity,
		);
		return edge - TECHNICAL_EDGE_GAP - column;
	}

	/*
	 * Highest upward beam and lowest downward beam whose strip horizontally overlaps `note`
	 * (within `halfWidth`), so technical annotations clear beamed stems and beam bars even
	 * when the beam extends a note's stem beyond its standalone stem extents.
	 */
	private beamExtentsForNote(
		note: StaveNote,
		beams: PendingStave['beams'],
		halfWidth: number,
	): { top: number | null; bottom: number | null } {
		let top: number | null = null;
		let bottom: number | null = null;
		if (beams.length === 0) {
			return { top, bottom };
		}
		const noteX = note.getAbsoluteX();
		const stemX = note.getStemX();
		const left = Math.min(noteX, stemX) - halfWidth;
		const right = Math.max(noteX, stemX) + halfWidth;
		for (const beam of beams) {
			const strips = beam.getStripBounds();
			const stemDir = beam.getStemDirection();
			const inBeam = beam.getNotes().includes(note);
			const overlapsBeam =
				inBeam ||
				strips.some(
					(box) => right > box.getX() && left < box.getX() + box.getW(),
				);
			if (!overlapsBeam) {
				continue;
			}
			const edge =
				beam instanceof SpacedBeam ? beam.outerEdgeAcross(left, right) : null;
			if (edge !== null) {
				if (stemDir === Stem.UP) {
					top = Math.min(top ?? Infinity, edge);
				} else if (stemDir === Stem.DOWN) {
					bottom = Math.max(bottom ?? -Infinity, edge);
				}
				continue;
			}
			for (const box of strips) {
				const bx = box.getX();
				const bw = box.getW();
				if (inBeam || (right > bx && left < bx + bw)) {
					if (stemDir === Stem.UP) {
						top = Math.min(top ?? Infinity, box.getY());
					} else if (stemDir === Stem.DOWN) {
						bottom = Math.max(bottom ?? -Infinity, box.getY() + box.getH());
					}
				}
			}
		}
		return { top, bottom };
	}

	/*
	 * Pin TAB <other-technical> annotations ("Slap", "Pop", "P.M.") onto one clean baseline
	 * above the top TAB line and any top-string fret digits, lifting clear of vibratos and
	 * bends on the same note, and register them with the collision resolver.
	 */
	private pinTabAnnotations(tabStave: TabStave, p: PendingStave): void {
		const vibratoNotes = new Set<TabNote>();
		for (const { note, chord } of p.tabChords) {
			if (chord.notes.some((member) => member.wavyLines.length > 0)) {
				vibratoNotes.add(note);
			}
		}
		const tickables = p.vexVoices.flatMap((v) => v.getTickables());
		for (const rect of pinTabPlayingMarks(
			tabStave,
			tickables,
			vibratoNotes,
			this.notationColor,
			notationScaleOf(tabStave),
		)) {
			this.collisionResolver.add({
				rect,
				kind: 'annotation',
				band: p.row,
			});
			this.recordStaveSpill(p, rect);
		}
	}

	/*
	 * Stack each note's <technical> marks (fingering/pluck labels, string-number rings) into
	 * a column running away from the stave, and register each one as a collision obstacle so
	 * the above-stave text placed later lifts clear of it.
	 *
	 * The column starts past whichever is further out: the stave's near line or the note's
	 * own glyphs, so a chord on ledger lines pushes its digits out with it instead of
	 * printing them over its own noteheads. Each mark then steps one of its own row heights
	 * further out, which is the part vexflow's Annotation stacking gets wrong (see
	 * TechnicalAnnotation): it hands every mark on a note low in the stave the same row.
	 *
	 * Called after format and before draw, like LyricPlacer.pin; the notes' x/y are final by then
	 * but nothing has rendered, so the marks' own bounding boxes aren't readable yet and the
	 * column is measured off the note's glyphs alone (noteGlyphTop/noteBottom).
	 */
	private pinTechnicals(p: PendingStave): void {
		const graceGroups: GraceNoteGroup[] = [];
		const graceNotes: StaveNote[] = [];
		for (const voice of p.vexVoices) {
			for (const tickable of voice.getTickables()) {
				for (const mod of tickable.getModifiers()) {
					if (mod instanceof GraceNoteGroup) {
						graceGroups.push(mod);
						for (const grace of mod.getGraceNotes()) {
							if (grace instanceof StaveNote) {
								graceNotes.push(grace);
							}
						}
					}
				}
			}
		}
		const seenNotes = new Set(p.staveNotes);
		const allNotes = [...p.staveNotes];
		for (const grace of graceNotes) {
			if (!seenNotes.has(grace)) {
				seenNotes.add(grace);
				allNotes.push(grace);
			}
		}
		const hasTechnicalMarks = allNotes.some((note) =>
			note.getModifiers().some(isTechnicalMark),
		);
		if (!hasTechnicalMarks) {
			return;
		}
		// The stave reaches the notes via Voice.draw, which hasn't run yet; attach it before
		// positioning grace groups and building slurs so grace x/beams/slashes and slur geometry
		// are final when pinning technical marks.
		for (const voice of p.vexVoices) {
			for (const tickable of voice.getTickables()) {
				tickable.setStave(p.stave);
			}
		}
		for (const note of p.staveNotes) {
			note.setStave(p.stave);
		}
		const graceBeams: Beam[] = [];
		for (const group of graceGroups) {
			for (const el of group.getLayoutElements()) {
				if (el instanceof Beam) {
					graceBeams.push(el);
				}
			}
		}
		const graceNoteSet = new Set(graceNotes);
		const allBeams = [...p.beams, ...graceBeams];
		const slurs = p.isTab
			? []
			: this.spanners
					.buildSlurs(
						[...p.noteChords, ...p.graceChords].map(({ chord }) => chord),
						this.byLead,
					)
					.filter((slur) => slur.stave === p.stave && !slur.crossStave);
		const noteObstacles = allNotes
			.filter((note) => !note.isRest() && note.renderOptions.draw !== false)
			.map((note) => {
				const stemX = note.hasStem() ? note.getStemX() : null;
				return {
					note,
					left: Math.min(note.getNoteHeadBeginX(), stemX ?? Infinity),
					right: Math.max(note.getNoteHeadEndX(), stemX ?? -Infinity),
					top: this.noteGlyphTop(note),
					bottom: this.noteBottom(note),
				};
			});
		const slashObstacles: Array<{
			left: number;
			right: number;
			top: number;
			bottom: number;
		}> = [];
		for (const grace of graceNotes) {
			if (grace instanceof GraceNote) {
				const slash = grace.getSlash();
				if (slash) {
					slashObstacles.push({
						left: Math.min(slash.x1, slash.x2),
						right: Math.max(slash.x1, slash.x2),
						top: Math.min(slash.y1, slash.y2),
						bottom: Math.max(slash.y1, slash.y2),
					});
				}
			}
		}
		const mainArticulationBounds: Array<{
			note: StaveNote;
			position: number;
			left: number;
			right: number;
			top: number;
			bottom: number;
		}> = [];
		if (graceNotes.length > 0) {
			for (const note of p.staveNotes) {
				if (graceNoteSet.has(note)) {
					continue;
				}
				for (const mod of note.getModifiers()) {
					if (!(mod instanceof StaveArticulation)) {
						continue;
					}
					const pos = mod.getPosition();
					if (
						pos !== Modifier.Position.ABOVE &&
						pos !== Modifier.Position.BELOW
					) {
						continue;
					}
					const bounds = mod.inkBounds();
					mainArticulationBounds.push({
						note,
						position: pos,
						left: bounds.x,
						right: bounds.x + bounds.w,
						top: bounds.y,
						bottom: bounds.y + bounds.h,
					});
				}
			}
		}
		const placedAbove: Array<{
			left: number;
			right: number;
			top: number;
			bottom: number;
		}> = [];
		const placedBelow: Array<{
			left: number;
			right: number;
			top: number;
			bottom: number;
		}> = [];
		for (const below of [false, true]) {
			const entries = allNotes
				.map((note) => ({
					note,
					isGrace: graceNoteSet.has(note),
					sideMarks: note
						.getModifiers()
						.filter(isTechnicalMark)
						.filter((m) => m.below === below),
				}))
				.filter((entry) => entry.sideMarks.length > 0);
			if (entries.length === 0) {
				continue;
			}
			// Place main notes before grace notes so main-note marks keep their normal rows
			// and any overlapping grace mark clears them; within each group, place the voice
			// closer to this side first so cross-voice marks stack outward cleanly.
			entries.sort((a, b) => {
				if (a.isGrace !== b.isGrace) {
					return a.isGrace ? 1 : -1;
				}
				const aBounds = a.note.getNoteHeadBounds();
				const bBounds = b.note.getNoteHeadBounds();
				const pitchOrder = below
					? bBounds.yBottom - aBounds.yBottom
					: aBounds.yTop - bBounds.yTop;
				if (Math.abs(pitchOrder) > 0.5) {
					return pitchOrder;
				}
				const aExplicit = a.sideMarks.some(
					(m) => m instanceof FingeringAnnotation && m.explicitPlacement,
				);
				const bExplicit = b.sideMarks.some(
					(m) => m instanceof FingeringAnnotation && m.explicitPlacement,
				);
				if (aExplicit !== bExplicit) {
					return aExplicit ? 1 : -1;
				}
				const aDir = a.note.getStemDirection();
				const bDir = b.note.getStemDirection();
				if (aDir !== bDir) {
					return below ? aDir - bDir : bDir - aDir;
				}
				return 0;
			});
			const placed = below ? placedBelow : placedAbove;
			for (const { note, isGrace, sideMarks } of entries) {
				const maxMarkHalfWidth = sideMarks.reduce(
					(max, mark) => Math.max(max, mark.getWidth() / 2),
					0,
				);
				const colHalfWidth = Math.max(maxMarkHalfWidth, isGrace ? 3 : 4);
				const centerX = note.getModifierStartXY(
					Modifier.Position.ABOVE,
					sideMarks[0]?.getIndex() ?? 0,
				).x;
				const colLeft = centerX - colHalfWidth;
				const colRight = centerX + colHalfWidth;
				const beamExtents = this.beamExtentsForNote(
					note,
					allBeams,
					colHalfWidth,
				);
				let edge = below
					? Math.max(
							p.stave.getBottomLineY(),
							this.noteBottom(note),
							beamExtents.bottom ?? -Infinity,
						) + TECHNICAL_EDGE_GAP
					: Math.min(
							p.stave.getYForLine(0),
							this.noteGlyphTop(note),
							beamExtents.top ?? Infinity,
						) - TECHNICAL_EDGE_GAP;
				// Clear other voices' noteheads and stems at the same horizontal position.
				for (const obs of noteObstacles) {
					if (obs.note === note) {
						continue;
					}
					if (colRight > obs.left - 2 && colLeft < obs.right + 2) {
						if (below) {
							edge = Math.max(edge, obs.bottom + TECHNICAL_EDGE_GAP);
						} else {
							edge = Math.min(edge, obs.top - TECHNICAL_EDGE_GAP);
						}
					}
				}
				// Clear grace slashes overlapping this column.
				for (const slash of slashObstacles) {
					if (colRight > slash.left - 2 && colLeft < slash.right + 2) {
						if (below) {
							edge = Math.max(edge, slash.bottom + TECHNICAL_EDGE_GAP);
						} else {
							edge = Math.min(edge, slash.top - TECHNICAL_EDGE_GAP);
						}
					}
				}
				if (!below) {
					const innerAbove = note
						.getModifiers()
						.filter(
							(mod): mod is StaveArticulation =>
								mod instanceof StaveArticulation &&
								mod.getPosition() === Modifier.Position.ABOVE &&
								!mod.bowing &&
								!mod.fermata,
						);
					// Behind Bars p. 396 (string-fingering-stack-order): above-stave technical marks
					// (fingering, string numbers) sit outside articulations and harmonic symbols.
					for (const art of innerAbove) {
						const bounds = art.inkBounds();
						edge = Math.min(edge, bounds.y - TECHNICAL_ROW_GAP);
					}
				} else {
					const innerBelow = note
						.getModifiers()
						.filter(
							(mod): mod is StaveArticulation =>
								mod instanceof StaveArticulation &&
								mod.getPosition() === Modifier.Position.BELOW &&
								!mod.bowing &&
								!mod.fermata,
						);
					for (const art of innerBelow) {
						const bounds = art.inkBounds();
						edge = Math.max(edge, bounds.y + bounds.h + TECHNICAL_ROW_GAP);
					}
				}
				if (isGrace && mainArticulationBounds.length > 0) {
					const targetPos = below
						? Modifier.Position.BELOW
						: Modifier.Position.ABOVE;
					for (const art of mainArticulationBounds) {
						if (
							art.position === targetPos &&
							colRight > art.left - 1 &&
							colLeft < art.right + 1
						) {
							if (below) {
								edge = Math.max(edge, art.bottom + TECHNICAL_ROW_GAP);
							} else {
								edge = Math.min(edge, art.top - TECHNICAL_ROW_GAP);
							}
						}
					}
				}
				// Slurs stay authoritative; technical marks hug outside any overlapping slur curve.
				let liftedOverSlur = false;
				if (slurs.length > 0) {
					const left = isGrace ? colLeft : note.getAbsoluteX() - colHalfWidth;
					const right = isGrace ? colRight : note.getAbsoluteX() + colHalfWidth;
					const midX = isGrace ? centerX : note.getAbsoluteX();
					for (const slur of slurs) {
						if (right > slur.left && left < slur.right) {
							if (!below && slur.bulgeUp) {
								const slurY = slur.outerYAt
									? Math.min(
											slur.outerYAt(left),
											slur.outerYAt(midX),
											slur.outerYAt(right),
										)
									: slur.top;
								edge = Math.min(edge, slurY - TECHNICAL_ROW_GAP);
								liftedOverSlur = true;
							} else if (below && !slur.bulgeUp) {
								const slurY = slur.outerYAt
									? Math.max(
											slur.outerYAt(left),
											slur.outerYAt(midX),
											slur.outerYAt(right),
										)
									: slur.bottom;
								edge = Math.max(edge, slurY + TECHNICAL_ROW_GAP);
								liftedOverSlur = true;
							}
						}
					}
				}
				if (liftedOverSlur) {
					for (const mark of sideMarks) {
						if (mark instanceof FingeringAnnotation) {
							mark.clearedOverSlur = true;
						}
					}
				}
				// Stack outward past any same-side technical column already placed at this x.
				for (const prev of placed) {
					if (colRight > prev.left - 1 && colLeft < prev.right + 1) {
						if (below) {
							edge = Math.max(edge, prev.bottom);
						} else {
							edge = Math.min(edge, prev.top);
						}
					}
				}
				let y = edge;
				let colTop = Infinity;
				let colBottom = -Infinity;
				for (const mark of sideMarks) {
					const height = mark.rowHeight();
					// A row's baseline is its bottom edge, so a column growing DOWN steps
					// before placing the mark and one growing UP steps after.
					if (below) {
						y += height;
					}
					mark.setBaselineY(y);
					// Pin the ink the same way LyricPlacer.pin does: a mark drawn inside a colored
					// notehead's style would otherwise take that notehead's color.
					mark.setStyle({ fillStyle: this.notationColor });
					const w = mark.getWidth();
					this.collisionResolver.add({
						rect: new Rect(centerX - w / 2, y - height, w, height),
						kind: 'annotation',
						band: p.row,
					});
					const inkBounds =
						mark instanceof TechnicalAnnotation
							? mark.inkVerticalBounds()
							: null;
					colTop = Math.min(colTop, y - height);
					colBottom = Math.max(colBottom, inkBounds ? inkBounds.bottom : y);
					if (!below) {
						y -= height;
					}
				}
				if (colTop < colBottom) {
					placed.push({
						left: colLeft,
						right: colRight,
						top: colTop,
						bottom: colBottom,
					});
				}
			}
		}
		// Behind Bars pp. 396, 427 (string-fingering-stack-order, string-symbol-stack-order):
		// ornaments (trills) and pre-bend arrows sit outside fingerings and string indications,
		// fermatas sit outside them, and bowing signs sit outermost above fermatas without colliding.
		if (placedAbove.length > 0) {
			for (const note of p.staveNotes) {
				const ornamentsAbove = note
					.getModifiers()
					.filter(
						(mod): mod is StaveOrnament =>
							mod instanceof StaveOrnament &&
							mod.getPosition() === Modifier.Position.ABOVE,
					);
				const preBendsAbove = p.isTab
					? []
					: note
							.getModifiers()
							.filter(
								(mod): mod is TabBend =>
									mod instanceof TabBend && mod.hasPreBend(),
							);
				const outerAbove = note
					.getModifiers()
					.filter(
						(mod): mod is StaveArticulation =>
							mod instanceof StaveArticulation &&
							mod.getPosition() === Modifier.Position.ABOVE &&
							(mod.bowing || mod.fermata),
					);
				if (
					ornamentsAbove.length === 0 &&
					preBendsAbove.length === 0 &&
					outerAbove.length === 0
				) {
					continue;
				}
				const noteLeft = note.getNoteHeadBeginX();
				const noteRight = note.getNoteHeadEndX();
				let ceiling = Infinity;
				for (const col of placedAbove) {
					if (noteRight > col.left - 1 && noteLeft < col.right + 1) {
						ceiling = Math.min(ceiling, col.top);
					}
				}
				if (ceiling === Infinity) {
					continue;
				}
				for (const ornament of ornamentsAbove) {
					const box = ornament.getBoundingBox();
					const bottom = box.getY() + box.getH();
					const delta = bottom > ceiling ? ceiling - bottom : 0;
					if (delta !== 0) {
						ornament.setStackShiftY(ornament.getStackShiftY() + delta);
					}
					ceiling = Math.min(ceiling, box.getY() + delta - TECHNICAL_ROW_GAP);
				}
				for (const bend of preBendsAbove) {
					bend.setPreBendStartY(ceiling);
					ceiling = Math.min(ceiling, bend.inkRect().y - TECHNICAL_ROW_GAP);
				}
				const sortedOuter = [...outerAbove].sort(
					(a, b) => Number(a.bowing) - Number(b.bowing),
				);
				for (const art of sortedOuter) {
					const bounds = art.inkBounds(true);
					const bottom = bounds.y + bounds.h;
					const delta = bottom > ceiling ? ceiling - bottom : 0;
					if (delta !== 0) {
						art.setStackShiftY(art.getStackShiftY() + delta);
					}
					ceiling = Math.min(ceiling, bounds.y + delta - TECHNICAL_ROW_GAP);
				}
			}
		}
		if (placedBelow.length > 0) {
			for (const note of p.staveNotes) {
				const ornamentsBelow = note
					.getModifiers()
					.filter(
						(mod): mod is StaveOrnament =>
							mod instanceof StaveOrnament &&
							mod.getPosition() === Modifier.Position.BELOW,
					);
				const outerBelow = note
					.getModifiers()
					.filter(
						(mod): mod is StaveArticulation =>
							mod instanceof StaveArticulation &&
							mod.getPosition() === Modifier.Position.BELOW &&
							(mod.bowing || mod.fermata),
					);
				if (ornamentsBelow.length === 0 && outerBelow.length === 0) {
					continue;
				}
				const noteLeft = note.getNoteHeadBeginX();
				const noteRight = note.getNoteHeadEndX();
				let floor = -Infinity;
				for (const col of placedBelow) {
					if (noteRight > col.left - 1 && noteLeft < col.right + 1) {
						floor = Math.max(floor, col.bottom + TECHNICAL_ROW_GAP);
					}
				}
				if (floor === -Infinity) {
					continue;
				}
				for (const ornament of ornamentsBelow) {
					const box = ornament.getBoundingBox();
					const top = box.getY();
					const delta = top < floor ? floor - top : 0;
					if (delta !== 0) {
						ornament.setStackShiftY(ornament.getStackShiftY() + delta);
					}
					floor = Math.max(
						floor,
						box.getY() + box.getH() + delta + TECHNICAL_ROW_GAP,
					);
				}
				const sortedOuter = [...outerBelow].sort(
					(a, b) => Number(a.bowing) - Number(b.bowing),
				);
				for (const art of sortedOuter) {
					const bounds = art.inkBounds(true);
					const top = bounds.y;
					const delta = top < floor ? floor - top : 0;
					if (delta !== 0) {
						art.setStackShiftY(art.getStackShiftY() + delta);
					}
					floor = Math.max(
						floor,
						bounds.y + bounds.h + delta + TECHNICAL_ROW_GAP,
					);
				}
			}
		}
	}

	/*
	 * Stack a scaled stave's articulations and ornaments as a full-size stave would. VexFlow
	 * counts the staff lines a stem covers at the full-size line distance, so a shortened stem
	 * reads as covering fewer than it does and lifts the marks above it too far.
	 */
	private stackScaledMarks(p: PendingStave): void {
		const scale = notationScaleOf(p.stave);
		if (scale === 1 || p.isTab) {
			return;
		}
		const stems = p.vexVoices
			.flatMap((voice) => voice.getTickables())
			.flatMap((note) => {
				const stem = note instanceof StaveNote ? note.getStem() : undefined;
				return stem ? [{ note, stem, extension: stem.getExtension() }] : [];
			});
		for (const { stem, extension } of stems) {
			stem.setExtension((Stem.HEIGHT + extension) / scale - Stem.HEIGHT);
		}
		for (const { note } of stems) {
			note.getModifierContext()?.preFormat();
		}
		for (const { stem, extension } of stems) {
			stem.setExtension(extension);
		}
	}

	private isHidden(note: StaveNote): boolean {
		return (
			note.renderOptions.draw === false &&
			!(note instanceof InvisibleStaveNote && note.sign !== null)
		);
	}

	/*
	 * When two or three voices share an identical unpitched rest at the same tick, VexFlow's
	 * StaveNote.format merges them by hiding the non-surviving rest(s). Carry any fermata from
	 * a suppressed rest onto the survivor as a single upright fermata before joinVoices builds
	 * the ModifierContext, so a lower-voice fermata is never lost and duplicate fermatas never
	 * leave an undrawn modifier behind.
	 */
	private prepareMergedRestFermatas(p: PendingStave): void {
		if (p.isTab || p.vexVoices.length < 2) {
			return;
		}
		const restPositionOf = new Map<StaveNote, string>();
		for (const { note, chord } of p.noteChords) {
			if (note.isRest() && chord.lead.restPosition) {
				const { step, octave } = chord.lead.restPosition;
				restPositionOf.set(note, `${step}/${octave}`);
			}
		}
		const byTick = new Map<number, StaveNote[]>();
		for (const voice of p.vexVoices) {
			let tick = 0;
			for (const tickable of voice.getTickables()) {
				if (
					tickable instanceof StaveNote &&
					tickable.isRest() &&
					!(tickable instanceof InvisibleStaveNote) &&
					tickable.renderOptions.draw !== false
				) {
					const list = byTick.get(tick);
					if (list) {
						list.push(tickable);
					} else {
						byTick.set(tick, [tickable]);
					}
				}
				tick += tickable.getTicks().value();
			}
		}
		for (const rests of byTick.values()) {
			if (rests.length < 2 || rests.length > 3) {
				continue;
			}
			const explicitPositions = new Set(
				rests
					.map((r) => restPositionOf.get(r))
					.filter((pos): pos is string => pos !== undefined),
			);
			if (explicitPositions.size >= 2) {
				continue;
			}
			const first = rests[0];
			if (!first) {
				continue;
			}
			const sameKind = rests.every(
				(r) =>
					r.getDuration() === first.getDuration() &&
					Dot.getDots(r).length === Dot.getDots(first).length,
			);
			if (!sameKind) {
				continue;
			}
			let survivor: StaveNote;
			let suppressed: StaveNote[];
			if (rests.length === 2) {
				let [u, l] = rests as [StaveNote, StaveNote];
				if (
					u.getStemDirection() === Stem.DOWN &&
					l.getStemDirection() === Stem.UP
				) {
					[u, l] = [l, u];
				}
				survivor = u;
				suppressed = [l];
			} else {
				const [u, m, l] = rests as [StaveNote, StaveNote, StaveNote];
				survivor = m;
				suppressed = [u, l];
			}
			let hasFermata = false;
			for (const mod of survivor.getModifiers()) {
				if (mod instanceof StaveArticulation && mod.fermata) {
					mod.uprightFermata();
					hasFermata = true;
				}
			}
			for (const rest of suppressed) {
				const mods = rest.getModifiers();
				for (let i = mods.length - 1; i >= 0; i--) {
					const mod = mods[i];
					if (mod instanceof StaveArticulation && mod.fermata) {
						mods.splice(i, 1);
						if (!hasFermata) {
							mod.uprightFermata();
							survivor.addModifier(mod);
							hasFermata = true;
						}
					}
				}
			}
		}
	}

	/* When two or more voices on one stave hold simultaneous rests with distinct explicit
	 * display pitches, or with equal base durations but different dot counts (which VexFlow's
	 * StaveNote.format would wrongly merge by ignoring dots), pin each rest's line before
	 * formatting so every rest stays visible and vertically stacked instead of disappearing. */
	private pinSimultaneousPitchedRests(p: PendingStave): void {
		if (p.isTab || p.vexVoices.length < 2) {
			return;
		}
		const pitched = new Map<StaveNote, string>();
		const visibleRests = new Set<StaveNote>();
		for (const { note, chord } of p.noteChords) {
			if (
				note.isRest() &&
				!(note instanceof InvisibleStaveNote) &&
				note.renderOptions.draw !== false
			) {
				visibleRests.add(note);
				if (chord.lead.restPosition) {
					const { step, octave } = chord.lead.restPosition;
					pitched.set(note, `${step}/${octave}`);
				}
			}
		}
		if (visibleRests.size === 0) {
			return;
		}
		const voiceOf = new Map(
			p.vexVoices.flatMap((voice, index) =>
				voice.getTickables().map((note) => [note, index] as const),
			),
		);
		const visited = new Set<object>();
		for (const note of visibleRests) {
			const context = note.getModifierContext();
			if (!context || visited.has(context)) {
				continue;
			}
			visited.add(context);
			const members = context
				.getMembers(StaveNote.CATEGORY)
				.filter(
					(m): m is StaveNote =>
						m instanceof StaveNote &&
						!(m instanceof InvisibleStaveNote) &&
						m.renderOptions.draw !== false,
				);
			const rests = members.filter((m) => visibleRests.has(m));
			// When XML voice order puts the lower voice first (defaultStems[0] === 'down'),
			// VexFlow's StaveNote.format treats visible[0] as the upper voice and shifts a
			// lower-voice rest upward over the upper voice's stem. Pin that rest below the
			// simultaneous pitched note(s) so it stays on its own staff.
			if (
				rests.length === 1 &&
				members.length >= 2 &&
				p.defaultStems?.[0] === 'down'
			) {
				const rest = rests[0];
				if (rest && !pitched.has(rest) && voiceOf.get(rest) === 0) {
					const peers = members.filter((m) => m !== rest && !m.isRest());
					if (peers.length > 0) {
						const peerMin = Math.min(
							...peers.flatMap((peer) =>
								peer.getKeyProps().map((prop) => prop.line),
							),
						);
						const line = rest.getKeyLine(0);
						const metrics = rest.noteHeads[0]?.getTextMetrics();
						const ascent = metrics
							? Math.ceil(metrics.actualBoundingBoxAscent / STAVE_LINE_DISTANCE)
							: 1;
						const maxLine = line + ascent;
						const overlap = maxLine + 0.5 - peerMin;
						if (overlap >= 0) {
							rest.setKeyLine(0, line - (Math.floor(overlap) + 1));
						}
						rest.setRestLine(rest.getKeyLine(0));
						rest.setStave(p.stave);
						this.scaler.scaleNote(rest, notationScaleOf(p.stave));
					}
				}
				continue;
			}
			if (rests.length < 2) {
				continue;
			}
			const pitchedRests = rests.filter((r) => pitched.has(r));
			const positions = new Set(pitchedRests.map((r) => pitched.get(r)));
			if (positions.size >= 2) {
				for (const rest of pitchedRests) {
					rest.setRestLine(rest.getKeyLine(0));
					rest.setStave(p.stave);
					this.scaler.scaleNote(rest, notationScaleOf(p.stave));
				}
				continue;
			}
			const durations = new Set(rests.map((r) => r.getDuration()));
			const dotCounts = new Set(rests.map((r) => Dot.getDots(r).length));
			const unequalDots = durations.size === 1 && dotCounts.size >= 2;
			const unequalThree =
				rests.length === 3 && (durations.size >= 2 || dotCounts.size >= 2);
			if (!unequalDots && !unequalThree) {
				continue;
			}
			const ordered = [...rests].sort((a, b) => {
				const aDown = p.defaultStems?.[voiceOf.get(a) ?? 0] === 'down' ? 1 : 0;
				const bDown = p.defaultStems?.[voiceOf.get(b) ?? 0] === 'down' ? 1 : 0;
				return aDown !== bDown
					? aDown - bDown
					: b.getKeyLine(0) - a.getKeyLine(0);
			});
			const extents = (rest: StaveNote) => {
				const line = rest.getKeyLine(0);
				const metrics = rest.noteHeads[0]?.getTextMetrics();
				const ascent = metrics
					? Math.ceil(metrics.actualBoundingBoxAscent / STAVE_LINE_DISTANCE)
					: 1;
				const descent = metrics
					? Math.ceil(metrics.actualBoundingBoxDescent / STAVE_LINE_DISTANCE)
					: 1;
				return { line, minLine: line - descent, maxLine: line + ascent };
			};
			// Ensure each adjacent pair clears VexFlow's positioned column threshold
			// (`lower.maxLine + 0.5 < upper.minLine`) so they stay stacked at xShift 0.
			for (let i = 0; i < ordered.length - 1; i++) {
				const upper = ordered[i];
				const lower = ordered[i + 1];
				if (!upper || !lower) {
					continue;
				}
				const u = extents(upper);
				const l = extents(lower);
				const overlap = l.maxLine + 0.5 - u.minLine;
				if (overlap >= 0) {
					const shift = Math.floor(overlap) + 1;
					const upShift = shift / 2;
					const downShift = shift - upShift;
					if (!pitched.has(upper)) {
						upper.setKeyLine(0, u.line + upShift);
					}
					if (!pitched.has(lower)) {
						lower.setKeyLine(0, l.line - downShift);
					}
				}
			}
			for (const rest of ordered) {
				rest.setRestLine(rest.getKeyLine(0));
				rest.setStave(p.stave);
				this.scaler.scaleNote(rest, notationScaleOf(p.stave));
			}
		}
	}

	/* VexFlow's shared-voice formatter moves a clashing rest by only one staff line.
	 * A low chord can still cover it. Finish the clearance after x positions settle,
	 * keeping each rest on its voice's side and snapping outward to staff half-lines.
	 * Explicit display pitches stay under the document's control. */
	private placeRests(p: PendingStave): void {
		if (p.isTab || p.vexVoices.length < 2) {
			return;
		}
		const resolver = new CollisionResolver(
			new Rect(-FAR, -FAR, 2 * FAR, 2 * FAR),
			{},
		);
		const visible = p.noteChords.filter(
			({ note }) =>
				!(note instanceof InvisibleStaveNote) &&
				note.renderOptions.draw !== false,
		);
		for (const { note } of visible) {
			if (!note.isRest()) {
				// Heads and stems occupy separate columns: a rest can legitimately sit
				// beside a long stem without clearing its entire bounding rectangle.
				for (const head of note.noteHeads) {
					resolver.add({ rect: this.headRect(note, head), kind: 'note' });
				}
				if (note.hasStem() && !this.crossStaveNotes.has(note)) {
					const { topY, baseY } = note.getStemExtents();
					resolver.add({
						rect: new Rect(
							note.getStemX() - Stem.WIDTH / 2,
							Math.min(topY, baseY),
							Stem.WIDTH,
							Math.abs(baseY - topY),
						),
						kind: 'note',
					});
					if (note instanceof VexmlStaveNote) {
						const opposite = note.getOppositeStemExtents();
						const oppositeX = note.getOppositeStemX();
						if (opposite && oppositeX !== null) {
							resolver.add({
								rect: new Rect(
									oppositeX - Stem.WIDTH / 2,
									Math.min(opposite.topY, opposite.baseY),
									Stem.WIDTH,
									Math.abs(opposite.baseY - opposite.topY),
								),
								kind: 'note',
							});
						}
					}
				}
			}
		}
		const voiceOf = new Map(
			p.vexVoices.flatMap((voice, index) =>
				voice.getTickables().map((note) => [note, index] as const),
			),
		);
		const step = p.stave.getSpacingBetweenLines() / 2;
		for (const { note, chord } of visible) {
			if (!note.isRest()) {
				continue;
			}
			const head = note.noteHeads[0];
			if (!head) {
				continue;
			}
			let rect = this.headRect(note, head);
			if (!chord.lead.restPosition && resolver.query(rect).length > 0) {
				const up = p.defaultStems?.[voiceOf.get(note) ?? 0] !== 'down';
				const clear = up
					? resolver.liftClear(rect, step, {})
					: resolver.dropClear(rect, step, {});
				const steps = Math.ceil(Math.abs(clear.y - rect.y) / step);
				if (steps > 0) {
					const dy = (up ? -1 : 1) * steps * step;
					note.setKeyLine(
						0,
						note.getKeyLine(0) - dy / p.stave.getSpacingBetweenLines(),
					);
					note.setStave(p.stave);
					this.scaler.scaleNote(note, notationScaleOf(p.stave));
					rect = this.headRect(note, note.noteHeads[0] ?? head);
				}
			}
			resolver.add({ rect, kind: 'note' });
		}
	}

	/* A beam keeps its place and a rest under it moves away to clear it (Behind Bars
	 * p. 36): down from a beam over the notes, up from one under them, a whole
	 * stave-space at a time like every other displaced rest. Explicit display
	 * pitches stay under the document's control. */
	private moveRestsOffBeams(p: PendingStave): void {
		if (p.isTab) {
			return;
		}
		const spacing = p.stave.getSpacingBetweenLines();
		const rests = p.noteChords.filter(
			({ note }) =>
				note instanceof StaveNote &&
				note.isRest() &&
				!(note instanceof InvisibleStaveNote) &&
				note.renderOptions.draw !== false,
		);
		if (rests.length === 0) {
			return;
		}
		for (const beam of p.beams) {
			const strips = beam.getStripBounds();
			// A beam over the notes (stems up) pushes a rest down, one under them pushes it up.
			const direction = beam.getStemDirection() === Stem.UP ? 1 : -1;
			const overlaps = (rect: Rect) =>
				strips.some(
					(box) =>
						rect.x < box.getX() + box.getW() &&
						box.getX() < rect.x + rect.w &&
						rect.y < box.getY() + box.getH() &&
						box.getY() < rect.y + rect.h,
				);
			for (const { note, chord } of rests) {
				const head = note.noteHeads[0];
				if (!head || chord.lead.restPosition) {
					continue;
				}
				let steps = 0;
				let rect = this.headRect(note, head);
				while (overlaps(rect) && steps < 8) {
					steps++;
					rect = new Rect(rect.x, rect.y + direction * spacing, rect.w, rect.h);
				}
				if (steps > 0) {
					note.setKeyLine(0, note.getKeyLine(0) - direction * steps);
					note.setStave(p.stave);
					this.scaler.scaleNote(note, notationScaleOf(p.stave));
				}
			}
		}
	}

	/* A head learns its x only when drawn; reconstruct that column for pre-draw
	 * clearance, including the displaced heads in a chord containing seconds. */
	private headRect(note: StaveNote, head: NoteHead): Rect {
		const metrics = head.getTextMetrics();
		const displacement = head.isDisplaced()
			? (head.getWidth() - Stem.WIDTH / 2) * note.getStemDirection()
			: 0;
		return new Rect(
			note.getNoteHeadBeginX() + displacement,
			head.getY() - metrics.actualBoundingBoxAscent,
			head.getWidth(),
			metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent,
		);
	}

	/*
	 * The collision obstacle for a note: a box from its top (noteTop, notehead ∪ beam-extended
	 * stem tip ∪ above articulations) down to its bottom (noteBottom, the mirror), one notehead
	 * wide, centered on its laid-out x. Deliberately built from noteTop/noteBottom, NOT
	 * note.getBoundingBox() (which unions attached modifiers and reports a bogus near-origin y
	 * for grace groups).
	 *
	 * The bottom edge reaches the stem tip, not just the lowest notehead, so a stem-down beam is
	 * an obstacle to the things that stack UNDER a stave: an ottava bracket, a pedal, a
	 * below-stave words direction all sat in the band a low beam reaches into.
	 */
	noteRect(note: StaveNote): Rect {
		const isCenteredRest =
			typeof note.isRest === 'function' &&
			note.isRest() &&
			typeof note.isCenterAligned === 'function' &&
			note.isCenterAligned();
		const top = this.noteTop(note, !isCenteredRest);
		const bottom = isCenteredRest
			? note.getNoteHeadBounds().yBottom
			: this.noteBottom(note);
		const hw = this.translator.noteheadHalfWidth();
		return new Rect(note.getAbsoluteX() - hw, top, 2 * hw, bottom - top);
	}

	/*
	 * The collision obstacle for a stem-down note's tie: the band the tie ribbon bows up into,
	 * from its reconstructed apex (TIE_APEX_RISE above the top notehead) down to that notehead.
	 * The tie is a separate spanner drawn later, so there's no glyph to measure: this lets an
	 * annotation clear the arc the same way it clears a notehead.
	 */
	private tieApexRect(note: StaveNote): Rect {
		const headTop = Math.min(...note.getYs());
		const hw = this.translator.noteheadHalfWidth();
		return new Rect(
			note.getAbsoluteX() - hw,
			headTop - TIE_APEX_RISE,
			2 * hw,
			TIE_APEX_RISE,
		);
	}

	/*
	 * VexFlow draws a bend arrow at a fixed ~8px width. A guitar bend reads as sliding
	 * into the next note, so stretch each so its arrow reaches the next note, or the
	 * bar's end if it's the last note (same span as stretchVibratos). When a chord bends
	 * multiple strings at once, order travelling bends from highest string to lowest and
	 * end upper-string bends slightly earlier so their curves nest without crossing and
	 * their labels stay separated (lifting inner tips if the measure is too tight).
	 */
	private stretchBends(stave: Stave, voices: Voice[]): void {
		const chordStagger = 22;
		const preBendStagger = 14;
		const spacing = stave.getSpacingBetweenLines();
		for (const voice of voices) {
			const tickables = voice.getTickables() as StemmableNote[];
			tickables.forEach((note, i) => {
				const bends = note
					.getModifiersByType(Bend.CATEGORY)
					.filter((mod): mod is TabBend => mod instanceof TabBend);
				if (bends.length === 0) {
					return;
				}
				const endX = tickables[i + 1]?.getAbsoluteX() ?? stave.getNoteEndX();
				const spanStartX = (bend: TabBend) =>
					bend.hasPreBend()
						? bend.travelStartX(note) + 10
						: note.getAbsoluteX() + note.getWidth() + 5;
				const preBends = bends
					.filter((bend) => bend.hasPreBend())
					.sort((a, b) => a.baseY(note) - b.baseY(note));
				if (preBends.length > 1) {
					const mid = (preBends.length - 1) / 2;
					for (const [k, bend] of preBends.entries()) {
						bend.setPreBendXOffset((k - mid) * preBendStagger);
					}
				}
				const travelling = bends
					.filter((bend) => bend.travels())
					.sort((a, b) => a.baseY(note) - b.baseY(note));
				if (travelling.length === 0) {
					return;
				}
				if (travelling.length === 1) {
					const bend = travelling[0];
					if (bend) {
						bend.stretch(Math.max(0, endX - spanStartX(bend)));
					}
					return;
				}
				const count = travelling.length;
				const first = travelling[0];
				const fullSpan = first ? Math.max(0, endX - spanStartX(first)) : 0;
				const step = Math.min(
					chordStagger,
					(fullSpan * 0.5) / Math.max(1, count - 1),
				);
				const needsLift = step < 16;
				for (const [k, bend] of travelling.entries()) {
					const fromRight = count - 1 - k;
					const span = Math.max(0, endX - spanStartX(bend));
					bend.stretch(Math.max(0, span - fromRight * step));
					if (needsLift && fromRight > 0) {
						bend.setTipLift(fromRight * spacing * 0.9);
					}
				}
			});
		}
	}

	/*
	 * VexFlow's Vibrato draws a fixed 20px wavy line trailing the fret. A real vibrato
	 * sustains for the note's full sounding length, so stretch each to span up to the
	 * next note, or the bar's end if it's the last note. Widths depend on the formatted
	 * x positions, so this runs after formatToStave: set each Vibrato's width from the
	 * fret's right edge to the next note's x (or the stave's note-end x). The Vibrato
	 * draws from getAbsoluteX() + width + 2 (TabNote.getModifierStartXY for RIGHT), mirrored
	 * here. Like stretchBends, this relies on formatAndDraw having setStave'd the notes so
	 * getAbsoluteX() is in stave coordinates and the last note's span clamps to the barline.
	 */
	private stretchVibratos(stave: TabStave, voices: Voice[]): void {
		for (const voice of voices) {
			const tickables = voice.getTickables() as TabNote[];
			tickables.forEach((note, i) => {
				const vibrato = this.translator.findModifier<Vibrato>(
					note,
					Vibrato.CATEGORY,
				);
				if (!vibrato) {
					return;
				}
				const startX = note.getAbsoluteX() + note.getWidth() + 2;
				const endX = tickables[i + 1]?.getAbsoluteX() ?? stave.getNoteEndX();
				vibrato.setVibratoWidth(Math.max(0, endX - startX));
			});
		}
	}

	/*
	 * A tab grace group reserves no accidental space, so its frets would land left of the
	 * notation grace noteheads, which a flat/sharp pushes right within their own group. Shift
	 * each tab grace group right so its frets sit under the notehead: by the notation grace
	 * group's own left reservation (its width + GRACE_GROUP_SPACING_STAVE) minus the tab
	 * group's (note.getMetrics().modLeftPx). Match the notation group by the shared tick
	 * context: every stave formatted together shares one per tick. Deliberately NOT the tick
	 * context's modLeftPx: that's the max across the stave, so a main note with its OWN
	 * accidental (a chord) inflates it and overshoots the grace shift. With no notation
	 * counterpart (tab-only score) nothing moves. Runs before draw, which reads
	 * spacingFromNextModifier when positioning the grace notes.
	 */
	/*
	 * Behind Bars p. 128 (grace-align-two-voices): when two voices sharing one stave
	 * both carry grace notes before the same beat, align their grace noteheads vertically.
	 * VexFlow's GraceNoteGroup.format right-aligns simultaneous groups by total width,
	 * which pushes a down-stem grace note right relative to an up-stem grace note whose
	 * flag extends past the right side of its stem.
	 */
	private alignStaveGraces(voices: Voice[]): void {
		if (voices.length < 2) {
			return;
		}
		const byTick = new Map<unknown, GraceNoteGroup[]>();
		for (const voice of voices) {
			for (const note of voice.getTickables() as StaveNote[]) {
				const group = this.graceGroupOf(this.translator, note);
				if (!group || group.getPosition() === Modifier.Position.RIGHT) {
					continue;
				}
				const tick = note.getTickContext();
				const list = byTick.get(tick);
				if (list) {
					list.push(group);
				} else {
					byTick.set(tick, [group]);
				}
			}
		}
		for (const groups of byTick.values()) {
			if (groups.length < 2) {
				continue;
			}
			const entries = groups
				.map((group) => {
					const last = group.getGraceNotes().at(-1);
					if (!last) {
						return null;
					}
					const headX = last.getTickContext().getX();
					return {
						group,
						headX,
						offset: group.getSpacingFromNextModifier() + headX,
					};
				})
				.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
			if (entries.length < 2) {
				continue;
			}
			const target = Math.min(...entries.map((entry) => entry.offset));
			for (const entry of entries) {
				entry.group.setSpacingFromNextModifier(
					Math.max(StaveNote.minNoteheadPadding, target - entry.headX),
				);
			}
		}
	}

	private maxNotationModLeftByTick(
		pending: readonly PendingStave[],
	): Map<unknown, number> {
		const byTick = new Map<unknown, number>();
		for (const p of pending) {
			if (p.isTab) {
				continue;
			}
			for (const voice of p.vexVoices) {
				for (const note of voice.getTickables()) {
					if (
						note instanceof BarNote ||
						note instanceof ClefNote ||
						note instanceof MidKeyNote ||
						note instanceof MidTimeNote
					) {
						continue;
					}
					const tc = note.checkTickContext();
					const modLeft = note.getMetrics().modLeftPx;
					byTick.set(tc, Math.max(byTick.get(tc) ?? 0, modLeft));
				}
			}
		}
		return byTick;
	}

	/*
	 * Behind Bars p. 128 (grace-align-separate-staves): VexFlow positions a left-side
	 * GraceNoteGroup off its shared TickContext's modLeftPx, which is the maximum across
	 * every stave at that beat. When another notation stave carries wider grace notes or
	 * accidentals, that pulls this stave's grace notes left into alignment with the wider
	 * stave, leaving an unwanted gap before its own main note. Compensate by the difference
	 * between the widest notation stave's modLeftPx and this note's own stave-local modLeftPx
	 * so each stave's grace group closes up to its following measured note while keeping
	 * multi-voice single-stave groups aligned (they share one ModifierContext, so both shift
	 * equally) and leaving notation-tab pairs untouched.
	 */
	private closeStaveGraces(
		voices: Voice[],
		maxNotationModLeft: ReadonlyMap<unknown, number>,
	): void {
		for (const voice of voices) {
			for (const note of voice.getTickables() as StaveNote[]) {
				const group = this.graceGroupOf(this.translator, note);
				if (!group || group.getPosition() === Modifier.Position.RIGHT) {
					continue;
				}
				const tc = note.getTickContext();
				const tcModLeft = Math.min(
					tc.getMetrics().modLeftPx,
					maxNotationModLeft.get(tc) ?? 0,
				);
				const extraLeft = Math.max(0, tcModLeft - note.getMetrics().modLeftPx);
				if (extraLeft > 0) {
					group.setSpacingFromNextModifier(
						group.getSpacingFromNextModifier() + extraLeft,
					);
				}
			}
		}
	}

	/*
	 * VexFlow draws a leading grace group left of its slot by the tick context's modRightPx
	 * (dots, closing parentheses, after-graces), while only adding back the same modifier
	 * context's after-grace width inside GraceNoteGroup.positionGraceNotes. Move the group
	 * back by the uncompensated remainder so an opening grace clears the time signature
	 * without double-shifting a note that also carries an after-grace.
	 */
	private releaseGraces(note: VexNote, group: GraceNoteGroup): number {
		if (group.getPosition() === Modifier.Position.RIGHT) {
			return 0;
		}
		const mcGroups = (note
			.getModifierContext()
			?.getMembers(GraceNoteGroup.CATEGORY) ?? []) as GraceNoteGroup[];
		const afterWidth = Math.max(
			0,
			...mcGroups
				.filter((g) => g.getPosition() === Modifier.Position.RIGHT)
				.map((g) => g.getWidth() + (g.getNote() instanceof StaveNote ? 4 : 0)),
		);
		const pullback = Math.max(
			0,
			note.checkTickContext().getMetrics().modRightPx - afterWidth,
		);
		group.setSpacingFromNextModifier(
			group.getSpacingFromNextModifier() + pullback,
		);
		return pullback;
	}

	private alignTabGraces(
		p: PendingStave,
		notationGraces: ReadonlyMap<unknown, GracePlacement>,
		notationAfterGraces: ReadonlyMap<unknown, number>,
		areaEndX: number,
	): void {
		for (const voice of p.vexVoices) {
			const tickables = voice.getTickables() as TabNote[];
			for (const [i, note] of tickables.entries()) {
				for (const group of note.getModifiers()) {
					if (group instanceof AfterGraceGroup) {
						const notationReach = notationAfterGraces.get(
							note.getTickContext(),
						);
						if (notationReach !== undefined) {
							group.setReach(notationReach);
						} else {
							const next = tickables[i + 1];
							const endX = next ? next.getAbsoluteX() : areaEndX;
							group.setReach(
								endX - GRACE_SPACING - group.getWidth() - note.getAbsoluteX(),
							);
						}
						continue;
					}
					if (!(group instanceof GraceNoteGroup)) {
						continue;
					}
					const notation = notationGraces.get(note.getTickContext());
					if (!notation) {
						this.releaseGraces(note, group);
						continue;
					}
					const own = note.getMetrics().modLeftPx;
					group.setSpacingFromNextModifier(
						group.getSpacingFromNextModifier() +
							notation.pullback +
							Math.max(0, notation.width + GRACE_GROUP_SPACING_STAVE - own),
					);
				}
			}
		}
	}

	/*
	 * Note how far content on a stave row reached past its staff lines. `top`/`bottom` are
	 * absolute canvas y; they're stored relative to the stave so rows from different
	 * measures and systems (drawn at different y) accumulate into one per-row worst case.
	 *
	 * ponytail: only notation notes are measured; a tab row reports its staff lines alone,
	 * since its frets sit on them. Feed the tab bend/annotation extents in here too if one
	 * ever reaches the stave above.
	 */
	private recordStaveSpill(p: { stave: Stave; row: number }, rect: Rect): void {
		this.spill.recordStave(
			this.reporter.systemOf(p.stave),
			p.row,
			p.stave,
			rect,
		);
	}

	/*
	 * The stave a run's tuplet bracket or beam stands over. Usually the stave that drew it,
	 * but a cross-staff run is drawn by its owning stave while its bracket or beam can sit
	 * over the other one: bass notes beamed up into the treble put the beam and the "3"
	 * above the treble staff, in the gap to the stave above, not the one under the bass. So
	 * of the staves its notes sit on, take the one the rect is nearest to.
	 */
	private spillHost(
		rect: Rect,
		notes: ReadonlyArray<VexNote>,
		pending: PendingStave[],
		owner: PendingStave,
	): { stave: Stave; row: number } {
		const staves = new Set(notes.map((note) => note.getStave()));
		const distance = (stave: Stave) =>
			Math.max(
				0,
				stave.getYForLine(0) - rect.bottom,
				rect.top - stave.getBottomLineY(),
			);
		let host = owner;
		for (const candidate of pending) {
			if (
				staves.has(candidate.stave) &&
				distance(candidate.stave) < distance(host.stave)
			) {
				host = candidate;
			}
		}
		return host;
	}

	private squareUp(group: StaveModifier[]): number | null {
		if (group.length < 2) {
			return group[0]?.getX() ?? null;
		}
		const x = Math.max(...group.map((modifier) => modifier.getX()));
		for (const modifier of group) {
			modifier.setX(x);
		}
		return x;
	}

	private graceGroupOf(
		translator: VoiceTranslator,
		note: { getModifiers(): { getCategory(): string }[] },
	): GraceNoteGroup | undefined {
		return translator.findModifier<GraceNoteGroup>(
			note,
			GraceNoteGroup.CATEGORY,
		);
	}
}

/* A beam's share of full size. One crossing staves of two sizes keeps the larger's. */
function beamScale(beam: Beam): number {
	return Math.max(
		...beam.getNotes().map((note) => {
			const stave = note.getStave();
			return stave ? notationScaleOf(stave) : 1;
		}),
	);
}

interface GracePlacement {
	width: number;
	/* How far the group moved back into its slot (see releaseGraces). */
	pullback: number;
}

/* The measure loop's locals the system formatter reads, snapshotted at the call. */
export interface FormatColumn {
	/** Which system the column belongs to: the band its lyric-drop and spill
	 * measurements report under. */
	systemIndex: number;
	isSystemStart: boolean;
	/** Width at the LEFT end of the measure the notes must not format into, so a centered
	 * words directive on the first note prints clear of the opening barline (see MeasureBox). */
	measureLeadingPad: number;
	/** The same at the RIGHT end, so a words directive on the last note has room to print
	 * before the barline (see MeasureBox). */
	measureTrailingPad: number;
	/** Per lead note, how far to lift its `tr` sign so its wavy line clears spanned grace notes. */
	trillLifts?: ReadonlyMap<Note, number>;
	/** Per onset beat (keyed by beatKey), minimum horizontal span reserved for crowded harmonies. */
	harmonyBeatSpans?: ReadonlyMap<number, number>;
}

// One stave's notes, built but not yet formatted or drawn. A part's staves are
// formatted together (see formatAndDraw) so notes at the same tick line up
// vertically across staves, so the build (voice/spanner construction) is split from
// the format+draw step.
export type PendingStave = {
	stave: Stave;
	// Which global stave row this is, so the pass can attribute the content drawn on it
	// to that row and report how far it spilled (see observedStaveSpill).
	row: number;
	isTab: boolean;
	vexVoices: Voice[];
	// Parallel to vexVoices: the musical voice tag for each voice's recorded paint ops.
	voiceTags?: readonly (PaintVoice | null)[];
	// Parallel to vexVoices: the side of the stave each voice stems to when it shares it.
	defaultStems?: readonly ('up' | 'down' | undefined)[];
	beams: ReturnType<SpannerBuilder['buildBeams']>;
	// Beam groups read off this stave's voices, waiting on the rest of the part's staves
	// before they can be built: a cross-staff run names notes another stave drew. Consumed
	// (and emptied into `beams`) by VoiceBuilder.buildPartBeams.
	beamPlans: Array<{
		groups: BeamRun[];
		defaultStem?: 'up' | 'down';
		staffLines?: number;
	}>;
	tuplets: ReturnType<SpannerBuilder['buildTuplets']>;
	tremolos: ReturnType<SpannerBuilder['buildTremolos']>;
	// Unbeamed cross-staff chords whose single stem (drawn by `tip`) extends across staves to `base`.
	crossStaffChords?: Array<{ tip: VexmlStaveNote; base: StaveNote }>;
	// Each voice's chords, waiting alongside beamPlans: a tuplet hides its bracket when its
	// notes are already beamed, so it has to be built AFTER the beams are.
	tupletChords: Chord[][];
	// Bar-wide unbracketed <time-modification> ratio when this stave is polymetrically scaled
	// against another part (Behind Bars pp. 174–175).
	polymetreRatio?: { actual: number; normal: number } | null;
	// Real notes only (no gap-filling ghosts), for the bottom-bound calc.
	staveNotes: StaveNote[];
	// StaveNotes whose lead carries a tie, so they get a tie-apex collision obstacle once their
	// stem direction is final (stem-down ties bow up over the noteheads). See tieApexRect.
	tiedNotes: Set<StaveNote>;
	// Each real (non-grace) note paired with its mdom chord, so the hit index can map every
	// notehead/fret back to its note after formatting. One of these is populated per stave kind.
	noteChords: Array<{ note: StaveNote; chord: Chord }>;
	tabChords: Array<{ note: TabNote; chord: Chord }>;
	// Grace noteheads, paired like noteChords. Captured into the hit index so playback can sound
	// and light them, but kept out of the pointer tree (hit.ts) so they don't steal clicks.
	graceChords: Array<{ note: StaveNote; chord: Chord }>;
	// The tab analog of graceChords: grace fret glyphs, so a tab grace colors with its notation one.
	graceTabChords: Array<{ note: TabNote; chord: Chord }>;
	// Mid-measure dividers and their formatted BarNotes. Styles vexflow can't draw are painted
	// after the voice; every visible one feeds the hit index.
	midBars: Array<{ note: BarNote; style: string; source: MBarline }>;
};

/*
 * The bookkeeping the draw pass keeps for itself while a column's notes land, handed over
 * as a narrow structural view: which system each stave was registered under, which is the
 * band the formatter's spill measurements accumulate against.
 */
export interface SystemReporter {
	/** Which system a stave belongs to (the column's own system while it's being built). */
	systemOf(stave: Stave): number;
}

export interface SystemFormatterOptions {
	context: RenderContext;
	translator: VoiceTranslator;
	chords: ChordTranslator;
	spanners: SpannerBuilder;
	connectorDrawer: ConnectorDrawer;
	lyricPlacer: LyricPlacer;
	collisionResolver: CollisionResolver;
	spill: SpillTracker;
	/** The pass's bookkeeping, handed over as a narrow view. */
	reporter: SystemReporter;
	reader: ScoreReader;
	/** Whether document note default-x is followed (floored clear of the opening) or kept exactly. */
	documentPositions: 'follow' | 'strict' | undefined;
	/** The formatter's proportional-spacing exponent, shared with the layout's width
	 * planning so measures format at the width they were planned for. */
	softmaxFactor: number;
	// The context's default ink (see DrawPass.notationColor): stems and ledger lines
	// override vexflow's hardcoded styles to match it.
	notationColor: string;
	// The pass-wide lead-note registry, read to rebuild this stave's slurs for the
	// collision measurement. The voice builder keeps filling it; the reference is stable.
	byLead: ReadonlyMap<Note, StaveNote>;
	/** Musical voice tag for each drawn note, for tagging beams, tuplets and tremolos. */
	noteVoices?: ReadonlyMap<StaveNote | TabNote, PaintVoice>;
	// Notes whose beam group spans two staves (see VoiceBuilder.buildPartBeams): their
	// cross-gap stems are kept out of the stave spill that sizes that gap.
	crossStaveNotes: ReadonlySet<StaveNote>;
}
