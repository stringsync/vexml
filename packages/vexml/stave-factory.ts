import {
	type Clef,
	type Key,
	LineDetail,
	type Measure,
	type Part,
	type StaffDetails,
	type Time,
} from '@stringsync/mdom';
import {
	Barline,
	Clef as ClefGlyph,
	type Stave,
	StaveModifierPosition,
	type TabStave,
	TimeSignature,
} from 'vexflow/core';
import { BeforeBarlineCancel } from './before-barline-cancel';
import { CancellingKeySignature } from './cancelling-key-signature';
import {
	DEFAULT_STAFF_LINE_WIDTH,
	EPSILON,
	STAVE_LINE_DISTANCE,
	TAB_LINE_DISTANCE,
} from './constants';
import { CueClef } from './cue-clef';
import { CustomKeySignature } from './custom-key-signature';
import {
	DetailedStave,
	type LineStyle,
	type StaveLineSegment,
} from './detailed-stave';
import { DocumentTabStave } from './document-tab-stave';
import { ExtendedTimeSignature } from './extended-time-signature';
import { colorOf } from './score-reader';
import {
	type KeyCancel,
	type SignatureTranslator,
	scaleClefGlyph,
	setClefGlyph,
} from './signature-translator';
import { scaleTimeSignature, staveRatio } from './staff-key-signature';
import {
	effectiveStaffDetails,
	measureHasNotesOnStaff,
	type StavePlan,
} from './stave-plan';

/* The staff-size percent a cue staff draws at when it states none. */
const SMALL_STAFF_SIZE = 75;
/* Half-span in TAB spaces for a one-line TAB barline, matching one-line percussion (2 notation spaces above/below). */
const ONE_LINE_TAB_BARLINE_HALF_SPAN =
	(2 * STAVE_LINE_DISTANCE) / TAB_LINE_DISTANCE;

/* A freshly placed stave, before any clef, key or barline is set on it. */
export interface PlacedStave {
	stave: Stave;
	/** Whether the stave is a TabStave (fret numbers; no clef, key or time). */
	isTab: boolean;
	/** How many strings a tab stave has; 0 for a notation stave. */
	tabLines: number;
}

/*
 * The part of building a stave that doesn't depend on where in the score it sits: the
 * vexflow Stave/TabStave with the right line count, and the clef and key a system opens
 * with. StaveBuilder dresses the measure's staves with it, and SignatureFold redraws the
 * opening from it, so the pinned strip and the real system start can't drift apart.
 */
export class StaveFactory {
	/* The `<staff-details>` in effect at beat 0 of `measure` for `staffNumber`, honoring
	 * a post-`<backup>` beat-0 block when the leading `<attributes>` omits one. */
	static effectiveStaffDetails(
		measure: Measure,
		staffNumber: string,
	): StaffDetails | null {
		return effectiveStaffDetails(measure, staffNumber);
	}

	/* The `<staff-lines>` count in effect at beat 0 of `measure` for `staffNumber`. */
	static effectiveStaveLines(measure: Measure, staffNumber: string): number {
		const beatZero = measure
			.staffDetailsChanges(staffNumber)
			.filter((change) => change.beat <= EPSILON)
			.at(-1)?.staffDetails;
		const raw = beatZero?.staffLines ?? measure.getStaveLines(staffNumber);
		if (!Number.isFinite(raw)) {
			return 5;
		}
		return Math.max(0, Math.min(16, Math.round(raw)));
	}

	static staffSizing(measure: Measure, staffNumber: string) {
		const details = StaveFactory.effectiveStaffDetails(measure, staffNumber);
		const staffType = details?.child('staff-type')?.text?.trim();
		const rawSize = details?.staffSize;
		const defaultSize = staffType === 'cue' ? SMALL_STAFF_SIZE : 100;
		const unclampedSize =
			rawSize !== null &&
			rawSize !== undefined &&
			Number.isFinite(rawSize) &&
			rawSize > 0
				? rawSize
				: defaultSize;
		const size = Math.max(10, Math.min(400, unclampedSize));
		const rawScaling = details?.staffScaling;
		const scaling =
			rawScaling !== null &&
			rawScaling !== undefined &&
			Number.isFinite(rawScaling) &&
			rawScaling > 0
				? Math.max(10, Math.min(400, rawScaling))
				: size;
		return { staffType, size, scaling };
	}

