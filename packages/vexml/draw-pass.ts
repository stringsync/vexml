import type {
	Barline as MBarline,
	Measure,
	Note,
	Part,
	Score,
} from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Clef as ClefModifier,
	KeySignature,
	Metrics,
	MetricsDefaults,
	type RenderContext,
	type Stave,
	StaveModifierPosition,
	type StaveNote,
	type StemmableNote,
	type TabNote,
	type TabStave,
	TimeSignature,
} from 'vexflow/core';
import { AttributedClefNote } from './attributed-clef-note';
import {
	type BarlineDecoration,
	type BarlineTranslator,
	NO_DECORATION,
	type VoltaDecoration,
} from './barline-translator';
import { BarlineWidths, type ClosingBar } from './barline-widths';
import { BeforeBarlineCancel } from './before-barline-cancel';
import type { ChordTranslator } from './chord-translator';
import { CollisionResolver } from './collision-resolver';
import type { Config, Gap, GapAppearance } from './config';
import {
	type ConnectorColumn,
	ConnectorDrawer,
	SYSTEM_DIVIDER_HALF_WIDTH,
} from './connector-drawer';
import {
	DEFAULT_BEAM_WIDTH,
	DEFAULT_STEM_WIDTH,
	EPSILON,
	FOOTER_GAP,
	HEADER_GAP,
	LABEL_FONT_SIZE,
	LABEL_GAP,
	LYRIC_ABOVE_NOTE_CLEARANCE,
	LYRIC_NOTE_CLEARANCE,
	STAVE_CLEARANCE,
	STAVE_LINE_DISTANCE,
	VOLTA_NOTE_CLEARANCE,
} from './constants';
import {
	type BarlineFermataTask,
	type BarlineWavyLineTask,
	type DirectionColumn,
	DirectionPlacer,
	type DynamicsTask,
	type FiguredBassTask,
	type HarmonyTask,
	type HarpPedalTask,
	type ImageTask,
	type PictogramTask,
	type SubBeatTarget,
	type SymbolTask,
	type TempoTask,
	type WordsTask,
} from './direction-placer';
import { FontFamilies } from './font-families';
import { FormattedText } from './formatted-text';
import {
	type GapCardGeometry,
	gapCardBox,
	resolveGapOptions,
	resolveGapText,
} from './gap-card';
import { drawGapCard as paintGapCard } from './gap-card-painter';
import type { Gaps } from './gaps';
import {
	GeometryCollector,
	type GeometryMark,
	type RawBarline,
	type RawChordDiagram,
	type RawMarking,
	type RawMeasure,
	type RawNote,
	type RawStave,
} from './geometry-collector';
import { GroupTimePlaceholder } from './group-time-placeholder';
import type { GroupTimeSignature } from './group-time-signature';
import { harmonyColumnSpacing } from './harmony-spacing';
import {
	HEADER_LINE_DESCENT,
	HEADER_LINE_STEP,
	type HeaderLine,
	HeaderPlan,
	headerEnclosurePadding,
} from './header-plan';
import { Ink } from './ink';
import { drawLabelSpans } from './label-spans';
import type { DocumentSystem, MeasureBox, ScoreLayout } from './layout-planner';
import { LoadedImages } from './loaded-images';
import {
	compareVerseIds,
	type LyricPlacement,
	type LyricVerseSlot,
	makeLyricVerseKey,
} from './lyric-mark';
import { LyricPlacer } from './lyric-placer';
import { MeasureStyleDrawer } from './measure-style-drawer';
import { MidKeyNote } from './mid-key-note';
import { MidTimeNote } from './mid-time-note';
import { NonArpeggioBracket } from './non-arpeggio-bracket';
import type { PaintContext, PaintContextMark } from './paint-context';
import type { PaintList, PaintListMark } from './paint-list';
import type { PaintVoice } from './paint-op';
import { RecordingCanvasContext } from './recording-canvas-context';
import { RepeatWingDrawer } from './repeat-wing-drawer';
import {
	barlineColorOf,
	type DirectionLineSpan,
	isPrinted,
	type MeasureStyleMark,
	type OctaveShiftSpan,
	type PartGroup,
	type ScoreReader,
	type SubBeatAnchor,
	type SystemDividersPlan,
} from './score-reader';
import type { SignatureTranslator } from './signature-translator';
import type { SpannerBuilder } from './spanner-builder';
import { type HairpinBand, SpannerResolver } from './spanner-resolver';
import { SpillTracker, type StaveSpill } from './spill-tracker';
import { StaffKeySignature } from './staff-key-signature';
import { StaveBuilder, type StaveColumn } from './stave-builder';
import { StaveFactory } from './stave-factory';
import type { StavePlan, SystemStavePlan } from './stave-plan';
import { StemWidth } from './stem-width';
import {
	type FormatColumn,
	type PendingStave,
	SystemFormatter,
} from './system-formatter';
import type { TabVoiceTranslator } from './tab-voice-translator';
import {
	type ArpeggioJoinCandidate,
	joinArpeggios,
	UnbrokenArpeggio,
} from './unbroken-arpeggio';
import { VoiceBuilder } from './voice-builder';
import type { VoiceTranslator } from './voice-translator';

const DYNAMIC_CHANGE_WORD =
	/\b(?:cresc|crescendo|dim|diminuendo|decresc|decrescendo)\b/i;
const SUBITO_WORD = /^(?:sub\.|subito)$/i;

/*
 * Draw the score one system at a time. `topOverflow` maps a systemIndex to extra space to reserve
 * above that system so its notes (which rise above its own top stave) clear the system
 * before it: measured on a first pass and applied on a second (see the driver in
 * ScoreDrawer.draw). drawSystem() draws one system and settles its spanners; observe() reports
 * what it measured; a system that needs room is rewound to its mark() and drawn again with the
 * maps the pass was given updated. finish() draws the header and footer and returns the page
 * extents. One instance draws a whole score, in system order.
 */
export class DrawPass {
	private readonly boxes: MeasureBox[];
	private readonly totalStaves: number;
	private readonly softmaxFactor: number;
	private readonly systemGap: number;
	private readonly documentSystems: DocumentSystem[] | undefined;
	private readonly labelIndent: number;
	private readonly laterLabelIndent: number;
	// When false, tab staves are dropped: iterate visibleStaffNumbers, not staveCount.
	private readonly showTabTuplets: boolean;
	private readonly showTabs: boolean;
	// When false, notation staves are dropped the same way tab staves are.
	private readonly showNotation: boolean;
	/* score.parts rebuilds its array on every read, so hold it once. */
	private readonly parts: Part[];
	// Document measure index -> the gap spec rendered there (empty when config has none).
	private readonly gaps: ReadonlyMap<number, Gap>;
	// Decoded <image> directions prepared before layout.
	private readonly images: LoadedImages;
	// The multirest bars to draw over this column's staves, once those staves are on the canvas.
	private columnMultiRests: Array<{
		stave: Stave;
		row: number;
		count: number;
		symbols: boolean;
	}> = [];
	// The <measure-style> signs to draw over this column's staves, in their notes' place.
	private columnMeasureStyles: Array<{ stave: Stave; mark: MeasureStyleMark }> =
		[];
	// Ink roles (see Ink), resolved to config.fonts' colors when the ops are painted. notationColor
	// is the context's default fill/stroke, so every vexflow-engraved glyph (noteheads, stems,
	// staves, clefs) inherits it; textColor marks the words vexml types itself.
	private readonly notationColor: string;
	private readonly textColor: string;

	// One note map for the whole score: ties and slurs can span a barline, so their
	// two endpoints may live in different measures. Notes are drawn measure by
	// measure (recording into this map); the spanners are resolved once at the end.
	private readonly byLead = new Map<Note, StaveNote>();

	// The same arrangement for tablature staves: hammer-ons/pull-offs also span
	// barlines, so TAB notes record into their own map and resolve at the end.
	private readonly byTabLead = new Map<Note, TabNote>();

	// The rests and held notes tab leaves unprinted. Kept apart from byTabLead, whose readers
	// expect a fret; a chord symbol can still change over one.
	private readonly byTabGhost = new Map<Note, StemmableNote>();

	// Drawn note -> its musical voice tag, shared by VoiceBuilder, SystemFormatter,
	// LyricPlacer, and SpannerResolver so every voice-owned op carries its voice identity.
	private readonly noteVoices = new Map<StaveNote | TabNote, PaintVoice>();

	// Systems stack top-to-bottom. Each is placed below the previous system's lowest
	// drawn content (notes + staff lines), so deep ledger lines push the next system
	// down instead of colliding with it: fixed spacing can't, since note range is
	// unbounded. The symmetric hazard (the next system's notes rising above its own
	// top stave into that gap) is covered by topOverflow, measured on a prior pass.
	private pageBottom = 0;
	private pageTop = Infinity;
	// Per-system page bounds and starting y, captured as each system settles for incremental splicing.
	private systemPageTop = Infinity;
	private systemPageBottom = 0;
	private readonly systemPageBounds = new Map<
		number,
		{ top: number; bottom: number }
	>();
	private readonly systemTopYs = new Map<number, number>();
	// Hit-index geometry collected this pass, in scratch space; the caller shifts it into
	// final score space once cropTop is known. Only the final pass's arrays are kept.
	private readonly geometry = new GeometryCollector();
	private systemTopY: number;
	private systemContentBottom: number;
	// Each finished system's content bottom, for pagination (see run's systemExtents).
	private readonly systemBottoms = new Map<number, number>();
	// The score header (showHeader), drawn above the first system once its ink is known, and
	// the page width it centers on. headerTop is where it was drawn, for the crop and pages.
	private readonly header: HeaderPlan | null;
	private readonly enclosureWidth: number | undefined;
	private headerWidth: number;
	private headerTop: number | null = null;
	// Each system's staff lines: the top line of its top stave to the bottom line of its bottom one.
	private readonly staveLines = new Map<number, SystemExtent>();
	// Each system's horizontal stave span: left edge of its opening stave to right edge of its last.
	private readonly staveEdges = new Map<
		number,
		{ left: number; right: number }
	>();
	// Systems that open a new page (no system divider above them).
	private readonly pageBreakSystems = new Set<number>();
	private readonly systemDividers: SystemDividersPlan;
	private currentSystem = -1;
	// Per-system staff visibility plans (suppression of empty print-object="no" staves).
	private readonly systemStavePlans = new Map<number, SystemStavePlan>();
	private currentSystemStaves: SystemStavePlan | undefined;
	private readonly staveOffsets: number[];
	private readonly systemStaveOffsets:
		| ReadonlyMap<number, number[]>
		| undefined;
	// The measures each system draws, in order; a measure with no box (inside a multirest run)
	// draws nothing and belongs to none.
	// Where the system being drawn began pinning lyrics, for its spill report.
	private systemLyricStart = 0;
	// Per-system collision index of everything already drawn (notes, high ties, placed
	// chord symbols/words/diagrams). The above-stave annotations query it to nudge clear of
	// obstacles, and chord diagrams use it to space apart across a barline (replacing an old
	// running-cursor). Reset at each system start (x/y restart); see the system-change
	// block. ALL nudge logic funnels through here; see AGENTS.md, "Collisions and nudges".
	private readonly collisionResolver: CollisionResolver;
	// The drawable region of the scratch canvas. Anything escaping it is in "no-man's land"
	// and gets clipped, so warn: the slack that prevents this (LEDGER_HEADROOM/topSlack)
	// is then the knob to grow. Vertical edges only; horizontal page overflow is separate.
	private readonly scratchViewport: Rect;
	// The vertical measurements this pass takes for the next one: stave-row spill, system
	// top overflow, and the decoration ceiling measure boxes grow to.
	private readonly spill = new SpillTracker();
	// Lead measure index -> how many measures its <multiple-rest> consolidates.
	private readonly multiRestLeads: ReadonlyMap<number, number>;
	// Last non-edge measure that gets a box in the full score, so progressive renders do not
	// mistake the end of the latest placed batch for the end of the score.
	private readonly lastDrawnMeasure: number;
	// Every part's repeat/volta barline decorations, resolved once for the whole document
	// (a volta's inner measures are only knowable from the measures around them).
	private readonly partDecorations: BarlineDecoration[][];
	// The first part's decorations: repeat boundaries and repeat-times labels apply across
	// the system.
	private readonly decorations: BarlineDecoration[];

	// Per-measure-column state: the measure loop's locals, shared by the methods cut
	// out of it below. Reset at the top of drawMeasureColumn (per-part fields in its
	// part loop) exactly where the original loop declared them.
	private measureX = 0;
	private measureWidth = 0;
	// Width at the right end of this measure the notes must NOT format into, so a words
	// directive on the last note has room to print before the barline (see MeasureBox).
	private measureTrailingPad = 0;
	// The same at the LEFT end, so a centered words directive on the first note prints clear
	// of the opening barline instead of across it (see MeasureBox).
	private measureLeadingPad = 0;
	private systemIndex = 0;
	// Per system, how far right it is drawn from where the layout put it (see shiftSystem).
	private readonly shifts = new Map<number, number>();
	private isSystemStart = false;
	private isSystemEnd = false;
	private hasLeadingGap = false;
	private isLastMeasure = false;
	private opensScore = false;
	private edge: MeasureBox['edge'] = null;
	private isGap = false;
	private gapAppearance: GapAppearance | null = null;
	private suppressGapStaves = false;
	private currentGapCard: GapCardGeometry | null = null;
	private readonly gapDefaults: Config['gapStyle'];
	// This measure's right <bar-style>, or null when it declares none. See BAR_STYLE_TYPES
	// for which values vexflow draws itself and drawCustomBarline for the rest.
	private barStyle: string | null = null;
	private partBarStyles: Array<string | null> = [];
	private barColor: string | null = null;
	private begBarColor: string | null = null;
	// This measure's repeat dots and volta bracket, plus the neighbors' repeat state: a
	// backward repeat butted against the next measure's forward repeat prints as one
	// back-to-back sign rather than two, so each edge needs to see the other side.
	private decoration: BarlineDecoration = NO_DECORATION;
	private repeatBoth = false;
	private suppressBegRepeat = false;
	private systemY = 0;
	private staveRow = 0;
	private systemTop: Stave | undefined;
	private systemBottom: Stave | undefined;
	// Every part's staves are formatted together as one column so notes at the same
	// tick line up vertically across the whole system, not just within a part.
	// Standard engraving aligns all instruments on the beat, and a notation+tab pair
	// split into separate MusicXML parts must align the same as a single two-stave
	// part. Built per part below, then formatted and drawn once after the part loop.
	private systemPending: PendingStave[] = [];
	// Verse baselines: shared per stave row, measured this pass and re-pinned on the next.
	private readonly lyricPlacer: LyricPlacer;
	private scoreLyricOrder: Map<string, number> | null = null;
	private systemLyricSlots = new Map<string, LyricVerseSlot>();
	// Builds each measure column's staves: clef/key/time, barlines, and the repeat, volta
	// and measure-number furniture. Fed the measure loop's locals through staveColumn().
	private readonly staveBuilder: StaveBuilder;
	private readonly measureStyleDrawer: MeasureStyleDrawer;
	private readonly repeatWingDrawer: RepeatWingDrawer;
	// Translates each staff's mdom voices into the vexflow voices the formatter consumes,
	// filling byLead/byTabLead as the notes are built; a part's cross-staff beams are built
	// once all of its staves are pending.
	private readonly voiceBuilder: VoiceBuilder;
	// Justifies and draws each completed measure column's pending staves. Fed the measure
	// loop's locals through formatColumn().
	private readonly systemFormatter: SystemFormatter;
	// The beside-stave text the score types itself: rehearsal/tempo marks, chord
	// symbols/diagrams, words, dynamics, figured bass, direction lines. Fed the measure
	// loop's locals through directionColumn().
	private readonly directionPlacer: DirectionPlacer;

	// How far this system's volta brackets have to rise off their default gap to clear the
	// notes under them, measured this pass and applied on the next (see voltaLifts).
	private observedVoltaLifts = new Map<number, number>();
	// This column's volta bracket at its unlifted height, or null when the column carries no
	// bracket. Set while the staves are built, read once the notes have been formatted.
	private columnVoltaBox: Rect | null = null;
	// Every stave of the measure column being built, drawn once the whole column exists so a
	// repeat sign can be lined up across staves that reserve different opening widths.
	private columnStaves: Stave[] = [];
	// Whose each of columnStaves is: its part's id and its 1-based staff number.
	private columnStaveOwners = new Map<
		Stave,
		{ part: string; staff: number; row: number }
	>();
	// Where this column's opening repeat sign ended up once aligned, so the connector that
	// carries it across the staves can be placed there too. Null when there is no such sign.
	private begRepeatX: number | null = null;
	private endBarX: number | null = null;
	private tempoTasks: Array<{ stave: Stave } & TempoTask> = [];
	private capoTasks: Array<{ stave: Stave; fret: number }> = [];
	// Chord symbols, drawn after the system is formatted so each sits at its
	// note's laid-out x.
	private harmonyTasks: HarmonyTask[] = [];
	// Words directions (e.g. "ritardando"), each drawn on its stave's `placement` side at
	// the laid-out x of the note it applies to.
	private wordsTasks: WordsTask[] = [];
	// <barline> fermatas, drawn on the barline's laid-out x once the system is formatted.
	private fermataTasks: BarlineFermataTask[] = [];
	// <barline> wavy-lines, drawn on the barline's laid-out x once the system is formatted.
	private wavyLineTasks: BarlineWavyLineTask[] = [];
	// Dynamics markings (p, mf, sfz, …), queued like wordsTasks but drawn in the notation
	// font when `glyph` says the marking spells out of SMuFL's dynamic letters.
	private dynamicsTasks: DynamicsTask[] = [];
	private symbolTasks: SymbolTask[] = [];
	// <figured-bass> stacks, queued like the other note-anchored annotations.
	private pictogramTasks: PictogramTask[] = [];
	private imageTasks: ImageTask[] = [];
	private figuredBassTasks: FiguredBassTask[] = [];
	private staveByStaffKey = new Map<string, Stave>();
	private harpPedalTasks: HarpPedalTask[] = [];
	// A part's staves are built here, then formatted and drawn together below so
	// notes at the same tick align vertically across staves (notation over tab).
	private pendingStaves: PendingStave[] = [];
	// This measure column's top/bottom stave per part index, so a <part-group> connector
	// can span from one part's top stave to another's bottom. Sparse: a part with no
	// measure here has no entry.
	private partStaves: Array<{ top: Stave; bottom: Stave } | undefined> = [];
	private partAllStaves: Array<Stave[] | undefined> = [];
	// The <part-group> spans from the <part-list>, outermost first. Fixed for the score.
	private readonly partGroups: PartGroup[];
	// The part runs whose time signature draws once, large, across them (<group-time/>).
	private readonly groupTimeSpans: Array<{ fromPart: number; toPart: number }>;
	// This column's large time signatures by span index, filled as its staves are built.
	private groupTimes = new Map<number, GroupTimeSignature>();
	// The vertical furniture joining staves: braces/brackets and part-group connectors at a
	// system start, barline runs across parts, custom/repeat barlines. Fed the measure
	// loop's locals through connectorColumn().
	private readonly connectorDrawer: ConnectorDrawer;
	// The per-note octave offset the score's <octave-shift> spans imply. Fixed for the
	// score; filled in the constructor (the spans themselves go to the spanner resolver).
	private readonly octaveShiftByNote = new Map<Note, number>();
	// The whole-score spanners (ties, slurs, wedges, pedals, ottava brackets and friends)
	// recorded into during the measure loop and resolved once after the last measure, when
	// every note is placed.
	private readonly spannerResolver: SpannerResolver;
	readonly translator: VoiceTranslator;
	private readonly signatures: SignatureTranslator;
	private readonly staves: StavePlan;
	private readonly reader: ScoreReader;
	readonly spanners: SpannerBuilder;
	private readonly context: RenderContext;
	private readonly score: Score;
	private readonly labelFont: string;
	private readonly documentFonts: boolean;
	private readonly documentLayout: boolean;
	private readonly documentPositions: 'follow' | 'strict' | undefined;
	readonly notationFont: string;
	private readonly topOverflow: Map<number, number>;
	private readonly list: PaintList;
	private readonly paint: PaintContext;
	// Measured on the previous pass and reserved on this one; empty on the first pass.
	private readonly voltaLifts: Map<number, number>;
	private readonly hairpinBands: Map<number, HairpinBand[]>;
	private readonly ottavaBands: Map<number, HairpinBand[]>;
	private readonly slurBands: Map<number, HairpinBand[]>;
	private readonly trillLifts: Map<number, Map<Note, number>>;

