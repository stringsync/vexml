import type { Chord, Note } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Font,
	GraceNote,
	type PedalMarking,
	type RenderContext,
	type Stave,
	type StaveNote,
	type StaveTie,
	type StemmableNote,
	TabNote,
	Tuplet,
	type Voice,
} from 'vexflow/core';
import type { Appearance, GlyphType } from './appearance';
import { AttributedClefNote } from './attributed-clef-note';
import { type ClosingBar, closingBarlineInset } from './barline-widths';
import { type Collidable, CollisionResolver } from './collision-resolver';
import {
	DIRECTION_LINE_WORD_GAP,
	HAIRPIN_BARLINE_STOP_MAX_SPACES,
	HAIRPIN_CHAIN_GAP,
	HAIRPIN_DYNAMIC_GAP,
	OTTAVA_TEXT_LINE,
	PEDAL_BOTTOM_MARGIN,
	PEDAL_BOTTOM_TEXT_LINE,
	PEDAL_INK_RISE,
	TECHNICAL_ROW_GAP,
	WORDS_NOTE_CLEARANCE,
} from './constants';
import { CrispCurve } from './crisp-curve';
import { DashedTie } from './dashed-tie';
import type {
	DirectionLineEnd,
	DirectionLineTask,
	DirectionPlacer,
	MovedDirectionLine,
} from './direction-placer';
import { DisplayTuplet } from './display-tuplet';
import type { GeometryCollector } from './geometry-collector';
import type { Hairpin } from './hairpin';
import { Ink } from './ink';
import { curveBounds, type MarkingCurve, wedgeBounds } from './marking';
import { MidKeyNote } from './mid-key-note';
import { OttavaBracket } from './ottava-bracket';
import type { PaintVoice } from './paint-op';
import { RecordingCanvasContext } from './recording-canvas-context';
import type {
	DirectionLineSpan,
	OctaveShiftSpan,
	PedalMark,
	WedgeMark,
} from './score-reader';
import { SingleSlide } from './single-slide';
import { SlurNesting } from './slur-nesting';
import { type SpanEnd, type SpanScope, WHOLE_SCORE } from './span-scope';
import type { SpannerBuilder } from './spanner-builder';
import type { SpillTracker } from './spill-tracker';
import { StaveArticulation } from './stave-articulation';
import { TabBend } from './tab-bend';
import { drawTabHammerPullLabel } from './tab-hammer-pull-label';
import { TabMark } from './tab-mark';
import { TabTextAnnotation } from './tab-text-annotation';
import { TabTremolo } from './tab-tremolo';
import { TechnicalAnnotation } from './technical-annotation';
import { TrillLine } from './trill-line';
import type { VoiceTranslator } from './voice-translator';
import { pairWedges } from './wedge-pairs';

/*
 * The whole-pass endpoint registries handed to resolve(), snapshotted once every note is
 * placed: each spanner looks its lead notes up here to find the drawn note its endpoints
 * landed on: the notation map for ties/slurs/wedges/pedals, the tab map for
 * hammer-ons/pull-offs and slides.
 */
export interface SpannerAnchors {
	byLead: Map<Note, StaveNote>;
	byTabLead: Map<Note, TabNote>;
	byTabGhost?: Map<Note, StemmableNote>;
}

/*
 * The bookkeeping the draw pass keeps for itself while the spanners land, handed over as
 * a narrow structural view: the note obstacles come from the pass's own note
 * measurements, and the page crop grows with the rest of its page state.
 */
export interface SpannerReporter {
	/** The collision obstacle for a drawn note: a box from its top (notehead ∪
	 * beam-extended stem tip ∪ above articulations) to its bottom, one notehead wide:
	 * what a pedal band or ottava label has to drop/lift clear of. */
	noteObstacle(note: StaveNote): Rect;
	/** The lyric boxes pinned on `stave`, for hairpins and slurs resolving after the note pass. */
	lyricObstacles(stave: Stave, placement?: 'above' | 'below'): readonly Rect[];
	/** A slur bows `bottom` below the stave of `row` in `system`, over its lyrics: have the
	 * verse hang clear of it on the next pass. */
	dropLyricsBelow(
		system: number,
		row: number,
		stave: Stave,
		bottom: number,
	): void;
	/** A slur bows `top` above the stave of `row` in `system`, under its above-stave lyrics:
	 * have the verse lift clear of it on the next pass. */
	raiseLyricsAbove?(
		system: number,
		row: number,
		stave: Stave,
		top: number,
	): void;
	/** Ink that reached `top`: keeps the page crop above it. */
	growPageTop(top: number): void;
	/** Ink that reached `bottom`: keeps the page crop below it. */
	growPageBottom(bottom: number): void;
	/** Ink that reached `bottom` on the current system: grows both the page crop and the
	 * system's content bottom so the following system starts clear of it. */
	growSystemBottom?(bottom: number): void;
}

/*
 * Resolves and draws the whole-score spanners once every note is placed: ties, slurs, tab
 * hammer-ons/pull-offs and slides, glissandos, ottava brackets, direction lines, trill
 * extensions, wedges, and pedals. A spanner's endpoints can sit in different measures, so
 * none of them can be built inside the measure loop: the loop records each measure's
 * chords, markers, and staves in here, and resolve() runs after the last one. One
 * instance lives and dies with its DrawPass.
 */
export class SpannerResolver {
	private readonly octaveShiftSpans: readonly OctaveShiftSpan[];
	private readonly directionLineSpans: readonly DirectionLineSpan[];
	private readonly showTabSlideText: boolean;
	private readonly showTabHammerPullText: boolean;
	// The drawable region of the scratch canvas, the bounds each scoped resolver probes in.
	private readonly scratchViewport: Rect;
	private readonly appearance: Appearance;
	private readonly notationFont: string;
	private readonly labelFont: string;
	private readonly noteVoices:
		| ReadonlyMap<StaveNote | TabNote, PaintVoice>
		| undefined;

	private readonly allChords: Chord[] = [];
	// Pedal directions are spanners too (a start..stop pair), collected per measure
	// and resolved over the whole score alongside ties and slurs.
	private readonly allPedals: PedalMark[] = [];
	// Wedge (hairpin) markers, resolved into StaveHairpins over the whole score alongside
	// the pedals: a hairpin can span barlines, so it can't be built per measure.
	private readonly allWedges: WedgeMark[] = [];
	// The same arrangement for tablature staves: hammer-ons/pull-offs also span
	// barlines, so the tab chords accumulate into their own list.
	private readonly allTabChords: Chord[] = [];
	// Which stave row and system every stave built this pass sits on. The measure loop
	// only sees the system being built; the spanners resolve at the end of the pass, over
	// staves from every system, and report the band each one landed in so the next pass
	// can open room for it (see SpillTracker).
	private readonly staveRows = new Map<
		Stave,
		{
			row: number;
			system: number;
			part?: string;
			staff?: number;
			measureIndex?: number;
			closingBar?: ClosingBar;
		}
	>();
	private readonly inlineSignatures = new WeakMap<
		Stave,
		(AttributedClefNote | MidKeyNote)[]
	>();
	private readonly systemOfMeasure: (measureIndex: number) => number;
	// Where each system's chords and markers start in the lists above (see beginSystem).
	private readonly systemStarts = new Map<number, SystemStart>();
	private readonly context: RenderContext;
	private readonly spanners: SpannerBuilder;
	private readonly translator: VoiceTranslator;
	private readonly spill: SpillTracker;
	private readonly directionPlacer: DirectionPlacer;
	private readonly reporter: SpannerReporter;
	private readonly geometry: GeometryCollector | undefined;
	// Per system, the furthest system any spanner starting on it reaches: it stays in the
	// window until that system is drawn.
	private readonly systemReach = new Map<number, number>();
	// Every bow drawn so far, by the stave it bows over: a hairpin clears the slurs and ties
	// on its stave, and a bow wrapping off the end of a system is drawn with the next one.
	private readonly bows = new Map<Stave, Rect[]>();
	// Slurs already placed on each stave row across systems, so a wrapped slur built with a
	// later system still nests cleanly outside shorter slurs drawn on the earlier system.
	private readonly slurNesting = new SlurNesting();
	// Below-stave ottava brackets (e.g. 8vb) drawn so far, by their opening stave: piano
	// pedals sit below all other notation including 8vb brackets (Behind Bars p. 332).
	private readonly belowOttavas = new Map<Stave, Rect[]>();
	// Pedals already placed on a stave row, so simultaneous overlapping pedals stack
	// vertically without colliding (damper above sostenuto, Behind Bars pp. 332–333).
	private readonly placedPedals = new Map<Stave, Rect[]>();
	// Per system, the hairpins a words direction ran into (see observeStackedWords), and the
	// bands that move words along with the line continuing them (see observeMovedLine).
	private readonly stackedHairpins = new Map<number, HairpinBand[]>();
	// Per system, the above-stave ottava brackets an above-stave annotation ran into (see
	// observeStackedOttava).
	private readonly stackedOttavas = new Map<number, HairpinBand[]>();
	// Per system, the above-stave slurs an above-stave words direction ran into (see
	// observeStackedSlur).
	private readonly stackedSlurs = new Map<number, HairpinBand[]>();
	// Append logs for maps that a wrapped spanner can populate on an earlier system during
	// resolveSystem(), so rewind() undoes cross-system additions cleanly instead of leaking
	// stale bows/bands onto settled systems.
	private readonly bowLog: Stave[] = [];
	private readonly belowOttavaLog: Stave[] = [];
	private readonly placedPedalLog: Stave[] = [];
	private readonly stackedHairpinLog: number[] = [];
	private readonly stackedOttavaLog: number[] = [];
	private readonly stackedSlurLog: number[] = [];
	// Per system, how far each trill sign (`tr`) had to lift so its wavy line clears spanned
	// grace notes (see clearTrillLine).
	private readonly liftedTrills = new Map<number, Map<Note, number>>();
	// Painted TAB hammer-pull curves and placed H/P label rects per stave row across systems,
	// so labels clear drawn curves (including wrapped stubs) and staggered voices never overlap.
	private readonly paintedTabCurves = new Map<string | Stave, MarkingCurve[]>();
	private readonly placedTabLabels = new Map<string | Stave, Rect[]>();

	constructor(opts: SpannerResolverOptions) {
		this.context = opts.context;
		this.spanners = opts.spanners;
		this.translator = opts.translator;
		this.spill = opts.spill;
		this.directionPlacer = opts.directionPlacer;
		this.reporter = opts.reporter;
		this.geometry = opts.geometry;
		this.octaveShiftSpans = opts.octaveShiftSpans;
		this.directionLineSpans = opts.directionLineSpans;
		this.showTabSlideText = opts.showTabSlideText;
		this.showTabHammerPullText = opts.showTabHammerPullText ?? false;
		this.scratchViewport = opts.scratchViewport;
		this.systemOfMeasure = opts.systemOfMeasure;
		this.appearance = opts.appearance;
		this.notationFont = opts.notationFont;
		this.labelFont = opts.labelFont ?? 'sans-serif';
		this.noteVoices = opts.noteVoices;
	}

	private voiceOfNote(note: unknown): PaintVoice | null {
		return note
			? (this.noteVoices?.get(note as StaveNote | TabNote) ?? null)
			: null;
	}

	/* How many chords, markers, and resolved spanner entries are recorded, for {@link rewind}. */
	mark(): SpannerMark {
		return {
			chords: this.allChords.length,
			tabChords: this.allTabChords.length,
			pedals: this.allPedals.length,
			wedges: this.allWedges.length,
			slurNesting: this.slurNesting.mark(),
			bows: this.bowLog.length,
			belowOttavas: this.belowOttavaLog.length,
			placedPedals: this.placedPedalLog.length,
			stackedHairpins: this.stackedHairpinLog.length,
			stackedOttavas: this.stackedOttavaLog.length,
			stackedSlurs: this.stackedSlurLog.length,
		};
	}

	/* Forget what was recorded since `mark`, as the redraw records it afresh. */
	rewind(mark: SpannerMark): void {
		this.allChords.length = mark.chords;
		this.allTabChords.length = mark.tabChords;
		this.allPedals.length = mark.pedals;
		this.allWedges.length = mark.wedges;
		this.slurNesting.rewind(mark.slurNesting);
		rewindMapped(this.bows, this.bowLog, mark.bows);
		rewindMapped(this.belowOttavas, this.belowOttavaLog, mark.belowOttavas);
		rewindMapped(this.placedPedals, this.placedPedalLog, mark.placedPedals);
		rewindMapped(
			this.stackedHairpins,
			this.stackedHairpinLog,
			mark.stackedHairpins,
		);
		rewindMapped(
			this.stackedOttavas,
			this.stackedOttavaLog,
			mark.stackedOttavas,
		);
		rewindMapped(this.stackedSlurs, this.stackedSlurLog, mark.stackedSlurs);
	}