	constructor(
		private readonly signatures: SignatureTranslator,
		private readonly staves: StavePlan,
	) {}

	create(
		part: Part,
		measure: Measure,
		staffNumber: string,
		x: number,
		y: number,
		width: number,
	): PlacedStave {
		// A TAB clef draws on a TabStave whose line count matches the
		// instrument's strings (<staff-lines>: 6 for guitar, 4 for bass).
		const isTab = this.staves.isTab(part, staffNumber);
		const staveLines = StaveFactory.effectiveStaveLines(measure, staffNumber);
		const tabLines = isTab ? staveLines : 0;
		const effectiveDetails = StaveFactory.effectiveStaffDetails(
			measure,
			staffNumber,
		);
		// Half the lines a reduced stave drops come off the top. The whole part of that says
		// which five-line row it starts on; the leftover half (an even line count can't sit on
		// the five-line rows) nudges the whole frame (lines and note rows together) down a
		// half space, which is how an even-line stave centers.
		const hiddenAbove = Math.max(0, Math.floor((5 - staveLines) / 2));
		const halfNudge = Math.max(0, (5 - staveLines) / 2 - hiddenAbove);
		// staff-size is a percentage of normal: the line spacing shrinks with it, and every row
		// vexflow measures off the stave (notes, ledger lines, clef, key) follows. `scaling`
		// lets the notation glyphs scale independently of the line spacing.
		const { size, scaling } = StaveFactory.staffSizing(measure, staffNumber);
		const spacing = (STAVE_LINE_DISTANCE * size) / 100;
		// The shrunk five lines center on where the full-size ones would sit, so the staff
		// stays in its row and only the ink shrinks.
		const centering = 2 * (STAVE_LINE_DISTANCE - spacing);
		const initialLineDetails = effectiveDetails
			? effectiveDetails.childrenOfType(LineDetail)
			: measure.getLineDetails(staffNumber);
		const details = this.lineDetailsFrom(
			initialLineDetails,
			staveLines,
			isTab ? 0 : hiddenAbove,
		);
		const styled = details.flatMap((detail) =>
			detail.style ? [detail.style] : [],
		);
		// Only hide staff lines on <staff-details print-object="no"/> when the measure has
		// actual notes (cutaway notation). Rest-only measures that stay visible on a system
		// (partial-system reflow or all-hidden guard) draw normal staff lines instead of
		// floating rests/clefs.
		const hideLinesOnly =
			effectiveDetails?.printObject === false &&
			measureHasNotesOnStaff(measure, staffNumber);
		const segments = isTab
			? []
			: this.midMeasureSegments(
					measure,
					staffNumber,
					staveLines,
					hideLinesOnly,
					initialLineDetails,
				);
		const tabSpacing = (TAB_LINE_DISTANCE * size) / 100;
		const stave = isTab
			? new DocumentTabStave(
					x,
					y,
					width,
					{
						numLines: tabLines,
						spacingBetweenLinesPx: tabSpacing,
						...(tabLines === 1
							? {
									barlineSpan: {
										top: -ONE_LINE_TAB_BARLINE_HALF_SPAN,
										bottom: ONE_LINE_TAB_BARLINE_HALF_SPAN,
									},
								}
							: {}),
					},
					styled,
					scaling / 100,
				)
			: new DetailedStave(
					x,
					y,
					width,
					styled,
					{
						// A reduced stave keeps the five-line frame and HIDES the lines it doesn't
						// draw, rather than declaring fewer of them. vexflow anchors a shorter stave
						// at the top: its lines come off the bottom, so a 1-line percussion stave
						// draws where a five-line stave's TOP line goes, while leaving note rows,
						// ledger lines, clef and time signature in the five-line frame regardless.
						// Hiding instead centers the drawn lines the way MuseScore and OSMD do (the
						// single line lands on the middle line, with the percussion clef straddling
						// it) and leaves everything measured off the stave (note rows, connectors,
						// part spacing) exactly as it was.
						spaceAboveStaffLn:
							((4 + halfNudge) * STAVE_LINE_DISTANCE + centering) / spacing,
						spacingBetweenLinesPx: spacing,
					},
					segments,
					scaling / 100,
				);
		// Tab is exempt: its line count IS its string count, so a 4-string stave draws four
		// lines and means it. Notation staves default to Bravura's stave-line thickness unless
		// the document's `<appearance>` overrides it later in StaveBuilder.
		if (!isTab) {
			stave.setStyle({
				...stave.getStyle(),
				lineWidth: DEFAULT_STAFF_LINE_WIDTH,
			});
		}
		if (!isTab && segments.length > 0) {
			for (let line = 0; line < 5; line++) {
				stave.setConfigForLine(line, { visible: false });
			}
		} else {
			for (let line = 0; line < 5 && !isTab && staveLines < 5; line++) {
				stave.setConfigForLine(line, {
					visible: line >= hiddenAbove && line < hiddenAbove + staveLines,
				});
			}
			// A <line-detail> hides its line from vexflow: a styled one is drawn by DetailedStave
			// instead, and print-object="no" draws nothing.
			for (const { row } of details) {
				stave.setConfigForLine(row, { visible: false });
			}
			// staff-details print-object="no" on a note-bearing measure hides the lines; clef,
			// key and notes stay.
			if (hideLinesOnly) {
				const count = isTab ? tabLines : 5;
				for (let line = 0; line < count; line++) {
					stave.setConfigForLine(line, { visible: false });
				}
			}
		}
		return { stave, isTab, tabLines };
	}

