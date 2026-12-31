import type { Note, Score } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import type { BarlineTranslator } from './barline-translator';
import type { ChordTranslator } from './chord-translator';
import type { Config } from './config';
import {
	LEDGER_HEADROOM,
	PAGE_MARGIN_BOTTOM,
	PAGE_MARGIN_TOP,
	PAGE_MARGIN_X,
} from './constants';
import {
	DrawPass,
	type DrawPassResult,
	type PreviousSystemSeed,
	type SystemExtent,
	type SystemMark,
} from './draw-pass';
import { FontFamilies } from './font-families';
import type { Gaps } from './gaps';
import type {
	NoteGlyph,
	RawChordDiagram,
	RawMarking,
	RawMeasure,
	RawNote,
} from './geometry-collector';
import { Ink } from './ink';
import type { LayoutPlan } from './layout-plan';
import type { PageFrame, ScoreLayout } from './layout-planner';
import { LoadedImages } from './loaded-images';
import { translateCurve, translateWedge } from './marking';
import { PagePlanner } from './page-planner';
import type { PageWalk } from './page-walk';
import { PaintContext } from './paint-context';
import { PaintList } from './paint-list';
import type { PaintOp } from './paint-op';
import type { PaintProbe } from './paint-probe';
import { RecordingCanvasContext } from './recording-canvas-context';
import type { DrawResult, Engraving, RawGeometry } from './score-drawer';
import type { ScoreReader } from './score-reader';
import { SignatureFold } from './signature-fold';
import type { SignatureTranslator } from './signature-translator';
import type { SpannerBuilder } from './spanner-builder';
import type { HairpinBand } from './spanner-resolver';
import type { SpillResolver } from './spill-resolver';
import type { StavePlan } from './stave-plan';
import type { TabVoiceTranslator } from './tab-voice-translator';
import type { VoiceTranslator } from './voice-translator';

/* The collaborators a draw builds its pass from: the ScoreDrawer's own. */
export interface SystemDrawDeps {
	config: Config;
	translator: VoiceTranslator;
	chords: ChordTranslator;
	tab: TabVoiceTranslator;
	signatures: SignatureTranslator;
	staves: StavePlan;
	barlines: BarlineTranslator;
	reader: ScoreReader;
	spanners: SpannerBuilder;
	gaps: Gaps;
	spillResolver: SpillResolver;
	images?: LoadedImages;
	/* Record per-system snapshots as each system settles, for live incremental splicing. */
	captureSystems?: boolean;
	/* Starting PaintList element ID so spliced incremental draws do not collide with kept ops. */
	initialElementId?: number;
}

/*
 * One draw of a laid-out score, a system at a time: drawNext() draws the next system and settles
 * it (see below), and result() crops what is settled so far into final score space, so a caller
 * can show the first systems before the rest are drawn. Drawing every system and taking the
 * result is the whole draw (ScoreDrawer.draw).
 *
 * Two clashes only show up once the music is drawn: a system's notes rising above its top stave
 * into the system before it, and a stave's notes spilling into the stave below it (the layout
 * planner's stave gaps are fixed, so dense/extreme parts collide). Each system is drawn once and
 * weighed on its own; one that needs more room is rewound and drawn again with the space
 * reserved, then placed for good. The systems above it never move, the ones below start where
 * it ends. A paged layout is settled the same way: a system that would cross its page's bottom
 * margin is drawn again pushed onto the next page.
 */
export class SystemDraw {
	private readonly layout: ScoreLayout;
	private readonly drawing: DrawPass;
	private readonly list: PaintList;
	private readonly topSlack = LEDGER_HEADROOM;
	private readonly walk: PageWalk | null;
	// Per system, how far right its page's margins put it (see PageFrame.evenShift).
	private readonly shifts = new Map<number, number>();
	private readonly topOverflow = new Map<number, number>();
	private readonly grewBy = new Map<number, number>();
	private readonly capturedSystems: SettledSystemSnapshot[] = [];
	private readonly systemStaveOffsets: Map<number, number[]>;
	// The document's own stave gaps per system, when the layout follows the document: each
	// system's planned floor (see SpillResolver.revise).
	private readonly plannedStaveOffsets: Map<number, number[]>;
	// The document's gaps a 'strict' layout keeps however far the music reaches.
	private readonly fixedGaps: Map<number, boolean[]> | undefined;
	private readonly lyricDrops = new Map<string, number>();
	private readonly harmonyOffsets = new Map<string, number>();
	private readonly voltaLifts = new Map<number, number>();
	private readonly hairpinBands = new Map<number, HairpinBand[]>();
	private readonly ottavaBands = new Map<number, HairpinBand[]>();
	private readonly slurBands = new Map<number, HairpinBand[]>();
	private readonly trillLifts = new Map<number, Map<Note, number>>();
	private readonly marks = new Map<number, SystemMark>();
	// Grows as systems are re-spaced; the crop reads it.
	private activeFloorHeight: number;
	// How many of `systems` are settled: drawn, weighed, and placed for good.
	private settled = 0;
	// The page the previously settled system landed on (for suppressing dividers on page breaks).
	private prevPage = -1;
	// Whether the system after the settled ones is already drawn (ahead, for the spanners that
	// wrap into it: see drawNext).
	private drawnAhead = false;
	// The header's ops, drawn once the first system is placed and kept apart from the systems'
	// so a system rewound after it leaves it be; they lead the engraving.
	private headerOps: PaintOp[] = [];
	// The page width the header was drawn at; a lazy plan may widen the page after it.
	private pageWidth: number;
	private finished: ReturnType<DrawPass['finish']> | null = null;
	// How many of the list's ops are the settled systems' (see settledOps).
	private settledOpCount = 0;
	// The pieces of the system advance() is part way through, if any.
	private pieces: Generator<void, number, void> | null = null;

