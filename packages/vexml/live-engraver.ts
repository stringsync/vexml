import {
	MElement,
	type MHistoryChange,
	type MNode,
	MText,
	type Score,
} from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import type { Config } from './config';
import {
	PAGE_MARGIN_BOTTOM,
	PAGE_MARGIN_TOP,
	STAVE_CLEARANCE,
} from './constants';
import type { Gaps } from './gaps';
import { scoreInfersAccidentals } from './inferred-accidentals';
import type {
	LayoutMeasureCache,
	LayoutPlanner,
	MeasureBox,
	NoteArea,
	ScoreLayout,
} from './layout-planner';
import { LoadedImages } from './loaded-images';
import type { PaintOp } from './paint-op';
import type { PaintProbe } from './paint-probe';
import { PaintTranslator } from './paint-translator';
import type { DrawResult, RawGeometry, ScoreDrawer } from './score-drawer';
import type { ScoreReader } from './score-reader';
import type { StavePlan } from './stave-plan';
import type { CapturedScoreDraw, SettledSystemSnapshot } from './system-draw';

/* Reusable layout and per-system draw state from a live engraving, for incremental updates. */
export interface LiveEngraveState {
	readonly partIds: readonly string[];
	readonly visibleStaves: readonly (readonly string[])[];
	readonly measureCount: number;
	readonly inferredAccidentals: boolean;
	readonly measuredAreas: ReadonlyMap<number, NoteArea>;
	readonly boundarySignatures: readonly string[];
	readonly layout: ScoreLayout;
	readonly captured: CapturedScoreDraw;
}

/* Output of a live engraving pass: the draw result, reusable state, deduplicated op chunks for
 * cache budgeting, and which system indices were actually engraved on this pass. */
export interface LiveDrawOutcome {
	readonly drawn: Omit<DrawResult, 'engraving'> & {
		engraving: DrawResult['engraving'] | null;
	};
	readonly state: LiveEngraveState | null;
	readonly opChunks: readonly (readonly PaintOp[])[];
	readonly drawnSystems: readonly number[];
}

/*
 * Drives full and incremental live engravings over a single editor-owned document. On a local
 * edit whose propagating measure attributes, system breaks, and cross-system boundaries hold
 * steady, it re-measures only the edited measures, draws only the affected systems, shifts
 * downstream systems vertically if height changed, and splices ops and geometry. Any structural,
 * break, or cross-system change falls back cleanly to a full engrave.
 */
export class LiveEngraver {
	private readonly translator = new PaintTranslator();

	constructor(
		private readonly config: Config,
		private readonly layoutPlanner: LayoutPlanner,
		private readonly scoreDrawer: ScoreDrawer,
		private readonly configuredGaps: Gaps,
		private readonly reader: ScoreReader,
		private readonly staves: StavePlan,
	) {}

	/* Engrave the whole score and capture per-system snapshots for subsequent live edits. */
	engraveFull(
		score: Score,
		probe: PaintProbe,
		images: LoadedImages = LoadedImages.EMPTY,
	): LiveDrawOutcome {
		const parts = score.parts;
		if (parts.length === 0) {
			return {
				drawn: {
					geometry: {
						bounds: new Rect(0, 0, 0, 0),
						notes: [],
						measures: [],
						chordDiagrams: [],
					},
					engraving: null,
					fold: null,
					pages: [],
				},
				state: null,
				opChunks: [],
				drawnSystems: [],
			};
		}
		if (this.config.layout.type !== 'standard') {
			const layout = this.layoutPlanner.plan(score, this.config, images);
			const drawn = this.scoreDrawer.draw(probe, score, layout, images);
			return {
				drawn,
				state: null,
				opChunks: [drawn.engraving.ops],
				drawnSystems: this.allSystemIndices(layout),
			};
		}
		const measureCache: LayoutMeasureCache = { collected: new Map() };
		const layout = this.layoutPlanner.plan(
			score,
			this.config,
			images,
			measureCache,
		);
		return this.finishFullStandard(
			score,
			probe,
			images,
			layout,
			measureCache.collected,
		);
	}

