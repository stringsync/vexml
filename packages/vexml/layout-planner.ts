import type { Chord, Measure, Part, Score } from '@stringsync/mdom';
import {
	GhostNote,
	GraceNoteGroup,
	Metrics,
	type StaveNote,
	type Voice,
} from 'vexflow/core';
import { AlignedFormatter } from './aligned-formatter';
import { Appearance } from './appearance';
import {
	drawsFinalBarline,
	finalBarlineInset,
	repeatEndPadding,
	thinDoubleInset,
} from './barline-widths';
import { CancellingKeySignature } from './cancelling-key-signature';
import { tuckChordAccidentals } from './chord-accidental-overlap';
import type { Config, Gap, PanoramicLayout, StandardLayout } from './config';
import {
	BASE_VOICE_WIDTH,
	CHORD_DIAGRAM_WIDTH,
	CONNECTOR_LEFT_PADDING,
	DEFAULT_WIDTH,
	EPSILON,
	GRACE_SPACING,
	HEADER_GAP,
	INTER_PART_SPACING,
	INTRA_PART_SPACING,
	LABEL_GAP,
	LEAD_BARLINE,
	LEAD_CLEF,
	LEAD_CLEF_CHANGE,
	LEAD_KEY,
	LEAD_KEY_DOUBLE_FLAT,
	LEAD_REPEAT_BEGIN,
	LEAD_TIME,
	LOG_SPACING_RATIO,
	MIN_LOG_FACTOR,
	MULTI_REST_COUNT_RATIO,
	MULTI_REST_MIN_WIDTH,
	PAGE_MARGIN_BOTTOM,
	PAGE_MARGIN_TOP,
	PAGE_MARGIN_TOP_WITH_TEMPO,
	PAGE_MARGIN_X,
	QUARTER_NOTE_TICKS,
	STAVE_LINE_DISTANCE,
	TAB_LINE_DISTANCE,
	TAB_MIN_NOTE_SPACING,
	TUPLET_MIN_GROUP_WIDTH,
	WORDS_CHAR_WIDTH,
} from './constants';
import type { DocumentLayout, DocumentPage, PageSize } from './document-layout';
import { ExtendedTimeSignature } from './extended-time-signature';
import { FontFamilies } from './font-families';
import {
	estimateGapCardWidth,
	GAP_CARD_EDGE_INSET,
	GAP_CARD_MID_INSET,
	resolveGapOptions,
} from './gap-card';
import type { Gaps } from './gaps';
import { HeaderPlan } from './header-plan';
import { measureLabelSpansWidth } from './label-spans';
import type { LayoutPlan } from './layout-plan';
import { type LayoutRules, LazyLayoutPlan } from './lazy-layout-plan';
import { LoadedImages } from './loaded-images';
import { MidKeyNote, type MidKeySpec } from './mid-key-note';
import { MidTimeNote, type MidTimeSpec } from './mid-time-note';
import type { ScoreReader, StaffVoice } from './score-reader';
import type { MidClefSpec, SignatureTranslator } from './signature-translator';
import { StaveFactory } from './stave-factory';
import type { StavePlan } from './stave-plan';
import type { TabVoiceTranslator } from './tab-voice-translator';
import { doubleFlatCount } from './theoretical-key';
import { crossStaffStems, voiceStems } from './voice-builder';
import { offsetAdjacentVoices, type VoiceTieEnds } from './voice-note-offset';
import type {
	VoiceTickablesOptions,
	VoiceTranslator,
} from './voice-translator';
import { WholeLayoutPlan } from './whole-layout-plan';

export class LayoutPlanner {
	constructor(
		private readonly translator: VoiceTranslator,
		private readonly tab: TabVoiceTranslator,
		private readonly signatures: SignatureTranslator,
		private readonly staves: StavePlan,
		private readonly reader: ScoreReader,
		private readonly configuredGaps: Gaps,
	) {}

	// A note's horizontal share under the logarithmic spacing curve: `noteSpacing` px at a
	// quarter note, LOG_SPACING_RATIO more/less per doubling/halving of duration, floored so
	// very short notes keep a sane share. Sub-linear in duration, so a measure's note *count*
	// drives its width far more than note *value* does.
	private noteLogWidth(ticks: number, noteSpacing: number): number {
		if (ticks <= 0) {
			return 0;
		}
		const factor =
			1 + LOG_SPACING_RATIO * Math.log2(ticks / QUARTER_NOTE_TICKS);
		return noteSpacing * Math.max(MIN_LOG_FACTOR, factor);
	}

	// The horizontal space a note's attached grace cluster needs: its preformatted width plus
	// the GRACE_SPACING lead clearance notes.ts pads before it, or 0 if it has none. Lets the
	// measure grow to hold the grace instead of compressing its real notes.
	private graceWidthOf(t: {
		getModifiers(): { getCategory(): string }[];
	}): number {
		const group = this.translator.findModifier<GraceNoteGroup>(
			t,
			GraceNoteGroup.CATEGORY,
		);
		return group ? group.getWidth() + GRACE_SPACING : 0;
	}

	// A measure's note-area widths: `ideal` is the sum of its notes' logarithmic widths (denser
	// measures get more space; a long note adds only a little), `min` is the width below which
	// vexflow's own formatter can no longer place those notes without collision. Every layout
	// decision is free to squeeze a measure between the two, and none may go below `min`: that
	// is what keeps notes from being cut off. Builds throwaway notes so the draw pass is
	// untouched. The busiest staff wins (all staves in a measure share one width).
	private measureNoteArea(
		staves: StaveSpec[],
		opts: NoteAreaOptions,
	): NoteArea {
		const { floor, noteSpacing, softmaxFactor } = opts;
		let minNotes = 0;
		let logWidth = 0;
		for (const {
			voices,
			clef,
			meterFloor,
			isTab,
			tuning,
			barlines,
			midClefs,
			midKeys,
			midTimes,
			staffSpace,
			staffLines,
			stemOf,
		} of staves) {
			// Match drawNotes: pad underfull measures to the meter so the measured width
			// reserves the same trailing space the draw pass will leave.
			const endBeat = Math.max(this.reader.endBeatOf(voices), meterFloor);
			const tieStarts = new Set<StaveNote>();
			const tieStops = new Set<StaveNote>();
			const stems = voiceStems(voices, clef);
			// Tab voices build TabNotes (no ghost padding), matching drawTabNotes.
			const perVoice = voices.map((voice, voiceIndex) => {
				if (isTab) {
					return this.tab.tickables(voice.chords, tuning);
				}
				const chordByLead =
					voices.length > 1
						? new Map(voice.chords.map((chord) => [chord.lead, chord]))
						: undefined;
				return this.translator.tickables(voice.chords, clef, {
					endBeat,
					run: voice.run,
					defaultStem: stems[voiceIndex],
					stemOf,
					record: chordByLead
						? (lead, note) => {
								const chord = chordByLead.get(lead);
								if (!chord) {
									return;
								}
								for (const member of chord.notes) {
									for (const tie of this.reader.tiesOf(member)) {
										if (tie.tieType === 'start') {
											tieStarts.add(note);
										} else if (tie.tieType === 'stop') {
											tieStops.add(note);
										}
									}
								}
							}
						: undefined,
					// Matches buildNotes: the dividers and clef glyphs ride on the first
					// voice only, but the clef changes re-aim every voice's notes.
					barlines: voiceIndex === 0 ? barlines : [],
					midClefs,
					midKeys: voiceIndex === 0 ? midKeys : [],
					midTimes: voiceIndex === 0 ? midTimes : [],
					drawMidClefs: voiceIndex === 0,
					staffSpace,
					staffLines,
					multipleVoices: voices.length > 1,
				});
			});
			const vexVoices = perVoice.map((tickables) =>
				this.translator.softVoice(tickables, softmaxFactor),
			);
			if (vexVoices.length === 0) {
				continue;
			}
			const ties =
				!isTab && voices.length > 1
					? { starts: tieStarts, stops: tieStops }
					: undefined;
			minNotes = Math.max(
				minNotes,
				this.minNoteWidth(vexVoices, softmaxFactor, ties),
			);
			// Brackets are built at draw time, after this measuring, so the formatter's minimum
			// never sees them: floor the width by the busiest voice's outermost tuplet groups.
			minNotes = Math.max(
				minNotes,
				Math.max(0, ...voices.map((v) => this.tupletGroupCount(v.chords))) *
					TUPLET_MIN_GROUP_WIDTH,
			);
			// Floor a tab measure's width by its note count so dense rhythms stay legible.
			if (isTab) {
				const noteCount = Math.max(0, ...perVoice.map((t) => t.length));
				minNotes = Math.max(minNotes, noteCount * TAB_MIN_NOTE_SPACING);
			}
			// Sum each voice's per-note logarithmic widths; the busiest voice sets the width.
			// Grace notes steal no time, so they get no logarithmic share, but they still
			// occupy horizontal space left of their host. Add each grace cluster's width on top
			// so a grace-bearing measure is allocated the extra room it needs, instead of the
			// graces compressing the real notes into the same width (see graceWidthOf).
			for (const tickables of perVoice) {
				let w = 0;
				for (const t of tickables) {
					if (t instanceof MidKeyNote || t instanceof MidTimeNote) {
						w += t.getWidth();
						continue;
					}
					w +=
						this.noteLogWidth(t.getTicks().value(), noteSpacing) +
						this.graceWidthOf(t);
				}
				logWidth = Math.max(logWidth, w);
			}
		}
		const min = Math.max(floor, minNotes);
		return { min, ideal: Math.max(min, logWidth) };
	}