	/* Forget what `system` started, reached and stacked, as its redraw settles it afresh. */
	forgetSystem(system: number): void {
		this.systemStarts.delete(system);
		this.systemReach.delete(system);
		this.stackedHairpins.delete(system);
		this.stackedOttavas.delete(system);
		this.stackedSlurs.delete(system);
		this.liftedTrills.delete(system);
		const forgotten = new Set<Stave>();
		for (const [stave, placement] of this.staveRows) {
			if (placement.system === system) {
				this.staveRows.delete(stave);
				this.bows.delete(stave);
				this.belowOttavas.delete(stave);
				this.placedPedals.delete(stave);
				const key = `${placement.system}:${placement.row}`;
				this.paintedTabCurves.delete(key);
				this.placedTabLabels.delete(key);
				this.paintedTabCurves.delete(stave);
				this.placedTabLabels.delete(stave);
				forgotten.add(stave);
			}
		}
		if (forgotten.size > 0) {
			this.slurNesting.forgetStaves(forgotten);
		}
	}

	beginSystem(system: number): void {
		this.systemStarts.set(system, {
			chords: this.allChords.length,
			tabChords: this.allTabChords.length,
			pedals: this.allPedals.length,
			wedges: this.allWedges.length,
		});
	}

	/* Where a freshly built stave sits: its stave row (the collision/spill band its
	 * spanners report under) and its system (what they reserve headroom against). */
	registerStave(
		stave: Stave,
		row: number,
		system: number,
		owner?: {
			part: string;
			staff: number;
			measureIndex: number;
			/** What closes the stave's measure, for a line held to its end to stop before. */
			closingBar?: ClosingBar;
		},
	): void {
		this.staveRows.set(stave, { row, system, ...owner });
	}

	/* The system a drawn note's stave belongs to, -1 for one not registered. */
	private systemOfNote(note: SpanEnd): number {
		const stave = note.getStave();
		return (stave && this.systemOf(stave)) ?? -1;
	}

	/* Which system a registered stave belongs to, or undefined before its part is built. */
	systemOf(stave: Stave): number | undefined {
		return this.staveRows.get(stave)?.system;
	}

	/* The clefs and key signatures drawn between a stave's notes, which ties bow clear of. */
	addInlineSignatures(stave: Stave, voices: readonly Voice[]): void {
		const signatures = voices
			.flatMap((voice) => voice.getTickables())
			.filter(
				(tickable) =>
					tickable instanceof AttributedClefNote ||
					tickable instanceof MidKeyNote,
			);
		if (signatures.length > 0) {
			this.inlineSignatures.set(stave, signatures);
		}
	}

	private signatureRects(stave: Stave): Rect[] {
		return (this.inlineSignatures.get(stave) ?? []).flatMap((note) => {
			if (note instanceof MidKeyNote) {
				return note.accidentalRects();
			}
			const box = note.getBoundingBox();
			return [new Rect(box.getX(), box.getY(), box.getW(), box.getH())];
		});
	}

	/* A drawn notation voice's chords, the pool ties/slurs/wedges resolve their pairs from. */
	addChords(chords: readonly Chord[]): void {
		this.allChords.push(...chords);
	}

	/* The tab counterpart of addChords, feeding the hammer-on/pull-off and slide pairing. */
	addTabChords(chords: readonly Chord[]): void {
		this.allTabChords.push(...chords);
	}

	addPedals(pedals: readonly PedalMark[]): void {
		this.allPedals.push(...pedals);
	}

	addWedges(wedges: readonly WedgeMark[]): void {
		this.allWedges.push(...wedges);
	}

	/*
	 * Build and draw every recorded spanner, resolved over the whole score now that every
	 * note is placed, so a span can cross a barline (its endpoints sit in different
	 * measures). Drawn last, on top of the notes.
	 */
	resolve(anchors: SpannerAnchors): void {
		this.resolveIn(
			{
				chords: this.allChords,
				tabChords: this.allTabChords,
				pedals: this.allPedals,
				wedges: this.allWedges,
				ownPedals: this.allPedals,
			},
			WHOLE_SCORE,
			WHOLE_SCORE,
			anchors,
		);
	}

	/*
	 * Build and draw the spanners `system` completes, now that its notes are placed: every
	 * one whose later end landed on it, and every start no partner can reach anymore. The
	 * builders get the chords back to the oldest system still holding a start that reaches
	 * this one, so a slur across a system break sees the notes it arcs over on both sides.
	 *
	 * Except hairpins, which clear the bows on their stave: a slur wrapping off the end of a
	 * system is drawn with the system it wraps onto, so a system's hairpins wait until every
	 * system its spanners reach is drawn.
	 */
	resolveSystem(system: number, anchors: SpannerAnchors): void {
		const own = this.systemStarts.get(system);
		if (!own) {
			return;
		}
		let reach = system;
		for (const chord of this.allChords.slice(own.chords)) {
			for (const note of chord.notes) {
				reach = Math.max(
					reach,
					this.systemOfMeasure(this.spanners.reach(note)),
				);
			}
		}
		for (const chord of this.allTabChords.slice(own.tabChords)) {
			for (const note of chord.notes) {
				reach = Math.max(
					reach,
					this.systemOfMeasure(this.spanners.reach(note)),
				);
			}
		}
		this.systemReach.set(system, reach);
		const from = this.windowStart(system);
		const start = this.systemStarts.get(from) ?? own;
		const systemOf = (end: SpanEnd) => {
			const stave = end.getStave();
			return (stave && this.staveRows.get(stave)?.system) ?? system;
		};
		const settles = (end: number) =>
			(this.systemReach.get(end) ?? end) === system;
		this.resolveIn(
			{
				chords: this.allChords.slice(start.chords),
				tabChords: this.allTabChords.slice(start.tabChords),
				pedals: this.allPedals.slice(start.pedals),
				wedges: this.allWedges.slice(start.wedges),
				ownPedals: this.allPedals.slice(own.pedals),
			},
			{
				owns: (a, b) => Math.max(systemOf(a), systemOf(b)) === system,
				ownsOpen: (note) =>
					this.systemOfMeasure(this.spanners.reach(note)) === system,
			},
			{
				owns: (a, b) => settles(Math.max(systemOf(a), systemOf(b))),
				ownsOpen: () => false,
			},
			anchors,
		);
	}

	/*
	 * Whether a spanner a later system draws reaches back onto `system`, once it is resolved:
	 * a start it or an earlier system holds whose partner is drawn later, a hairpin or pedal
	 * still waiting for its stop, or an ottava or bracket line running past its end. When none
	 * does, what `system` measured is all its weighing needs.
	 */
	reachesPast(system: number): boolean {
		if (this.windowStart(system + 1) <= system) {
			return true;
		}
		const crosses = (from: Note | undefined, to: Note | undefined) =>
			from !== undefined &&
			to !== undefined &&
			this.systemOfMeasure(from.measure.index) <= system &&
			this.systemOfMeasure(to.measure.index) > system;
		return (
			this.octaveShiftSpans.some((span) =>
				crosses(span.notes[0], span.notes.at(-1)),
			) || this.directionLineSpans.some((span) => crosses(span.from, span.to))
		);
	}

	/*
	 * Whether any spanner crosses into or out of `system` (used when drawing `system` in
	 * isolation for an incremental live edit). Catches both outgoing starts and incoming stops
	 * whose partner sits on an earlier undrawn system.
	 */
	hasBoundarySpan(system: number): boolean {
		if (this.reachesPast(system)) {
			return true;
		}
		const enters = (from: Note | undefined, to: Note | undefined) =>
			from !== undefined &&
			to !== undefined &&
			this.systemOfMeasure(from.measure.index) < system &&
			this.systemOfMeasure(to.measure.index) >= system;
		if (
			this.octaveShiftSpans.some((span) =>
				enters(span.notes[0], span.notes.at(-1)),
			) ||
			this.directionLineSpans.some((span) => enters(span.from, span.to))
		) {
			return true;
		}
		const own = this.systemStarts.get(system);
		if (!own) {
			return false;
		}
		const hasUnbalanced = (
			marks: readonly { type: string; number: string }[],
		) => {
			const open = new Set<string>();
			for (const mark of marks) {
				if (mark.type === 'start') {
					open.add(mark.number);
				} else if (mark.type === 'stop') {
					if (!open.delete(mark.number)) {
						return true;
					}
				} else if (mark.type === 'continue' || mark.type === 'change') {
					if (!open.has(mark.number)) {
						return true;
					}
				}
			}
			return open.size > 0;
		};
		const ownWedges = pairWedges(this.allWedges.slice(own.wedges));
		if (
			ownWedges.open.length > 0 ||
			ownWedges.orphans.length > 0 ||
			hasUnbalanced(this.allPedals.slice(own.pedals))
		) {
			return true;
		}
		const fromEarlier = (partner: { note: Note } | Note | null | undefined) => {
			const note = partner && 'note' in partner ? partner.note : partner;
			return (
				note !== null &&
				note !== undefined &&
				this.systemOfMeasure(note.measure.index) < system
			);
		};
		for (const list of [
			this.allChords.slice(own.chords),
			this.allTabChords.slice(own.tabChords),
		]) {
			for (const chord of list) {
				for (const note of chord.notes) {
					if (
						note.ties.some(
							(t) =>
								(t.tieType === 'stop' || t.tieType === 'continue') &&
								fromEarlier(t.partner),
						) ||
						note.slurs.some(
							(s) =>
								(s.slurType === 'stop' || s.slurType === 'continue') &&
								fromEarlier(s.partner),
						) ||
						note.hammerOns.some(
							(h) => h.hammerOnType === 'stop' && fromEarlier(h.partner),
						) ||
						note.pullOffs.some(
							(p) => p.pullOffType === 'stop' && fromEarlier(p.partner),
						) ||
						note.slides.some(
							(s) => s.slideType === 'stop' && fromEarlier(s.partner),
						) ||
						note.glissandos.some(
							(g) => g.glissandoType === 'stop' && fromEarlier(g.partner),
						) ||
						note.wavyLines.some(
							(w) =>
								(w.wavyLineType === 'stop' || w.wavyLineType === 'continue') &&
								fromEarlier(w.partner),
						) ||
						note.tuplets.some(
							(t) => t.tupletType === 'stop' && fromEarlier(t.partner),
						)
					) {
						return true;
					}
				}
			}
		}
		return false;
	}

	/*
	 * The oldest system `system`'s window has to reach back to: one holding a start whose
	 * partner is drawn on `system` or later, or a hairpin or pedal still waiting for its stop.
	 */
	private windowStart(system: number): number {
		let from = system;
		// A system reaching one the window already holds is held too: its own starts pair
		// with the notes there, and a hairpin it opened closes on a system drawn with them.
		for (let moved = true; moved; ) {
			moved = false;
			for (const [earlier, reach] of this.systemReach) {
				if (earlier < from && reach >= from) {
					from = earlier;
					moved = true;
				}
			}
		}
		const openPedals = (marks: readonly PedalMark[]) => {
			const open = new Map<string, number>();
			for (const [index, mark] of marks.entries()) {
				if (mark.type === 'start') {
					open.set(mark.number, index);
				} else if (mark.type === 'stop') {
					open.delete(mark.number);
				}
			}
			return [...open.values()];
		};
		const openWedges = (marks: readonly WedgeMark[]) =>
			pairWedges(marks).open.map((mark) => marks.indexOf(mark));
		// Only what was recorded before `system` began: a stop `system` itself holds still
		// leaves its start open, so the window reaches back to the system it sits on.
		const before = this.systemStarts.get(system);
		for (const [open, list] of [
			[openWedges(this.allWedges.slice(0, before?.wedges)), 'wedges'],
			[openPedals(this.allPedals.slice(0, before?.pedals)), 'pedals'],
		] as const) {
			// The system an open start was recorded on: the last to begin at or before it.
			for (const index of open) {
				let recordedOn = from;
				for (const [earlier, start] of this.systemStarts) {
					if (start[list] <= index) {
						recordedOn = earlier;
					}
				}
				from = Math.min(from, recordedOn);
			}
		}
		return from;
	}