	/* Incrementally update from `previous` for `change`, falling back to full engrave whenever
	 * structure, propagating attributes, system breaks, or cross-system spans change. */
	engraveUpdate(
		score: Score,
		probe: PaintProbe,
		previous: LiveEngraveState,
		change: MHistoryChange,
		images: LoadedImages = LoadedImages.EMPTY,
	): LiveDrawOutcome {
		if (
			this.config.layout.type !== 'standard' ||
			change.wholeScore ||
			change.affectedMeasures.length === 0 ||
			!this.matchesStructure(score, previous)
		) {
			return this.engraveFull(score, probe, images);
		}

		const dirtyMeasures = new Set<number>();
		for (const affected of change.affectedMeasures) {
			const displayIndex = this.configuredGaps.displayIndex(
				affected.measureIndex,
			);
			if (displayIndex < 0 || displayIndex >= previous.measureCount) {
				return this.engraveFull(score, probe, images);
			}
			dirtyMeasures.add(displayIndex);
		}

		const firstMusic = this.firstMusicIndex(previous.measureCount);
		const boundarySignatures = [...previous.boundarySignatures];
		for (const m of dirtyMeasures) {
			const nextSig = this.measureBoundarySignature(score, m, firstMusic);
			if (nextSig !== previous.boundarySignatures[m]) {
				return this.engraveFull(score, probe, images);
			}
			boundarySignatures[m] = nextSig;
		}

		// Re-measure only dirty measures and re-run line breaking over cached + updated widths.
		const measureCache: LayoutMeasureCache = {
			reuse: previous.measuredAreas,
			dirty: dirtyMeasures,
			collected: new Map(),
		};
		const newLayout = this.layoutPlanner.plan(
			score,
			this.config,
			images,
			measureCache,
		);
		const dirtySystems = this.findDirtySystems(
			previous.layout,
			newLayout,
			dirtyMeasures,
		);
		if (!dirtySystems) {
			return this.finishFullStandard(
				score,
				probe,
				images,
				newLayout,
				measureCache.collected,
				boundarySignatures,
			);
		}

		const prevSystems = previous.captured.systems;
		const systemCount = prevSystems.length;
		// Expand to a following system that draws system dividers when its predecessor changes.
		for (const s of [...dirtySystems]) {
			if (s + 1 < systemCount && prevSystems[s + 1]?.hasSystemDividers) {
				dirtySystems.add(s + 1);
			}
		}

		if (dirtySystems.size === 0 || dirtySystems.size >= systemCount) {
			return this.finishFullStandard(
				score,
				probe,
				images,
				newLayout,
				measureCache.collected,
				boundarySignatures,
			);
		}

		// Verify pre-edit cross-system seams around every dirty system are clean.
		for (const s of dirtySystems) {
			const prevBefore = prevSystems[s - 1];
			const prevSelf = prevSystems[s];
			if (
				prevBefore?.reachesPast ||
				prevSelf?.reachesPast ||
				prevBefore?.hasOpenLyricsAfter ||
				prevSelf?.hasOpenLyricsAfter ||
				prevSelf?.hasOpenLyricsEntering ||
				prevBefore?.hasOpenFiguredBassAfter ||
				prevSelf?.hasOpenFiguredBassAfter
			) {
				return this.finishFullStandard(
					score,
					probe,
					images,
					newLayout,
					measureCache.collected,
					boundarySignatures,
				);
			}
		}

		const spliced = this.spliceSystems(
			score,
			probe,
			images,
			newLayout,
			previous,
			dirtySystems,
		);
		if (!spliced) {
			return this.finishFullStandard(
				score,
				probe,
				images,
				newLayout,
				measureCache.collected,
				boundarySignatures,
			);
		}

		const drawn = this.assembleStandardDraw(newLayout, spliced.captured);
		return {
			drawn,
			state: {
				partIds: previous.partIds,
				visibleStaves: previous.visibleStaves,
				measureCount: previous.measureCount,
				inferredAccidentals: previous.inferredAccidentals,
				measuredAreas: measureCache.collected,
				boundarySignatures,
				layout: newLayout,
				captured: spliced.captured,
			},
			opChunks: this.opChunksOf(spliced.captured),
			drawnSystems: spliced.drawnSystems,
		};
	}

	private finishFullStandard(
		score: Score,
		probe: PaintProbe,
		images: LoadedImages,
		layout: ScoreLayout,
		measuredAreas: ReadonlyMap<number, NoteArea>,
		existingBoundaries?: readonly string[],
	): LiveDrawOutcome {
		const { result, captured } = this.scoreDrawer.drawCaptured(
			probe,
			score,
			layout,
			images,
		);
		const parts = score.parts;
		const firstMusic = this.firstMusicIndex(layout.measureCount);
		const boundarySignatures =
			existingBoundaries ??
			Array.from({ length: layout.measureCount }, (_, m) =>
				this.measureBoundarySignature(score, m, firstMusic),
			);
		const state: LiveEngraveState = {
			partIds: parts.map((part) => part.id),
			visibleStaves: parts.map((part) => [...this.staves.visibleNumbers(part)]),
			measureCount: layout.measureCount,
			inferredAccidentals: scoreInfersAccidentals(score),
			measuredAreas,
			boundarySignatures,
			layout,
			captured,
		};
		return {
			drawn: result,
			state,
			opChunks: this.opChunksOf(captured),
			drawnSystems: captured.systems.map((s) => s.system),
		};
	}