	/*
	 * A measure's note area estimated from its beats alone, no vexflow built: each voice's
	 * notes' logarithmic widths with the trailing room drawNotes pads an underfull voice to the
	 * meter with, a grace's lead clearance per grace, the busiest voice wins, and a tab measure
	 * floored by its note count as above. Blind to vexflow's collision minimum, which decides
	 * most of a dense measure's width, so a plan scales it by what its measured measures showed
	 * (see LazyLayoutPlan.forecast). Only a forecast reads it: the layout is measureNoteArea's.
	 */
	private estimateNoteArea(
		staves: StaveSpec[],
		floor: number,
		noteSpacing: number,
	): NoteArea {
		let logWidth = 0;
		for (const { voices, meterFloor, isTab } of staves) {
			const endBeat = Math.max(this.reader.endBeatOf(voices), meterFloor);
			for (const voice of voices) {
				let w = 0;
				let last = 0;
				let count = 0;
				for (const chord of voice.chords) {
					if (chord.lead.isGrace) {
						w += GRACE_SPACING;
						continue;
					}
					const beat = this.reader.measureBeatOf(chord.lead) ?? 0;
					const beats = this.reader.beatsOf(chord.lead) ?? 0;
					w += this.noteLogWidth(beats * QUARTER_NOTE_TICKS, noteSpacing);
					last = Math.max(last, beat + beats);
					count++;
				}
				if (endBeat > last + EPSILON) {
					w += this.noteLogWidth(
						(endBeat - last) * QUARTER_NOTE_TICKS,
						noteSpacing,
					);
				}
				if (isTab) {
					w = Math.max(w, count * TAB_MIN_NOTE_SPACING);
				}
				logWidth = Math.max(logWidth, w);
			}
		}
		return { min: floor, ideal: Math.max(floor, logWidth) };
	}

	// How many outermost tuplet brackets a voice's chords open: one per group, nested
	// groups sharing their outer bracket's span.
	private tupletGroupCount(chords: Chord[]): number {
		let open = 0;
		let groups = 0;
		for (const chord of chords) {
			for (const tuplet of chord.lead.tuplets) {
				if (tuplet.tupletType === 'start') {
					if (open === 0) {
						groups++;
					}
					open++;
				} else if (tuplet.tupletType === 'stop' && open > 0) {
					open--;
				}
			}
		}
		return groups;
	}

	/*
	 * The narrowest a stave's voices fit without crowding: vexflow's
	 * preCalculateMinTotalWidth, with its spread padding measured on the notes a reader sees.
	 *
	 * vexflow pads the contexts' summed widths by the larger of two terms: its unaligned-note
	 * padding for each context only some voices sound in, or the spread (coefficient of
	 * variation) of the notes' widths and durations times the context count. That spread
	 * runs away on two things the notes never need room for: the zero-width ghosts that
	 * stand in for a cross-staff run's notes on the other stave, and one long held note in
	 * another voice under a fast run, pooled into a single duration sample. Together they
	 * asked Der Lindenbaum's bar 51 for 678px where its notes fit in about 400. So the spread
	 * skips ghosts, and duration spread is taken within each voice (the busiest wins). A
	 * single voice with no ghosts gets vexflow's own number.
	 */
	private minNoteWidth(
		voices: Voice[],
		softmaxFactor: number,
		ties?: VoiceTieEnds,
	): number {
		const formatter = new AlignedFormatter({ softmaxFactor }).joinVoices(
			voices,
		);
		offsetAdjacentVoices(voices, ties);
		tuckChordAccidentals(voices);
		formatter.preCalculateMinTotalWidth(voices);
		const contexts = formatter.getTickContexts();
		const ticks = contexts?.list ?? [];
		let unaligned = 0;
		for (const tick of ticks) {
			if ((contexts?.map[tick]?.getTickables().length ?? 0) < voices.length) {
				unaligned += 1;
			}
		}
		// Coefficient of variation, as vexflow computes it (population deviation over mean).
		const spread = (values: number[]) => {
			if (values.length === 0) {
				return 0;
			}
			const mean = values.reduce((a, b) => a + b, 0) / values.length;
			const variance =
				values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
			return mean > 0 ? Math.sqrt(variance) / mean : 0;
		};
		const seen = voices.map((voice) =>
			voice.getTickables().filter((t) => !(t instanceof GhostNote)),
		);
		const widths = seen.flat().map((t) => t.getMetrics().width);
		const durations = Math.max(
			0,
			...seen.map((ts) => spread(ts.map((t) => t.getTicks().value()))),
		);
		const padding = Metrics.get('Stave.unalignedNotePadding');
		return (
			formatter.getMinTotalWidth() +
			Math.max(
				unaligned * padding,
				Math.max(spread(widths), durations) * ticks.length * padding,
			)
		);
	}

	// The inner card width a gap needs for its label and optional duration, scaled for staff height.
	private gapCardInnerWidth(
		gap: Gap,
		defaults: Config['gapStyle'],
		multiStaff: boolean,
	): number {
		return estimateGapCardWidth(gap, defaults, multiStaff);
	}

