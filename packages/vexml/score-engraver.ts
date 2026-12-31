import type { MDocument, MHistoryChange, Part, Score } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { BarlineTranslator } from './barline-translator';
import { ChordTranslator } from './chord-translator';
import type { Config } from './config';
import { UNICODE_RANGE } from './constants';
import type { Decorations } from './decoration';
import { DurationTranslator } from './duration-translator';
import type { ElementFactory } from './element-factory';
import type { ElementIndex } from './element-index';
import { FontFamilies } from './font-families';
import type { Gaps } from './gaps';
import type { RawNote } from './geometry-collector';
import type { IdleScheduler } from './idle-scheduler';
import { LayoutPlanner } from './layout-planner';
import {
	type LiveDrawOutcome,
	LiveEngraver,
	type LiveEngraveState,
} from './live-engraver';
import { type ImageSourceRef, LoadedImages } from './loaded-images';
import { NotationTranslator } from './notation-translator';
import type { PaintOp } from './paint-op';
import type { PaintProbe } from './paint-probe';
import { ProbeTextCanvas } from './probe-text-canvas';
import {
	ProgressiveEngraving,
	type ProgressiveSink,
} from './progressive-engraving';
import { ProvisionalGeometry } from './provisional-geometry';
import type { GapInfo } from './score';
import { type DrawResult, type RawGeometry, ScoreDrawer } from './score-drawer';
import type { ScoreReader } from './score-reader';
import { ScoreRecording } from './score-recording';
import type { Sequence } from './sequence';
import type { SequenceFactory } from './sequence-factory';
import { SignatureTranslator } from './signature-translator';
import { snapshotConfig } from './snapshot-config';
import { SoundingNotes } from './sounding-notes';
import { SpannerBuilder } from './spanner-builder';
import { SpillResolver } from './spill-resolver';
import { StavePlan } from './stave-plan';
import { TabVoiceTranslator } from './tab-voice-translator';
import type { Viewport } from './viewport';
import { VoiceTranslator } from './voice-translator';

/* What engraving a document builds: the draw (null engraving for a score with no parts), the
 * elements, the timeline, each gap's timing, and the recording a snapshot is taken from. */
export interface EngravedScore {
	drawn: Omit<DrawResult, 'engraving'> & {
		engraving: DrawResult['engraving'] | null;
	};
	elements: ElementIndex;
	sequence: Sequence;
	gaps: GapInfo[];
	recording: ScoreRecording;
}

/* Engraved score plus reusable per-system state for incremental live rendering. */
export interface LiveEngravedScore extends EngravedScore {
	readonly state: LiveEngraveState | null;
	readonly opChunks: readonly (readonly PaintOp[])[];
	readonly drawnSystems: readonly number[];
}

/* Incremental state passed to ScoreEngraver.engraveLive on a history edit. */
export interface LiveEngraveOptions {
	readonly previous?: LiveEngraveState | null;
	readonly change?: MHistoryChange;
}

/*
 * Turns a parsed document into an engraved score: gaps placed, layout, the recorded draw, the
 * elements and the timeline. Shared by render, which shows what it builds on a stage, and by
 * createSnapshot, which keeps only the recording, so a snapshot made with no DOM is the one a
 * render would make. Text is measured through the probe it is handed, a browser canvas's or a
 * canvas library's.
 */
export class ScoreEngraver {
	constructor(
		private readonly config: Config,
		private readonly layoutPlanner: LayoutPlanner,
		private readonly scoreDrawer: ScoreDrawer,
		private readonly elementFactory: ElementFactory,
		private readonly sequenceFactory: SequenceFactory,
		private readonly configuredGaps: Gaps,
		private readonly reader: ScoreReader,
		private readonly staves: StavePlan,
	) {}

