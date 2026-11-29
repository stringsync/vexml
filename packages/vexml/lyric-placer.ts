import { Rect } from 'core/geometry';
import type { RenderContext, Stave, StaveNote, TabNote } from 'vexflow/core';
import type { CollisionResolver } from './collision-resolver';
import { LYRIC_LINE_HEIGHT } from './constants';
import {
	drawSystemHyphens as drawHyphensForSystem,
	type RestSpan,
} from './lyric-hyphens';
import { isLyricMark, type LyricMark } from './lyric-mark';
import {
	drawSystemMelismas as drawMelismasForSystem,
	type PinnedMeasure,
} from './lyric-melismas';
import type { PaintVoice } from './paint-op';
import type { VoiceTranslator } from './voice-translator';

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
};

export interface DrawSystemMelismasOptions {
	/** Whether `system` is the final system of the score. */
	isLastSystem?: boolean;
}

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
	private readonly pinned: PinnedSyllable[] = [];
	private readonly rests = new Map<number, Map<number, RestSpan[]>>();
	private readonly systemMeasures = new Map<
		number,
		Map<number, PinnedMeasure[]>
	>();
	private readonly openMelismasAfter = new Map<number, Set<string>>();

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
	private rowKey(system: number, row: number): string {
		return `${system}:${row}`;
	}

	/*
	 * Remember how far this measure column pushed its verse below the staff, and whether any
	 * other column of the same row wanted a different drop. The max is what the next pass
	 * pins every column of the row to; `stepped` is what tells the driver a second pass is
	 * worth running (a row whose columns already agree redraws to the same pixels).
	 */
	recordDrop(system: number, row: number, drop: number): void {
		const key = this.rowKey(system, row);
		const seen = this.observedLyricDrops.get(key);
		if (seen !== undefined && seen !== drop) {
			this.steppedSystems.add(system);
		}
		this.observedLyricDrops.set(key, Math.max(seen ?? 0, drop));
	}

	/*
	 * A bow drawn after the verse was pinned hangs `drop` below the bottom staff line: ask for
	 * the verse to clear it on the next pass. Nothing is asked when the row already hangs at
	 * least that far (what this pass observed or the last one carried), so a settled verse
	 * doesn't cost another pass.
	 */
	requestDrop(system: number, row: number, drop: number): void {
		const key = this.rowKey(system, row);
		const hung = Math.max(
			this.observedLyricDrops.get(key) ?? 0,
			this.lyricDrops.get(key) ?? 0,
		);
		if (drop > hung) {
			this.recordDrop(system, row, drop);
			this.steppedSystems.add(system);
		}
	}

	/* The drop the previous pass reserved for this row, 0 when it reserved none. */
	carriedDrop(system: number, row: number): number {
		return this.lyricDrops.get(this.rowKey(system, row)) ?? 0;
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
		this.recordRests(system, row, notes);
		this.recordMeasure(system, row, notes, baseline);
		const lyricNotes = notes
			.map((note) => ({ note, lyrics: this.lyricsOf(note) }))
			.filter(({ lyrics }) => lyrics.length > 0);
		if (lyricNotes.length === 0) {
			return;
		}
		// Keep document baselines per verse in the same pass feedback as note clearance.
		// A later measure can supply the baseline an earlier syllable leaves implicit.
		if (this.documentPositions) {
			for (const { note, lyrics } of lyricNotes) {
				for (const lyric of lyrics) {
					if (lyric.documentPosition?.y == null) {
						continue;
					}
					const key = `${system}:${row}:${lyric.verseIndex}`;
					const drop =
						note.checkStave().getYForLine(0) -
						lyric.documentPosition.y -
						note.checkStave().getBottomLineY();
					const desired = Math.max(
						this.observedLyricDrops.get(key) ?? -Infinity,
						drop,
					);
					this.observedLyricDrops.set(key, desired);
					if (desired > (this.lyricDrops.get(key) ?? -Infinity)) {
						this.steppedSystems.add(system);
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
		list.push({ stave, notes, baseline });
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

	/** Resolve a verse baseline, then apply only this syllable's relative-y. */
	baselineOf(
		lyric: LyricMark,
		stave: Stave,
		row: number,
		system: number,
		baseline: number,
	): number {
		const automatic = baseline + lyric.verseIndex * LYRIC_LINE_HEIGHT;
		if (!this.documentPositions) {
			return automatic;
		}
		const key = `${system}:${row}:${lyric.verseIndex}`;
		const drop = this.lyricDrops.get(key) ?? this.observedLyricDrops.get(key);
		const document =
			drop === undefined ? automatic : stave.getBottomLineY() + drop;
		return (
			(this.documentPositions === 'strict'
				? document
				: Math.max(automatic, document)) - (lyric.documentPosition?.dy ?? 0)
		);
	}

	/* Every syllable this pass pinned: its stave and row, its x span, and its verse. */
	pinnedSyllables(): ReadonlyArray<PinnedSyllable> {
		return this.pinned;
	}

	/*
	 * How far below the staff a row's verse ends up hanging: the worst drop any of its
	 * columns asked for this pass, or the one the previous pass reserved. A column pins its
	 * own syllables before the rest of the row is measured, so on the first pass they can sit
	 * higher than the line they join on the next; this is the line's height either way.
	 */
	rowDrop(system: number, row: number): number {
		const key = this.rowKey(system, row);
		return Math.max(
			this.observedLyricDrops.get(key) ?? 0,
			this.lyricDrops.get(key) ?? 0,
		);
	}

	/* Draw melisma extenders for all verses of `system`, carrying open spans across systems. */
	drawSystemMelismas(
		system: number,
		opts: DrawSystemMelismasOptions = {},
	): void {
		const outgoing = drawMelismasForSystem({
			isLastSystem: opts.isLastSystem ?? false,
			measuresByRow: this.systemMeasures.get(system),
			incomingOpen: this.openMelismasAfter.get(system - 1),
			pinned: this.pinned,
			extendWidth: this.extendWidth,
			notationColor: this.notationColor,
			noteheadHalfWidth: this.translator.noteheadHalfWidth(),
			context: this.context,
			collisionResolver: this.collisionResolver,
			noteVoices: this.noteVoices,
			baselineOf: (lyric, stave, row, baseline) =>
				this.baselineOf(lyric, stave, row, system, baseline),
			verseBaselineOf: (verseIndex, stave, row, baseline) =>
				this.verseBaselineOf(verseIndex, stave, row, system, baseline),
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
	): number {
		const drop = this.rowDrop(system, row);
		const rowBaseline =
			drop > 0 ? Math.max(baseline, stave.getBottomLineY() + drop) : baseline;
		const automatic = rowBaseline + verseIndex * LYRIC_LINE_HEIGHT;
		if (!this.documentPositions) {
			return automatic;
		}
		const key = `${system}:${row}:${verseIndex}`;
		const docDrop =
			this.lyricDrops.get(key) ?? this.observedLyricDrops.get(key);
		const document =
			docDrop === undefined ? automatic : stave.getBottomLineY() + docDrop;
		return this.documentPositions === 'strict'
			? document
			: Math.max(automatic, document);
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
		return this.steppedSystems.has(system);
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

	/* Forget what `system` observed, as its redraw observes it afresh. */
	forgetSystem(system: number): void {
		this.steppedSystems.delete(system);
		this.rests.delete(system);
		this.systemMeasures.delete(system);
		this.openMelismasAfter.delete(system);
		for (const key of this.observedDropsOf(system).keys()) {
			this.observedLyricDrops.delete(key);
		}
	}
}