	/*
	 * Minimum note-area width so consecutive offsetless harmonies spread across a note's
	 * duration do not collide horizontally and stack vertically in a narrow measure.
	 * Returns 0 for measures with no spread harmony runs so ordinary measures stay unchanged.
	 */
	private spreadHarmonyFloor(measures: Measure[]): number {
		let floor = 0;
		for (const measure of measures) {
			const harmonies = this.reader.harmoniesOf(measure);
			if (!harmonies.some((h) => h.spread)) {
				continue;
			}
			const endBeat = measure.endBeat;
			if (endBeat <= EPSILON) {
				continue;
			}
			const bySlot = new Map<string, typeof harmonies>();
			for (const h of harmonies) {
				if (h.beat === null) {
					continue;
				}
				const slotKey = `${h.staff}|${h.placement}`;
				const list = bySlot.get(slotKey);
				if (list) {
					list.push(h);
				} else {
					bySlot.set(slotKey, [h]);
				}
			}
			for (const list of bySlot.values()) {
				if (!list.some((h) => h.spread)) {
					continue;
				}
				list.sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0));
				for (let i = 0; i < list.length; i++) {
					const cur = list[i];
					if (!cur || cur.beat === null) {
						continue;
					}
					const nextBeat = list[i + 1]?.beat ?? endBeat;
					const fraction = (nextBeat - cur.beat) / endBeat;
					if (fraction <= EPSILON) {
						continue;
					}
					const width = cur.frame
						? CHORD_DIAGRAM_WIDTH
						: cur.text.length * WORDS_CHAR_WIDTH * cur.format.scale;
					floor = Math.max(floor, (width + 12) / fraction + 24);
				}
			}
		}
		return floor;
	}

	/*
	 * Space to hold open before a measure's right barline, so a words directive on the measure's
	 * LAST note fits inside the measure instead of printing across the divider. The directive is
	 * left-anchored at its note's x (see DrawPass.drawWords), and the last note has nothing after
	 * it, so the only room the text has is that note's own share of the width; anything longer
	 * spills over the barline. A directive anchored earlier prints over the notes that follow it,
	 * which is ordinary engraving and needs no room of its own.
	 *
	 * Reserved as a pad rather than as extra note area: stretching the note area feeds most of
	 * the growth to the earlier notes and the anchor slides right along with the barline, so the
	 * overhang barely closes. The pad sits outside what the formatter justifies into, which puts
	 * the space where the text actually needs it.
	 */
	private trailingWordsPad(measures: Measure[], noteSpacing: number): number {
		// The column's last onset, across every part, voice and staff: the whole column is
		// formatted together, so a note in ANY part is room a directive can print over.
		// Compared against onsets rather than against the column's end beat, so a whole-measure
		// rest (which ENDS last but starts at beat 0) isn't mistaken for a note at the barline.
		const words = measures.flatMap((measure) => this.reader.wordsOf(measure));
		if (words.length === 0) {
			return 0;
		}
		let lastOnset = 0;
		for (const measure of measures) {
			for (const voice of this.reader.voicesOf(measure)) {
				for (const chord of voice.chords) {
					lastOnset = Math.max(
						lastOnset,
						this.reader.measureBeatOf(chord.lead) ?? 0,
					);
				}
			}
		}
		let pad = 0;
		for (const { text, lead, format } of words) {
			// A directive naming no note anchors at the measure's first one instead.
			if (
				!lead ||
				(this.reader.measureBeatOf(lead) ?? 0) + EPSILON < lastOnset
			) {
				continue;
			}
			const room = this.noteLogWidth(
				(this.reader.beatsOf(lead) ?? 0) * QUARTER_NOTE_TICKS,
				noteSpacing,
			);
			pad = Math.max(pad, text.length * WORDS_CHAR_WIDTH * format.scale - room);
		}
		return Math.max(0, pad);
	}

	/*
	 * The mirror of {@link trailingWordsPad}: space to hold open after a measure's LEFT barline.
	 * A directive on a TAB note is drawn CENTERED on it (see DrawPass.drawAnnotations), so one on
	 * the measure's first note reaches half its width backwards, across the divider: the notes
	 * before it are in the previous measure and are no room at all. Half the text is what has to
	 * fit; the caller nets off the lead glyphs, which already hold the front of the measure open.
	 *
	 * Only tab-anchored directives count. A notation-stave one is left-anchored at its notehead
	 * and reaches only forward, so it needs nothing here.
	 */
	private leadingWordsPad(parts: Part[], m: number): number {
		// The column's first onset, across every part, voice and staff, matching the last-onset
		// read in trailingWordsPad, so "anchored at the measure's first note" means the same
		// thing on both sides even when one part rests through the downbeat.
		const words = parts.flatMap((part) => {
			const measure = part.measures[m];
			return measure
				? this.reader.wordsOf(measure).map((w) => ({ part, ...w }))
				: [];
		});
		if (words.length === 0) {
			return 0;
		}
		let firstOnset = Number.POSITIVE_INFINITY;
		for (const part of parts) {
			const measure = part.measures[m];
			for (const voice of measure ? this.reader.voicesOf(measure) : []) {
				for (const chord of voice.chords) {
					firstOnset = Math.min(
						firstOnset,
						this.reader.measureBeatOf(chord.lead) ?? 0,
					);
				}
			}
		}
		let pad = 0;
		for (const { part, text, staffNumber, lead, closesBar, format } of words) {
			// A directive naming no note anchors at the measure's first one instead, unless
			// it closes the bar, which ends at the right barline instead.
			if (
				closesBar ||
				(lead && (this.reader.measureBeatOf(lead) ?? 0) > firstOnset + EPSILON)
			) {
				continue;
			}
			if (!this.staves.isTab(part, staffNumber)) {
				continue;
			}
			pad = Math.max(pad, (text.length * WORDS_CHAR_WIDTH * format.scale) / 2);
		}
		return pad;
	}

	/*
	 * The page a paged layout fits its systems onto: the document's when documentLayout
	 * found one, else the config's. Null for any other layout.
	 */
	private pageOf(
		config: Config,
		documentPage: DocumentPage | null,
	): PageFrame | null {
		const layout = config.layout;
		if (layout.type !== 'paged') {
			return null;
		}
		if (documentPage) {
			return {
				width: documentPage.width,
				height: documentPage.height ?? layout.pageHeight,
				marginTop: documentPage.margins.top,
				marginBottom: documentPage.margins.bottom,
				marginLeft: documentPage.margins.left,
				marginRight: documentPage.margins.right,
				// The planner lays the page out at the document's own margins.
				offsetX: 0,
				evenShift: documentPage.evenShift,
			};
		}
		return {
			width: layout.pageWidth,
			height: layout.pageHeight,
			marginTop: layout.margin,
			marginBottom: layout.margin,
			marginLeft: layout.margin,
			marginRight: layout.margin,
			// Laid out with PAGE_MARGIN_X at the sides, then shifted onto the page's margin.
			offsetX: layout.margin - PAGE_MARGIN_X,
			evenShift: 0,
		};
	}

	/*
	 * The layout systems flow in. A paged layout flows like a standard one whose reference width
	 * puts the staves exactly between the page's side margins; the drawer fits its systems onto
	 * pages afterwards. The document's page does the same for a standard layout.
	 */
	private flowOf(
		config: Config,
		page: PageFrame | null,
		documentPage: DocumentPage | null,
	): StandardLayout | PanoramicLayout {
		const layout = config.layout;
		if (layout.type === 'paged') {
			return {
				type: 'standard',
				referenceWidth: page ? page.width - 2 * page.offsetX : 0,
				honorSystemBreaks: layout.honorSystemBreaks,
				documentLayout: layout.documentLayout,
				overflow: layout.overflow,
			};
		}
		if (documentPage && layout.type === 'standard') {
			return { ...layout, referenceWidth: documentPage.width };
		}
		return layout;
	}

	/*
	 * What the document says of each system's height: stave offsets with each gap the
	 * document sets measured from the upper stave's bottom line to the lower one's top line
	 * (a gap it leaves out keeps the planned one), and the distances above the system. Read off
	 * the system's first measure, which the document's `<print>` would lead.
	 */
	private documentSystems(
		parts: Part[],
		systems: readonly (readonly number[])[],
		planned: number[],
		document: DocumentLayout,
		strict: boolean,
	): (DocumentSystem & { staveOffsets: number[] })[] {
		const factory = new StaveFactory(this.signatures, this.staves);
		const rows = parts.flatMap((part, partIndex) =>
			this.staves
				.visibleNumbers(part)
				.map((staffNumber) => ({ part, partIndex, staffNumber })),
		);
		return systems.map((measures) => {
			const first = measures[0] ?? 0;
			// Each row's staff lines relative to its stave's y, as the draw pass will build it.
			const lines = rows.map(({ part, staffNumber }) => {
				const measure = part.measures[first];
				if (!measure) {
					return null;
				}
				const { stave } = factory.create(part, measure, staffNumber, 0, 0, 0);
				return { top: stave.getYForLine(0), bottom: stave.getBottomLineY() };
			});
			const staveOffsets = [planned[0] ?? 0];
			const fixedGaps = [false];
			for (let r = 1; r < rows.length; r++) {
				const row = rows[r];
				const above = lines[r - 1];
				const below = lines[r];
				const distance = row
					? document.staffDistance(first, row.partIndex, row.staffNumber)
					: null;
				const set = distance !== null && above !== null && below !== null;
				const gap =
					set && above && below
						? above.bottom + (distance ?? 0) - below.top
						: (planned[r] ?? 0) - (planned[r - 1] ?? 0);
				staveOffsets.push((staveOffsets.at(-1) ?? 0) + gap);
				fixedGaps.push(strict && set);
			}
			return {
				staveOffsets,
				systemDistance: document.systemDistance(first),
				topSystemDistance: document.topSystemDistance(first),
				lineTop: lines[0]?.top ?? 0,
				startsPage: document.startsPage(first),
				blankPages: document.blankPages(first),
				pageNumber: document.pageNumber(first),
				page: document.pageSize(first),
				strict,
				fixedGaps,
			};
		});
	}

	/** Lay the parts out at the reference width: where every measure box sits, how
	 * staves stack within a system, and how tall/wide the page starts. Depends only on
	 * the music and the options, never on the live container: the finished result is
	 * scaled to fit its container. */
	plan(
		score: Score,
		config: Config,
		images: LoadedImages = LoadedImages.EMPTY,
		measureCache?: LayoutMeasureCache,
	): ScoreLayout {
		return this.begin(score, config, images, measureCache).complete();
	}

	/**
	 * Begin the layout `plan` makes, to place a system at a time (see LayoutPlan): the systems
	 * the first screen of a progressive render needs before the rest of the score is measured.
	 * The plan comes complete where it rests on the whole score: a panoramic line, an
	 * `overflow: 'widen'` page, and a layout following the document's own.
	 */
	begin(
		score: Score,
		config: Config,
		images: LoadedImages = LoadedImages.EMPTY,
		measureCache?: LayoutMeasureCache,
	): LayoutPlan {
		const parts = score.parts;
		// documentLayout: the page, system and staff layout the document asks for. Null when
		// ignored, which leaves every number below exactly as vexml's own.
		const mode =
			config.layout.type === 'panoramic'
				? 'ignore'
				: config.layout.documentLayout;
		const document =
			mode === 'ignore' ? null : this.reader.documentLayoutOf(score);
		const documentPage =
			config.layout.type === 'standard' &&
			config.layout.honorPageLayout === false
				? null
				: (document?.page() ?? null);
		const appearance =
			mode === 'ignore' ? Appearance.NONE : this.reader.appearanceOf(score);
		// The glyphs the document swaps in change what the notes and clefs measure, so the
		// translators the layout and draw passes share take them before anything is measured.
		this.translator.useAppearance(appearance);
		this.signatures.useAppearance(appearance);
		const page = this.pageOf(config, documentPage);
		const layout = this.flowOf(config, page, documentPage);
		const layoutMode = layout.type;
		// Standard lays out at its reference width; panoramic starts there and grows the page
		// to fit its single system. Not const: an overflow: 'widen' layout raises it below,
		// once the breaker has shown how wide the music actually needs the page to be.
		let width =
			layout.type === 'standard' ? layout.referenceWidth : DEFAULT_WIDTH;
		// Panoramic has no wrapping to honor breaks in and grows the page to its content, so
		// it reads as 'allow' with breaks off; neither is consulted outside standard.
		const overflow = layout.type === 'standard' ? layout.overflow : 'allow';
		const honorSystemBreaks =
			layout.type === 'standard' && layout.honorSystemBreaks;
		const noteSpacing = config.noteSpacing;
		const softmaxFactor = config.softmaxFactor;

		// Measures lay left-to-right; every part's staves stack vertically down the page.
		// Staves within a part sit further apart than the gap between parts, so a
		// brace-joined group reads as one instrument. The left margin leaves room for the
		// brace/bracket, which draw left of the stave's x.
		// The document's page margins, when it sets a page, stand in for vexml's own. A paged
		// layout without one keeps PAGE_MARGIN_X here and shifts the drawing onto its page.
		const x = documentPage?.margins.left ?? PAGE_MARGIN_X;
		// A paged layout lays every system out to fit the narrower of the odd and even pages.
		const right =
			documentPage && page
				? documentPage.margins.right + documentPage.evenNarrowing
				: (documentPage?.margins.right ?? PAGE_MARGIN_X);
		// A metronome mark on the first measure sits above the top staff, so give the
		// first system extra headroom when one is present (and room to lift the mark
		// clear of a high first note). Without a tempo the top margin is unchanged.
		// Gap measures carry no directions, so a leading gap defers to the first real
		// measure (whose mark still prints on the first system).
		const gaps = this.configuredGaps.byMeasureIndex();
		const hasTopTempo = parts.some((part) => {
			const measure = part.measures.find((_, m) => !gaps.has(m));
			return (
				measure &&
				(this.reader.tempoOf(measure) || this.reader.modulationOf(measure))
			);
		});
		// The score header (showHeader) stacks above the first system, so it moves down by the
		// header's height and the gap under it; the draw pass hangs the header off its ink.
		const header = HeaderPlan.of(
			config,
			this.reader.headerOf(score),
			this.reader.headerStylesOf(score),
			images,
		);
		const y =
			(hasTopTempo ? PAGE_MARGIN_TOP_WITH_TEMPO : PAGE_MARGIN_TOP) +
			(header && header.height(width) > 0
				? header.height(width) + HEADER_GAP
				: 0);
		const measureCount = Math.max(
			1,
			...parts.map((part) => part.measures.length),
		);
		// Every stave count here goes through the StavePlan, so layout iterates the same
		// visible staves the draw pass does and their offsets stay aligned.
		const totalStaves = parts.reduce(
			(sum, part) => sum + this.staves.visibleNumbers(part).length,
			0,
		);
		// Precompute each stave's y-offset within a system: a within-part gap after
		// every stave except a part's last, which gets the smaller inter-part gap.
		const staveOffsets: number[] = [];
		let offset = 0;
		for (const part of parts) {
			const staves = this.staves.visibleNumbers(part);
			// The wider within-part gap exists so a connector-joined group reads as one
			// instrument. A part whose staves carry no connector (two tab staves, an
			// explicit <part-symbol>none) isn't such a group, so its staves sit at the
			// same even pitch as the parts around them.
			const intra = this.staves.symbolOf(part)
				? INTRA_PART_SPACING
				: INTER_PART_SPACING;
			staves.forEach((_, s) => {
				staveOffsets.push(offset);
				offset += s === staves.length - 1 ? INTER_PART_SPACING : intra;
			});
		}

		// The first system indents to make room for the part labels printed left of the
		// staves; later systems carry abbreviations (or mid-score <print> overrides). 0 when
		// nothing is labelled. Sized to the widest rendered line plus LABEL_GAP so labels
		// right-align just before the stave and the longest still fits inside the margin
		// without clipping.
		const labelMeasureOpts = {
			labelFont: new FontFamilies(config.fonts).textStack,
			documentFonts: config.documentFonts,
		};
		const partLabelWidth = config.showPartLabels
			? Math.max(
					0,
					...parts.map((part) =>
						measureLabelSpansWidth(
							this.reader.partLabelSpansAt(part, 0).name,
							labelMeasureOpts,
						),
					),
				)
			: 0;
		const partLabelIndent =
			partLabelWidth > 0 ? Math.ceil(partLabelWidth) + LABEL_GAP : 0;
		// A <group-name> prints outside the part labels: it names the section the bracket
		// spans, so it can't sit between a part's name and that part's stave. It gets its own
		// column of the indent, sized the same way.
		const groupLabelWidth = config.showPartLabels
			? Math.max(
					0,
					...this.reader
						.partGroups(score)
						.map((group) =>
							measureLabelSpansWidth(group.nameSpans, labelMeasureOpts),
						),
				)
			: 0;
		const labelIndent =
			partLabelIndent +
			(groupLabelWidth > 0 ? Math.ceil(groupLabelWidth) + LABEL_GAP : 0);
		// Systems after the first carry the abbreviations (or mid-score <print> part-name-display /
		// part-abbreviation-display overrides) in the same two columns.
		const maxLaterPartWidth = (part: Part): number => {
			let max = measureLabelSpansWidth(
				this.reader.partLabelSpans(part).abbreviation,
				labelMeasureOpts,
			);
			for (let m = 1; m < part.measures.length; m++) {
				if (!part.measures[m]?.print) {
					continue;
				}
				const at = this.reader.partLabelSpansAt(part, m);
				max = Math.max(
					max,
					measureLabelSpansWidth(at.abbreviation, labelMeasureOpts),
					at.nameHere ? measureLabelSpansWidth(at.name, labelMeasureOpts) : 0,
				);
			}
			return max;
		};
		const abbreviationWidth = config.showPartLabels
			? Math.max(0, ...parts.map(maxLaterPartWidth))
			: 0;
		const groupAbbreviationWidth = config.showPartLabels
			? Math.max(
					0,
					...this.reader
						.partGroups(score)
						.map((group) =>
							measureLabelSpansWidth(group.abbreviationSpans, labelMeasureOpts),
						),
				)
			: 0;
		const abbreviationIndent =
			abbreviationWidth > 0 ? Math.ceil(abbreviationWidth) + LABEL_GAP : 0;
		const laterLabelIndent =
			abbreviationIndent +
			(groupAbbreviationWidth > 0
				? Math.ceil(groupAbbreviationWidth) + LABEL_GAP
				: 0);
		// Nested part-group brackets can reach further left than the default page margin;
		// reserve just enough extra indent so the outermost bracket never clips off the left edge.
		const systemOverhang = this.staves.systemOverhang(
			parts,
			this.reader.partGroups(score),
		);
		const connectorIndent =
			systemOverhang > x ? systemOverhang + CONNECTOR_LEFT_PADDING - x : 0;
		// A system the document indents by its <system-margins> gives its labels that room,
		// widened only when the labels or nested brackets need more. `first` is the system's first measure.
		const indentOf = (systemIndex: number, first: number) =>
			Math.max(
				systemIndex === 0 ? labelIndent : laterLabelIndent,
				document?.systemMargins(first).left ?? 0,
				connectorIndent,
			);
		const rightIndentOf = (first: number) =>
			document?.systemMargins(first).right ?? 0;
		// Reads `width` at call time, so re-running the breaker after 'widen' raises it sees
		// the wider page.
		const usableOf = (systemIndex: number, first: number) =>
			width - x - right - indentOf(systemIndex, first) - rightIndentOf(first);

		// --- Edge gaps -----------------------------------------------------------------
		// A gap before the first measure of music or after the last is an edge gap: a fixed box
		// outside the staves rather than a measure on them. The system's bracket, clef and
		// signatures open on the first measure of music instead, so the box sits left of the
		// bracket; the final barline closes the last, so the box sits right of it. A score of
		// nothing but gaps has no music to stand outside of, so its gaps stay on the staves.
		const music = Array.from({ length: measureCount }, (_, m) => m).filter(
			(m) => !gaps.has(m),
		);
		const firstMusic = music[0];
		const lastMusic = music[music.length - 1];
		const edgeOf = (m: number): MeasureBox['edge'] => {
			if (firstMusic === undefined || lastMusic === undefined) {
				return null;
			}
			if (m < firstMusic) {
				return 'leading';
			}
			return m > lastMusic ? 'trailing' : null;
		};
		const isMusic = (m: number) => edgeOf(m) === null;
		// The edge box's width: fits the card's label/duration and honors minWidth. A trailing
		// edge box adds its left breathing inset (except in legacy mode) to clear the final barline.
		const gapDefaults = config.gapStyle;
		const multiStaff = totalStaves > 1;
		const edgeWidthOf = (m: number) => {
			const gap = gaps.get(m);
			if (!gap) {
				return 0;
			}
			const { appearance } = resolveGapOptions(gap, gapDefaults);
			const inner = Math.max(
				this.gapCardInnerWidth(gap, gapDefaults, multiStaff),
				gap.minWidth ?? 0,
			);
			const trailingInset =
				edgeOf(m) === 'trailing' && appearance !== 'legacy'
					? GAP_CARD_EDGE_INSET
					: 0;
			return inner + trailingInset;
		};
		// Clearance between the last leading card and the first musical measure: clears part
		// labels, brackets/braces plus breathing air (legacy stays flush against the overhang).
		const lastLeading = firstMusic === undefined ? -1 : firstMusic - 1;
		const lastLeadingGap = lastLeading >= 0 ? gaps.get(lastLeading) : undefined;
		const lastLeadingLegacy =
			lastLeadingGap !== undefined &&
			resolveGapOptions(lastLeadingGap, gapDefaults).appearance === 'legacy';
		const leadingGapClearance = Math.max(
			labelIndent,
			lastLeadingLegacy ? systemOverhang : systemOverhang + GAP_CARD_EDGE_INSET,
		);
		const edgeLeadOf = (m: number) =>
			edgeWidthOf(m) +
			(m === lastLeading ? Math.max(0, leadingGapClearance - labelIndent) : 0);
		// Index of a system's first and last measure of music, which open and close it.
		const _musicStartOf = (measures: number[]) =>
			Math.max(0, measures.findIndex(isMusic));
		const _musicEndOf = (measures: number[]) => {
			const i = measures.findLastIndex(isMusic);
			return i === -1 ? measures.length - 1 : i;
		};

		// --- Spacing (content only) ---------------------------------------------------
		// A measure's note area is a pure function of its music: an `ideal` width (the sum of its
		// notes' logarithmic widths: noteSpacing per quarter, sub-linear in duration) and a `min`
		// width (vexflow's collision-free minimum, floored at BASE_VOICE_WIDTH). More notes mean a
		// wider measure; a long note adds only a little, so identical content is identically wide
		// everywhere.
		// The measures a <multiple-rest> swallows get no box at all, so they take no width, force
		// no break, and are skipped by the draw pass: the run's lead measure stands for all of
		// them (see ScoreReader.multiRestsOf).
		const { leads: multiRestLeads, hidden: multiRestHidden } =
			this.reader.multiRestsOf(parts);
		// A mid-score gap has no notes to size it: floor its inner width at the label/floor
		// estimate plus breathing insets for cutaway cards/pills (flush presets stay un-inset).
		const gapAreaOf = (gap: Gap): NoteArea => {
			const { appearance } = resolveGapOptions(gap, gapDefaults);
			const insets =
				appearance === 'card' || appearance === 'pill'
					? GAP_CARD_MID_INSET * 2
					: 0;
			const innerMin = this.gapCardInnerWidth(gap, gapDefaults, multiStaff);
			const min = Math.max(BASE_VOICE_WIDTH, innerMin + insets);
			const ideal = Math.max(min, (gap.minWidth ?? 0) + insets);
			return { min, ideal };
		};
		const staveSpecsOf = (m: number): StaveSpec[] => {
			const staves: StaveSpec[] = [];
			for (const part of parts) {
				const measure = part.measures[m];
				if (!measure) {
					continue;
				}
				const staffNumbers = this.staves.visibleNumbers(part);
				// Only actual width measurements need cross-staff stems. The
				// forecast uses beat counts and never builds any tickables.
				let stems: ReturnType<typeof crossStaffStems> | undefined;
				const stemOf: NonNullable<VoiceTickablesOptions['stemOf']> = (lead) => {
					stems ??= crossStaffStems(
						this.reader,
						measure,
						staffNumbers,
						config.crossStaffBeaming,
					);
					return stems.get(lead);
				};
				for (const staffNumber of staffNumbers) {
					const clef = measure.getClef(staffNumber);
					const voices = this.reader.staffVoices(measure, staffNumber);
					if (voices.length > 0) {
						const clefName = clef ? this.signatures.clefName(clef) : 'treble';
						const midClefs = this.signatures.midClefSpecs(
							this.reader.midClefsOf(measure, staffNumber),
						);
						staves.push({
							voices,
							stemOf,
							clef: clefName,
							meterFloor: this.reader.meterFloor(measure, staffNumber),
							isTab: this.staves.isTab(part, staffNumber),
							tuning: this.staves.tuningAt(part, measure, staffNumber),
							barlines: this.reader.midBarlinesOf(measure),
							staffSpace:
								(STAVE_LINE_DISTANCE *
									StaveFactory.staffSizing(measure, staffNumber).size) /
								100,
							staffLines: StaveFactory.effectiveStaveLines(
								measure,
								staffNumber,
							),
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
						});
					}
				}
			}
			return staves;
		};
		// What a rule reads off the document for measure `m`, read once: the forecast asks again
		// for every measure past the draw after each system (see LazyLayoutPlan.forecast).
		const perMeasure = <T>(read: (m: number) => T) => {
			const values = new Map<number, T>();
			return (m: number): T => {
				if (!values.has(m)) {
					values.set(m, read(m));
				}
				return values.get(m) as T;
			};
		};
		// A multirest lead holds one whole rest, which would size it like any empty bar: floor its
		// minimum at MULTI_REST_MIN_WIDTH so tight systems stay compact, and scale its ideal width
		// gently with bar count so longer rests read wider than shorter ones when space allows
		// (Behind Bars p. 565).
		const floorOf = perMeasure((m) =>
			Math.max(
				multiRestLeads.has(m) ? MULTI_REST_MIN_WIDTH : BASE_VOICE_WIDTH,
				gaps.has(m)
					? 0
					: this.spreadHarmonyFloor(
							parts.flatMap((part) => part.measures[m] ?? []),
						),
			),
		);
		const multiRestIdealOf = (m: number): number => {
			const count = multiRestLeads.get(m);
			if (count === undefined) {
				return 0;
			}
			return (
				MULTI_REST_MIN_WIDTH *
				(1 + MULTI_REST_COUNT_RATIO * Math.log2(Math.max(2, count) / 2))
			);
		};
		const withMultiRestIdeal = (m: number, area: NoteArea): NoteArea => {
			const ideal = multiRestIdealOf(m);
			return ideal > area.ideal ? { min: area.min, ideal } : area;
		};
		// Measured once each, when the plan reaches the measure: building a measure's tickables is
		// most of the plan's cost, so a plan made a system at a time measures only what it places
		// (see LazyLayoutPlan). A measure past the end of a short part falls back to an empty bar.
		const memoized = (measure: (m: number) => NoteArea) => {
			const areas = new Map<number, NoteArea>();
			return (m: number): NoteArea => {
				let area = areas.get(m);
				if (!area) {
					const gap = gaps.get(m);
					// An edge gap's box is all lead (see edgeLeadOf): nothing to stretch.
					if (!isMusic(m)) {
						area = { min: 0, ideal: 0 };
					} else if (gap) {
						area = gapAreaOf(gap);
					} else {
						area = measure(m);
					}
					areas.set(m, area);
				}
				return area;
			};
		};
		const measuredAreaOf = memoized((m) => {
			const cached =
				measureCache && !measureCache.dirty?.has(m)
					? measureCache.reuse?.get(m)
					: undefined;
			const area =
				cached ??
				withMultiRestIdeal(
					m,
					this.measureNoteArea(staveSpecsOf(m), {
						floor: floorOf(m),
						noteSpacing,
						softmaxFactor,
					}),
				);
			measureCache?.collected.set(m, area);
			return area;
		});
		// The same, estimated from the beats alone (see estimateNoteArea), for the forecast of
		// the measures the plan has not reached.
		const estimateOf = memoized((m) =>
			withMultiRestIdeal(
				m,
				this.estimateNoteArea(staveSpecsOf(m), floorOf(m), noteSpacing),
			),
		);
		// Following the document, a measure the document gives a width takes it, fixed: the
		// requested width less its lead (so a system-starting measure's clef and key come out of
		// it), never narrower than its collision-free minimum unless strict.
		const documentWidthOf = perMeasure((m): number | null => {
			const widths =
				mode === 'ignore' || gaps.has(m)
					? []
					: parts.flatMap((part) => {
							const measure = part.measures[m];
							const width = measure
								? this.reader.measureWidthOf(measure)
								: null;
							return width === null ? [] : [width];
						});
			return widths.length === 0 ? null : Math.max(...widths);
		});
		const areaOf = (m: number, systemStart = false): NoteArea => {
			const area = measuredAreaOf(m);
			const documentWidth = documentWidthOf(m);
			if (documentWidth === null) {
				return area;
			}
			const requested = documentWidth - leadOf(m, systemStart);
			const width =
				mode === 'strict' ? requested : Math.max(area.min, requested);
			return { min: width, ideal: width, fixed: true };
		};

		// The closing strokes extend into the measure. Reserve their space even when
		// the note area is squeezed to its minimum.
		const lastDrawn = music.findLast((m) => !multiRestHidden.has(m));
		const closingPadOf = (m: number): number => {
			const count = multiRestLeads.get(m);
			const end =
				count && count > 1 ? Math.min(m + count - 1, measureCount - 1) : m;
			const bars = parts[0]?.measures[end]?.barlines ?? [];
			const style =
				bars.find((bar) => bar.location === 'right')?.barStyle ?? null;
			const repeatEnd = bars.some((bar) => bar.repeat === 'backward');
			if (!repeatEnd && !drawsFinalBarline(style, m === lastDrawn, repeatEnd)) {
				return 0;
			}
			const spacings = parts.flatMap((part) => {
				const measure = part.measures[m];
				return measure
					? this.staves.visibleNumbers(part).map((staff) => {
							const { size } = StaveFactory.staffSizing(measure, staff);
							const spacing = this.staves.isTab(part, staff)
								? TAB_LINE_DISTANCE
								: STAVE_LINE_DISTANCE;
							return (spacing * size) / 100;
						})
					: [];
			});
			const spacing = Math.max(0, ...spacings);
			return Math.max(
				0,
				repeatEnd
					? repeatEndPadding(spacing, appearance)
					: finalBarlineInset(spacing, appearance),
			);
		};
		// Budget both the closing ink and a last-note directive alongside the leads.
		const pads = Array.from({ length: measureCount }, (_, m) =>
			gaps.has(m)
				? 0
				: closingPadOf(m) +
					this.trailingWordsPad(
						parts.flatMap((part) => part.measures[m] ?? []),
						noteSpacing,
					),
		);
		const padOf = (m: number) => pads[m] ?? 0;

		// The same for the front of the measure (see leadingWordsPad).
		const leadingPads = Array.from({ length: measureCount }, (_, m) =>
			gaps.has(m) ? 0 : this.leadingWordsPad(parts, m),
		);

		// Lead = glyphs a stave prints before its notes. Clef (+ key, when present)
		// repeats at every system start; the time signature prints once at the piece
		// start; mid-system measures carry only a barline, plus a smaller clef when the
		// clef changes there (draw's buildStave redraws it: budget the room or the
		// change clef eats into the note area).
		// ponytail: fixed, deliberately generous estimates so notes never collide with
		// the glyphs; measure stave.getNoteStartX() if exact alignment is ever needed.
		const hasTimeChangeAt = perMeasure(
			(m) =>
				m > 0 &&
				m < measureCount &&
				parts.some((part) =>
					this.staves.visibleNumbers(part).some((staffNumber) => {
						if (this.staves.isTab(part, staffNumber)) {
							return false;
						}
						const time = part.measures[m]?.getTime(staffNumber) ?? null;
						const spec = this.signatures.timeSignatureKey(time);
						const prev = this.reader.timeAtEndOf(
							part.measures[m - 1],
							staffNumber,
						);
						const prevSpec =
							this.signatures.timeSignatureKey(prev) ??
							(m - 1 === (firstMusic ?? 0) && !prev ? '4/4' : null);
						return (
							spec !== null &&
							time?.getAttribute('print-object') !== 'no' &&
							spec !== prevSpec
						);
					}),
				),
		);
		const extendedTimeWidthAt = perMeasure((m) => {
			if (m >= measureCount) {
				return 0;
			}
			let max = 0;
			for (const part of parts) {
				for (const staffNumber of this.staves.visibleNumbers(part)) {
					if (this.staves.isTab(part, staffNumber)) {
						continue;
					}
					const time = part.measures[m]?.getTime(staffNumber) ?? null;
					if (!time || time.getAttribute('print-object') === 'no') {
						continue;
					}
					const extended = this.signatures.extendedTimeSpec(time);
					if (extended) {
						const measure = part.measures[m];
						const ratio = measure
							? StaveFactory.staffSizing(measure, staffNumber).scaling / 100
							: 1;
						const sig = new ExtendedTimeSignature(extended);
						sig.applyScale(ratio);
						max = Math.max(max, sig.getWidth() + 12);
					}
				}
			}
			return max;
		});
		// A theoretical key's double flats are wider than the flats LEAD_KEY budgets for.
		const keyExtraAt = perMeasure((m) => {
			let doubles = 0;
			for (const part of parts) {
				for (const staffNumber of this.staves.visibleNumbers(part)) {
					const key = part.measures[m]?.getKey(staffNumber) ?? null;
					doubles = Math.max(doubles, doubleFlatCount(key?.fifths ?? null));
				}
			}
			return doubles * LEAD_KEY_DOUBLE_FLAT;
		});
		const leadFull = perMeasure((m) => {
			// Per STAVE, not per part: the staves of one part can carry different keys
			// (staves_different_keys), so a part whose first stave is in C still needs the
			// key's width budgeted when its second stave is not.
			const hasKey = parts.some((part) =>
				this.staves
					.visibleNumbers(part)
					.some(
						(staffNumber) =>
							this.reader.keyIdentity(
								part.measures[m]?.getKey(staffNumber) ?? null,
							) !== null,
					),
			);
			return (
				LEAD_BARLINE +
				LEAD_CLEF +
				(hasKey ? LEAD_KEY + keyExtraAt(m) : 0) +
				(m === (firstMusic ?? 0) || hasTimeChangeAt(m)
					? Math.max(LEAD_TIME, extendedTimeWidthAt(m))
					: 0)
			);
		});
		const hasKeyChangeAt = perMeasure(
			(m) =>
				m > 0 &&
				m < measureCount &&
				parts.some((part) =>
					this.staves.visibleNumbers(part).some((staffNumber) => {
						if (this.staves.isTab(part, staffNumber)) {
							return false;
						}
						const key = part.measures[m]?.getKey(staffNumber) ?? null;
						if (key?.getAttribute('print-object') === 'no') {
							return false;
						}
						const prevKey = this.reader.keyAtEndOf(
							part.measures[m - 1],
							staffNumber,
						);
						return (
							this.reader.keyIdentity(key) !== this.reader.keyIdentity(prevKey)
						);
					}),
				),
		);
		const hasForwardRepeatAt = perMeasure((m) =>
			(parts[0]?.measures[m]?.barlines ?? []).some(
				(bar) => bar.repeat === 'forward',
			),
		);
		const hasBackwardRepeatAt = perMeasure((m) =>
			(parts[0]?.measures[m]?.barlines ?? []).some(
				(bar) => bar.repeat === 'backward',
			),
		);
		const drawsForwardRepeatAt = (m: number, systemStart: boolean) =>
			hasForwardRepeatAt(m) && (systemStart || !hasBackwardRepeatAt(m - 1));
		const hasClefChange = (m: number, afterBarline: boolean) =>
			m > 0 &&
			m < measureCount &&
			parts.some((part) =>
				this.staves.visibleNumbers(part).some((staffNumber) => {
					if (this.staves.isTab(part, staffNumber)) {
						return false;
					}
					const clef = part.measures[m]?.getClef(staffNumber) ?? null;
					if (!clef || clef.getAttribute('print-object') === 'no') {
						return false;
					}
					const isAfter =
						clef.getAttribute('after-barline') === 'yes' ||
						gaps.has(m - 1) ||
						(hasBackwardRepeatAt(m - 1) &&
							clef.getAttribute('after-barline') !== 'no');
					if (isAfter !== afterBarline) {
						return false;
					}
					return this.signatures.isClefChange(
						clef,
						// End of the previous measure, matching buildStave: a change
						// stated inside it is not restated at this barline.
						this.reader.clefAtEndOf(part.measures[m - 1], staffNumber),
					);
				}),
			);
		const afterBarlineClefAt = perMeasure((m) => hasClefChange(m, true));
		const openingCueClefAt = perMeasure((m) =>
			parts.some((part) =>
				this.staves.visibleNumbers(part).some((staffNumber) => {
					if (this.staves.isTab(part, staffNumber)) {
						return false;
					}
					const clef = part.measures[m]?.getClef(staffNumber) ?? null;
					return (
						clef?.getAttribute('additional') === 'yes' &&
						clef.getAttribute('print-object') !== 'no'
					);
				}),
			),
		);
		const trailingClefChangeAt = perMeasure(
			(m) => !gaps.has(m + 1) && hasClefChange(m + 1, false),
		);
		const cautionaryKeyPadAt = perMeasure((m) => {
			if (m + 1 >= measureCount || gaps.has(m + 1)) {
				return 0;
			}
			let max = 0;
			for (const part of parts) {
				const measure = part.measures[m];
				const next = part.measures[m + 1];
				if (!measure || !next) {
					continue;
				}
				for (const staffNumber of this.staves.visibleNumbers(part)) {
					if (this.staves.isTab(part, staffNumber)) {
						continue;
					}
					const key = next.getKey(staffNumber);
					if (!key || key.getAttribute('print-object') === 'no') {
						continue;
					}
					const spec = this.signatures.vexflowKeySpec(key);
					if (!spec) {
						continue;
					}
					const prevKey = this.reader.keyAtEndOf(measure, staffNumber);
					if (
						this.reader.keyIdentity(key) === this.reader.keyIdentity(prevKey)
					) {
						continue;
					}
					const nextClef = next.getClef(staffNumber);
					if (
						this.signatures.customKeyAccidentals(
							key,
							nextClef ? this.signatures.clefName(nextClef) : 'treble',
						).length > 0
					) {
						continue;
					}
					const cancel = this.signatures.keyCancel(key, prevKey, true);
					const endClef = this.reader.clefAtEndOf(measure, staffNumber);
					const sig = new CancellingKeySignature(
						spec,
						cancel?.spec,
						endClef ? this.signatures.clefName(endClef) : 'treble',
						cancel?.location === 'right',
					);
					sig.format();
					const w = sig.getWidth();
					if (w > 0) {
						const { size, scaling } = StaveFactory.staffSizing(
							measure,
							staffNumber,
						);
						const ratio = scaling / 100;
						const spacing = (STAVE_LINE_DISTANCE * size) / 100;
						const barStyle =
							(parts[0]?.measures[m]?.barlines ?? []).find(
								(bar) => bar.location === 'right',
							)?.barStyle ?? null;
						const doubleBarExtra =
							barStyle === 'light-light'
								? thinDoubleInset(spacing, appearance) + spacing * 0.6
								: 0;
						max = Math.max(max, w * Math.max(1, ratio) + 12 + doubleBarExtra);
					}
				}
			}
			return max;
		});
		const cautionaryTimePadAt = perMeasure((m) => {
			if (gaps.has(m + 1) || !hasTimeChangeAt(m + 1)) {
				return 0;
			}
			return Math.max(LEAD_TIME, extendedTimeWidthAt(m + 1));
		});
		// Behind Bars p. 447: when a melisma extender starts on the last note of a system,
		// reserve room before the closing barline so the beginning of the extender is visible.
		const systemEndExtenderPadAt = perMeasure((m) => {
			for (const part of parts) {
				const measure = part.measures[m];
				if (!measure) {
					continue;
				}
				const chords = measure.chords.filter(
					(c) => !c.lead.isRest && !c.lead.isGrace,
				);
				const last = chords.at(-1);
				if (
					last?.notes.some((note) =>
						this.reader
							.lyricsOf(note)
							.some((l) => l.extend && l.extendType === 'start'),
					)
				) {
					return 18;
				}
			}
			return 0;
		});
		// The measure's fixed width: everything that isn't note area. Lead glyphs at the front,
		// trailing-directive, before-barline clef, and system-end cautionary key/time room at the back.
		const leadGlyphs = (m: number, systemStart: boolean) =>
			(systemStart
				? leadFull(m) + (openingCueClefAt(m) ? LEAD_CLEF_CHANGE : 0)
				: LEAD_BARLINE +
					(afterBarlineClefAt(m) ? LEAD_CLEF_CHANGE : 0) +
					(hasKeyChangeAt(m) ? LEAD_KEY + keyExtraAt(m) : 0) +
					(hasTimeChangeAt(m)
						? Math.max(LEAD_TIME, extendedTimeWidthAt(m))
						: 0)) +
			(drawsForwardRepeatAt(m, systemStart) ? LEAD_REPEAT_BEGIN : 0);
		// A leading directive prints over the lead glyphs' room, so only the part of it those
		// glyphs don't already cover is reserved: a measure opening with a clef and a key
		// usually needs nothing extra.
		const leadingPadOf = (m: number, systemStart: boolean) =>
			Math.max(0, (leadingPads[m] ?? 0) - leadGlyphs(m, systemStart));
		const leadOf = (m: number, systemStart: boolean, systemEnd = false) =>
			isMusic(m)
				? leadGlyphs(m, systemStart) +
					padOf(m) +
					(trailingClefChangeAt(m) ? LEAD_CLEF_CHANGE : 0) +
					(systemEnd
						? cautionaryKeyPadAt(m) +
							cautionaryTimePadAt(m) +
							systemEndExtenderPadAt(m)
						: 0) +
					leadingPadOf(m, systemStart)
				: edgeLeadOf(m);

		const measureDistanceOf = (m: number) =>
			this.reader.measureDistanceOf(score, m);

		// A system's width at each of the two note-area sizes, for 'widen' below: `ideal` is what
		// it wants. Leads are fixed glyph widths.
		const spanOf = (measures: readonly number[], isLast: boolean) => {
			const start = Math.max(0, measures.findIndex(isMusic));
			const end = measures.findLastIndex(isMusic);
			return measures.reduce(
				(sum, m, i) =>
					sum +
					leadOf(m, i === start, i === end && !isLast) +
					(i > start && !edgeOf(m) ? measureDistanceOf(m) : 0) +
					areaOf(m, i === start).ideal,
				0,
			);
		};

		// --- Breaks and placement -----------------------------------------------------
		// The plan breaks the measures into systems and places them, a system at a time or whole
		// (see LazyLayoutPlan); the rules are everything above, read per measure.
		const rules: LayoutRules = {
			layoutMode,
			overflow,
			strict: mode === 'strict',
			maxSystemFill: config.maxSystemFill,
			minLastSystemFill: config.minLastSystemFill,
			stretchSingleSystem: config.stretchSingleSystem,
			// Read at call time, so re-running the plan after 'widen' raises it sees the wider page.
			get width() {
				return width;
			},
			measureCount,
			hidden: multiRestHidden,
			left: x,
			right,
			lastLeading,
			labelIndent,
			systemOverhang,
			leadingGapClearance,
			base: {
				measureCount,
				totalStaves,
				staveOffsets,
				top: y,
				systemGap: config.systemSpacing,
				appearance,
				page,
				floorHeight: y + offset + PAGE_MARGIN_BOTTOM,
				softmaxFactor,
				labelIndent,
				partLabelIndent,
				laterLabelIndent,
				abbreviationIndent,
			},
			// A <print new-system="yes"/> forces a break before the measure regardless of width,
			// unless honorSystemBreaks is off. So does a new page: its first measure necessarily
			// starts a system, whether or not the exporter also said so.
			printOf: perMeasure((m) => {
				const print = parts.map((part) => part.measures[m]?.print);
				return {
					forcedBreak:
						honorSystemBreaks && print.some((p) => p?.newSystem || p?.newPage),
					keepsLine:
						honorSystemBreaks && print.some((p) => p?.systemBreak === 'no'),
				};
			}),
			isMusic,
			edgeOf,
			edgeWidthOf,
			areaOf,
			estimateOf,
			leadOf,
			padOf,
			leadingPadOf,
			indentOf,
			rightIndentOf,
			usableOf,
			measureDistanceOf,
		};
		// Planned whole when the plan rests on what only the whole score tells: a panoramic line
		// is one system, 'widen' re-breaks everything at the width the systems ask for, and a
		// layout following the document sizes its page by its deepest system.
		if (layoutMode !== 'panoramic' && overflow !== 'widen' && !document) {
			return new LazyLayoutPlan(rules);
		}
		let plan = new LazyLayoutPlan(rules);
		plan.complete();

		// 'widen': grow the page until every system fits at its ideal spacing, then re-break
		// at the new width. Widening only ever removes wraps, and a system the breaker itself
		// ended is already bounded by maxSystemFill, so each pass leaves less to fix than the
		// last and this settles: two passes for a typical score.
		// ponytail: capped at 4 passes rather than proving convergence; the loop exits early
		// on the pass that needs no growth, so the cap only bites on pathological input.
		if (overflow === 'widen') {
			for (let pass = 0; pass < 4; pass++) {
				const systems = plan.systemMeasures();
				const needed = Math.max(
					width,
					...systems.map(
						(measures, systemIndex) =>
							spanOf(measures, systemIndex === systems.length - 1) +
							x +
							right +
							indentOf(systemIndex, measures[0] ?? 0) +
							rightIndentOf(measures[0] ?? 0),
					),
				);
				if (needed <= width) {
					break;
				}
				width = needed;
				plan = new LazyLayoutPlan(rules);
				plan.complete();
			}
		}

		const planned = plan.complete();
		// The document's vertical layout, per system: its stave gaps and the distance above it.
		if (document) {
			const documentSystems = this.documentSystems(
				parts,
				plan.systemMeasures(),
				staveOffsets,
				document,
				mode === 'strict',
			);
			planned.systemStaveOffsets = new Map(
				documentSystems.map((system, s) => [s, system.staveOffsets]),
			);
			planned.documentSystems = documentSystems.map(
				({ staveOffsets: _, ...system }) => system,
			);
			// The deepest system sets the floor: the trailing gap the planned offsets end on,
			// past the last stave of whichever system reaches furthest down.
			const lastPlanned = staveOffsets.at(-1) ?? 0;
			const deepest = Math.max(
				lastPlanned,
				...documentSystems.map((system) => system.staveOffsets.at(-1) ?? 0),
			);
			planned.floorHeight =
				y + offset + (deepest - lastPlanned) + PAGE_MARGIN_BOTTOM;
		}
		return new WholeLayoutPlan(planned);
	}
}