	constructor(opts: DrawPassOptions) {
		const {
			chords,
			tab,
			barlines,
			config,
			configuredGaps,
			layout,
			topSlack,
			scratchHeight,
			signatures,
			staves,
			reader,
			context,
			score,
			labelFont,
			topOverflow,
			list,
			paint,
		} = opts;
		this.translator = opts.translator;
		this.signatures = signatures;
		this.staves = staves;
		this.reader = reader;
		this.spanners = opts.spanners;
		this.context = context;
		this.score = score;
		this.labelFont = labelFont;
		this.notationFont = opts.notationFont;
		this.topOverflow = topOverflow;
		this.list = list;
		this.paint = paint;
		const { translator, spanners, notationFont } = this;
		this.voltaLifts = opts.voltaLifts ?? new Map();
		this.hairpinBands = opts.hairpinBands ?? new Map();
		this.ottavaBands = opts.ottavaBands ?? new Map();
		this.slurBands = opts.slurBands ?? new Map();
		this.trillLifts = opts.trillLifts ?? new Map();
		const {
			boxes,
			staveOffsets,
			systemStaveOffsets,
			totalStaves,
			softmaxFactor,
			systemGap,
			width,
			labelIndent,
			partLabelIndent,
			laterLabelIndent,
			abbreviationIndent,
		} = layout;
		// Read as drawn, never copied: a plan made a system at a time fills them in as it goes
		// (see LayoutPlan), so later systems may not be placed yet when an earlier one draws.
		this.boxes = boxes;
		this.staveOffsets = staveOffsets;
		this.systemStaveOffsets = systemStaveOffsets;
		this.totalStaves = totalStaves;
		this.softmaxFactor = softmaxFactor;
		this.systemGap = systemGap;
		this.documentSystems = layout.documentSystems;
		this.labelIndent = labelIndent;
		this.laterLabelIndent = laterLabelIndent;
		const { measureNumbering, showTabSlideText, showTabHammerPullText } =
			config;
		this.showTabTuplets = config.showTabTuplets;
		this.showTabs = config.showTabs;
		this.showNotation = config.showNotation;
		this.gapDefaults = config.gapStyle;
		this.notationColor = Ink.NOTATION;
		this.textColor = Ink.TEXT;
		this.documentFonts = config.documentFonts;
		this.documentPositions =
			config.layout.type !== 'panoramic' &&
			config.layout.documentLayout !== 'ignore'
				? config.layout.documentLayout
				: undefined;
		this.documentLayout = this.documentPositions !== undefined;
		this.parts = this.score.parts;
		this.gaps = configuredGaps.byMeasureIndex();
		this.images = opts.images ?? LoadedImages.EMPTY;
		this.partGroups = this.reader.partGroups(this.score);
		this.groupTimeSpans = this.reader.groupTimeSpans(this.score);
		this.systemDividers = this.reader.systemDividersOf(this.score);
		this.header = HeaderPlan.of(
			config,
			this.reader.headerOf(this.score),
			this.reader.headerStylesOf(this.score),
			this.images,
		);
		this.enclosureWidth = layout.appearance.lineWidth('enclosure') ?? undefined;
		this.headerWidth = width;
		// A notation+TAB pair split across parts is ONE instrument that just happens to be
		// written as two parts, and it's bracketed as one (see partsPairTabWithNotation), so
		// its barline runs through the pair too: the barline run has to agree with what the
		// connector groups, or the bracket says "one instrument" while the gap says "two".
		const barlineBreaks = this.staves.partsPairTabWithNotation(this.parts)
			? new Set<number>()
			: this.reader.barlineBreaks(this.score);
		this.connectorDrawer = new ConnectorDrawer(context, reader, this.staves, {
			parts: this.parts,
			partGroups: this.partGroups,
			groupTimeSpans: this.groupTimeSpans,
			mensurstrichSpans: this.reader.mensurstrichSpans(this.score),
			barlineBreaks,
			totalStaves: this.totalStaves,
			labelIndent: this.labelIndent,
			partLabelIndent,
			laterLabelIndent,
			abbreviationIndent,
			labelFont,
			documentFonts: this.documentFonts,
			notationColor: this.notationColor,
			textColor: this.textColor,
		});
		// <octave-shift> spans, resolved up front: every note under one draws an octave (or
		// two, or three) off its sounding pitch, so buildNotes needs the answer per note
		// before it builds anything, and the finish pass draws the brackets over them.
		const octaveShiftSpans: OctaveShiftSpan[] = [];
		const directionLineSpans: DirectionLineSpan[] = [];
		for (const part of this.parts) {
			if (this.staves.visibleNumbers(part).length === 0) {
				continue;
			}
			for (const span of this.reader.octaveShiftsOf(part)) {
				octaveShiftSpans.push(span);
				for (const note of span.notes) {
					this.octaveShiftByNote.set(note, span.octaves);
				}
			}
			directionLineSpans.push(...this.reader.directionLinesOf(part));
		}
		const multiRests = reader.multiRestsOf(this.parts);
		this.multiRestLeads = multiRests.leads;
		this.lastDrawnMeasure = lastDrawnMeasureOf(
			layout.measureCount,
			this.gaps,
			multiRests.hidden,
		);
		this.partDecorations = this.parts.map((part) =>
			barlines.decorations(
				reader.measureRepeats(part.measures),
				this.multiRestLeads,
			),
		);
		this.decorations = this.partDecorations[0] ?? [];
		this.systemTopY = layout.top + topSlack;
		this.systemContentBottom = this.systemTopY;
		this.collisionResolver = new CollisionResolver(
			new Rect(0, 0, width, scratchHeight),
			{},
		);
		this.measureStyleDrawer = new MeasureStyleDrawer(this.context);
		this.repeatWingDrawer = new RepeatWingDrawer(this.context);
		this.staveBuilder = new StaveBuilder({
			signatures: this.signatures,
			reader,
			staves: this.staves,
			context,
			collisionResolver: this.collisionResolver,
			spill: this.spill,
			gaps: configuredGaps,
			parts: this.parts,
			partGroups: this.partGroups,
			groupTimeSpans: this.groupTimeSpans,
			totalStaves: this.totalStaves,
			measureNumbering,
			textColor: this.textColor,
			staveOffsets,
			systemStaveOffsets,
			voltaLifts: this.voltaLifts,
			appearance: layout.appearance,
			tabStems: tab.hasStems(),
		});
		this.lyricPlacer = new LyricPlacer(
			translator,
			context,
			this.collisionResolver,
			{
				notationColor: this.notationColor,
				lyricDrops: opts.lyricDrops,
				documentPositions:
					config.layout.type !== 'panoramic' &&
					config.layout.documentLayout !== 'ignore'
						? config.layout.documentLayout
						: undefined,
				extendWidth: layout.appearance.lineWidth('extend'),
				hyphenDistance: layout.appearance.distance('hyphen'),
				noteVoices: this.noteVoices,
			},
		);
		this.voiceBuilder = new VoiceBuilder(translator, tab, reader, spanners, {
			softmaxFactor: this.softmaxFactor,
			octaveShiftByNote: this.octaveShiftByNote,
			byLead: this.byLead,
			byTabLead: this.byTabLead,
			byTabGhost: this.byTabGhost,
			noteVoices: this.noteVoices,
			crossStaffBeaming: config.crossStaffBeaming,
		});
		this.systemFormatter = new SystemFormatter({
			context,
			translator,
			chords,
			spanners,
			connectorDrawer: this.connectorDrawer,
			lyricPlacer: this.lyricPlacer,
			collisionResolver: this.collisionResolver,
			spill: this.spill,
			// The pass's own bookkeeping, handed over as a narrow view: the spill a note
			// measurement records is banded under the system its stave was registered on.
			reporter: { systemOf: (stave) => this.systemOf(stave) },
			reader,
			documentPositions:
				config.layout.type !== 'panoramic' &&
				config.layout.documentLayout !== 'ignore'
					? config.layout.documentLayout
					: undefined,
			softmaxFactor: this.softmaxFactor,
			notationColor: this.notationColor,
			byLead: this.byLead,
			noteVoices: this.noteVoices,
			crossStaveNotes: this.voiceBuilder.crossStaveNotes(),
		});
		this.scratchViewport = new Rect(0, 0, width, scratchHeight);
		this.directionPlacer = new DirectionPlacer(
			context,
			reader,
			this.collisionResolver,
			this.geometry,
			this.spill,
			// The pass's own bookkeeping, handed over as a narrow view: row resolution
			// reads the pending registry, and the crop bounds live here with the rest of
			// the page state.
			{
				rowOf: (stave) => this.rowOf(stave),
				ownerOf: (stave) => this.columnStaveOwners.get(stave),
				recordAnnotationSpill: (stave, rect) =>
					this.recordAnnotationSpill(stave, rect),
				recordAnnotationDrop: (stave, rect) =>
					this.recordAnnotationDrop(stave, rect),
				dropLyricsBelow: (system, stave, rect) =>
					this.dropLyricsBelow(system, stave, rect),
				growPageTop: (top) => {
					this.growPageTop(top);
				},
				growPageBottom: (bottom) => {
					this.growPageBottom(bottom);
				},
			},
			{
				labelFont,
				documentFonts: config.documentFonts,
				// A panoramic layout has no document layout to follow.
				documentPositions:
					config.layout.type !== 'panoramic' &&
					config.layout.documentLayout !== 'ignore'
						? config.layout.documentLayout
						: undefined,
				notationFont,
				notationColor: this.notationColor,
				textColor: this.textColor,
				scratchViewport: this.scratchViewport,
				appearance: layout.appearance,
				harmonyOffsets: opts.harmonyOffsets,
			},
		);
		this.spannerResolver = new SpannerResolver({
			context,
			spanners,
			translator,
			spill: this.spill,
			directionPlacer: this.directionPlacer,
			geometry: this.geometry,
			// The pass's own bookkeeping again, as a narrow view: the note obstacles come
			// from the note measurements the system formatter takes, and the crop bounds
			// live here with the rest of the page state.
			reporter: {
				noteObstacle: (note) => this.systemFormatter.noteRect(note),
				lyricObstacles: (stave, placement) =>
					this.lyricPlacer
						.pinnedSyllables()
						.filter(
							(syllable) =>
								syllable.stave === stave &&
								(!placement || syllable.lyric.placement === placement),
						)
						.map((syllable) => syllable.rect),
				dropLyricsBelow: (system, row, stave, bottom) => {
					this.lyricPlacer.requestDrop(
						system,
						row,
						bottom + LYRIC_NOTE_CLEARANCE - stave.getBottomLineY(),
					);
					// This system's verse spill was reported before a bow wrapping into a
					// later system landed: report it again at the deeper drop.
					this.reportVerseSpill(system, 0);
				},
				raiseLyricsAbove: (system, row, stave, top) => {
					this.lyricPlacer.requestRise(
						system,
						row,
						stave.getYForLine(0) - (top - LYRIC_ABOVE_NOTE_CLEARANCE),
					);
					this.reportVerseSpill(system, 0);
				},
				growPageTop: (top) => {
					this.growPageTop(top);
				},
				growPageBottom: (bottom) => {
					this.growPageBottom(bottom);
				},
				growSystemBottom: (bottom) => {
					this.growPageBottom(bottom);
					this.systemContentBottom = Math.max(this.systemContentBottom, bottom);
				},
			},
			octaveShiftSpans,
			directionLineSpans,
			showTabSlideText,
			showTabHammerPullText,
			scratchViewport: this.scratchViewport,
			systemOfMeasure: (m) =>
				this.systemOfMeasure(configuredGaps.displayIndex(m)),
			appearance: layout.appearance,
			notationFont,
			labelFont,
			noteVoices: this.noteVoices,
		});
		// The context's default ink: every vexflow glyph with no explicit style inherits it, and it
		// survives the save()/restore() pairs below since it's set before any of them. Text vexml
		// types itself overrides to textColor inline.
		this.context.setFillStyle(this.notationColor);
		this.context.setStrokeStyle(this.notationColor);
		// Stems ignore the context stroke above: Stem.drawWithStyle paints them with
		// Metrics.Stem.strokeStyle (hardcoded 'black') on top of it. Override that metric too:
		// global VexFlow state like setFonts, set afresh by every pass.
		MetricsDefaults.Stem.strokeStyle = this.notationColor;
		Metrics.clear('Stem');
		// The document's line widths, when the layout follows it. The stem width is vexflow's
		// global too, set afresh like the stroke above so one score's never leaks into the next.
		new StemWidth().set(
			layout.appearance.lineWidth('stem') ?? DEFAULT_STEM_WIDTH,
		);
		new BarlineWidths().set(
			layout.appearance.lineWidth('light barline'),
			layout.appearance.lineWidth('heavy barline'),
			layout.appearance.lineWidth('beam') ?? DEFAULT_BEAM_WIDTH,
		);
		spanners.useAppearance(layout.appearance);
		spanners.useDocumentCurves(
			config.layout.type !== 'panoramic' &&
				config.layout.documentLayout !== 'ignore',
		);
	}

	/* The measures of `system`, in order: the ones whose box the plan placed on it. */
	private measuresOf(system: number): number[] {
		const measures: number[] = [];
		for (const [m, box] of this.boxes.entries()) {
			if (box?.systemIndex === system) {
				measures.push(m);
			}
		}
		return measures;
	}

	/* Per-system staff visibility plan for `system`, cached once computed. */
	private systemStavesOf(system: number): SystemStavePlan {
		let plan = this.systemStavePlans.get(system);
		if (!plan) {
			const musicMeasures = this.measuresOf(system).filter(
				(m) => !this.boxes[m]?.edge && !this.gaps.has(m),
			);
			plan = this.staves.forSystem(this.parts, musicMeasures);
			this.systemStavePlans.set(system, plan);
		}
		return plan;
	}

	/* Reserve vertical bounds for a suppressed staff whose explicit print-spacing="yes"
	 * keeps a blank cutaway slot open at the top or bottom of the system. */
	private reserveSpacerRow(row: number, sysStaves: SystemStavePlan): void {
		const offsets =
			this.systemStaveOffsets?.get(this.systemIndex) ?? this.staveOffsets;
		const staveY = this.systemY + (offsets[row] ?? 0);
		const topLine = staveY + 4 * STAVE_LINE_DISTANCE;
		const bottomLine = staveY + 8 * STAVE_LINE_DISTANCE;
		if (row < sysStaves.topRow) {
			this.growPageTop(topLine);
			this.spill.growHighestTop(this.systemIndex, topLine);
			const lines = this.staveLines.get(this.systemIndex);
			this.staveLines.set(this.systemIndex, {
				top: Math.min(lines?.top ?? topLine, topLine),
				bottom: Math.max(lines?.bottom ?? bottomLine, bottomLine),
			});
		}
		if (row > sysStaves.bottomRow) {
			this.growPageBottom(bottomLine);
			this.systemContentBottom = Math.max(this.systemContentBottom, bottomLine);
			const lines = this.staveLines.get(this.systemIndex);
			this.staveLines.set(this.systemIndex, {
				top: Math.min(lines?.top ?? topLine, topLine),
				bottom: Math.max(lines?.bottom ?? bottomLine, bottomLine),
			});
		}
	}

	/*
	 * Chain joinable arpeggios of a measure's chords that start on the same beat into one
	 * continuous wavy line: the topmost chord draws it, the rest go quiet.
	 */
	private joinUnbrokenArpeggios(measure: Measure): void {
		const candidates: ArpeggioJoinCandidate[] = [];
		for (const chord of measure.chords) {
			const staveNote = this.byLead.get(chord.lead);
			const beat = chord.lead.measureBeat;
			if (!staveNote || beat === null) {
				continue;
			}
			const staff = Number(chord.lead.staff);
			for (const mod of staveNote.getModifiers()) {
				if (mod instanceof UnbrokenArpeggio) {
					candidates.push({ beat, staff, stroke: mod, staveNote });
				}
			}
		}
		joinArpeggios(candidates);
	}