	private spliceSystems(
		score: Score,
		probe: PaintProbe,
		images: LoadedImages,
		newLayout: ScoreLayout,
		previous: LiveEngraveState,
		dirtySystems: ReadonlySet<number>,
	): { captured: CapturedScoreDraw; drawnSystems: number[] } | null {
		const prevCaptured = previous.captured;
		const prevSystems = prevCaptured.systems;
		const systemCount = prevSystems.length;
		const nextSystems: SettledSystemSnapshot[] = [];
		const drawnSystems: number[] = [];
		let headerOps = prevCaptured.headerOps;
		let headerTop = prevCaptured.headerTop;
		let nextElementId = prevCaptured.nextElementId;
		let prevSystem: SettledSystemSnapshot | undefined;

		for (let i = 0; i < systemCount; i++) {
			const oldSys = prevSystems[i];
			if (!oldSys) {
				return null;
			}
			if (dirtySystems.has(i)) {
				const systemLayout: ScoreLayout = {
					...newLayout,
					systemStaveOffsets: new Map(newLayout.systemStaveOffsets),
				};
				const single = this.scoreDrawer.drawSingleSystem(
					probe,
					score,
					systemLayout,
					i,
					{
						images,
						initialElementId: nextElementId,
						seed: prevSystem
							? {
									system: i - 1,
									bottomY: prevSystem.bottomY,
									staveLines: prevSystem.staveLines,
									staveEdges: prevSystem.staveEdges,
									dynamicsAfter: prevSystem.dynamicsAfter,
								}
							: undefined,
					},
				);
				nextElementId = single.nextElementId;
				const nextSys = single.snapshot;
				if (
					single.hasBoundarySpan ||
					nextSys.reachesPast ||
					nextSys.hasOpenLyricsAfter ||
					nextSys.hasOpenLyricsEntering ||
					nextSys.hasOpenFiguredBassAfter ||
					(i < systemCount - 1 &&
						!sameDynamics(nextSys.dynamicsAfter, oldSys.dynamicsAfter))
				) {
					return null;
				}
				if (i === 0) {
					headerOps = single.headerOps ?? [];
					headerTop = single.headerTop;
				}
				drawnSystems.push(i);
				nextSystems.push(nextSys);
				prevSystem = nextSys;
			} else {
				const dy = this.shiftForCleanSystem(i, oldSys, prevSystem, newLayout);
				const shifted = this.translateSystem(oldSys, dy);
				nextSystems.push(shifted);
				prevSystem = shifted;
			}
		}

		let footerOps = prevCaptured.footerOps;
		let footerBottom = prevCaptured.footerBottom;
		if (footerOps.length > 0 && footerBottom !== null) {
			const oldContentBottom = Math.max(
				0,
				...prevSystems.map((s) => s.pageBottom),
			);
			const newContentBottom = Math.max(
				0,
				...nextSystems.map((s) => s.pageBottom),
			);
			const footerDy = newContentBottom - oldContentBottom;
			if (footerDy !== 0) {
				footerOps = this.translator.translateOps(footerOps, footerDy);
				footerBottom += footerDy;
			}
		}

		return {
			drawnSystems,
			captured: {
				systems: nextSystems,
				headerOps,
				headerTop,
				footerOps,
				footerBottom,
				topSlack: prevCaptured.topSlack,
				nextElementId,
			},
		};
	}

	private shiftForCleanSystem(
		system: number,
		oldSys: SettledSystemSnapshot,
		prevSystem: SettledSystemSnapshot | undefined,
		layout: ScoreLayout,
	): number {
		if (system === 0 || !prevSystem) {
			return 0;
		}
		let expectedTopY =
			prevSystem.bottomY + layout.systemGap + oldSys.topOverflow;
		const docSys = layout.documentSystems?.[system];
		if (
			docSys?.systemDistance !== null &&
			docSys?.systemDistance !== undefined &&
			prevSystem.staveLines
		) {
			const placed =
				prevSystem.staveLines.bottom + docSys.systemDistance - docSys.lineTop;
			expectedTopY = docSys.strict
				? placed
				: Math.max(
						placed,
						prevSystem.bottomY + STAVE_CLEARANCE + oldSys.topOverflow,
					);
		}
		return expectedTopY - oldSys.topY;
	}

