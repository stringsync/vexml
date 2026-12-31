import { Rect } from 'core/geometry';
import type { RenderContext, Stave, StaveNote, TabNote } from 'vexflow/core';
import type { CollisionResolver } from './collision-resolver';
import { LYRIC_ABOVE_Y_OFFSET, LYRIC_LINE_HEIGHT } from './constants';
import {
	drawSystemHyphens as drawHyphensForSystem,
	type RestSpan,
} from './lyric-hyphens';
import {
	isLyricMark,
	type LyricMark,
	type LyricPlacement,
	lyricVerseKey,
} from './lyric-mark';
import {
	drawSystemMelismas as drawMelismasForSystem,
	type OpenMelisma,
	type PinnedMeasure,
} from './lyric-melismas';
import type { PaintVoice } from './paint-op';
import type { VoiceTranslator } from './voice-translator';

/*
 * Hangs each stave row's lyric verses on one shared baseline and remembers how far below
 * the staff every row's verse had to drop, so the next pass can pin the whole row to its
 * worst drop. One instance lives and dies with its DrawPass.
 */
export class LyricPlacer {
	// Measured on the previous pass and reserved on this one; empty on the first pass.
	private readonly lyricDrops: Map<string, number>;
	private readonly extendWidth: number;
	private readonly notationColor: string;
	private readonly hyphenDistance: number | null;
	private readonly documentPositions: 'follow' | 'strict' | undefined;
	private readonly noteVoices:
		| ReadonlyMap<StaveNote | TabNote, PaintVoice>
		| undefined;
	// Verse baseline feedback, keyed by `<systemIndex>:<staveRow>`: how far below the bottom
	// staff line this pass hung the row's lyrics, and whether the row's measure columns
	// disagreed (see recordDrop).
	private observedLyricDrops = new Map<string, number>();
	private readonly steppedSystems = new Set<number>();
	private readonly steppedAboveSystems = new Set<number>();
	private readonly aboveSystems = new Set<number>();
	private readonly belowSystems = new Set<number>();
	private readonly pinned: PinnedSyllable[] = [];
	private readonly rests = new Map<number, Map<number, RestSpan[]>>();
	private readonly systemMeasures = new Map<
		number,
		Map<number, PinnedMeasure[]>
	>();
	private readonly openMelismasAfter = new Map<
		number,
		Map<string, OpenMelisma>
	>();

	constructor(
		private readonly translator: VoiceTranslator,
		private readonly context: RenderContext,
		private readonly collisionResolver: CollisionResolver,
		opts: LyricPlacerOptions,
	) {
		this.notationColor = opts.notationColor;
		this.lyricDrops = opts.lyricDrops ?? new Map();
		this.documentPositions = opts.documentPositions;
		this.extendWidth = opts.extendWidth ?? 1;
		this.hyphenDistance = opts.hyphenDistance ?? null;
		this.noteVoices = opts.noteVoices;
	}

	/** Key for one stave row of one system, the scope a verse's baseline is shared over. */
	private rowKey(
		system: number,
		row: number,
		placement: LyricPlacement = 'below',
	): string {
		return placement === 'above'
			? `${system}:${row}:above`
			: `${system}:${row}`;
	}

	private recordExtent(
		system: number,
		row: number,
		value: number,
		placement: LyricPlacement,
	): void {
		const key = this.rowKey(system, row, placement);
		const seen = this.observedLyricDrops.get(key);
		if (seen !== undefined && seen !== value) {
			(placement === 'above'
				? this.steppedAboveSystems
				: this.steppedSystems
			).add(system);
		}
		this.observedLyricDrops.set(key, Math.max(seen ?? 0, value));
	}

	private requestExtent(
		system: number,
		row: number,
		value: number,
		placement: LyricPlacement,
	): void {
		const key = this.rowKey(system, row, placement);
		const hung = Math.max(
			this.observedLyricDrops.get(key) ?? 0,
			this.lyricDrops.get(key) ?? 0,
		);
		if (value > hung) {
			this.recordExtent(system, row, value, placement);
			(placement === 'above'
				? this.steppedAboveSystems
				: this.steppedSystems
			).add(system);
		}
	}

	/* Remember how far this measure column pushed its below-stave verse below the staff. */
	recordDrop(system: number, row: number, drop: number): void {
		this.recordExtent(system, row, drop, 'below');
	}

	/* Above-stave mirror of {@link recordDrop}: how far above the top staff line an
	 * above-placed verse row must sit to clear this column's stems and high notes. */
	recordRise(system: number, row: number, rise: number): void {
		this.recordExtent(system, row, rise, 'above');
	}