	constructor(
		private readonly deps: SystemDrawDeps,
		probe: PaintProbe,
		private readonly score: Score,
		private readonly plan: LayoutPlan,
	) {
		const { config } = deps;
		const { layout } = plan;
		const { systemGap, floorHeight, measureCount } = layout;
		// The page height is only discovered while drawing (systems stack downward, deep ledger
		// lines extend further), so the pass draws into an oversized page and the result is
		// cropped to content afterwards. How many systems there will be is not known either when
		// the plan is made a system at a time, so the page is sized for a system per measure.
		const systemCount = measureCount;
		const perSystem = floorHeight - layout.top + systemGap + LEDGER_HEADROOM;
		// A system can still grow when its staves are re-spaced or a paged layout pushes it onto
		// the next page, neither known before it is drawn, so the scratch page is sized for systems
		// twice as tall and, when paged, a page of push apiece. The final crop trims it back.
		const tallestPage = Math.max(
			layout.page?.height ?? 0,
			...(layout.documentSystems ?? []).map((s) => s.page?.height ?? 0),
		);
		const pageHeight =
			layout.top +
			this.topSlack +
			systemCount * 2 * perSystem +
			(layout.page ? systemCount * tallestPage : 0);
		this.activeFloorHeight = floorHeight;
		// The layout's map, seeded with the document's own stave gaps when the layout follows
		// the document, which this draw fills in as systems are re-spaced; the planned copy is
		// each such system's floor.
		this.plannedStaveOffsets = new Map(layout.systemStaveOffsets);
		this.systemStaveOffsets = layout.systemStaveOffsets;
		this.fixedGaps = layout.documentSystems
			? new Map(
					layout.documentSystems.map((system, s) => [s, system.fixedGaps]),
				)
			: undefined;

		// Recorded, not drawn: a canvas the size of a long score goes blank past the browser's
		// per-side cap (and vexflow crops one at 32767px), so the ops are kept and the stage replays
		// them into tiles. Recording needs no final height up front, which a canvas did.
		this.list = new PaintList(deps.initialElementId ?? 0);
		const paint = new PaintContext(this.list, probe, null);
		// Groups go to the list too, so mask replays can separate elements.
		const context = new RecordingCanvasContext(paint, this.list);

		// Part labels and words use the text font, and the few glyphs vexml types itself out of
		// SMuFL codepoints rather than getting from a vexflow element (dynamics markings today)
		// the music font: the same family lists the font loader puts on the container, taken from
		// config so a draw with no DOM engraves alike.
		const families = new FontFamilies(config.fonts);

		// The layout the systems draw with, live: the staves re-spaced where a system needed it,
		// and the boxes of each system as the plan places it.
		this.layout = layout;
		this.pageWidth = layout.width;
		this.drawing = new DrawPass({
			translator: deps.translator,
			chords: deps.chords,
			tab: deps.tab,
			signatures: deps.signatures,
			staves: deps.staves,
			barlines: deps.barlines,
			reader: deps.reader,
			spanners: deps.spanners,
			config,
			configuredGaps: deps.gaps,
			context,
			score,
			layout: this.layout,
			labelFont: families.textStack,
			notationFont: families.notationStack,
			topSlack: this.topSlack,
			scratchHeight: pageHeight,
			topOverflow: this.topOverflow,
			list: this.list,
			paint,
			lyricDrops: this.lyricDrops,
			harmonyOffsets: this.harmonyOffsets,
			voltaLifts: this.voltaLifts,
			hairpinBands: this.hairpinBands,
			ottavaBands: this.ottavaBands,
			slurBands: this.slurBands,
			trillLifts: this.trillLifts,
			images: deps.images ?? LoadedImages.EMPTY,
		});
		const { page } = layout;
		this.walk = page
			? new PagePlanner(page.height, page.marginTop, page.marginBottom).walk()
			: null;
	}