	/*
	 * Pair cross-staff <non-arpeggiate> ends on the same beat and number into one continuous
	 * bracket: an upper staff's type="top" joins a lower staff's type="bottom" so the top
	 * chord draws one spine across both staves and the lower chord stays quiet.
	 */
	private joinNonArpeggioBrackets(measure: Measure): void {
		const byKey = new Map<
			string,
			Array<{
				staff: number;
				bracket: NonArpeggioBracket;
				staveNote: StaveNote;
			}>
		>();
		for (const chord of measure.chords) {
			const staveNote = this.byLead.get(chord.lead);
			const bracket = staveNote
				?.getModifiers()
				.find((mod) => mod instanceof NonArpeggioBracket);
			const beat = chord.lead.measureBeat;
			if (
				!staveNote ||
				!(bracket instanceof NonArpeggioBracket) ||
				bracket.end === 'both' ||
				beat === null
			) {
				continue;
			}
			const key = `${beat}:${bracket.number}`;
			const group = byKey.get(key) ?? [];
			group.push({
				staff: Number(chord.lead.staff),
				bracket,
				staveNote,
			});
			byKey.set(key, group);
		}
		for (const group of byKey.values()) {
			group.sort((a, b) => a.staff - b.staff);
			const top = group.find((entry) => entry.bracket.end === 'top');
			const bottom = group.findLast((entry) => entry.bracket.end === 'bottom');
			if (!top || !bottom || top.staff >= bottom.staff) {
				continue;
			}
			top.bracket.join(bottom.bracket, bottom.staveNote);
		}
	}

	/* The system measure `m` is drawn on; a measure inside a multirest run is drawn on its
	 * lead's. */
	systemOfMeasure(m: number): number {
		for (let i = Math.min(m, this.boxes.length - 1); i >= 0; i--) {
			const box = this.boxes[i];
			if (box) {
				return box.systemIndex;
			}
		}
		return 0;
	}

	/* Where `system`'s draw begins, taken before drawSystem so a redraw can come back to it. */
	mark(system: number): SystemMark {
		return {
			system,
			pageTop: this.pageTop,
			pageBottom: this.pageBottom,
			systemTopY: this.systemTopY,
			systemContentBottom: this.systemContentBottom,
			currentSystem: this.currentSystem,
			geometry: this.geometry.mark(),
			lyrics: this.lyricPlacer.mark(),
			dynamics: this.directionPlacer.mark(),
			spanners: this.spannerResolver.mark(),
			list: this.list.mark(),
			paint: this.paint.mark(),
		};
	}

	/*
	 * Undo drawSystem back to `mark`: its ops leave the recording and everything it measured or
	 * queued is forgotten, so the system can be drawn again under the maps this pass was given.
	 * Nothing earlier is touched: those systems are placed and never move. `through` is the last
	 * system drawn since, which goes too when the one after was drawn ahead.
	 */
	rewind(mark: SystemMark, through: number): void {
		this.list.rewind(mark.list);
		this.paint.rewind(mark.paint);
		this.pageTop = mark.pageTop;
		this.pageBottom = mark.pageBottom;
		this.systemTopY = mark.systemTopY;
		this.systemContentBottom = mark.systemContentBottom;
		this.currentSystem = mark.currentSystem;
		this.geometry.rewind(mark.geometry);
		this.directionPlacer.rewind(mark.dynamics);
		this.lyricPlacer.rewind(mark.lyrics);
		this.spannerResolver.rewind(mark.spanners);
		for (const note of this.byLead.keys()) {
			if (this.systemOfMeasure(note.measure.index) >= mark.system) {
				this.byLead.delete(note);
			}
		}
		for (const note of this.byTabLead.keys()) {
			if (this.systemOfMeasure(note.measure.index) >= mark.system) {
				this.byTabLead.delete(note);
			}
		}
		for (const note of this.byTabGhost.keys()) {
			if (this.systemOfMeasure(note.measure.index) >= mark.system) {
				this.byTabGhost.delete(note);
			}
		}
		for (let system = mark.system; system <= through; system++) {
			this.lyricPlacer.forgetSystem(system);
			this.directionPlacer.forgetSystem(system);
			this.spannerResolver.forgetSystem(system);
			this.spill.forgetSystem(system);
			this.systemBottoms.delete(system);
			this.systemTopYs.delete(system);
			this.systemPageBounds.delete(system);
			this.staveLines.delete(system);
			this.staveEdges.delete(system);
			this.observedVoltaLifts.delete(system);
		}
	}

	/*
	 * Draw `system`: place it below the one before, draw each of its measure columns, then
	 * resolve the spanners it completes. Systems are drawn in order, each once unless it is
	 * rewound.
	 */
	drawSystem(system: number): void {
		// A system on a page whose margins differ draws shifted sideways. Only vexflow's canvas
		// context wraps a 2D context to turn; any other draws where the layout put it.
		const canvas = (this.context as { context2D?: CanvasRenderingContext2D })
			.context2D;
		const shift = canvas?.translate ? (this.shifts.get(system) ?? 0) : 0;
		if (shift) {
			canvas?.save();
			canvas?.translate(shift, 0);
		}
		this.beginSystem(system);
		for (const m of this.measuresOf(system)) {
			this.drawMeasureColumn(m);
		}
		this.endSystem(system);
		if (shift) {
			canvas?.restore();
		}
	}

	/* Draw `system` `dx` px right of where the layout put it, from its next draw on. */
	shiftSystem(system: number, dx: number): void {
		this.shifts.set(system, dx);
	}

	/* Record that `system` opens a new page, so no system divider is drawn above it. */
	markPageBreak(system: number): void {
		this.pageBreakSystems.add(system);
	}

	/* Whether a later system's spanners draw onto `system` (see SpannerResolver.reachesPast). */
	reachesPast(system: number): boolean {
		return this.spannerResolver.reachesPast(system);
	}

	/* Whether any spanner crosses into or out of `system` (for isolated incremental redraws). */
	hasBoundarySpan(system: number): boolean {
		return this.spannerResolver.hasBoundarySpan(system);
	}

	/* Seed the preceding system's settled boundary before drawing a single system > 0 in isolation. */
	seedPreviousSystem(seed: PreviousSystemSeed): void {
		this.currentSystem = seed.system;
		this.systemContentBottom = seed.bottomY;
		this.systemBottoms.set(seed.system, seed.bottomY);
		if (seed.staveLines) {
			this.staveLines.set(seed.system, seed.staveLines);
		}
		if (seed.staveEdges) {
			this.staveEdges.set(seed.system, seed.staveEdges);
		}
		this.directionPlacer.rewind({
			dynamics: seed.dynamicsAfter,
			figuredBassExtends: new Map(),
		});
	}

	geometryMark(): GeometryMark {
		return this.geometry.mark();
	}

	/* Geometry collected between `start` and `end`, with `system`'s decoration ceiling applied. */
	geometrySlice(
		start: GeometryMark,
		end: GeometryMark,
		system: number,
	): {
		rawNotes: RawNote[];
		rawMeasures: RawMeasure[];
		rawChordDiagrams: RawChordDiagram[];
		rawMarkings: RawMarking[];
	} {
		return {
			rawNotes: this.geometry.notes().slice(start.notes, end.notes),
			rawMeasures: this.decorateSystemMeasures(
				this.geometry.measures().slice(start.measures, end.measures),
				system,
			),
			rawChordDiagrams: this.geometry
				.chordDiagrams()
				.slice(start.chordDiagrams, end.chordDiagrams),
			rawMarkings: this.geometry.markings().slice(start.markings, end.markings),
		};
	}

	directionMark(): ReturnType<DirectionPlacer['mark']> {
		return this.directionPlacer.mark();
	}

	headerTopOf(): number | null {
		return this.headerTop;
	}

	/* Per-system settled metadata needed to splice or shift this system on later live edits. */
	systemMeta(system: number): SystemSnapshotMeta {
		const measures = this.measuresOf(system);
		const firstMeasure = measures[0];
		const dividers =
			system > 0 && firstMeasure !== undefined
				? this.systemDividers.forMeasure(firstMeasure)
				: { left: false, right: false };
		const bounds = this.systemPageBounds.get(system);
		return {
			measures,
			topY: this.systemTopYs.get(system) ?? this.systemTopY,
			bottomY: this.systemBottoms.get(system) ?? this.systemContentBottom,
			staveLines: this.staveLines.get(system),
			staveEdges: this.staveEdges.get(system),
			inkTop: this.spill.systemTops().get(system),
			pageTop: bounds?.top ?? Infinity,
			pageBottom: bounds?.bottom ?? 0,
			hasOpenLyricsAfter: this.lyricPlacer.hasOpenAfter(system),
			hasOpenLyricsEntering: this.lyricPlacer.hasOpenEntering(system),
			hasSystemDividers: Boolean(dividers.left || dividers.right),
		};
	}

	/* Grow a slice of raw measures up to `system`'s decoration ceiling, matching collected(). */
	decorateSystemMeasures(
		measures: readonly RawMeasure[],
		system: number,
	): RawMeasure[] {
		const top = this.spill.decorationTopOf(system);
		if (top === undefined) {
			return [...measures];
		}
		return measures.map((measure) => {
			const { rect } = measure;
			if (top >= rect.y) {
				return measure;
			}
			return {
				...measure,
				rect: new Rect(rect.x, top, rect.w, rect.bottom - top),
			};
		});
	}

	private growPageTop(top: number): void {
		this.pageTop = Math.min(this.pageTop, top);
		this.systemPageTop = Math.min(this.systemPageTop, top);
	}

	private growPageBottom(bottom: number): void {
		this.pageBottom = Math.max(this.pageBottom, bottom);
		this.systemPageBottom = Math.max(this.systemPageBottom, bottom);
	}

	/* What `system` measured while it was drawn (see SystemObservation). */
	observe(system: number): SystemObservation {
		const voltaLift = this.observedVoltaLifts.get(system);
		const hairpinBands = this.spannerResolver
			.observedHairpinBands()
			.get(system);
		const ottavaBands = this.spannerResolver.observedOttavaBands().get(system);
		const slurBands = this.spannerResolver.observedSlurBands().get(system);
		const trillLifts = this.spannerResolver.observedTrillLifts().get(system);
		return {
			overflow: this.spill.observedOverflow().get(system) ?? 0,
			staveSpill: this.spill.observedStaveSpill().get(system),
			lyricDrops: this.lyricPlacer.observedDropsOf(system),
			lyricsStepped: this.lyricPlacer.stepped(system),
			lyricsShifted:
				this.lyricPlacer.stepped(system) && this.lyricPlacer.hasLyrics(system),
			harmonyOffsets: this.directionPlacer.observedHarmonyOffsetsOf(system),
			harmoniesStepped: this.directionPlacer.harmoniesStepped(system),
			voltaLift,
			voltasLifted:
				voltaLift !== undefined &&
				voltaLift !== (this.voltaLifts.get(system) ?? 0),
			hairpinBands,
			// Words this pass drew through a hairpin it had no band for yet.
			hairpinsStacked:
				hairpinBands !== undefined && !this.hairpinBands.has(system),
			ottavaBands,
			// Above-stave annotations this pass drew through an ottava bracket it had no band for yet.
			ottavasStacked:
				ottavaBands !== undefined && !this.ottavaBands.has(system),
			slurBands,
			// Above-stave words this pass drew under or through a cross-measure slur it had no band for yet.
			slursStacked: slurBands !== undefined && !this.slurBands.has(system),
			trillLifts,
			// Trill wavy lines that lifted clear of spanned grace notes and need their `tr` sign
			// raised to match on pass two.
			trillsLifted: trillLifts !== undefined && !this.trillLifts.has(system),
		};
	}

	/*
	 * The final document measure index a drawn column covers: `m` itself for an ordinary
	 * measure, or the last swallowed measure of a `<multiple-rest>` run so its closing
	 * barline, repeat dots, and neighbor boundary are read from the right edge of the run.
	 */
	private multiRestEnd(m: number): number {
		const count = this.multiRestLeads.get(m);
		if (!count || count < 2) {
			return m;
		}
		const max = Math.max(m, (this.parts[0]?.measures.length ?? m + 1) - 1);
		return Math.min(m + count - 1, max);
	}