	/* Ask a below-stave verse row to drop clear of an obstacle drawn after pinning. */
	requestDrop(system: number, row: number, drop: number): void {
		this.requestExtent(system, row, drop, 'below');
	}

	/* Ask an above-stave verse row to rise clear of an obstacle drawn after pinning. */
	requestRise(system: number, row: number, rise: number): void {
		this.requestExtent(system, row, rise, 'above');
	}

	/* The drop the previous pass reserved for this row, 0 when it reserved none. */
	carriedDrop(system: number, row: number): number {
		return this.lyricDrops.get(this.rowKey(system, row, 'below')) ?? 0;
	}

	/** The above-stave rise the previous pass reserved for this row, 0 when it reserved none. */
	carriedRise(system: number, row: number): number {
		return this.lyricDrops.get(this.rowKey(system, row, 'above')) ?? 0;
	}

	/*
	 * Put every lyric syllable among `notes` (one stave's real notes) onto the shared
	 * `baseline` measured for their row, one line per verse. Left to vexflow each syllable
	 * would hang off its own note (see LyricAnnotation), so the verse would rise and fall
	 * with the melody instead of reading as a line of text. Called after format and before
	 * draw, so the syllables land under where the notes actually ended up.
	 *
	 * Each pinned syllable is also registered as a collision obstacle in band `row`, so
	 * anything the draw pass places under the stave later (a placement="below" directive, a
	 * dynamics marking) drops clear of the verse instead of printing through it. vexflow
	 * draws lyrics itself, so this is the only point where their boxes are known, hence
	 * each is also kept for {@link pinnedSyllables}.
	 */
	pin(
		notes: StaveNote[],
		row: number,
		baseline: number,
		opts: PinOptions = {},
	): void {
		const { system = 0 } = opts;
		const firstStave = notes[0]?.checkStave();
		const aboveBaseline =
			opts.aboveBaseline ??
			(firstStave ? firstStave.getYForLine(0) - LYRIC_ABOVE_Y_OFFSET : 0);
		this.recordRests(system, row, notes);
		this.recordMeasure(system, row, notes, baseline, aboveBaseline);
		const lyricNotes = notes
			.map((note) => ({ note, lyrics: this.lyricsOf(note) }))
			.filter(({ lyrics }) => lyrics.length > 0);
		if (lyricNotes.length === 0) {
			return;
		}
		for (const { lyrics } of lyricNotes) {
			if (lyrics.some((lyric) => lyric.placement === 'above')) {
				this.aboveSystems.add(system);
			}
			if (lyrics.some((lyric) => lyric.placement !== 'above')) {
				this.belowSystems.add(system);
			}
		}
		// Keep document baselines per verse in the same pass feedback as note clearance.
		// A later measure can supply the baseline an earlier syllable leaves implicit.
		if (this.documentPositions) {
			for (const { note, lyrics } of lyricNotes) {
				for (const lyric of lyrics) {
					if (lyric.documentPosition?.y == null) {
						continue;
					}
					const isAbove = lyric.placement === 'above';
					const key = `${this.rowKey(system, row, lyric.placement)}:${lyric.verseIndex}`;
					const extent = isAbove
						? lyric.documentPosition.y
						: note.checkStave().getYForLine(0) -
							lyric.documentPosition.y -
							note.checkStave().getBottomLineY();
					const desired = Math.max(
						this.observedLyricDrops.get(key) ?? -Infinity,
						extent,
					);
					this.observedLyricDrops.set(key, desired);
					if (desired > (this.lyricDrops.get(key) ?? -Infinity)) {
						(isAbove ? this.steppedAboveSystems : this.steppedSystems).add(
							system,
						);
					}
				}
			}
		}
		for (const { note, lyrics } of lyricNotes) {
			for (const lyric of lyrics) {
				const y = this.baselineOf(
					lyric,
					note.checkStave(),
					row,
					system,
					baseline,
					aboveBaseline,
				);
				lyric.setPositionX(
					this.documentPositions ? (lyric.documentPosition?.dx ?? 0) : 0,
				);
				lyric.setBaselineY(y);
				// Pin the ink a syllable already draws in. vexflow runs a note's modifiers
				// inside its notehead's own style, so an uncolored lyric under a note the
				// score colored would otherwise come out in the notehead's color.
				lyric.setStyle({ fillStyle: this.notationColor });
				// LyricAnnotation.draw lines the syllable up with the notehead per its justify
				// and draws up from the baseline, so its box is one text height tall ending at
				// that baseline.
				const w = lyric.getWidth();
				const rect = new Rect(
					lyric.boxLeft(note.getNoteHeadBeginX(), note.getNoteHeadEndX()),
					y - lyric.textSize,
					w,
					lyric.textSize,
				);
				this.collisionResolver.add({ rect, kind: 'lyric', band: row });
				const voice = this.noteVoices?.get(note);
				this.pinned.push({
					stave: note.checkStave(),
					system,
					row,
					left: rect.x,
					width: w,
					rect,
					verseIndex: lyric.verseIndex,
					textSize: lyric.textSize,
					lyric,
					...(voice ? { voice } : {}),
				});
			}
		}
	}