/** What the document says sits above one system, in px (see LayoutPlanner.documentSystems). */
export type DocumentSystem = {
	/** From the bottom line of the system above to this one's top line; null when unset. */
	systemDistance: number | null;
	/** From the page's top margin to this system's top line, when it opens a page. */
	topSystemDistance: number | null;
	/** The top stave's top line, relative to the stave's y. */
	lineTop: number;
	/** Whether the document starts a page with this system (`<print new-page="yes">`). */
	startsPage: boolean;
	/** Blank pages the document leaves before the page this system starts. */
	blankPages: number;
	/** Explicit `<print page-number="...">` label on this system's page, or null when unset. */
	pageNumber?: string | null;
	/** The page this system opens, where its `<print>` page-layout sets the page's own height or
	 * vertical margins (paged layouts only); null otherwise. */
	page: PageSize | null;
	/** documentLayout 'strict': the system distance is kept even where the music runs into
	 * the system above. */
	strict: boolean;
	/** Per stave row, whether the gap above it is the document's, kept as set ('strict'); the
	 * music opens every other gap it would print through. */
	fixedGaps: boolean[];
};

/** A paged layout's page, in score px. */
export type PageFrame = {
	width: number;
	height: number;
	marginTop: number;
	marginBottom: number;
	marginLeft?: number;
	marginRight?: number;
	/** How far right the drawing shifts to sit on the page. */
	offsetX: number;
	/** How far right an even page's systems sit from an odd page's, when the document gives
	 * even pages margins of their own. */
	evenShift: number;
};