	/*
	 * One iteration of the measure loop: place and draw measure `m`'s staff column
	 * across every part, then its notes, annotations, and connectors.
	 */
	private drawMeasureColumn(m: number): void {
		const box = this.boxes[m];
		if (!box) {
			return;
		}
		const end = this.multiRestEnd(m);
		const next = end + 1;
		this.measureX = box.x;
		this.measureWidth = box.width;
		this.measureTrailingPad = box.trailingPad;
		this.measureLeadingPad = box.leadingPad;
		this.systemIndex = box.systemIndex;
		const sysStaves = this.systemStavesOf(this.systemIndex);
		this.currentSystemStaves = sysStaves;
		this.isSystemStart = box.isSystemStart;
		this.isSystemEnd = box.isSystemEnd;
		const prevBox = this.boxes[m - 1];
		const prevGap = this.gaps.get(m - 1);
		const prevAppearance = prevGap
			? resolveGapOptions(prevGap, this.gapDefaults).appearance
			: null;
		const prevSuppressedGap =
			prevBox !== undefined &&
			prevBox.systemIndex === box.systemIndex &&
			!prevBox.edge &&
			!prevBox.isSystemStart &&
			(prevAppearance === 'card' || prevAppearance === 'pill');
		this.hasLeadingGap = box.hasLeadingGap === true || prevSuppressedGap;
		this.edge = box.edge;
		const currentGap = this.gaps.get(m);
		this.isGap = currentGap !== undefined;
		this.gapAppearance = currentGap
			? resolveGapOptions(currentGap, this.gapDefaults).appearance
			: null;
		const breaksStaves =
			this.gapAppearance === 'card' || this.gapAppearance === 'pill';
		this.suppressGapStaves =
			box.edge !== null || (this.isGap && breaksStaves && !box.isSystemStart);
		this.currentGapCard = null;
		// The last measure DRAWN, not the last in the document: a <multiple-rest> run reaching
		// the end of the score leaves the measures after its lead boxless, and the thin-thick
		// end barline belongs on the lead. A trailing gap's box stands outside the staves, so
		// the end barline closes the music before it. Checked against the full score rather than
		// `this.boxes`, which under progressive rendering only holds systems placed so far.
		this.isLastMeasure = m >= this.lastDrawnMeasure;
		this.opensScore =
			m === this.boxes.findIndex((b) => b !== undefined && !b.edge);
		// An explicit right <barline> with a <bar-style> replaces this measure's end divider
		// (normally a plain single line, or the thin-thick end on the final measure). Read
		// per part so an independent stave with `<bar-style>none</bar-style>` can omit its
		// own barlines without suppressing barlines on other parts.
		this.partBarStyles = this.parts.map((part) => {
			const bar = part.measures[end]?.barlines.find(
				(b) => b.location === 'right',
			);
			if (!bar) {
				return null;
			}
			if (!isPrinted(bar) || !isPrinted(bar.child('bar-style'))) {
				return 'none';
			}
			return bar.barStyle ?? null;
		});
		const activeStyle =
			this.partBarStyles.find(
				(style, partIndex) =>
					style !== 'none' &&
					sysStaves.visibleNumbers(this.parts[partIndex] as Part).length > 0,
			) ?? this.partBarStyles.find((style) => style !== 'none');
		this.barStyle =
			activeStyle !== undefined ? activeStyle : (this.partBarStyles[0] ?? null);
		this.barColor =
			this.parts
				.map((part) =>
					barlineColorOf(
						part.measures[end]?.barlines.find((b) => b.location === 'right'),
					),
				)
				.find((c): c is string => c !== null) ?? null;
		this.begBarColor =
			this.parts
				.map((part) =>
					barlineColorOf(
						part.measures[m]?.barlines.find((b) => b.location === 'left'),
					),
				)
				.find((c): c is string => c !== null) ?? null;
		// A backward repeat butted against the next measure's forward repeat is one boundary,
		// so it prints as a single back-to-back sign (dots, thin-thick-thin, dots) and the next
		// measure skips its own opening dots. Across a system break the two edges are on
		// different lines and each draws in full, as engraving convention wants. When the next
		// measure opens with a clef, key, or time change, split the sign so the change prints
		// between the backward repeat and the forward repeat instead of over the right half.
		this.decoration = this.decorations[m] ?? NO_DECORATION;
		const nextBegins = this.decorations[next]?.repeatBegin === true;
		const nextIsSystemStart =
			(this.isSystemEnd && !this.isLastMeasure) ||
			this.boxes[next]?.isSystemStart === true;
		this.repeatBoth =
			this.decoration.repeatEnd &&
			nextBegins &&
			!nextIsSystemStart &&
			!this.opensWithSignatureChange(next);
		this.suppressBegRepeat =
			!this.isSystemStart &&
			this.decorations[m - 1]?.repeatEnd === true &&
			!this.opensWithSignatureChange(m);
		this.systemY = this.systemTopY;
		this.staveRow = 0;
		this.systemTop = undefined;
		this.systemBottom = undefined;
		this.systemPending = [];
		this.columnVoltaBox = null;
		this.columnStaves = [];
		this.columnStaveOwners = new Map();
		this.columnMultiRests = [];
		this.columnMeasureStyles = [];
		this.tempoTasks = [];
		this.capoTasks = [];
		this.harmonyTasks = [];
		this.wordsTasks = [];
		this.fermataTasks = [];
		this.wavyLineTasks = [];
		this.dynamicsTasks = [];
		this.symbolTasks = [];
		this.pictogramTasks = [];
		this.imageTasks = [];
		this.figuredBassTasks = [];
		this.staveByStaffKey = new Map();
		this.harpPedalTasks = [];
		this.partStaves = [];
		this.partAllStaves = [];
		this.groupTimes = new Map();

		for (const [partIndex, part] of this.parts.entries()) {
			// The staves this part actually renders: with showTabs/showNotation off, its
			// tab/notation staves are dropped. staveRow indexes into staveOffsets, which the
			// layout planner built from this same visible set, so the two stay aligned.
			const allStaves = this.staves.visibleNumbers(part);
			if (allStaves.length === 0) {
				continue;
			}
			const measure = part.measures[m];
			if (!measure) {
				this.staveRow += allStaves.length;
				continue;
			}
			const staves = sysStaves.visibleNumbers(part);
			if (staves.length === 0) {
				for (const staffNumber of allStaves) {
					if (sysStaves.modeOf(part, staffNumber) === 'spacer') {
						this.reserveSpacerRow(this.staveRow, sysStaves);
					}
					this.staveRow++;
				}
				continue;
			}

			let partTop: Stave | undefined;
			let partBottom: Stave | undefined;
			const builtStaves: Stave[] = [];
			const staveByNumber = new Map<string, Stave>();
			this.pendingStaves = [];
			// Before the first stave: a beam crossing staves stems both staves' notes one way.
			this.voiceBuilder.planStems(measure, staves);

			for (const staffNumber of allStaves) {
				if (!sysStaves.isVisible(part, staffNumber)) {
					if (sysStaves.modeOf(part, staffNumber) === 'spacer') {
						this.reserveSpacerRow(this.staveRow, sysStaves);
					}
					this.staveRow++;
					continue;
				}
				const stave = this.buildStave(
					part,
					measure,
					m,
					staffNumber,
					staves.length,
				);
				builtStaves.push(stave);
				staveByNumber.set(staffNumber, stave);
				partTop ??= stave;
				partBottom = stave;
			}
			if (partTop && partBottom) {
				// Remembered per part so a <part-group> connector spanning several parts can
				// reach from the first member's top stave to the last member's bottom one.
				this.partStaves[partIndex] = { top: partTop, bottom: partBottom };
				this.partAllStaves[partIndex] = builtStaves;
			}
			// Every stave of the part has registered its notes in byLead by now, so a beamed
			// run that changes staff mid-group can finally resolve all of them.
			this.voiceBuilder.buildPartBeams(this.pendingStaves);
			this.joinUnbrokenArpeggios(measure);
			this.joinNonArpeggioBrackets(measure);

			// Defer formatting to one pass over the whole system (below) so notes align
			// across parts, not just within this part.
			this.systemPending.push(...this.pendingStaves);
			for (const p of this.pendingStaves) {
				const owner = this.columnStaveOwners.get(p.stave);
				this.spannerResolver.registerStave(
					p.stave,
					p.row,
					this.systemIndex,
					owner
						? {
								part: owner.part,
								staff: owner.staff,
								measureIndex: m,
								closingBar: this.closingBar(),
							}
						: undefined,
				);
				if (this.isSystemStart) {
					this.addHairpinObstacles(p.stave, p.row);
				}
			}

			// Chord symbols from this measure's <harmony> elements, each bound to the
			// lead note it sits above. Resolved via byLead (the notation staff's notes),
			// falling back to the tab note so a tab-only part keeps its chord symbols.
			const harmonies = this.reader.harmoniesOf(measure);
			const pairedNotation = this.staves.visibleNotationOf(this.parts, part);
			const pairedMeasure = pairedNotation?.measures[m];
			const pairedHarmonies = pairedMeasure
				? new Set(
						this.reader
							.harmoniesOf(pairedMeasure)
							.map((h) => this.harmonyDedupKey(h)),
					)
				: null;
			for (const harmony of harmonies) {
				const {
					lead,
					subBeat,
					alternate,
					staff,
					text,
					symbol,
					frame,
					framePosition,
					placement,
					source,
					position,
					color,
					format,
				} = harmony;
				if (this.staves.tabStandIn(part, staff) !== null) {
					continue;
				}
				if (pairedHarmonies?.has(this.harmonyDedupKey(harmony))) {
					continue;
				}
				const staveNote = this.byLead.get(lead) ?? this.byTabLead.get(lead);
				if (staveNote) {
					this.harmonyTasks.push({
						staveNote,
						subBeat: this.subBeatTarget(subBeat),
						alternate,
						stave: staveByNumber.get(staff),
						text,
						symbol,
						frame,
						framePosition,
						placement,
						source,
						position,
						color,
						format,
					});
				}
			}

			this.queueHiddenHarmonies(part, m, harmonies, staveByNumber);

			// A metronome mark (from a <direction><metronome>) prints on this part's top
			// staff wherever it appears: the piece start or a mid-piece tempo change.
			// Drawn after the system is formatted so it can clear a high first note.
			// The rate ("quarter = 60") and a note-group relation (a swing figure) are separate
			// <metronome> elements, routinely both in the same <direction>. They print side by
			// side as one mark, so they travel together and are placed as one box.
			const topStave = this.pendingStaves[0];
			if (topStave) {
				for (const group of this.reader.temposOf(measure)) {
					this.tempoTasks.push({
						stave: topStave.stave,
						direction: group.direction,
						source: group.direction,
						tempo: group.tempo,
						modulations: group.modulations,
						justify: group.justify,
						position: group.position,
						format: group.format,
						anchor: group.lead
							? (this.byLead.get(group.lead) ?? this.byTabLead.get(group.lead))
							: undefined,
						subBeat: this.subBeatTarget(group.subBeat),
						...(group.closesBar ? { closesBar: true } : {}),
					});
				}
			}

			// Non-note editorial `<footnote>` and `<level>` marks on `<measure>`, `<direction>`,
			// and `<barline>`, drawn as small editorial text above their anchor.
			if (topStave) {
				for (const mark of this.reader.editorialMarksOf(measure)) {
					const target = mark.staffNumber
						? (this.pendingStaves[staves.indexOf(mark.staffNumber)] ?? topStave)
						: topStave;
					const anchor = mark.lead
						? (this.byLead.get(mark.lead) ?? this.byTabLead.get(mark.lead))
						: undefined;
					this.wordsTasks.push({
						stave: target.stave,
						text: mark.text,
						anchor,
						subBeat: this.subBeatTarget(mark.subBeat),
						placement: 'above',
						opensBar: mark.location === 'left',
						closesBar: mark.location === 'right',
						...(mark.location === 'right'
							? { closingBar: this.closingBar() }
							: {}),
						format: {
							valign: null,
							family: mark.format?.family ?? null,
							italic: mark.format?.italic ?? false,
							bold: mark.format?.bold ?? false,
							scale: (mark.format?.scale ?? 1) * 0.85,
							enclosure: null,
							underline: mark.format?.underline ?? 0,
							rotation: 0,
							align: mark.location === 'right' ? 'right' : 'left',
							...(mark.format?.color ? { color: mark.format.color } : {}),
						},
					});
				}
			}

			// A <barline> fermata holds this part's bar line: it stands over the part's top
			// stave, or hangs under its bottom one when inverted.
			const bottomStave = this.pendingStaves.at(-1);
			for (const fermata of this.reader.barlineFermatasOf(measure)) {
				const target = fermata.inverted ? bottomStave : topStave;
				if (target) {
					this.fermataTasks.push({ stave: target.stave, ...fermata });
				}
			}

			// A <barline> wavy-line sits over the part's top stave, or under its bottom one
			// when placement="below".
			for (const wavy of this.reader.barlineWavyLinesOf(measure)) {
				const target = wavy.placement === 'below' ? bottomStave : topStave;
				if (target) {
					this.wavyLineTasks.push({ stave: target.stave, ...wavy });
				}
			}

			// Words directions (e.g. "ritardando") print on the staff their <staff> names,
			// falling back to this part's top staff when that staff isn't rendered, and
			// anchored at the note the direction precedes (its first note when it names
			// none). Drawn after the system is formatted so that note's x is real.
			const words = this.reader.wordsOf(measure);
			const qualifiedDirections = new Set(
				words.map((word) => word.dynamicDirection),
			);
			for (const {
				text,
				glyph,
				source,
				direction,
				directionOrder,
				dynamicDirection,
				subitoAfterDynamic,
				tempoDirection,
				afterTempoDirection,
				staffNumber,
				lead,
				subBeat,
				placement,
				opensBar,
				closesBar,
				directive,
				tempo,
				explicitSize,
				format,
				position,
				voice,
			} of words) {
				const target =
					this.pendingStaves[staves.indexOf(staffNumber)] ?? topStave;
				const targetStave =
					target?.stave ?? builtStaves[staves.indexOf(staffNumber)] ?? partTop;
				if (targetStave) {
					const anchor = lead
						? (this.byLead.get(lead) ?? this.byTabLead.get(lead))
						: undefined;
					this.wordsTasks.push({
						source,
						direction,
						directionOrder,
						stave: targetStave,
						text,
						glyph,
						dynamicDirection,
						subitoAfterDynamic,
						tempoDirection,
						afterTempoDirection,
						anchor: anchor ?? target?.staveNotes[0],
						subBeat: this.subBeatTarget(subBeat),
						placement,
						opensBar,
						closesBar,
						...(closesBar ? { closingBar: this.closingBar() } : {}),
						directive,
						tempo,
						explicitSize,
						format,
						position,
						...(voice ? { voice } : {}),
					});
				}
			}

			// Dynamics markings, bound to their staff and lead note exactly like words:
			// they differ only in the face they're typed in and in defaulting below the staff.
			// A tab staff paired with a notation staff in the same part repeats nothing the
			// notation staff already says: GuitarPro exports each dynamic on both staves, and
			// the notation staff's mark speaks for the pair.
			const dynamics = this.reader.dynamicsOf(measure);
			const wedges = this.reader.wedgesOf(measure);
			const isTabStaff = (staffNumber: string) =>
				this.pendingStaves[staves.indexOf(staffNumber)]?.isTab === true;
			const notationDynamics = new Set(
				dynamics
					.filter(({ staffNumber }) => !isTabStaff(staffNumber))
					.map(({ text }) => text),
			);
			const beatOf = (
				lead: Note | null,
				subBeat?: { fraction: number },
				trailing = false,
			): number => {
				if (trailing || !lead) {
					return measure.endBeat;
				}
				const onset = this.reader.measureBeatOf(lead) ?? 0;
				return subBeat
					? onset + subBeat.fraction * (this.reader.beatsOf(lead) ?? 0)
					: onset;
			};
			const wordResets: {
				staffNumber: string;
				side: 'above' | 'below';
				beat: number;
				subito: boolean;
			}[] = [];
			type DynamicEvent =
				| { beat: number; phase: 0 | 2; order: number; resetKeys: string[] }
				| {
						beat: number;
						phase: 1;
						order: number;
						dynamic: (typeof dynamics)[number];
				  };
			const dynamicEvents: DynamicEvent[] = [];
			let eventOrder = 0;
			for (const wedge of wedges) {
				dynamicEvents.push({
					beat: beatOf(wedge.lead, wedge.subBeat, wedge.trailing),
					phase: wedge.type === 'stop' ? 0 : 2,
					order: eventOrder++,
					resetKeys: [`${partIndex}:${wedge.lead.staff}:${wedge.placement}`],
				});
			}
			for (const word of words) {
				const side = this.directionPlacer.sideOf(word.placement, word.position);
				const beat =
					word.opensBar && !word.lead
						? 0
						: beatOf(word.lead, word.subBeat, word.closesBar);
				if (DYNAMIC_CHANGE_WORD.test(word.text)) {
					dynamicEvents.push({
						beat,
						phase: 2,
						order: eventOrder++,
						resetKeys: [
							`${partIndex}:${word.staffNumber}:above`,
							`${partIndex}:${word.staffNumber}:below`,
						],
					});
				}
				if (!word.tempo) {
					wordResets.push({
						staffNumber: word.staffNumber,
						side,
						beat,
						subito: SUBITO_WORD.test(word.text.trim()),
					});
				}
			}
			for (const dynamic of dynamics) {
				const beat =
					!dynamic.lead && !dynamic.closesBar && measure.notes.length === 0
						? 0
						: beatOf(dynamic.lead, dynamic.subBeat, dynamic.closesBar);
				dynamicEvents.push({
					beat,
					phase: 1,
					order: eventOrder++,
					dynamic,
				});
			}
			dynamicEvents.sort(
				(a, b) => a.beat - b.beat || a.phase - b.phase || a.order - b.order,
			);
			for (const event of dynamicEvents) {
				if (event.phase !== 1) {
					for (const key of event.resetKeys) {
						this.directionPlacer.resetDynamic(key);
					}
					continue;
				}
				const {
					text,
					glyph,
					source,
					direction,
					directionOrder,
					staffNumber,
					lead,
					subBeat,
					closesBar,
					placement,
					format,
					position,
					voice,
				} = event.dynamic;
				const qualified =
					direction !== undefined && qualifiedDirections.has(direction);
				if (
					!qualified &&
					isTabStaff(staffNumber) &&
					notationDynamics.has(text)
				) {
					continue;
				}
				const side = this.directionPlacer.sideOf(placement, position);
				const key = `${partIndex}:${staffNumber}:${side}`;
				if (
					wordResets.some(
						(w) =>
							w.staffNumber === staffNumber &&
							(w.side === side || w.subito) &&
							Math.abs(w.beat - event.beat) < EPSILON,
					)
				) {
					this.directionPlacer.resetDynamic(key);
				}
				if (
					this.directionPlacer.suppressesDynamic(key, text, m) &&
					!qualified
				) {
					continue;
				}
				const target =
					this.pendingStaves[staves.indexOf(staffNumber)] ?? topStave;
				if (target) {
					const anchor = lead
						? (this.byLead.get(lead) ?? this.byTabLead.get(lead))
						: undefined;
					this.dynamicsTasks.push({
						source,
						stave: target.stave,
						text,
						glyph,
						direction,
						directionOrder,
						anchor: closesBar ? undefined : (anchor ?? target.staveNotes[0]),
						subBeat: this.subBeatTarget(subBeat),
						placement,
						...(closesBar
							? { closesBar: true, closingBar: this.closingBar() }
							: {}),
						format,
						position,
						...(voice ? { voice } : {}),
					});
				}
			}

			// Symbol-style directions (damp, eyeglasses, string mute...) bind like words. On a
			// grand-staff part, a harp damping sign (<damp/> or <damp-all/>) with unspecified
			// placement sits between the two staves (Behind Bars p. 364).
			const notationStaves = this.pendingStaves.filter((s) => !s.isTab);
			for (const {
				glyph,
				staffNumber,
				lead,
				subBeat,
				placement,
				isDamp,
				opensBar,
				anchorEnd,
				flipBelow,
				voice,
				color,
			} of this.reader.symbolsOf(measure)) {
				const target =
					this.pendingStaves[staves.indexOf(staffNumber)] ?? topStave;
				if (target) {
					const anchor = lead
						? (this.byLead.get(lead) ?? this.byTabLead.get(lead))
						: undefined;
					const between =
						isDamp && placement === null && notationStaves.length >= 2
							? notationStaves.indexOf(target)
							: -1;
					const upper =
						between >= 0
							? (notationStaves[
									between + 1 < notationStaves.length ? between : between - 1
								] ?? target)
							: target;
					const lower =
						between >= 0
							? notationStaves[
									between + 1 < notationStaves.length ? between + 1 : between
								]
							: undefined;
					this.symbolTasks.push({
						stave: upper.stave,
						lowerStave: lower?.stave,
						glyph,
						anchor: anchor ?? target.staveNotes[0],
						subBeat: this.subBeatTarget(subBeat),
						placement: lower ? 'below' : (placement ?? 'above'),
						opensBar: isDamp ? opensBar : false,
						anchorEnd,
						flipBelow,
						...(voice ? { voice } : {}),
						color,
					});
				}
			}

			// Harp pedal diagrams bind to staff and lead note like a dynamic. On a grand-staff
			// part, an unspecified placement sits between the two staves (Behind Bars p. 356).
			for (const {
				glyphs,
				staffNumber,
				lead,
				subBeat,
				placement,
				position,
				voice,
				color,
			} of this.reader.harpPedalsOf(measure)) {
				const target =
					this.pendingStaves[staves.indexOf(staffNumber)] ?? topStave;
				if (target) {
					const anchor = lead
						? (this.byLead.get(lead) ?? this.byTabLead.get(lead))
						: undefined;
					const between =
						placement === null && notationStaves.length >= 2
							? notationStaves.indexOf(target)
							: -1;
					const upper =
						between >= 0
							? (notationStaves[
									between + 1 < notationStaves.length ? between : between - 1
								] ?? target)
							: target;
					const lower =
						between >= 0
							? notationStaves[
									between + 1 < notationStaves.length ? between + 1 : between
								]
							: undefined;
					this.harpPedalTasks.push({
						stave: upper.stave,
						lowerStave: lower?.stave,
						glyphs,
						anchor: anchor ?? target.staveNotes[0],
						subBeat: this.subBeatTarget(subBeat),
						placement: lower ? 'below' : (placement ?? 'above'),
						position,
						...(voice ? { voice } : {}),
						color,
					});
				}
			}

			// Percussion pictograms, accordion registrations and scordaturas: bound like words.
			for (const {
				symbol,
				staffNumber,
				lead,
				subBeat,
				placement,
				voice,
				color,
			} of this.reader.pictogramsOf(measure)) {
				const target =
					this.pendingStaves[staves.indexOf(staffNumber)] ?? topStave;
				if (target) {
					const anchor = lead
						? (this.byLead.get(lead) ?? this.byTabLead.get(lead))
						: undefined;
					this.pictogramTasks.push({
						stave: target.stave,
						symbol,
						anchor: anchor ?? target.staveNotes[0],
						subBeat: this.subBeatTarget(subBeat),
						placement,
						...(voice ? { voice } : {}),
						color,
					});
				}
			}

			// Direction <image> elements: loaded before layout from data: URIs or .mxl archive entries.
			for (const img of this.reader.imagesOf(measure)) {
				const loaded = this.images.get(img.source);
				if (!loaded) {
					continue;
				}
				const target =
					this.pendingStaves[staves.indexOf(img.staffNumber)] ?? topStave;
				if (target) {
					const anchor = img.lead
						? (this.byLead.get(img.lead) ?? this.byTabLead.get(img.lead))
						: undefined;
					this.imageTasks.push({
						stave: target.stave,
						image: loaded,
						width: img.width,
						height: img.height,
						anchor: anchor ?? target.staveNotes[0],
						subBeat: this.subBeatTarget(img.subBeat),
						placement: img.placement,
						position: img.position,
						halign: img.halign,
						valign: img.valign,
						...(img.voice ? { voice: img.voice } : {}),
					});
				}
			}

			// <figured-bass> stacks: route each stack to its bound note's staff (or an explicit
			// <staff> child when present), falling back to the part's bottom-most stave.
			for (const [staffNumber, stave] of staveByNumber) {
				this.staveByStaffKey.set(`${partIndex}:${staffNumber}`, stave);
			}
			const fallbackBassStave = this.pendingStaves.at(-1)?.stave;
			for (const {
				lead,
				subBeat,
				staffNumber,
				placement,
				figures,
				extendEnd,
				position,
				color,
				format,
			} of this.reader.figuredBassesOf(measure)) {
				const targetStave = staveByNumber.get(staffNumber) ?? fallbackBassStave;
				if (!targetStave) {
					continue;
				}
				this.figuredBassTasks.push({
					stave: targetStave,
					staffKey: `${partIndex}:${staffNumber}`,
					figures,
					anchor: this.byLead.get(lead) ?? this.byTabLead.get(lead),
					subBeat: this.subBeatTarget(subBeat),
					placement,
					extendEnd: extendEnd
						? {
								anchor: extendEnd.lead
									? (this.byLead.get(extendEnd.lead) ??
										this.byTabLead.get(extendEnd.lead))
									: undefined,
								subBeat: this.subBeatTarget(extendEnd.subBeat),
								beforeLead: extendEnd.beforeLead,
							}
						: undefined,
					position,
					color,
					format,
				});
			}

			// Pedal markers, resolved into PedalMarkings over the whole score (a pedal
			// can span barlines) after every note is placed; see finishPass.
			this.spannerResolver.addPedals(this.reader.pedalsOf(measure));
			this.spannerResolver.addWedges(wedges);

			// A part's own staves are joined at each system start by the symbol and staff range
			// named in <part-symbol> (brace by default; bracket for guitar notation+tab pairs).
			if (partTop && partBottom && staves.length > 1 && this.isSystemStart) {
				this.connectorDrawer.drawPartSymbol(
					part,
					staveByNumber,
					this.measureX,
					sysStaves,
				);
			}

			// Print the instrument name in the first system's reserved left indent (or on a later
			// system whose opening <print> declares <part-name-display>), and its abbreviation in
			// the one later systems reserve, right-aligned just before the stave and vertically
			// centered on the part's staves.
			const labels = this.reader.partLabelSpansAt(part, m);
			const isFullName = this.systemIndex === 0 || labels.nameHere;
			const spans = isFullName ? labels.name : labels.abbreviation;
			if (
				(this.systemIndex === 0 ? this.labelIndent : this.laterLabelIndent) >
					0 &&
				spans &&
				spans.length > 0 &&
				this.isSystemStart &&
				partTop &&
				partBottom
			) {
				// Center on the staff lines themselves: top line of the part's first stave
				// to bottom line of its last, so a single stave centers on its middle line
				// and a multi-stave part centers on the group.
				const cy = (partTop.getYForLine(0) + partBottom.getBottomLineY()) / 2;
				// Right-align every line to a fixed gap before the stave, so all parts'
				// names end at the same x (the gap clears the brace on multi-stave parts).
				drawLabelSpans(this.context, spans, {
					rightX: this.measureX - LABEL_GAP,
					cy,
					labelFont: this.labelFont,
					textColor: this.textColor,
					documentFonts: this.documentFonts,
				});
			}
		}

		// The whole column exists now, so the modifiers that belong to the measure rather
		// than to one stave (the opening repeat, the time signature) can be squared up
		// across its staves before any of them is committed to the canvas.
		this.begRepeatX = this.systemFormatter.alignBegModifiers(this.columnStaves);
		this.endBarX = this.connectorDrawer.alignEndBarlines(this.columnStaves);
		const column = this.connectorColumn();
		this.connectorDrawer.alignBarlines(column, this.columnStaves);
		for (const stave of this.suppressGapStaves ? [] : this.columnStaves) {
			stave.setContext(this.context).draw();
			const owner = this.columnStaveOwners.get(stave);
			const partIndex = owner
				? this.parts.findIndex((candidate) => candidate.id === owner.part)
				: -1;
			if (partIndex < 0 || this.partBarStyles[partIndex] !== 'none') {
				this.connectorDrawer.drawCustomBarline(stave, column);
			}
		}
		if (!this.suppressGapStaves) {
			this.drawRepeatWings(m);
		}
		// The consolidated multi-bar rests, over the staves that just landed; they paint
		// onto staff lines, so the staves have to be on the canvas first.
		for (const { stave, row, count, symbols } of this.columnMultiRests) {
			const rect = this.staveBuilder.drawMultiRest(
				stave,
				count,
				symbols,
				this.decoration.repeatEnd || this.repeatBoth,
				row,
			);
			const owner = this.columnStaveOwners.get(stave);
			if (rect && owner) {
				const part = this.parts.find(
					(candidate) => candidate.id === owner.part,
				);
				const measure = part?.measures[m];
				const source =
					this.reader.multiRestSourceOf(measure, String(owner.staff)) ??
					measure ??
					null;
				this.geometry.addMarking({
					kind: 'multi-bar-rest',
					rect,
					part: owner.part,
					staff: owner.staff,
					measureIndex: m,
					source,
					curve: null,
					glyph: null,
				});
			}
		}
		for (const { stave, mark } of this.columnMeasureStyles) {
			this.measureStyleDrawer.draw(stave, mark);
		}

		// Format and draw every part's staves together so same-tick notes line up
		// vertically across the whole system (notation over its own tab, and across
		// separate parts that share a beat).
		const noteExtent = this.systemFormatter.formatAndDraw(
			this.systemPending,
			this.formatColumn(m),
		);
		this.growPageBottom(noteExtent.bottom);
		this.systemContentBottom = Math.max(
			this.systemContentBottom,
			noteExtent.bottom,
		);
		this.growPageTop(noteExtent.top);

		this.collectGeometry(m, noteExtent.top);
		if (this.suppressGapStaves) {
			this.drawGapCard(m, false);
			return;
		}

		if (noteExtent.top < Infinity) {
			this.spill.growHighestTop(this.systemIndex, noteExtent.top);
		}
		this.directionPlacer.placeColumn(this.directionColumn(m));
		this.observeVoltaLift();
		this.connectorDrawer.drawConnectors(this.connectorColumn());
		if (this.isGap) {
			const clearBehind =
				this.gapAppearance === 'hatch' ||
				this.gapAppearance === 'veil' ||
				(this.isSystemStart &&
					(this.gapAppearance === 'card' || this.gapAppearance === 'pill'));
			this.drawGapCard(m, clearBehind);
		}
	}