	private recordMeasure(
		system: number,
		row: number,
		notes: StaveNote[],
		baseline: number,
		aboveBaseline: number,
	): void {
		const stave = notes[0]?.checkStave();
		if (!stave) {
			return;
		}
		let byRow = this.systemMeasures.get(system);
		if (!byRow) {
			byRow = new Map();
			this.systemMeasures.set(system, byRow);
		}
		let list = byRow.get(row);
		if (!list) {
			list = [];
			byRow.set(row, list);
		}
		list.push({ stave, notes, baseline, aboveBaseline });
	}

	private recordRests(system: number, row: number, notes: StaveNote[]): void {
		let byRow = this.rests.get(system);
		for (const note of notes) {
			if (typeof note.isRest === 'function' && note.isRest()) {
				if (!byRow) {
					byRow = new Map();
					this.rests.set(system, byRow);
				}
				let spans = byRow.get(row);
				if (!spans) {
					spans = [];
					byRow.set(row, spans);
				}
				const beginX = note.getNoteHeadBeginX();
				const endX = note.getNoteHeadEndX();
				const ticks =
					typeof note.getTicks === 'function' ? note.getTicks().value() : 0;
				spans.push({ x: (beginX + endX) / 2, ticks });
			}
		}
	}

	private resolveBaseline(
		placement: LyricPlacement,
		verseIndex: number,
		stave: Stave,
		row: number,
		system: number,
		rowBaseline: number,
	): number {
		const isAbove = placement === 'above';
		const automatic = isAbove
			? rowBaseline - verseIndex * LYRIC_LINE_HEIGHT
			: rowBaseline + verseIndex * LYRIC_LINE_HEIGHT;
		if (!this.documentPositions) {
			return automatic;
		}
		const key = `${this.rowKey(system, row, placement)}:${verseIndex}`;
		const extent = this.lyricDrops.get(key) ?? this.observedLyricDrops.get(key);
		let document = automatic;
		if (extent !== undefined) {
			document = isAbove
				? stave.getYForLine(0) - extent
				: stave.getBottomLineY() + extent;
		}
		if (this.documentPositions === 'strict') {
			return document;
		}
		return isAbove
			? Math.min(automatic, document)
			: Math.max(automatic, document);
	}

	/** Resolve a verse baseline, then apply only this syllable's relative-y. */
	baselineOf(
		lyric: LyricMark,
		stave: Stave,
		row: number,
		system: number,
		baseline: number,
		aboveBaseline?: number,
	): number {
		const rowBaseline =
			lyric.placement === 'above'
				? (aboveBaseline ?? stave.getYForLine(0) - LYRIC_ABOVE_Y_OFFSET)
				: baseline;
		return (
			this.resolveBaseline(
				lyric.placement,
				lyric.verseIndex,
				stave,
				row,
				system,
				rowBaseline,
			) - (this.documentPositions ? (lyric.documentPosition?.dy ?? 0) : 0)
		);
	}

	/** Every syllable this pass pinned: its stave and row, its x span, and its verse. */
	pinnedSyllables(): ReadonlyArray<PinnedSyllable> {
		return this.pinned;
	}

	/** How far below the staff a row's below-stave verse ends up hanging. */
	rowDrop(system: number, row: number): number {
		const key = this.rowKey(system, row, 'below');
		return Math.max(
			this.observedLyricDrops.get(key) ?? 0,
			this.lyricDrops.get(key) ?? 0,
		);
	}

	/** How far above the top staff line a row's above-stave verse ends up sitting. */
	rowRise(system: number, row: number): number {
		const key = this.rowKey(system, row, 'above');
		return Math.max(
			this.observedLyricDrops.get(key) ?? 0,
			this.lyricDrops.get(key) ?? 0,
		);
	}