	private resolveIn(
		pool: {
			chords: Chord[];
			tabChords: Chord[];
			pedals: PedalMark[];
			wedges: WedgeMark[];
			// The pedal markers recorded on the system being resolved, whose text the page grows to.
			ownPedals: PedalMark[];
		},
		scope: SpanScope,
		// Which hairpins this call draws (see resolveSystem).
		wedgeScope: SpanScope,
		anchors: SpannerAnchors,
	): void {
		for (const tie of this.spanners.buildTies(pool.chords, anchors.byLead, {
			scope,
			wraps: (from, to) => this.systemOfNote(to) > this.systemOfNote(from),
			signatures: (stave) => this.signatureRects(stave),
		})) {
			const { firstNote, lastNote } = tie.getNotes();
			RecordingCanvasContext.withVoice(
				this.context,
				this.voiceOfNote(firstNote ?? lastNote),
				() => {
					this.context.openGroup('vexml-tie');
					const bound = tie.setContext(this.context);
					if (typeof bound.drawWithStyle === 'function') {
						bound.drawWithStyle();
					} else {
						bound.draw();
					}
					this.context.closeGroup();
				},
			);
			// A tie off a note above or below the staff arcs further out than the notehead,
			// and one running to the end of a system stretches that arc over every note to
			// the barline: the band a hairpin or the neighbouring stave sits in.
			const firstStave = firstNote?.checkStave();
			const lastStave = lastNote?.checkStave();
			const stave = firstStave ?? lastStave;
			if (stave) {
				const rect = this.tieRect(tie);
				const firstRow = firstStave
					? this.staveRows.get(firstStave)?.row
					: undefined;
				const lastRow = lastStave
					? this.staveRows.get(lastStave)?.row
					: undefined;
				const crossStave =
					firstRow !== undefined &&
					lastRow !== undefined &&
					firstRow !== lastRow;
				this.reportBow(stave, rect, crossStave, lastStave);
				this.addBow(stave, rect);
			}
		}
		for (const slur of this.spanners.buildSlurs(pool.chords, anchors.byLead, {
			scope,
			wraps: (from, to) => this.systemOfNote(to) > this.systemOfNote(from),
			nesting: this.slurNesting,
		})) {
			// drawWithStyle, not draw: Curve.draw never applies its own style, and a
			// <slur line-type> rides on the element as a lineDash (see buildSlurs).
			RecordingCanvasContext.withVoice(
				this.context,
				this.voiceOfNote(slur.anchor),
				() => {
					this.context.openGroup('vexml-slur');
					slur.curve.setContext(this.context).drawWithStyle();
					this.context.closeGroup();
				},
			);
			const painted =
				slur.curve instanceof CrispCurve
					? slur.curve.getPaintedCurve()
					: undefined;
			if (this.geometry && slur.source && slur.stave && painted) {
				const placement = this.staveRows.get(slur.stave);
				if (
					placement?.part !== undefined &&
					placement.staff !== undefined &&
					placement.measureIndex !== undefined
				) {
					this.geometry.addMarking({
						kind: 'slur',
						rect: curveBounds(painted),
						part: placement.part,
						staff: placement.staff,
						measureIndex: placement.measureIndex,
						source: slur.source,
						curve: painted,
						glyph: null,
					});
				}
			}
			const rect =
				slur.crossStave && painted
					? curveBounds(painted)
					: new Rect(
							slur.left,
							slur.top,
							slur.right - slur.left,
							slur.bottom - slur.top,
						);
			if (slur.stave) {
				this.reportBow(slur.stave, rect, slur.crossStave, slur.endStave);
				this.addBow(slur.stave, rect);
				if (slur.crossStave && slur.endStave && slur.endStave !== slur.stave) {
					this.addBow(slur.endStave, rect);
				}
				this.clearLyricsOfBow(slur.stave, rect, slur.crossStave);
				this.observeStackedSlur(slur.stave, rect, slur.crossStave);
			} else {
				this.reporter.growPageTop(slur.top);
				this.reporter.growPageBottom(slur.bottom);
			}
		}
		// Tablature hammer-ons/pull-offs, laissez-vibrer ties, and slides, likewise resolved over the whole score.
		for (const tie of this.spanners.buildHammerPulls(
			pool.tabChords,
			anchors.byTabLead,
			scope,
		)) {
			const notes =
				typeof tie.getNotes === 'function' ? tie.getNotes() : undefined;
			const anchor = notes?.firstNote ?? notes?.lastNote;
			RecordingCanvasContext.withVoice(
				this.context,
				this.voiceOfNote(anchor),
				() => {
					this.context.openGroup('vexml-tie');
					const bound = tie.setContext(this.context);
					if (typeof bound.drawWithStyle === 'function') {
						bound.drawWithStyle();
					} else {
						bound.draw();
					}
					this.context.closeGroup();
				},
			);
			if (this.showTabHammerPullText && tie instanceof CrispCurve) {
				const painted = tie.getPaintedCurve();
				const anchorStave = anchor?.getStave();
				if (painted && anchorStave) {
					const key = this.tabRowKey(anchorStave);
					const curves = this.paintedTabCurves.get(key);
					if (curves) {
						curves.push(painted);
					} else {
						this.paintedTabCurves.set(key, [painted]);
					}
				}
			}
		}
		const vibratoRectsByRow = new Map<string | Stave, Rect[]>();
		if (typeof this.spanners.buildTabVibratos === 'function') {
			for (const vibrato of this.spanners.buildTabVibratos(
				pool.tabChords,
				{
					byTabLead: anchors.byTabLead,
					byTabGhost: anchors.byTabGhost,
				},
				{
					scope,
					wraps: (from, to) => this.wrapsAcrossTabSystems(from, to),
				},
			)) {
				RecordingCanvasContext.withVoice(
					this.context,
					vibrato.startNote instanceof TabNote
						? this.voiceOfNote(vibrato.startNote)
						: null,
					() => {
						this.context.openGroup('vexml-tab-vibrato');
						vibrato.setContext(this.context).draw();
						this.context.closeGroup();
					},
				);
				const topY = vibrato.getTopY();
				if (topY !== undefined) {
					this.reporter.growPageTop(topY);
				}
				const rect = vibrato.inkRect();
				const stave = vibrato.startNote.getStave();
				if (rect && stave) {
					const key = this.tabRowKey(stave);
					const list = vibratoRectsByRow.get(key);
					if (list) {
						list.push(rect);
					} else {
						vibratoRectsByRow.set(key, [rect]);
					}
				}
			}
		}
		if (
			this.showTabHammerPullText &&
			typeof this.spanners.buildHammerPullLabels === 'function'
		) {
			const rowNotes = this.tabNotesByRow(pool.tabChords, anchors.byTabLead);
			// Place lower strings (higher stringNumber) first so overlapping upper-string labels
			// stack on top, matching the physical vertical order of the TAB strings.
			const specs = [
				...this.spanners.buildHammerPullLabels(
					pool.tabChords,
					anchors.byTabLead,
					{
						scope,
						wraps: (from, to) => this.wrapsAcrossTabSystems(from, to),
					},
				),
			].sort((a, b) => (b.stringNumber ?? 6) - (a.stringNumber ?? 6));
			for (const spec of specs) {
				const stave = spec.firstNote.getStave();
				if (!stave) {
					continue;
				}
				const key = this.tabRowKey(stave);
				let placed = this.placedTabLabels.get(key);
				if (!placed) {
					placed = [];
					this.placedTabLabels.set(key, placed);
				}
				let drawn: { stave: Stave; rect: Rect } | null = null;
				RecordingCanvasContext.withVoice(
					this.context,
					this.voiceOfNote(spec.firstNote),
					() => {
						this.context.openGroup('vexml-tab-hammer-pull-label');
						drawn = drawTabHammerPullLabel(spec, {
							context: this.context,
							labelFont: this.labelFont,
							curves: this.paintedTabCurves.get(key) ?? [],
							rowNotes: rowNotes.get(key) ?? [],
							vibratoRects: vibratoRectsByRow.get(key),
							placed,
						});
						this.context.closeGroup();
					},
				);
				if (drawn) {
					const { stave: drawnStave, rect } = drawn;
					this.reportBow(drawnStave, rect, false);
					this.observeStackedTabLabel(drawnStave, rect);
				}
			}
		}
		for (const tie of this.spanners.buildTabLetRingTies(
			pool.tabChords,
			anchors.byTabLead,
			scope,
		)) {
			const { firstNote, lastNote } = tie.getNotes();
			RecordingCanvasContext.withVoice(
				this.context,
				this.voiceOfNote(firstNote ?? lastNote),
				() => {
					this.context.openGroup('vexml-tie');
					const bound = tie.setContext(this.context);
					if (typeof bound.drawWithStyle === 'function') {
						bound.drawWithStyle();
					} else {
						bound.draw();
					}
					this.context.closeGroup();
				},
			);
		}
		for (const slide of this.spanners.buildSlides(
			pool.tabChords,
			anchors.byTabLead,
			{
				showText: this.showTabSlideText,
				scope,
				wraps: (from, to) => this.wrapsAcrossTabSystems(from, to),
			},
		)) {
			let anchor: unknown;
			if (slide instanceof SingleSlide) {
				anchor = slide.note;
			} else if (typeof slide.slide?.getNotes === 'function') {
				const notes = slide.slide.getNotes();
				anchor = notes.firstNote ?? notes.lastNote;
			}
			RecordingCanvasContext.withVoice(
				this.context,
				this.voiceOfNote(anchor),
				() => {
					this.context.openGroup('vexml-slide');
					slide.setContext(this.context).draw();
					this.context.closeGroup();
				},
			);
		}
		// Standard-notation glissandos/slides (the StaveLine counterpart of the tab
		// slides above), e.g. a grace note that slides into the note it precedes.
		for (const line of this.spanners.buildGlissandos(
			pool.chords,
			anchors.byLead,
			{
				scope,
				wraps: (from, to) => this.systemOfNote(to) > this.systemOfNote(from),
			},
		)) {
			const anchor = line instanceof SingleSlide ? line.note : line.from;
			RecordingCanvasContext.withVoice(
				this.context,
				this.voiceOfNote(anchor),
				() => {
					this.context.openGroup('vexml-glissando');
					line.setContext(this.context).draw();
					this.context.closeGroup();
				},
			);
		}
		// The <bracket>/<dashes> spans, with each endpoint resolved to its drawn note (or
		// left undefined when it sits on a hidden staff). Notation notes win over TAB notes
		// so a part showing both draws one line; TAB-only staves fall back to their tab note
		// (or held-note ghost). Spans crossing system breaks split into one open-ended
		// segment per system.
		const lineEnd = (note: Note): DirectionLineEnd | undefined =>
			anchors.byLead.get(note) ??
			anchors.byTabLead.get(note) ??
			anchors.byTabGhost?.get(note);
		const movedLines = this.directionPlacer.drawDirectionLines(
			this.directionLineSpans.flatMap((span) => {
				const start = lineEnd(span.from);
				const stop = lineEnd(span.to);
				return start && stop && scope.owns(start, stop)
					? this.splitDirectionLine(span, start, stop).map((task) => {
							if (!task.stop || span.runsUntil === undefined) {
								return task;
							}
							const after = span.runsUntil
								? lineEnd(span.runsUntil)
								: undefined;
							return { ...task, rightX: this.noteEndX(task.stop, after) };
						})
					: [];
			}),
			{
				obstaclesOn: (stave, above) =>
					this.directionLineObstacles(
						stave,
						above,
						anchors.byLead.values(),
						anchors.byTabLead.values(),
					),
				ownerOf: (stave) => this.staveRows.get(stave),
			},
		);
		for (const move of movedLines) {
			this.observeMovedLine(move);
		}
		// Trill extension lines, resolved over the whole score like the other spanners so a
		// trill can be held across a barline.
		for (const bracket of this.spanners.buildWavyLines(
			pool.chords,
			anchors.byLead,
			{
				scope,
				wraps: (from, to) => this.systemOfNote(to) > this.systemOfNote(from),
			},
		)) {
			if (bracket instanceof TrillLine) {
				this.clearTrillLine(bracket, anchors.byLead.values());
			}
			RecordingCanvasContext.withVoice(
				this.context,
				bracket instanceof TrillLine
					? this.voiceOfNote(bracket.startNote)
					: null,
				() => {
					this.context.openGroup('vexml-trill-line');
					bracket.setContext(this.context).draw();
					this.context.closeGroup();
					if (bracket instanceof TrillLine) {
						const topY = bracket.getTopY();
						if (topY !== undefined) {
							this.reporter.growPageTop(topY);
						}
						const bottomY = bracket.getBottomY();
						if (bottomY !== undefined) {
							if (bracket.below && this.reporter.growSystemBottom) {
								this.reporter.growSystemBottom(bottomY);
							} else {
								this.reporter.growPageBottom(bottomY);
							}
						}
					}
				},
			);
		}
		// Cross-barline tuplets (Behind Bars p. 210): draw one unbroken bracket spanning across
		// the barline, reporting page bounds and stave spill across every stave it covers.
		for (const tuplet of this.spanners.buildCrossBarlineTuplets(
			pool.chords,
			anchors.byLead,
			{
				scope,
				splitBySystem: (notes) => this.splitBySystem(notes),
			},
		)) {
			RecordingCanvasContext.withVoice(
				this.context,
				this.voiceOfNote(tuplet.getNotes()[0]),
				() => tuplet.setContext(this.context).draw(),
			);
			const rect = this.translator.tupletRect(tuplet);
			this.reporter.growPageTop(rect.top);
			this.reporter.growPageBottom(rect.bottom);
			const staves = new Set(
				tuplet
					.getNotes()
					.map((note) => note.getStave())
					.filter((stave): stave is Stave => stave !== undefined),
			);
			for (const stave of staves) {
				const placement = this.staveRows.get(stave);
				if (placement) {
					this.spill.recordStave(placement.system, placement.row, stave, rect);
					this.spill.growHighestTop(placement.system, rect.top);
				}
				if (
					tuplet instanceof DisplayTuplet &&
					tuplet.getLocation() === Tuplet.LOCATION_BOTTOM
				) {
					this.clearLyricsOfBow(stave, rect, false);
				}
			}
		}
		// Hairpins, like the pedals below them, are resolved over the whole score so a wedge
		// can open in one measure and close in another. A below-stave one reaches under the
		// staff, so grow the bottom crop to its drawn extent.
		const wedges = this.spanners.buildWedges(pool.wedges, anchors.byLead, {
			scope: wedgeScope,
			wraps: (from, to) => this.systemOfNote(to) > this.systemOfNote(from),
		});
		for (const wedge of wedges) {
			this.placeOutsideCrossingStems(wedge, anchors.byLead.values());
			this.clearWedge(wedge, anchors.byLead.values());
			this.fitBetweenDynamics(wedge);
		}
		this.alignWedgeChains(wedges);
		for (const wedge of wedges) {
			RecordingCanvasContext.withVoice(
				this.context,
				wedge.voice ?? null,
				() => {
					this.context.openGroup('vexml-hairpin');
					wedge.setContext(this.context).draw();
					this.context.closeGroup();
				},
			);
			this.reporter.growPageTop(wedge.bounds.top);
			this.reporter.growPageBottom(wedge.bounds.bottom);
			// A wedge pushed out past a slur can reach the neighbouring stave, so report the band
			// it ended up in and let pass two open the gap: within the system as spill, and
			// against the system above as overflow (an above-placed wedge on a system's top
			// stave has nothing but the previous system over it).
			const placement = this.staveRows.get(wedge.stave);
			if (
				this.geometry &&
				placement?.part !== undefined &&
				placement.staff !== undefined &&
				placement.measureIndex !== undefined
			) {
				const painted = wedge.getPaintedWedge();
				if (painted) {
					this.geometry.addMarking({
						kind: 'hairpin',
						rect: wedgeBounds(painted),
						part: placement.part,
						staff: placement.staff,
						measureIndex: placement.measureIndex,
						source: wedge.source,
						curve: null,
						wedge: painted,
						glyph: null,
					});
				}
			}
			const layoutStave = wedge.layoutStave ?? wedge.stave;
			const layout = this.staveRows.get(layoutStave);
			if (layout) {
				this.spill.recordStave(
					layout.system,
					layout.row,
					layoutStave,
					wedge.rect,
				);
				this.spill.growHighestTop(layout.system, wedge.bounds.top);
			}
		}
		this.observeStackedWords(wedges);
		// Ottava brackets (<octave-shift>): the "8va"/"15mb" label and its dashed line over
		// (or under) the notes it covers. Resolved after hairpins so brackets can clear
		// co-located wedges, and before pedals so pedals still drop beneath below-stave
		// ottava lines.
		for (const span of this.octaveShiftSpans) {
			const first = span.notes[0];
			const last = span.notes.at(-1);
			const start = first && anchors.byLead.get(first);
			const stop = last && anchors.byLead.get(last);
			// Either endpoint off a hidden staff leaves nothing to bracket.
			if (!start || !stop || !scope.owns(start, stop)) {
				continue;
			}
			const drawnNotes = span.notes
				.map((note) => anchors.byLead.get(note))
				.filter((note): note is StaveNote => note !== undefined);
			const segments = this.splitBySystem(drawnNotes);
			// The label is "8" for a size of 8, so this names the span's own glyph type.
			const glyph = this.appearance.glyph(
				`octave-shift-${span.above ? 'down' : 'up'}-${span.label}` as GlyphType,
			);
			segments.forEach((segment, index) => {
				const segStart = segment[0];
				const segStop = segment.at(-1);
				if (!segStart || !segStop) {
					return;
				}
				const continues = index < segments.length - 1;
				const bracket = new OttavaBracket({
					start: segStart,
					stop: segStop,
					text: span.label,
					superscript: span.suffix,
					position: span.above
						? OttavaBracket.Position.TOP
						: OttavaBracket.Position.BOTTOM,
				});
				if (glyph !== null) {
					bracket.useGlyph(glyph, this.notationFont);
				}
				// vexflow paints a bracket in its own black, over the context's notation ink.
				const bracketColor = span.color ?? Ink.NOTATION;
				bracket.renderOptions.color = bracketColor;
				bracket.renderOptions.lineWidth =
					this.appearance.lineWidth('octave shift') ??
					bracket.renderOptions.lineWidth;
				const barlineX = continues
					? this.systemEndX(segStop.checkStave())
					: undefined;
				if (barlineX !== undefined) {
					bracket.runToBarline(barlineX);
				}
				this.clearOctaveBracket(bracket, segment, span.above, wedges, barlineX);
				RecordingCanvasContext.withVoice(
					this.context,
					span.voice ?? null,
					() => {
						this.context.openGroup('vexml-bracket');
						// TextBracket.draw never applies its render options, so its line took whatever width and
						// color the context was left with.
						this.context.save();
						this.context.setLineWidth(bracket.renderOptions.lineWidth);
						this.context.setStrokeStyle(bracketColor);
						this.context.setFillStyle(bracketColor);
						bracket.setContext(this.context).draw();
						this.context.restore();
						this.context.closeGroup();
					},
				);
				if (span.above) {
					this.observeStackedOttava(bracket, segment);
				} else {
					const stave = segStart.getStave();
					if (stave) {
						const box = bracket.getBoundingBox();
						this.addBelowOttava(
							stave,
							new Rect(box.getX(), box.getY(), box.getW(), box.getH()),
						);
					}
				}
			});
		}
		// Pedals draw under the stave (vexflow's getYForBottomText), below the notes, so
		// grow the bottom crop to keep their "Ped…*" text / bracket from being clipped.
		// Place damper pedals before sostenuto pedals so overlapping simultaneous spans stack
		// with Ped. closest to the stave and Sost. Ped. below it (Behind Bars pp. 332–333).
		// ponytail: only the final crop is grown: a pedal on a non-last system isn't
		// reserved against the system below it; add that if a fixture stacks one there.
		const builtPedals = this.spanners
			.buildPedals(pool.pedals, anchors.byLead, pool.chords, {
				scope,
				systemOf: (note) => this.systemOfNote(note),
				rowOf: (note) => {
					const stave = note.getStave();
					return stave ? this.staveRows.get(stave)?.row : undefined;
				},
				systemEndX: (stave) => this.systemEndX(stave),
			})
			.sort(
				(a, b) => Number(Boolean(a.sostenuto)) - Number(Boolean(b.sostenuto)),
			);
		for (const { marking, notes, voice } of builtPedals) {
			this.dropPedalClear(marking, notes, wedges);
			RecordingCanvasContext.withVoice(this.context, voice ?? null, () => {
				this.context.openGroup('vexml-pedal');
				marking.setContext(this.context).draw();
				this.context.closeGroup();
			});
		}
		for (const marker of pool.ownPedals) {
			const stave = anchors.byLead.get(marker.lead)?.getStave();
			if (stave) {
				this.reporter.growPageBottom(
					stave.getYForBottomText(PEDAL_BOTTOM_TEXT_LINE) + PEDAL_BOTTOM_MARGIN,
				);
			}
		}
	}