	private translateSystem(
		snapshot: SettledSystemSnapshot,
		dy: number,
	): SettledSystemSnapshot {
		if (dy === 0) {
			return snapshot;
		}
		return {
			...snapshot,
			topY: snapshot.topY + dy,
			bottomY: snapshot.bottomY + dy,
			staveLines: this.translator.translateExtent(snapshot.staveLines, dy),
			inkTop: snapshot.inkTop !== undefined ? snapshot.inkTop + dy : undefined,
			pageTop: snapshot.pageTop === Infinity ? Infinity : snapshot.pageTop + dy,
			pageBottom: snapshot.pageBottom + dy,
			ops: this.translator.translateOps(snapshot.ops, dy),
			rawNotes: this.translator.translateNotes(snapshot.rawNotes, dy),
			rawMeasures: this.translator.translateMeasures(snapshot.rawMeasures, dy),
			rawChordDiagrams: this.translator.translateChordDiagrams(
				snapshot.rawChordDiagrams,
				dy,
			),
			rawMarkings: this.translator.translateMarkings(snapshot.rawMarkings, dy),
		};
	}

	private assembleStandardDraw(
		layout: ScoreLayout,
		captured: CapturedScoreDraw,
	): DrawResult {
		const { topSlack } = captured;
		let pageTop = captured.headerTop ?? Infinity;
		let pageBottom = captured.footerBottom ?? 0;
		let activeFloorHeight = layout.floorHeight;
		for (const sys of captured.systems) {
			pageTop = Math.min(pageTop, sys.pageTop);
			pageBottom = Math.max(pageBottom, sys.pageBottom);
			activeFloorHeight = Math.max(
				activeFloorHeight,
				layout.floorHeight + sys.grewBy,
			);
		}
		const cropTop =
			pageTop === Infinity
				? topSlack
				: Math.max(0, Math.min(topSlack, pageTop - PAGE_MARGIN_TOP));
		const cssHeight =
			Math.max(activeFloorHeight + topSlack, pageBottom + PAGE_MARGIN_BOTTOM) -
			cropTop;

		const ops: PaintOp[] = [];
		for (const op of captured.headerOps) {
			ops.push(op);
		}
		for (const sys of captured.systems) {
			for (const op of sys.ops) {
				ops.push(op);
			}
		}
		for (const op of captured.footerOps) {
			ops.push(op);
		}

		const notes = captured.systems.flatMap((s) =>
			this.translator.translateNotes(s.rawNotes, -cropTop),
		);
		const measures = captured.systems.flatMap((s) =>
			this.translator.translateMeasures(s.rawMeasures, -cropTop),
		);
		const chordDiagrams = captured.systems.flatMap((s) =>
			this.translator.translateChordDiagrams(s.rawChordDiagrams, -cropTop),
		);
		const markings = captured.systems.flatMap((s) =>
			this.translator.translateMarkings(s.rawMarkings, -cropTop),
		);
		const geometry: RawGeometry = {
			bounds: new Rect(0, 0, layout.width, cssHeight),
			notes,
			measures,
			chordDiagrams,
			markings,
		};
		return {
			geometry,
			engraving: {
				ops,
				width: layout.width,
				height: cssHeight,
				origin: { x: 0, y: -cropTop },
				scale: 1,
			},
			fold: null,
			pages: [],
		};
	}

	private findDirtySystems(
		prevLayout: ScoreLayout,
		newLayout: ScoreLayout,
		dirtyMeasures: ReadonlySet<number>,
	): Set<number> | null {
		if (
			prevLayout.width !== newLayout.width ||
			prevLayout.top !== newLayout.top ||
			prevLayout.systemGap !== newLayout.systemGap ||
			prevLayout.totalStaves !== newLayout.totalStaves ||
			prevLayout.floorHeight !== newLayout.floorHeight ||
			prevLayout.page !== null ||
			newLayout.page !== null ||
			prevLayout.boxes.length !== newLayout.boxes.length ||
			(prevLayout.documentSystems?.length ?? 0) !==
				(newLayout.documentSystems?.length ?? 0)
		) {
			return null;
		}
		const dirty = new Set<number>();
		for (let m = 0; m < prevLayout.boxes.length; m++) {
			const prevBox = prevLayout.boxes[m];
			const newBox = newLayout.boxes[m];
			if ((prevBox === undefined) !== (newBox === undefined)) {
				return null;
			}
			if (!prevBox || !newBox) {
				if (dirtyMeasures.has(m)) {
					return null;
				}
				continue;
			}
			if (prevBox.systemIndex !== newBox.systemIndex) {
				return null;
			}
			if (dirtyMeasures.has(m) || !sameBox(prevBox, newBox)) {
				dirty.add(newBox.systemIndex);
			}
		}
		return dirty;
	}

