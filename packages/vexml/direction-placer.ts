import type {
	Direction,
	Harmony,
	Barline as MBarline,
	MElement,
	Measure,
	Note,
} from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Barline,
	Element,
	type RenderContext,
	type Stave,
	StaveModifierPosition,
	StaveNote,
	StaveTempo,
	TabNote,
	TimeSignature,
} from 'vexflow/core';
import { AccordionRegistrationGlyph } from './accordion-registration-glyph';
import { Appearance } from './appearance';
import {
	type ClosingBar,
	closingBarlineInset,
	openingRepeatLeftOffset,
} from './barline-widths';
import { ChordDiagramGlyph, type ChordFrame } from './chord-diagram-glyph';
import { type CollisionKind, CollisionResolver } from './collision-resolver';
import {
	ACCORDION_REGISTRATION_SIZE,
	BARLINE_FERMATA_FONT_SIZE,
	BARLINE_FERMATA_INK_HEIGHT,
	CHORD_DIAGRAM_GAP,
	CHORD_DIAGRAM_HEIGHT,
	CHORD_DIAGRAM_PADDING,
	CHORD_DIAGRAM_WIDTH,
	DIRECTION_LINE_HOOK,
	DIRECTION_LINE_TEXT_LINE,
	DIRECTION_LINE_WORD_GAP,
	DYNAMICS_FONT_SIZE,
	ENCLOSED_BASELINE,
	ENCLOSURE_PADDING,
	HARMONY_ACCIDENTAL_FONT_SIZE,
	HARMONY_ACCIDENTAL_KERN,
	HARMONY_ACCIDENTALS,
	HARMONY_FONT_SIZE,
	HARMONY_NOTE_CLEARANCE,
	HARMONY_PADDING,
	HARMONY_STACK_FONT_SIZE,
	HARMONY_STACK_LINE,
	HARMONY_Y_OFFSET,
	NAVIGATION_FONT_SIZE,
	NAVIGATION_TEXT_GAP,
	PAGE_MARGIN_X,
	PICTOGRAM_FONT_SIZE,
	REHEARSAL_FONT_SIZE,
	REHEARSAL_NOTE_CLEARANCE,
	REHEARSAL_PADDING,
	REHEARSAL_Y_OFFSET,
	TEMPO_MARK_GAP,
	TEMPO_NOTE_CLEARANCE,
	TEMPO_SCALE,
	TEMPO_WORD_METRONOME_GAP,
	TEMPO_WORDS_FONT_SIZE,
	WORDS_FONT_SIZE,
	WORDS_NOTE_CLEARANCE,
	WORDS_Y_OFFSET,
} from './constants';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FERMATA_GLYPHS, NORMAL_FERMATA_GLYPHS } from './fermata-glyphs';
import { FontFamilies } from './font-families';
import { FormattedText } from './formatted-text';
import type { GeometryCollector, NoteGlyph } from './geometry-collector';
import type { LoadedImage } from './loaded-images';
import type { MarkingKind } from './marking';
import {
	MetronomeGlyph,
	metronomeNoteGlyph,
	type TempoModulation,
} from './metronome-glyph';
import type { PaintVoice } from './paint-op';
import { RecordingCanvasContext } from './recording-canvas-context';
import type {
	DirectionLineSpan,
	DocumentPosition,
	FiguredBassFigure,
	HarmonySymbol,
	LineEnd,
	Pictogram,
	Placement,
	ScoreReader,
	TempoMark,
	TextFormat,
} from './score-reader';
import type { SpillTracker } from './spill-tracker';
import { type EnclosureShape, TextEnclosure } from './text-enclosure';

type RehearsalOptions = {
	format?: TextFormat;
	position?: DocumentPosition | null;
	anchorX?: number;
};

interface DrawTempoOptions {
	afterWord?: Rect;
	isSystemStart?: boolean;
}

interface FinishSystemOptions {
	isLastSystem?: boolean;
}

type PlaceBesideOptions = {
	below: boolean;
	kinds: CollisionKind[];
	sideGap?: number;
	keepsGap?: boolean;
	pinned?: boolean;
	pinnedX?: boolean;
	registerKind?: CollisionKind;
	inkTopOffset?: number;
	inkBottomOffset?: number;
};

type OpenFiguredBassExtend = {
	staffKey: string;
	systemIndex: number;
	stave: Stave;
	lastStave: Stave;
	startX: number;
	y: number;
	staveOffsetY: number;
	bandOffsetTop: number;
	bandHeight: number;
	placement: Placement;
};

const FIGURED_BASS_EXTEND_GAP = 3;
const FIGURED_BASS_EXTEND_MIN_LENGTH = 4;
const FIGURED_BASS_EXTEND_HALF_FALLBACK = 6;
const FIGURED_BASS_EXTEND_BASELINE_LIFT = 2;
// Staff spaces between bar-closing words and the barline's ink, as for a cautionary key.
const CLOSING_WORDS_BARLINE_GAP = 0.6;

/*
 * Places and draws the text a score types beside its staves: rehearsal marks, tempo
 * marks, chord symbols and diagrams, words directives, dynamics, figured bass, percussion
 * pictograms, accordion registrations, scordaturas and direction lines, nudging each clear of the notes and text already placed via the shared
 * collision resolver. One instance lives and dies with its DrawPass.
 */
export class DirectionPlacer {
	private readonly labelFont: string;
	private readonly documentFonts: boolean;
	// How a mark's document position is followed; undefined ignores it (see
	// DirectionPlacerOptions.documentPositions).
	private readonly documentPositions: 'follow' | 'strict' | undefined;
	private readonly notationFont: string;
	private readonly notationColor: string;
	private readonly textColor: string;
	private readonly scratchViewport: Rect;
	private readonly appearance: Appearance;
	private readonly enclosureWidth: number | undefined;

	// The sustained dynamic level currently sounding on each staff side (keyed by the
	// caller's `<partIndex>:<staffNumber>:<side>`), and the measure it was last STATED in
	// (printed or suppressed), so a restatement on the same side can be dropped while
	// independent above- and below-stave voices keep their own dynamics. Runs across the
	// whole score: the measure loop visits measures once, in order.
	private readonly soundingDynamic = new Map<
		string,
		{ text: string; measure: number }
	>();

	// Every below-stave words direction placed so far, by its stave: hairpins and direction
	// lines resolved later under the same stave clear them (see SpannerResolver).
	private readonly belowWords = new Map<Stave, Rect[]>();

	// Every above-stave words direction placed so far, by its stave: a <dashes> span that
	// starts on the same note continues after the word on its line.
	private readonly aboveWords = new Map<Stave, Rect[]>();

	// Every above-stave annotation placed so far (words, tempo marks, chord symbols,
	// rehearsal marks), by its stave: an above-stave ottava bracket resolved later checks
	// whether it collided with any of them (see SpannerResolver.observeStackedOttava).
	private readonly aboveMarks = new Map<Stave, Rect[]>();

	// Every dynamic placed so far, by its stave: a hairpin resolved later that starts under
	// one begins past it instead of running through its glyph (see SpannerResolver).
	private readonly placedDynamics = new Map<Stave, Rect[]>();

	// Open <figured-bass><figure><extend type="start|continue"> lines awaiting a matching
	// stop or system end, keyed by `<staffKey>:<placement>:<rowIndex>`.
	private readonly openFiguredBassExtends = new Map<
		string,
		OpenFiguredBassExtend
	>();

	// The one dependency this builds rather than takes: it is a pure spelling table with no
	// state, and nothing about a render varies it.
	private readonly dynamics = new DynamicGlyphs();
	// Last unrotated glyph stamp and tight ink box emitted by drawWords, read immediately by marking recorders.
	private lastWordGlyph: NoteGlyph | null = null;
	private lastWordInk: Rect | null = null;

	constructor(
		private readonly context: RenderContext,
		private readonly reader: ScoreReader,
		private readonly collisionResolver: CollisionResolver,
		private readonly geometry: GeometryCollector,
		private readonly spill: SpillTracker,
		private readonly reporter: DirectionReporter,
		opts: DirectionPlacerOptions,
	) {
		this.labelFont = opts.labelFont;
		this.documentFonts = opts.documentFonts ?? false;
		this.documentPositions = opts.documentPositions;
		this.notationFont = opts.notationFont;
		this.notationColor = opts.notationColor;
		this.textColor = opts.textColor;
		this.scratchViewport = opts.scratchViewport;
		this.appearance = opts.appearance ?? Appearance.NONE;
		this.enclosureWidth = this.appearance.lineWidth('enclosure') ?? undefined;
	}

	/* The cross-measure direction state as it stands, for {@link rewind}. */
	mark(): {
		dynamics: Map<string, { text: string; measure: number }>;
		figuredBassExtends: Map<string, OpenFiguredBassExtend>;
	} {
		const figuredBassExtends = new Map<string, OpenFiguredBassExtend>();
		for (const [key, open] of this.openFiguredBassExtends) {
			figuredBassExtends.set(key, { ...open });
		}
		return {
			dynamics: new Map(this.soundingDynamic),
			figuredBassExtends,
		};
	}

	/* Put the cross-measure direction state back as `mark` found it, for a system's redraw. */
	rewind(mark: {
		dynamics: ReadonlyMap<string, { text: string; measure: number }>;
		figuredBassExtends: ReadonlyMap<string, OpenFiguredBassExtend>;
	}): void {
		this.soundingDynamic.clear();
		for (const [key, value] of mark.dynamics) {
			this.soundingDynamic.set(key, value);
		}
		this.openFiguredBassExtends.clear();
		for (const [key, value] of mark.figuredBassExtends) {
			this.openFiguredBassExtends.set(key, { ...value });
		}
	}

	/* Finish any open figured-bass continuation lines at the end of `systemIndex`, drawing
	 * each out to its stave's closing barline and carrying it into the next system unless
	 * this is the last system of the score. */
	finishSystem(systemIndex: number, opts: FinishSystemOptions = {}): void {
		for (const [key, open] of [...this.openFiguredBassExtends]) {
			if (open.systemIndex === systemIndex) {
				const endX = open.lastStave.getX() + open.lastStave.getWidth() - 4;
				this.drawFiguredBassExtendLine(
					open.lastStave,
					open.startX,
					endX,
					open.y,
					open.placement,
					open.bandOffsetTop,
					open.bandHeight,
					systemIndex,
				);
			}
			if (opts.isLastSystem) {
				this.openFiguredBassExtends.delete(key);
			}
		}
	}

	/*
	 * Whether a dynamics marking merely restates the dynamic already sounding on its staff,
	 * and so prints nothing. Some exporters (GuitarPro) repeat the level on every measure.
	 * Only sustained LEVELS dedupe: sfz/fp/rfz and friends are per-note accents, so a repeat
	 * of one is meaningful and always prints. Stamped on every statement, printed or not: a
	 * suppressed one still keeps the run alive, so an unbroken per-measure chain stays
	 * suppressed end to end instead of resurfacing every other measure.
	 */
	suppressesDynamic(key: string, text: string, measureIndex: number): boolean {
		if (!SUSTAINED_DYNAMIC.test(text)) {
			return false;
		}
		const sounding = this.soundingDynamic.get(key);
		const redundant =
			sounding?.text === text &&
			measureIndex - sounding.measure <= DYNAMIC_RESTATE_GAP;
		this.soundingDynamic.set(key, { text, measure: measureIndex });
		return redundant;
	}

	/* The dynamics placed on a stave, for the hairpins that start beside them. */
	dynamicsOn(stave: Stave): readonly Rect[] {
		return this.placedDynamics.get(stave) ?? [];
	}

	/* A hairpin resolves after the words beside it were placed, so it asks which it ran
	 * into (see SpannerResolver.observeStackedWords). */
	belowWordsOn(stave: Stave): readonly Rect[] {
		return this.belowWords.get(stave) ?? [];
	}

	/* Above-stave words directions placed on `stave`, for above-stave hairpins resolved
	 * later to check overlap (see SpannerResolver.observeStackedWords). */
	aboveWordsOn(stave: Stave): readonly Rect[] {
		return this.aboveWords.get(stave) ?? [];
	}

	/* Above-stave annotations placed on `stave`, for ottava brackets resolved later to check
	 * overlap (see SpannerResolver.observeStackedOttava). */
	aboveAnnotationsOn(stave: Stave): readonly Rect[] {
		return this.aboveMarks.get(stave) ?? [];
	}

	private recordAboveMark(stave: Stave, rect: Rect): void {
		const marks = this.aboveMarks.get(stave);
		if (marks) {
			marks.push(rect);
		} else {
			this.aboveMarks.set(stave, [rect]);
		}
	}