	/*
	 * A bracket over this column and content that climbs past where it sits: record how far
	 * the whole system's brackets have to rise so the next pass can draw them clear of it.
	 * Measured off the column's own collision obstacles, registered by the format pass that
	 * just ran: noteheads, stem tips and slur bows alike, so a bow arching over the notes
	 * lifts the bracket the way a high notehead does. The whole box clears, not just the
	 * line: vexflow hangs the "1." label below it. The result also grows systemHighestTop,
	 * so the headroom reserved above this system covers where the bracket is about to move.
	 */
	/* The wings of this column's winged repeat signs, spanning the whole system, registered as
	 * obstacles so above- and below-stave text placed later clears them. */
	private drawRepeatWings(m: number): void {
		if (!this.systemTop || !this.systemBottom) {
			return;
		}
		const next = this.multiRestEnd(m) + 1;
		const wings = this.repeatWingDrawer.draw(
			this.systemTop,
			this.systemBottom,
			{
				begin: this.decoration.beginWinged,
				end: this.decoration.endWinged,
				reopen: this.repeatBoth
					? (this.decorations[next]?.beginWinged ?? 'none')
					: 'none',
			},
		);
		for (const rect of wings) {
			this.collisionResolver.add({ rect, kind: 'annotation' });
			this.growPageTop(rect.y);
			this.growPageBottom(rect.y + rect.h);
		}
	}

	private observeVoltaLift(): void {
		const box = this.columnVoltaBox;
		if (!box) {
			return;
		}
		const cleared = this.collisionResolver.liftClear(
			box,
			VOLTA_NOTE_CLEARANCE,
			{
				kinds: ['note', 'tie', 'tempo'],
				band: 0,
			},
		);
		const lift = box.y - cleared.y;
		if (lift > (this.observedVoltaLifts.get(this.systemIndex) ?? 0)) {
			this.observedVoltaLifts.set(this.systemIndex, lift);
			this.spill.growHighestTop(this.systemIndex, cleared.y);
		}
	}

	/* The measure loop's locals the system formatter reads, snapshotted at the call:
	 * see FormatColumn for what each field means. */
	private formatColumn(m: number): FormatColumn {
		const harmonyBeatSpans = this.isGap
			? undefined
			: harmonyColumnSpacing(
					this.parts.flatMap((part) => part.measures[m] ?? []),
					this.reader,
					{
						labelFont: this.labelFont,
						documentFonts: this.documentFonts,
						documentPositions: this.documentPositions,
					},
				).beatSpans;
		return {
			systemIndex: this.systemIndex,
			isSystemStart: this.isSystemStart,
			measureLeadingPad: this.measureLeadingPad,
			measureTrailingPad: this.measureTrailingPad,
			trillLifts: this.trillLifts.get(this.systemIndex),
			harmonyBeatSpans,
		};
	}

	/* Formatted x of every `<barline location="middle">` BarNote in the current column. */
	private midBarlineX(): Map<MBarline, number> {
		const map = new Map<MBarline, number>();
		for (const pending of this.systemPending) {
			for (const { note, source } of pending.midBars) {
				if (!map.has(source)) {
					map.set(source, note.getAbsoluteX());
				}
			}
		}
		return map;
	}

	/* Whether measure `m` opens with a printed after-barline clef, key, or time change on any
	 * visible notation stave, which forces a back-to-back repeat to split around the change. */
	private opensWithSignatureChange(m: number): boolean {
		if (m <= 0) {
			return false;
		}
		const firstMusic = this.boxes.findIndex((b) => b !== undefined && !b.edge);
		return this.parts.some((part) => {
			const measure = part.measures[m];
			const prev = part.measures[m - 1];
			if (!measure || !prev) {
				return false;
			}
			return this.staves.visibleNumbers(part).some((staffNumber) => {
				if (this.staves.isTab(part, staffNumber)) {
					return false;
				}
				const clef = measure.getClef(staffNumber);
				if (
					clef &&
					clef.getAttribute('print-object') !== 'no' &&
					clef.getAttribute('after-barline') !== 'no' &&
					this.signatures.isClefChange(
						clef,
						this.reader.clefAtEndOf(prev, staffNumber),
					)
				) {
					return true;
				}
				const key = measure.getKey(staffNumber);
				if (
					key?.getAttribute('print-object') !== 'no' &&
					this.reader.keyIdentity(key) !==
						this.reader.keyIdentity(this.reader.keyAtEndOf(prev, staffNumber))
				) {
					return true;
				}
				const time = measure.getTime(staffNumber);
				const timeKey = this.signatures.timeSignatureKey(time);
				const prevTime = this.reader.timeAtEndOf(prev, staffNumber);
				const prevTimeKey =
					this.signatures.timeSignatureKey(prevTime) ??
					(m - 1 === firstMusic && !prevTime ? '4/4' : null);
				return (
					timeKey !== null &&
					time?.getAttribute('print-object') !== 'no' &&
					timeKey !== prevTimeKey
				);
			});
		});
	}

	/* The barline closing the current measure, which its bar-closing words end before. */
	private closingBar(): ClosingBar {
		return {
			barStyle: this.barStyle,
			isLastMeasure: this.isLastMeasure,
			repeatEnd: this.decoration.repeatEnd || this.repeatBoth,
		};
	}

	private harmonyDedupKey(
		harmony: ReturnType<ScoreReader['harmoniesOf']>[number],
	): string {
		return JSON.stringify([
			harmony.beat?.toFixed(4),
			harmony.placement,
			harmony.alternate ?? false,
			harmony.text,
			harmony.frame,
		]);
	}

	/*
	 * Queue the chord symbols of the notation staves this render hides onto the TAB stave that
	 * stands in for them, at the same beat. A symbol the TAB stave writes itself, or that two
	 * hidden staves both write, prints once.
	 */
	private queueHiddenHarmonies(
		part: Part,
		m: number,
		own: ReturnType<ScoreReader['harmoniesOf']>,
		staveByNumber: ReadonlyMap<string, Stave>,
	): void {
		const measure = part.measures[m];
		const notation = this.staves.hiddenNotationOf(this.parts, part);
		const notationMeasure = notation?.measures[m];
		const topTab = this.staves.visibleNumbers(part)[0];
		const routed = own.flatMap((harmony) => {
			const staff = this.staves.tabStandIn(part, harmony.staff);
			return staff === null ? [] : [{ harmony, staff }];
		});
		if (notationMeasure && topTab !== undefined) {
			for (const harmony of this.reader.harmoniesOf(notationMeasure)) {
				routed.push({ harmony, staff: topTab });
			}
		}
		if (!measure || routed.length === 0) {
			return;
		}
		const keyOf = (harmony: (typeof own)[number], staff: string) =>
			JSON.stringify([
				staff,
				harmony.beat?.toFixed(4),
				harmony.placement,
				harmony.alternate ?? false,
				harmony.text,
				harmony.frame,
			]);
		const printed = new Set(
			own
				.filter((h) => this.staves.tabStandIn(part, h.staff) === null)
				.map((h) => keyOf(h, h.staff)),
		);
		for (const { harmony, staff } of routed) {
			const key = keyOf(harmony, staff);
			if (printed.has(key)) {
				continue;
			}
			printed.add(key);
			const beat = harmony.beat ?? 0;
			const anchor = this.reader.staffAnchorAt(measure, beat, staff);
			const staveNote = anchor ? this.tabAnchorOf(anchor.lead) : undefined;
			this.harmonyTasks.push({
				...harmony,
				staveNote,
				subBeat:
					anchor && staveNote
						? anchor.subBeat && {
								nextAnchor: anchor.subBeat.nextLead
									? this.tabAnchorOf(anchor.subBeat.nextLead)
									: undefined,
								fraction: anchor.subBeat.fraction,
							}
						: { fraction: measure.endBeat > 0 ? beat / measure.endBeat : 0 },
				stave: staveByNumber.get(staff),
			});
		}
	}

	private tabAnchorOf(lead: Note): StemmableNote | undefined {
		return this.byTabLead.get(lead) ?? this.byTabGhost.get(lead);
	}

	/* The measure loop's locals the direction placer reads, snapshotted at the call:
	 * see DirectionColumn for what each field means. */
	private subBeatTarget(
		subBeat: SubBeatAnchor | undefined,
	): SubBeatTarget | undefined {
		if (!subBeat) {
			return undefined;
		}
		return {
			nextAnchor: subBeat.nextLead
				? (this.byLead.get(subBeat.nextLead) ??
					this.byTabLead.get(subBeat.nextLead))
				: undefined,
			fraction: subBeat.fraction,
		};
	}

	private directionColumn(m: number): DirectionColumn {
		return {
			measureIndex: m,
			systemIndex: this.systemIndex,
			isSystemStart: this.isSystemStart,
			topStave: this.systemTop,
			measure: this.parts[0]?.measures[m],
			resolveNote: (note) => this.byLead.get(note) ?? this.byTabLead.get(note),
			repeatTimesLabel: this.decorations[m]?.repeatTimesLabel ?? null,
			fermatas: this.fermataTasks,
			wavyLines: this.wavyLineTasks,
			midBarlineX: this.midBarlineX(),
			words: this.wordsTasks,
			dynamics: this.dynamicsTasks,
			symbols: this.symbolTasks,
			pictograms: this.pictogramTasks,
			images: this.imageTasks,
			figuredBasses: this.figuredBassTasks,
			staveByStaffKey: this.staveByStaffKey,
			harpPedals: this.harpPedalTasks,
			harmonies: this.harmonyTasks,
			tempos: this.tempoTasks,
			capos: this.capoTasks,
		};
	}

	/* The measure loop's locals the connector drawer reads, snapshotted at the call:
	 * see ConnectorColumn for what each field means. */
	private connectorColumn(): ConnectorColumn {
		return {
			measureX: this.measureX,
			systemIndex: this.systemIndex,
			isSystemStart: this.isSystemStart,
			hasLeadingGap: this.hasLeadingGap,
			isLastMeasure: this.isLastMeasure,
			barStyle: this.barStyle,
			barColor: this.barColor,
			partBarStyles: this.partBarStyles,
			repeatEnd: this.decoration.repeatEnd,
			repeatBoth: this.repeatBoth,
			begRepeatX: this.begRepeatX,
			endBarX: this.endBarX,
			systemTop: this.systemTop,
			systemBottom: this.systemBottom,
			partStaves: this.partStaves,
			partAllStaves: this.partAllStaves,
			groupTimes: this.groupTimes,
			systemStaves: this.currentSystemStaves,
		};
	}

	/*
	 * Which volta bracket (if any) draws over `part`'s `staffNumber` at measure `m`, honoring
	 * `<ending system="only-top|also-top|none">`:
	 * - Only a part's top visible stave ever carries a volta.
	 * - `also-top` and `none` draw on the declaring part's own top stave.
	 * - `only-top` (the default when absent) and `also-top` draw on the system's top stave
	 *   (`isSystemTop`).
	 */
	private voltaFor(
		partIndex: number,
		isPartTop: boolean,
		isSystemTop: boolean,
		m: number,
	): VoltaDecoration | null {
		if (!isPartTop) {
			return null;
		}
		const own = this.partDecorations[partIndex]?.[m]?.volta ?? null;
		if (own && (own.system === 'also-top' || own.system === 'none')) {
			return own;
		}
		if (isSystemTop) {
			for (const decs of this.partDecorations) {
				const v = decs[m]?.volta ?? null;
				if (v && (v.system ?? 'only-top') !== 'none') {
					return v;
				}
			}
		}
		return null;
	}

	/* Snapshotted at the call, since the measure loop keeps mutating these locals. */
	private staveColumn(m: number, part: Part, staffNumber: string): StaveColumn {
		const prevBox = this.boxes[m - 1];
		const next = this.multiRestEnd(m) + 1;
		const nextBox = this.boxes[next];
		const partIndex = this.parts.indexOf(part);
		const sysStaves = this.currentSystemStaves;
		const isPartTop =
			(sysStaves ?? this.staves).visibleNumbers(part)[0] === staffNumber;
		const isSystemTop = sysStaves
			? this.staveRow === sysStaves.topRow
			: this.staveRow === 0;
		const volta = this.voltaFor(partIndex, isPartTop, isSystemTop, m);
		const nextVolta =
			nextBox &&
			nextBox.systemIndex === this.systemIndex &&
			this.voltaFor(partIndex, isPartTop, isSystemTop, next)
				? { x: nextBox.x, width: nextBox.width }
				: null;
		return {
			measureIndex: m,
			measureX: this.measureX,
			measureWidth: this.measureWidth,
			systemIndex: this.systemIndex,
			systemY: this.systemY,
			staveRow: this.staveRow,
			systemStaves: sysStaves,
			isSystemStart: this.isSystemStart,
			hasLeadingGap: this.hasLeadingGap,
			prevOnSameSystem:
				prevBox !== undefined &&
				prevBox.systemIndex === this.systemIndex &&
				!prevBox.edge,
			prevOnPreviousSystem:
				prevBox !== undefined &&
				prevBox.systemIndex !== this.systemIndex &&
				!prevBox.edge,
			nextOnNextSystem:
				nextBox !== undefined
					? nextBox.systemIndex !== this.systemIndex && !nextBox.edge
					: this.isSystemEnd && !this.isLastMeasure,
			opensScore: this.opensScore,
			groupTimes: this.groupTimes,
			isLastMeasure: this.isLastMeasure,
			barStyle: this.barStyle,
			begBarColor: this.begBarColor,
			endBarColor: this.barColor,
			decoration: this.decoration,
			volta,
			repeatBoth: this.repeatBoth,
			suppressBegRepeat: this.suppressBegRepeat,
			prevRepeatEnd: this.decorations[m - 1]?.repeatEnd === true,
			nextVolta,
		};
	}