	done(): boolean {
		return this.plan.isComplete() && this.settled >= this.plan.placedSystems();
	}

	systemOfMeasure(m: number): number {
		return this.drawing.systemOfMeasure(m);
	}

	/*
	 * Draw and settle the next system; returns it, or null once every system is. A slur or
	 * hairpin wrapping off the end of a system is drawn and measured with the next one, so
	 * when one does, the next is drawn ahead before this one is weighed. A system that needs
	 * room is drawn again, and the one drawn ahead with it, once this one is placed. Finishes a
	 * system advance() began.
	 */
	drawNext(): number | null {
		while (!this.done()) {
			const system = this.advance();
			if (system !== null) {
				return system;
			}
		}
		return null;
	}

	/*
	 * Do the next piece of drawNext's work: the plan placing the system's pair, one system's
	 * draw, a redraw, or the settling. Returns the system once the piece settles it, else null.
	 * A caller with a budget stops between pieces, each a fraction of a system's draw, so the
	 * pause is mid-system; what is settled (result, bottomOf) holds still until it settles.
	 */
	advance(): number | null {
		if (this.done()) {
			return null;
		}
		this.pieces ??= this.settleNext();
		const piece = this.pieces.next();
		if (!piece.done) {
			return null;
		}
		this.pieces = null;
		return piece.value;
	}

	/* The bottom of `system`'s content in final score space, once it is settled. */
	bottomOf(system: number): number {
		const isLast =
			this.plan.isComplete() && system === this.plan.placedSystems() - 1;
		return this.drawing.extentOf(system, isLast).bottom - this.cropTop();
	}

	/*
	 * What is settled so far, in final score space: the hit-index geometry (notehead/fret/measure
	 * boxes) of the settled systems, the engraving of their ops, the sticky fold when a panoramic
	 * layout asks for one, and the pages once a paged draw is done. The height is the layout's
	 * planned height for the whole score, grown where a system needed room, so it holds still as
	 * the rest arrives.
	 */
	result(): DrawResult {
		const { layout: layoutConfig } = this.deps.config;
		const pass = this.done() ? this.finish() : this.collected();
		const ops = [...this.headerOps, ...this.settledOps()];
		const { page } = this.layout;
		if (this.walk && page && this.done()) {
			const { cropTop, pageHeights } = this.walk.result();
			return this.paged(
				ops,
				pass,
				page,
				cropTop,
				pageHeights,
				this.walk.pageNumbers(),
			);
		}
		const { pageTop, pageBottom } = pass;
		const { width } = this.layout;

		// Crop to the lowest thing actually drawn so deep ledger lines in the bottom
		// system aren't clipped and there's no trailing whitespace.
		let cropTop = this.cropTop();
		let cssHeight =
			Math.max(
				this.activeFloorHeight + this.topSlack,
				pageBottom + PAGE_MARGIN_BOTTOM,
			) - cropTop;
		let scale = layoutConfig.type === 'panoramic' ? layoutConfig.scale : 1;
		// A fitHeight strip crops the margins off instead: the staves' middle at its middle, and
		// half its height whatever ink reaches furthest from there, so nothing drawn is cut.
		const lines = pass.staveLines.get(0);
		if (
			layoutConfig.type === 'panoramic' &&
			layoutConfig.fitHeight !== null &&
			lines &&
			pageTop !== Infinity
		) {
			const middle = (lines.top + lines.bottom) / 2;
			const half = Math.max(
				middle - Math.min(pageTop, lines.top),
				Math.max(pageBottom, lines.bottom) - middle,
			);
			cropTop = middle - half;
			cssHeight = 2 * half;
			scale = layoutConfig.fitHeight / cssHeight;
		}
		const engraving: Engraving = {
			ops,
			width,
			height: cssHeight,
			origin: { x: 0, y: -cropTop },
			scale,
		};
		const geometry = this.toScore(
			pass,
			new Rect(0, 0, width, cssHeight),
			0,
			cropTop,
		);
		const sticky =
			layoutConfig.type === 'panoramic' && layoutConfig.stickySignatures;
		if (!sticky) {
			return { geometry, engraving, fold: null, pages: [] };
		}
		// The first system's staves, where the draw pass put them (its top is layout.top +
		// topSlack), shifted by the same crop as everything else.
		const offsets =
			this.layout.systemStaveOffsets?.get(0) ?? this.layout.staveOffsets;
		const fold = new SignatureFold(
			this.deps.signatures,
			this.deps.reader,
			this.deps.staves,
			this.score,
			{
				boxes: this.layout.boxes,
				rowYs: offsets.map(
					(offset) => this.layout.top + this.topSlack + offset - cropTop,
				),
				totalStaves: this.layout.totalStaves,
				height: cssHeight,
				notationColor: Ink.NOTATION,
				textColor: Ink.TEXT,
			},
		);
		return { geometry, engraving, fold, pages: [] };
	}