	/* Explicit melisma extenders left open at the end of `system - 1`. */
	openMelismasEntering(system: number): ReadonlyArray<OpenMelisma> {
		const open = this.openMelismasAfter.get(system - 1);
		return open ? [...open.values()] : [];
	}

	/* Draw melisma extenders for all verses of `system`, carrying open spans across systems. */
	drawSystemMelismas(
		system: number,
		opts: DrawSystemMelismasOptions = {},
	): void {
		const outgoing = drawMelismasForSystem({
			isLastSystem: opts.isLastSystem ?? true,
			measuresByRow: this.systemMeasures.get(system),
			incomingOpen: this.openMelismasAfter.get(system - 1),
			pinned: this.pinned,
			extendWidth: this.extendWidth,
			notationColor: this.notationColor,
			noteheadHalfWidth: this.translator.noteheadHalfWidth(),
			context: this.context,
			collisionResolver: this.collisionResolver,
			noteVoices: this.noteVoices,
			...(opts.verseIndexOf ? { verseIndexOf: opts.verseIndexOf } : {}),
			...(opts.continuesOnNextSystem
				? { continuesOnNextSystem: opts.continuesOnNextSystem }
				: {}),
			baselineOf: (lyric, stave, row, baseline, aboveBaseline) =>
				this.baselineOf(lyric, stave, row, system, baseline, aboveBaseline),
			verseBaselineOf: (
				verseIndex,
				stave,
				row,
				baseline,
				placement,
				aboveBaseline,
			) =>
				this.verseBaselineOf(
					verseIndex,
					stave,
					row,
					system,
					baseline,
					placement,
					aboveBaseline,
				),
		});
		this.openMelismasAfter.set(system, outgoing);
	}

	/* Verse baseline for a resumed extender on `system` when no syllable starts it here. */
	private verseBaselineOf(
		verseIndex: number,
		stave: Stave,
		row: number,
		system: number,
		baseline: number,
		placement: LyricPlacement = 'below',
		aboveBaseline?: number,
	): number {
		const rowBaseline =
			placement === 'above'
				? (() => {
						const rise = this.rowRise(system, row);
						const topBase =
							aboveBaseline ?? stave.getYForLine(0) - LYRIC_ABOVE_Y_OFFSET;
						return rise > 0
							? Math.min(topBase, stave.getYForLine(0) - rise)
							: topBase;
					})()
				: (() => {
						const drop = this.rowDrop(system, row);
						return drop > 0
							? Math.max(baseline, stave.getBottomLineY() + drop)
							: baseline;
					})();
		return this.resolveBaseline(
			placement,
			verseIndex,
			stave,
			row,
			system,
			rowBaseline,
		);
	}

	/* Draw centred and rest-aware hyphens for all verses of `system`. */
	drawSystemHyphens(system: number): void {
		drawHyphensForSystem({
			system,
			pinned: this.pinned,
			restsByRow: this.rests.get(system),
			measuresByRow: this.systemMeasures.get(system),
			hyphenDistance: this.hyphenDistance,
			notationColor: this.notationColor,
			context: this.context,
		});
	}

	/* Modifiers come back in the order they were attached, which is verse order. */
	private lyricsOf(note: StaveNote): LyricMark[] {
		return note.getModifiers().filter(isLyricMark);
	}

	/* Pass feedback: automatic row clearance keyed `<system>:<row>`, document verse
	 * baselines keyed `<system>:<row>:<verse>`, both relative to the bottom staff line. */
	observedDrops(): Map<string, number> {
		return this.observedLyricDrops;
	}

	/* Whether any of `system`'s rows had measure columns that disagreed on their drop: the
	 * signal that a redraw with the observed drops would land the verses on different pixels. */
	stepped(system: number): boolean {
		return (
			this.steppedSystems.has(system) ||
			(this.steppedAboveSystems.has(system) && this.aboveSystems.has(system))
		);
	}

	/* Whether `system` actually drew any lyrics (above or below). */
	hasLyrics(system: number): boolean {
		return this.belowSystems.has(system) || this.aboveSystems.has(system);
	}

	/* The drops `system`'s rows observed, keyed like {@link observedDrops}. */
	observedDropsOf(system: number): Map<string, number> {
		const drops = new Map<string, number>();
		for (const [key, drop] of this.observedLyricDrops) {
			if (key.startsWith(`${system}:`)) {
				drops.set(key, drop);
			}
		}
		return drops;
	}

