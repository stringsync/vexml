import type { Clef, Key, Measure, Part, Time } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Barline,
	Font,
	MultiMeasureRest,
	type RenderContext,
	type Stave,
	StaveModifierPosition,
	TimeSignature,
} from 'vexflow/core';
import type { Appearance } from './appearance';
import {
	BAR_STYLE_TYPES,
	type BarlineDecoration,
	type VoltaDecoration,
} from './barline-translator';
import { closingBarlineInset, repeatEndInset } from './barline-widths';
import type { CollisionResolver } from './collision-resolver';
import type { Gap, MeasureNumbering } from './config';
import {
	MULTI_REST_MAX_SYMBOL_COUNT,
	MULTI_REST_PADDING,
	VOLTA_LABEL_DROP,
	VOLTA_STAVE_GAP,
} from './constants';
import { colorBarline } from './document-barline';
import { EndingVolta } from './ending-volta';
import { ExtendedTimeSignature } from './extended-time-signature';
import type { Gaps } from './gaps';
import type { NoteGlyph } from './geometry-collector';
import { GroupTimeSignature } from './group-time-signature';
import { MeasureNumberPlan } from './measure-number-plan';
import type { MeasureStyleMark, PartGroup, ScoreReader } from './score-reader';
import type { KeyCancel, SignatureTranslator } from './signature-translator';
import type { SpillTracker } from './spill-tracker';
import { scaleTimeSignature, staveRatio } from './staff-key-signature';
import { StaveFactory } from './stave-factory';
import type { StavePlan, SystemStavePlan } from './stave-plan';

/*
 * Builds one measure-column stave at a time: the vexflow Stave/TabStave placed at its
 * row, with its clefs, key and time signatures, begin/end barlines, repeat signs, volta
 * bracket, measure number and tab sizing, plus the consolidated multi-bar rest a
 * <multiple-rest> lead draws over it. The stave comes back unqueued and undrawn: the
 * driver draws the whole column at once so a repeat sign can be aligned across staves
 * that reserve different opening widths. One instance lives and dies with its DrawPass.
 */
export class StaveBuilder {
	private readonly parts: Part[];
	private readonly partGroups: PartGroup[];
	private readonly groupTimeSpans: ReadonlyArray<{
		fromPart: number;
		toPart: number;
	}>;
	private readonly totalStaves: number;
	private readonly measureNumbers: MeasureNumberPlan;
	private readonly textColor: string;
	private readonly staveOffsets: number[];
	private readonly systemStaveOffsets:
		| ReadonlyMap<number, number[]>
		| undefined;
	private readonly voltaLifts: ReadonlyMap<number, number>;
	private readonly appearance: Appearance;
	private readonly signatures: SignatureTranslator;
	private readonly reader: ScoreReader;
	private readonly staves: StavePlan;
	private readonly context: RenderContext;
	private readonly collisionResolver: CollisionResolver;
	private readonly spill: SpillTracker;
	// Document measure index -> the gap spec rendered there (empty when config has none).
	private readonly gaps: ReadonlyMap<number, Gap>;
	// Lead measure index -> the number of measures its <multiple-rest> consolidates.
	private readonly multiRests: ReadonlyMap<number, number>;
	// Lead measure indexes whose <multiple-rest> draws old-style rest symbols, not the bar.
	private readonly multiRestSymbols: ReadonlySet<number>;
	// Whether TAB staves draw rhythm stems (enables time signatures on standalone TAB).
	private readonly tabStems: boolean;
	// The stave itself and the clef/key a system opens with, shared with the sticky fold.
	private readonly factory: StaveFactory;

	constructor(opts: StaveBuilderOptions) {
		const { reader, staves } = opts;
		this.signatures = opts.signatures;
		this.reader = reader;
		this.staves = staves;
		this.context = opts.context;
		this.collisionResolver = opts.collisionResolver;
		this.spill = opts.spill;
		this.parts = opts.parts;
		this.partGroups = opts.partGroups;
		this.groupTimeSpans = opts.groupTimeSpans;
		this.totalStaves = opts.totalStaves;
		this.measureNumbers = new MeasureNumberPlan(reader, staves, opts.parts, {
			mode: opts.measureNumbering,
		});
		this.textColor = opts.textColor;
		this.staveOffsets = opts.staveOffsets;
		this.systemStaveOffsets = opts.systemStaveOffsets;
		this.voltaLifts = opts.voltaLifts;
		this.appearance = opts.appearance;
		this.gaps = opts.gaps.byMeasureIndex();
		// <multiple-rest> runs: the lead measure draws the consolidated bar instead of its own
		// notes, and the measures it swallows have no box (the layout planner dropped them), so
		// the measure loop skips them without any extra guard here.
		const multiRests = this.reader.multiRestsOf(this.parts);
		this.multiRests = multiRests.leads;
		this.multiRestSymbols = multiRests.symbols;
		this.tabStems = opts.tabStems ?? false;
		this.factory = new StaveFactory(this.signatures, staves);
	}