	private beginSystem(system: number): void {
		this.systemIndex = system;
		if (this.currentSystem >= 0) {
			// Gap below the previous system, plus room reserved for this system's own
			// upward overflow (high notes/ledger lines) so they clear it, not collide.
			const overflow = this.topOverflow.get(system) ?? 0;
			this.systemTopY = this.systemContentBottom + this.systemGap + overflow;
			// The document's system-distance runs from the staff lines above to this
			// system's top line. Music that reaches further into the gap still opens it,
			// by the same clearance kept between the staves of a system, unless 'strict'.
			const document = this.documentSystems?.[system];
			const above = this.staveLines.get(this.currentSystem);
			if (
				document?.systemDistance !== null &&
				document?.systemDistance !== undefined &&
				above
			) {
				const placed =
					above.bottom + document.systemDistance - document.lineTop;
				this.systemTopY = document.strict
					? placed
					: Math.max(
							placed,
							this.systemContentBottom + STAVE_CLEARANCE + overflow,
						);
			}
		}
		this.currentSystem = system;
		this.systemTopYs.set(system, this.systemTopY);
		this.systemPageTop = Infinity;
		this.systemPageBottom = 0;
		this.spannerResolver.beginSystem(system);
		this.systemContentBottom = this.systemTopY;
		this.spill.recordSystemTop(system, this.systemTopY);
		this.systemLyricStart = this.lyricPlacer.mark();
		this.systemLyricSlots = this.buildSystemLyricSlots(system);
		// The previous system is drawn and settled: reset the collision index so this one
		// (coordinates restart) starts clean.
		this.collisionResolver.clear();
	}

	/*
	 * `system`'s measures are drawn: resolve the spanners it completes, now that its notes are
	 * placed, flag anything that escaped the canvas, and report its verses as spill.
	 */
	private endSystem(system: number): void {
		this.directionPlacer.finishSystem(system, {
			isLastSystem: this.isLastMeasure,
		});
		this.resolveSpanners(system);
		this.lyricPlacer.drawSystemMelismas(system, {
			isLastSystem: this.isLastMeasure,
			verseIndexOf: (row, placement, verseKey) =>
				this.systemLyricSlots.get(`${row}\0${placement}\0${verseKey}`)?.row,
			continuesOnNextSystem: (row, placement, verseKey) =>
				this.bareExtenderContinues(system + 1, row, placement, verseKey),
		});
		this.lyricPlacer.drawSystemHyphens(system);
		this.drawSystemDividers(system);
		this.systemBottoms.set(system, this.systemContentBottom);
		this.warnEscapes();
		// A verse hangs below its stave, in the gap to the stave under it, so it's spill like
		// any other ink there: a beam or slur the lower stave raises into the gap has to clear
		// the words, not just the notes over them. Reported now, at the drop the whole row
		// hangs at, rather than as each column pinned it: on the first draw a column's
		// syllables can sit higher than the line they join, and the gap sized to that would
		// come up short once the line drops.
		this.reportVerseSpill(system, this.systemLyricStart);
		this.systemPageBounds.set(system, {
			top: this.systemPageTop,
			bottom: this.systemPageBottom,
		});
	}

	private scoreLyricOrderOf(): ReadonlyMap<string, number> {
		if (this.scoreLyricOrder) {
			return this.scoreLyricOrder;
		}
		const order = new Map<string, number>();
		for (const part of this.parts) {
			for (const measure of part.measures) {
				for (const note of measure.notes) {
					for (const lyric of this.reader.lyricsOf(note)) {
						if (!order.has(lyric.verse)) {
							order.set(lyric.verse, order.size);
						}
					}
				}
			}
		}
		this.scoreLyricOrder = order;
		return order;
	}

	private bareExtenderContinues(
		nextSystem: number,
		row: number,
		placement: LyricPlacement,
		verseKey: string,
	): boolean {
		const nextMeasures = this.measuresOf(nextSystem);
		const firstMeasureIndex = nextMeasures.find(
			(m) => !this.boxes[m]?.edge && !this.gaps.has(m),
		);
		if (firstMeasureIndex === undefined) {
			return false;
		}
		let staveRow = 0;
		for (const part of this.parts) {
			for (const staffNumber of this.staves.visibleNumbers(part)) {
				if (staveRow !== row) {
					staveRow++;
					continue;
				}
				const measure = part.measures[firstMeasureIndex];
				if (!measure) {
					return false;
				}
				const sep = verseKey.indexOf('\0');
				const voiceId = sep === -1 ? null : verseKey.slice(0, sep);
				const verseId = sep === -1 ? verseKey : verseKey.slice(sep + 1);
				const sharedVoice = voiceId === '';
				const voices = this.reader.staffVoices(measure, staffNumber);
				const targetVoice =
					(voiceId !== null && !sharedVoice
						? voices.find((v) => v.chords.some((c) => c.lead.voice === voiceId))
						: undefined) ?? voices[0];
				const firstChord = targetVoice?.chords.find((c) => !c.lead.isGrace);
				if (!firstChord || firstChord.lead.isRest) {
					return false;
				}
				for (const note of firstChord.notes) {
					for (const lyric of this.reader.lyricsOf(note)) {
						const matchesVerse = sharedVoice
							? lyric.verse === verseId
							: makeLyricVerseKey(firstChord.lead.voice, lyric.verse) ===
								verseKey;
						if (matchesVerse && (lyric.placement ?? 'below') === placement) {
							return false;
						}
					}
				}
				return true;
			}
		}
		return false;
	}

	private buildSystemLyricSlots(system: number): Map<string, LyricVerseSlot> {
		type VoiceLyricUsage = { beats: Set<string>; verses: Set<string> };
		const bySide = new Map<string, Map<string, VoiceLyricUsage>>();
		const sharedIncoming = new Map<string, Set<string>>();
		const addUsage = (
			staveRow: number,
			voiceId: string,
			placement: LyricPlacement,
			verse: string,
			beatKey: string | null,
		): void => {
			const sideKey = `${staveRow}\0${placement}`;
			let voices = bySide.get(sideKey);
			if (!voices) {
				voices = new Map();
				bySide.set(sideKey, voices);
			}
			let usage = voices.get(voiceId);
			if (!usage) {
				usage = { beats: new Set(), verses: new Set() };
				voices.set(voiceId, usage);
			}
			usage.verses.add(verse);
			if (beatKey !== null) {
				usage.beats.add(beatKey);
			}
		};
		const measures = this.measuresOf(system);
		let staveRow = 0;
		for (const part of this.parts) {
			const staves = this.staves.visibleNumbers(part);
			for (const staffNumber of staves) {
				for (const m of measures) {
					if (this.boxes[m]?.edge || this.gaps.has(m)) {
						continue;
					}
					const measure = part.measures[m];
					if (!measure) {
						continue;
					}
					const voices = this.reader.staffVoices(measure, staffNumber);
					for (const voice of voices) {
						for (const chord of voice.chords) {
							if (chord.lead.isGrace) {
								continue;
							}
							const beat = this.reader.measureBeatOf(chord.lead) ?? 0;
							const beatKey = `${m}:${Math.round(beat * 1e6)}`;
							for (const note of chord.notes) {
								for (const lyric of this.reader.lyricsOf(note)) {
									const hasContent =
										lyric.syllable.length > 0 ||
										lyric.childrenNamed('elision').length > 0 ||
										lyric.child('humming') !== null ||
										lyric.child('laughing') !== null ||
										(lyric.extend &&
											(lyric.extendType === 'stop' ||
												lyric.extendType === 'continue'));
									if (!hasContent) {
										continue;
									}
									addUsage(
										staveRow,
										chord.lead.voice,
										lyric.placement ?? 'below',
										lyric.verse,
										beatKey,
									);
								}
							}
						}
					}
				}
				staveRow++;
			}
		}
		for (const open of this.lyricPlacer.openMelismasEntering(system)) {
			const sep = open.verseKey.indexOf('\0');
			if (sep === -1) {
				continue;
			}
			const voiceId = open.verseKey.slice(0, sep);
			const verse = open.verseKey.slice(sep + 1);
			if (voiceId === '') {
				const sideKey = `${open.row}\0${open.placement}`;
				let set = sharedIncoming.get(sideKey);
				if (!set) {
					set = new Set();
					sharedIncoming.set(sideKey, set);
				}
				set.add(verse);
			} else {
				addUsage(open.row, voiceId, open.placement, verse, null);
			}
		}
		const slots = new Map<string, LyricVerseSlot>();
		if (bySide.size === 0 && sharedIncoming.size === 0) {
			return slots;
		}
		const order = this.scoreLyricOrderOf();
		const allSides = new Set([...bySide.keys(), ...sharedIncoming.keys()]);
		for (const sideKey of allSides) {
			const voices = bySide.get(sideKey);
			const lanes: Array<{
				voices: string[];
				beats: Set<string>;
				verses: Set<string>;
			}> = [];
			if (voices) {
				for (const [voiceId, usage] of voices) {
					let target = lanes.find((lane) => {
						for (const beat of usage.beats) {
							if (lane.beats.has(beat)) {
								return false;
							}
						}
						return true;
					});
					if (!target) {
						target = { voices: [], beats: new Set(), verses: new Set() };
						lanes.push(target);
					}
					target.voices.push(voiceId);
					for (const beat of usage.beats) {
						target.beats.add(beat);
					}
					for (const verse of usage.verses) {
						target.verses.add(verse);
					}
				}
			}
			const incoming = sharedIncoming.get(sideKey);
			if (incoming) {
				let lane0 = lanes[0];
				if (!lane0) {
					lane0 = { voices: [''], beats: new Set(), verses: new Set() };
					lanes.push(lane0);
				}
				for (const verse of incoming) {
					lane0.verses.add(verse);
				}
			}
			lanes.forEach((lane, laneIndex) => {
				const sorted = [...lane.verses].sort((a, b) =>
					compareVerseIds(a, b, order),
				);
				const groupVoiceId = laneIndex === 0 ? '' : (lane.voices[0] ?? '');
				sorted.forEach((verse, row) => {
					const groupKey = makeLyricVerseKey(groupVoiceId, verse);
					const slot: LyricVerseSlot = {
						row,
						lane: laneIndex,
						verseKey: groupKey,
					};
					for (const voiceId of lane.voices) {
						slots.set(`${sideKey}\0${makeLyricVerseKey(voiceId, verse)}`, slot);
					}
					slots.set(`${sideKey}\0${groupKey}`, slot);
				});
			});
		}
		return slots;
	}

	/* Report the verses of `system` pinned since `from` as spill, at the drop/rise their row uses. */
	private reportVerseSpill(system: number, from: number): void {
		for (const syllable of this.lyricPlacer
			.pinnedSyllables()
			.slice(from)
			.filter((s) => s.system === system)) {
			const baseline = this.lyricPlacer.baselineOf(
				syllable.lyric,
				syllable.stave,
				syllable.row,
				system,
				syllable.stave.getBottomLineY() +
					this.lyricPlacer.rowDrop(system, syllable.row),
				syllable.stave.getYForLine(0) -
					this.lyricPlacer.rowRise(system, syllable.row),
			);
			const rect = new Rect(
				syllable.left,
				baseline - syllable.textSize,
				syllable.width,
				syllable.textSize,
			);
			if (syllable.lyric.placement === 'above') {
				this.spill.recordRise(system, syllable.row, syllable.stave, rect);
				this.spill.growHighestTop(system, rect.y);
				this.growPageTop(rect.y);
			} else {
				this.spill.recordDrop(system, syllable.row, syllable.stave, rect);
			}
		}
	}

	/*
	 * One iteration of the stave loop: build measure `m`'s stave for the given part-staff
	 * (clef/key/time/barlines), queue it for the column draw, and queue its notes for the
	 * system format. `visibleCount` is how many staves the part renders (tab/notation
	 * staves may be hidden).
	 */
	private buildStave(
		part: Part,
		measure: Measure,
		m: number,
		staffNumber: string,
		visibleCount: number,
	): Stave {
		const built = this.staveBuilder.build(
			part,
			measure,
			staffNumber,
			visibleCount,
			this.staveColumn(m, part, staffNumber),
		);
		const { stave } = built;
		// Queued, not drawn: the column's staves are drawn together once they all exist, so a
		// repeat sign can be aligned across them first (see SystemFormatter.alignBegModifiers).
		this.columnStaves.push(stave);
		this.columnStaveOwners.set(stave, {
			part: part.id,
			staff: Number(staffNumber),
			row: this.staveRow,
		});
		if (built.measureNumberRect) {
			this.geometry.addMarking({
				kind: 'bar-number',
				rect: built.measureNumberRect,
				part: part.id,
				staff: Number(staffNumber),
				measureIndex: m,
				source: measure,
				curve: null,
				glyph: built.measureNumberGlyph,
			});
		}
		// A capo labels the part where it opens, or wherever a mid-score `<staff-details>`
		// changes it.
		const capo = built.isTab
			? StaveFactory.effectiveStaffDetails(measure, staffNumber)?.capo
			: null;
		const prevMeasure = m > 0 ? part.measures[m - 1] : undefined;
		const prevCapo =
			built.isTab && prevMeasure
				? StaveFactory.effectiveStaffDetails(prevMeasure, staffNumber)?.capo
				: null;
		if (
			capo &&
			((this.isSystemStart && this.systemIndex === 0) ||
				(m > 0 && capo !== prevCapo))
		) {
			this.capoTasks.push({ stave, fret: capo });
		}
		if (built.volta) {
			this.columnVoltaBox = built.volta.box;
			// The bracket is the highest ink in this column, so it grows the page crop.
			this.growPageTop(built.volta.top);
		}
		const staveBottom = stave.getBottomY();
		this.growPageBottom(staveBottom);
		this.systemContentBottom = Math.max(this.systemContentBottom, staveBottom);

		// Build this staff's notes; they're formatted and drawn together with the
		// rest of the part's staves below. A TAB stave builds fretted TabNotes;
		// everything else uses the notation path. An empty voice (no chords) would
		// crash the formatter, so it's filtered.
		// A <multiple-rest> lead draws the consolidated bar in place of its own contents: the
		// whole rest it holds stands for the run and would otherwise print on top of the bar.
		// A measure repeat, or a beat repeat or slashes across the whole measure, likewise
		// draws its sign instead: the written-out notes it stands for still play.
		if (built.measureStyle) {
			this.columnMeasureStyles.push({ stave, mark: built.measureStyle });
		}
		if (built.multiRestCount || built.measureStyle) {
			if (built.multiRestCount) {
				this.columnMultiRests.push({
					stave,
					row: this.staveRow,
					count: built.multiRestCount,
					symbols: built.multiRestSymbols,
				});
			}
			this.systemTop ??= stave;
			this.systemBottom = stave;
			this.spanLines(stave);
			this.staveRow++;
			return stave;
		}

		const voices = this.reader.staffVoices(measure, staffNumber);
		if (built.isTab && voices.length > 0) {
			const tabOnly =
				this.staves.isAllTab(part) &&
				!this.staves.partsPairTabWithNotation(this.parts);
			this.pendingStaves.push(
				this.voiceBuilder.buildTabNotes(
					stave as TabStave,
					this.staveRow,
					voices,
					this.staves.tuningAt(part, measure, staffNumber),
					this.showTabTuplets,
					tabOnly,
				),
			);
			for (const voice of voices) {
				this.spannerResolver.addTabChords(voice.chords);
			}
		} else if (voices.length > 0) {
			const clef = measure.getClef(staffNumber);
			const clefName = clef ? this.signatures.clefName(clef) : 'treble';
			const opensSystem = this.isSystemStart && this.systemIndex > 0;
			const midClefs = this.signatures.midClefSpecs(
				this.reader.midClefsOf(measure, staffNumber),
			);
			this.pendingStaves.push(
				this.voiceBuilder.buildNotes(stave, this.staveRow, voices, clefName, {
					meterFloor: this.reader.meterFloor(measure, staffNumber),
					polymetreRatio: this.reader.polymetreRatio(measure, staffNumber),
					clefOctaveShift: clef?.octaveChange ?? 0,
					barlines: this.reader.midBarlinesOf(measure),
					midClefs,
					midKeys: this.signatures.midKeySpecs(
						this.reader.midKeysOf(measure, staffNumber),
						{
							initialKey: measure.getKey(staffNumber),
							initialClef: clefName,
							midClefs,
							keyIdentity: (k) => this.reader.keyIdentity(k),
						},
					),
					midTimes: this.signatures.midTimeSpecs(
						this.reader.midTimesOf(measure, staffNumber),
					),
					opensSystem,
					keyAlters: opensSystem
						? this.signatures.keyAlters(measure.getKey(staffNumber))
						: undefined,
					staffLines: StaveFactory.effectiveStaveLines(measure, staffNumber),
					lyricVerseSlotOf: (placement, verseKey) =>
						this.systemLyricSlots.get(
							`${this.staveRow}\0${placement}\0${verseKey}`,
						),
				}),
			);
			for (const voice of voices) {
				this.spannerResolver.addChords(voice.chords);
			}
			this.spannerResolver.addInlineSignatures(
				stave,
				this.pendingStaves.at(-1)?.vexVoices ?? [],
			);
		}

		this.systemTop ??= stave;
		this.systemBottom = stave;
		this.spanLines(stave);
		this.staveRow++;
		return stave;
	}