	/*
	 * Builds horizontal staff-line segments when `<staff-details>` changes mid-measure
	 * (e.g., changing `<staff-lines>`, toggling `print-object`, or updating `<line-detail>`).
	 * Empty when no mid-measure `<staff-details>` change exists.
	 */
	private midMeasureSegments(
		measure: Measure,
		staffNumber: string,
		initialLines: number,
		initialHidden: boolean,
		initialLineDetails: readonly LineDetail[],
	): StaveLineSegment[] {
		const midChanges = measure
			.staffDetailsChanges(staffNumber)
			.filter((change) => change.beat > EPSILON);
		if (midChanges.length === 0) {
			return [];
		}
		const endBeat = measure.endBeat;
		if (endBeat <= EPSILON) {
			return [];
		}
		const buildSegment = (
			startRatio: number,
			endRatio: number,
			lines: number,
			hidden: boolean,
			lineDetails: readonly LineDetail[],
		): StaveLineSegment => {
			if (hidden || lines <= 0) {
				return { startRatio, endRatio, visibleRows: [], styledLines: [] };
			}
			const hiddenAbove = Math.max(0, Math.floor((5 - lines) / 2));
			const overrides = this.lineDetailsFrom(lineDetails, lines, hiddenAbove);
			const overriddenRows = new Set(overrides.map((d) => d.row));
			const visibleRows: number[] = [];
			for (
				let row = hiddenAbove;
				row < Math.min(5, hiddenAbove + lines);
				row++
			) {
				if (!overriddenRows.has(row)) {
					visibleRows.push(row);
				}
			}
			const styledLines = overrides.flatMap((d) => (d.style ? [d.style] : []));
			return { startRatio, endRatio, visibleRows, styledLines };
		};
		const segments: StaveLineSegment[] = [];
		let curRatio = 0;
		let curLines = initialLines;
		let curHidden = initialHidden;
		let curLineDetails: readonly LineDetail[] = initialLineDetails;
		for (const { beat, staffDetails } of midChanges) {
			const splitRatio = Math.min(1, Math.max(curRatio, beat / endBeat));
			if (splitRatio > curRatio) {
				segments.push(
					buildSegment(
						curRatio,
						splitRatio,
						curLines,
						curHidden,
						curLineDetails,
					),
				);
			}
			if (staffDetails.staffLines !== null) {
				curLines = staffDetails.staffLines;
			}
			if (staffDetails.printObject !== null) {
				curHidden = staffDetails.printObject === false;
			}
			curLineDetails = staffDetails.childrenOfType(LineDetail);
			curRatio = splitRatio;
		}
		if (curRatio < 1) {
			segments.push(
				buildSegment(curRatio, 1, curLines, curHidden, curLineDetails),
			);
		}
		return segments;
	}