	/*
	 * The cancel of a key change at `next` that prints before the barline, so at the end of
	 * `measure`, the measure before it; null when `next` changes no key or cancels elsewhere.
	 */
	private endCancelOf(
		next: Measure | undefined,
		measure: Measure,
		staffNumber: string,
	): KeyCancel | null {
		const key = next?.getKey(staffNumber) ?? null;
		const prevKey = this.reader.keyAtEndOf(measure, staffNumber);
		if (
			!next ||
			key?.getAttribute('print-object') === 'no' ||
			this.reader.keyIdentity(key) === this.reader.keyIdentity(prevKey) ||
			this.factory.customKey(next, staffNumber).length > 0
		) {
			return null;
		}
		const cancel = this.signatures.keyCancel(key, prevKey);
		return cancel?.location === 'before-barline' ? cancel : null;
	}

	/*
	 * The key change opening `next`, with the cancel of the key it replaces, for the cautionary
	 * key at the end of the system above it; null when `next` changes no printed key.
	 */
	private cautionaryKeyOf(
		next: Measure | undefined,
		measure: Measure,
		staffNumber: string,
	): { key: Key; cancel: KeyCancel | null } | null {
		const key = next?.getKey(staffNumber) ?? null;
		const prevKey = this.reader.keyAtEndOf(measure, staffNumber);
		if (
			!next ||
			!key ||
			!this.signatures.vexflowKeySpec(key) ||
			key.getAttribute('print-object') === 'no' ||
			this.reader.keyIdentity(key) === this.reader.keyIdentity(prevKey) ||
			this.factory.customKey(next, staffNumber).length > 0
		) {
			return null;
		}
		return { key, cancel: this.signatures.keyCancel(key, prevKey, true) };
	}

	/*
	 * The time-signature change opening `next`, for the cautionary time signature printed
	 * after the closing barline at the end of the system above it; null when `next` changes
	 * no printed time signature.
	 */
	private cautionaryTimeOf(
		next: Measure | undefined,
		measure: Measure,
		staffNumber: string,
	): { time: Time; spec: string } | null {
		const nextTime = next?.getTime(staffNumber) ?? null;
		if (!next || !nextTime || nextTime.getAttribute('print-object') === 'no') {
			return null;
		}
		const nextSpec = this.signatures.timeSignatureSpec(nextTime);
		if (!nextSpec) {
			return null;
		}
		const curTime = this.reader.timeAtEndOf(measure, staffNumber);
		const curKey = this.signatures.timeSignatureKey(curTime);
		return this.signatures.timeSignatureKey(nextTime) !== curKey
			? { time: nextTime, spec: nextSpec }
			: null;
	}

	private clefChangeAt(
		next: Measure | undefined,
		prev: Measure | undefined,
		staffNumber: string,
	): Clef | null {
		if (!next || !prev) {
			return null;
		}
		const clef = next.getClef(staffNumber);
		if (!clef || clef.getAttribute('print-object') === 'no') {
			return null;
		}
		return this.signatures.isClefChange(
			clef,
			this.reader.clefAtEndOf(prev, staffNumber),
		)
			? clef
			: null;
	}