	/*
	 * Draw the above-stave annotations queued for this measure, after the system is
	 * formatted so every anchor x is real: dynamics (and their inline qualifiers), then
	 * words, then chord symbols/diagrams, then tempo marks.
	 */
	placeColumn(column: DirectionColumn): void {
		// Dynamics sit closer to the stave than co-located text directions (character
		// directions, stage notes, expression words), so place them, and any inline
		// qualifiers sharing their direction, before general words directives.
		// Dynamics ride the same path as words: they're just typed in the music font. A
		// marking spelled out of SMuFL's dynamic letters engraves as glyphs; an
		// <other-dynamics> keeps its literal text in the words face, italic unless the
		// document says otherwise. A dynamic stays centered on its note whatever its halign:
		// exporters pair that with a default-x offset, which alone it would misplace.
		const qualified = new Map<Direction, { box: Rect; placement: Placement }>();
		// Group non-positioned words sharing a `<direction>` with a dynamic so
		// compound `<words>` + `<dynamics>` lay out inline in document order.
		// Bare `sub.`/`subito` before a dynamic keeps the Behind Bars p. 107
		// post-dynamic path via `qualified`.
		const compoundDynamicWords = new Map<Direction, WordsTask[]>();
		for (const word of column.words) {
			if (
				word.dynamicDirection &&
				!word.subitoAfterDynamic &&
				!this.followed(word.position)
			) {
				const list = compoundDynamicWords.get(word.dynamicDirection);
				if (list) {
					list.push(word);
				} else {
					compoundDynamicWords.set(word.dynamicDirection, [word]);
				}
			}
		}
		const compoundDynamicsByDir = new Map<Direction, DynamicsTask[]>();
		for (const d of column.dynamics) {
			if (d.direction && !this.followed(d.position)) {
				const list = compoundDynamicsByDir.get(d.direction);
				if (list) {
					list.push(d);
				} else {
					compoundDynamicsByDir.set(d.direction, [d]);
				}
			}
		}
		const handledCompoundDirections = new Set<Direction>();
		for (const d of column.dynamics) {
			const dir = d.direction;
			if (dir && !this.followed(d.position)) {
				const dirWords = compoundDynamicWords.get(dir);
				const dirDynamics = compoundDynamicsByDir.get(dir) ?? [d];
				if ((dirWords && dirWords.length > 0) || dirDynamics.length > 1) {
					if (handledCompoundDirections.has(dir)) {
						continue;
					}
					handledCompoundDirections.add(dir);
					const placedDyn = this.placeCompoundDynamic(
						column,
						dirDynamics,
						dirWords ?? [],
					);
					if (placedDyn && !qualified.has(dir)) {
						qualified.set(dir, placedDyn);
					}
					continue;
				}
			}
			const placement = this.sideOf(d.placement, d.position);
			const interpolated = this.interpolateAnchorX(
				d.stave,
				d.anchor,
				d.subBeat,
				true,
			);
			const anchor = interpolated ?? d.anchor;
			const placed = RecordingCanvasContext.withVoice(
				this.context,
				d.voice ?? null,
				() =>
					this.drawWords(
						d.stave,
						d.glyph ? this.dynamics.spell(d.text) : d.text,
						anchor,
						placement,
						d.glyph
							? {
									font: this.notationFont,
									size: DYNAMICS_FONT_SIZE * (d.format?.scale ?? 1),
									italic: false,
									color: d.format?.color ?? this.notationColor,
									align: 'center',
									clearsLyrics: false,
									keepsGap: true,
									subBeatAnchored: interpolated !== undefined,
									position: d.position,
									...this.decorationOf(d.format),
								}
							: {
									font: this.faceOf(d.format),
									size: WORDS_FONT_SIZE * (d.format?.scale ?? 1),
									italic: d.format?.italic ?? true,
									bold: d.format?.bold ?? false,
									color: d.format?.color ?? undefined,
									align: 'center',
									clearsLyrics: false,
									keepsGap: true,
									subBeatAnchored: interpolated !== undefined,
									position: d.position,
									...this.decorationOf(d.format),
								},
					),
			);
			const onStave = this.placedDynamics.get(d.stave);
			if (onStave) {
				onStave.push(placed);
			} else {
				this.placedDynamics.set(d.stave, [placed]);
			}
			this.recordMarking(
				'dynamic',
				d.stave,
				column.measureIndex,
				this.lastWordInk ?? placed,
				d.source ?? d.direction ?? null,
				this.lastWordGlyph,
			);
			if (placement === 'below') {
				this.reporter.dropLyricsBelow(column.systemIndex, d.stave, placed);
			} else {
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(column.systemIndex, placed.y);
			}
			if (d.direction && !qualified.has(d.direction)) {
				qualified.set(d.direction, { box: placed, placement });
			}
		}
		// Words go before the diagrams so a chord diagram draws on top of any words it
		// shares a measure with, so the fret box stays fully legible and the text yields.
		const otherWords: WordsTask[] = [];
		const tempoWords = new Map<Direction, Rect>();
		const tempoTaskDirections = new Set(
			column.tempos.flatMap((t) =>
				t.direction && !this.followed(t.position) ? [t.direction] : [],
			),
		);
		for (const word of column.words) {
			if (
				word.dynamicDirection &&
				!word.subitoAfterDynamic &&
				handledCompoundDirections.has(word.dynamicDirection)
			) {
				continue;
			}
			const dynamic =
				word.dynamicDirection && !this.followed(word.position)
					? qualified.get(word.dynamicDirection)
					: undefined;
			if (dynamic) {
				const placed = this.placeWord(column, word, dynamic);
				this.recordMarking(
					'text',
					word.stave,
					column.measureIndex,
					this.lastWordInk ?? placed,
					word.source ?? null,
					this.lastWordGlyph,
				);
			} else {
				otherWords.push(word);
			}
		}
		for (let i = 0; i < otherWords.length; i++) {
			const word = otherWords[i] as WordsTask;
			if (word.direction && !this.followed(word.position) && !word.glyph) {
				const group: WordsTask[] = [word];
				while (i + 1 < otherWords.length) {
					const next = otherWords[i + 1] as WordsTask;
					if (
						next.direction === word.direction &&
						next.stave === word.stave &&
						!this.followed(next.position) &&
						!next.glyph
					) {
						group.push(next);
						i++;
					} else {
						break;
					}
				}
				if (group.length > 1) {
					const placed = this.placeCompoundWords(column, group);
					const tempoDir = group.find((w) => w.tempoDirection)?.tempoDirection;
					if (tempoDir && tempoTaskDirections.has(tempoDir)) {
						tempoWords.set(tempoDir, placed);
					}
					continue;
				}
			}
			const placed = this.placeWord(column, word);
			if (word.tempoDirection && tempoTaskDirections.has(word.tempoDirection)) {
				tempoWords.set(word.tempoDirection, placed);
			} else {
				this.recordMarking(
					word.tempo ? 'tempo' : 'text',
					word.stave,
					column.measureIndex,
					this.lastWordInk ?? placed,
					word.source ?? null,
					this.lastWordGlyph,
				);
			}
		}
		// Symbol-style direction types (damp, eyeglasses, string mute...) are SMuFL glyphs on
		// the same path, centered on their note like a dynamic. On a grand staff with no
		// explicit placement, a harp damping sign sits between the two staves, and a downbeat
		// damping sign on a centered whole-measure rest sits just after the opening barline
		// (Behind Bars p. 364).
		for (const sym of column.symbols) {
			let anchor: StaveNote | TabNote | number | undefined = sym.anchor;
			const interpolated = this.interpolateAnchorX(
				sym.stave,
				sym.anchor,
				sym.subBeat,
				true,
			);
			if (interpolated !== undefined) {
				anchor = interpolated;
			} else if (sym.opensBar && sym.anchor?.isCenterAligned()) {
				anchor = sym.stave.getNoteStartX();
			} else if (sym.anchorEnd && sym.anchor instanceof StaveNote) {
				anchor = sym.anchor.getNoteHeadEndX();
			}
			const placed = RecordingCanvasContext.withVoice(
				this.context,
				sym.voice ?? null,
				() =>
					sym.lowerStave && sym.placement === 'below'
						? this.drawGlyphsBetween(
								sym.stave,
								sym.lowerStave,
								sym.glyph,
								anchor,
								null,
							)
						: this.drawWords(sym.stave, sym.glyph, anchor, sym.placement, {
								font: this.notationFont,
								size: DYNAMICS_FONT_SIZE,
								italic: false,
								color: sym.color ?? this.notationColor,
								align:
									typeof anchor === 'number' && interpolated === undefined
										? 'left'
										: 'center',
								flipY: sym.flipBelow && sym.placement === 'below',
							}),
			);
			if (sym.placement !== 'below') {
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(column.systemIndex, placed.y);
			}
		}
		// Harp pedal diagrams: glyphs in the notation font, centered on their note, through
		// the same clearance as a dynamic. On a grand staff with no explicit placement, center
		// the glyph ink vertically between the two staves (Behind Bars p. 356).
		for (const h of column.harpPedals) {
			const placement = this.sideOf(h.placement, h.position);
			const anchor =
				this.interpolateAnchorX(h.stave, h.anchor, h.subBeat, true) ?? h.anchor;
			const placed = RecordingCanvasContext.withVoice(
				this.context,
				h.voice ?? null,
				() =>
					h.lowerStave &&
					placement === 'below' &&
					this.followed(h.position)?.y == null
						? this.drawGlyphsBetween(
								h.stave,
								h.lowerStave,
								h.glyphs,
								anchor,
								h.position,
							)
						: this.drawWords(h.stave, h.glyphs, anchor, placement, {
								font: this.notationFont,
								size: DYNAMICS_FONT_SIZE,
								italic: false,
								color: h.color ?? this.notationColor,
								align: 'center',
								position: h.position,
							}),
			);
			if (placement !== 'below') {
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(column.systemIndex, placed.y);
			}
		}
		for (const pictogram of column.pictograms) {
			const placed = RecordingCanvasContext.withVoice(
				this.context,
				pictogram.voice ?? null,
				() => this.drawPictogram(pictogram),
			);
			if (pictogram.placement !== 'below') {
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(column.systemIndex, placed.y);
			}
		}
		for (const image of column.images ?? []) {
			const placement = this.sideOf(image.placement ?? 'above', image.position);
			const placed = RecordingCanvasContext.withVoice(
				this.context,
				image.voice ?? null,
				() => this.drawImage(image, placement),
			);
			if (placed.w > 0 && placed.h > 0 && placement !== 'below') {
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(column.systemIndex, placed.y);
			}
		}
		// Figured bass: one row per <figure> under (or over) its bound stave, top figure first.
		// Duration-spaced stacks interpolate between beats, and <extend> draws horizontal
		// continuation lines within a bar or across barlines and system breaks.
		this.placeFiguredBasses(column);
		// Diagrams sit at their lead note's x; two on notes either side of a barline can be
		// close enough to overlap (especially at a narrow width). The resolver pushes each
		// box clear of any already-placed diagram in its band (replacing the old running
		// cursor) so crowded diagrams separate instead of stacking. It also lifts each box
		// above any notes, ties, or words in its column (the diagrams pass runs after the
		// notes and words), so a high note or a word like "(as taught)" stays put and the
		// box rises over it.
		// Diagrams read left to right in chord order, so a box crowded against the page edge
		// has to leave room for the ones still to come rather than take the edge for itself.
		// Counted down as they place: `pending` is the room (boxes + gaps) owed to this
		// column's right.
		let pending = column.harmonies.filter((h) => h.frame).length;
		for (const h of column.harmonies) {
			// A <harmony> with a <frame> draws as a fret box (chord name as its title)
			// above the stave; one without draws as the plain chord-symbol text.
			const stave = h.frame ? (h.stave ?? h.staveNote.getStave()) : null;
			if (h.frame && stave) {
				pending--;
				const doc = this.followed(h.framePosition);
				const harmonyDoc = this.followed(h.position);
				const pinned = this.pins(doc ?? harmonyDoc);
				const top = this.baselineOf(
					stave,
					stave.getYForLine(0) - CHORD_DIAGRAM_GAP - CHORD_DIAGRAM_HEIGHT,
					doc,
				);
				const baseX =
					this.interpolateAnchorX(stave, h.staveNote, h.subBeat) ??
					h.staveNote.getAbsoluteX();
				const anchor = this.xOf(stave, baseX, harmonyDoc);
				// Size to the frame: one column per string, its <frame-frets> rows (4 when
				// absent), grown to hold the deepest dot/barre if the frame undercounts.
				const frets = [
					...h.frame.chord.map(([, f]) => (typeof f === 'number' ? f : 0)),
					...(h.frame.barres ?? []).map((b) => b.fret),
				];
				const natural = new Rect(
					anchor + (doc?.x ?? 0) + (doc?.dx ?? 0),
					top,
					CHORD_DIAGRAM_WIDTH,
					CHORD_DIAGRAM_HEIGHT,
				);
				const band = this.reporter.rowOf(stave);
				// Lift, THEN space, not the other way round. A diagram over a run of high
				// notes rises a long way off its default row, so the boxes already placed in
				// this system sit well above where an unlifted box would probe: pushRightOf
				// there matches nothing and two crowded diagrams print through each other.
				// Lifting first puts the box in the row its neighbours are actually in.
				//
				// Padded below its bottom so the lift-clear probe reaches a high note (or its
				// tie) poking up into the box's column; the same padding treatment a chord
				// symbol uses. The box then rises off the note instead of overlapping it; with
				// nothing in the way it keeps its default position. Banded to its own stave
				// row: without it, a lower part's diagram sees the part above's notes and
				// lyrics in the same column and climbs over the whole part, stranding the box
				// above music it doesn't label.
				const lift = (box: Rect) =>
					this.collisionResolver.liftClear(
						new Rect(
							box.x,
							box.y,
							box.w,
							CHORD_DIAGRAM_HEIGHT + CHORD_DIAGRAM_PADDING,
						),
						CHORD_DIAGRAM_GAP,
						{ kinds: TEXT_CLEAR_KINDS, band },
					);
				// Recover the real (unpadded) box; the padding only extended the probe.
				const unpad = (box: Rect) =>
					new Rect(box.x, box.y, CHORD_DIAGRAM_WIDTH, CHORD_DIAGRAM_HEIGHT);
				const lifted = unpad(lift(natural));
				// A box anchored at a note near the right edge would overrun the canvas and be
				// clipped (page overflow has no crop-growth knob like the vertical edges do), so
				// nudge it back inside the drawable region, minus the room this column's later
				// boxes are owed, so they land beside it instead of on top of it.
				//
				// Clamp BEFORE spacing, not after. Clamping last pins every crowded box to the
				// same margin, and the pull left lands the box back on the neighbour
				// pushRightOf had just cleared; spacing last keeps them in chord order, since
				// pushRightOf only ever moves a box right of what is already placed.
				const clamped = this.collisionResolver.nudgeInsideX(
					lifted,
					new Rect(
						this.scratchViewport.x,
						this.scratchViewport.y,
						this.scratchViewport.w -
							pending * (CHORD_DIAGRAM_WIDTH + CHORD_DIAGRAM_GAP),
						this.scratchViewport.h,
					),
					PAGE_MARGIN_X,
				);
				const spaced = this.collisionResolver.pushRightOf(
					clamped,
					'diagram',
					CHORD_DIAGRAM_GAP,
				);
				// Spacing moved it into a different column, which may hold taller notes than
				// the one it was lifted out of, so lift again where it actually landed.
				let placed = spaced.x === lifted.x ? lifted : unpad(lift(spaced));
				if (pinned) {
					placed = natural;
				}
				const diagram = new ChordDiagramGlyph(placed.x, placed.y, {
					...h.frame,
					title: h.text || undefined,
					width: CHORD_DIAGRAM_WIDTH,
					height: CHORD_DIAGRAM_HEIGHT,
					stringCount: h.frame.chord.length,
					fretCount: Math.max(h.frame.fretCount ?? 4, ...frets),
					showTuning: false,
					fontFamily: this.labelFont,
					// ponytail: only the ink follows the engraving color; the open-string bgColor
					// stays white. Thread backgroundColor through if a dark theme needs it too.
					color: this.notationColor,
				});
				// Register the whole drawn extent (title included), not just the board: a later
				// box stacking above this one must clear the title, or its board prints
				// through the "C" it stacked over.
				this.collisionResolver.add({
					rect: new Rect(
						placed.x,
						diagram.top,
						placed.w,
						placed.bottom - diagram.top,
					),
					kind: 'diagram',
					band: this.reporter.rowOf(stave),
				});
				diagram.draw(this.context);
				this.reporter.growPageTop(diagram.top);
				// Report the box (title included) so pass two opens the gap to the stave above
				// wide enough to hold it. Without this a lower part's diagram has nowhere to go
				// and lands on the part above's lyrics.
				this.reporter.recordAnnotationSpill(
					stave,
					new Rect(
						placed.x,
						diagram.top,
						placed.w,
						placed.bottom - diagram.top,
					),
				);
				// Unlike words/chord symbols, a chord diagram is NOT folded into the measure
				// box (no growDecorationTop): the diagram is a tall floating fret box, and a
				// playback cursor bar stretching all the way up to it reads as disconnected.
				// The bar should span only the stave region, as if the diagram weren't there.
				// The diagram is still kept on-canvas (pageTop) and reserved against the system
				// above (systemHighestTop); it just doesn't lift the cursor/measure box.
				// The diagram rises above the stave, so it also counts toward this system's
				// upward overflow; otherwise no systemSpacing is reserved for it and a
				// diagram on a stacked system collides with the system above.
				this.spill.growHighestTop(column.systemIndex, diagram.top);
				// Emit the placed box for the element index (the whole drawn extent, title
				// included), still in scratch space, which the caller shifts with the crop.
				const diagramRect = new Rect(
					placed.x,
					diagram.top,
					placed.w,
					placed.bottom - diagram.top,
				);
				this.geometry.addChordDiagram({
					rect: diagramRect,
					harmonySource: h.source,
					measureIndex: column.measureIndex,
					frame: h.frame,
					title: h.text || null,
				});
				if ((h.frame.barres?.length ?? 0) > 0) {
					const diagramStave = h.stave ?? h.staveNote.getStave();
					if (diagramStave) {
						this.recordMarking(
							'barre',
							diagramStave,
							column.measureIndex,
							diagramRect,
							h.source,
						);
					}
				}
			} else {
				const placement = this.sideOf(h.placement, h.position);
				const placed = this.drawHarmony(
					h.staveNote,
					h.symbol,
					placement,
					h.position,
					h.stave,
					h.subBeat,
					h.color,
					h.format,
				);
				if (placed) {
					const harmonyStave = h.stave ?? h.staveNote.getStave();
					if (harmonyStave) {
						this.recordMarking(
							'chord',
							harmonyStave,
							column.measureIndex,
							placed,
							h.source,
						);
					}
					// A below-stave analysis grows the crop downward instead (drawHarmony
					// reports the drop), like below words.
					if (placement !== 'below') {
						this.reporter.growPageTop(placed.y);
						this.spill.growDecorationTop(column.systemIndex, placed.y);
					}
				}
			}
		}
		// The tempo mark goes last so it stacks on top of anything else above the stave. A
		// chord symbol and a metronome mark in the same measure both anchor at the first
		// note, so they land in the same spot; engraving convention (and MuseScore) puts the
		// symbol nearest the staff and the tempo above it, which is what drawing last gives.
		for (const t of column.tempos) {
			const afterWord =
				t.direction && !this.followed(t.position)
					? tempoWords.get(t.direction)
					: undefined;
			const placed = this.drawTempo(t.stave, t, {
				afterWord,
				isSystemStart: column.isSystemStart,
			});
			this.recordMarking(
				'tempo',
				t.stave,
				column.measureIndex,
				afterWord ? placed.union(afterWord) : placed,
				t.source ?? t.direction ?? null,
			);
			this.reporter.growPageTop(placed.y);
			this.spill.growDecorationTop(column.systemIndex, placed.y);
		}
		for (const { stave, fret } of column.capos) {
			const placed = this.drawWords(
				stave,
				`Capo ${fret}`,
				stave.getX(),
				'above',
				{ font: this.labelFont, size: WORDS_FONT_SIZE, italic: false },
			);
			this.reporter.growPageTop(placed.y);
			this.spill.growDecorationTop(column.systemIndex, placed.y);
		}
		// A rehearsal mark belongs to the measure, not to one part: every part carries the
		// same one, so it's read from the first part (like the barline decorations) and
		// printed once, over the column's top stave. It goes last of all: engraving puts the
		// section header at the very top of the above-stave stack, clear of tempo and chords.
		const topStave = column.topStave;
		const measure = column.measure;
		// Segno/coda: measure-level landmarks like a rehearsal mark, so they're read from the
		// first part and printed once over the column's top stave, centered horizontally over
		// their barline (opening by default for directions; left, right, or middle for barline
		// marks; Behind Bars p. 240). Drawn before the rehearsal marks so a mark in the same
		// measure stacks above rather than over them.
		if (topStave && measure) {
			for (const nav of this.reader.navigationsOf(measure)) {
				const navAnchor = nav.lead ? column.resolveNote?.(nav.lead) : undefined;
				let x: number;
				if (navAnchor) {
					const subBeat = nav.subBeat
						? {
								nextAnchor: nav.subBeat.nextLead
									? column.resolveNote?.(nav.subBeat.nextLead)
									: undefined,
								fraction: nav.subBeat.fraction,
							}
						: undefined;
					x =
						this.interpolateAnchorX(topStave, navAnchor, subBeat, true) ??
						(navAnchor instanceof StaveNote
							? (navAnchor.getNoteHeadBeginX() + navAnchor.getNoteHeadEndX()) /
								2
							: navAnchor.getAbsoluteX());
				} else {
					x = this.barlineX(
						topStave,
						nav.location ?? 'left',
						nav.source,
						column.midBarlineX,
					);
				}
				const placed = this.drawWords(
					topStave,
					NAVIGATION_GLYPHS[nav.kind],
					x,
					'above',
					{
						font: this.notationFont,
						size: NAVIGATION_FONT_SIZE,
						italic: false,
						color: nav.color ?? this.notationColor,
						align: 'center',
						sideGap: NAVIGATION_TEXT_GAP,
						position: nav.position,
					},
				);
				this.recordMarking(
					nav.kind,
					topStave,
					column.measureIndex,
					this.lastWordInk ?? placed,
					nav.element ?? nav.source ?? null,
					this.lastWordGlyph,
				);
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(column.systemIndex, placed.y);
			}
		}
		// "Nx" over a repeat played more than twice: like the rehearsal mark it belongs to the
		// measure rather than to a part, so it prints once over the column's top stave.
		// Right-aligned on the closing barline, which is the sign it qualifies.
		const timesLabel = column.repeatTimesLabel;
		if (topStave && timesLabel) {
			const placed = this.drawWords(
				topStave,
				timesLabel,
				topStave.getX() + topStave.getWidth(),
				'above',
				{
					font: this.labelFont,
					size: WORDS_FONT_SIZE,
					italic: false,
					align: 'right',
				},
			);
			this.reporter.growPageTop(placed.y);
			this.spill.growDecorationTop(column.systemIndex, placed.y);
		}
		for (const f of column.fermatas) {
			this.drawBarlineFermata(
				f,
				column.measureIndex,
				column.systemIndex,
				column.midBarlineX,
			);
		}
		for (const w of column.wavyLines ?? []) {
			this.drawBarlineWavyLine(w, column.systemIndex, column.midBarlineX);
		}
		if (topStave && measure) {
			const rehearsals = this.reader.rehearsalsOf(measure);
			for (let i = 0; i < rehearsals.length; i++) {
				const first = rehearsals[i];
				if (!first) {
					continue;
				}
				const group = [first];
				if (first.direction && !this.followed(first.position)) {
					while (i + 1 < rehearsals.length) {
						const next = rehearsals[i + 1];
						if (
							next &&
							next.direction === first.direction &&
							!this.followed(next.position)
						) {
							group.push(next);
							i++;
						} else {
							break;
						}
					}
				}
				const anchor = first.lead
					? column.resolveNote?.(first.lead)
					: undefined;
				let anchorX: number | undefined;
				if (anchor) {
					const target = first.subBeat
						? {
								nextAnchor: first.subBeat.nextLead
									? column.resolveNote?.(first.subBeat.nextLead)
									: undefined,
								fraction: first.subBeat.fraction,
							}
						: undefined;
					anchorX =
						this.interpolateAnchorX(topStave, anchor, target) ??
						anchor.getAbsoluteX();
				}
				const placed =
					group.length > 1
						? this.drawCompoundRehearsal(topStave, group, { anchorX })
						: this.drawRehearsal(topStave, first.text, {
								format: first.format,
								position: first.position,
								anchorX,
							});
				if (placed) {
					this.recordMarking(
						'rehearsal',
						topStave,
						column.measureIndex,
						placed,
						first.direction ?? null,
					);
					this.reporter.growPageTop(placed.y);
					this.spill.growDecorationTop(column.systemIndex, placed.y);
				}
			}
		}
	}

	/* Horizontal anchor for a mark attached to a left, right, or middle barline. */
	private barlineX(
		stave: Stave,
		location: 'left' | 'right' | 'middle',
		source: MBarline | undefined,
		midBarlineX: ReadonlyMap<MBarline, number> | undefined,
	): number {
		if (location === 'right') {
			return stave.getX() + stave.getWidth();
		}
		if (location === 'middle') {
			return (source ? midBarlineX?.get(source) : undefined) ?? stave.getX();
		}
		return stave.getX();
	}