	/*
	 * The `<line-detail>` overrides of a notation stave, as stave rows. `style` is null for a
	 * line that print-object="no" removes. line="1" is the bottom line, the last drawn row.
	 */
	private lineDetailsFrom(
		lineDetails: readonly LineDetail[],
		staveLines: number,
		hiddenAbove: number,
	): Array<{ row: number; style: LineStyle | null }> {
		const details: Array<{ row: number; style: LineStyle | null }> = [];
		for (const detail of lineDetails) {
			const row = hiddenAbove + staveLines - detail.line;
			if (detail.line < 1 || detail.line > staveLines) {
				continue;
			}
			if (detail.getAttribute('print-object') === 'no') {
				details.push({ row, style: null });
				continue;
			}
			const width = detail.width;
			const color = colorOf(detail);
			const dash = this.dashOf(detail);
			if (width === null && !color && dash.length === 0) {
				continue;
			}
			details.push({ row, style: { row, width, color, dash } });
		}
		return details;
	}

	private dashOf(detail: LineDetail): number[] {
		const type = detail.getAttribute('line-type');
		if (type !== 'dashed' && type !== 'dotted') {
			return [];
		}
		// line-detail has no dash-length or space-length of its own.
		return type === 'dotted' ? [1, 3] : [5, 3];
	}

	/*
	 * The clef and key a system opens with, as in effect at `measure`'s start. `cancel` is the
	 * key being replaced when the opening is also a key change, so its naturals print.
	 * `openingClef` overrides `measure.getClef` when an additional cue clef opens the bar so
	 * the player's own clef and key signature stay in the player's clef.
	 */
	addOpening(
		placed: PlacedStave,
		measure: Measure,
		staffNumber: string,
		cancel?: KeyCancel,
		openingClef?: Clef | null,
	): void {
		const { stave, isTab } = placed;
		if (isTab) {
			const tabStave = stave as TabStave;
			tabStave.addTabGlyph();
			// Tab staves carry no key signature.
			return;
		}
		const clef =
			openingClef !== undefined ? openingClef : measure.getClef(staffNumber);
		// A part that declares no <clef> at all is engraved as treble: the same fallback
		// buildNotes already positions its notes with, and what MuseScore and OSMD draw.
		// Without it the stave opened with an empty gap where the glyph belongs (the lead
		// width reserves the room either way).
		// print-object="no" on the <clef> keeps it in force (the notes still sit by it) but draws no glyph.
		if (clef?.getAttribute('print-object') !== 'no') {
			const { size, scale } = this.signatures.clefSize(clef, false);
			const name = clef ? this.signatures.drawnClefName(clef) : 'treble';
			const annotation = this.signatures.vexflowClefAnnotation(
				clef?.octaveChange ?? null,
			);
			stave.addClef(name, size, annotation);
			this.dressClef(stave, scale, this.signatures.clefGlyph(name, annotation));
		}
		this.addKey(stave, measure, staffNumber, cancel, clef);
	}