	/*
	 * Build the column's stave for the given part-staff: place it at its row, set its
	 * clef/key/time and barlines, and dress it with the repeat, volta and measure-number
	 * furniture. `visibleCount` is how many staves the part renders (tab/notation staves
	 * may be hidden).
	 */
	build(
		part: Part,
		measure: Measure,
		staffNumber: string,
		visibleCount: number,
		column: StaveColumn,
	): BuiltStave {
		const m = column.measureIndex;
		const _clef = measure.getClef(staffNumber);
		// Each system gets its own offsets once pass one has measured it (a bar that needs a
		// wide grand-staff gap doesn't spread its neighbours apart); pass one has none yet.
		const offsets =
			this.systemStaveOffsets?.get(column.systemIndex) ?? this.staveOffsets;
		const staveY = column.systemY + (offsets[column.staveRow] ?? 0);

		const placed = this.factory.create(
			part,
			measure,
			staffNumber,
			column.measureX,
			staveY,
			column.measureWidth,
		);
		const { stave, isTab } = placed;
		const staffWidth = this.appearance.lineWidth('staff');
		// Tab staves keep their own lines: only a DetailedStave strokes a styled width.
		if (staffWidth !== null && !isTab) {
			stave.setStyle({ ...stave.getStyle(), lineWidth: staffWidth });
		}
		const legerWidth = this.appearance.lineWidth('leger');
		if (legerWidth !== null) {
			stave.setDefaultLedgerLineStyle({
				...stave.getDefaultLedgerLineStyle(),
				lineWidth: legerWidth,
			});
		}
		// Only draw the end barline. Each measure's end barline is the same line
		// as the next measure's left edge, so internal measures still get a divider;
		// only the first measure of a system loses its left barline (intended). The
		// final measure of the piece closes with a thin-thick end barline.
		// When the system has multiple staves, the per-measure stave connector
		// already draws this line across the staves, so the per-stave end barline
		// is suppressed to avoid doubling it.
		// Exception: a lone TAB stave has no system connector to close its left
		// edge, so its system-start measure draws an explicit begin barline.
		// Repeat signs are the exception to the multi-stave suppression: no StaveConnector type
		// draws repeat dots, so every stave draws the whole sign itself and drawConnectors
		// retraces just the bars across the system.
		const systemStaveCount =
			column.systemStaves?.totalStaves ?? this.totalStaves;
		const isSystemTop = column.systemStaves
			? column.staveRow === column.systemStaves.topRow
			: column.staveRow === 0;
		const repeatBegin =
			column.decoration.repeatBegin && !column.suppressBegRepeat;
		let begBarType = Barline.type.NONE;
		if (repeatBegin) {
			begBarType = Barline.type.REPEAT_BEGIN;
		} else if (
			(isTab && systemStaveCount === 1 && column.isSystemStart) ||
			(column.hasLeadingGap && systemStaveCount === 1)
		) {
			begBarType = Barline.type.SINGLE;
		}
		stave.setBegBarType(begBarType);
		colorBarline(
			stave,
			column.begBarColor ?? null,
			StaveModifierPosition.BEGIN,
		);
		// A <bar-style> vexflow has no type for is set to NONE here and painted by
		// drawCustomBarline once the stave is on the canvas; 'none' is genuinely no line, so
		// it takes NONE and no repaint. A repeat sign outranks any bar style: MusicXML puts
		// the two in the same <barline>, and the repeat is the one that changes what's played.
		const styled = column.barStyle
			? BAR_STYLE_TYPES[column.barStyle]
			: undefined;
		let endBarType = Barline.type.SINGLE;
		if (column.repeatBoth) {
			endBarType = Barline.type.REPEAT_BOTH;
		} else if (column.decoration.repeatEnd) {
			endBarType = Barline.type.REPEAT_END;
		} else if (systemStaveCount > 1) {
			endBarType = Barline.type.NONE;
		} else if (column.barStyle) {
			endBarType = styled ?? Barline.type.NONE;
		} else if (column.isLastMeasure) {
			endBarType = Barline.type.END;
		}
		stave.setEndBarType(endBarType);
		colorBarline(stave, column.endBarColor ?? null, StaveModifierPosition.END);
		// The volta (ending) bracket rides above the top stave of the system only: it labels
		// the passage, not each instrument. Registered as an obstacle after the draw below so
		// chord symbols and words in the same measure lift clear of it.
		// vexflow anchors a volta at getYForTopText(numLines) (five text lines up, far above
		// everything else vexml draws), so shift it back down to a fixed gap over the top staff
		// line, in the same band as the other above-stave decorations.
		// The bracket is drawn with the stave, before the notes are formatted, so a measure
		// whose notes climb past that gap can't be seen yet: the lift that clears them is
		// measured on the previous pass and arrives per system in voltaLifts. Per SYSTEM, not
		// per measure: one bracket spans its measures as separate BEGIN/MID/END stave voltas,
		// and heights that disagree would draw it as a staircase.
		const fallbackVolta = isSystemTop ? column.decoration.volta : null;
		const volta = column.volta !== undefined ? column.volta : fallbackVolta;
		const voltaBase = stave.getYForLine(0) - VOLTA_STAVE_GAP;
		const voltaTop =
			voltaBase -
			(isSystemTop ? (this.voltaLifts.get(column.systemIndex) ?? 0) : 0);
		if (volta) {
			stave.addModifier(
				new EndingVolta(
					volta,
					stave.getX(),
					voltaTop - stave.getYForTopText(stave.getNumLines()),
					{
						lineWidth: this.appearance.lineWidth('ending'),
						flushLeft:
							!column.isSystemStart &&
							column.prevOnSameSystem &&
							!column.hasLeadingGap,
					},
				),
			);
		}

		// The previous measure's effective signatures (carried forward), used to
		// spot a mid-system change. getClef/getKey/getTime return what's in effect at
		// the measure start, so M3 of a piece that changed key at M2 reads the same
		// key as M2: no spurious redraw.
		const prevMeasure = part.measures[m - 1];
		const key = measure.getKey(staffNumber);
		const prevKey = this.reader.keyAtEndOf(prevMeasure, staffNumber);
		const keyChanged =
			this.reader.keyIdentity(key) !== this.reader.keyIdentity(prevKey);
		// A <key> spelled out accidental by accidental (<key-step>/<key-alter>), which vexflow's
		// own KeySignature can't take a spec for; empty for an ordinary <fifths> key.
		const customKey = isTab ? [] : this.factory.customKey(measure, staffNumber);
		// The key being replaced, so its naturals print: the only thing a change TO C major has
		// to draw, and without it M2 of transpose_change looked like no change happened at all.
		// vexflow applies the modern rule itself (cancel only the accidentals dropped, or all of
		// them when sharps flip to flats). A <cancel> names the key to cancel and where.
		// Only at a change: restating an unchanged key at a system start cancels nothing.
		// A non-traditional key has no spec to cancel with.
		const cancel =
			keyChanged && customKey.length === 0
				? this.signatures.keyCancel(key, prevKey)
				: null;
		// Naturals that print before the barline went at the previous measure's end instead.
		// A key change at a system break is cautioned at the end of the system above, so the
		// new system opens with the new key alone.
		const keyCancel =
			cancel &&
			cancel.location !== 'before-barline' &&
			!(column.prevOnPreviousSystem && !isTab)
				? cancel
				: undefined;
		const nextMeasure = part.measures[m + 1];
		const nextCancel = isTab
			? null
			: this.endCancelOf(nextMeasure, measure, staffNumber);
		const cautionary =
			column.nextOnNextSystem && !isTab && !this.gaps.has(m + 1)
				? this.cautionaryKeyOf(nextMeasure, measure, staffNumber)
				: null;
		if (cautionary) {
			const endBarInset = closingBarlineInset(
				{
					barStyle: column.barStyle ?? null,
					isLastMeasure: column.isLastMeasure,
					repeatEnd: column.repeatBoth || column.decoration.repeatEnd,
				},
				stave.getSpacingBetweenLines(),
				this.appearance,
			);
			this.factory.addEndKey(
				stave,
				cautionary.key,
				cautionary.cancel,
				this.reader.clefAtEndOf(measure, staffNumber),
				endBarInset,
			);
		} else if (nextCancel) {
			this.factory.addEndCancel(
				stave,
				nextCancel,
				this.reader.clefAtEndOf(measure, staffNumber),
			);
		}
		// A barline clef change on the next measure goes BEFORE the barline (at the end of
		// this measure), both mid-system and as a courtesy clef at a system end, unless
		// it explicitly asks for `after-barline="yes"` or follows a backward repeat barline
		// (Behind Bars p. 235: changes applying only after a repeat go after the repeat barline).
		if (nextMeasure && !isTab && !this.gaps.has(m + 1)) {
			const nextClef = this.clefChangeAt(nextMeasure, measure, staffNumber);
			const afterRepeat =
				column.decoration.repeatEnd &&
				nextClef?.getAttribute('after-barline') !== 'no';
			const systemEndCue =
				column.nextOnNextSystem &&
				nextClef?.getAttribute('additional') === 'yes';
			if (
				nextClef &&
				nextClef.getAttribute('after-barline') !== 'yes' &&
				!afterRepeat &&
				!systemEndCue
			) {
				this.factory.addEndClefChange(stave, nextMeasure, staffNumber);
			}
		}

		// Clef and key print at every system start (re-stated on each new line).
		// A mid-system clef change normally went at the end of the previous measure above;
		// draw it after the barline only when `after-barline="yes"`, when it follows a
		// backward repeat barline, or when the previous measure was not drawn on this system.
		// An additional cue clef retains the player's opening clef (and its key placement)
		// and prints small after the opening key and time signatures (Behind Bars pp. 573–574).
		// Key changes always follow the barline.
		const activeClef = isTab ? null : measure.getClef(staffNumber);
		const openingCueClef =
			!isTab &&
			activeClef &&
			activeClef.getAttribute('additional') === 'yes' &&
			activeClef.getAttribute('print-object') !== 'no'
				? activeClef
				: null;
		const playerClef = openingCueClef
			? this.reader.openingClefOf(part, m, staffNumber)
			: activeClef;
		let deferredCueClef: Clef | null = null;
		if (column.isSystemStart) {
			this.factory.addOpening(
				placed,
				measure,
				staffNumber,
				keyCancel,
				playerClef,
			);
			if (openingCueClef) {
				deferredCueClef = openingCueClef;
			}
		} else {
			if (!isTab && m > 0) {
				const startClef = this.clefChangeAt(measure, prevMeasure, staffNumber);
				const afterRepeat =
					column.prevRepeatEnd &&
					startClef?.getAttribute('after-barline') !== 'no';
				if (
					startClef &&
					(!column.prevOnSameSystem ||
						this.gaps.has(m - 1) ||
						startClef.getAttribute('after-barline') === 'yes' ||
						afterRepeat)
				) {
					if (startClef.getAttribute('additional') === 'yes') {
						deferredCueClef = startClef;
					} else {
						this.factory.addClefChange(stave, measure, staffNumber);
					}
				}
			}
			if (keyChanged && !isTab) {
				this.factory.addKey(stave, measure, staffNumber, keyCancel, playerClef);
			}
		}

		// Unlike clef and key, the time signature is not re-stated at every
		// system start: only at the piece start and wherever the meter changes
		// (a change that lands on a system break still redraws here).
		// A part that states no <time> prints no time signature (matching
		// <senza-misura>), while beaming, rests and playback keep their 4/4 fallback.
		const partIndex = this.parts.indexOf(part);
		const span = this.groupTimeSpans.findIndex(
			(s) => partIndex >= s.fromPart && partIndex <= s.toPart,
		);
		const drawsTabTime =
			isTab &&
			this.tabStems &&
			this.staves.isStandaloneTab(this.parts, part, staffNumber);
		const drawsTime = !isTab || drawsTabTime;
		const cautionaryTime =
			column.nextOnNextSystem && drawsTime && !this.gaps.has(m + 1) && span < 0
				? this.cautionaryTimeOf(nextMeasure, measure, staffNumber)
				: null;
		if (cautionaryTime) {
			this.factory.addEndTimeSignature(
				stave,
				cautionaryTime.time,
				cautionaryTime.spec,
			);
		}
		const time = measure.getTime(staffNumber);
		const timeSpec = this.signatures.timeSignatureSpec(time);
		const timeKey = this.signatures.timeSignatureKey(time);
		const prevTimeKey = this.signatures.timeSignatureKey(
			this.reader.timeAtEndOf(prevMeasure, staffNumber),
		);
		if (
			timeSpec &&
			drawsTime &&
			time?.getAttribute('print-object') !== 'no' &&
			(column.opensScore || timeKey !== prevTimeKey)
		) {
			const extended = this.signatures.extendedTimeSpec(time);
			const make = () =>
				extended
					? new ExtendedTimeSignature(extended)
					: new TimeSignature(timeSpec);
			if (span >= 0) {
				// The group's first stave decides what the group prints; the rest reserve the
				// same room, and the connector draws the one large signature.
				const groupCount = (column.systemStaves ?? this.staves).groupStaveCount(
					this.parts,
					this.groupTimeSpans[span] ?? { fromPart: 0, toPart: 0 },
				);
				const group =
					column.groupTimes.get(span) ??
					new GroupTimeSignature(
						{ make },
						GroupTimeSignature.scaleFor(groupCount) * staveRatio(stave),
					);
				column.groupTimes.set(span, group);
				stave.addModifier(group.placeholder());
			} else {
				const sig = make();
				scaleTimeSignature(sig, stave);
				stave.addModifier(sig);
			}
		} else if (span >= 0 && !isTab) {
			const group = column.groupTimes.get(span);
			if (group) {
				stave.addModifier(group.placeholder());
			}
		}
		if (deferredCueClef) {
			this.factory.addCueClef(stave, deferredCueClef);
		}

		// A gap is non-musical, so it never shows a measure number (its neighbors keep
		// their own printed numbers; insertion shifts indexes, not labels).
		const showNumber =
			!this.gaps.has(m) &&
			this.measureNumbers.numbers(
				partIndex,
				staffNumber,
				m,
				column.isSystemStart,
				column.systemStaves,
			);
		// A bracket (drawn below) has a top curl that sits where vexflow's
		// setMeasure centers the measure number, so the number gets occluded: true
		// for a multi-stave part's own bracket, for the system bracket of a
		// notation+tab pair split across parts, and for a <part-group> bracket that
		// starts on the top part (the only one whose curl reaches the number). Only
		// for a bracket do we draw the number ourselves, left-aligned just right of
		// the barline and lifted above the curl; the curly brace doesn't reach that
		// high, so it keeps vexflow's placement. A curl only tops a part's first stave, and
		// the system bracket only the top part's.
		const activePlan = column.systemStaves ?? this.staves;
		const partTop = activePlan.visibleNumbers(part)[0] === staffNumber;
		const partSym = activePlan.partSymbolOf(part);
		const firstVisiblePart = column.systemStaves
			? column.systemStaves.firstVisiblePartIndex
			: this.parts.findIndex(
					(candidate) => this.staves.visibleNumbers(candidate).length > 0,
				);
		const numberOccluded =
			column.isSystemStart &&
			((visibleCount > 1 &&
				partSym?.kind === 'bracket' &&
				partSym.topStaff === staffNumber) ||
				(partTop &&
					partIndex === firstVisiblePart &&
					activePlan.partsPairTabWithNotation(this.parts)) ||
				(partTop &&
					this.partGroups.some(
						(group) =>
							group.symbol === 'bracket' &&
							activePlan.activeGroupSpan(this.parts, group)?.fromPart ===
								partIndex,
					)));
		// Below the system's top stave, the system's connector and the part's barlines climb
		// past the stave's top, through a number centered on its x, so there the number sits
		// left-aligned just right of the line, at vexflow's height.
		const numberBeside = !numberOccluded && !isSystemTop;
		const numberLabel =
			measure.text || (measure.number === '0' ? '' : measure.number);
		let measureNumberRect: Rect | null = null;
		let measureNumberGlyph: NoteGlyph | null = null;
		if (showNumber && numberLabel) {
			const centered = !numberOccluded && !numberBeside;
			const defaultBaseline =
				stave.getYForTopText(0) + (numberOccluded ? -14 : 3);
			// On a 1-line TAB stave the barline extends above line 0, so lift the measure number
			// clear of the barline's top without shifting staves whose barline ends at the top line.
			const barTop = stave.getBarlineBounds().topY;
			const baseline =
				barTop < stave.getTopLineTopY()
					? Math.min(defaultBaseline, barTop - 7)
					: defaultBaseline;
			this.context.save();
			this.context.setFont(stave.fontInfo);
			if (!centered) {
				this.context.setFillStyle(this.textColor);
			}
			const anchorX = centered ? stave.getX() : stave.getX() + 4;
			const drawX = centered
				? anchorX - this.context.measureText(numberLabel).width / 2
				: anchorX;
			this.context.fillText(numberLabel, drawX, baseline);
			measureNumberRect = this.addMeasureNumberObstacle(
				numberLabel,
				anchorX,
				baseline,
				centered,
			);
			measureNumberGlyph = {
				text: numberLabel,
				font: Font.toCSSString(stave.fontInfo),
				x: drawX,
				y: baseline,
			};
			this.context.restore();
		}

		// The volta bracket is drawn with the stave, so register the band it occupies as a
		// 'volta' obstacle now: rehearsal marks and chord symbols placed later lift clear of it
		// instead of overprinting the bracket and its "1." label, while tempo and words directions
		// ignore 'volta' so they sit underneath and lift the bracket above them on the next pass
		// (Behind Bars p. 520). The label hangs below the bracket line, so the box runs from the
		// line down past the text.
		if (volta) {
			const rect = new Rect(
				stave.getX(),
				voltaTop,
				stave.getWidth(),
				VOLTA_LABEL_DROP,
			);
			this.collisionResolver.add({
				rect,
				kind: 'volta',
				band: column.staveRow,
			});
			if (isSystemTop) {
				this.spill.growDecorationTop(column.systemIndex, rect.y);
				this.spill.growHighestTop(column.systemIndex, rect.y);
			} else {
				this.spill.recordRise(column.systemIndex, column.staveRow, stave, rect);
			}
		}

		// The NEXT measure's bracket, registered a column early. A chord symbol is anchored at
		// its note's x and runs right from there, so one on this measure's last beat overruns
		// the barline into the next measure (where a volta may start), putting "G♯m11" right
		// under a "1.2.3." label. That bracket is otherwise only registered when its own column
		// is drawn, which is after this measure's annotations are placed, so the symbol would
		// never see it. Same system means the same top staff line, so the y above still holds;
		// the next column re-adds the identical rect, which changes nothing.
		if (column.nextVolta) {
			this.collisionResolver.add({
				rect: new Rect(
					column.nextVolta.x,
					voltaTop,
					column.nextVolta.width,
					VOLTA_LABEL_DROP,
				),
				kind: 'volta',
				band: column.staveRow,
			});
		}

		// Seed this row's spill record even when nothing is drawn on it, so the re-spacing
		// pass still knows where its staff lines sit (a tab stave is taller than a
		// notation one, and an empty stave still occupies its height).
		this.spill.seedRow(column.systemIndex, column.staveRow, stave);

		return {
			stave,
			isTab,
			volta:
				volta && isSystemTop
					? {
							box: new Rect(
								stave.getX(),
								voltaBase,
								stave.getWidth(),
								VOLTA_LABEL_DROP,
							),
							top: voltaTop,
						}
					: null,
			multiRestCount: this.multiRests.get(m) ?? null,
			multiRestSymbols: this.multiRestSymbols.has(m),
			measureStyle: this.reader.measureStyleOf(measure, staffNumber),
			measureNumberRect,
			measureNumberGlyph,
		};
	}