	/*
	 * Drop a pedal's band below anything of its own that hangs under the staff: a low
	 * notehead and its ledger lines, instead of drawing the "Ped." glyph through it.
	 * vexflow positions the whole marking off one `line` offset, so the band moves as a
	 * unit and the drop converts to line units.
	 *
	 * The shared collision index is per-system (cleared at each system boundary) and pedals
	 * resolve after the last system, so this scopes a resolver to the pedal's own notes
	 * rather than reading a stale obstacle from an unrelated system at the same x. The
	 * below-stave hairpins on its stave count as obstacles too.
	 */
	private dropPedalClear(
		marking: PedalMarking,
		notes: StaveNote[],
		wedges: readonly Hairpin[],
	): void {
		const stave = notes[0]?.getStave();
		if (!stave) {
			return;
		}
		const hw = this.translator.noteheadHalfWidth();
		const xs = notes.map((note) => note.getAbsoluteX());
		const left = Math.min(...xs) - hw;
		const baseline = stave.getYForBottomText(PEDAL_BOTTOM_TEXT_LINE);
		const natural = new Rect(
			left,
			baseline - PEDAL_INK_RISE,
			Math.max(...xs) + hw - left,
			PEDAL_INK_RISE,
		);
		const scoped = new CollisionResolver(this.scratchViewport, {});
		for (const note of notes) {
			scoped.add({ rect: this.reporter.noteObstacle(note), kind: 'note' });
		}
		// A below hairpin on the stave fills the same band, so the pedal drops under it.
		let hasMovedWedge = false;
		for (const wedge of wedges) {
			if ((wedge.layoutStave ?? wedge.stave) === stave && !wedge.above) {
				scoped.add({ rect: wedge.rect, kind: 'note' });
				if (wedge.layoutStave === stave) {
					hasMovedWedge = true;
				}
			}
		}
		// Below-stave ottava brackets (e.g. 8vb) sit closer to the stave than piano pedals
		// (Behind Bars p. 332), so the pedal drops clear beneath them too.
		for (const rect of this.belowOttavasOnRowOf(stave)) {
			scoped.add({ rect, kind: 'annotation' });
		}
		// Overlapping simultaneous pedals stack vertically beneath the stave, damper above
		// sostenuto (Behind Bars pp. 332–333).
		for (const rect of this.placedPedalsOnRowOf(stave)) {
			scoped.add({ rect, kind: 'annotation' });
		}
		// Lyrics sit beneath the stave and cannot yield to a pedal line, so drop clear of them.
		for (const rect of this.lyricObstaclesOnRowOf(stave)) {
			scoped.add({ rect, kind: 'lyric' });
		}
		// When the span contains a notehead on or below a lower ledger line (e.g. E2/D2;
		// vexflow's getBottomLineY() sits at the first ledger line below line 4),
		// include yMargin so tall SMuFL Ped. ascenders drop to full clearance instead
		// of sitting tight against the ledger line, without shifting pedals under
		// ordinary in-staff downward stems.
		const ledgerThreshold = stave.getBottomLineY();
		const hasLowLedgerNote = notes.some(
			(note) =>
				(note.getNoteHeadBounds?.().yBottom ?? -Infinity) >= ledgerThreshold,
		);
		const placed = scoped.dropClear(natural, WORDS_NOTE_CLEARANCE, {
			yMargin: hasLowLedgerNote ? WORDS_NOTE_CLEARANCE : 0,
		});
		this.addPlacedPedal(stave, placed);
		marking.setLine((placed.y - natural.y) / stave.getSpacingBetweenLines());
		const pedalBottom = placed.bottom + PEDAL_BOTTOM_MARGIN;
		if (
			hasMovedWedge &&
			placed.y > natural.y &&
			this.reporter.growSystemBottom
		) {
			this.reporter.growSystemBottom(pedalBottom);
		} else {
			this.reporter.growPageBottom(pedalBottom);
		}
	}

	// An outer beam's stems can close the entire inter-staff gap. Moving the
	// staves apart only lengthens those stems, so use the far staff's outside edge.
	private placeOutsideCrossingStems(
		wedge: Hairpin,
		notes: Iterable<StaveNote>,
	): void {
		const own = this.staveRows.get(wedge.stave);
		if (!own || own.part === undefined) {
			return;
		}
		const band = wedge.rect;
		for (const note of notes) {
			const stave = note.getStave();
			const row = stave && this.staveRows.get(stave);
			if (
				!stave ||
				!row ||
				row.system !== own.system ||
				row.part !== own.part ||
				row.row !== own.row + (wedge.above ? -1 : 1)
			) {
				continue;
			}
			const beam = note.getBeam?.();
			if (
				!beam
					?.getNotes()
					.some((n) => n.getStave()?.getY() === wedge.stave.getY())
			) {
				continue;
			}
			const x = note.getStemX();
			if (x < band.left || x > band.right) {
				continue;
			}
			const { topY, baseY } = note.getStemExtents();
			if (
				wedge.above
					? topY >= wedge.stave.getBottomLineY() && baseY < band.bottom
					: topY <= wedge.stave.getYForLine(0) && baseY > band.top
			) {
				wedge.layoutStave = stave;
				return;
			}
		}
	}