	/* How many syllables are pinned, for {@link rewind}. */
	mark(): number {
		return this.pinned.length;
	}

	/* Forget what was pinned since `mark`, as the redraw pins it afresh. */
	rewind(mark: number): void {
		this.pinned.length = mark;
	}

	/* Whether any melisma extender or hyphenated word remains open leaving `system`. */
	hasOpenAfter(system: number): boolean {
		const openMelismas = this.openMelismasAfter.get(system);
		if (openMelismas && openMelismas.size > 0) {
			return true;
		}
		const lastByKey = new Map<string, PinnedSyllable>();
		for (const p of this.pinned) {
			if (p.system !== system) {
				continue;
			}
			const key = `${p.row}:${p.lyric.placement}:${lyricVerseKey(p.lyric)}`;
			const prev = lastByKey.get(key);
			if (!prev || p.left >= prev.left) {
				lastByKey.set(key, p);
			}
		}
		for (const last of lastByKey.values()) {
			if (last.lyric.hyphenated) {
				return true;
			}
		}
		return false;
	}

	/* Whether any syllable on `system` continues a hyphen or melisma from an earlier system. */
	hasOpenEntering(system: number): boolean {
		const firstByKey = new Map<string, PinnedSyllable>();
		for (const p of this.pinned) {
			if (p.system !== system) {
				continue;
			}
			const key = `${p.row}:${p.lyric.placement}:${lyricVerseKey(p.lyric)}`;
			const prev = firstByKey.get(key);
			if (!prev || p.left < prev.left) {
				firstByKey.set(key, p);
			}
		}
		for (const first of firstByKey.values()) {
			if (
				first.lyric.continues ||
				first.lyric.extendType === 'continue' ||
				first.lyric.extendType === 'stop'
			) {
				return true;
			}
		}
		return false;
	}

	/* Forget what `system` observed, as its redraw observes it afresh. */
	forgetSystem(system: number): void {
		this.steppedSystems.delete(system);
		this.steppedAboveSystems.delete(system);
		this.aboveSystems.delete(system);
		this.belowSystems.delete(system);
		this.rests.delete(system);
		this.systemMeasures.delete(system);
		this.openMelismasAfter.delete(system);
		for (const key of this.observedDropsOf(system).keys()) {
			this.observedLyricDrops.delete(key);
		}
	}
}

export interface LyricPlacerOptions {
	/** The color lyrics, hyphens and melisma lines are drawn in. */
	notationColor: string;
	/* Per lyric row (keyed `<systemIndex>:<staveRow>`), how far to drop it so it clears the
	 * notes above it, measured on the previous pass and reserved on this one; empty on the
	 * first pass. */
	lyricDrops?: Map<string, number>;
	documentPositions?: 'follow' | 'strict';
	/** The melisma line's width (`<line-width type="extend">`); 1px when absent. */
	extendWidth?: number | null;
	/** The most room between a word's hyphens (`<distance type="hyphen">`): a wider gap to
	 * the next syllable gets more. Absent means one hyphen whatever the gap. */
	hyphenDistance?: number | null;
	/** Musical voice tag for each drawn note, for tagging melisma lines and hyphens. */
	noteVoices?: ReadonlyMap<StaveNote | TabNote, PaintVoice>;
}

/* One pinned lyric syllable, as the spill report needs it (see LyricPlacer.rowDrop). */
export interface PinnedSyllable {
	readonly stave: Stave;
	readonly system: number;
	readonly row: number;
	readonly left: number;
	readonly width: number;
	readonly rect: Rect;
	readonly verseIndex: number;
	readonly textSize: number;
	readonly lyric: LyricMark;
	readonly voice?: PaintVoice;
	melismaEndX?: number;
}

type PinOptions = {
	/** The system the row sits in; the first when absent. */
	system?: number;
	/** Baseline y for `<lyric placement="above">` verses on this row. */
	aboveBaseline?: number;
};

export interface DrawSystemMelismasOptions {
	/** Whether `system` is the final system of the score. */
	isLastSystem?: boolean;
	/** Compacted 0-based row for an incoming open extender on this system. */
	verseIndexOf?: (
		row: number,
		placement: LyricPlacement,
		verseKey: string,
	) => number | undefined;
	/** Whether a bare `<extend/>` on `(row, placement, verseKey)` continues onto `system + 1`. */
	continuesOnNextSystem?: (
		row: number,
		placement: LyricPlacement,
		verseKey: string,
	) => boolean;
}