	/* An additional/cue clef placed after the opening key and time signatures,
	 * drawn at mid-system (small) size unless its size attribute says otherwise. */
	addCueClef(stave: Stave, clef: Clef): void {
		const { size, scale } = this.signatures.clefSize(clef, true);
		const name = this.signatures.drawnClefName(clef);
		const annotation = this.signatures.vexflowClefAnnotation(clef.octaveChange);
		const cueClef = new CueClef(name, size, annotation);
		stave.addModifier(cueClef, StaveModifierPosition.BEGIN);
		this.dressClefGlyph(
			stave,
			cueClef,
			scale,
			this.signatures.clefGlyph(name, annotation),
		);
	}

	/* A clef change partway along a system, small unless its size attribute says otherwise. */
	addClefChange(stave: Stave, measure: Measure, staffNumber: string): void {
		const clef = measure.getClef(staffNumber);
		if (!clef) {
			return;
		}
		const { size, scale } = this.signatures.clefSize(clef, true);
		const name = this.signatures.drawnClefName(clef);
		const annotation = this.signatures.vexflowClefAnnotation(clef.octaveChange);
		stave.addClef(name, size, annotation);
		this.dressClef(stave, scale, this.signatures.clefGlyph(name, annotation));
	}

	/* A clef change drawn before the barline (at the end of the preceding measure),
	 * small unless its size attribute says otherwise. */
	addEndClefChange(stave: Stave, measure: Measure, staffNumber: string): void {
		const clef = measure.getClef(staffNumber);
		if (!clef) {
			return;
		}
		const { size, scale } = this.signatures.clefSize(clef, true);
		const name = this.signatures.drawnClefName(clef);
		const annotation = this.signatures.vexflowClefAnnotation(clef.octaveChange);
		const clefGlyph = new ClefGlyph(name, size, annotation);
		stave.addModifier(clefGlyph, StaveModifierPosition.END);
		this.dressClef(stave, scale, this.signatures.clefGlyph(name, annotation));
		// End modifiers lay out from right to left. The divider already supplies
		// some clearance on its left, so add only what it lacks.
		const [barline] = stave.getModifiers(
			StaveModifierPosition.END,
			Barline.CATEGORY,
		);
		const barPadding = barline?.getLayoutMetrics()?.paddingLeft ?? 0;
		clefGlyph.setLayoutMetrics({
			xMin: 0,
			xMax: clefGlyph.getWidth(),
			paddingLeft: 0,
			paddingRight: Math.max(0, stave.getSpacingBetweenLines() - barPadding),
		});
	}

	/*
	 * The naturals a <cancel location="before-barline"> hangs at the end of the measure before
	 * the key change, ahead of its barline, at the clef that measure ends in.
	 */
	addEndCancel(stave: Stave, cancel: KeyCancel, clef: Clef | null): void {
		stave.addModifier(
			new BeforeBarlineCancel(
				cancel.spec,
				clef ? this.signatures.clefName(clef) : 'treble',
			).setPosition(StaveModifierPosition.END),
			StaveModifierPosition.END,
		);
	}

	/*
	 * A cautionary key change at the end of a system: the key the next system opens with,
	 * with the naturals of the key it replaces, at the clef the system ends in.
	 */
	addEndKey(
		stave: Stave,
		key: Key,
		cancel: KeyCancel | null,
		clef: Clef | null,
		endBarInset = 0,
	): void {
		const spec = this.signatures.vexflowKeySpec(key);
		if (!spec) {
			return;
		}
		const sig = new CancellingKeySignature(
			spec,
			cancel?.spec,
			clef ? this.signatures.clefName(clef) : 'treble',
			cancel?.location === 'right',
		).setPosition(StaveModifierPosition.END);
		stave.addModifier(sig, StaveModifierPosition.END);
		if (endBarInset > 0) {
			sig.format();
			const [barline] = stave.getModifiers(
				StaveModifierPosition.END,
				Barline.CATEGORY,
			);
			const barPadding = barline?.getLayoutMetrics()?.paddingLeft ?? 0;
			const clearance = endBarInset + stave.getSpacingBetweenLines() * 0.6;
			const paddingRight = Math.max(0, clearance - barPadding);
			if (paddingRight > 0) {
				sig.setLayoutMetrics({
					xMin: 0,
					xMax: sig.getWidth(),
					paddingLeft: 5,
					paddingRight,
				});
			}
		}
	}