	/*
	 * Draw a consolidated multi-bar rest over `stave`: the thick horizontal bar with its
	 * measure count centered above. Drawn straight onto the stave rather than as a
	 * tickable: it stands for the whole measure, so there is nothing for the formatter
	 * to space it against.
	 */
	drawMultiRest(
		stave: Stave,
		count: number,
		symbols: boolean,
		hasRepeatEnd = false,
		band?: number,
	): Rect | null {
		this.context.openGroup('vexml-multi-rest');
		let rest: MultiMeasureRest;
		try {
			const rightInset = hasRepeatEnd
				? repeatEndInset(stave.getSpacingBetweenLines(), this.appearance)
				: 0;
			// vexflow measures its padding from the stave's x, so the left inset has to clear
			// the clef/key/time first: otherwise the bar starts under the time signature and
			// ends well short of the barline instead of centering in the note area.
			rest = new MultiMeasureRest(count, {
				numberOfMeasures: count,
				// Behind Bars p. 564: traditional combined rest symbols are used for 2–9 bars;
				// 10 or more bars switch to a centred horizontal H-bar.
				useSymbols:
					symbols && count >= 2 && count <= MULTI_REST_MAX_SYMBOL_COUNT,
				paddingLeft: stave.getNoteStartX() - stave.getX() + MULTI_REST_PADDING,
				paddingRight: MULTI_REST_PADDING + rightInset,
			});
			rest.setStave(stave).setContext(this.context).draw();
		} finally {
			this.context.closeGroup();
		}
		const numeralRect = this.addMultiRestNumeralObstacle(stave, rest, band);
		const { left, right } = rest.getXs();
		if (!Number.isFinite(left) || !Number.isFinite(right) || right <= left) {
			return numeralRect;
		}
		const barTop = stave.getYForLine(1);
		const barBottom = stave.getYForLine(3);
		const barRect = new Rect(
			left,
			barTop,
			Math.max(1, right - left),
			Math.max(1, barBottom - barTop),
		);
		return numeralRect ? barRect.union(numeralRect) : barRect;
	}