	/*
	 * Move a hairpin further from the staff until it clears what reaches into its band: the
	 * notes it spans, their tuplet numbers and lyrics, and any slur bowing the same way. A
	 * wedge parks at a fixed gap from the staff, which is exactly where ledger-line notes, a
	 * below-placed triplet's "3", lyrics and an under-slur over low notes all land. None of
	 * them can yield (each is pinned to its notes), so the wedge is the one that moves.
	 *
	 * Scoped like {@link dropPedalClear}: the shared index is per-system and wedges resolve
	 * after the last one, so this indexes only what was drawn along this wedge's stave row.
	 */
	private clearWedge(wedge: Hairpin, notes: Iterable<StaveNote>): void {
		const layoutStave = wedge.layoutStave ?? wedge.stave;
		const natural = wedge.rect;
		const placement = this.staveRows.get(layoutStave);
		const scoped = new CollisionResolver(this.scratchViewport, {});
		for (const rect of this.bowsOnRowOf(layoutStave)) {
			scoped.add({ rect, kind: 'tie' });
		}
		const tuplets = new Set<Tuplet>();
		const adjRow = placement
			? placement.row + (wedge.above ? -1 : 1)
			: undefined;
		const adjObstacles: { stave: Stave; rect: Rect }[] = [];
		const sameRowObstacles: Rect[] = [];
		for (const note of notes) {
			const noteStave = note.getStave();
			if (!noteStave) {
				continue;
			}
			let isAdjacent = false;
			if (placement) {
				const notePlacement = this.staveRows.get(noteStave);
				if (notePlacement?.system !== placement.system) {
					continue;
				}
				if (notePlacement.row !== placement.row) {
					const adjacentSide = wedge.above
						? noteStave.getBottomLineY() < layoutStave.getYForLine(0)
						: noteStave.getYForLine(0) > layoutStave.getBottomLineY();
					if (notePlacement.row !== adjRow || !adjacentSide) {
						continue;
					}
					isAdjacent = true;
				}
			} else if (noteStave !== layoutStave) {
				continue;
			}
			const rect = this.reporter.noteObstacle(note);
			if (rect.right < natural.left || rect.left > natural.right) {
				continue;
			}
			if (isAdjacent) {
				adjObstacles.push({ stave: noteStave, rect });
				continue;
			}
			scoped.add({ rect, kind: 'note' });
			sameRowObstacles.push(rect);
			for (const mod of note.getModifiers?.() ?? []) {
				if (mod.getCategory() !== 'Articulation') {
					continue;
				}
				const box =
					mod instanceof StaveArticulation
						? mod.inkBounds()
						: (() => {
								const bb = mod.getBoundingBox();
								return {
									x: bb.getX(),
									y: bb.getY(),
									w: bb.getW(),
									h: bb.getH(),
								};
							})();
				if (box.w > 0 && box.h > 0) {
					const modRect = new Rect(box.x, box.y, box.w, box.h);
					scoped.add({
						rect: modRect,
						kind: 'note',
					});
					sameRowObstacles.push(modRect);
				}
			}
			const tuplet = note.getTuplet();
			if (tuplet) {
				tuplets.add(tuplet);
			}
		}
		for (const tuplet of tuplets) {
			const tupletRect = this.translator.tupletRect(tuplet);
			scoped.add({ rect: tupletRect, kind: 'note' });
			sameRowObstacles.push(tupletRect);
		}
		for (const rect of this.lyricObstaclesOnRowOf(layoutStave)) {
			scoped.add({ rect, kind: 'annotation' });
			sameRowObstacles.push(rect);
		}
		let placed = wedge.above
			? scoped.liftClear(natural, WORDS_NOTE_CLEARANCE, {})
			: scoped.dropClear(natural, WORDS_NOTE_CLEARANCE, {});
		// Keep an inter-stave wedge clear of noteheads reaching up/down from the
		// adjacent row (e.g. Bass G3/A3 or crossed-down Staff 2 notes under a Treble
		// crescendo) without jumping across to the far side of that adjacent staff.
		if (placement && adjRow !== undefined && adjObstacles.length > 0) {
			if (!wedge.above) {
				let adjTop = Infinity;
				for (const adj of adjObstacles) {
					if (
						adj.rect.y < placed.bottom + WORDS_NOTE_CLEARANCE &&
						adj.rect.bottom > placed.y
					) {
						adjTop = Math.min(adjTop, adj.rect.y);
						this.spill.recordRise(
							placement.system,
							adjRow,
							adj.stave,
							adj.rect,
						);
					}
				}
				if (
					adjTop < Infinity &&
					placed.bottom > adjTop - WORDS_NOTE_CLEARANCE
				) {
					const ownFloor = sameRowObstacles.reduce(
						(max, r) =>
							r.bottom <= placed.y + 1 ? Math.max(max, r.bottom) : max,
						layoutStave.getBottomLineY(),
					);
					const ceiling = ownFloor + WORDS_NOTE_CLEARANCE;
					const targetY = Math.max(
						ceiling,
						adjTop - WORDS_NOTE_CLEARANCE - placed.h,
					);
					if (targetY < placed.y) {
						placed = placed.translate(0, targetY - placed.y);
					}
				}
			} else {
				let adjBottom = -Infinity;
				for (const adj of adjObstacles) {
					if (
						adj.rect.bottom > placed.y - WORDS_NOTE_CLEARANCE &&
						adj.rect.y < placed.bottom
					) {
						adjBottom = Math.max(adjBottom, adj.rect.bottom);
						this.spill.recordDrop(
							placement.system,
							adjRow,
							adj.stave,
							adj.rect,
						);
					}
				}
				if (
					adjBottom > -Infinity &&
					placed.y < adjBottom + WORDS_NOTE_CLEARANCE
				) {
					const ownCeiling = sameRowObstacles.reduce(
						(min, r) => (r.y >= placed.bottom - 1 ? Math.min(min, r.y) : min),
						layoutStave.getYForLine(0),
					);
					const floorY = ownCeiling - WORDS_NOTE_CLEARANCE;
					const targetY = Math.min(
						floorY - placed.h,
						adjBottom + WORDS_NOTE_CLEARANCE,
					);
					if (targetY > placed.y) {
						placed = placed.translate(0, targetY - placed.y);
					}
				}
			}
		}
		wedge.setOffset(wedge.above ? natural.y - placed.y : placed.y - natural.y);
	}

	/*
	 * A dynamic sits centered on its note and shares its hairpin's line, so a hairpin that
	 * starts or ends on that note (f > p) runs through the glyph. Put the wedge on the line of
	 * the dynamics at its ends and stop it just short of each, in the same bar or across a
	 * barline.
	 */
	private fitBetweenDynamics(wedge: Hairpin): void {
		const start = wedge.startsOnNote ? this.startDynamicOf(wedge) : null;
		const end = wedge.endsOnNote ? this.endDynamicOf(wedge) : null;
		this.centerOnDynamics(
			wedge,
			[start, end].filter((dynamic) => dynamic !== null),
		);
		const { left, right } = wedge.rect;
		if (start) {
			const inset = start.right + HAIRPIN_DYNAMIC_GAP - left;
			if (left + inset < right) {
				wedge.setStartInset(inset);
			}
		}
		if (end && !wedge.hasPositionedEnd) {
			const inset = this.stopsAtBarline(wedge)
				? right - wedge.endStave.getX()
				: right + HAIRPIN_DYNAMIC_GAP - end.left;
			if (inset > 0 && wedge.rect.left < right - inset) {
				wedge.setEndInset(inset);
			}
		}
	}

	/* The dynamic on the note a hairpin starts on, when the two share a line. */
	private startDynamicOf(wedge: Hairpin): Rect | null {
		const { top, bottom, left } = wedge.rect;
		const headEnd = left + 2 * this.translator.noteheadHalfWidth();
		return (
			this.directionPlacer
				.dynamicsOn(wedge.stave)
				.find(
					(dynamic) =>
						dynamic.top < bottom &&
						dynamic.bottom > top &&
						dynamic.left <= headEnd &&
						dynamic.right > left,
				) ?? null
		);
	}

	/* The dynamic on the note a hairpin ends on, when the two share a line. */
	private endDynamicOf(wedge: Hairpin): Rect | null {
		const { top, bottom, right } = wedge.rect;
		return (
			this.directionPlacer
				.dynamicsOn(wedge.endStave)
				.find(
					(dynamic) =>
						dynamic.top < bottom &&
						dynamic.bottom > top &&
						dynamic.left < right + HAIRPIN_DYNAMIC_GAP &&
						dynamic.right >= right,
				) ?? null
		);
	}

	/*
	 * Center a hairpin on the ink of the dynamics at its ends so they read as one horizontal
	 * line (Behind Bars pp. 105, 495). A SMuFL dynamic's box is its full font em, with the ink
	 * in the lower half near the baseline. The wedge already cleared the notes it spans, so it
	 * only ever moves away from the staff, to the further of two dynamics at different heights.
	 */
	private centerOnDynamics(wedge: Hairpin, dynamics: readonly Rect[]): void {
		const { top, bottom } = wedge.bounds;
		const outward = dynamics.map((dynamic) => {
			const drop = dynamic.bottom - dynamic.h * 0.25 - (top + bottom) / 2;
			return wedge.above ? -drop : drop;
		});
		const shift = Math.max(0, ...outward);
		if (shift > 0) {
			wedge.setOffset(wedge.getOffset() + shift);
		}
	}

	/*
	 * When a crescendo resolves into a dynamic on the next measure's downbeat and that downbeat
	 * sits close to the barline, stop the wedge at the barline instead of running across it.
	 * Widely spaced downbeats and other hairpins cross the barline to the dynamic.
	 */
	private stopsAtBarline(wedge: Hairpin): boolean {
		const stopStave = wedge.endStave;
		if (
			!wedge.opens ||
			wedge.isWrapped ||
			!wedge.endsOnDownbeat ||
			stopStave === wedge.stave
		) {
			return false;
		}
		const barlineX = stopStave.getX();
		const { left, right } = wedge.rect;
		return (
			left < barlineX &&
			right > barlineX &&
			right - barlineX <=
				HAIRPIN_BARLINE_STOP_MAX_SPACES * stopStave.getSpacingBetweenLines()
		);
	}

	/*
	 * Words that a hairpin was drawn through on the same side of the stave. Words are placed
	 * with their measure and hairpins only once their system is drawn, so the words never saw
	 * the wedge: record the wedge's band so the next pass shifts the words clear of it (see
	 * DrawPassOptions.hairpinBands), and report the spill the words will take there so that
	 * pass opens the gap to the neighbouring stave.
	 */
	private observeStackedWords(wedges: readonly Hairpin[]): void {
		for (const wedge of wedges) {
			const layoutStave = wedge.layoutStave ?? wedge.stave;
			const placement = this.staveRows.get(layoutStave);
			if (!placement) {
				continue;
			}
			const rect = wedge.rect;
			const scoped = new CollisionResolver(this.scratchViewport, {});
			scoped.add({ rect, kind: 'hairpin' });
			let stacked = false;
			if (wedge.above) {
				for (const words of this.directionPlacer.aboveWordsOn(layoutStave)) {
					const lifted = scoped.liftClear(words, WORDS_NOTE_CLEARANCE, {});
					if (lifted.y === words.y) {
						continue;
					}
					stacked = true;
					this.reporter.growPageTop(lifted.top);
					this.spill.recordRise(
						placement.system,
						placement.row,
						layoutStave,
						lifted,
					);
					this.spill.growHighestTop(placement.system, lifted.top);
				}
			} else {
				for (const words of this.directionPlacer.belowWordsOn(layoutStave)) {
					const dropped = scoped.dropClear(words, WORDS_NOTE_CLEARANCE, {});
					if (dropped.y === words.y) {
						continue;
					}
					stacked = true;
					this.reporter.growPageBottom(dropped.bottom);
					this.spill.recordDrop(
						placement.system,
						placement.row,
						layoutStave,
						dropped,
					);
				}
			}
			if (!stacked) {
				continue;
			}
			const lineTop = layoutStave.getYForLine(0);
			const band: HairpinBand = {
				row: placement.row,
				rect: rect.translate(0, -lineTop),
			};
			pushMapped(
				this.stackedHairpins,
				this.stackedHairpinLog,
				placement.system,
				band,
			);
		}
	}

	/* Per system, the hairpins below-stave words ran into this pass, each relative to its
	 * stave's top line. */
	observedHairpinBands(): Map<number, HairpinBand[]> {
		return this.stackedHairpins;
	}

	/*
	 * Above-stave annotations (tempo indications, words, chord symbols, rehearsal marks) that
	 * an above-stave ottava bracket was drawn through. Annotations are placed with their
	 * measure and ottava brackets only once their system is drawn, so the annotations never
	 * saw the bracket: record the bracket's band so the next pass lifts them clear of it (see
	 * DrawPassOptions.ottavaBands), and report the rise so that pass opens any gap needed.
	 */
	private observeStackedOttava(
		bracket: OttavaBracket,
		notes: readonly StaveNote[],
	): void {
		const firstStave = notes[0]?.getStave();
		const placement = firstStave ? this.staveRows.get(firstStave) : undefined;
		if (!firstStave || !placement) {
			return;
		}
		const box = bracket.getBoundingBox();
		const rect = new Rect(box.getX(), box.getY(), box.getW(), box.getH());
		const scoped = new CollisionResolver(this.scratchViewport, {});
		scoped.add({ rect, kind: 'annotation' });
		const staves = new Set<Stave>();
		for (const note of notes) {
			const stave = note.getStave();
			if (stave) {
				staves.add(stave);
			}
		}
		let stacked = false;
		for (const stave of staves) {
			for (const mark of this.directionPlacer.aboveAnnotationsOn(stave)) {
				const lifted = scoped.liftClear(mark, WORDS_NOTE_CLEARANCE, {});
				if (lifted.y === mark.y) {
					continue;
				}
				stacked = true;
				this.reporter.growPageTop(lifted.y);
				this.spill.recordRise(placement.system, placement.row, stave, lifted);
				this.spill.growHighestTop(placement.system, lifted.y);
			}
		}
		if (!stacked) {
			return;
		}
		const lineTop = firstStave.getYForLine(0);
		const band: HairpinBand = {
			row: placement.row,
			rect: rect.translate(0, -lineTop),
		};
		pushMapped(
			this.stackedOttavas,
			this.stackedOttavaLog,
			placement.system,
			band,
		);
	}