	// drawNext's work for the next system, a piece per step (see advance).
	private *settleNext(): Generator<void, number, void> {
		// The plan places this system and the next, which the pass reads the barline between
		// them from and this draw draws ahead.
		const system = this.settled;
		this.plan.placeThrough(system + 1);
		yield;
		const next =
			system + 1 < this.plan.placedSystems() ? system + 1 : undefined;
		if (!this.drawnAhead) {
			this.draw(system);
			yield;
		}
		// The next system is drawn ahead only for the spanners it draws back onto this one. With
		// none, this one is weighed now, and one that needs room is redrawn before the next is
		// drawn at all, rather than drawn ahead only to be rewound with it.
		const early = this.drawing.reachesPast(system)
			? undefined
			: this.weigh(system);
		const drawAhead = next !== undefined && !early?.revision.needed;
		this.drawnAhead = drawAhead;
		if (drawAhead) {
			this.draw(next);
			yield;
		}
		const seen = drawAhead || !early ? this.weigh(system) : early;
		if (seen.revision.needed) {
			this.reserve(system, seen);
			this.redraw(system, drawAhead && next !== undefined ? next : system);
			this.drawnAhead = false;
			yield;
			// Only a redraw that itself shifted marks on a stave (dropped lyrics, lifted
			// voltas/trills, stacked hairpins/ottavas/slurs) can push dependent marks further
			// into the gap than pass one measured. A pure re-space redraw must not re-weigh,
			// or cross-stave elements that grow with the gap (beams, arpeggios) chase it wider.
			const shiftedMarks =
				seen.seen.lyricsShifted ||
				seen.seen.voltasLifted ||
				seen.seen.hairpinsStacked ||
				seen.seen.ottavasStacked ||
				seen.seen.slursStacked ||
				seen.seen.trillsLifted;
			if (shiftedMarks) {
				const followAhead =
					next !== undefined && this.drawing.reachesPast(system);
				if (followAhead) {
					this.draw(next);
					this.drawnAhead = true;
					yield;
				}
				const after = this.weigh(system);
				const usedOffsets =
					this.systemStaveOffsets.get(system) ??
					this.plannedStaveOffsets?.get(system) ??
					this.layout.staveOffsets;
				const nextOffsets = after.revision.systemStaveOffsets.get(system);
				const offsetsGrew = nextOffsets?.some(
					(offset, i) =>
						i > 0 &&
						offset - (nextOffsets[i - 1] ?? 0) >
							(usedOffsets[i] ?? 0) - (usedOffsets[i - 1] ?? 0),
				);
				const overflowGrew =
					this.plan.placedSystems() > 1 &&
					after.seen.overflow > (this.topOverflow.get(system) ?? 0);
				if (offsetsGrew || overflowGrew) {
					this.reserve(system, after);
					this.redraw(
						system,
						followAhead && next !== undefined ? next : system,
					);
					this.drawnAhead = false;
					yield;
				} else if (followAhead && next !== undefined) {
					const mark = this.marks.get(next);
					if (mark) {
						this.drawing.rewind(mark, next);
					}
					this.drawnAhead = false;
				}
			}
		}
		// Fit onto its page: one that would cross a page's bottom margin is pushed to the next
		// page by widening the gap above it. The push changes no system's own drawing, only
		// where it sits. Following the document, it fits by its staff lines and opens a page
		// where it says.
		const lines = this.drawing.linesOf(system);
		const document = this.layout.documentSystems?.[system];
		const push = this.walk?.place(
			this.drawing.extentOf(system, next === undefined),
			lines && document ? { lines, system: document } : undefined,
		);
		const page = this.walk?.placedPage() ?? 0;
		const opensNewPage =
			system > 0 && this.walk !== undefined && page !== this.prevPage;
		if (opensNewPage) {
			this.drawing.markPageBreak(system);
		}
		// An even page's systems sit where its own margins put them.
		const shift =
			this.walk && page % 2 === 1 ? (this.layout.page?.evenShift ?? 0) : 0;
		const shifted = shift !== (this.shifts.get(system) ?? 0);
		if (shifted) {
			this.shifts.set(system, shift);
			this.drawing.shiftSystem(system, shift);
		}
		if (push || shifted || opensNewPage) {
			this.topOverflow.set(
				system,
				(this.topOverflow.get(system) ?? 0) + (push ?? 0),
			);
			this.redraw(
				system,
				this.drawnAhead && next !== undefined ? next : system,
			);
			this.drawnAhead = false;
			yield;
		}
		this.prevPage = page;
		this.settled++;
		if (this.settled === 1) {
			this.drawHeader();
		} else if (this.layout.width !== this.pageWidth) {
			// A later system was wider than the page: the header is drawn again across the
			// widened page. Earlier systems keep their draw (see SKILL.md, Progressive rendering).
			this.drawing.widenPage(this.layout.width);
			this.drawHeader();
		}
		const ahead = this.drawnAhead ? this.marks.get(this.settled) : undefined;
		this.settledOpCount = ahead ? ahead.list.ops : this.list.ops.length;
		if (this.deps.captureSystems) {
			this.capturedSystems.push(this.buildSnapshot(system, ahead));
		}
		return system;
	}