/** A measure's placed box within its system. */
export type MeasureBox = {
	x: number;
	width: number;
	/** Part of `width` held open before the right barline for a words directive on the
	 * measure's last note (see LayoutPlanner.trailingWordsPad); the notes format into the
	 * rest. 0 for measures with no such directive. */
	trailingPad: number;
	/** Part of `width` held open after the left barline for a CENTERED words directive on the
	 * measure's first note (see LayoutPlanner.leadingWordsPad); the notes start after it.
	 * 0 for measures with no such directive. */
	leadingPad: number;
	systemIndex: number;
	/** First / last measure of its system that is music: a leading or trailing gap is not. */
	isSystemStart: boolean;
	isSystemEnd: boolean;
	/** True when `<print><measure-layout><measure-distance>` separated this measure from the previous one. */
	hasLeadingGap?: boolean;
	/** A gap before the score's first measure ('leading') or after its last ('trailing'):
	 * drawn as a box outside the staves, `x`/`width` being exactly that box. Null for every
	 * other measure, gaps between measures included. */
	edge: 'leading' | 'trailing' | null;
};

/** Where everything goes: parts laid out at a reference width, ready for the draw
 * pass. Pure geometry: no vexflow drawing happens here. */
export type ScoreLayout = {
	measureCount: number;
	totalStaves: number;
	boxes: MeasureBox[];
	/** Each stave's y-offset within a system, indexed by global stave row. The planned
	 * spacing (from the fixed constants) and the floor no system goes below. */
	staveOffsets: number[];
	/** What each system actually needs once drawn, indexed by system (see
	 * SpillResolver.spacedOffsets), which the draw fills in. Before it, the document's own stave
	 * gaps when documentLayout follows the document, else empty: a system missing from it uses
	 * the planned offsets. */
	systemStaveOffsets: Map<number, number[]>;
	/** The document's vertical layout per system, indexed by system; absent unless
	 * documentLayout follows the document. */
	documentSystems?: DocumentSystem[];
	/** The document's engraving sizes when documentLayout follows the document, else
	 * Appearance.NONE. */
	appearance: Appearance;
	/** The page a paged layout fits its systems onto; null for any other layout. */
	page: PageFrame | null;
	/** Top margin: the first system's y. */
	top: number;
	/** Vertical gap between stacked systems. */
	systemGap: number;
	/** Page width (reference width, or content width in panoramic). */
	width: number;
	/** Left space reserved on the first system for part labels AND any <part-group> names
	 * printed outside them (0 when nothing is labelled). Where draw places the names. */
	labelIndent: number;
	/** The part-label column alone, out of `labelIndent`: names right-align against the
	 * staves inside it, and a group name right-aligns against ITS left edge. 0 when no
	 * <part-group> declares a <group-name>, in which case it equals labelIndent. */
	partLabelIndent: number;
	/** The same two columns on every system after the first, holding the abbreviations:
	 * the whole indent, and the part-abbreviation column alone. 0 when nothing has one. */
	laterLabelIndent: number;
	abbreviationIndent: number;
	/** Starting page height, before the draw pass grows it for deep ledger lines. */
	floorHeight: number;
	/** Resolved spacing curve, shared by this measurement and the draw pass so the
	 * drawn notes land where the spacing was computed for. */
	softmaxFactor: number;
};