	/*
	 * Register the bar-count numeral drawn above a consolidated multi-rest as a collision
	 * obstacle so rehearsal marks, tempo text, and expression words lift clear of it
	 * instead of printing through the digits (Behind Bars p. 565).
	 */
	private addMultiRestNumeralObstacle(
		stave: Stave,
		rest: MultiMeasureRest,
		band: number | undefined,
	): Rect | null {
		const { left, right } = rest.getXs();
		const width = rest.getWidth();
		const height = rest.getHeight();
		if (
			!Number.isFinite(left) ||
			!Number.isFinite(right) ||
			width <= 0 ||
			height <= 0
		) {
			return null;
		}
		const metrics = rest.getTextMetrics();
		const ascent = metrics.actualBoundingBoxAscent || height;
		const baseline = stave.getYForLine(-0.5) - height * 0.5;
		const x = left + (right - left) * 0.5 - width * 0.5;
		const rect = new Rect(x, baseline - ascent, width, height);
		this.collisionResolver.add({
			rect,
			kind: 'annotation',
			band,
		});
		return rect;
	}

	/*
	 * Register a printed measure number as a collision obstacle, measured with whatever font
	 * the caller has set on the context. It sits at the stave's left edge, which is exactly
	 * where a rehearsal mark anchors; without this the section header prints on top of it.
	 * `centered` matches vexflow's own placement (the number straddles the stave x); the
	 * bracket-occluded path draws it left-aligned instead.
	 */
	private addMeasureNumberObstacle(
		label: string,
		x: number,
		baseline: number,
		centered: boolean,
	): Rect {
		const ink = this.context.measureText(label);
		const rect = new Rect(
			centered ? x - ink.width / 2 : x,
			baseline + ink.y,
			ink.width,
			ink.height,
		);
		this.collisionResolver.add({
			rect,
			kind: 'annotation',
		});
		return rect;
	}
}