	/* Per-system snapshots captured by a completed full draw (requires captureSystems: true). */
	captured(): CapturedScoreDraw {
		const pass = this.finish();
		const footerOps = this.list.ops.slice(this.settledOpCount);
		return {
			systems: this.capturedSystems,
			headerOps: this.headerOps,
			headerTop: this.drawing.headerTopOf(),
			footerOps,
			footerBottom: footerOps.length > 0 ? pass.pageBottom : null,
			topSlack: this.topSlack,
			nextElementId: this.list.elementCount,
		};
	}

	/* Draw and settle a single system in isolation, seeded with the preceding system's boundary. */
	drawSingleSystem(
		system: number,
		seed?: PreviousSystemSeed,
	): SingleSystemDrawResult {
		if (seed) {
			this.drawing.seedPreviousSystem(seed);
		}
		this.draw(system);
		let hasBoundarySpan = this.drawing.hasBoundarySpan(system);
		if (!hasBoundarySpan) {
			const seen = this.weigh(system);
			if (seen.revision.needed) {
				this.reserve(system, seen);
				this.redraw(system, system);
				hasBoundarySpan = this.drawing.hasBoundarySpan(system);
			}
		}
		const snapshot = this.buildSnapshot(system, undefined);
		if (system === 0) {
			this.drawHeader();
		}
		return {
			snapshot,
			headerOps: system === 0 ? this.headerOps : null,
			headerTop: system === 0 ? this.drawing.headerTopOf() : null,
			nextElementId: this.list.elementCount,
			hasBoundarySpan,
		};
	}

	private buildSnapshot(
		system: number,
		ahead: SystemMark | undefined,
	): SettledSystemSnapshot {
		const startMark = this.marks.get(system);
		const startOps = startMark?.list.ops ?? 0;
		const endOps = ahead ? ahead.list.ops : this.list.ops.length;
		const startGeom = startMark?.geometry ?? {
			notes: 0,
			measures: 0,
			chordDiagrams: 0,
			markings: 0,
		};
		const endGeom = ahead ? ahead.geometry : this.drawing.geometryMark();
		const endDynamics = ahead ? ahead.dynamics : this.drawing.directionMark();
		const slice = this.drawing.geometrySlice(startGeom, endGeom, system);
		const meta = this.drawing.systemMeta(system);
		return {
			system,
			measures: meta.measures,
			topY: meta.topY,
			bottomY: meta.bottomY,
			staveLines: meta.staveLines,
			staveEdges: meta.staveEdges,
			inkTop: meta.inkTop,
			topOverflow: this.topOverflow.get(system) ?? 0,
			grewBy: this.grewBy.get(system) ?? 0,
			pageTop: meta.pageTop,
			pageBottom: meta.pageBottom,
			ops: this.list.ops.slice(startOps, endOps),
			rawNotes: slice.rawNotes,
			rawMeasures: slice.rawMeasures,
			rawChordDiagrams: slice.rawChordDiagrams,
			rawMarkings: slice.rawMarkings,
			reachesPast: this.drawing.reachesPast(system),
			hasOpenLyricsAfter: meta.hasOpenLyricsAfter,
			hasOpenLyricsEntering: meta.hasOpenLyricsEntering,
			hasOpenFiguredBassAfter: endDynamics.figuredBassExtends.size > 0,
			hasSystemDividers: meta.hasSystemDividers,
			dynamicsAfter: endDynamics.dynamics,
		};
	}

	private draw(system: number): void {
		if (!this.plannedStaveOffsets.has(system)) {
			const planned = this.layout.systemStaveOffsets.get(system);
			if (planned) {
				this.plannedStaveOffsets.set(system, planned);
			}
		}
		this.marks.set(system, this.drawing.mark(system));
		this.drawing.drawSystem(system);
	}

	private redraw(system: number, through: number): void {
		const mark = this.marks.get(system);
		if (mark) {
			this.drawing.rewind(mark, through);
		}
		this.drawing.drawSystem(system);
	}