	/* The engraver wired with the production classes, for the composition roots (render,
	 * createSnapshot). */
	static create(
		config: Config,
		reader: ScoreReader,
		gaps: Gaps,
		elements: ElementFactory,
		sequences: SequenceFactory,
	): ScoreEngraver {
		const durations = new DurationTranslator(reader);
		const barlines = new BarlineTranslator();
		const signatures = new SignatureTranslator();
		const staves = new StavePlan({
			showTabs: config.showTabs,
			showNotation: config.showNotation,
			staffFilter: config.staffFilter,
		});
		const tab = new TabVoiceTranslator(
			durations,
			reader,
			config.tabStemPlacement,
		);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader, {
				documentFonts: config.documentFonts
					? { textFont: new FontFamilies(config.fonts).textStack }
					: undefined,
			}),
			reader,
		);
		// ONE translator instance shared by layout and draw: both must build identical vexflow
		// voices for the measured widths to match the drawn ones.
		const translator = new VoiceTranslator(chords, durations, barlines, reader);
		return new ScoreEngraver(
			config,
			new LayoutPlanner(translator, tab, signatures, staves, reader, gaps),
			new ScoreDrawer(
				config,
				translator,
				chords,
				tab,
				signatures,
				staves,
				barlines,
				reader,
				new SpannerBuilder(reader),
				gaps,
				new SpillResolver(),
			),
			elements,
			sequences,
			gaps,
			reader,
			staves,
		);
	}

	/* Throw on a config no engraving can honor, before any work. */
	check(): void {
		if (
			this.config.minLastSystemFill < 0 ||
			this.config.minLastSystemFill > 1
		) {
			throw new RangeError('render: minLastSystemFill must be between 0 and 1');
		}
		for (const [name, font] of Object.entries(this.config.fonts)) {
			if (font?.url && font.faces) {
				throw new TypeError(
					`render: fonts.${name} takes a url or faces, not both`,
				);
			}
			for (const face of font?.faces ?? []) {
				if (
					face.unicodeRange !== undefined &&
					!UNICODE_RANGE.test(face.unicodeRange)
				) {
					throw new TypeError(
						`render: fonts.${name} has an invalid unicodeRange: ${face.unicodeRange}`,
					);
				}
			}
		}
		const { pixelRatio, layout } = this.config;
		if (pixelRatio != null && !(pixelRatio > 0)) {
			throw new RangeError('render: pixelRatio must be positive');
		}
		if (
			layout.type === 'panoramic' &&
			!(
				layout.scale > 0 &&
				Number.isFinite(layout.scale) &&
				(layout.fitHeight === null ||
					(layout.fitHeight > 0 && Number.isFinite(layout.fitHeight)))
			)
		) {
			throw new RangeError(
				'render: a panoramic scale and fitHeight must be positive',
			);
		}
		if (
			layout.type === 'paged' &&
			!(
				layout.margin >= 0 &&
				layout.pageWidth > 2 * layout.margin &&
				layout.pageHeight > 2 * layout.margin
			)
		) {
			throw new RangeError(
				'render: a page must be larger than its margins on both axes',
			);
		}
	}

	/** Image sources referenced by printed `<image>` directions in `score`. */
	imageSourcesOf(score: Score): ImageSourceRef[] {
		return this.reader.imageSourcesOf(score);
	}

	/* Engrave `document`, its fonts already set up. The elements map through `viewport` and
	 * delegate their color and halo to `decorations`. */
	engrave(
		document: MDocument,
		probe: PaintProbe,
		viewport: Viewport,
		decorations: Decorations,
		images: LoadedImages = LoadedImages.EMPTY,
	): EngravedScore {
		// A gap is an ordinary measure of the document: found where the caller put it, or
		// inserted into vexml's own parse.
		if (document.score.parts.length > 0) {
			this.configuredGaps.resolve(document);
		}
		const parts = document.score.parts;
		// Before the layout, which builds the first vexflow elements: each measures its glyph.
		new ProbeTextCanvas(probe).install();
		const drawn =
			parts.length > 0
				? this.scoreDrawer.draw(
						probe,
						document.score,
						this.layoutPlanner.plan(document.score, this.config, images),
						images,
					)
				: {
						geometry: {
							bounds: new Rect(0, 0, 0, 0),
							notes: [],
							measures: [],
							chordDiagrams: [],
						},
						engraving: null,
						fold: null,
						pages: [],
					};
		return this.assembleEngraved(
			document,
			drawn,
			probe,
			viewport,
			decorations,
			images,
		);
	}

	/* Engrave `document` for a live score, reusing untouched systems from `previous` when
	 * `change` is a local edit that preserves system breaks and cross-system boundaries. */
	engraveLive(
		document: MDocument,
		probe: PaintProbe,
		viewport: Viewport,
		decorations: Decorations,
		images: LoadedImages = LoadedImages.EMPTY,
		opts: LiveEngraveOptions = {},
	): LiveEngravedScore {
		const score =
			document.score.parts.length > 0
				? this.configuredGaps.resolveLive(document)
				: document.score;
		new ProbeTextCanvas(probe).install();
		const live = new LiveEngraver(
			this.config,
			this.layoutPlanner,
			this.scoreDrawer,
			this.configuredGaps,
			this.reader,
			this.staves,
		);
		const outcome: LiveDrawOutcome =
			opts.previous && opts.change
				? live.engraveUpdate(score, probe, opts.previous, opts.change, images)
				: live.engraveFull(score, probe, images);
		return {
			...this.assembleEngraved(
				document,
				outcome.drawn,
				probe,
				viewport,
				decorations,
				images,
				score.parts,
			),
			state: outcome.state,
			opChunks: outcome.opChunks,
			drawnSystems: outcome.drawnSystems,
		};
	}

	private assembleEngraved(
		document: MDocument,
		drawn: EngravedScore['drawn'],
		probe: PaintProbe,
		viewport: Viewport,
		decorations: Decorations,
		images: LoadedImages,
		parts: typeof document.score.parts = document.score.parts,
	): EngravedScore {
		const sourceParts = document.score.parts;
		const { geometry } = drawn;
		const playbackOnlyNotes = this.measureStylePlaybackNotes(parts, geometry);
		// The viewport is the score<->client transform the elements map through, and the
		// decorations are what their color/halo toggles delegate to. Both feed the factory, which
		// links the elements and indexes them.
		const model = this.elementFactory.model(
			geometry,
			parts,
			sourceParts,
			playbackOnlyNotes,
		);
		const elements = this.elementFactory.build(model, viewport, decorations);
		// The playback timeline: the parsed parts give onsets/meter/tempo/repeats/ties, the
		// geometry gives note x and system boxes, and noteLookup ties active notes to the same
		// identities hit-testing returns. Built for every score (empty when there are no parts).
		const sequence = this.sequenceFactory.create(
			parts,
			geometry,
			elements.noteLookup,
			playbackOnlyNotes,
			this.staves,
		);
		const gaps = parts.length > 0 ? this.gapInfos(sequence) : [];
		const recording = new ScoreRecording(
			{
				config: snapshotConfig(this.config),
				engraving: drawn.engraving,
				fold: drawn.fold,
				pages: drawn.pages,
				elements: model,
				notes: elements.notes(),
				sequence,
				gaps,
				images,
			},
			probe,
		);
		return { drawn, elements, sequence, gaps, recording };
	}

	/*
	 * Begin engraving `document` a system at a time (see ProgressiveEngraving): the layout
	 * planned as far as the first screen's draw needs and the rest forecast (see
	 * LazyLayoutPlan), its elements and timeline built over that forecast, nothing drawn yet.
	 * Null for a document with no parts, which engrave() handles whole.
	 */
	beginProgressive(
		document: MDocument,
		probe: PaintProbe,
		viewport: Viewport,
		decorations: Decorations,
		scheduler: IdleScheduler,
		sink: ProgressiveSink,
		images: LoadedImages = LoadedImages.EMPTY,
	): ProgressiveEngraving | null {
		const parts = document.score.parts;
		if (parts.length === 0) {
			return null;
		}
		this.configuredGaps.resolve(document);
		new ProbeTextCanvas(probe).install();
		// The first system and the next are planned exactly, which the forecast of the rest is
		// scaled from; each draw step plans one more.
		const plan = this.layoutPlanner.begin(document.score, this.config, images);
		plan.placeThrough(1);
		const provisional = new ProvisionalGeometry(
			this.reader,
			this.staves,
			document.score,
			plan.layout,
		);
		const planned = provisional.geometryOf(plan.forecast());
		const playbackOnlyNotes = this.measureStylePlaybackNotes(parts, planned);
		const model = this.elementFactory.model(
			planned,
			parts,
			parts,
			playbackOnlyNotes,
		);
		const { elements, placer } = this.elementFactory.buildPlaceable(
			model,
			viewport,
			decorations,
		);
		const timeline = this.sequenceFactory.begin(
			parts,
			planned,
			elements.noteLookup,
			playbackOnlyNotes,
			this.staves,
		);
		const sequence = timeline.place(planned);
		return new ProgressiveEngraving({
			draw: this.scoreDrawer.begin(probe, document.score, plan, images),
			plan,
			provisional,
			planned,
			elements,
			placer,
			sequence,
			timeline,
			gaps: this.gapInfos(sequence),
			parts,
			factory: this.elementFactory,
			config: this.config,
			probe,
			scheduler,
			sink,
			images,
		});
	}

	// Written notes inside <measure-repeat>, <beat-repeat>, and <slash> bars are omitted from
	// drawn/provisional geometry (only the repeat/slash sign draws), so synthesize non-hit-tested
	// RawNotes for them so rendered playback sequences sound them just like readTimeline().
	private measureStylePlaybackNotes(
		parts: Part[],
		geometry: RawGeometry,
	): RawNote[] {
		const drawn = new Set(geometry.notes.map((rn) => rn.mnote));
		const sounding = new SoundingNotes(
			this.reader,
			this.staves,
			parts,
			undefined,
			true,
		);
		const extra: RawNote[] = [];
		for (const m of geometry.measures) {
			const rect = new Rect(m.rect.x, m.rect.y, 0, 0);
			for (const p of sounding.of(m.index)) {
				if (drawn.has(p.mnote)) {
					continue;
				}
				extra.push({
					mnote: p.mnote,
					rect,
					ink: rect,
					chord: p.chord,
					measureIndex: m.index,
					tab: null,
					glyph: null,
				});
			}
		}
		return extra;
	}

	// Each gap's sync metadata, in config order (Score.getGaps' contract). A gap renders exactly
	// one step; under repeats that's its first occurrence.
	private gapInfos(sequence: Sequence): GapInfo[] {
		return this.configuredGaps
			.documentIndexes()
			.map(({ gap, measureIndex }) => {
				const range = sequence.getStepRangeOfMeasure(measureIndex);
				const step = range ? sequence.getStep(range.start) : null;
				return {
					measureIndex,
					label: gap.label ?? null,
					startMs: step?.startMs ?? 0,
					endMs: step?.endMs ?? 0,
				};
			});
	}
}