/** The two widths a measure's note area can take. `ideal` is what the spacing curve wants;
 * `min` is the hard floor below which the notes no longer fit. Layout squeezes between them
 * and never past `min`, so no configuration can produce a system with cut-off notes. */
export type NoteAreaOptions = {
	floor: number;
	noteSpacing: number;
	softmaxFactor: number;
};

export type NoteArea = {
	min: number;
	ideal: number;
	fixed?: boolean;
};

/** Per-measure NoteArea cache so live edits re-measure only edited measures. */
export interface LayoutMeasureCache {
	readonly reuse?: ReadonlyMap<number, NoteArea>;
	readonly dirty?: ReadonlySet<number>;
	readonly collected: Map<number, NoteArea>;
}

/** One stave's inputs to the note-area measurement: the voices to size plus the
 * clef/meter/tab context that shapes their tickables. */
type StaveSpec = {
	voices: StaffVoice[];
	stemOf: NonNullable<VoiceTickablesOptions['stemOf']>;
	clef: string;
	meterFloor: number;
	isTab: boolean;
	/** Open-string pitches of a tab staff; null for a notation staff (see stringTuning). */
	tuning: number[] | null;
	/** Mid-measure dividers (see ScoreReader.midBarlinesOf): they take horizontal room, so
	 * the measured width has to include the same BarNotes the draw pass inserts. */
	barlines: { beat: number; style: string }[];
	/** Mid-measure clef changes (see ScoreReader.midClefsOf): the small ClefNotes they insert
	 * take horizontal room too, and they re-aim the notes after them. */
	midClefs: MidClefSpec[];
	/** Mid-measure key changes (see ScoreReader.midKeysOf). */
	midKeys: MidKeySpec[];
	/** Mid-measure time changes (see ScoreReader.midTimesOf). */
	midTimes: MidTimeSpec[];
	staffSpace: number;
	staffLines: number;
};