	/* Per system, the above-stave ottava brackets annotations ran into this pass, each
	 * relative to its stave's top line. */
	observedOttavaBands(): Map<number, HairpinBand[]> {
		return this.stackedOttavas;
	}

	private tabRowKey(stave: Stave): string | Stave {
		const placement = this.staveRows.get(stave);
		return placement ? `${placement.system}:${placement.row}` : stave;
	}

	private wrapsAcrossTabSystems(from: SpanEnd, to: SpanEnd): boolean {
		const fromStave = from.getStave();
		const toStave = to.getStave();
		const fromSystem = fromStave ? this.systemOf(fromStave) : undefined;
		const toSystem = toStave ? this.systemOf(toStave) : undefined;
		if (fromSystem !== undefined && toSystem !== undefined) {
			return toSystem > fromSystem;
		}
		return (toStave?.getY() ?? 0) > (fromStave?.getY() ?? 0);
	}

	private tabNotesByRow(
		chords: readonly Chord[],
		byTabLead: ReadonlyMap<Note, TabNote>,
	): Map<string | Stave, TabNote[]> {
		const grouped = new Map<string | Stave, TabNote[]>();
		const seen = new Set<TabNote>();
		for (const chord of chords) {
			const note = byTabLead.get(chord.lead);
			if (!note || seen.has(note)) {
				continue;
			}
			seen.add(note);
			const stave = note.getStave();
			if (!stave) {
				continue;
			}
			const key = this.tabRowKey(stave);
			const list = grouped.get(key);
			if (list) {
				list.push(note);
			} else {
				grouped.set(key, [note]);
			}
		}
		return grouped;
	}

	/*
	 * Above-stave annotations (chord symbols, words, tempo, rehearsal) that a TAB H/P label
	 * crowded or crossed. Records the label's band across the whole stave row (including
	 * cross-barline spans) so the next pass lifts those annotations clear of it.
	 */
	private observeStackedTabLabel(stave: Stave, rect: Rect): void {
		const placement = this.staveRows.get(stave);
		if (!placement) {
			return;
		}
		const pad = 4;
		const padded = new Rect(rect.x - pad, rect.y, rect.w + 2 * pad, rect.h);
		const scoped = new CollisionResolver(this.scratchViewport, {});
		scoped.add({ rect: padded, kind: 'annotation' });
		let stacked = false;
		for (const [rowStave, rowPlacement] of this.staveRows) {
			if (
				rowPlacement.system !== placement.system ||
				rowPlacement.row !== placement.row
			) {
				continue;
			}
			const marks = [
				...(typeof this.directionPlacer.aboveAnnotationsOn === 'function'
					? this.directionPlacer.aboveAnnotationsOn(rowStave)
					: []),
				...(typeof this.directionPlacer.aboveWordsOn === 'function'
					? this.directionPlacer.aboveWordsOn(rowStave)
					: []),
			];
			for (const mark of marks) {
				const lifted = scoped.liftClear(mark, WORDS_NOTE_CLEARANCE, {
					yMargin: WORDS_NOTE_CLEARANCE,
				});
				if (lifted.y === mark.y) {
					continue;
				}
				stacked = true;
				this.reporter.growPageTop(lifted.y);
				this.spill.recordRise(
					placement.system,
					placement.row,
					rowStave,
					lifted,
				);
				this.spill.growHighestTop(placement.system, lifted.y);
			}
		}
		if (!stacked) {
			return;
		}
		const lineTop = stave.getYForLine(0);
		const band: HairpinBand = {
			row: placement.row,
			rect: padded.translate(0, -lineTop),
		};
		pushMapped(
			this.stackedOttavas,
			this.stackedOttavaLog,
			placement.system,
			band,
		);
	}

	/*
	 * Above-stave words that an above-stave slur (typically a cross-measure slur, which
	 * SystemFormatter cannot pre-register) crowded or crossed. Record the slur's band so the
	 * next pass lifts those words clear of it (see DrawPassOptions.slurBands) and report the
	 * rise so that pass opens any stave gap needed.
	 */
	private observeStackedSlur(
		stave: Stave,
		rect: Rect,
		crossStave: boolean,
	): void {
		const placement = this.staveRows.get(stave);
		if (!placement || crossStave || rect.top >= stave.getYForLine(0)) {
			return;
		}
		const scoped = new CollisionResolver(this.scratchViewport, {});
		scoped.add({ rect, kind: 'tie' });
		let stacked = false;
		for (const [rowStave, rowPlacement] of this.staveRows) {
			if (
				rowPlacement.system !== placement.system ||
				rowPlacement.row !== placement.row
			) {
				continue;
			}
			const marks = [
				...(typeof this.directionPlacer.aboveAnnotationsOn === 'function'
					? this.directionPlacer.aboveAnnotationsOn(rowStave)
					: []),
				...(typeof this.directionPlacer.aboveWordsOn === 'function'
					? this.directionPlacer.aboveWordsOn(rowStave)
					: []),
			];
			for (const mark of marks) {
				const lifted = scoped.liftClear(mark, WORDS_NOTE_CLEARANCE, {
					yMargin: WORDS_NOTE_CLEARANCE,
				});
				if (lifted.y === mark.y) {
					continue;
				}
				stacked = true;
				this.reporter.growPageTop(lifted.top);
				this.spill.recordRise(
					placement.system,
					placement.row,
					rowStave,
					lifted,
				);
				this.spill.growHighestTop(placement.system, lifted.top);
			}
		}
		if (!stacked) {
			return;
		}
		const lineTop = stave.getYForLine(0);
		const band: HairpinBand = {
			row: placement.row,
			rect: rect.translate(0, -lineTop),
		};
		pushMapped(this.stackedSlurs, this.stackedSlurLog, placement.system, band);
	}

	observedSlurBands(): Map<number, HairpinBand[]> {
		return this.stackedSlurs;
	}

	/* Per system, the lift in px each trill sign needs so its wavy line clears spanned grace
	 * notes on the redraw pass. */
	observedTrillLifts(): Map<number, Map<Note, number>> {
		return this.liftedTrills;
	}

	/*
	 * Clear a trill/wavy line of colliding ink:
	 * - Above-stave trill lines lift clear of spanned grace notes (notehead and stem/beam),
	 *   recording the lift when a `tr` sign is present so the redraw pass raises `tr` by the
	 *   same amount and both stay level on one horizontal line.
	 * - Standalone below-stave wavy lines drop clear of notes, stems, bows, and lyrics on
	 *   their stave row through the collision resolver, reporting drop spill and page bottom.
	 */
	private clearTrillLine(line: TrillLine, notes: Iterable<StaveNote>): void {
		const natural = line.inkRect();
		const stave = line.startNote.getStave();
		if (!natural || !stave) {
			return;
		}
		const placement = this.staveRows.get(stave);
		const scoped = new CollisionResolver(this.scratchViewport, {});
		if (line.below) {
			if (line.trillSign) {
				return;
			}
			let maxTechBottom = -Infinity;
			for (const note of notes) {
				const noteStave = note.getStave();
				if (!noteStave) {
					continue;
				}
				if (placement) {
					const notePlacement = this.staveRows.get(noteStave);
					if (
						notePlacement?.system !== placement.system ||
						notePlacement.row !== placement.row
					) {
						continue;
					}
				} else if (noteStave !== stave) {
					continue;
				}
				const rect = this.reporter.noteObstacle(note);
				if (rect.right >= natural.left && rect.left <= natural.right) {
					scoped.add({ rect, kind: 'note' });
				}
				for (const mod of note.getModifiers()) {
					if (mod instanceof TechnicalAnnotation && mod.below) {
						const rect = mod.inkRect();
						if (
							rect &&
							rect.right >= natural.left &&
							rect.left <= natural.right
						) {
							maxTechBottom = Math.max(maxTechBottom, rect.bottom);
						}
					}
				}
			}
			for (const rect of this.bowsOnRowOf(stave)) {
				scoped.add({ rect, kind: 'tie' });
			}
			for (const rect of this.lyricObstaclesOnRowOf(stave)) {
				scoped.add({ rect, kind: 'lyric' });
			}
			const scopedPlaced = scoped.dropClear(natural, WORDS_NOTE_CLEARANCE, {});
			const finalY =
				maxTechBottom > -Infinity
					? Math.max(scopedPlaced.y, maxTechBottom + TECHNICAL_ROW_GAP)
					: scopedPlaced.y;
			const placed = new Rect(natural.x, finalY, natural.w, natural.h);
			const drop = placed.y - natural.y;
			if (drop > 0.5) {
				line.setDrop(drop);
			}
			if (this.reporter.growSystemBottom) {
				this.reporter.growSystemBottom(placed.bottom);
			} else {
				this.reporter.growPageBottom(placed.bottom);
			}
			if (placement) {
				this.spill.recordDrop(placement.system, placement.row, stave, placed);
			}
			return;
		}
		let minTechTop = Infinity;
		for (const note of notes) {
			const noteStave = note.getStave();
			if (!noteStave) {
				continue;
			}
			if (placement) {
				const notePlacement = this.staveRows.get(noteStave);
				if (
					notePlacement?.system !== placement.system ||
					notePlacement.row !== placement.row
				) {
					continue;
				}
			} else if (noteStave !== stave) {
				continue;
			}
			if (line.continued || note instanceof GraceNote) {
				const rect = this.reporter.noteObstacle(note);
				if (rect.right >= natural.left && rect.left <= natural.right) {
					scoped.add({ rect, kind: 'note' });
				}
			}
			for (const mod of note.getModifiers()) {
				if (mod instanceof TechnicalAnnotation && !mod.below) {
					const rect = mod.inkRect();
					if (
						rect &&
						rect.right >= natural.left &&
						rect.left <= natural.right
					) {
						minTechTop = Math.min(minTechTop, rect.top);
					}
				}
			}
		}
		const scopedPlaced = scoped.liftClear(natural, WORDS_NOTE_CLEARANCE, {});
		const finalY =
			minTechTop < Infinity
				? Math.min(scopedPlaced.y, minTechTop - TECHNICAL_ROW_GAP - natural.h)
				: scopedPlaced.y;
		const placed = new Rect(natural.x, finalY, natural.w, natural.h);
		const lift = natural.y - placed.y;
		if (lift <= 0.5) {
			return;
		}
		line.setLift(lift);
		this.reporter.growPageTop(placed.y);
		if (placement) {
			this.spill.recordRise(placement.system, placement.row, stave, placed);
			this.spill.growHighestTop(placement.system, placed.y);
			if (line.startLead && line.trillSign) {
				let lifts = this.liftedTrills.get(placement.system);
				if (!lifts) {
					lifts = new Map();
					this.liftedTrills.set(placement.system, lifts);
				}
				const totalLift = lift + Math.max(0, -line.trillSign.getStackShiftY());
				lifts.set(
					line.startLead,
					Math.max(lifts.get(line.startLead) ?? 0, totalLift),
				);
			}
		}
	}

	/*
	 * Put hairpins that run end to end on one line: a crescendo straight into a diminuendo
	 * reads as one swell, so each cleared on its own (one dropped under low notes, the next
	 * left at the staff) would draw the swell as a step. Every wedge in a chain takes the
	 * furthest offset any of them needed, which still clears what each one cleared. Two that
	 * meet keep a small gap, on top of any room a dynamic between them already took.
	 */
	private alignWedgeChains(wedges: readonly Hairpin[]): void {
		const touch = 2 * this.translator.noteheadHalfWidth();
		const sorted = [...wedges].sort((a, b) => a.rect.left - b.rect.left);
		const chained = new Set<Hairpin>();
		for (const [index, head] of sorted.entries()) {
			if (chained.has(head)) {
				continue;
			}
			const chain = [head];
			let tail = head;
			for (const next of sorted.slice(index + 1)) {
				const gap = next.rect.left - tail.rect.right;
				if (
					chained.has(next) ||
					next.above !== tail.above ||
					Math.abs(gap) > touch ||
					!this.isSameRow(next.stave, tail.stave) ||
					!this.isSameRow(
						next.layoutStave ?? next.stave,
						tail.layoutStave ?? tail.stave,
					)
				) {
					continue;
				}
				const inset = Math.max(0, (HAIRPIN_CHAIN_GAP - gap) / 2);
				tail.setEndInset(tail.getEndInset() + inset);
				next.setStartInset(next.getStartInset() + inset);
				chain.push(next);
				tail = next;
			}
			const offset = Math.max(...chain.map((wedge) => wedge.getOffset()));
			for (const wedge of chain) {
				wedge.setOffset(offset);
				chained.add(wedge);
			}
		}
	}