	/*
	 * A `<barline><fermata>`: the shape's SMuFL glyph centered on the barline it holds,
	 * standing above the part's top stave, or hanging below its bottom one when inverted.
	 * Typed in the notation font like a segno, so it clears notes and text the same way.
	 */
	private drawBarlineFermata(
		f: BarlineFermataTask,
		measureIndex: number,
		systemIndex: number,
		midBarlineX: ReadonlyMap<MBarline, number> | undefined,
	): void {
		this.context.openGroup('vexml-fermata');
		try {
			const faces = FERMATA_GLYPHS[f.shape] ?? NORMAL_FERMATA_GLYPHS;
			const x = this.barlineX(f.stave, f.location, f.source, midBarlineX);
			const placed = this.drawWords(
				f.stave,
				faces[f.inverted ? 1 : 0],
				x,
				f.inverted ? 'below' : 'above',
				{
					font: this.notationFont,
					size: BARLINE_FERMATA_FONT_SIZE,
					italic: false,
					color: f.color ?? this.notationColor,
					align: 'center',
					inkHeight: BARLINE_FERMATA_INK_HEIGHT,
					hangs: f.inverted,
				},
			);
			this.recordMarking(
				'fermata',
				f.stave,
				measureIndex,
				this.lastWordInk ?? placed,
				f.fermata ?? f.source ?? null,
				this.lastWordGlyph,
			);
			if (!f.inverted) {
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(systemIndex, placed.y);
			}
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * A `<barline><wavy-line>`: a short trill/vibrato continuation drawn in SMuFL wiggle
	 * glyphs centered on the barline, above the part's top stave or below its bottom stave.
	 */
	private drawBarlineWavyLine(
		w: BarlineWavyLineTask,
		systemIndex: number,
		midBarlineX: ReadonlyMap<MBarline, number> | undefined,
	): void {
		this.context.openGroup('vexml-wavy-line');
		try {
			const x = this.barlineX(w.stave, w.location, w.source, midBarlineX);
			const placed = this.drawWords(
				w.stave,
				w.glyph.repeat(BARLINE_WAVY_LINE_SEGMENTS),
				x,
				w.placement,
				{
					font: this.notationFont,
					size: NAVIGATION_FONT_SIZE,
					italic: false,
					color: w.color ?? this.notationColor,
					align: 'center',
					position: w.position,
				},
			);
			if (w.placement === 'above') {
				this.reporter.growPageTop(placed.y);
				this.spill.growDecorationTop(systemIndex, placed.y);
			}
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * Draw a rehearsal mark (a section header like "A" or "Chorus") above the stave, anchored
	 * at the measure's left edge: a player reading "from B" looks for the barline, not a
	 * note. Boxed bold text unless its `format` asks for another enclosure, weight or
	 * alignment on that edge. The collision resolver lifts it clear of anything already in
	 * its column. Returns the y the box reaches up to so the caller can grow the page crop.
	 */
	private drawRehearsal(
		stave: Stave,
		text: string,
		opts: RehearsalOptions = {},
	): Rect {
		const { format, position } = opts;
		this.context.openGroup('vexml-rehearsal');
		try {
			const size = REHEARSAL_FONT_SIZE * (format?.scale ?? 1);
			this.context.save();
			const font = {
				family: this.faceOf(format),
				size,
				weight: (format?.bold ?? true) ? 'bold' : 'normal',
				fontStyle: format?.italic ? 'italic' : 'normal',
			};
			this.context.setFont(font.family, font.size, font.weight, font.fontStyle);
			this.context.setFillStyle(format?.color ?? this.textColor);
			this.context.setStrokeStyle(format?.color ?? this.textColor);
			const enclosure = format?.enclosure ?? 'rectangle';
			const formatted = new FormattedText(this.context, text, {
				font,
				textHeight: size,
				underline: format?.underline,
				overline: format?.overline,
				lineThrough: format?.lineThrough,
				letterSpacing: format?.letterSpacing,
				lineHeight: format?.lineHeight,
				dir: format?.dir,
				rotation: format?.rotation,
				enclosure: enclosure === 'none' ? undefined : enclosure,
				padding: REHEARSAL_PADDING,
				enclosureWidth: this.enclosureWidth,
			});
			// The document's default-y is the text's baseline; the box reaches its padding under it.
			const doc = this.followed(position);
			const x =
				this.xOf(stave, opts.anchorX ?? stave.getX(), doc) -
				alignOffsetOf(format?.align, formatted.w);
			let bottom =
				doc?.y === null || doc?.y === undefined
					? stave.getYForLine(0) - REHEARSAL_Y_OFFSET - (doc?.dy ?? 0)
					: this.baselineOf(stave, 0, doc) +
						(enclosure === 'none' ? 0 : REHEARSAL_PADDING);
			// Behind Bars p. 520: rehearsal marks sit above tempo indications (and other
			// above-stave marks) in the same measure even when those sit right of the opening
			// clef/time signature and do not overlap the barline column horizontally.
			if (doc?.y === null || doc?.y === undefined) {
				for (const mark of this.aboveMarks.get(stave) ?? []) {
					bottom = Math.min(bottom, mark.y - REHEARSAL_NOTE_CLEARANCE);
				}
			}
			const top =
				doc?.y != null && format?.valign
					? formatted.topAt(this.baselineOf(stave, 0, doc), format.valign)
					: bottom - formatted.h;
			const natural = new Rect(x, top, formatted.w, formatted.h);
			const band = this.reporter.rowOf(stave);
			const placed = this.collisionResolver.nudgeInsideX(
				this.pins(doc)
					? natural
					: this.collisionResolver.liftClear(
							natural,
							REHEARSAL_NOTE_CLEARANCE,
							{
								kinds: TEXT_CLEAR_KINDS,
								band,
							},
						),
				this.scratchViewport,
				PAGE_MARGIN_X,
			);
			this.reporter.recordAnnotationSpill(stave, placed);
			formatted.draw(placed);
			this.context.restore();
			this.collisionResolver.add({ rect: placed, kind: 'annotation', band });
			this.recordAboveMark(stave, placed);
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	/**
	 * Draw a compound rehearsal mark (multiple `<rehearsal>` elements in one `<direction>`,
	 * e.g. `12` upright + `bis` italic) inline left-to-right on one baseline inside a single
	 * shared enclosure box.
	 */
	private drawCompoundRehearsal(
		stave: Stave,
		runs: ReadonlyArray<{ text: string; format: TextFormat }>,
		opts: CompoundRehearsalOptions = {},
	): Rect | null {
		const first = runs[0];
		if (!first) {
			return null;
		}
		this.context.openGroup('vexml-rehearsal');
		try {
			this.context.save();
			const enclosureName = first.format.enclosure ?? 'rectangle';
			const enclosure =
				enclosureName === 'none'
					? null
					: new TextEnclosure(enclosureName, REHEARSAL_PADDING);
			const measured = runs.map((run) => {
				const size = REHEARSAL_FONT_SIZE * (run.format.scale ?? 1);
				const font = {
					family: this.faceOf(run.format),
					size,
					weight: (run.format.bold ?? true) ? 'bold' : 'normal',
					fontStyle: run.format.italic ? 'italic' : 'normal',
				};
				this.context.setFont(
					font.family,
					font.size,
					font.weight,
					font.fontStyle,
				);
				const formatted = new FormattedText(this.context, run.text, {
					font,
					textHeight: size,
					underline: run.format.underline,
					overline: run.format.overline,
					lineThrough: run.format.lineThrough,
					letterSpacing: run.format.letterSpacing,
					lineHeight: run.format.lineHeight,
					dir: run.format.dir,
				});
				return {
					run,
					font,
					size,
					formatted,
					offsetX: 0,
				};
			});
			let cursorX = 0;
			for (const item of measured) {
				item.offsetX = cursorX;
				cursorX += item.formatted.w;
			}
			// Keep italic or glyph overhangs inside the shared enclosure.
			let inkLeft = 0;
			let trailingOverhang = 0;
			const head = measured[0];
			const tail = measured[measured.length - 1];
			if (enclosure && head && tail) {
				const headInk = new Element()
					.setFont(
						head.font.family,
						head.font.size,
						head.font.weight,
						head.font.fontStyle,
					)
					.setText(head.run.text)
					.getTextMetrics();
				inkLeft = Math.max(headInk.actualBoundingBoxLeft, 0);
				const tailInk = new Element()
					.setFont(
						tail.font.family,
						tail.font.size,
						tail.font.weight,
						tail.font.fontStyle,
					)
					.setText(tail.run.text)
					.getTextMetrics();
				trailingOverhang = Math.max(
					0,
					tailInk.actualBoundingBoxRight - tail.formatted.w,
				);
			}
			const textW = inkLeft + cursorX + trailingOverhang;
			const maxSize = Math.max(...measured.map((m) => m.size));
			const innerH = Math.max(...measured.map((m) => m.formatted.h));
			const boxSize = enclosure
				? enclosure.size(textW, innerH)
				: { w: textW, h: innerH };
			const x =
				(opts.anchorX ?? stave.getX()) -
				alignOffsetOf(first.format.align, boxSize.w);
			let bottom = stave.getYForLine(0) - REHEARSAL_Y_OFFSET;
			for (const mark of this.aboveMarks.get(stave) ?? []) {
				bottom = Math.min(bottom, mark.y - REHEARSAL_NOTE_CLEARANCE);
			}
			const natural = new Rect(x, bottom - boxSize.h, boxSize.w, boxSize.h);
			const band = this.reporter.rowOf(stave);
			const placed = this.collisionResolver.nudgeInsideX(
				this.collisionResolver.liftClear(natural, REHEARSAL_NOTE_CLEARANCE, {
					kinds: TEXT_CLEAR_KINDS,
					band,
				}),
				this.scratchViewport,
				PAGE_MARGIN_X,
			);
			this.reporter.recordAnnotationSpill(stave, placed);
			if (enclosure) {
				this.context.setStrokeStyle(first.format.color ?? this.textColor);
				this.context.setLineWidth(this.enclosureWidth ?? 1);
				enclosure.draw(this.context, placed);
			}
			const inner = enclosure
				? enclosure.textBox(placed, textW, innerH)
				: placed;
			const baselineY = inner.y + maxSize * (enclosure ? ENCLOSED_BASELINE : 1);
			for (const item of measured) {
				const color = item.run.format.color ?? this.textColor;
				this.context.setFont(
					item.font.family,
					item.font.size,
					item.font.weight,
					item.font.fontStyle,
				);
				this.context.setFillStyle(color);
				this.context.setStrokeStyle(color);
				const top = item.formatted.topAt(baselineY, 'baseline');
				item.formatted.draw(
					new Rect(
						inner.x + inkLeft + item.offsetX,
						top,
						item.formatted.w,
						item.formatted.h,
					),
				);
			}
			this.context.restore();
			this.collisionResolver.add({ rect: placed, kind: 'annotation', band });
			this.recordAboveMark(stave, placed);
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * Measure a metronome mark in canvas pixels: StaveTempo lays the beat-unit glyph, "=", and
	 * the bpm or second unit out on one baseline with 3px gaps, all shrunk by TEMPO_SCALE.
	 * Measured with the same vexflow Elements (and Metrics font info) StaveTempo draws with, so
	 * the box matches the drawn glyphs, ink ascent AND descent, because the beat-unit glyph's
	 * origin is its notehead center, so half of it hangs below the baseline. For a standalone
	 * tempo equation (unit = unit or note-group = note-group), also returns the center of "="
	 * from the mark's left edge so mid-system equations can center "=" over the barline.
	 */
	private measureTempo(task: TempoTask): {
		width: number;
		ascent: number;
		descent: number;
		markWidth: number;
		equalsCenter: number | null;
	} {
		const tempo = task.tempo;
		// \uECA5 is SMuFL metNoteQuarterUp; vexflow's Glyphs enum isn't re-exported.
		const glyph = new Element('StaveTempo.glyph').setText('\uECA5');
		// \uECB7 is metAugmentationDot, the dot StaveTempo trails a dotted beat unit with.
		const dot = new Element('StaveTempo.glyph').setText('\uECB7');
		const text = new Element('StaveTempo');
		const ink = glyph.getTextMetrics();
		let w = 0;
		let ascent = ink.actualBoundingBoxAscent;
		let descent = ink.actualBoundingBoxDescent;
		let equalsCenter: number | null = null;
		if (tempo) {
			// Walk the same pieces StaveTempo.draw lays down, each advancing by its own width
			// plus a 3px gap: an opening paren, the beat unit and its dots, "=", then either a
			// second dotted unit (the metric-modulation form) or the bpm, then a closing paren.
			const advance = (el: Element) => el.getWidth() + 3;
			w += tempo.parenthesis ? advance(text.setText('(')) : 0;
			w +=
				advance(glyph.setText(metronomeNoteGlyph(tempo.duration))) +
				(tempo.dots ?? 0) * advance(dot);
			const equalsLeft = w;
			const equalsWidth = text.setText('=').getWidth();
			w += equalsWidth + 3;
			if (tempo.duration2) {
				if (task.modulations.length === 0) {
					equalsCenter = equalsLeft + equalsWidth / 2;
				}
				w +=
					advance(glyph.setText(metronomeNoteGlyph(tempo.duration2))) +
					(tempo.dots2 ?? 0) * advance(dot);
			} else {
				w += advance(text.setText(String(tempo.bpm)));
			}
			if (tempo.parenthesis) {
				w += text.setText(')').getWidth();
			}
		}
		// How far the bpm mark alone reaches, which is where the note-group mark starts.
		const markWidth = w;
		// Each note-group mark follows the one before along the same baseline, so the box is the
		// union of them: widths add, and a tuplet bracket reaches higher than a beat unit.
		const scale = TEMPO_SCALE * (task.format?.scale ?? 1);
		for (const [i, modulation] of task.modulations.entries()) {
			const group = new MetronomeGlyph(
				modulation,
				this.documentFonts && modulation.format?.family
					? this.faceOf(modulation.format)
					: undefined,
			);
			if (!tempo && task.modulations.length === 1 && modulation.rate === null) {
				equalsCenter = group.equalsCenter;
			}
			w += (tempo || i > 0 ? TEMPO_MARK_GAP : 0) + group.width;
			ascent = Math.max(ascent, group.ascent);
			descent = Math.max(descent, group.descent);
		}
		return {
			width: w * scale,
			ascent: ascent * scale,
			descent: descent * scale,
			markWidth: markWidth + (tempo ? TEMPO_MARK_GAP : 0),
			equalsCenter: equalsCenter !== null ? equalsCenter * scale : null,
		};
	}

	/*
	 * Draw a metronome mark ("<note> = bpm") above the stave, anchored just right of the
	 * clef/key/time (StaveTempo's own placement, over the first note). It normally sits one
	 * text line above the staff; the collision resolver lifts it clear of anything already in
	 * its column (a high note reaching up into that band, or a chord symbol/word placed
	 * earlier in this pass), and the layout reserves the matching top headroom. Returns the y
	 * the mark reaches up to so the caller can grow the page crop above it. Drawn after the
	 * notes are formatted so the anchor x and the note extents are real.
	 */
	private drawTempo(
		stave: Stave,
		task: TempoTask,
		opts: DrawTempoOptions = {},
	): Rect {
		const { afterWord, isSystemStart = false } = opts;
		this.context.openGroup('vexml-tempo');
		try {
			// The mark stands on vexflow's top text line, on the document's baseline, or on the
			// baseline of a preceding tempo word in the same <direction>.
			const doc = this.followed(task.position);
			const baseY = afterWord
				? afterWord.bottom
				: this.baselineOf(stave, stave.getYForTopText(1), doc);
			// vexflow's StaveTempo.draw reads stave.getModifierXShift(position), which uses the
			// position enum as an index into the stave's modifier array. ABOVE (the default, 3)
			// indexes modifiers[3], which is undefined (and throws) on a system-start stave that
			// re-states a clef but no time signature (begin barline + clef + end barline = 3
			// modifiers). CENTER (0) points at the always-present begin barline instead, yielding
			// the same start-of-notes x offset without the out-of-bounds read.
			const position = 0;
			const shiftX = stave.getModifierXShift(position);
			// StaveTempo's font sizes come from vexflow Metrics, which isn't reachable to override,
			// so shrink the whole mark with a context scale. Scaling multiplies every coordinate by
			// TEMPO_SCALE, which would also drag the mark up and left; pre-divide the x/y inputs so it
			// lands back on its original anchor. Internally StaveTempo draws at (this.x + shiftX + 10,
			// the stave's top-text y + this.yShift); solving s·(passed) = target gives the
			// compensated inputs below.
			const metrics = this.measureTempo(task);
			let targetX: number;
			if (afterWord) {
				targetX = afterWord.right + TEMPO_WORD_METRONOME_GAP;
			} else if (task.anchor) {
				const anchorX =
					this.interpolateAnchorX(stave, task.anchor, task.subBeat) ??
					task.anchor.getAbsoluteX();
				targetX = this.xOf(stave, anchorX, doc);
			} else if (
				!isSystemStart &&
				!task.justify &&
				metrics.equalsCenter !== null
			) {
				// Behind Bars p. 185: centre the "=" of a mid-system tempo equation over the
				// barline so each note-value stands above the bar of its own tempo.
				targetX = this.xOf(stave, stave.getX() - metrics.equalsCenter, doc);
			} else {
				// Align a bar-opening metronome mark with a coinciding time signature's left edge,
				// or with a system-opening forward repeat sign; without either, fall back to
				// StaveTempo's default over the first note.
				const anchorX =
					this.openingTempoAnchorX(stave, isSystemStart) ??
					stave.getX() + shiftX + 10;
				// `justify` aligns the mark within the measure: left sits it on the anchor, right ends
				// it at the stave's right edge, center splits the space between. Never left of the anchor.
				const free =
					stave.getX() + stave.getWidth() - 10 - anchorX - metrics.width;
				targetX = this.xOf(
					stave,
					anchorX + Math.max(0, alignOffsetOf(task.justify, free)),
					doc,
				);
			}
			const band = this.reporter.rowOf(stave);
			const natural = new Rect(
				targetX,
				baseY - metrics.ascent,
				metrics.width,
				metrics.ascent + metrics.descent,
			);
			const placed = this.pins(doc)
				? natural
				: this.collisionResolver.liftClear(natural, TEMPO_NOTE_CLEARANCE, {
						kinds: UNDER_VOLTA_CLEAR_KINDS,
						band,
					});
			// liftClear only translates, so the box's rise is the mark's y-shift.
			const shiftY = placed.y - natural.y;
			this.reporter.recordAnnotationSpill(stave, placed);
			const scale = TEMPO_SCALE * (task.format?.scale ?? 1);
			this.context.save();
			if (task.format?.color) {
				this.context.setFillStyle(task.format.color);
				this.context.setStrokeStyle(task.format.color);
			}
			this.context.scale(scale, scale);
			// Everything below is drawn in the scaled space, so its coordinates are pre-divided too.
			let cursor = targetX / scale;
			const tempo = task.tempo;
			if (tempo) {
				const staveTempo = new StaveTempo(
					{
						duration: tempo.duration,
						dots: tempo.dots,
						bpm: tempo.bpm,
						// StaveTempo prints the bpm only when there is no second unit, so the
						// metric-modulation form drops the number on its own.
						duration2: tempo.duration2 ?? undefined,
						dots2: tempo.dots2,
						parenthesis: tempo.parenthesis,
					},
					cursor - shiftX - 10,
					(baseY + shiftY) / scale - stave.getYForTopText(1),
				);
				if (tempo.format) {
					const tf = tempo.format;
					const info = staveTempo.fontInfo;
					staveTempo.setFont(
						this.documentFonts && tf.family ? this.faceOf(tf) : info.family,
						info.size,
						tf.bold ? 'bold' : info.weight,
						tf.italic ? 'italic' : info.style,
					);
				}
				staveTempo
					.setStave(stave)
					.setPosition(position)
					.setContext(this.context)
					.draw();
				cursor += metrics.markWidth;
			}
			for (const modulation of task.modulations) {
				const group = new MetronomeGlyph(
					modulation,
					this.documentFonts && modulation.format?.family
						? this.faceOf(modulation.format)
						: undefined,
				);
				group.draw(this.context, cursor, (baseY + shiftY) / scale);
				cursor += group.width + TEMPO_MARK_GAP;
			}
			this.context.restore();
			this.collisionResolver.add({ rect: placed, kind: 'tempo', band });
			this.recordAboveMark(stave, placed);
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * Measure, and with `draw` also fill, one run of chord-symbol text left-aligned at x on
	 * baseline y, returning its kerned advance. The ♯/♭/♮ glyphs carry wide side-bearings in
	 * the text font, so a single fillText of "B♭" reads as "B ♭": go char by char, drawing
	 * each accidental a touch smaller and pulling it in on both sides so it sits tight against
	 * its root letter. A smaller run (the stacked degrees) scales the kern to match.
	 */
	private harmonyRun(
		text: string,
		x: number,
		y: number,
		size: number,
		draw: boolean,
		format?: TextFormat,
	): number {
		const face = this.faceOf(format);
		const weight = format?.bold ? 'bold' : 'normal';
		const fontStyle = format?.italic ? 'italic' : 'normal';
		const scale = size / HARMONY_FONT_SIZE;
		const kern = HARMONY_ACCIDENTAL_KERN * scale;
		const accidentalSize = HARMONY_ACCIDENTAL_FONT_SIZE * scale;
		let cursor = x;
		for (const ch of text) {
			const accidental = HARMONY_ACCIDENTALS.has(ch);
			this.context.setFont(
				face,
				accidental ? accidentalSize : size,
				weight,
				fontStyle,
			);
			if (accidental) {
				cursor -= kern;
			}
			if (draw) {
				this.context.fillText(ch, cursor, y);
			}
			cursor += this.context.measureText(ch).width - (accidental ? kern : 0);
		}
		return cursor - x;
	}

	/*
	 * Lay out a chord symbol from x on baseline y: the head, then the stacked degrees as one
	 * column (bottom row on the baseline, each next row a HARMONY_STACK_LINE higher, or with
	 * `hang` the whole column hung from the head's top), then the tail after the column's
	 * widest row. Returns its width, how far it rises above the baseline and how far a hung
	 * column reaches below it, the extent the collision box needs; with `draw` it also fills
	 * the glyphs.
	 */
	private harmonyLayout(
		symbol: HarmonySymbol,
		x: number,
		y: number,
		draw: boolean,
		format?: TextFormat,
	): { width: number; height: number; depth: number } {
		if (symbol.polychord && symbol.polychord.length > 1) {
			const barGap = 4 * (format?.scale ?? 1);
			const parts = symbol.polychord.map((sub) =>
				this.harmonyLayout(sub, 0, 0, false, format),
			);
			const maxW = Math.max(...parts.map((p) => p.width));
			// Stack bottom-up so the lowest chord rests on baseline `y` and upper chords sit
			// above separated by a horizontal polychord bar.
			let curBase = y;
			let totalHeight = 0;
			let totalDepth = 0;
			for (let i = parts.length - 1; i >= 0; i--) {
				const part = parts[i] as {
					width: number;
					height: number;
					depth: number;
				};
				const sub = symbol.polychord[i] as HarmonySymbol;
				const subX = x + (maxW - part.width) / 2;
				if (i === parts.length - 1) {
					totalDepth = part.depth;
				}
				if (draw) {
					this.harmonyLayout(sub, subX, curBase, true, format);
				}
				const topY = curBase - part.height;
				totalHeight = Math.max(totalHeight, y - topY);
				if (i > 0) {
					const barY = topY - barGap / 2;
					if (draw) {
						this.context.beginPath();
						this.context.setLineWidth(1);
						this.context.moveTo(x, barY);
						this.context.lineTo(x + maxW, barY);
						this.context.stroke();
					}
					const above = parts[i - 1] as {
						width: number;
						height: number;
						depth: number;
					};
					curBase = barY - barGap / 2 - above.depth;
				}
			}
			return { width: maxW, height: totalHeight, depth: totalDepth };
		}
		const fontScale = format?.scale ?? 1;
		const fontSize = HARMONY_FONT_SIZE * fontScale;
		const stackFontSize = HARMONY_STACK_FONT_SIZE * fontScale;
		const stackLine = HARMONY_STACK_LINE * fontScale;
		const stackHeight =
			symbol.stack.length === 0
				? 0
				: (symbol.stack.length - 1) * stackLine + stackFontSize;
		const stackBase = symbol.hang ? y - fontSize + stackHeight : y;
		let cursor = x;
		let extraHeight = 0;
		let extraDepth = 0;
		if (symbol.kindPart) {
			const kp = symbol.kindPart;
			cursor += this.harmonyRun(kp.root, cursor, y, fontSize, draw, format);
			const kindSize =
				kp.valign && kp.valign !== 'baseline' ? fontSize * 0.78 : fontSize;
			let kindY = y;
			if (kp.valign === 'top') {
				kindY = y - fontSize * 0.34;
			} else if (kp.valign === 'middle') {
				kindY = y - fontSize * 0.16;
			} else if (kp.valign === 'bottom') {
				kindY = y + fontSize * 0.16;
			}
			const kindW = this.harmonyRun(
				kp.kind,
				cursor,
				kindY,
				kindSize,
				false,
				format,
			);
			let kindOffset = 0;
			if (kp.halign === 'center') {
				kindOffset = 1;
			} else if (kp.halign === 'right') {
				kindOffset = 2;
			}
			if (draw) {
				this.harmonyRun(
					kp.kind,
					cursor + kindOffset,
					kindY,
					kindSize,
					true,
					format,
				);
			}
			cursor += kindW + kindOffset;
			if (kp.valign === 'top') {
				extraHeight = Math.max(
					extraHeight,
					fontSize * 0.34 + kindSize - fontSize,
				);
			} else if (kp.valign === 'bottom') {
				extraDepth = Math.max(extraDepth, fontSize * 0.16);
			}
			if (kp.rest) {
				cursor += this.harmonyRun(kp.rest, cursor, y, fontSize, draw, format);
			}
		} else {
			cursor += this.harmonyRun(symbol.head, x, y, fontSize, draw, format);
		}
		let column = 0;
		symbol.stack.forEach((row, i) => {
			column = Math.max(
				column,
				this.harmonyRun(
					row,
					cursor,
					stackBase - i * stackLine,
					stackFontSize,
					draw,
					format,
				),
			);
		});
		cursor += column;
		cursor += this.harmonyRun(symbol.tail, cursor, y, fontSize, draw, format);
		return {
			width: cursor - x,
			height: Math.max(fontSize + extraHeight, y - stackBase + stackHeight),
			depth: Math.max(extraDepth, stackBase - y),
		};
	}

	/*
	 * Draw a chord symbol (from a <harmony>) above its note's stave, left-anchored at the note's
	 * x: the laid-out position of the note the harmony applies to. The collision resolver lifts
	 * it clear of any notehead, high tie, or already-placed annotation it would land on (all
	 * registered as obstacles); it sits at a fixed gap above the top staff line when nothing is in
	 * the way. Returns the y the text reaches up to so the caller can grow the page crop above it.
	 * Drawn after the notes are formatted so getAbsoluteX is real.
	 *
	 * placement="below" (a Roman numeral analysis by default) is the mirror image: it hangs
	 * at the words gap under the bottom staff line and drops clear of the low notes, lyrics
	 * and below-stave marks in its column, reporting the drop for the crop.
	 */
	private drawHarmony(
		staveNote: StaveNote | TabNote,
		symbol: HarmonySymbol,
		placement: Placement,
		position?: DocumentPosition | null,
		targetStave?: Stave,
		subBeat?: SubBeatTarget,
		color?: string | null,
		format?: TextFormat,
	): Rect | null {
		this.context.openGroup('vexml-harmony');
		try {
			const stave = targetStave ?? staveNote.getStave();
			if (!stave) {
				return null;
			}
			const below = placement === 'below';
			// The document's position, when followed: its default-y is the symbol's baseline.
			const doc = this.followed(position);
			const baseX =
				this.interpolateAnchorX(stave, staveNote, subBeat) ??
				staveNote.getAbsoluteX();
			const x = this.xOf(stave, baseX, doc);
			this.context.save();
			this.context.setFillStyle(color ?? format?.color ?? this.textColor);
			this.context.setStrokeStyle(color ?? format?.color ?? this.textColor);
			const { width, height, depth } = this.harmonyLayout(
				symbol,
				x,
				0,
				false,
				format,
			);
			const band = this.reporter.rowOf(stave);
			let placed: Rect;
			if (below) {
				const baseline = this.baselineOf(
					stave,
					stave.getBottomLineY() + WORDS_Y_OFFSET + height,
					doc,
				);
				const natural = new Rect(x, baseline - height, width, height + depth);
				placed = this.pins(doc)
					? natural
					: this.clearCrossBeam(
							stave,
							this.collisionResolver.dropClear(natural, WORDS_NOTE_CLEARANCE, {
								kinds: TEXT_CLEAR_KINDS,
								band,
							}),
							band,
							{ below: true, kinds: TEXT_CLEAR_KINDS },
						);
				this.reporter.recordAnnotationDrop(stave, placed);
				this.harmonyLayout(symbol, placed.x, placed.y + height, true, format);
			} else {
				// Pad the box below the text baseline so liftClear's downward probe reaches a
				// notehead sitting just under the baseline (a note in the top stave space) and
				// nudges the symbol clear of it, leaving a little breathing room. The drawn
				// baseline stays HARMONY_PADDING above the box bottom, so with nothing in the way
				// the symbol keeps its default position.
				const baseY = this.baselineOf(
					stave,
					stave.getYForLine(0) - HARMONY_Y_OFFSET,
					doc,
				);
				const natural = new Rect(
					x,
					baseY - height,
					width,
					height + depth + HARMONY_PADDING,
				);
				placed = this.pins(doc)
					? natural
					: this.clearCrossBeam(
							stave,
							this.collisionResolver.liftClear(
								natural,
								HARMONY_NOTE_CLEARANCE,
								{
									kinds: TEXT_CLEAR_KINDS,
									band,
								},
							),
							band,
							{ below: false, kinds: TEXT_CLEAR_KINDS },
						);
				this.reporter.recordAnnotationSpill(stave, placed);
				this.harmonyLayout(
					symbol,
					placed.x,
					placed.bottom - HARMONY_PADDING - depth,
					true,
					format,
				);
			}
			this.context.restore();
			// Register the placed symbol so a later annotation in this system stacks clear of it.
			this.collisionResolver.add({ rect: placed, kind: 'annotation', band });
			if (!below) {
				this.recordAboveMark(stave, placed);
			}
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * Where a words direction starts. Normally its note's x, but a whole-measure rest is drawn
	 * centered in the bar, and a tempo or expression opening a resting bar (an "Andantino" over
	 * the opening rest) marks where the bar begins, not the middle of it. So text opening the
	 * bar on a centered rest starts at the stave's first note position instead. A direction
	 * later in the bar that happens to resolve to that rest stays where it was.
	 */
	private wordsAnchor(
		task: WordsTask,
		column: DirectionColumn,
	): StaveNote | TabNote | number | undefined {
		const { anchor, stave } = task;
		if (task.directive) {
			return this.directiveX(stave);
		}
		if (task.closesBar) {
			const barlineX = stave.getX() + stave.getWidth();
			if (!this.barlineCrosses(stave, task.placement, column)) {
				return barlineX;
			}
			const spacing = stave.getSpacingBetweenLines();
			const inset = task.closingBar
				? closingBarlineInset(task.closingBar, spacing, this.appearance)
				: 0;
			return barlineX - inset - spacing * CLOSING_WORDS_BARLINE_GAP;
		}
		const interpolated = this.interpolateAnchorX(stave, anchor, task.subBeat);
		if (interpolated !== undefined) {
			return interpolated;
		}
		if (task.tempo && task.opensBar) {
			const anchorX = this.openingTempoAnchorX(stave, column.isSystemStart);
			if (anchorX !== undefined) {
				return anchorX;
			}
		}
		return task.opensBar && anchor?.isCenterAligned()
			? stave.getNoteStartX()
			: anchor;
	}

	/* Whether the closing barline runs through the gap `placement` puts text in: another
	 * stave of the column lies on that side. Clear of the staves, words end on the barline
	 * as engraved; between them, the barline's ink would cross their last letters. */
	private barlineCrosses(
		stave: Stave,
		placement: Placement,
		column: DirectionColumn,
	): boolean {
		const others = [...(column.staveByStaffKey?.values() ?? [])];
		return placement === 'below'
			? others.some((other) => other.getYForLine(0) > stave.getBottomLineY())
			: others.some((other) => other.getBottomLineY() < stave.getYForLine(0));
	}

	/*
	 * Interpolate x between `anchor` and `subBeat.nextAnchor` (or the stave's note-end x)
	 * when an `<offset>` lands strictly between note onsets.
	 */
	private interpolateAnchorX(
		stave: Stave,
		anchor: StaveNote | TabNote | undefined,
		subBeat: SubBeatTarget | undefined,
		centerNoteHead = false,
	): number | undefined {
		if (!subBeat || !anchor) {
			return undefined;
		}
		const noteX = (note: StaveNote | TabNote) =>
			centerNoteHead && note instanceof StaveNote
				? (note.getNoteHeadBeginX() + note.getNoteHeadEndX()) / 2
				: note.getAbsoluteX();
		const startX = noteX(anchor);
		const endX = subBeat.nextAnchor
			? noteX(subBeat.nextAnchor)
			: stave.getNoteEndX();
		return startX + subBeat.fraction * (endX - startX);
	}

	/* Where a bar-opening tempo or metronome mark anchors before falling back to the first
	 * note: a coinciding time signature's left edge, else a system-opening forward repeat
	 * sign's left edge (Behind Bars p. 183). */
	private openingTempoAnchorX(
		stave: Stave,
		isSystemStart: boolean,
	): number | undefined {
		return (
			this.openingTimeSignatureX(stave) ??
			(isSystemStart ? this.openingRepeatX(stave) : undefined)
		);
	}

	/* The left edge of a time signature opening `stave`, if it prints one. Only BEGIN
	 * modifiers count: a cautionary time signature at the end of a system sits past the
	 * closing barline and never anchors a bar-opening tempo. */
	private openingTimeSignatureX(stave: Stave): number | undefined {
		return stave
			.getModifiers(StaveModifierPosition.BEGIN, TimeSignature.CATEGORY)[0]
			?.getX();
	}

	/* The left edge of a forward repeat sign opening `stave`, if it prints one. Only called
	 * at a system start: a mid-system repeat sign acts as a barline, so bar-opening tempo
	 * marks align with the first note instead (Behind Bars p. 183). */
	private openingRepeatX(stave: Stave): number | undefined {
		const repeat = stave
			.getModifiers(StaveModifierPosition.BEGIN)
			.find(
				(modifier) =>
					modifier instanceof Barline &&
					modifier.getType() === Barline.type.REPEAT_BEGIN,
			);
		return repeat ? repeat.getX() + openingRepeatLeftOffset() : undefined;
	}

	/* Where a directive starts: the left edge of a coinciding opening time signature, or
	 * its first note position when it has none. */
	private directiveX(stave: Stave): number {
		return this.openingTimeSignatureX(stave) ?? stave.getNoteStartX();
	}

	/* Right-aligned just before the barline for text closing the bar (the way a "D.S. al Coda" is
	 * engraved, ending where the jump happens), centered over a tab fret (see placeColumn), and
	 * left-anchored at a notehead otherwise. */
	private wordsAlign(task: WordsTask): SideTextStyle['align'] {
		if (task.closesBar) {
			return 'right';
		}
		return task.anchor instanceof TabNote ? 'center' : 'left';
	}

	/* The face text in the document's `format` is typed in: the face it names over the text
	 * font under Config.documentFonts, else the text font. */
	private faceOf(format: TextFormat | undefined): string {
		return this.documentFonts
			? FontFamilies.documentStack(format?.family ?? null, this.labelFont)
			: this.labelFont;
	}

	/* The underlines and enclosure a document's `format` draws with a string, for a style. */
	private decorationOf(
		format: TextFormat | undefined,
	): Pick<
		SideTextStyle,
		| 'underline'
		| 'overline'
		| 'lineThrough'
		| 'letterSpacing'
		| 'lineHeight'
		| 'dir'
		| 'enclosure'
		| 'rotation'
		| 'valign'
	> {
		const enclosure = format?.enclosure;
		return {
			underline: format?.underline,
			overline: format?.overline,
			lineThrough: format?.lineThrough,
			letterSpacing: format?.letterSpacing,
			lineHeight: format?.lineHeight,
			dir: format?.dir,
			valign: format?.valign,
			rotation: format?.rotation,
			enclosure: enclosure && enclosure !== 'none' ? enclosure : undefined,
		};
	}

	/*
	 * Place `<figured-bass>` stacks for `column`, handling above/below stacking order,
	 * `<duration>` sub-beat anchoring, explicit `<extend type="start|continue|stop">` spans
	 * (within a measure, across barlines, and across system breaks), and bare `<extend/>` lines.
	 */
	private placeFiguredBasses(column: DirectionColumn): void {
		// Advance any open extenders through this column's staves so cross-barline and
		// cross-system lines know their start and closing stave edges even across empty bars.
		if (column.staveByStaffKey) {
			for (const open of this.openFiguredBassExtends.values()) {
				const stave = column.staveByStaffKey.get(open.staffKey);
				if (!stave) {
					continue;
				}
				if (open.systemIndex !== column.systemIndex) {
					const staveRefY =
						open.placement === 'below'
							? stave.getBottomLineY()
							: stave.getYForLine(0);
					open.systemIndex = column.systemIndex;
					open.stave = stave;
					open.startX = stave.getNoteStartX();
					open.y = staveRefY + open.staveOffsetY;
				}
				open.lastStave = stave;
			}
		}

		const tasks = column.figuredBasses;
		if (tasks.length === 0) {
			return;
		}

		const resolvedAnchors = tasks.map((f) => {
			const interpolated = this.interpolateAnchorX(
				f.stave,
				f.anchor,
				f.subBeat,
				true,
			);
			const anchorX =
				interpolated ??
				(f.anchor instanceof StaveNote
					? (f.anchor.getNoteHeadBeginX() + f.anchor.getNoteHeadEndX()) / 2
					: (f.anchor?.getAbsoluteX() ?? f.stave.getNoteStartX()));
			return { interpolated, anchorX };
		});

		for (let t = 0; t < tasks.length; t++) {
			const f = tasks[t];
			const resolved = resolvedAnchors[t];
			if (!f || !resolved) {
				continue;
			}
			const { interpolated, anchorX } = resolved;
			const placement = this.sideOf(f.placement ?? 'below', f.position);
			const below = placement === 'below';
			const anchor = interpolated ?? f.anchor;
			const staffKey = f.staffKey ?? `row:${this.reporter.rowOf(f.stave)}`;

			// Find the next stack on the same stave & side in this measure so bare extenders
			// never strike through a subsequent figure stack.
			let nextStackX: number | undefined;
			for (let n = t + 1; n < tasks.length; n++) {
				const next = tasks[n];
				if (!next) {
					continue;
				}
				const nextPlacement = this.sideOf(
					next.placement ?? 'below',
					next.position,
				);
				if (next.stave === f.stave && nextPlacement === placement) {
					nextStackX = resolvedAnchors[n]?.anchorX;
					break;
				}
			}

			// Figures are ordered top-to-bottom in MusicXML. Below the stave, CollisionResolver
			// drops each row downward, so iterating top-to-bottom keeps row 0 on top. Above the
			// stave, CollisionResolver lifts each row upward, so iterating bottom-to-top puts
			// the bottom row closest to the stave and row 0 at the top.
			const rowOrder: number[] = [];
			if (below) {
				for (let i = 0; i < f.figures.length; i++) {
					rowOrder.push(i);
				}
			} else {
				for (let i = f.figures.length - 1; i >= 0; i--) {
					rowOrder.push(i);
				}
			}

			const staveRefY = below
				? f.stave.getBottomLineY()
				: f.stave.getYForLine(0);

			for (const i of rowOrder) {
				const fig = f.figures[i];
				if (!fig) {
					continue;
				}
				const key = `${staffKey}:${placement}:${i}`;
				const open = this.openFiguredBassExtends.get(key);

				if (fig.text.length > 0) {
					const placed = this.drawWords(f.stave, fig.text, anchor, placement, {
						font: this.faceOf(f.format),
						size: WORDS_FONT_SIZE * (f.format?.scale ?? 1),
						italic: f.format?.italic ?? false,
						bold: f.format?.bold ?? false,
						color: f.color ?? f.format?.color ?? undefined,
						align: 'center',
						position: i === 0 ? f.position : null,
						...this.decorationOf(f.format),
					});
					if (!below) {
						this.reporter.growPageTop(placed.y);
						this.spill.growDecorationTop(column.systemIndex, placed.y);
					}

					// Any prior open extender on this row ends cleanly before the new numeral.
					if (open) {
						const startX =
							open.systemIndex === column.systemIndex
								? open.startX
								: f.stave.getNoteStartX();
						const lineY =
							open.systemIndex === column.systemIndex
								? open.y
								: staveRefY + open.staveOffsetY;
						this.drawFiguredBassExtendLine(
							f.stave,
							startX,
							placed.x - FIGURED_BASS_EXTEND_GAP,
							lineY,
							placement,
							open.bandOffsetTop,
							open.bandHeight,
							column.systemIndex,
						);
						this.openFiguredBassExtends.delete(key);
					}

					const lineY = placed.bottom - FIGURED_BASS_EXTEND_BASELINE_LIFT;
					const bandOffsetTop = placed.y - staveRefY;

					if (fig.extend === 'start' || fig.extend === 'continue') {
						this.openFiguredBassExtends.set(key, {
							staffKey,
							systemIndex: column.systemIndex,
							stave: f.stave,
							lastStave: f.stave,
							startX: placed.right + FIGURED_BASS_EXTEND_GAP,
							y: lineY,
							staveOffsetY: lineY - staveRefY,
							bandOffsetTop,
							bandHeight: placed.h,
							placement,
						});
					} else if (fig.extend === 'bare') {
						const rawEndX = this.resolveFiguredBassExtendEndX(
							f.stave,
							f.extendEnd,
						);
						const cappedEndX =
							nextStackX !== undefined
								? Math.min(
										rawEndX,
										nextStackX -
											FIGURED_BASS_EXTEND_HALF_FALLBACK -
											FIGURED_BASS_EXTEND_GAP,
									)
								: rawEndX;
						this.drawFiguredBassExtendLine(
							f.stave,
							placed.right + FIGURED_BASS_EXTEND_GAP,
							cappedEndX,
							lineY,
							placement,
							bandOffsetTop,
							placed.h,
							column.systemIndex,
						);
					}
					continue;
				}

				// Extend-only row (no numeral text): stop or continue an open extender on this row.
				if (!open) {
					continue;
				}
				const startX =
					open.systemIndex === column.systemIndex
						? open.startX
						: f.stave.getNoteStartX();
				const lineY =
					open.systemIndex === column.systemIndex
						? open.y
						: staveRefY + open.staveOffsetY;
				const stopX =
					f.anchor instanceof StaveNote && !f.subBeat
						? Math.max(
								anchorX + FIGURED_BASS_EXTEND_HALF_FALLBACK,
								f.anchor.getNoteHeadEndX(),
							)
						: anchorX + FIGURED_BASS_EXTEND_HALF_FALLBACK;

				if (fig.extend === 'stop') {
					this.drawFiguredBassExtendLine(
						f.stave,
						startX,
						stopX,
						lineY,
						placement,
						open.bandOffsetTop,
						open.bandHeight,
						column.systemIndex,
					);
					this.openFiguredBassExtends.delete(key);
				} else if (fig.extend === 'continue') {
					if (open.systemIndex !== column.systemIndex) {
						open.systemIndex = column.systemIndex;
						open.stave = f.stave;
						open.startX = startX;
						open.y = lineY;
					}
					open.lastStave = f.stave;
					// Reserve this row's vertical slot at anchorX so sibling rows in the same
					// stack clear the continuing line instead of jumping into its row.
					const bandTop = staveRefY + open.bandOffsetTop;
					const bandRect = new Rect(
						anchorX - FIGURED_BASS_EXTEND_HALF_FALLBACK,
						bandTop,
						FIGURED_BASS_EXTEND_HALF_FALLBACK * 2,
						open.bandHeight,
					);
					this.collisionResolver.add({
						rect: bandRect,
						kind: 'annotation',
						band: this.reporter.rowOf(f.stave),
					});
				}
			}
		}
	}

	private resolveFiguredBassExtendEndX(
		stave: Stave,
		extendEnd: FiguredBassExtendEndTarget | undefined,
	): number {
		if (!extendEnd?.anchor) {
			return stave.getNoteEndX();
		}
		const interpolated = this.interpolateAnchorX(
			stave,
			extendEnd.anchor,
			extendEnd.subBeat,
			true,
		);
		if (interpolated !== undefined) {
			return interpolated - FIGURED_BASS_EXTEND_GAP;
		}
		if (extendEnd.beforeLead) {
			const leadLeft =
				extendEnd.anchor instanceof StaveNote
					? extendEnd.anchor.getNoteHeadBeginX()
					: extendEnd.anchor.getAbsoluteX();
			return leadLeft - FIGURED_BASS_EXTEND_GAP;
		}
		return extendEnd.anchor instanceof StaveNote
			? extendEnd.anchor.getNoteHeadEndX()
			: extendEnd.anchor.getAbsoluteX() + FIGURED_BASS_EXTEND_HALF_FALLBACK;
	}

	private drawFiguredBassExtendLine(
		stave: Stave,
		startX: number,
		endX: number,
		y: number,
		placement: Placement,
		bandOffsetTop: number,
		bandHeight: number,
		systemIndex: number,
	): void {
		if (endX - startX < FIGURED_BASS_EXTEND_MIN_LENGTH) {
			return;
		}
		const lineWidth = this.appearance.lineWidth('extend') ?? 1;
		this.context.openGroup('vexml-figured-bass-extend');
		try {
			this.context.save();
			this.context.setStrokeStyle(this.textColor);
			this.context.setLineWidth(lineWidth);
			this.context.beginPath();
			this.context.moveTo(startX, y);
			this.context.lineTo(endX, y);
			this.context.stroke();
			this.context.restore();
		} finally {
			this.context.closeGroup();
		}
		const staveRefY =
			placement === 'below' ? stave.getBottomLineY() : stave.getYForLine(0);
		const bandRect = new Rect(
			startX,
			staveRefY + bandOffsetTop,
			endX - startX,
			bandHeight,
		);
		this.collisionResolver.add({
			rect: bandRect,
			kind: 'annotation',
			band: this.reporter.rowOf(stave),
		});
		if (placement === 'below') {
			this.reporter.recordAnnotationDrop(stave, bandRect);
		} else {
			this.reporter.recordAnnotationSpill(stave, bandRect);
			this.recordAboveMark(stave, bandRect);
			this.reporter.growPageTop(bandRect.y);
			this.spill.growDecorationTop(systemIndex, bandRect.y);
		}
	}

	private placeCompoundDynamic(
		column: DirectionColumn,
		dynamics: readonly DynamicsTask[],
		words: readonly WordsTask[],
	): { box: Rect; placement: Placement } | null {
		const primary = dynamics[0];
		if (!primary) {
			return null;
		}
		const placement = this.sideOf(primary.placement, primary.position);
		const ordered = [
			...dynamics.map((task, idx) => ({
				order: task.directionOrder ?? idx,
				subOrder: idx,
				run: this.dynamicToRun(task),
			})),
			...words.map((task, idx) => ({
				order: task.directionOrder ?? dynamics.length + idx,
				subOrder: dynamics.length + idx,
				run: this.wordToRun(task),
			})),
		]
			.sort((a, b) => a.order - b.order || a.subOrder - b.subOrder)
			.map((entry) => entry.run);
		const interpolated = this.interpolateAnchorX(
			primary.stave,
			primary.anchor,
			primary.subBeat,
			true,
		);
		const anchor = interpolated ?? primary.anchor;
		const { placed, results } = this.drawCompoundRuns(
			primary.stave,
			ordered,
			anchor,
			placement,
			{
				align: 'center',
				centerOnDynamic: true,
				kinds: DYNAMIC_CLEAR_KINDS,
				keepsGap: true,
				subBeatAnchored: interpolated !== undefined,
			},
		);
		let firstDynRect: Rect | null = null;
		for (const item of results) {
			if (item.run.dynamicTask) {
				const d = item.run.dynamicTask;
				if (!firstDynRect) {
					firstDynRect = item.rect;
				}
				const onStave = this.placedDynamics.get(d.stave);
				if (onStave) {
					onStave.push(item.rect);
				} else {
					this.placedDynamics.set(d.stave, [item.rect]);
				}
				this.recordMarking(
					'dynamic',
					d.stave,
					column.measureIndex,
					item.ink,
					d.source ?? d.direction ?? null,
					item.glyph,
				);
			} else if (item.run.wordTask) {
				const w = item.run.wordTask;
				this.recordMarking(
					'text',
					w.stave,
					column.measureIndex,
					item.ink,
					w.source ?? null,
					item.glyph,
				);
			}
		}
		if (placement === 'below') {
			this.reporter.dropLyricsBelow(column.systemIndex, primary.stave, placed);
			if (words.length > 0) {
				const placedOnStave = this.belowWords.get(primary.stave);
				if (placedOnStave) {
					placedOnStave.push(placed);
				} else {
					this.belowWords.set(primary.stave, [placed]);
				}
			}
		} else {
			if (words.length > 0) {
				const placedOnStave = this.aboveWords.get(primary.stave);
				if (placedOnStave) {
					placedOnStave.push(placed);
				} else {
					this.aboveWords.set(primary.stave, [placed]);
				}
			}
			this.reporter.growPageTop(placed.y);
			this.spill.growDecorationTop(column.systemIndex, placed.y);
		}
		return { box: firstDynRect ?? placed, placement };
	}

	private placeCompoundWords(
		column: DirectionColumn,
		words: readonly WordsTask[],
	): Rect {
		const first = words[0];
		if (!first) {
			return new Rect(0, 0, 0, 0);
		}
		const placement = this.sideOf(first.placement, first.position);
		const runs = words.map((w) => this.wordToRun(w));
		const underVolta = placement !== 'below';
		const clearBase = underVolta ? UNDER_VOLTA_CLEAR_KINDS : TEXT_CLEAR_KINDS;
		const { placed, results } = this.drawCompoundRuns(
			first.stave,
			runs,
			this.wordsAnchor(first, column),
			placement,
			{
				align: first.format?.align ?? this.wordsAlign(first) ?? 'left',
				centerOnDynamic: false,
				kinds: [...clearBase, 'hairpin'],
				keepsGap: true,
				underVolta,
				subBeatAnchored: first.subBeat !== undefined,
			},
		);
		for (const item of results) {
			const w = item.run.wordTask;
			if (!w) {
				continue;
			}
			this.recordMarking(
				w.tempo ? 'tempo' : 'text',
				w.stave,
				column.measureIndex,
				item.ink,
				w.source ?? null,
				item.glyph,
			);
		}
		if (placement === 'below') {
			const placedOnStave = this.belowWords.get(first.stave);
			if (placedOnStave) {
				placedOnStave.push(placed);
			} else {
				this.belowWords.set(first.stave, [placed]);
			}
		} else {
			const placedOnStave = this.aboveWords.get(first.stave);
			if (placedOnStave) {
				placedOnStave.push(placed);
			} else {
				this.aboveWords.set(first.stave, [placed]);
			}
			this.reporter.growPageTop(placed.y);
			this.spill.growDecorationTop(column.systemIndex, placed.y);
		}
		return placed;
	}

	private dynamicToRun(d: DynamicsTask): CompoundRun {
		const size =
			(d.glyph ? DYNAMICS_FONT_SIZE : WORDS_FONT_SIZE) * (d.format?.scale ?? 1);
		return {
			kind: 'dynamic',
			text: d.glyph ? this.dynamics.spell(d.text) : d.text,
			rawText: d.text,
			font: d.glyph
				? {
						family: this.notationFont,
						size,
						weight: 'normal',
						fontStyle: 'normal',
					}
				: {
						family: this.faceOf(d.format),
						size,
						weight: d.format?.bold ? 'bold' : 'normal',
						fontStyle: (d.format?.italic ?? true) ? 'italic' : 'normal',
					},
			color: d.format?.color ?? (d.glyph ? this.notationColor : this.textColor),
			textHeight: size,
			...this.decorationOf(d.format),
			voice: d.voice,
			dynamicTask: d,
		};
	}

	private wordToRun(w: WordsTask): CompoundRun {
		const size =
			(w.tempo && !w.explicitSize ? TEMPO_WORDS_FONT_SIZE : WORDS_FONT_SIZE) *
			(w.format?.scale ?? 1);
		return {
			kind: 'word',
			text: w.text,
			rawText: w.text,
			font: {
				family: this.faceOf(w.format),
				size,
				weight: (w.format?.bold ?? Boolean(w.tempo)) ? 'bold' : 'normal',
				fontStyle: w.format?.italic ? 'italic' : 'normal',
			},
			color: w.format?.color ?? this.textColor,
			textHeight: size,
			...this.decorationOf(w.format),
			voice: w.voice,
			wordTask: w,
		};
	}

	private compoundRunGap(prev: CompoundRun, next: CompoundRun): number {
		if (prev.kind === 'word' && next.kind === 'word') {
			return 0;
		}
		if (prev.kind === 'dynamic' && next.kind === 'dynamic') {
			return COMPOUND_DYNAMIC_GAP;
		}
		if (prev.kind === 'word') {
			if (prev.enclosure) {
				return COMPOUND_DYNAMIC_GAP;
			}
			return /\s$/.test(prev.rawText)
				? COMPOUND_DYNAMIC_SPACE_PAD
				: COMPOUND_DYNAMIC_GAP;
		}
		if (next.enclosure) {
			return COMPOUND_DYNAMIC_GAP;
		}
		return /^\s/.test(next.rawText)
			? COMPOUND_DYNAMIC_SPACE_PAD
			: COMPOUND_DYNAMIC_GAP;
	}

	private drawCompoundRuns(
		stave: Stave,
		runs: readonly CompoundRun[],
		anchor: StaveNote | TabNote | number | undefined,
		placement: Placement,
		opts: CompoundRunsOptions,
	): {
		placed: Rect;
		results: {
			run: CompoundRun;
			rect: Rect;
			ink: Rect;
			glyph: NoteGlyph | null;
		}[];
	} {
		this.context.openGroup('vexml-words');
		try {
			const below = placement === 'below';
			const baseY = below
				? stave.getBottomLineY() + WORDS_Y_OFFSET
				: stave.getYForLine(0) - WORDS_Y_OFFSET;
			let anchorX =
				typeof anchor === 'number'
					? anchor
					: (anchor?.getAbsoluteX() ?? stave.getNoteStartX());
			if (
				anchor instanceof StaveNote &&
				(opts.centerOnDynamic || opts.align === 'center')
			) {
				anchorX = (anchor.getNoteHeadBeginX() + anchor.getNoteHeadEndX()) / 2;
			}
			this.context.save();
			const measured = runs.map((run) => {
				this.context.setFont(
					run.font.family,
					run.font.size,
					run.font.weight,
					run.font.fontStyle,
				);
				const formatted = new FormattedText(this.context, run.text, {
					font: run.font,
					textHeight: run.textHeight,
					underline: run.underline,
					overline: run.overline,
					lineThrough: run.lineThrough,
					letterSpacing: run.letterSpacing,
					lineHeight: run.lineHeight,
					dir: run.dir,
					rotation: run.rotation,
					enclosure: run.enclosure,
					padding: ENCLOSURE_PADDING,
					enclosureWidth: this.enclosureWidth,
				});
				const ascent = -formatted.topAt(0, 'baseline');
				const descent = formatted.h - ascent;
				// Unenclosed SMuFL dynamics (e.g. `f`) have a slanted tail that hangs left of
				// their origin; reserve that overhang when another run precedes them so the tail
				// never kisses a preceding word or enclosure border.
				let inkLeft = 0;
				if (run.kind === 'dynamic' && !run.enclosure) {
					const metrics = new Element()
						.setFont(
							run.font.family,
							run.font.size,
							run.font.weight,
							run.font.fontStyle,
						)
						.setText(run.text)
						.getTextMetrics();
					inkLeft = Math.max(metrics.actualBoundingBoxLeft, 0);
				}
				return {
					run,
					formatted,
					ascent,
					descent,
					inkLeft,
					offsetX: 0,
					offsetY: 0,
				};
			});
			let cursorX = 0;
			for (let i = 0; i < measured.length; i++) {
				const item = measured[i];
				if (!item) {
					continue;
				}
				const prev = i > 0 ? measured[i - 1] : undefined;
				if (prev) {
					cursorX += this.compoundRunGap(prev.run, item.run) + item.inkLeft;
				}
				item.offsetX = cursorX;
				cursorX += item.formatted.w;
			}
			const totalW = cursorX;
			const maxAscent = Math.max(...measured.map((m) => m.ascent));
			const maxDescent = Math.max(...measured.map((m) => m.descent));
			const totalH = maxAscent + maxDescent;
			for (const item of measured) {
				item.offsetY = maxAscent - item.ascent;
			}
			let naturalX = anchorX - alignOffsetOf(opts.align, totalW);
			if (opts.centerOnDynamic) {
				const firstDyn = measured.find((m) => m.run.kind === 'dynamic');
				if (firstDyn) {
					naturalX = anchorX - (firstDyn.offsetX + firstDyn.formatted.w / 2);
				}
			}
			const textTop = below ? baseY : baseY - totalH;
			const natural = new Rect(naturalX, textTop, totalW, totalH);
			const placed = this.placeBeside(
				stave,
				natural,
				typeof anchor !== 'number' || Boolean(opts.subBeatAnchored),
				{
					below,
					kinds: opts.kinds,
					keepsGap: opts.keepsGap,
					registerKind: opts.underVolta ? 'tempo' : 'annotation',
				},
			);
			const results = measured.map((item) => {
				const rect = new Rect(
					placed.x + item.offsetX,
					placed.y + item.offsetY,
					item.formatted.w,
					item.formatted.h,
				);
				RecordingCanvasContext.withVoice(
					this.context,
					item.run.voice ?? null,
					() => {
						this.context.setFont(
							item.run.font.family,
							item.run.font.size,
							item.run.font.weight,
							item.run.font.fontStyle,
						);
						this.context.setFillStyle(item.run.color);
						this.context.setStrokeStyle(item.run.color);
						item.formatted.draw(rect);
					},
				);
				return {
					run: item.run,
					rect,
					ink: item.formatted.inkRect(rect),
					glyph: item.formatted.glyphAt(rect),
				};
			});
			this.context.restore();
			return { placed, results };
		} finally {
			this.context.closeGroup();
		}
	}

	private placeWord(
		column: DirectionColumn,
		w: WordsTask,
		dynamic?: { box: Rect; placement: Placement },
	): Rect {
		// A tab fret glyph is drawn CENTERED on its column x, but a notation notehead is
		// drawn FROM it, so text left-anchored at that x starts at the fret's middle and
		// reads as shifted right of the fret AND of the notehead above it. Center it over a
		// tab anchor so it lines up with both. On a notation stave, left-anchored at the
		// notehead is already right (and is what MuseScore draws), so leave that alone.
		// The document's own halign or justify overrides either.
		// Upright unless the document says italic: MusicXML's default font-style is normal,
		// and exporters mark the italic expressions ("dolce", "cresc.") as such.
		const placement =
			dynamic?.placement ?? this.sideOf(w.placement, w.position);
		const placed = RecordingCanvasContext.withVoice(
			this.context,
			w.voice ?? null,
			() =>
				this.drawWords(
					w.stave,
					w.text,
					this.wordsAnchor(w, column),
					placement,
					w.glyph
						? {
								font: this.notationFont,
								size: NAVIGATION_FONT_SIZE,
								italic: false,
								color: w.format?.color ?? this.notationColor,
								align: w.format?.align ?? this.wordsAlign(w),
								clearsHairpins: true,
								keepsGap: true,
								underVolta: placement !== 'below',
								subBeatAnchored: w.subBeat !== undefined,
								position: w.position,
							}
						: {
								font: this.faceOf(w.format),
								size:
									(w.tempo && !w.explicitSize
										? TEMPO_WORDS_FONT_SIZE
										: WORDS_FONT_SIZE) * (w.format?.scale ?? 1),
								italic: w.format?.italic ?? false,
								bold: w.format?.bold ?? Boolean(w.tempo),
								color: w.format?.color ?? undefined,
								align: w.format?.align ?? this.wordsAlign(w),
								clearsHairpins: true,
								clearsLyrics: !dynamic,
								keepsGap: true,
								underVolta: placement !== 'below',
								subBeatAnchored: w.subBeat !== undefined,
								position: w.position,
								besideDynamic: dynamic?.box,
								...this.decorationOf(w.format),
							},
				),
		);
		// A below-stave directive grows the crop downward instead (drawWords already
		// reported the drop); only above-stave text lifts the measure box's top.
		if (placement === 'below') {
			if (dynamic) {
				this.reporter.dropLyricsBelow(column.systemIndex, w.stave, placed);
			}
			const placedOnStave = this.belowWords.get(w.stave);
			if (placedOnStave) {
				placedOnStave.push(placed);
			} else {
				this.belowWords.set(w.stave, [placed]);
			}
		} else {
			const placedOnStave = this.aboveWords.get(w.stave);
			if (placedOnStave) {
				placedOnStave.push(placed);
			} else {
				this.aboveWords.set(w.stave, [placed]);
			}
			this.reporter.growPageTop(placed.y);
			this.spill.growDecorationTop(column.systemIndex, placed.y);
		}
		return placed;
	}

	/*
	 * Draw a words direction (e.g. "ritardando") beside the stave in its document's face, left-anchored at
	 * the x of the note it applies to. `placement` picks the side: 'above' is the default and
	 * lifts clear of any notehead/tie/annotation in its column, and 'below' is the mirror image:
	 * it drops clear of everything hanging under the stave (low notes, stems, lyrics, an
	 * earlier below-stave mark) via the same resolver with the sign flipped. With nothing in
	 * the way either sits at a fixed gap from the near staff line. Returns the placed box so
	 * the caller can grow the page crop on the side the text reached. Drawn after the notes
	 * are formatted so getAbsoluteX is real.
	 *
	 * `style` picks the face: the text font in the weight, style and size the document asks
	 * for (a words directive), or the notation font at the dynamics size for a marking spelled
	 * in SMuFL glyphs, plus any underlines and enclosure, which clear their neighbors with it.
	 */
	private drawWords(
		stave: Stave,
		text: string,
		anchor: StaveNote | TabNote | number | undefined,
		placement: Placement,
		style: SideTextStyle,
	): Rect {
		this.context.openGroup('vexml-words');
		try {
			const below = placement === 'below';
			const baseY = below
				? stave.getBottomLineY() + WORDS_Y_OFFSET
				: stave.getYForLine(0) - WORDS_Y_OFFSET;
			// A note's x is its left edge, where its noteheads begin. Text centered under a note
			// (a dynamic, a bass figure) centers on the noteheads instead, or it reads as
			// belonging half a notehead to the left.
			let anchorX =
				typeof anchor === 'number'
					? anchor
					: (anchor?.getAbsoluteX() ?? stave.getNoteStartX());
			if (anchor instanceof StaveNote && style.align === 'center') {
				anchorX = (anchor.getNoteHeadBeginX() + anchor.getNoteHeadEndX()) / 2;
			}
			this.context.save();
			const font = {
				family: style.font,
				size: style.size,
				weight: style.bold ? 'bold' : 'normal',
				fontStyle: style.italic ? 'italic' : 'normal',
			};
			this.context.setFont(font.family, font.size, font.weight, font.fontStyle);
			this.context.setFillStyle(style.color ?? this.textColor);
			this.context.setStrokeStyle(style.color ?? this.textColor);
			const formatted = new FormattedText(this.context, text, {
				font,
				textHeight: style.inkHeight ?? style.size,
				hangs: style.hangs,
				underline: style.underline,
				overline: style.overline,
				lineThrough: style.lineThrough,
				letterSpacing: style.letterSpacing,
				lineHeight: style.lineHeight,
				dir: style.dir,
				rotation: style.rotation,
				flipY: style.flipY,
				enclosure: style.enclosure,
				padding: ENCLOSURE_PADDING,
				enclosureWidth: this.enclosureWidth,
			});
			const { w, h } = formatted;
			// vexml's own box stands on (or hangs from) baseY; the document's default-y, when
			// followed, is the baseline instead, and its relative offsets move whichever applies.
			const doc = this.followed(style.position);
			const top = below ? baseY : baseY - h;
			const baseline = this.baselineOf(stave, style.hangs ? top : top + h, doc);
			let textTop = style.hangs ? baseline : baseline - h;
			if (doc?.y != null && style.valign) {
				textTop = formatted.topAt(baseline, style.valign);
			}
			if (style.besideDynamic) {
				const dynamic = style.besideDynamic;
				textTop = formatted.topAt(dynamic.bottom, 'baseline');
				const right = dynamic.right + WORDS_NOTE_CLEARANCE;
				anchorX =
					right + w <= this.scratchViewport.right - PAGE_MARGIN_X
						? right
						: dynamic.x - WORDS_NOTE_CLEARANCE - w;
			}
			const natural = new Rect(
				this.xOf(stave, anchorX, doc) -
					alignOffsetOf(style.besideDynamic ? 'left' : style.align, w),
				textTop,
				w,
				h,
			);
			const underVolta = Boolean(style.underVolta && !below);
			let clearBase = TEXT_CLEAR_KINDS;
			if (style.clearsLyrics === false) {
				clearBase = DYNAMIC_CLEAR_KINDS;
			} else if (underVolta) {
				clearBase = UNDER_VOLTA_CLEAR_KINDS;
			}
			const naturalInk = formatted.inkRect(natural);
			const placed = this.placeBeside(
				stave,
				natural,
				(typeof anchor !== 'number' || Boolean(style.subBeatAnchored)) &&
					doc?.x == null &&
					!style.besideDynamic,
				{
					below,
					kinds: style.clearsHairpins ? [...clearBase, 'hairpin'] : clearBase,
					sideGap: style.sideGap,
					keepsGap: style.keepsGap,
					pinned: this.pins(doc),
					pinnedX: this.pins(doc) && doc?.x != null,
					registerKind: underVolta ? 'tempo' : 'annotation',
					inkTopOffset: naturalInk.y - natural.y,
					inkBottomOffset: natural.bottom - naturalInk.bottom,
				},
			);
			formatted.draw(placed);
			this.lastWordGlyph = formatted.glyphAt(placed);
			this.lastWordInk = formatted.inkRect(placed);
			this.context.restore();
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	private recordMarking(
		kind: MarkingKind,
		stave: Stave,
		measureIndex: number,
		rect: Rect,
		source: MElement | null,
		glyph: NoteGlyph | null = null,
	): void {
		const owner = this.reporter.ownerOf?.(stave);
		if (!owner || rect.w <= 0 || rect.h <= 0) {
			return;
		}
		this.geometry.addMarking({
			kind,
			rect,
			part: owner.part,
			staff: owner.staff,
			measureIndex,
			source,
			curve: null,
			glyph,
		});
	}

	private xOf(
		stave: Stave,
		natural: number,
		doc: DocumentPosition | null,
	): number {
		return (doc?.x == null ? natural : stave.getX() + doc.x) + (doc?.dx ?? 0);
	}

	/* A mark's document position, under a layout that follows it; null otherwise. */
	private followed(
		position: DocumentPosition | null | undefined,
	): DocumentPosition | null {
		return this.documentPositions ? (position ?? null) : null;
	}

	/* Whether a mark at `position` stays put: a 'strict' layout keeps the document's
	 * positions whatever they print through. A mark the document leaves unplaced resolves
	 * as usual. */
	private pins(position: DocumentPosition | null): boolean {
		return position !== null && this.documentPositions === 'strict';
	}

	/* The baseline a mark draws on: the document's default-y under the staff's top line when
	 * followed, else vexml's own `natural`, either moved by the document's relative-y. */
	private baselineOf(
		stave: Stave,
		natural: number,
		doc: DocumentPosition | null,
	): number {
		const base =
			doc?.y === null || doc?.y === undefined
				? natural
				: stave.getYForLine(0) - doc.y;
		return base - (doc?.dy ?? 0);
	}

	/* A mark's side: the one its default-y implies when its direction names no placement,
	 * under a layout that follows the document, else its `placement`. */
	sideOf(
		placement: Placement,
		position: DocumentPosition | null | undefined,
	): Placement {
		return this.followed(position)?.side ?? placement;
	}

	/*
	 * Place notation-font glyphs (a grand-staff <harp-pedals> diagram or <damp>/<damp-all>
	 * sign) centered vertically in the gap between their upper and lower staves (Behind Bars
	 * pp. 356, 364), using the glyph string's actual ink box so its midline sits evenly
	 * between the staves while clearing low upper-stave notes and reporting its drop to the
	 * re-spacing pass when either stave needs more room.
	 */
	private drawGlyphsBetween(
		stave: Stave,
		lowerStave: Stave,
		glyphs: string,
		anchor: StaveNote | TabNote | number | undefined,
		position: DocumentPosition | null | undefined,
	): Rect {
		this.context.openGroup('vexml-words');
		try {
			const doc = this.followed(position);
			let anchorX =
				typeof anchor === 'number'
					? anchor
					: (anchor?.getAbsoluteX() ?? stave.getNoteStartX());
			if (anchor instanceof StaveNote) {
				anchorX = (anchor.getNoteHeadBeginX() + anchor.getNoteHeadEndX()) / 2;
			}
			this.context.save();
			this.context.setFont(
				this.notationFont,
				DYNAMICS_FONT_SIZE,
				'normal',
				'normal',
			);
			this.context.setFillStyle(this.notationColor);
			this.context.setStrokeStyle(this.notationColor);
			const ink = new Element()
				.setFont(this.notationFont, DYNAMICS_FONT_SIZE)
				.setText(glyphs)
				.getTextMetrics();
			const left = -ink.actualBoundingBoxLeft;
			const w = Math.max(
				this.context.measureText(glyphs).width,
				ink.actualBoundingBoxRight - left,
			);
			const ascent = ink.actualBoundingBoxAscent;
			const descent = ink.actualBoundingBoxDescent;
			const inkHeight = ascent + descent;
			const height = inkHeight > 0 ? inkHeight : DYNAMICS_FONT_SIZE;
			const midY = (stave.getBottomLineY() + lowerStave.getYForLine(0)) / 2;
			const naturalX =
				typeof anchor === 'number'
					? this.xOf(stave, anchorX, doc)
					: this.xOf(stave, anchorX, doc) - w / 2;
			const natural = new Rect(
				naturalX,
				midY - height / 2 - (doc?.dy ?? 0),
				w,
				height,
			);
			const placed = this.placeBeside(
				stave,
				natural,
				typeof anchor !== 'number' && doc?.x == null,
				{
					below: true,
					kinds: TEXT_CLEAR_KINDS,
					pinned: this.pins(doc),
					pinnedX: this.pins(doc) && doc?.x != null,
				},
			);
			this.context.fillText(
				glyphs,
				placed.x - left,
				placed.y + (inkHeight > 0 ? ascent : height),
			);
			this.context.restore();
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * A percussion pictogram, accordion registration or scordatura, from its note's x on its
	 * placement side, resolved clear like a words directive. A pictogram's box is its glyph's
	 * ink, which, unlike text, can reach below the baseline (a beater pointing down). A
	 * <other-percussion> or scordatura is upright words.
	 */
	private drawPictogram(task: PictogramTask): Rect {
		this.context.openGroup('vexml-pictogram');
		try {
			const { stave, symbol, anchor, subBeat, placement } = task;
			const interpolated = this.interpolateAnchorX(stave, anchor, subBeat);
			if (symbol.kind === 'text') {
				return this.drawWords(
					stave,
					symbol.text,
					interpolated ?? anchor,
					placement,
					{
						font: this.labelFont,
						size: WORDS_FONT_SIZE,
						italic: false,
						color: task.color ?? undefined,
						clearsHairpins: true,
					},
				);
			}
			const below = placement === 'below';
			const x = interpolated ?? anchor?.getAbsoluteX() ?? stave.getNoteStartX();
			const metrics = (glyph: string) =>
				new Element()
					.setFont(this.notationFont, PICTOGRAM_FONT_SIZE)
					.setText(glyph)
					.getTextMetrics();
			const ink = symbol.kind === 'glyph' ? metrics(symbol.glyph) : null;
			const layers =
				ink && symbol.kind === 'glyph'
					? [{ glyph: symbol.glyph, ink, x: 0, y: 0 }]
					: [];
			if (ink && symbol.kind === 'glyph' && symbol.enclosure) {
				const { head, tip, glyphs } = symbol.enclosure;
				const upright = metrics(head);
				// SMuFL's round head has the upright beater's width. Even the left/right
				// variants lean diagonally: the head stays at the upper outer corner.
				const diameter =
					upright.actualBoundingBoxLeft + upright.actualBoundingBoxRight;
				const left = -ink.actualBoundingBoxLeft;
				const right = ink.actualBoundingBoxRight;
				const top = -ink.actualBoundingBoxAscent;
				const bottom = ink.actualBoundingBoxDescent;
				let cx = (left + right) / 2;
				if (tip === 2) {
					cx = left + diameter / 2;
				} else if (tip === 3) {
					cx = right - diameter / 2;
				}
				const cy = tip === 1 ? bottom - diameter / 2 : top + diameter / 2;
				for (const glyph of glyphs) {
					const mark = metrics(glyph);
					layers.push({
						glyph,
						ink: mark,
						x:
							cx -
							(mark.actualBoundingBoxRight - mark.actualBoundingBoxLeft) / 2,
						y:
							cy +
							(mark.actualBoundingBoxAscent - mark.actualBoundingBoxDescent) /
								2,
					});
				}
			}
			const left = Math.min(
				...layers.map((l) => l.x - l.ink.actualBoundingBoxLeft),
			);
			const top = Math.min(
				...layers.map((l) => l.y - l.ink.actualBoundingBoxAscent),
			);
			const w = ink
				? Math.max(...layers.map((l) => l.x + l.ink.actualBoundingBoxRight)) -
					left
				: ACCORDION_REGISTRATION_SIZE;
			const h = ink
				? Math.max(...layers.map((l) => l.y + l.ink.actualBoundingBoxDescent)) -
					top
				: ACCORDION_REGISTRATION_SIZE;
			const y = below
				? stave.getBottomLineY() + WORDS_Y_OFFSET
				: stave.getYForLine(0) - WORDS_Y_OFFSET - h;
			const placed = this.placeBeside(stave, new Rect(x, y, w, h), true, {
				below,
				kinds: WORDS_CLEAR_KINDS,
			});
			this.context.save();
			this.context.setFillStyle(task.color ?? this.notationColor);
			this.context.setStrokeStyle(task.color ?? this.notationColor);
			if (ink && symbol.kind === 'glyph') {
				this.context.setFont(this.notationFont, PICTOGRAM_FONT_SIZE);
				for (const layer of layers) {
					this.context.fillText(
						layer.glyph,
						placed.x - left + layer.x,
						placed.y - top + layer.y,
					);
				}
			} else if (symbol.kind === 'accordion') {
				new AccordionRegistrationGlyph(
					symbol,
					ACCORDION_REGISTRATION_SIZE,
				).draw(this.context, placed.x, placed.y);
			}
			this.context.restore();
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * A MusicXML direction `<image>`, sized from its `width`/`height` attributes (in tenths = px,
	 * scaling proportionally when only one is given, or using natural pixel dimensions when neither
	 * is), placed on its placement side with halign/valign and resolved clear of notes and marks.
	 */
	private drawImage(task: ImageTask, placement: Placement): Rect {
		const { width: naturalW, height: naturalH } = task.image;
		if (!(naturalW > 0 && naturalH > 0)) {
			return new Rect(0, 0, 0, 0);
		}
		let w: number;
		let h: number;
		if (task.width !== null && task.height !== null) {
			w = task.width;
			h = task.height;
		} else if (task.width !== null) {
			w = task.width;
			h = (task.width * naturalH) / naturalW;
		} else if (task.height !== null) {
			h = task.height;
			w = (task.height * naturalW) / naturalH;
		} else {
			w = naturalW;
			h = naturalH;
		}
		if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) {
			return new Rect(0, 0, 0, 0);
		}
		const { stave, anchor, subBeat } = task;
		const below = placement === 'below';
		const halign = task.halign ?? 'left';
		const interpolated = this.interpolateAnchorX(
			stave,
			anchor,
			subBeat,
			halign === 'center',
		);
		let anchorX =
			interpolated ?? anchor?.getAbsoluteX() ?? stave.getNoteStartX();
		if (
			interpolated === undefined &&
			halign === 'center' &&
			anchor instanceof StaveNote
		) {
			anchorX = (anchor.getNoteHeadBeginX() + anchor.getNoteHeadEndX()) / 2;
		}
		const doc = this.followed(task.position);
		const baseY = below
			? stave.getBottomLineY() + WORDS_Y_OFFSET
			: stave.getYForLine(0) - WORDS_Y_OFFSET;
		const top = below ? baseY : baseY - h;
		const baseline = this.baselineOf(stave, below ? top : top + h, doc);
		let imageTop = below ? baseline : baseline - h;
		if (doc?.y != null && task.valign) {
			if (task.valign === 'top') {
				imageTop = baseline;
			} else if (task.valign === 'middle') {
				imageTop = baseline - h / 2;
			} else {
				imageTop = baseline - h;
			}
		}
		const natural = new Rect(
			this.xOf(stave, anchorX, doc) - alignOffsetOf(halign, w),
			imageTop,
			w,
			h,
		);
		const placed = this.placeBeside(stave, natural, doc?.x == null, {
			below,
			kinds: WORDS_CLEAR_KINDS,
			keepsGap: true,
			pinned: this.pins(doc),
			pinnedX: this.pins(doc) && doc?.x != null,
		});
		this.context.openGroup('vexml-image');
		try {
			RecordingCanvasContext.drawImage(
				this.context,
				task.image.image,
				placed.x,
				placed.y,
				placed.w,
				placed.h,
			);
			return placed;
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * Resolve a beside-stave mark's natural box clear of what is already placed, the half of
	 * drawWords that does not care what the box holds: lifted (or, below, dropped) clear of
	 * `kinds` in the stave's band, kept inside the page, reported to the crop and registered
	 * as an annotation. `noteAnchored` bounds it on the left by the stave's note area (see
	 * below). A `pinned` box (one the document places under a 'strict' layout) skips the
	 * clearance and keeps the rest: it still stays on the page, counts for the crop and the
	 * stave gaps, and stands in the way of what vexml places after it. Returns where to draw
	 * it.
	 */
	private placeBeside(
		stave: Stave,
		natural: Rect,
		noteAnchored: boolean,
		opts: PlaceBesideOptions,
	): Rect {
		const { below, kinds } = opts;
		const band = this.reporter.rowOf(stave);
		let cleared = natural;
		if (!opts.pinned) {
			const clear = { kinds, band, xMargin: opts.sideGap };
			cleared = below
				? this.collisionResolver.dropClear(natural, WORDS_NOTE_CLEARANCE, clear)
				: this.collisionResolver.liftClear(natural, WORDS_NOTE_CLEARANCE, {
						...clear,
						yMargin: opts.keepsGap ? WORDS_NOTE_CLEARANCE : 0,
					});
			cleared = this.clearCrossBeam(stave, cleared, band, opts);
			// A below-staff mark (e.g. a dynamic) shares the inter-stave gap with
			// above-staff technical annotations (such as TAB "P.M.") on row + 1.
			// If it still overlaps one, lift it into any spare room above without
			// crossing its own stave's obstacles.
			if (below && band !== undefined) {
				const adjHits = this.collisionResolver
					.query(cleared)
					.filter(
						(c) => c.other.kind === 'annotation' && c.other.band === band + 1,
					);
				if (adjHits.length > 0) {
					const adjTop = Math.min(...adjHits.map((c) => c.other.rect.y));
					const ownColumn = this.collisionResolver
						.query(
							new Rect(
								cleared.x - (opts.sideGap ?? 0),
								stave.getBottomLineY(),
								cleared.w + 2 * (opts.sideGap ?? 0),
								Math.max(0, cleared.y - stave.getBottomLineY()),
							),
						)
						.filter(
							(c) =>
								(c.other.band === undefined || c.other.band === band) &&
								(!kinds || kinds.includes(c.other.kind)),
						);
					const ownFloor = ownColumn.reduce(
						(max, c) => Math.max(max, c.other.rect.bottom),
						stave.getBottomLineY(),
					);
					const ceiling = ownFloor + WORDS_NOTE_CLEARANCE;
					const targetY = Math.max(
						ceiling,
						adjTop - WORDS_NOTE_CLEARANCE - cleared.h,
					);
					if (targetY < cleared.y) {
						cleared = cleared.translate(0, targetY - cleared.y);
					}
				}
				const inkTop = opts.inkTopOffset ?? 0;
				const inkBottom = opts.inkBottomOffset ?? 0;
				const pad = 6;
				const slurProbe = new Rect(
					cleared.x - pad,
					cleared.y + inkTop - pad,
					cleared.w + 2 * pad,
					Math.max(1, cleared.h - inkTop - inkBottom) + 2 * pad,
				);
				const risingHits = this.collisionResolver
					.query(slurProbe)
					.filter(
						(c) => c.other.kind === 'cross-slur' && c.other.band === band + 1,
					);
				if (risingHits.length > 0) {
					const slurTop = Math.min(...risingHits.map((c) => c.other.rect.y));
					const staffBottom = stave.getYForLine(stave.getNumLines() - 1);
					const ownColumn = this.collisionResolver
						.query(
							new Rect(
								cleared.x - (opts.sideGap ?? 0),
								staffBottom,
								cleared.w + 2 * (opts.sideGap ?? 0),
								Math.max(0, cleared.y + inkTop - staffBottom),
							),
						)
						.filter(
							(c) =>
								(c.other.band === undefined || c.other.band === band) &&
								(!kinds || kinds.includes(c.other.kind)),
						);
					const ownFloor = ownColumn.reduce(
						(max, c) => Math.max(max, c.other.rect.bottom),
						staffBottom,
					);
					const ceiling = ownFloor + 8 - inkTop;
					const targetY = Math.max(
						ceiling,
						slurTop - pad - (cleared.h - inkBottom),
					);
					if (targetY < cleared.y) {
						cleared = cleared.translate(0, targetY - cleared.y);
					}
				} else {
					const fallingHits = this.collisionResolver
						.query(slurProbe)
						.filter(
							(c) => c.other.kind === 'cross-slur' && c.other.band === band,
						);
					if (fallingHits.length > 0) {
						const slurBottom = Math.max(
							...fallingHits.map((c) => c.other.rect.bottom),
						);
						const targetY = slurBottom + pad - inkTop;
						if (targetY > cleared.y) {
							cleared = cleared.translate(0, targetY - cleared.y);
						}
					}
				}
			} else if (!below && band !== undefined) {
				const inkTop = opts.inkTopOffset ?? 0;
				const inkBottom = opts.inkBottomOffset ?? 0;
				const pad = 6;
				const slurProbe = new Rect(
					cleared.x - pad,
					cleared.y + inkTop - pad,
					cleared.w + 2 * pad,
					Math.max(1, cleared.h - inkTop - inkBottom) + 2 * pad,
				);
				const fallingHits =
					band > 0
						? this.collisionResolver
								.query(slurProbe)
								.filter(
									(c) =>
										c.other.kind === 'cross-slur' && c.other.band === band - 1,
								)
						: [];
				if (fallingHits.length > 0) {
					const slurBottom = Math.max(
						...fallingHits.map((c) => c.other.rect.bottom),
					);
					const staffTop = stave.getYForLine(0);
					const ownColumn = this.collisionResolver
						.query(
							new Rect(
								cleared.x - (opts.sideGap ?? 0),
								cleared.bottom - inkBottom,
								cleared.w + 2 * (opts.sideGap ?? 0),
								Math.max(0, staffTop - (cleared.bottom - inkBottom)),
							),
						)
						.filter(
							(c) =>
								(c.other.band === undefined || c.other.band === band) &&
								(!kinds || kinds.includes(c.other.kind)),
						);
					const ownCeiling = ownColumn.reduce(
						(min, c) => Math.min(min, c.other.rect.y),
						staffTop,
					);
					const floorY = ownCeiling - 8 - (cleared.h - inkBottom);
					const targetY = Math.min(floorY, slurBottom + pad - inkTop);
					if (targetY > cleared.y) {
						cleared = cleared.translate(0, targetY - cleared.y);
					}
				} else {
					const risingHits = this.collisionResolver
						.query(slurProbe)
						.filter(
							(c) => c.other.kind === 'cross-slur' && c.other.band === band,
						);
					if (risingHits.length > 0) {
						const slurTop = Math.min(...risingHits.map((c) => c.other.rect.y));
						const targetY = slurTop - pad - (cleared.h - inkBottom);
						if (targetY < cleared.y) {
							cleared = cleared.translate(0, targetY - cleared.y);
						}
					}
				}
			}
		}
		// The stave's opening modifiers own everything left of the note start x: clef, key,
		// time, and a begin-repeat's bars, which on a multi-stave system a connector carries
		// straight up through the band this text sits in (no lift can clear a line that spans
		// the whole gap). A tab annotation is CENTERED on its note (see placeColumn), so
		// over a measure's first note its left half reaches back into that area and prints
		// through the sign. Bound note-anchored text on the left by the note area, but not on
		// the right by the barline: a trailing "rit." on a measure's last note is supposed to
		// overrun it, so the right bound is the page, which the viewport nudge below owns.
		// Only note-anchored text: a caller passing an explicit x (the segno/coda at the
		// stave's left edge, the "Nx" on the closing barline) is stating where it wants to be.
		const bounded =
			noteAnchored && !opts.pinnedX
				? this.collisionResolver.nudgeInsideX(
						cleared,
						new Rect(
							stave.getNoteStartX(),
							cleared.y,
							this.scratchViewport.right - stave.getNoteStartX(),
							cleared.h,
						),
						0,
					)
				: cleared;
		// A cross-staff stem spans too far for a vertical lift/drop to clear without
		// carrying the mark past another stave. Move beside its thin column instead.
		const stemmed = this.collisionResolver
			.query(bounded)
			.some((c) => c.other.kind === 'stem')
			? this.collisionResolver.pushRightOf(
					bounded,
					'stem',
					WORDS_NOTE_CLEARANCE,
				)
			: bounded;
		// A mark anchored near the right edge would run off the canvas and be clipped (there's
		// no horizontal crop-growth knob), so pull it back inside: the same treatment a chord
		// diagram at the edge gets.
		let placed = opts.pinnedX
			? bounded
			: this.collisionResolver.nudgeInsideX(
					stemmed,
					this.scratchViewport,
					PAGE_MARGIN_X,
				);
		if (!opts.pinned && placed.x !== cleared.x) {
			placed = this.clearCrossBeam(stave, placed, band, opts);
		}
		if (below) {
			this.reporter.recordAnnotationDrop(stave, placed);
		} else {
			this.reporter.recordAnnotationSpill(stave, placed);
			this.recordAboveMark(stave, placed);
		}
		this.collisionResolver.add({
			rect: placed,
			kind: opts.registerKind ?? 'annotation',
			band,
		});
		return placed;
	}

	/*
	 * Keep an inter-staff mark clear of a between-staves cross-staff beam without
	 * jumping past an open gap on its own stave's side: ignore beams that do not crowd
	 * the mark's ink, nudge into spare room between the stave's own obstacles and the
	 * beam when space allows, and only cross past the beam stack when no gap exists.
	 */
	private clearCrossBeam(
		stave: Stave,
		cleared: Rect,
		band: number | undefined,
		opts: ClearCrossBeamOptions,
	): Rect {
		if (band === undefined) {
			return cleared;
		}
		const inkTop = opts.inkTopOffset ?? 0;
		const inkBottom = opts.inkBottomOffset ?? 0;
		const xPad = opts.sideGap ?? 0;
		const pad = 6;
		const inkHeight = Math.max(1, cleared.h - inkTop - inkBottom);
		const probeAt = (box: Rect) =>
			new Rect(
				box.x - xPad,
				box.y + inkTop - pad,
				box.w + 2 * xPad,
				inkHeight + 2 * pad,
			);
		const queryBeams = (box: Rect) =>
			this.collisionResolver
				.query(probeAt(box))
				.filter(
					(c) =>
						c.other.kind === 'cross-beam' &&
						(c.other.band === undefined || c.other.band === band),
				);
		let hits = queryBeams(cleared);
		if (hits.length === 0) {
			return cleared;
		}
		let out = cleared;
		if (opts.below) {
			const beamTop = Math.min(...hits.map((c) => c.other.rect.y));
			const staffBottom = stave.getYForLine(stave.getNumLines() - 1);
			const ownColumn = this.collisionResolver
				.query(
					new Rect(
						out.x - xPad,
						staffBottom,
						out.w + 2 * xPad,
						Math.max(0, beamTop - staffBottom),
					),
				)
				.filter(
					(c) =>
						(c.other.band === undefined || c.other.band === band) &&
						(!opts.kinds || opts.kinds.includes(c.other.kind)),
				);
			const ownFloor = ownColumn.reduce(
				(max, c) => Math.max(max, c.other.rect.bottom),
				staffBottom,
			);
			const ceiling = ownFloor + pad - inkTop;
			const aboveTargetY = beamTop - pad - (out.h - inkBottom);
			if (aboveTargetY >= ceiling) {
				const candidate = out.translate(0, aboveTargetY - out.y);
				if (queryBeams(candidate).length === 0) {
					return candidate;
				}
			}
			for (let pass = 0; pass < 4 && hits.length > 0; pass++) {
				const beamBottom = Math.max(...hits.map((c) => c.other.rect.bottom));
				const targetY = beamBottom + pad - inkTop;
				if (targetY <= out.y) {
					break;
				}
				out = out.translate(0, targetY - out.y);
				hits = queryBeams(out);
			}
			return out;
		}
		const beamBottom = Math.max(...hits.map((c) => c.other.rect.bottom));
		const staffTop = stave.getYForLine(0);
		const ownColumn = this.collisionResolver
			.query(
				new Rect(
					out.x - xPad,
					beamBottom,
					out.w + 2 * xPad,
					Math.max(0, staffTop - beamBottom),
				),
			)
			.filter(
				(c) =>
					(c.other.band === undefined || c.other.band === band) &&
					(!opts.kinds || opts.kinds.includes(c.other.kind)),
			);
		const ownCeiling = ownColumn.reduce(
			(min, c) => Math.min(min, c.other.rect.y),
			staffTop,
		);
		const floorY = ownCeiling - pad - (out.h - inkBottom);
		const belowTargetY = beamBottom + pad - inkTop;
		if (belowTargetY <= floorY) {
			const candidate = out.translate(0, belowTargetY - out.y);
			if (queryBeams(candidate).length === 0) {
				return candidate;
			}
		}
		for (let pass = 0; pass < 4 && hits.length > 0; pass++) {
			const beamTop = Math.min(...hits.map((c) => c.other.rect.y));
			const targetY = beamTop - pad - (out.h - inkBottom);
			if (targetY >= out.y) {
				break;
			}
			out = out.translate(0, targetY - out.y);
			hits = queryBeams(out);
		}
		return out;
	}

	/*
	 * Draw the <bracket> and <dashes> spans: a horizontal line over (or under) the notes each
	 * one covers, stroked solid, dashed or dotted as its line-type says, terminating in the
	 * hook its `line-end` names. A hook points toward the staff by default ('down' above the
	 * staff), which is what makes a bracket read as enclosing the passage rather than as a
	 * stray rule.
	 *
	 * Drawn straight on the context rather than as a vexflow element: TextBracket, the nearest
	 * thing vexflow has, hooks only its stop end and only downward, so it can draw none of the
	 * five bracket forms MusicXML spells out. Placement starts on vexflow's own above/below-stave
	 * text line. They are drawn in the finish pass, after the per-system collision index has
	 * been cleared, so a below-stave line uses a scoped resolver to drop under any words that
	 * were pushed onto its row.
	 * ponytail: 'arrow' draws the same tick 'down' does; an arrowhead needs its own path and no
	 * fixture asks for one.
	 */
	drawDirectionLines(
		lines: readonly DirectionLineTask[],
		lyricObstacles?: (stave: Stave) => readonly Rect[],
		ownerOf?: (
			stave: Stave,
		) => { part?: string; staff?: number; measureIndex?: number } | undefined,
	): void {
		for (const {
			span,
			start,
			stop,
			stave: taskStave,
			leftX,
			rightX,
		} of lines) {
			const stave = taskStave ?? start?.getStave() ?? stop?.getStave();
			if (!stave) {
				continue;
			}
			const rawLeft = leftX ?? start?.getAbsoluteX();
			const rawRight =
				rightX ??
				(stop ? stop.getAbsoluteX() + stop.getGlyphWidth() : undefined);
			if (rawLeft === undefined || rawRight === undefined) {
				continue;
			}
			let left = rawLeft;
			let right = rawRight;
			// A hook drops toward the staff from an above-stave line and rises toward it from a
			// below-stave one, so the whole bracket flips with its placement.
			const toward = span.above ? 1 : -1;
			const startLen = span.startEndLength ?? DIRECTION_LINE_HOOK;
			const stopLen = span.stopEndLength ?? DIRECTION_LINE_HOOK;
			const hookOf = (end: LineEnd, len: number): number =>
				end === 'up' || end === 'down'
					? (end === 'up' ? -1 : 1) * toward * len
					: 0;
			const riseOf = (end: LineEnd, len: number): number => {
				if (end === 'both') {
					return len;
				}
				if (end === 'arrow') {
					return Math.max(5, Math.min(12, len)) * 0.55;
				}
				const hook = hookOf(end, len);
				return hook < 0 ? -hook : 0;
			};
			// A <dashes> span, or a dashed/dotted hookless-start <bracket> (e.g. "sul G - - - ┐"
			// or "poco accel. - - - ┐", Behind Bars pp. 185, 492-493), starting on a word
			// continues inline after the word on its line rather than floating above or below it.
			const continuesWord =
				start !== undefined &&
				(span.kind === 'dashes' ||
					(span.startEnd === 'none' && span.dash !== null));
			const leadingWord = continuesWord
				? (span.above
						? (this.aboveWords.get(stave) ?? [])
						: (this.belowWords.get(stave) ?? [])
					).find((rect) => left >= rect.x - 2 && left <= rect.right + 2)
				: undefined;
			const naturalY = span.above
				? stave.getYForTopText(DIRECTION_LINE_TEXT_LINE)
				: stave.getYForBottomText(DIRECTION_LINE_TEXT_LINE);
			let y = naturalY;
			if (leadingWord) {
				left = leadingWord.right + DIRECTION_LINE_WORD_GAP;
				// Align with the lowercase x-height middle of the word (about 28% up from baseline).
				y = leadingWord.bottom - leadingWord.h * 0.28;
			} else if (!span.above) {
				const topRise = Math.max(
					riseOf(span.startEnd, startLen),
					riseOf(span.stopEnd, stopLen),
				);
				const scoped = new CollisionResolver(this.scratchViewport, {});
				for (const rect of this.belowWordsOn(stave)) {
					scoped.add({ rect, kind: 'annotation' });
				}
				for (const rect of lyricObstacles?.(stave) ?? []) {
					scoped.add({ rect, kind: 'lyric' });
				}
				const placed = scoped.dropClear(
					new Rect(
						left,
						naturalY - topRise,
						Math.max(1, right - left),
						Math.max(1, topRise),
					),
					WORDS_NOTE_CLEARANCE,
					{},
				);
				y = placed.y + topRise;
			}
			if (span.kind === 'dashes' && stop) {
				const stopStave = stop.checkStave();
				const stopX = stop.getAbsoluteX();
				const endingDynamic = this.dynamicsOn(stopStave).find(
					(dyn) =>
						dyn.x < right &&
						dyn.right > stopX &&
						y >= dyn.y - 4 &&
						y <= dyn.bottom + 4,
				);
				if (endingDynamic) {
					right = Math.min(right, endingDynamic.x - DIRECTION_LINE_WORD_GAP);
				}
			}
			// Drop degenerate segments that have no horizontal room left past a leading word.
			if (right <= left) {
				continue;
			}
			RecordingCanvasContext.withVoice(this.context, span.voice ?? null, () => {
				this.context.openGroup(
					span.kind === 'dashes' ? 'vexml-dashes' : 'vexml-bracket',
				);
				try {
					this.context.save();
					this.context.setStrokeStyle(span.color ?? this.notationColor);
					this.context.setFillStyle(span.color ?? this.notationColor);
					this.context.setLineWidth(this.appearance.lineWidth(span.kind) ?? 1);
					if (span.dash) {
						this.context.setLineDash(span.dash);
					}
					this.context.beginPath();
					const startHook = hookOf(span.startEnd, startLen);
					if (startHook) {
						this.context.moveTo(left, y + startHook);
						this.context.lineTo(left, y);
					} else {
						this.context.moveTo(left, y);
					}
					this.context.lineTo(right, y);
					const stopHook = hookOf(span.stopEnd, stopLen);
					if (stopHook) {
						this.context.lineTo(right, y + stopHook);
					}
					this.context.stroke();
					this.context.closePath();

					// Double-sided ticks (`line-end="both"`) and arrowheads (`line-end="arrow"`)
					// stroke solid so dashed lines still have crisp endpoints.
					const drawSpecialEnd = (
						end: LineEnd,
						x: number,
						len: number,
						isStart: boolean,
					) => {
						if (end !== 'both' && end !== 'arrow') {
							return;
						}
						this.context.setLineDash([]);
						this.context.beginPath();
						if (end === 'both') {
							this.context.moveTo(x, y - len);
							this.context.lineTo(x, y + len);
						} else {
							const headLen = Math.max(5, Math.min(12, len));
							const headHalf = headLen * 0.55;
							const backX = isStart ? x + headLen : x - headLen;
							this.context.moveTo(backX, y - headHalf);
							this.context.lineTo(x, y);
							this.context.lineTo(backX, y + headHalf);
						}
						this.context.stroke();
						this.context.closePath();
					};
					drawSpecialEnd(span.startEnd, left, startLen, true);
					drawSpecialEnd(span.stopEnd, right, stopLen, false);
					this.context.restore();
				} finally {
					this.context.closeGroup();
				}
			});
			const maxExtent = Math.max(
				DIRECTION_LINE_HOOK,
				span.startEnd !== 'none' ? startLen : 0,
				span.stopEnd !== 'none' ? stopLen : 0,
			);
			this.reporter.growPageTop(y - maxExtent);
			this.reporter.growPageBottom(y + maxExtent);
			if (span.kind === 'bracket') {
				const owner = ownerOf?.(stave);
				if (
					owner?.part !== undefined &&
					owner.staff !== undefined &&
					owner.measureIndex !== undefined
				) {
					const startHook = hookOf(span.startEnd, startLen);
					const stopHook = hookOf(span.stopEnd, stopLen);
					const topY = Math.min(
						y - 2,
						y + startHook,
						y + stopHook,
						span.startEnd === 'both' ? y - startLen : y,
						span.stopEnd === 'both' ? y - stopLen : y,
					);
					const bottomY = Math.max(
						y + 2,
						y + startHook,
						y + stopHook,
						span.startEnd === 'both' ? y + startLen : y,
						span.stopEnd === 'both' ? y + stopLen : y,
					);
					this.geometry.addMarking({
						kind: 'barre',
						rect: new Rect(
							left,
							topY,
							Math.max(1, right - left),
							Math.max(DIRECTION_LINE_HOOK, bottomY - topY),
						),
						part: owner.part,
						staff: owner.staff,
						measureIndex: owner.measureIndex,
						source: span.source ?? null,
						curve: null,
						glyph: null,
					});
				}
			}
		}
	}
}

// Tempo and above-stave words sit underneath volta ending brackets (Behind Bars p. 520),
// so they clear everything except 'volta' and let observeVoltaLift raise the bracket above them.
const UNDER_VOLTA_CLEAR_KINDS: CollisionKind[] = [
	'note',
	'tie',
	'annotation',
	'tempo',
	'lyric',
];

// Above-stave text (rehearsal marks, chord symbols, navigation signs) clears notes, ties,
// tempo/words, volta brackets, and other placed text, but NOT chord diagrams: a diagram
// deliberately draws on top of any text it shares a spot with. All nudge logic funnels
// through the CollisionResolver; see AGENTS.md, "Collisions and nudges".
const TEXT_CLEAR_KINDS: CollisionKind[] = [...UNDER_VOLTA_CLEAR_KINDS, 'volta'];

// Dynamics (and their inline qualifiers) stay closer to the stave than lyrics and volta
// brackets; below-stave lyrics drop beyond them on the next pass instead (Behind Bars p. 468).
const DYNAMIC_CLEAR_KINDS: CollisionKind[] = [
	'note',
	'tie',
	'annotation',
	'tempo',
];

// A words direction also clears the hairpins on its side of the stave, which the previous
// pass placed (see DrawPassOptions.hairpinBands). A dynamic doesn't: it shares the
// hairpin's line, at the end the wedge opens from or closes onto.
const WORDS_CLEAR_KINDS: CollisionKind[] = [...TEXT_CLEAR_KINDS, 'hairpin'];

// A dynamic that sets a sustained LEVEL rather than accenting one note: any run of p's or
// f's, plus mp/mf. These stay in force until the next one, so an immediate restatement of
// the level already sounding is redundant and doesn't print. Everything else (sfz, fp, rfz,
// fz, an <other-dynamics>) marks a single note and always prints, however often it repeats.
const SUSTAINED_DYNAMIC = /^(p+|f+|mp|mf)$/;

// How far a restatement of the sounding level can be from the last one printed and still
// count as redundant, in measures. GuitarPro exports the level on EVERY measure, which this
// swallows; a composer restating a dynamic further along (Schumann re-marking `p` at a new
// stanza after the voice has rested) is a fresh reminder to the player and prints.
const DYNAMIC_RESTATE_GAP = 1;

// The SMuFL glyphs of the two navigation signs. They engrave as music, not as text: a
// segno is a symbol a player recognizes by shape, so spelling it "Segno" would not do.
const NAVIGATION_GLYPHS: Record<'segno' | 'coda', string> = {
	segno: '\uE047',
	coda: '\uE048',
};

// Number of repeated wiggle glyphs drawn for a `<barline><wavy-line>` continuation mark.
const BARLINE_WAVY_LINE_SEGMENTS = 3;

// How far a string's left edge sits left of its anchor x, for an alignment on that x.
function alignOffsetOf(
	align: 'left' | 'center' | 'right' | null | undefined,
	w: number,
): number {
	if (align === 'center') {
		return w / 2;
	}
	return align === 'right' ? w : 0;
}

// The face drawWords types a beside-stave string in. A words directive gets the text font
// as its document formats it; a dynamics marking gets the notation font (SMuFL glyphs are
// not text) at its own larger size, so it engraves as music.
type SideTextStyle = {
	font: string;
	size: number;
	italic: boolean;
	/** Bold weight. Absent means normal. */
	bold?: boolean;
	/** How many lines run under the string. Absent means none. */
	underline?: number;
	overline?: number;
	lineThrough?: number;
	letterSpacing?: number;
	lineHeight?: number;
	dir?: TextFormat['dir'];
	/** The shape drawn around the string. Absent means none. */
	enclosure?: EnclosureShape;
	/** Degrees clockwise the string turns. Absent means upright. */
	rotation?: number;
	/** Reflect vertically about the box's center (used for below-stave principal-voice hooks). */
	flipY?: boolean;
	color?: string;
	/** Where the string sits relative to its anchor x. Default 'left': a directive is a
	 * phrase reading rightward from its note; a dynamic centers on its notehead, and a
	 * repeat-times label ends at the barline it labels. */
	align?: 'left' | 'center' | 'right';
	/** Text alignment on a followed default-y, before collision clearance. */
	valign?: TextFormat['valign'];
	/** Side clearance the string keeps from other marks it would otherwise abut (see
	 * ClearOptions.xMargin). 0 when absent. */
	sideGap?: number;
	/** Whether the string also clears hairpins (see WORDS_CLEAR_KINDS). */
	clearsHairpins?: boolean;
	/** Whether the string clears lyrics (true by default; false for dynamics and their inline
	 * qualifiers, which stay closer to the stave while lyrics drop beyond them). */
	clearsLyrics?: boolean;
	/** Whether a note or mark merely near an above-stave string, short of touching it, still
	 * lifts it the full clearance (ClearOptions.yMargin): a dynamic's descender sat on a cue
	 * stem tip that stopped just under its box. Below the stave a dynamic keeps to the middle
	 * of the gap between staves, so only an overlap drops it. Off by default. */
	keepsGap?: boolean;
	/** Whether an above-stave string sits underneath volta ending brackets (Behind Bars p. 520)
	 * and lifts the bracket above it on the next pass. */
	underVolta?: boolean;
	/** A subito qualifier shares the row of the dynamic from its direction. */
	besideDynamic?: Rect;
	/** The ink's height, when it is not the font size: a lone SMuFL glyph is far shorter
	 * than its em, and a box that tall would push neighbors needlessly far. Absent means
	 * the font size. */
	inkHeight?: number;
	/** Whether the ink hangs down from the baseline rather than standing on it, as a
	 * below-stave SMuFL glyph does. Absent means it stands on it. */
	hangs?: boolean;
	/** True when `anchor` is a sub-beat interpolated x (still note-anchored for clearance). */
	subBeatAnchored?: boolean;
	/** Where the document puts the string (see ScoreReader.positionOf), followed under
	 * DirectionPlacerOptions.documentPositions. Absent or null means it sets none. */
	position?: DocumentPosition | null;
};

/** Resolved sub-beat interpolation target for an offset landing between notes. */
export type SubBeatTarget = {
	nextAnchor?: StaveNote | TabNote;
	fraction: number;
};

/**
 * One measure's metronome mark(s): the rate from a `<beat-unit>` metronome, the note-group
 * relation from a `<metronome-note>` one, or both. At least one is non-null.
 */
export type TempoTask = {
	/** The `<direction>` holding this metronome, matched against preceding tempo words. */
	direction?: Direction;
	tempo: TempoMark | null;
	/** Marks drawn as note glyphs after the bpm mark, left to right. */
	modulations: TempoModulation[];
	/** Which part of the mark sits on its anchor; the first mark's `justify`. */
	justify: 'left' | 'center' | 'right' | null;
	/** The first mark's document position (see ScoreReader.positionOf). Absent or null
	 * means it sets none. */
	position?: DocumentPosition | null;
	format?: TextFormat;
	/** Offset-shifted anchor note when `<direction><offset>` moves the tempo mid-bar. */
	anchor?: StaveNote | TabNote;
	subBeat?: SubBeatTarget;
	/** Underlying mdom `<direction>` element carrying this tempo mark. */
	source?: MElement;
};

/** A queued chord symbol (or fret diagram) and what to print there. */
export type HarmonyTask = {
	// A notation note when the part has a notation stave, else the tab note, so a
	// tab-only part still prints its chord symbols.
	staveNote: StaveNote | TabNote;
	subBeat?: SubBeatTarget;
	/** Target stave when `<harmony><staff>` routes the symbol or frame to a specific staff. */
	stave?: Stave;
	text: string;
	symbol: HarmonySymbol;
	frame: ChordFrame | null;
	// The side a plain-text symbol prints on; a chord diagram always stands above.
	placement: Placement;
	source: Harmony;
	/** The <harmony>'s document position (see ScoreReader.positionOf), followed for the
	 * plain-text symbol. Absent or null means it sets none. */
	position?: DocumentPosition | null;
	framePosition?: DocumentPosition | null;
	color?: string | null;
	format?: TextFormat;
};

/** A queued words direction, drawn on its stave's `placement` side at the laid-out x of
 * the note it applies to. */
const COMPOUND_DYNAMIC_GAP = 4;
const COMPOUND_DYNAMIC_SPACE_PAD = 2;

interface CompoundRehearsalOptions {
	anchorX?: number;
}

interface CompoundRunsOptions {
	align: 'left' | 'center' | 'right';
	centerOnDynamic: boolean;
	kinds: CollisionKind[];
	keepsGap?: boolean;
	underVolta?: boolean;
	subBeatAnchored?: boolean;
}

type CompoundRun = {
	kind: 'dynamic' | 'word';
	text: string;
	rawText: string;
	font: { family: string; size: number; weight: string; fontStyle: string };
	color: string;
	textHeight: number;
	underline?: number;
	overline?: number;
	lineThrough?: number;
	letterSpacing?: number;
	lineHeight?: number;
	dir?: TextFormat['dir'];
	rotation?: number;
	enclosure?: EnclosureShape;
	voice?: PaintVoice;
	dynamicTask?: DynamicsTask;
	wordTask?: WordsTask;
};

export type WordsTask = {
	source?: MElement;
	/** The `<direction>` holding this `<words>` element, for grouping compound runs. */
	direction?: Direction;
	/** Document-order index within its `<direction>` across `<words>` and `<dynamics>`. */
	directionOrder?: number;
	dynamicDirection?: Direction;
	/** Bare `sub.`/`subito` written before a dynamic, kept to its right per Behind Bars p. 107. */
	subitoAfterDynamic?: boolean;
	/** The `<direction>` holding this word when a `<metronome>` follows it inline. */
	tempoDirection?: Direction;
	stave: Stave;
	text: string;
	/** The text is a SMuFL glyph (an <other-direction smufl>), drawn in the notation font.
	 * Absent means it is words. */
	glyph?: boolean;
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	placement: Placement;
	/* The direction falls on the bar's first beat (see wordsAnchor). Absent means it doesn't. */
	opensBar?: boolean;
	/* The direction falls at the bar's end, so it ends at the right barline. Absent means it
	 * doesn't. */
	closesBar?: boolean;
	/* The barline closing words end before, so they clear its ink. Absent means a plain line. */
	closingBar?: ClosingBar;
	/* The words are a directive (an <attributes><directive> or direction@directive="yes"), so
	 * they sit left of the first note, aligned with the time signature. Absent means they don't. */
	directive?: boolean;
	/* The words are a tempo indication (paired with <sound tempo> or <metronome>), so they
	 * default to bold roman type larger than ordinary text unless explicitly formatted. */
	tempo?: boolean;
	/* The <words> element carries an explicit font-size attribute, so its scale applies to
	 * WORDS_FONT_SIZE rather than TEMPO_WORDS_FONT_SIZE. */
	explicitSize?: boolean;
	/** The <words> element's formatting. Absent means the document asks for none. */
	format?: TextFormat;
	/** The <words> element's document position (see ScoreReader.positionOf). Absent or null
	 * means it sets none. */
	position?: DocumentPosition | null;
	voice?: PaintVoice;
};

/** A queued `<barline><fermata>`: the part stave it sits over (the top one) or under (the
 * bottom one, when inverted) and the edge or middle divider of that stave's measure it holds. */
export type BarlineFermataTask = {
	stave: Stave;
	location: 'left' | 'right' | 'middle';
	shape: string;
	inverted: boolean;
	fermata?: MElement;
	color?: string | null;
	source?: MBarline;
};

/** A queued `<barline><wavy-line>`: the part stave it sits over or under, its barline edge
 * or middle divider, glyph, optional color, and document position. */
export type BarlineWavyLineTask = {
	stave: Stave;
	location: 'left' | 'right' | 'middle';
	placement: Placement;
	glyph: string;
	color: string | null;
	position: DocumentPosition | null;
	source?: MBarline;
};

/** A queued dynamics marking: a words task plus whether the marking spells out of SMuFL's
 * dynamic letters (and so engraves as glyphs in the notation font). */
export type DynamicsTask = {
	source?: MElement;
	direction?: Direction;
	/** Document-order index within its `<direction>` across `<words>` and `<dynamics>`. */
	directionOrder?: number;
	stave: Stave;
	text: string;
	glyph: boolean;
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	placement: Placement;
	/** The <dynamics> element's formatting. Absent means the document asks for none. */
	format?: TextFormat;
	/** The <dynamics> element's document position (see ScoreReader.positionOf). Absent or
	 * null means it sets none. */
	position?: DocumentPosition | null;
	voice?: PaintVoice;
};

/** A queued symbol-style direction: the SMuFL string it engraves, centered on its note. */
export type SymbolTask = {
	stave: Stave;
	/** The lower stave of a grand-staff pair when a damping sign sits between the two staves. */
	lowerStave?: Stave;
	glyph: string;
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	placement: Placement;
	/** The damping sign falls on beat 1 of its measure, so on a centered whole-measure rest
	 * it sits just after the opening barline instead of centered over the rest. */
	opensBar?: boolean;
	/** Anchor at the right edge of the notehead instead of its center (principal-voice closing
	 * hooks that trail the last note of a phrase). */
	anchorEnd?: boolean;
	/** Invert the glyph vertically when placed below the stave (principal-voice hooks). */
	flipBelow?: boolean;
	voice?: PaintVoice;
	color?: string | null;
};

/** A queued <harp-pedals> diagram: the glyph string, divider included. */
export type HarpPedalTask = {
	stave: Stave;
	/** The lower stave of a grand-staff pair when the diagram sits between the two staves. */
	lowerStave?: Stave;
	glyphs: string;
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	placement: Placement;
	/** The <harp-pedals> element's document position (see ScoreReader.positionOf). Absent
	 * or null means it sets none. */
	position?: DocumentPosition | null;
	voice?: PaintVoice;
	color?: string | null;
};

/** A queued percussion pictogram, accordion registration or scordatura, drawn on its
 * stave's `placement` side at the laid-out x of the note it applies to. */
export type PictogramTask = {
	stave: Stave;
	symbol: Pictogram;
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	placement: Placement;
	voice?: PaintVoice;
	color?: string | null;
};

/** Where a bare `<figured-bass><figure><extend/>` stops within its measure. */
export type FiguredBassExtendEndTarget = {
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	beforeLead?: boolean;
};

/** A queued `<image>` direction with its decoded image, optional MusicXML dimensions in tenths
 * (= px), alignment, and optional document position. */
export type ImageTask = {
	stave: Stave;
	image: LoadedImage;
	width: number | null;
	height: number | null;
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	placement: Placement | null;
	position: DocumentPosition | null;
	halign: 'left' | 'center' | 'right' | null;
	valign: 'top' | 'middle' | 'bottom' | null;
	voice?: PaintVoice;
};

/** A queued <figured-bass> stack. `figures` is the whole stack, top row first; it draws as
 * one row per figure under (or over) its bound stave. */
export type FiguredBassTask = {
	stave: Stave;
	/** Stable staff key (`<partIndex>:<staffNumber>`) for cross-barline/system extenders. */
	staffKey?: string;
	figures: readonly FiguredBassFigure[];
	anchor: StaveNote | TabNote | undefined;
	subBeat?: SubBeatTarget;
	placement?: Placement | null;
	extendEnd?: FiguredBassExtendEndTarget;
	/** The stack's document position (see ScoreReader.positionOf), which its top figure
	 * takes; the rest stack off it. Absent or null means it sets none. */
	position?: DocumentPosition | null;
	color?: string | null;
	format?: TextFormat;
};

/** A <bracket>/<dashes> span with its endpoint notes as drawn; undefined when an endpoint
 * sits on a hidden staff. */
export type DirectionLineTask = {
	span: DirectionLineSpan;
	start: StaveNote | undefined;
	stop: StaveNote | undefined;
	/** Stave hosting this segment when split across a system break. */
	stave?: Stave;
	/** Explicit left x for a continuation segment starting at a system's note area. */
	leftX?: number;
	/** Explicit right x for a segment running to a system's closing barline. */
	rightX?: number;
};

/*
 * One measure column's direction inputs, snapshotted from the measure loop at each call:
 * the annotation tasks queued while the column's staves and notes were built, plus the
 * measure-level facts behind the marks printed once over the column's top stave.
 */
export interface DirectionColumn {
	measureIndex: number;
	systemIndex: number;
	/** Whether this column opens a system (affecting system-opening repeat-sign tempo alignment). */
	isSystemStart: boolean;
	/** The system's top stave at this column, where measure-level marks print; undefined
	 * until a stave exists. */
	topStave: Stave | undefined;
	/** The first part's measure: a rehearsal or navigation mark belongs to the measure
	 * rather than to one part (every part carries the same one), so it's read from the
	 * first part like the barline decorations. */
	measure: Measure | undefined;
	/** Resolves an mdom note to its laid-out StaveNote or TabNote, for offset-anchored measure marks. */
	resolveNote?: (note: Note) => StaveNote | TabNote | undefined;
	/** The printed "Nx" label of a repeat played more than twice, or null. */
	repeatTimesLabel: string | null;
	fermatas: readonly BarlineFermataTask[];
	wavyLines?: readonly BarlineWavyLineTask[];
	/** Formatted x of each `<barline location="middle">` BarNote in this column. */
	midBarlineX?: ReadonlyMap<MBarline, number>;
	words: readonly WordsTask[];
	dynamics: readonly DynamicsTask[];
	symbols: readonly SymbolTask[];
	pictograms: readonly PictogramTask[];
	images?: readonly ImageTask[];
	figuredBasses: readonly FiguredBassTask[];
	/** Each visible stave in this column keyed by `<partIndex>:<staffNumber>`, so open
	 * figured-bass extenders track their stave across empty bars and system breaks. */
	staveByStaffKey?: ReadonlyMap<string, Stave>;
	harpPedals: readonly HarpPedalTask[];
	harmonies: readonly HarmonyTask[];
	tempos: ReadonlyArray<{ stave: Stave } & TempoTask>;
	/** Tab staves opening the score with a `<capo>`, printed "Capo N" over their left edge. */
	capos: ReadonlyArray<{ stave: Stave; fret: number }>;
}

/*
 * The bookkeeping the draw pass keeps for itself while directions land, handed over as a
 * narrow structural view: stave→row resolution lives with the pass's pending registry, and
 * the page crop grows with the rest of its page state.
 */
export interface DirectionReporter {
	/** Which stave row (of the current measure column) a stave sits on: the collision
	 * band its text registers under. */
	rowOf(stave: Stave): number | undefined;
	/** Which part and 1-based staff number own `stave`, for recording hit-testable markings. */
	ownerOf?(stave: Stave): { part: string; staff: number } | undefined;
	/** How far an above-stave annotation reached over its stave, so pass two opens the gap
	 * to the stave above wide enough to hold it. */
	recordAnnotationSpill(stave: Stave, rect: Rect): void;
	/** The below-stave mirror of recordAnnotationSpill: how far a below-stave annotation
	 * reached under its stave (also grows the page and system bottoms). */
	recordAnnotationDrop(stave: Stave, rect: Rect): void;
	/** A below-stave dynamic (or its inline qualifier) landed at `rect` on `stave` in
	 * `system`: have any lyrics on that stave hang clear of it on the next pass. */
	dropLyricsBelow(system: number, stave: Stave, rect: Rect): void;
	/** Ink that reached `top`: keeps the page crop above it. */
	growPageTop(top: number): void;
	/** Ink that reached `bottom`: keeps the page crop below it. */
	growPageBottom(bottom: number): void;
}

export interface DirectionPlacerOptions {
	/** The face beside-stave text is typed in. */
	labelFont: string;
	/** Type text in the face its document names, over labelFont (Config.documentFonts).
	 * Absent means labelFont alone. */
	documentFonts?: boolean;
	/** Whether a mark's own default-y, relative-x and relative-y place it
	 * (Config.layout.documentLayout): 'follow' takes the document's position as the mark's
	 * natural one and still clears it of what is placed, 'strict' pins it there. Absent
	 * ignores the document's positions. */
	documentPositions?: 'follow' | 'strict';
	/** The SMuFL face for markings that engrave as music (dynamics, segno/coda,
	 * pictograms). */
	notationFont: string;
	notationColor: string;
	textColor: string;
	/** The drawable region of the scratch canvas; a mark anchored near its right edge is
	 * nudged back inside rather than clipped. */
	scratchViewport: Rect;
	/** The document's line widths for brackets, dashes and enclosures. Absent means vexml's
	 * own. */
	appearance?: Appearance;
}

interface ClearCrossBeamOptions {
	below: boolean;
	kinds?: CollisionKind[];
	sideGap?: number;
	inkTopOffset?: number;
	inkBottomOffset?: number;
}