	// Weigh `system` as drawn: what its redraw would be given, and whether it needs one.
	private weigh(system: number) {
		const seen = this.drawing.observe(system);
		const revision = this.deps.spillResolver.revise(
			this.layout.staveOffsets,
			{
				observedStaveSpill: new Map(
					seen.staveSpill ? [[system, seen.staveSpill]] : [],
				),
				observedOverflow: new Map([[system, seen.overflow]]),
				lyricsStepped: seen.lyricsStepped,
				harmoniesStepped: seen.harmoniesStepped,
				voltasLifted: seen.voltasLifted,
				hairpinsStacked: seen.hairpinsStacked,
				ottavasStacked: seen.ottavasStacked,
				slursStacked: seen.slursStacked,
				trillsLifted: seen.trillsLifted,
			},
			// Only whether a system has one above it matters: the next is placed by now.
			this.plan.placedSystems(),
			this.plannedStaveOffsets,
			this.fixedGaps,
		);
		return { seen, revision };
	}

	// Reserve what `system` was seen to need, for its redraw.
	private reserve(
		system: number,
		{ seen, revision }: ReturnType<SystemDraw['weigh']>,
	): void {
		const offsets = revision.systemStaveOffsets.get(system);
		if (offsets) {
			const previous = this.systemStaveOffsets.get(system);
			this.systemStaveOffsets.set(
				system,
				previous ? mergeStaveOffsets(previous, offsets) : offsets,
			);
		}
		const planned =
			this.plannedStaveOffsets?.get(system) ?? this.layout.staveOffsets;
		const mergedOffsets = this.systemStaveOffsets.get(system);
		const grewBy = Math.max(
			this.grewBy.get(system) ?? 0,
			revision.grewBy,
			mergedOffsets ? (mergedOffsets.at(-1) ?? 0) - (planned.at(-1) ?? 0) : 0,
		);
		this.activeFloorHeight = Math.max(
			this.activeFloorHeight,
			this.layout.floorHeight + grewBy,
		);
		this.grewBy.set(system, grewBy);
		this.topOverflow.set(
			system,
			Math.max(this.topOverflow.get(system) ?? 0, seen.overflow),
		);
		for (const [key, drop] of seen.lyricDrops) {
			this.lyricDrops.set(
				key,
				Math.max(this.lyricDrops.get(key) ?? -Infinity, drop),
			);
		}
		for (const [key, offset] of seen.harmonyOffsets) {
			this.harmonyOffsets.set(
				key,
				Math.max(this.harmonyOffsets.get(key) ?? -Infinity, offset),
			);
		}
		if (seen.voltaLift !== undefined) {
			this.voltaLifts.set(
				system,
				Math.max(this.voltaLifts.get(system) ?? -Infinity, seen.voltaLift),
			);
		}
		if (seen.hairpinBands) {
			this.hairpinBands.set(
				system,
				mergeBands(this.hairpinBands.get(system), seen.hairpinBands),
			);
		}
		if (seen.ottavaBands) {
			this.ottavaBands.set(
				system,
				mergeBands(this.ottavaBands.get(system), seen.ottavaBands),
			);
		}
		if (seen.slurBands) {
			this.slurBands.set(
				system,
				mergeBands(this.slurBands.get(system), seen.slurBands),
			);
		}
		if (seen.trillLifts) {
			const previous = this.trillLifts.get(system);
			const merged = new Map(previous);
			for (const [note, lift] of seen.trillLifts) {
				merged.set(note, Math.max(merged.get(note) ?? -Infinity, lift));
			}
			this.trillLifts.set(system, merged);
		}
	}

	// The header hangs off the first system once it is placed. Its ops come out of the list so
	// the mark of the system drawn ahead still counts the ops before that system, and the mark
	// learns the page top the header lowered, which its rewind would otherwise put back.
	private drawHeader(): void {
		this.pageWidth = this.layout.width;
		const at = this.list.ops.length;
		const pageOriginY =
			this.walk && this.layout.documentSystems?.[0]?.topSystemDistance != null
				? this.walk.result().cropTop
				: undefined;
		this.drawing.drawHeader(pageOriginY);
		this.headerOps = this.list.ops.splice(at);
		const { pageTop } = this.drawing.collected();
		for (const mark of this.marks.values()) {
			mark.pageTop = Math.min(mark.pageTop, pageTop);
		}
	}

	// The ops of the settled systems: everything before the system drawn ahead or part way
	// drawn, whose draw may yet be rewound. Once done, every op, the footer finish() drew
	// after the last system among them.
	private settledOps(): PaintOp[] {
		return this.done()
			? this.list.ops
			: this.list.ops.slice(0, this.settledOpCount);
	}

	private finish(): ReturnType<DrawPass['finish']> {
		this.finished ??= this.drawing.finish();
		return this.finished;
	}