	/*
	 * Collect hit-index boxes now that this measure's notes are formatted (positions
	 * final). Each notehead/fret maps back to its mdom note; measure boxes back each
	 * measure's staff column. Still scratch space: shifted to score space by the caller.
	 */
	private collectGeometry(m: number, contentTop: number): void {
		for (const p of this.systemPending) {
			const owner = this.columnStaveOwners.get(p.stave);
			if (p.isTab) {
				this.geometry.collectTabNotes(m, p.stave as TabStave, [
					...p.tabChords,
					...p.graceTabChords,
				]);
			} else {
				this.geometry.collectStaveNotes(
					m,
					[...p.noteChords, ...p.graceChords],
					owner ? { part: owner.part, staff: owner.staff } : undefined,
				);
			}
		}
		if (!this.suppressGapStaves) {
			this.collectSignatureMarkings(m);
		}
		if (this.systemTop && this.systemBottom) {
			const gapCard = this.isGap ? this.computeGapCard(m) : null;
			this.currentGapCard = gapCard;
			// The box spans the staff column, then grows to enclose whatever escapes it: notes
			// that rise above the top staff line (contentTop) and, at a system start, the stave
			// connector, which draws left of the staves and (for a bracket) overhangs them top
			// and bottom. Otherwise a high note or the bracket clips out of the measure's box,
			// and so out of the playback cursor that rides it. contentTop is Infinity when the measure has
			// no notes, so it never shrinks the box.
			const connector = this.suppressGapStaves
				? null
				: this.connectorDrawer.connectorExtent(this.connectorColumn());
			const left = Math.min(this.measureX, connector?.left ?? Infinity);
			const right = this.measureX + this.measureWidth;
			const top = Math.min(
				this.systemY,
				contentTop,
				connector?.top ?? Infinity,
			);
			const bottom = Math.max(
				this.systemContentBottom,
				connector?.bottom ?? -Infinity,
			);
			const staves = this.suppressGapStaves ? [] : this.rawStaves();
			this.geometry.addMeasure({
				rect: new Rect(left, top, right - left, Math.max(0, bottom - top)),
				index: m,
				number: this.parts[0]?.measures[m]?.number ?? String(m + 1),
				systemIndex: this.systemIndex,
				staves,
				barlines: this.rawBarlines(m, staves),
				...(gapCard
					? { gapCard: { rect: gapCard.rect, radius: gapCard.radius } }
					: {}),
			});
		}
	}

	private rawBarlines(m: number, staves: readonly RawStave[]): RawBarline[] {
		const barlines: RawBarline[] = [];
		const rowsByPart = new Map<string, RawStave[]>();
		for (const stave of staves) {
			const rows = rowsByPart.get(stave.part) ?? [];
			rows.push(stave);
			rowsByPart.set(stave.part, rows);
		}
		const rectOf = (rows: readonly RawStave[]) => {
			const left = Math.min(...rows.map((s) => s.left));
			const right = Math.max(...rows.map((s) => s.right));
			const top = Math.min(...rows.map((s) => s.lines[0] ?? Infinity));
			const bottom = Math.max(
				...rows.map((s) => s.lines[s.lines.length - 1] ?? -Infinity),
			);
			return new Rect(left, top, right - left, bottom - top);
		};
		const hitAt = (x: number, rect: Rect) => new Rect(x - 4, rect.y, 8, rect.h);
		for (const [partId, rows] of rowsByPart) {
			const part = this.parts.find((candidate) => candidate.id === partId);
			const measure = part?.measures[m];
			if (!part || !measure) {
				continue;
			}
			const rect = rectOf(rows);
			const first = rows[0];
			const soleTab =
				this.totalStaves === 1 &&
				first !== undefined &&
				this.staves.isTab(part, String(first.staff));
			const leftVisible =
				(this.decoration.repeatBegin && !this.suppressBegRepeat) ||
				(this.isSystemStart && (this.totalStaves > 1 || soleTab));
			if (leftVisible) {
				barlines.push({
					rect: hitAt(rect.x, rect),
					part: partId,
					location: 'left',
					source: this.reader.barlineAt(measure, 'left'),
				});
			}
			const endMeasure = part.measures[this.multiRestEnd(m)] ?? measure;
			const partIndex = this.parts.indexOf(part);
			const partBarStyle = this.partBarStyles[partIndex] ?? null;
			const rightVisible =
				this.decoration.repeatEnd || this.repeatBoth || partBarStyle !== 'none';
			if (rightVisible) {
				barlines.push({
					rect: hitAt(this.endBarX ?? rect.right, rect),
					part: partId,
					location: 'right',
					source: this.reader.barlineAt(endMeasure, 'right'),
				});
			}
		}

		const middleBySource = new Map<
			NonNullable<RawBarline['source']>,
			RawBarline
		>();
		for (const pending of this.systemPending) {
			const owner = this.columnStaveOwners.get(pending.stave);
			if (!owner) {
				continue;
			}
			const rect = rectOf(
				staves.filter(
					(stave) => stave.part === owner.part && stave.staff === owner.staff,
				),
			);
			for (const { note, style, source } of pending.midBars) {
				if (style === 'none') {
					continue;
				}
				const hit = hitAt(note.getAbsoluteX(), rect);
				const existing = middleBySource.get(source);
				if (existing) {
					existing.rect = existing.rect.union(hit);
				} else {
					middleBySource.set(source, {
						rect: hit,
						part: owner.part,
						location: 'middle',
						source,
					});
				}
			}
		}
		return [...barlines, ...middleBySource.values()];
	}

	/* Collect drawn clefs, key signatures, and time signatures (opening, cautionary, group-time,
	 * and mid-measure) for this measure column as hit-testable markings. */
	private collectSignatureMarkings(m: number): void {
		for (const stave of this.columnStaves) {
			const owner = this.columnStaveOwners.get(stave);
			if (!owner) {
				continue;
			}
			const part = this.parts.find((candidate) => candidate.id === owner.part);
			const measure = part?.measures[m];
			if (!part || !measure) {
				continue;
			}
			const staffNumber = String(owner.staff);
			const top = stave.getYForLine(0);
			const bottom = stave.getYForLine(Math.max(0, stave.getNumLines() - 1));
			const height = Math.max(1, bottom - top);
			const nextMeasure = part.measures[m + 1];

			for (const [pos, targetMeasure] of [
				[StaveModifierPosition.BEGIN, measure],
				[StaveModifierPosition.END, nextMeasure],
			] as const) {
				if (!targetMeasure) {
					continue;
				}
				const clefSource =
					pos === StaveModifierPosition.BEGIN
						? (this.reader.openingClefOf(part, m, staffNumber) ??
							targetMeasure.getClef(staffNumber))
						: targetMeasure.getClef(staffNumber);
				for (const mod of stave.getModifiers(pos, ClefModifier.CATEGORY)) {
					const w = mod.getWidth();
					if (w <= 0) {
						continue;
					}
					this.geometry.addMarking({
						kind: 'clef',
						rect: new Rect(mod.getX(), top, w, height),
						part: owner.part,
						staff: owner.staff,
						measureIndex: m,
						source: clefSource,
						curve: null,
						glyph: null,
					});
				}
				const keySource = targetMeasure.getKey(staffNumber);
				for (const mod of [
					...stave.getModifiers(pos, KeySignature.CATEGORY),
					...stave.getModifiers(pos, BeforeBarlineCancel.CATEGORY),
				]) {
					let rect: Rect | null = null;
					if (mod instanceof StaffKeySignature) {
						const accs = mod.getAccidentals();
						for (const acc of accs) {
							const box = new Rect(acc.x, acc.y, acc.w, acc.h);
							rect = rect ? rect.union(box) : box;
						}
					}
					if (!rect) {
						const w = mod.getWidth();
						if (w > 0) {
							rect = new Rect(mod.getX(), top, w, height);
						}
					}
					if (rect) {
						this.geometry.addMarking({
							kind: 'key-signature',
							rect,
							part: owner.part,
							staff: owner.staff,
							measureIndex: m,
							source: keySource,
							curve: null,
							glyph: null,
						});
					}
				}
				const timeSource = targetMeasure.getTime(staffNumber);
				for (const mod of stave.getModifiers(pos, TimeSignature.CATEGORY)) {
					if (mod instanceof GroupTimePlaceholder) {
						continue;
					}
					const w = mod.getWidth();
					if (w <= 0) {
						continue;
					}
					this.geometry.addMarking({
						kind: 'time-signature',
						rect: new Rect(mod.getX(), top, w, height),
						part: owner.part,
						staff: owner.staff,
						measureIndex: m,
						source: timeSource,
						curve: null,
						glyph: null,
					});
				}
			}
		}

		const activePlan = this.currentSystemStaves ?? this.staves;
		for (const [spanIndex, groupTime] of this.groupTimes) {
			if (groupTime.x === null) {
				continue;
			}
			const span = this.groupTimeSpans[spanIndex];
			const visible = span ? activePlan.visibleSpanOf(this.parts, span) : null;
			if (!visible) {
				continue;
			}
			const topStave = this.partStaves[visible.fromPart]?.top;
			const bottomStave = this.partStaves[visible.toPart]?.bottom;
			const part = this.parts[visible.fromPart];
			const measure = part?.measures[m];
			const firstStaff = part ? activePlan.visibleNumbers(part)[0] : undefined;
			if (!topStave || !bottomStave || !part || !measure || !firstStaff) {
				continue;
			}
			const w = groupTime.placeholder().getWidth();
			const top = topStave.getYForLine(0);
			const bottom = bottomStave.getYForLine(
				Math.max(0, bottomStave.getNumLines() - 1),
			);
			if (w > 0 && bottom > top) {
				this.geometry.addMarking({
					kind: 'time-signature',
					rect: new Rect(groupTime.x, top, w, bottom - top),
					part: part.id,
					staff: Number(firstStaff),
					measureIndex: m,
					source: measure.getTime(firstStaff),
					curve: null,
					glyph: null,
				});
			}
		}

		for (const pending of this.systemPending) {
			const owner = this.columnStaveOwners.get(pending.stave);
			if (!owner) {
				continue;
			}
			const top = pending.stave.getYForLine(0);
			const bottom = pending.stave.getYForLine(
				Math.max(0, pending.stave.getNumLines() - 1),
			);
			const height = Math.max(1, bottom - top);
			for (const voice of pending.vexVoices) {
				for (const tickable of voice.getTickables()) {
					if (tickable instanceof AttributedClefNote) {
						const w = tickable.getClef().getWidth() || tickable.getWidth();
						if (w > 0) {
							this.geometry.addMarking({
								kind: 'clef',
								rect: new Rect(tickable.getAbsoluteX(), top, w, height),
								part: owner.part,
								staff: owner.staff,
								measureIndex: m,
								source: tickable.source,
								curve: null,
								glyph: null,
							});
						}
					} else if (tickable instanceof MidKeyNote) {
						const rect = tickable.drawnRect();
						if (rect) {
							this.geometry.addMarking({
								kind: 'key-signature',
								rect,
								part: owner.part,
								staff: owner.staff,
								measureIndex: m,
								source: tickable.source,
								curve: null,
								glyph: null,
							});
						}
					} else if (tickable instanceof MidTimeNote) {
						const rect = tickable.drawnRect();
						if (rect) {
							this.geometry.addMarking({
								kind: 'time-signature',
								rect,
								part: owner.part,
								staff: owner.staff,
								measureIndex: m,
								source: tickable.source,
								curve: null,
								glyph: null,
							});
						}
					}
				}
			}
		}
	}

	/* Where this column's staves drew their lines, now that the format has placed the notes'
	 * start (an opening repeat squared across the staves moves it). */
	private rawStaves(): RawStave[] {
		return this.columnStaves.flatMap((stave) => {
			const owner = this.columnStaveOwners.get(stave);
			if (!owner) {
				return [];
			}
			const lines = Array.from({ length: stave.getNumLines() }, (_, i) =>
				stave.getYForLine(i),
			);
			return {
				...owner,
				lines,
				left: stave.getX(),
				right: stave.getX() + stave.getWidth(),
				noteStartX: stave.getNoteStartX(),
				keyAccidentals: stave
					.getModifiers(StaveModifierPosition.BEGIN, KeySignature.CATEGORY)
					.flatMap((sig) =>
						sig instanceof StaffKeySignature && sig.opensStave()
							? sig.getAccidentals()
							: [],
					),
			};
		});
	}

	private computeGapCard(m: number): GapCardGeometry | null {
		const gap = this.gaps.get(m);
		if (!gap || !this.systemTop || !this.systemBottom) {
			return null;
		}
		const opts = resolveGapOptions(gap, this.gapDefaults);
		const text = resolveGapText(gap, this.gapDefaults);
		const placement = this.edge ?? (this.isSystemStart ? 'mid-start' : 'mid');
		const left =
			placement === 'mid-start' || (opts.appearance === 'legacy' && !this.edge)
				? this.systemTop.getNoteStartX()
				: this.measureX;
		const right = this.measureX + this.measureWidth;
		const top = this.systemTop.getYForLine(0);
		const bottom = this.systemBottom.getYForLine(
			this.systemBottom.getNumLines() - 1,
		);
		return gapCardBox({ left, right, top, bottom }, placement, {
			appearance: opts.appearance,
			radiusOverride: opts.style.borderRadius,
			hasLabel: text.label !== null,
			hasSublabel: text.sublabel !== null,
			multiLine: Boolean(text.label && text.label.length > 14),
		});
	}

	private drawGapCard(m: number, clearBehind: boolean): void {
		const gap = this.gaps.get(m);
		const card = this.currentGapCard ?? this.computeGapCard(m);
		if (!gap || !card) {
			return;
		}
		if (clearBehind && this.systemTop && this.systemBottom) {
			const top = this.systemTop.getYForLine(0);
			const bottom = this.systemBottom.getYForLine(
				this.systemBottom.getNumLines() - 1,
			);
			const clearLeft = this.isSystemStart
				? this.systemTop.getNoteStartX()
				: this.measureX + 0.5;
			const clearRight = this.measureX + this.measureWidth - 0.5;
			this.paint.clearRect(
				clearLeft,
				top - 1,
				Math.max(0, clearRight - clearLeft),
				bottom - top + 2,
			);
			if (
				(this.gapAppearance === 'hatch' || this.gapAppearance === 'veil') &&
				clearRight > clearLeft
			) {
				const opts = resolveGapOptions(gap, this.gapDefaults);
				const defaultStaffAlpha = this.gapAppearance === 'hatch' ? 0.24 : 0.18;
				const staffAlpha =
					opts.style.staffOpacity !== undefined
						? Math.max(0, Math.min(1, opts.style.staffOpacity))
						: defaultStaffAlpha;
				if (staffAlpha > 0) {
					this.context.save();
					this.context.setStrokeStyle(this.notationColor);
					if (staffAlpha < 1) {
						this.paint.setProp('globalAlpha', staffAlpha);
					}
					this.context.setLineWidth(1);
					this.context.beginPath();
					for (const stave of this.columnStaves) {
						for (let line = 0; line < stave.getNumLines(); line++) {
							const ly = stave.getYForLine(line);
							this.context.moveTo(clearLeft, ly);
							this.context.lineTo(clearRight, ly);
						}
					}
					this.context.stroke();
					this.context.restore();
				}
			}
		}
		paintGapCard(
			gap,
			card,
			{
				context: this.context,
				setAlpha: (alpha) => this.paint.setProp('globalAlpha', alpha),
				setLineCap: (cap) => this.paint.setProp('lineCap', cap),
				setLineJoin: (join) => this.paint.setProp('lineJoin', join),
				setLineDash: (segments) => this.paint.setLineDash(segments),
				setComposite: (op) =>
					this.paint.setProp('globalCompositeOperation', op),
				clip: () => this.paint.clip(),
				strokeText: (text, tx, ty) => this.paint.strokeText(text, tx, ty),
				labelFont: this.labelFont,
				textColor: this.textColor,
			},
			this.gapDefaults,
		);
	}

	/* After the last system: draw the footer, and hand back the page extents and the hit-index
	 * geometry. The header was drawn once the first system was placed (see drawHeader). */
	finish(): DrawPassResult & { systemExtents: Map<number, SystemExtent> } {
		this.drawFooter();
		return { ...this.collected(), systemExtents: this.systemExtents() };
	}

	/* The page extents and hit-index geometry as they stand, mid-draw or after finish(). */
	collected(): DrawPassResult {
		return {
			pageTop: this.pageTop,
			pageBottom: this.pageBottom,
			staveLines: this.staveLines,
			rawNotes: this.geometry.notes(),
			rawMeasures: this.geometry.decoratedMeasures(this.spill),
			rawChordDiagrams: this.geometry.chordDiagrams(),
			rawMarkings: this.geometry.markings(),
		};
	}

	/*
	 * Where `system`'s ink reaches as it stands, for pagination to place it before the next is
	 * drawn: the header counted over the first system and the footer under the last, as
	 * finish() will draw them.
	 */
	extentOf(system: number, isLast: boolean): SystemExtent {
		const inkTop = this.spill.systemTops().get(system) ?? this.systemTopY;
		let top = inkTop;
		if (
			system === 0 &&
			this.header &&
			this.header.height(this.headerWidth) > 0
		) {
			top = Math.min(
				inkTop,
				Math.min(inkTop, this.pageTop) -
					HEADER_GAP -
					this.header.height(this.headerWidth),
			);
		}
		let bottom = this.systemBottoms.get(system) ?? top;
		const footer = isLast ? this.header?.footer(this.headerWidth) : undefined;
		if (footer && footer.lines.length > 0) {
			bottom = this.pageBottom + FOOTER_GAP + footer.height;
		}
		return { top, bottom };
	}

	/* `system`'s staff-line span as drawn, which following the document paginates by. */
	linesOf(system: number): SystemExtent | undefined {
		return this.staveLines.get(system);
	}

	/* Draw the spanners `system` completes, on top of its notes, now that they are placed. */
	private resolveSpanners(system: number): void {
		this.spannerResolver.resolveSystem(system, {
			byLead: this.byLead,
			byTabLead: this.byTabLead,
			byTabGhost: this.byTabGhost,
		});
	}