	private matchesStructure(score: Score, previous: LiveEngraveState): boolean {
		const parts = score.parts;
		if (parts.length !== previous.partIds.length) {
			return false;
		}
		const measureCount = Math.max(
			1,
			...parts.map((part) => part.measures.length),
		);
		if (measureCount !== previous.measureCount) {
			return false;
		}
		if (scoreInfersAccidentals(score) !== previous.inferredAccidentals) {
			return false;
		}
		for (let i = 0; i < parts.length; i++) {
			const part = parts[i];
			if (!part || part.id !== previous.partIds[i]) {
				return false;
			}
			const staves = this.staves.visibleNumbers(part);
			const prevStaves = previous.visibleStaves[i];
			if (
				!prevStaves ||
				staves.length !== prevStaves.length ||
				staves.some((s, j) => s !== prevStaves[j])
			) {
				return false;
			}
		}
		return true;
	}

	private firstMusicIndex(measureCount: number): number {
		const gaps = this.configuredGaps.byMeasureIndex();
		for (let m = 0; m < measureCount; m++) {
			if (!gaps.has(m)) {
				return m;
			}
		}
		return 0;
	}

	private measureBoundarySignature(
		score: Score,
		m: number,
		firstMusic: number,
	): string {
		const pieces: string[] = [];
		for (const part of score.parts) {
			const measure = part.measures[m];
			if (!measure) {
				pieces.push('~');
				continue;
			}
			pieces.push(`${measure.number}|${measure.getAttribute('width') ?? ''}`);
			if (m === firstMusic) {
				pieces.push(
					this.reader.tempoOf(measure) || this.reader.modulationOf(measure)
						? 'T'
						: 't',
				);
			}
			for (const child of measure.children) {
				if (
					child instanceof MElement &&
					(child.tag === 'attributes' ||
						child.tag === 'print' ||
						child.tag === 'barline')
				) {
					pieces.push(nodeSignature(child));
				}
			}
		}
		return pieces.join('\0');
	}

	private opChunksOf(
		captured: CapturedScoreDraw,
	): readonly (readonly PaintOp[])[] {
		const chunks: Array<readonly PaintOp[]> = [];
		if (captured.headerOps.length > 0) {
			chunks.push(captured.headerOps);
		}
		for (const sys of captured.systems) {
			if (sys.ops.length > 0) {
				chunks.push(sys.ops);
			}
		}
		if (captured.footerOps.length > 0) {
			chunks.push(captured.footerOps);
		}
		return chunks;
	}

	private allSystemIndices(layout: ScoreLayout): number[] {
		const count =
			layout.boxes.reduce(
				(n, b) => (b ? Math.max(n, b.systemIndex + 1) : n),
				0,
			) || 1;
		return Array.from({ length: count }, (_, i) => i);
	}
}

function sameBox(a: MeasureBox, b: MeasureBox): boolean {
	return (
		a.x === b.x &&
		a.width === b.width &&
		a.trailingPad === b.trailingPad &&
		a.leadingPad === b.leadingPad &&
		a.systemIndex === b.systemIndex &&
		a.isSystemStart === b.isSystemStart &&
		a.isSystemEnd === b.isSystemEnd &&
		Boolean(a.hasLeadingGap) === Boolean(b.hasLeadingGap) &&
		a.edge === b.edge
	);
}

function sameDynamics(
	a: ReadonlyMap<string, { text: string; measure: number }>,
	b: ReadonlyMap<string, { text: string; measure: number }>,
): boolean {
	if (a.size !== b.size) {
		return false;
	}
	for (const [key, val] of a) {
		const other = b.get(key);
		if (!other || other.text !== val.text || other.measure !== val.measure) {
			return false;
		}
	}
	return true;
}

function nodeSignature(node: MNode): string {
	if (node instanceof MText) {
		return JSON.stringify(node.value);
	}
	if (!(node instanceof MElement)) {
		return '';
	}
	const attrs = Object.entries(node.attributes)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([k, v]) => `${k}=${JSON.stringify(v)}`)
		.join(' ');
	const children = node.children.map(nodeSignature).join('');
	return `<${node.tag}${attrs ? ` ${attrs}` : ''}>${children}</${node.tag}>`;
}