	// The collected geometry, less the systems drawn ahead or part way drawn.
	private collected(): DrawPassResult {
		const pass = this.drawing.collected();
		if (!this.drawnAhead && !this.pieces) {
			return pass;
		}
		const settled = (system: number) => system < this.settled;
		return {
			...pass,
			rawNotes: pass.rawNotes.filter((n) =>
				settled(this.systemOfMeasure(n.measureIndex)),
			),
			rawMeasures: pass.rawMeasures.filter((m) => settled(m.systemIndex)),
			rawChordDiagrams: pass.rawChordDiagrams.filter((d) =>
				settled(this.systemOfMeasure(d.measureIndex)),
			),
			rawMarkings: pass.rawMarkings.filter((mk) =>
				settled(this.systemOfMeasure(mk.measureIndex)),
			),
		};
	}

	// Crop the top slack back out: keep PAGE_MARGIN_TOP above the highest content, but never
	// crop past the slack (so a normal score keeps its usual top margin; this is then a pure
	// shift-and-crop, leaving its output unchanged). Only scores whose first system rises into
	// the slack show extra headroom. Final once the first system and the header are placed.
	private cropTop(): number {
		const { pageTop } = this.drawing.collected();
		return pageTop === Infinity
			? this.topSlack
			: Math.max(0, Math.min(this.topSlack, pageTop - PAGE_MARGIN_TOP));
	}

	// The geometry was collected in the uncropped page; translate every box into final score
	// space. These are CSS px, like getAbsoluteX/getYs.
	private toScore(
		pass: DrawPassResult,
		bounds: Rect,
		dx: number,
		cropTop: number,
	): RawGeometry {
		// A system a page's margins shifted sits that much further right.
		const shiftOf = (system: number) => this.shifts.get(system) ?? 0;
		const toScore = (r: Rect, system: number) =>
			r.translate(dx + shiftOf(system), -cropTop);
		const toScoreGlyph = (g: NoteGlyph, system: number) => ({
			...g,
			x: g.x + dx + shiftOf(system),
			y: g.y - cropTop,
		});
		return {
			bounds,
			notes: pass.rawNotes.map((n) => {
				const system = this.systemOfMeasure(n.measureIndex);
				const accidental = n.accidental;
				return {
					...n,
					rect: toScore(n.rect, system),
					ink: toScore(n.ink, system),
					glyph: n.glyph && toScoreGlyph(n.glyph, system),
					accidental: accidental && {
						glyph: toScoreGlyph(accidental.glyph, system),
						rect: toScore(accidental.rect, system),
					},
				};
			}),
			measures: pass.rawMeasures.map((mm) => {
				const dxOf = dx + shiftOf(mm.systemIndex);
				return {
					...mm,
					rect: toScore(mm.rect, mm.systemIndex),
					staves: mm.staves.map((s) => ({
						...s,
						lines: s.lines.map((y) => y - cropTop),
						left: s.left + dxOf,
						right: s.right + dxOf,
						noteStartX: s.noteStartX + dxOf,
						keyAccidentals: s.keyAccidentals.map((a) => ({
							...a,
							x: a.x + dxOf,
							y: a.y - cropTop,
						})),
					})),
					barlines: mm.barlines.map((barline) => ({
						...barline,
						rect: toScore(barline.rect, mm.systemIndex),
					})),
					...(mm.gapCard
						? {
								gapCard: {
									...mm.gapCard,
									rect: toScore(mm.gapCard.rect, mm.systemIndex),
								},
							}
						: {}),
				};
			}),
			chordDiagrams: pass.rawChordDiagrams.map((d) => ({
				...d,
				rect: toScore(d.rect, this.systemOfMeasure(d.measureIndex)),
			})),
			markings: pass.rawMarkings.map((mk) => {
				const system = this.systemOfMeasure(mk.measureIndex);
				const dxOf = dx + shiftOf(system);
				return {
					...mk,
					rect: toScore(mk.rect, system),
					curve: mk.curve ? translateCurve(mk.curve, dxOf, -cropTop) : null,
					wedge: mk.wedge ? translateWedge(mk.wedge, dxOf, -cropTop) : null,
					glyph: mk.glyph ? toScoreGlyph(mk.glyph, system) : null,
				};
			}),
		};
	}