	/* Whether two staves are one row of one system, in the same measure or not. */
	private isSameRow(a: Stave, b: Stave): boolean {
		const rowA = this.staveRows.get(a);
		const rowB = this.staveRows.get(b);
		return (
			a === b ||
			(rowA !== undefined &&
				rowB !== undefined &&
				rowA.system === rowB.system &&
				rowA.row === rowB.row)
		);
	}

	/* Every bow drawn over the stave row `stave` sits on: a bow keeps the stave of the measure
	 * its note is in, so one running in from an earlier measure of the row is filed under that
	 * measure's stave, and a hairpin in a later measure has to clear it too. */
	private bowsOnRowOf(stave: Stave): Rect[] {
		const placement = this.staveRows.get(stave);
		if (!placement) {
			return this.bows.get(stave) ?? [];
		}
		const rects: Rect[] = [];
		for (const [other, bows] of this.bows) {
			const at = this.staveRows.get(other);
			if (at?.system === placement.system && at.row === placement.row) {
				rects.push(...bows);
			}
		}
		return rects;
	}

	/* Keep a drawn bow for the hairpins on its stave to clear: a wedge parks at a fixed gap
	 * from the staff, the same band a slur or tie bowing the same way lands in. */
	private addBow(stave: Stave, rect: Rect): void {
		pushMapped(this.bows, this.bowLog, stave, rect);
	}

	/* Every lyric box pinned on the stave row `stave` sits on, so a below-stave spanner
	 * spanning multiple measures on that row clears every syllable beneath it. */
	private lyricObstaclesOnRowOf(stave: Stave): Rect[] {
		const placement = this.staveRows.get(stave);
		if (!placement) {
			return [...this.reporter.lyricObstacles(stave)];
		}
		const rects: Rect[] = [];
		for (const [other, at] of this.staveRows) {
			if (at.system === placement.system && at.row === placement.row) {
				rects.push(...this.reporter.lyricObstacles(other));
			}
		}
		return rects;
	}

	/* Every below-stave ottava bracket drawn on the stave row `stave` sits on, for pedals
	 * resolving on that row to drop clear beneath. */
	private belowOttavasOnRowOf(stave: Stave): Rect[] {
		return this.rectsOnRowOf(this.belowOttavas, stave);
	}

	/* Keep a drawn below-stave ottava bracket so pedals on the same stave row drop beneath it. */
	private addBelowOttava(stave: Stave, rect: Rect): void {
		pushMapped(this.belowOttavas, this.belowOttavaLog, stave, rect);
	}

	/* Every pedal already placed on the stave row `stave` sits on, for overlapping simultaneous
	 * pedals to stack cleanly beneath it. */
	private placedPedalsOnRowOf(stave: Stave): Rect[] {
		return this.rectsOnRowOf(this.placedPedals, stave);
	}

	/* Record a placed pedal's band so later simultaneous pedals on the same row stack below it. */
	private addPlacedPedal(stave: Stave, rect: Rect): void {
		pushMapped(this.placedPedals, this.placedPedalLog, stave, rect);
	}

	private rectsOnRowOf(map: Map<Stave, Rect[]>, stave: Stave): Rect[] {
		const placement = this.staveRows.get(stave);
		if (!placement) {
			return map.get(stave) ?? [];
		}
		const rects: Rect[] = [];
		for (const [other, items] of map) {
			const at = this.staveRows.get(other);
			if (at?.system === placement.system && at.row === placement.row) {
				rects.push(...items);
			}
		}
		return rects;
	}

	/*
	 * Report a drawn bow (slur or tie) as ink the layout has to make room for.
	 *
	 * The page has to cover it: a bow arcing over the top stave of the first system rises
	 * into the cropped top slack, and one dipping under the last system's bottom stave hangs
	 * past the floor. Without this the crop cuts the arc off mid-air.
	 *
	 * A bow arcs past the notes it joins, so it can reach further off the stave than anything
	 * the note pass measured: a slur over a beamed group climbs over the beam, and in a song
	 * that lands on the singer's lyrics. Report it as spill so pass two opens the gap instead
	 * (the arc is pinned to its noteheads and has nowhere else to go).
	 *
	 * For a cross-stave bow, only its outer overhang matters: its inner span is a passenger
	 * in the gap between its own two staves (reporting inner drop/rise would inflate that gap
	 * to fit a curve that then grows to match, same reason crossStaveNotes drops cross-staff
	 * stem tips). Report outer rise on the upper stave and outer drop on the lower stave so
	 * neighbouring staves (like vocal lyrics above a piano staff) open clear of the arc.
	 */
	private reportBow(
		stave: Stave,
		rect: Rect,
		crossStave: boolean,
		endStave?: Stave,
	): void {
		this.reporter.growPageTop(rect.top);
		this.reporter.growPageBottom(rect.bottom);
		const placement = this.staveRows.get(stave);
		if (!placement) {
			return;
		}
		if (!crossStave) {
			this.spill.recordStave(placement.system, placement.row, stave, rect);
		} else if (endStave) {
			const endPlacement = this.staveRows.get(endStave);
			if (endPlacement) {
				const upper =
					placement.row <= endPlacement.row
						? { stave, placement }
						: { stave: endStave, placement: endPlacement };
				const lower =
					placement.row <= endPlacement.row
						? { stave: endStave, placement: endPlacement }
						: { stave, placement };
				this.spill.recordRise(
					upper.placement.system,
					upper.placement.row,
					upper.stave,
					rect,
				);
				this.spill.recordDrop(
					lower.placement.system,
					lower.placement.row,
					lower.stave,
					rect,
				);
			}
		}
		// And against the system above: a bow over a middle system's top stave has nothing
		// but the previous system over it, so report it the way an above-placed wedge does.
		this.spill.growHighestTop(placement.system, rect.top);
	}

	/*
	 * A slur bowing under its stave hangs where the verse does, and the formatter only sees
	 * the bows inside one measure: one running across a barline is built here, once every
	 * note is placed. When it reaches a syllable's column the verse drops clear of it, as it
	 * does of a low note (the pass after this one pins it there).
	 */
	private clearLyricsOfBow(
		stave: Stave,
		rect: Rect,
		crossStave: boolean,
	): void {
		const placement = this.staveRows.get(stave);
		if (!placement || crossStave) {
			return;
		}
		if (rect.bottom > stave.getBottomLineY()) {
			const over = this.reporter
				.lyricObstacles(stave, 'below')
				.some((lyric) => lyric.left < rect.right && lyric.right > rect.left);
			if (over) {
				this.reporter.dropLyricsBelow(
					placement.system,
					placement.row,
					stave,
					rect.bottom,
				);
			}
		}
		if (rect.top < stave.getYForLine(0) && this.reporter.raiseLyricsAbove) {
			const under = this.reporter
				.lyricObstacles(stave, 'above')
				.some((lyric) => lyric.left < rect.right && lyric.right > rect.left);
			if (under) {
				this.reporter.raiseLyricsAbove(
					placement.system,
					placement.row,
					stave,
					rect.top,
				);
			}
		}
	}

	/*
	 * The band a tie's ribbon is drawn in. vexflow gives a tie no bounding box, so this
	 * rebuilds it the way StaveTie.renderTie draws it: each end starts yShift off its
	 * notehead, and the outer curve peaks halfway to its control point (cp2, or cp2Short for
	 * a tie too short to bow fully).
	 */
	private tieRect(tie: StaveTie): Rect {
		if (tie instanceof DashedTie && tie.inkBounds) {
			return tie.inkBounds;
		}
		const firstX = tie.getFirstX();
		const lastX = tie.getLastX();
		const options = tie.renderOptions;
		const cp =
			Math.abs(lastX - firstX) < options.shortTieCutoff
				? options.cp2Short
				: options.cp2;
		const direction = tie.getDirection();
		const ends = [...tie.getFirstYs(), ...tie.getLastYs()].map(
			(y) => y + options.yShift * direction,
		);
		const apexes = ends.map((y) => y + (cp / 2) * direction);
		const top = Math.min(...ends, ...apexes);
		const bottom = Math.max(...ends, ...apexes);
		return new Rect(
			Math.min(firstX, lastX),
			top,
			Math.abs(lastX - firstX),
			bottom - top,
		);
	}

	private splitBySystem(notes: readonly StaveNote[]): StaveNote[][] {
		const segments: StaveNote[][] = [];
		let currentSystem: number | undefined;
		for (const note of notes) {
			const system = this.systemOfNote(note);
			if (segments.length === 0 || system !== currentSystem) {
				segments.push([note]);
				currentSystem = system;
			} else {
				segments.at(-1)?.push(note);
			}
		}
		return segments;
	}

	/* Where a line held to the end of `note` stops: just short of the note after it, or of its
	 * barline. */
	private noteEndX(
		note: DirectionLineEnd,
		after: DirectionLineEnd | undefined,
	): number {
		if (after) {
			const leftEdge =
				after instanceof TabNote
					? after.getAbsoluteX() - after.getWidth() / 2
					: after.getAbsoluteX();
			return leftEdge - DIRECTION_LINE_WORD_GAP;
		}
		const stave = note.checkStave();
		const bar = this.staveRows.get(stave)?.closingBar;
		const inset = bar
			? closingBarlineInset(
					bar,
					stave.getSpacingBetweenLines(),
					this.appearance,
				)
			: 0;
		return stave.getX() + stave.getWidth() - inset - DIRECTION_LINE_WORD_GAP;
	}

	/* What a <bracket>/<dashes> line on one side of `stave` has to clear along its row: the
	 * notes, the slurs and ties, and the words, marks or lyrics on that side. */
	private directionLineObstacles(
		stave: Stave,
		above: boolean,
		notes: Iterable<StaveNote>,
		tabNotes: Iterable<TabNote> = [],
	): Collidable[] {
		const placement = this.staveRows.get(stave);
		const onRow = (other: Stave | undefined) => {
			const at = other && this.staveRows.get(other);
			return placement && at
				? at.system === placement.system && at.row === placement.row
				: other === stave;
		};
		const out: Collidable[] = this.bowsOnRowOf(stave).map((rect) => ({
			rect,
			kind: 'tie',
		}));
		const tabKey = this.tabRowKey(stave);
		for (const curve of this.paintedTabCurves.get(tabKey) ?? []) {
			out.push({ rect: curveBounds(curve), kind: 'tie' });
		}
		for (const rect of this.placedTabLabels.get(tabKey) ?? []) {
			out.push({ rect, kind: 'annotation' });
		}
		for (const note of notes) {
			if (onRow(note.getStave())) {
				out.push({ rect: this.lineNoteObstacle(note, above), kind: 'note' });
			}
		}
		for (const tabNote of tabNotes) {
			if (!onRow(tabNote.getStave())) {
				continue;
			}
			for (const mod of tabNote.getModifiers()) {
				if (mod instanceof TabBend) {
					const rect = mod.inkRect();
					if (rect) {
						out.push({ rect, kind: 'note' });
					}
				} else if (mod instanceof TabTextAnnotation) {
					const baseline = mod.getBaselineY();
					if (baseline !== null) {
						const w = mod.getWidth();
						out.push({
							rect: new Rect(
								tabNote.getAbsoluteX() - w / 2,
								baseline - 14,
								w,
								14,
							),
							kind: 'annotation',
						});
					}
				} else if (mod instanceof TabMark || mod instanceof TabTremolo) {
					const rect = mod.inkRect(tabNote.getAbsoluteX());
					if (rect) {
						out.push({ rect, kind: 'annotation' });
					}
				}
			}
			if (tabNote.hasStem()) {
				const { topY, baseY } = tabNote.getStemExtents();
				out.push({
					rect: new Rect(
						tabNote.getStemX() - 1,
						Math.min(topY, baseY),
						2,
						Math.abs(baseY - topY),
					),
					kind: 'note',
				});
			}
		}
		const row = placement
			? [...this.staveRows.keys()].filter((other) => onRow(other))
			: [stave];
		for (const other of row) {
			const marks = above
				? this.directionPlacer.aboveAnnotationsOn(other)
				: this.directionPlacer.belowAnnotationsOn(other);
			out.push(...marks.map((rect) => ({ rect, kind: 'annotation' as const })));
		}
		if (!above) {
			for (const rect of this.lyricObstaclesOnRowOf(stave)) {
				out.push({ rect, kind: 'lyric' });
			}
		}
		return out;
	}

	/* `note` as a direction line meets it: from the stave out, so the line cannot pass through
	 * its ledger lines, and to the edge of an outer notehead rather than its middle, where the
	 * note's own obstacle ends. */
	private lineNoteObstacle(note: StaveNote, above: boolean): Rect {
		const rect = this.reporter.noteObstacle(note);
		const stave = note.checkStave();
		const headIsOuter =
			!note.hasStem() || note.getStemDirection() === (above ? -1 : 1);
		const head = headIsOuter ? stave.getSpacingBetweenLines() / 2 : 0;
		const top = above
			? rect.top - head
			: Math.min(rect.top, stave.getYForLine(0));
		const bottom = above
			? Math.max(rect.bottom, stave.getYForLine(stave.getNumLines() - 1))
			: rect.bottom + head;
		return new Rect(rect.x, top, rect.w, bottom - top);
	}