	/*
	 * A cautionary time signature at the end of a system, placed after the closing barline
	 * when the next system opens in a different metre.
	 */
	addEndTimeSignature(stave: Stave, time: Time, timeSpec: string): void {
		const extended = this.signatures.extendedTimeSpec(time);
		const sig = extended
			? new ExtendedTimeSignature(extended)
			: new TimeSignature(timeSpec);
		scaleTimeSignature(sig, stave);
		sig.setPosition(StaveModifierPosition.END);
		stave.addModifier(sig, StaveModifierPosition.END);
	}

	/* The key in effect at `measure`'s start, spelled out accidental by accidental when the
	 * document writes it that way (vexflow's own KeySignature can't take such a spec). */
	addKey(
		stave: Stave,
		measure: Measure,
		staffNumber: string,
		cancel?: KeyCancel,
		clefOverride?: Clef | null,
	): void {
		const key = measure.getKey(staffNumber);
		if (key?.getAttribute('print-object') === 'no') {
			return;
		}
		const customKey = this.customKey(measure, staffNumber, clefOverride);
		const spec = this.signatures.vexflowKeySpec(key);
		if (customKey.length > 0) {
			stave.addModifier(
				new CustomKeySignature(customKey).setPosition(
					StaveModifierPosition.BEGIN,
				),
				StaveModifierPosition.BEGIN,
			);
		} else if (spec) {
			stave.addModifier(
				new CancellingKeySignature(
					spec,
					cancel?.spec,
					this.clefName(measure, staffNumber, clefOverride),
					cancel?.location === 'right',
				).setPosition(StaveModifierPosition.BEGIN),
				StaveModifierPosition.BEGIN,
			);
		}
	}

	/* The accidentals of a <key> spelled out by <key-step>/<key-alter>; empty for an ordinary
	 * <fifths> key. The positions depend on the clef, so this is read per stave. */
	customKey(
		measure: Measure,
		staffNumber: string,
		clefOverride?: Clef | null,
	): ReturnType<SignatureTranslator['customKeyAccidentals']> {
		const key = measure.getKey(staffNumber);
		return key
			? this.signatures.customKeyAccidentals(
					key,
					this.clefName(measure, staffNumber, clefOverride),
				)
			: [];
	}

	/* The clef in effect at `measure`'s start, as a comparable spec (null when none is set). */
	clefSpec(measure: Measure, staffNumber: string): string | null {
		return this.signatures.vexflowClefSpec(measure.getClef(staffNumber));
	}

	private clefName(
		measure: Measure,
		staffNumber: string,
		clefOverride?: Clef | null,
	): string {
		const clef =
			clefOverride !== undefined ? clefOverride : measure.getClef(staffNumber);
		return clef ? this.signatures.clefName(clef) : 'treble';
	}

	/* The clef just added, drawn with the document's `glyph` (null keeps vexflow's), scaled by
	 * `scale` and by a staff-size staff's share of full size. */
	private dressClef(stave: Stave, scale: number, glyph: string | null): void {
		const clefs = stave.getModifiers(undefined, 'Clef') as ClefGlyph[];
		const clef = clefs[clefs.length - 1];
		if (clef) {
			this.dressClefGlyph(stave, clef, scale, glyph);
		}
	}

	private dressClefGlyph(
		stave: Stave,
		clef: ClefGlyph,
		scale: number,
		glyph: string | null,
	): void {
		const ratio = staveRatio(stave);
		setClefGlyph(clef, glyph);
		scaleClefGlyph(clef, scale * ratio);
	}
}