	/*
	 * The paged result: score space is the pages stacked edge to edge, each page wide. The
	 * drawing shifts right so its staves sit between the side margins (see PageFrame.offsetX),
	 * and up by the plan's crop so the first system starts at the top margin.
	 */
	private paged(
		ops: readonly PaintOp[],
		pass: DrawPassResult,
		page: PageFrame,
		cropTop: number,
		pageHeights: readonly number[],
		pageNumbers: readonly (string | null)[],
	): DrawResult {
		const { width: pageWidth, offsetX: dx } = page;
		const height = pageHeights.reduce((sum, h) => sum + h, 0);
		const pages = pageHeights.map((pageHeight, index) => {
			const top = pageHeights.slice(0, index).reduce((sum, h) => sum + h, 0);
			return new Rect(0, top, pageWidth, pageHeight);
		});
		const at = this.list.ops.length;
		pages.forEach((rect, index) => {
			const label = pageNumbers[index];
			if (!label) {
				return;
			}
			const isOdd = index % 2 === 0;
			const scoreX = isOdd
				? pageWidth - (page.marginRight ?? PAGE_MARGIN_X)
				: (page.marginLeft ?? PAGE_MARGIN_X) + page.evenShift;
			const scoreY =
				rect.y +
				Math.max(18, Math.min(page.marginTop - 8, page.marginTop * 0.6));
			this.drawing.drawPageNumber(
				label,
				scoreX - dx,
				scoreY + cropTop,
				isOdd ? 'right' : 'left',
			);
		});
		const pageNumberOps = this.list.ops.splice(at);
		return {
			geometry: this.toScore(
				pass,
				new Rect(0, 0, pageWidth, height),
				dx,
				cropTop,
			),
			engraving: {
				ops: pageNumberOps.length > 0 ? [...ops, ...pageNumberOps] : ops,
				width: pageWidth,
				height,
				origin: { x: dx, y: -cropTop },
				scale: 1,
			},
			fold: null,
			pages,
			pageNumbers: [...pageNumbers],
		};
	}
}

/* One settled system's ops, scratch-space geometry, and boundary state for incremental splicing. */
export interface SettledSystemSnapshot {
	readonly system: number;
	readonly measures: readonly number[];
	readonly topY: number;
	readonly bottomY: number;
	readonly staveLines: SystemExtent | undefined;
	readonly staveEdges:
		| { readonly left: number; readonly right: number }
		| undefined;
	readonly inkTop: number | undefined;
	readonly topOverflow: number;
	readonly grewBy: number;
	readonly pageTop: number;
	readonly pageBottom: number;
	readonly ops: readonly PaintOp[];
	readonly rawNotes: readonly RawNote[];
	readonly rawMeasures: readonly RawMeasure[];
	readonly rawChordDiagrams: readonly RawChordDiagram[];
	readonly rawMarkings: readonly RawMarking[];
	readonly reachesPast: boolean;
	readonly hasOpenLyricsAfter: boolean;
	readonly hasOpenLyricsEntering: boolean;
	readonly hasOpenFiguredBassAfter: boolean;
	readonly hasSystemDividers: boolean;
	readonly dynamicsAfter: ReadonlyMap<
		string,
		{ text: string; measure: number }
	>;
}

/* Per-system draw output captured across a full standard draw, for subsequent live edits. */
export interface CapturedScoreDraw {
	readonly systems: readonly SettledSystemSnapshot[];
	readonly headerOps: readonly PaintOp[];
	readonly headerTop: number | null;
	readonly footerOps: readonly PaintOp[];
	readonly footerBottom: number | null;
	readonly topSlack: number;
	readonly nextElementId: number;
}

/* Output of drawing a single dirty system in isolation during an incremental live edit. */
export interface SingleSystemDrawResult {
	readonly snapshot: SettledSystemSnapshot;
	readonly headerOps: readonly PaintOp[] | null;
	readonly headerTop: number | null;
	readonly nextElementId: number;
	readonly hasBoundarySpan: boolean;
}

/* Keep the wider inter-stave gap at every row so a second spill re-weigh never shrinks
 * space reserved on the first pass (for example, for a spanner that wrapped onto the next system). */
function mergeStaveOffsets(
	previous: readonly number[],
	next: readonly number[],
): number[] {
	const count = Math.max(previous.length, next.length);
	if (count === 0) {
		return [];
	}
	const merged = [previous[0] ?? next[0] ?? 0];
	for (let i = 1; i < count; i++) {
		const prevGap = (previous[i] ?? 0) - (previous[i - 1] ?? 0);
		const nextGap = (next[i] ?? 0) - (next[i - 1] ?? 0);
		merged.push((merged.at(-1) ?? 0) + Math.max(prevGap, nextGap));
	}
	return merged;
}

/* Retain bands reserved on an earlier pass when a second re-weigh only reports the
 * remaining collisions, so already-cleared slurs/hairpins/ottavas are not dropped. */
function mergeBands(
	previous: readonly HairpinBand[] | undefined,
	next: readonly HairpinBand[],
): HairpinBand[] {
	if (!previous || previous.length === 0) {
		return [...next];
	}
	const merged = [...previous];
	for (const band of next) {
		const duplicate = merged.some(
			(existing) =>
				existing.row === band.row && existing.rect.isEqual(band.rect),
		);
		if (!duplicate) {
			merged.push(band);
		}
	}
	return merged;
}