/* What one build hands back for the driver to fold into its column and page state. */
export interface BuiltStave {
	stave: Stave;
	/** Whether the stave is a TabStave (fret numbers; no clef, key or time). */
	isTab: boolean;
	// The column's volta box when this stave carries the bracket (the system's top
	// stave under an ending), or null: `box` is the bracket (line plus its label drop) at
	// its unlifted height, what the lift observations measure against; `top` is where the
	// bracket actually sits.
	volta: { box: Rect; top: number } | null;
	/** How many measures the stave's <multiple-rest> consolidates, or null when the
	 * measure draws its own notes. */
	multiRestCount: number | null;
	/** Whether that multirest draws old-style rest symbols instead of the thick bar. */
	multiRestSymbols: boolean;
	/** The sign the stave's <measure-style> draws in place of its notes (a measure repeat,
	 * beat repeats, beat slashes), or null when the measure draws its own notes. */
	measureStyle: MeasureStyleMark | null;
	/** Box of the printed measure number on this stave, or null when unnumbered. */
	measureNumberRect: Rect | null;
	/** Drawn glyph of the printed measure number, or null when unnumbered. */
	measureNumberGlyph: NoteGlyph | null;
}

export interface StaveBuilderOptions {
	signatures: SignatureTranslator;
	reader: ScoreReader;
	staves: StavePlan;
	context: RenderContext;
	collisionResolver: CollisionResolver;
	spill: SpillTracker;
	/** The configured gap measures, by document measure index. */
	gaps: Gaps;
	/** The score's parts, in render order. */
	parts: Part[];
	/** The <part-group> spans from the <part-list>, outermost first. Fixed for the score. */
	partGroups: PartGroup[];
	/** The part runs whose time signature draws once across them (`<group-time/>`). */
	groupTimeSpans: ReadonlyArray<{ fromPart: number; toPart: number }>;
	totalStaves: number;
	/** When to print measure numbers above the staff. */
	measureNumbering: MeasureNumbering;
	textColor: string;
	/** Stave-row y offsets from the system top (see ScoreLayout.staveOffsets). */
	staveOffsets: number[];
	// Per-system offset overrides once a first pass has measured spill; undefined on
	// a first pass.
	systemStaveOffsets: ReadonlyMap<number, number[]> | undefined;
	// How far each system's volta brackets rise to clear the notes under them, measured
	// on the previous pass and reserved on this one; empty on the first pass.
	voltaLifts: ReadonlyMap<number, number>;
	/** The document's line widths (staff, leger, ending), or Appearance.NONE. */
	appearance: Appearance;
	/** Whether TAB staves draw rhythm stems (enables time signatures on standalone TAB). */
	tabStems?: boolean;
}