	/*
	 * The hairpins the previous pass drew under this stave row's words, as obstacles in the
	 * system's collision index, so the words drop clear of them (see
	 * SpannerResolver.observeStackedWords). Added with the row's first stave: the index is
	 * cleared at each system boundary, and every word in the row is placed after this.
	 */
	private addHairpinObstacles(stave: Stave, row: number): void {
		const lineTop = stave.getYForLine(0);
		for (const band of this.hairpinBands.get(this.systemIndex) ?? []) {
			if (band.row === row) {
				this.collisionResolver.add({
					rect: band.rect.translate(0, lineTop),
					kind: 'hairpin',
					band: row,
				});
			}
		}
		for (const band of this.ottavaBands.get(this.systemIndex) ?? []) {
			if (band.row === row) {
				this.collisionResolver.add({
					rect: band.rect.translate(0, lineTop),
					kind: 'annotation',
					band: row,
				});
			}
		}
		for (const band of this.slurBands.get(this.systemIndex) ?? []) {
			if (band.row === row) {
				this.collisionResolver.add({
					rect: band.rect.translate(0, lineTop),
					kind: 'tie',
					band: row,
				});
			}
		}
	}

	/* Which stave row (of this measure's column) a stave sits on: the collision band its
	 * notes and annotations are registered under. */
	private rowOf(stave: Stave): number | undefined {
		return (
			this.columnStaveOwners.get(stave)?.row ??
			this.systemPending.find((p) => p.stave === stave)?.row
		);
	}

	/*
	 * Report how far an above-stave annotation reached over its stave, so pass two opens the
	 * gap to the stave above wide enough to hold it (see spacedOffsets). Banding the lift
	 * makes this converge: the reported rise is the stack height over this stave's own
	 * music, which doesn't depend on how far apart the staves currently sit.
	 */
	private recordAnnotationSpill(stave: Stave, rect: Rect): void {
		const row = this.rowOf(stave);
		if (row === undefined) {
			return;
		}
		this.spill.recordRise(this.systemOf(stave), row, stave, rect);
	}

	/*
	 * The below-stave mirror of {@link recordAnnotationSpill}: how far a below-stave
	 * annotation (a placement="below" direction, a dynamic) reached under its stave, so
	 * pass two opens the gap to the stave BELOW wide enough to hold it. Also grows the
	 * page/system bottom so a mark under the last stave isn't cropped off and the next
	 * system starts clear of it.
	 */
	private recordAnnotationDrop(stave: Stave, rect: Rect): void {
		this.growPageBottom(rect.bottom);
		this.systemContentBottom = Math.max(this.systemContentBottom, rect.bottom);
		const row = this.rowOf(stave);
		if (row === undefined) {
			return;
		}
		this.spill.recordDrop(this.systemOf(stave), row, stave, rect);
	}

	/*
	 * A below-stave dynamic (or its inline qualifier) placed on a stave that carries lyrics
	 * stays near the stave while the lyrics drop beyond it on the next pass (Behind Bars p. 468).
	 */
	private dropLyricsBelow(system: number, stave: Stave, rect: Rect): void {
		const row = this.rowOf(stave);
		if (row === undefined) {
			return;
		}
		const hasLyrics = this.lyricPlacer
			.pinnedSyllables()
			.some(
				(syllable) =>
					syllable.stave === stave && syllable.lyric.placement !== 'above',
			);
		if (!hasLyrics) {
			return;
		}
		this.lyricPlacer.requestDrop(
			system,
			row,
			rect.bottom + LYRIC_NOTE_CLEARANCE - stave.getBottomLineY(),
		);
	}

	/* Which system a stave belongs to, read off the spanner resolver's registry. The
	 * fallback covers a caller still inside the measure loop that placed the stave, where
	 * the current system IS its system. */
	private systemOf(stave: Stave): number {
		return this.spannerResolver.systemOf(stave) ?? this.systemIndex;
	}

	// Stretch the system's staff-line span over a stave it just drew.
	private spanLines(stave: Stave): void {
		const top = stave.getYForLine(0);
		const bottom = stave.getYForLine(stave.getNumLines() - 1);
		const lines = this.staveLines.get(this.systemIndex);
		this.staveLines.set(this.systemIndex, {
			top: Math.min(lines?.top ?? top, top),
			bottom: Math.max(lines?.bottom ?? bottom, bottom),
		});
		const left = stave.getX();
		const right = left + stave.getWidth();
		const edges = this.staveEdges.get(this.systemIndex);
		this.staveEdges.set(this.systemIndex, {
			left: Math.min(edges?.left ?? left, left),
			right: Math.max(edges?.right ?? right, right),
		});
	}

	/* Draw diagonal system dividers midway between `system - 1` and `system` when both sit on
	 * the same page and `<system-dividers>` enables the left and/or right side. */
	private drawSystemDividers(system: number): void {
		if (system <= 0 || this.pageBreakSystems.has(system)) {
			return;
		}
		const firstMeasure = this.measuresOf(system)[0];
		if (firstMeasure === undefined) {
			return;
		}
		const dividers = this.systemDividers.forMeasure(firstMeasure);
		if (!dividers.left && !dividers.right) {
			return;
		}
		const above = this.staveLines.get(system - 1);
		const below = this.staveLines.get(system);
		const prevEdges = this.staveEdges.get(system - 1);
		const currEdges = this.staveEdges.get(system);
		if (!above || !below || !prevEdges || !currEdges) {
			return;
		}
		const midY = (above.bottom + below.top) / 2;
		const clampX = (x: number) =>
			Math.max(
				SYSTEM_DIVIDER_HALF_WIDTH,
				Math.min(this.headerWidth - SYSTEM_DIVIDER_HALF_WIDTH, x),
			);
		if (dividers.left) {
			this.connectorDrawer.drawSystemDivider(clampX(currEdges.left), midY);
		}
		if (dividers.right) {
			this.connectorDrawer.drawSystemDivider(
				clampX(Math.max(prevEdges.right, currEdges.right)),
				midY,
			);
		}
	}

	/*
	 * The score header, hung HEADER_GAP above the first system's highest ink: the layout
	 * planner moved the system down to make room, and a tempo mark or high note that rises
	 * further lifts the header with it rather than running into it. After the spanners are
	 * resolved, so the bows over the first system count.
	 */
	/* The page is `width` wide from here on: a system placed later was wider than the page (see
	 * LazyLayoutPlan), so the header centers on the new width when drawn again. */
	widenPage(width: number): void {
		this.headerWidth = width;
	}

	/*
	 * Draw the score header over the first system, once that system is placed: it hangs off the
	 * highest ink there, which nothing drawn later rises above. Lowers the page top to its own,
	 * which a mark taken before it must learn (see SystemDraw). Drawn again when the page widens.
	 */
	drawHeader(pageOriginY?: number): void {
		this.headerTop = null;
		const inkTop = this.spill.systemTops().get(0);
		if (
			!this.header ||
			this.header.height(this.headerWidth) === 0 ||
			inkTop === undefined
		) {
			return;
		}
		const top =
			Math.min(inkTop, this.pageTop) -
			HEADER_GAP -
			this.header.height(this.headerWidth);
		const usePageCoords = this.documentLayout && pageOriginY !== undefined;
		const lastBottomByAlign = new Map<HeaderLine['align'], number>();
		let drawnTop = Infinity;
		this.context.save();
		for (const line of this.header.lines(this.headerWidth)) {
			const x = this.documentLayout && line.docX != null ? line.docX : line.x;
			let baseline: number;
			if (usePageCoords && line.docY != null) {
				baseline = pageOriginY + Math.max(line.size, line.docY);
			} else if (usePageCoords && lastBottomByAlign.has(line.align)) {
				baseline = (lastBottomByAlign.get(line.align) as number) + line.size;
			} else {
				baseline = top + line.baseline;
			}
			const bounds = this.drawHeaderLine(line, x, baseline);
			lastBottomByAlign.set(
				line.align,
				Math.max(bounds.bottom, baseline + line.size * HEADER_LINE_DESCENT),
			);
			drawnTop = Math.min(drawnTop, bounds.top);
		}
		for (const img of this.header.images(this.headerWidth)) {
			const x = this.documentLayout && img.docX != null ? img.docX : img.x;
			const y =
				usePageCoords && img.docTop != null
					? pageOriginY + Math.max(0, img.docTop)
					: top + img.y;
			this.context.openGroup('vexml-credit-image');
			try {
				RecordingCanvasContext.drawImage(
					this.context,
					img.image,
					x,
					y,
					img.w,
					img.h,
				);
			} finally {
				this.context.closeGroup();
			}
			drawnTop = Math.min(drawnTop, y);
		}
		this.context.restore();
		const headerTop = drawnTop === Infinity ? top : drawnTop;
		this.headerTop = headerTop;
		this.pageTop = Math.min(this.pageTop, headerTop);
	}

	private drawHeaderLine(
		line: HeaderLine,
		x: number,
		baseline: number,
	): { top: number; bottom: number } {
		let face = this.labelFont;
		if (line.glyph) {
			face = this.notationFont;
		} else if (this.documentFonts && line.family) {
			face = FontFamilies.documentStack(line.family, this.labelFont);
		}
		const fontStyle = line.italic ? 'italic' : 'normal';
		this.context.setFont(face, line.size, line.weight, fontStyle);
		const color = line.color ?? this.textColor;
		this.context.setFillStyle(color);
		// The share of the line's width that sits left of its x.
		const lead = { left: 0, center: 0.5, right: 1 }[line.align];
		const enclosure = line.format?.enclosure;
		if (enclosure && enclosure !== 'none') {
			this.context.setStrokeStyle(color);
			const formatted = new FormattedText(this.context, line.text, {
				font: {
					family: face,
					size: line.size,
					weight: line.weight,
					fontStyle,
				},
				textHeight: line.size,
				enclosure,
				padding: headerEnclosurePadding(line.size),
				lineHeight: HEADER_LINE_STEP,
				textAlign: line.align,
				enclosureWidth: this.enclosureWidth,
			});
			const box = new Rect(
				x - lead * formatted.w,
				formatted.topAt(baseline, 'baseline'),
				formatted.w,
				formatted.h,
			);
			formatted.draw(box);
			return { top: box.y, bottom: box.bottom };
		}
		const width = this.context.measureText(line.text).width;
		this.context.fillText(line.text, x - lead * width, baseline);
		return { top: baseline - line.size, bottom: baseline };
	}

	/* Draw an explicit `<print page-number="...">` label at the page's top outer corner. */
	drawPageNumber(
		text: string,
		x: number,
		y: number,
		align: 'left' | 'right',
	): void {
		this.context.openGroup('vexml-page-number');
		try {
			this.context.save();
			this.context.setFont(this.labelFont, LABEL_FONT_SIZE);
			this.context.setFillStyle(this.textColor);
			const drawX =
				align === 'right' ? x - this.context.measureText(text).width : x;
			this.context.fillText(text, drawX, y);
			this.context.restore();
		} finally {
			this.context.closeGroup();
		}
	}

	/* The copyright, centered FOOTER_GAP under the last system's content. */
	private drawFooter(): void {
		const footer = this.header?.footer(this.headerWidth);
		if (!footer || footer.lines.length === 0 || this.currentSystem < 0) {
			return;
		}
		const top = this.pageBottom + FOOTER_GAP;
		let maxBottom = top + footer.height;
		this.context.save();
		for (const line of footer.lines) {
			const bounds = this.drawHeaderLine(line, line.x, top + line.baseline);
			maxBottom = Math.max(maxBottom, bounds.bottom);
		}
		this.context.restore();
		this.pageBottom = maxBottom;
		this.systemBottoms.set(this.currentSystem, this.pageBottom);
	}

	// Each system's ink top (its stave top and anything that rose above it, the header over
	// the first) and content bottom.
	private systemExtents(): Map<number, SystemExtent> {
		const extents = new Map<number, SystemExtent>();
		for (const [system, inkTop] of this.spill.systemTops()) {
			const top =
				system === 0 && this.headerTop !== null
					? Math.min(inkTop, this.headerTop)
					: inkTop;
			extents.set(system, {
				top,
				bottom: this.systemBottoms.get(system) ?? top,
			});
		}
		return extents;
	}

	private warnEscapes(): void {
		for (const { item, edges } of this.collisionResolver.escaping(
			this.scratchViewport,
		)) {
			if (edges.includes('top') || edges.includes('bottom')) {
				console.warn(
					`vexml: ${item.kind} clipped past the ${edges.join('/')} of the canvas ` +
						"(content in no-man's land: bump LEDGER_HEADROOM / topSlack).",
				);
			}
		}
	}
}

/* What a redraw carries over from the pass before it. Both are empty on a first pass, which
 * is what measures them. */
export interface DrawPassOptions {
	translator: VoiceTranslator;
	chords: ChordTranslator;
	tab: TabVoiceTranslator;
	signatures: SignatureTranslator;
	staves: StavePlan;
	barlines: BarlineTranslator;
	reader: ScoreReader;
	spanners: SpannerBuilder;
	config: Config;
	configuredGaps: Gaps;
	context: RenderContext;
	score: Score;
	layout: ScoreLayout;
	labelFont: string;
	notationFont: string;
	topSlack: number;
	scratchHeight: number;
	topOverflow: Map<number, number>;
	list: PaintList;
	paint: PaintContext;
	/* Per lyric row, how far to drop it so it clears the lyrics of the system above. */
	lyricDrops?: Map<string, number>;
	/* Per harmony row (`<system>:<band>:<above|below>`), shared baseline offset from pass one. */
	harmonyOffsets?: Map<string, number>;
	/* Per system, how far to lift its volta bracket so it clears the notes under it. */
	voltaLifts?: Map<number, number>;
	/* Per system, the below-stave hairpins its words have to drop under. */
	hairpinBands?: Map<number, HairpinBand[]>;
	/* Per system, the above-stave ottava brackets its annotations have to lift above. */
	ottavaBands?: Map<number, HairpinBand[]>;
	/* Per system, the above-stave slurs its words have to lift above. */
	slurBands?: Map<number, HairpinBand[]>;
	/* Per system, the lift in px each trill sign needs so its wavy line clears spanned grace notes. */
	trillLifts?: Map<number, Map<Note, number>>;
	/* Decoded images for <image> directions, loaded before layout. */
	images?: LoadedImages;
}

/* How far a system's ink reaches up and down, in the pass's scratch space. */
export interface SystemExtent {
	top: number;
	bottom: number;
}

/* Settled boundary of system `s - 1` used to seed an isolated draw of system `s`. */
export interface PreviousSystemSeed {
	readonly system: number;
	readonly bottomY: number;
	readonly staveLines: SystemExtent | undefined;
	readonly staveEdges:
		| { readonly left: number; readonly right: number }
		| undefined;
	readonly dynamicsAfter: ReadonlyMap<
		string,
		{ text: string; measure: number }
	>;
}

/* Per-system metadata captured as a system settles, for incremental live splicing. */
export interface SystemSnapshotMeta {
	readonly measures: readonly number[];
	readonly topY: number;
	readonly bottomY: number;
	readonly staveLines: SystemExtent | undefined;
	readonly staveEdges:
		| { readonly left: number; readonly right: number }
		| undefined;
	readonly inkTop: number | undefined;
	readonly pageTop: number;
	readonly pageBottom: number;
	readonly hasOpenLyricsAfter: boolean;
	readonly hasOpenLyricsEntering: boolean;
	readonly hasSystemDividers: boolean;
}

/* What one system's pass measured, as the settle loop weighs it (see ScoreDrawer.draw). */
export interface SystemObservation {
	/* Px the system's content rose above its own top: the headroom a redraw reserves. */
	overflow: number;
	/* This system's stave rows' spill, keyed by row, or undefined when it drew none. */
	staveSpill: Map<number, StaveSpill> | undefined;
	/* The drops its lyric rows hung at, keyed `<systemIndex>:<staveRow>`. */
	lyricDrops: Map<string, number>;
	lyricsStepped: boolean;
	/* True only when `lyricsStepped` fired on a system that actually drew lyrics. */
	lyricsShifted: boolean;
	/* Measured harmony baseline offsets, keyed `<systemIndex>:<staveRow>:<above|below>`. */
	harmonyOffsets: Map<string, number>;
	harmoniesStepped: boolean;
	/* How far its volta brackets had to rise, undefined when none did. */
	voltaLift: number | undefined;
	voltasLifted: boolean;
	/* The below-stave hairpins its words ran into, undefined when none. */
	hairpinBands: HairpinBand[] | undefined;
	hairpinsStacked: boolean;
	/* The above-stave ottava brackets its annotations ran into, undefined when none. */
	ottavaBands: HairpinBand[] | undefined;
	ottavasStacked: boolean;
	/* The above-stave slurs its words ran into, undefined when none. */
	slurBands: HairpinBand[] | undefined;
	slursStacked: boolean;
	/* Per lead note, how far each trill sign had to lift to clear spanned grace notes. */
	trillLifts: Map<Note, number> | undefined;
	trillsLifted: boolean;
}

/* The page extents and hit-index geometry a pass collected, in its scratch space. */
export interface DrawPassResult {
	pageTop: number;
	pageBottom: number;
	staveLines: Map<number, SystemExtent>;
	rawNotes: RawNote[];
	rawMeasures: RawMeasure[];
	rawChordDiagrams: RawChordDiagram[];
	rawMarkings: RawMarking[];
}

/* Where a system's draw began, for {@link DrawPass.rewind} to put the pass back to. */
export interface SystemMark {
	system: number;
	pageTop: number;
	pageBottom: number;
	systemTopY: number;
	systemContentBottom: number;
	currentSystem: number;
	geometry: GeometryMark;
	lyrics: number;
	dynamics: ReturnType<DirectionPlacer['mark']>;
	spanners: ReturnType<SpannerResolver['mark']>;
	list: PaintListMark;
	paint: PaintContextMark;
}

/*
 * Index of the last non-edge measure that gets a box in the full score, matching LayoutPlanner's
 * edge classification and multi-rest hiding so progressive renders never mistake the end of a
 * placed batch for the end of the score.
 */
function lastDrawnMeasureOf(
	measureCount: number,
	gaps: ReadonlyMap<number, Gap>,
	hidden: ReadonlySet<number>,
): number {
	let lastMusic = -1;
	for (let m = measureCount - 1; m >= 0; m--) {
		if (!gaps.has(m)) {
			lastMusic = m;
			break;
		}
	}
	// A score of nothing but gaps keeps them on the staves rather than outside them.
	const end = lastMusic >= 0 ? lastMusic : measureCount - 1;
	for (let m = end; m >= 0; m--) {
		if (!hidden.has(m)) {
			return m;
		}
	}
	return -1;
}