	/*
	 * A <bracket>/<dashes> line that left its row to clear something. The room it takes is
	 * reported for the next pass to open. A line continuing a word has also parted from it, as
	 * the word was placed with its measure before the line was resolved: record a band that
	 * moves the word as far on that pass, so the two share a row again (see
	 * DrawPassOptions.hairpinBands).
	 */
	private observeMovedLine(move: MovedDirectionLine): void {
		const { stave, above, by, word } = move;
		const placement = this.staveRows.get(stave);
		if (!placement) {
			return;
		}
		const moved = word?.translate(0, by);
		for (const rect of moved ? [move.rect, moved] : [move.rect]) {
			if (above) {
				this.reporter.growPageTop(rect.top);
				this.spill.recordRise(placement.system, placement.row, stave, rect);
				this.spill.growHighestTop(placement.system, rect.top);
			} else {
				this.reporter.growPageBottom(rect.bottom);
				this.spill.recordDrop(placement.system, placement.row, stave, rect);
			}
		}
		if (!moved) {
			return;
		}
		const bandY = above
			? moved.bottom + WORDS_NOTE_CLEARANCE
			: moved.top - WORDS_NOTE_CLEARANCE - 1;
		const band: HairpinBand = {
			row: placement.row,
			rect: new Rect(moved.x, bandY - stave.getYForLine(0), moved.w, 1),
		};
		pushMapped(
			this.stackedHairpins,
			this.stackedHairpinLog,
			placement.system,
			band,
		);
	}

	/* Split a <bracket>/<dashes> span across system breaks into one segment per system. */
	private splitDirectionLine(
		span: DirectionLineSpan,
		start: DirectionLineEnd,
		stop: DirectionLineEnd,
	): DirectionLineTask[] {
		if (
			typeof start.getStave !== 'function' ||
			typeof stop.getStave !== 'function'
		) {
			return [{ span, start, stop }];
		}
		const startSys = this.systemOfNote(start);
		const stopSys = this.systemOfNote(stop);
		if (startSys < 0 || stopSys < 0 || startSys >= stopSys) {
			return [{ span, start, stop }];
		}
		const startStave = start.getStave();
		const row = startStave ? this.staveRows.get(startStave)?.row : undefined;
		if (row === undefined) {
			return [{ span, start, stop }];
		}
		const tasks: DirectionLineTask[] = [];
		for (let sys = startSys; sys <= stopSys; sys++) {
			let firstStave: Stave | undefined;
			let endX = Number.NEGATIVE_INFINITY;
			for (const [stave, at] of this.staveRows) {
				if (at.system === sys && at.row === row) {
					if (!firstStave || stave.getX() <= firstStave.getX()) {
						firstStave = stave;
					}
					endX = Math.max(endX, stave.getX() + stave.getWidth());
				}
			}
			if (!firstStave || !Number.isFinite(endX)) {
				continue;
			}
			if (sys === startSys) {
				tasks.push({
					span: { ...span, stopEnd: 'none', stopEndLength: null },
					start,
					stop: undefined,
					stave: startStave,
					rightX: endX,
				});
			} else if (sys === stopSys) {
				tasks.push({
					span: { ...span, startEnd: 'none', startEndLength: null },
					start: undefined,
					stop,
					stave: stop.getStave() ?? firstStave,
					leftX: firstStave.getNoteStartX(),
				});
			} else {
				tasks.push({
					span: {
						...span,
						startEnd: 'none',
						stopEnd: 'none',
						startEndLength: null,
						stopEndLength: null,
					},
					start: undefined,
					stop: undefined,
					stave: firstStave,
					leftX: firstStave.getNoteStartX(),
					rightX: endX,
				});
			}
		}
		return tasks;
	}

	private systemEndX(stave: Stave): number {
		const placement = this.staveRows.get(stave);
		let right = stave.getX() + stave.getWidth();
		if (!placement) {
			return right;
		}
		for (const [other, at] of this.staveRows) {
			if (at.system === placement.system && at.row === placement.row) {
				right = Math.max(right, other.getX() + other.getWidth());
			}
		}
		return right;
	}

	/*
	 * Move an ottava bracket's row further from the stave until its label clears the notes it
	 * covers. vexflow parks a TextBracket one text line off the staff, which is right until a
	 * beam reaches into that band (a stem-down beam under an "8vb", a stem-up one over an
	 * "8va") and then the label is drawn straight through the beam line.
	 *
	 * Same shape as {@link dropPedalClear}: a scoped resolver over the span's own notes (the
	 * shared index is per-system and brackets resolve after the last one), and the resolved
	 * shift converted back into the single `line` offset vexflow positions the whole bracket
	 * from. The note obstacles reach the beam-extended stem tip, which is what makes the beam
	 * visible to the probe at all (see SpannerReporter.noteObstacle).
	 */
	private clearOctaveBracket(
		bracket: OttavaBracket,
		notes: StaveNote[],
		above: boolean,
		wedges: readonly Hairpin[],
		endX?: number,
	): void {
		const stave = notes[0]?.getStave();
		if (!stave) {
			return;
		}
		// The baseline vexflow would draw the label on, reproduced from TextBracket.draw.
		// renderText draws upward from a baseline, so the label's ink band is the one font
		// size above it.
		// TextBracket adds Tables.TEXT_HEIGHT_OFFSET_HACK (1, and not exported) to a
		// below-stave line, so match it here or the probe measures the wrong row.
		const baseline = above
			? stave.getYForTopText(OTTAVA_TEXT_LINE)
			: stave.getYForBottomText(OTTAVA_TEXT_LINE + 1);
		const height = Font.convertSizeToPixelValue(bracket.fontInfo.size);
		const hw = this.translator.noteheadHalfWidth();
		const xs = notes.map((note) => note.getAbsoluteX());
		const left = Math.min(...xs) - hw;
		const right =
			endX !== undefined
				? Math.max(Math.max(...xs) + hw, endX)
				: Math.max(...xs) + hw;
		const natural = new Rect(left, baseline - height, right - left, height);
		const halfSpace = stave.getSpacingBetweenLines() / 2;
		const scoped = new CollisionResolver(this.scratchViewport, {});
		for (const note of notes) {
			const obs = this.reporter.noteObstacle(note);
			// noteObstacle uses notehead centers (getNoteHeadBounds), not the ink edges, so a
			// whole note on the 2nd ledger line sits right at the natural baseline with a 0-height
			// box. Expand to cover the notehead's own ±½-space ink without shifting stem tips.
			const headBounds = note.getNoteHeadBounds?.();
			const top =
				headBounds !== undefined
					? Math.min(obs.y, headBounds.yTop - halfSpace)
					: obs.y;
			const bottom =
				headBounds !== undefined
					? Math.max(obs.bottom, headBounds.yBottom + halfSpace)
					: obs.bottom;
			scoped.add({
				rect: new Rect(obs.x, top, obs.w, bottom - top),
				kind: 'note',
			});
			// An ornament (a trill sign) sits above or below the note outside its obstacle, and
			// the octave line must stay clear of it too (Behind Bars p. 29).
			for (const mod of note.getModifiers()) {
				if (mod.getCategory() === 'Ornament') {
					const box = mod.getBoundingBox();
					scoped.add({
						rect: new Rect(box.getX(), box.getY(), box.getW(), box.getH()),
						kind: 'note',
					});
				}
			}
		}
		for (const rect of this.bowsOnRowOf(stave)) {
			scoped.add({ rect, kind: 'tie' });
		}
		const staves = new Set<Stave>();
		for (const note of notes) {
			const noteStave = note.getStave();
			if (noteStave) {
				staves.add(noteStave);
			}
		}
		const placement = this.staveRows.get(stave);
		for (const wedge of wedges) {
			if (wedge.above !== above) {
				continue;
			}
			const wedgeStave = wedge.layoutStave ?? wedge.stave;
			const wedgePlacement = this.staveRows.get(wedgeStave);
			const sameRow =
				placement && wedgePlacement
					? wedgePlacement.system === placement.system &&
						wedgePlacement.row === placement.row
					: staves.has(wedgeStave);
			if (sameRow) {
				scoped.add({ rect: wedge.rect, kind: 'annotation' });
			}
		}
		if (!above) {
			for (const s of staves) {
				for (const rect of this.directionPlacer.dynamicsOn(s)) {
					scoped.add({ rect, kind: 'annotation' });
				}
				for (const rect of this.directionPlacer.belowWordsOn(s)) {
					scoped.add({ rect, kind: 'annotation' });
				}
			}
			for (const rect of this.lyricObstaclesOnRowOf(stave)) {
				scoped.add({ rect, kind: 'lyric' });
			}
		}
		const placed = above
			? scoped.liftClear(natural, WORDS_NOTE_CLEARANCE, {
					yMargin: halfSpace,
				})
			: scoped.dropClear(natural, WORDS_NOTE_CLEARANCE, {
					yMargin: halfSpace,
				});
		// getYForTopText counts away from the stave upward and getYForBottomText downward, so
		// the same "further out" shift has the opposite sign in line units.
		const shift =
			(above ? natural.y - placed.y : placed.y - natural.y) /
			stave.getSpacingBetweenLines();
		bracket.setLine(OTTAVA_TEXT_LINE + shift);
		this.reporter.growPageTop(placed.y);
		this.reporter.growPageBottom(placed.bottom);
		// Report the band the label ended up in so pass two opens room for it, as spill
		// against the neighbouring stave inside the system (a piano 8va sits in the gap
		// under the vocal part's lyrics), and as overflow against the system above.
		if (placement) {
			this.spill.recordStave(placement.system, placement.row, stave, placed);
			if (above) {
				this.spill.growHighestTop(placement.system, placed.y);
			}
		}
	}
}

/* How long each recorded list was when a system began: where its window starts. */
interface SystemStart {
	chords: number;
	tabChords: number;
	pedals: number;
	wedges: number;
}

/* Snapshot taken before drawSystem() so rewind() undoes cross-system spanner state too. */
interface SpannerMark extends SystemStart {
	slurNesting: number;
	bows: number;
	belowOttavas: number;
	placedPedals: number;
	stackedHairpins: number;
	stackedOttavas: number;
	stackedSlurs: number;
}

function pushMapped<K, V>(map: Map<K, V[]>, log: K[], key: K, value: V): void {
	const list = map.get(key);
	if (list) {
		list.push(value);
	} else {
		map.set(key, [value]);
	}
	log.push(key);
}

function rewindMapped<K, V>(map: Map<K, V[]>, log: K[], to: number): void {
	if (log.length <= to) {
		return;
	}
	const drop = new Map<K, number>();
	while (log.length > to) {
		const key = log.pop();
		if (key !== undefined) {
			drop.set(key, (drop.get(key) ?? 0) + 1);
		}
	}
	for (const [key, count] of drop) {
		const list = map.get(key);
		if (!list) {
			continue;
		}
		if (count >= list.length) {
			map.delete(key);
		} else {
			map.set(key, list.slice(0, list.length - count));
		}
	}
}

export interface SpannerResolverOptions {
	context: RenderContext;
	spanners: SpannerBuilder;
	translator: VoiceTranslator;
	spill: SpillTracker;
	directionPlacer: DirectionPlacer;
	/** The driver's bookkeeping the resolver reports back through. */
	reporter: SpannerReporter;
	/** Optional geometry collector for recording hit-testable slur curves. */
	geometry?: GeometryCollector;
	/** The score's <octave-shift> spans; the notes were drawn at the shifted position, and
	 * resolve() draws the bracket that says so over them. */
	octaveShiftSpans: readonly OctaveShiftSpan[];
	/** The score's <bracket>/<dashes> spans, drawn alongside the other spanners. */
	directionLineSpans: readonly DirectionLineSpan[];
	/** Print the "sl." label on tablature slides (the line always draws). */
	showTabSlideText: boolean;
	/** Print "H" / "P" labels above tablature staves for explicit hammer-ons and pull-offs. */
	showTabHammerPullText?: boolean;
	/** The drawable region of the scratch canvas, bounding the scoped collision probes. */
	scratchViewport: Rect;
	/** The system a document measure is drawn on: where a spanner reaching that measure
	 * lands, before anything there is drawn. */
	systemOfMeasure(measureIndex: number): number;
	/** The document's glyphs (an ottava's label among them), or Appearance.NONE. */
	appearance: Appearance;
	/** The font family the notation glyphs draw in. */
	notationFont: string;
	/** The font family score text labels draw in. */
	labelFont?: string;
	/** Musical voice tag for each drawn note, for paint-time voice dimming of spanners. */
	noteVoices?: ReadonlyMap<StaveNote | TabNote, PaintVoice>;
}

/* A hairpin below-stave words ran into: its stave row, and its box with y measured from the
 * stave's top line, so the next pass can place it over its re-spaced stave. */
export interface HairpinBand {
	row: number;
	rect: Rect;
}