/*
 * One measure column's stave inputs, snapshotted from the measure loop at each build:
 * where the column sits, which stave row is being placed, and the barline/repeat state
 * resolved for its measure.
 */
export interface StaveColumn {
	/** 0-based document index of the column's measure. */
	measureIndex: number;
	/** Left edge of the measure column. */
	measureX: number;
	measureWidth: number;
	systemIndex: number;
	/** Top y of the system's stave block; the stave-row offsets measure down from it. */
	systemY: number;
	/** Which stave row (counted over the whole system) this stave lands on. */
	staveRow: number;
	/** Per-system staff visibility after suppressing empty print-object="no" staves. */
	systemStaves?: SystemStavePlan;
	isSystemStart: boolean;
	/** True when `<print><measure-layout><measure-distance>` separated this measure from the previous one. */
	hasLeadingGap?: boolean;
	/** Whether the preceding measure was drawn on this same system (not an edge gap). */
	prevOnSameSystem: boolean;
	/** Whether the preceding measure closed the system above (not an edge gap). */
	prevOnPreviousSystem: boolean;
	/** Whether the next measure opens the system below (not an edge gap). */
	nextOnNextSystem: boolean;
	/** Whether this is the score's first measure of music, which prints the time signature.
	 * Not measure 0 when leading gaps sit before it. */
	opensScore: boolean;
	// The large time signatures of the `<group-time>` groups, by span index, filled by the
	// group's first stave and shared by the rest.
	groupTimes: Map<number, GroupTimeSignature>;
	/** Whether this is the last measure DRAWN (it closes with the thin-thick end line). */
	isLastMeasure: boolean;
	/** The measure's right <bar-style>, or null when it declares none. */
	barStyle: string | null;
	begBarColor?: string | null;
	endBarColor?: string | null;
	/** The measure's repeat dots and volta bracket. */
	decoration: BarlineDecoration;
	/** The volta bracket to draw on THIS stave (resolved for `<ending system>`), or undefined
	 * to fall back to `column.decoration.volta` on `staveRow === 0`. */
	volta?: VoltaDecoration | null;
	/** Whether the measure's backward repeat butts against the next measure's forward
	 * repeat on the same line, printing as one back-to-back sign. */
	repeatBoth: boolean;
	/** Whether the previous measure's backward repeat already closed this boundary, so
	 * this measure skips its own opening dots. */
	suppressBegRepeat: boolean;
	/** Whether the previous measure closed with a backward repeat barline. */
	prevRepeatEnd: boolean;
	// The next measure's box when it carries a volta on this same system, or null;
	// see the early obstacle registration in build.
	nextVolta: { x: number; width: number } | null;
}
