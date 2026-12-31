import type { Part } from '@stringsync/mdom';
import {
	Barline,
	KeySignature,
	type RenderContext,
	type Stave,
	StaveConnector,
	StaveModifierPosition,
	TimeSignature,
} from 'vexflow/core';
import {
	type BarStroke,
	barRects,
	drawBarConnector,
	drawsFinalBarline,
} from './barline-widths';
import {
	BRACKET_X_SHIFT,
	CONNECTOR_VERTICAL_OVERHANG,
	DEFAULT_STAFF_LINE_WIDTH,
	EPSILON,
	LABEL_GAP,
	SQUARE_BRACKET_ARM,
	SQUARE_BRACKET_THICKNESS,
} from './constants';
import { DetailedStave } from './detailed-stave';
import { alignBarline } from './document-barline';
import { DocumentTabStave } from './document-tab-stave';
import type { GroupTimeSignature } from './group-time-signature';
import { drawLabelSpans } from './label-spans';
import type { PartGroup, ScoreReader } from './score-reader';
import type { StavePlan, SystemStavePlan } from './stave-plan';

/*
 * One measure column's connector inputs, snapshotted from the measure loop at each call:
 * where the column sits, the system staves it spans, and the repeat/bar-style state
 * resolved for its measure.
 */
export interface ConnectorColumn {
	/** Left edge of the measure column. */
	measureX: number;
	systemIndex: number;
	isSystemStart: boolean;
	/** True when `<print><measure-layout><measure-distance>` separated this measure from the previous one. */
	hasLeadingGap?: boolean;
	/** Whether this is the last measure DRAWN (it closes with the thin-thick end line). */
	isLastMeasure: boolean;
	/** The measure's right <bar-style>, or null when it declares none. */
	barStyle: string | null;
	/** Explicit MusicXML `@color` on the right barline or its `<bar-style>`, or null. */
	barColor?: string | null;
	/** Each part's right <bar-style> for this measure, or null when it declares none.
	 * A part with 'none' omits its right barline even on a multi-stave system. */
	partBarStyles?: ReadonlyArray<string | null>;
	/** Whether the measure closes with a backward repeat. */
	repeatEnd: boolean;
	/** Whether that repeat butts against the next measure's forward repeat on the same
	 * line, printing as one back-to-back sign. */
	repeatBoth: boolean;
	/** Where the column's opening repeat sign sits once aligned across its staves, or null
	 * when there is no such sign. */
	begRepeatX: number | null;
	/** Where the column's closing barline sits when system-end courtesy signatures pull it
	 * left of the stave's right edge, or null when it sits at the stave edge. */
	endBarX?: number | null;
	/** The system's top and bottom staves at this column; undefined until a stave exists. */
	systemTop: Stave | undefined;
	systemBottom: Stave | undefined;
	/** This column's top/bottom stave per part index, so a <part-group> connector can span
	 * from one part's top stave to another's bottom. Sparse: a part with no measure here
	 * has no entry. */
	partStaves: ReadonlyArray<{ top: Stave; bottom: Stave } | undefined>;
	/** All staves per part index in top-to-bottom order, for Mensurstrich inter-stave barlines. */
	partAllStaves?: ReadonlyArray<readonly Stave[] | undefined>;
	/** The column's large `<group-time>` signatures by span index. */
	groupTimes?: ReadonlyMap<number, GroupTimeSignature>;
	/** Per-system staff visibility after suppressing empty print-object="no" staves. */
	systemStaves?: SystemStavePlan;
}

/*
 * Draws the vertical furniture joining a system's staves: the bracket and <part-group>
 * connectors (with their group names) at a system start, the barline runs tying each
 * measure's end line across parts, and the repeat/custom barlines vexflow has no
 * connector or Barline type for. One instance lives and dies with its DrawPass.
 */
export class ConnectorDrawer {
	private readonly parts: Part[];
	private readonly partGroups: PartGroup[];
	private readonly groupTimeSpans: ReadonlyArray<{
		fromPart: number;
		toPart: number;
	}>;
	private readonly mensurstrichSpans: ReadonlyArray<{
		fromPart: number;
		toPart: number;
	}>;
	private readonly mensurstrichParts: ReadonlySet<number>;
	private readonly barlineBreaks: ReadonlySet<number>;
	private readonly totalStaves: number;
	private readonly labelIndent: number;
	private readonly partLabelIndent: number;
	private readonly laterLabelIndent: number;
	private readonly abbreviationIndent: number;
	private readonly labelFont: string;
	private readonly documentFonts: boolean;
	private readonly notationColor: string;
	private readonly textColor: string;

	constructor(
		private readonly context: RenderContext,
		readonly _reader: ScoreReader,
		private readonly staves: StavePlan,
		opts: ConnectorDrawerOptions,
	) {
		this.parts = opts.parts;
		this.partGroups = opts.partGroups;
		this.groupTimeSpans = opts.groupTimeSpans ?? [];
		this.mensurstrichSpans = opts.mensurstrichSpans ?? [];
		const mensurParts = new Set<number>();
		for (const span of this.mensurstrichSpans) {
			for (let p = span.fromPart; p <= span.toPart; p++) {
				mensurParts.add(p);
			}
		}
		this.mensurstrichParts = mensurParts;
		this.barlineBreaks = opts.barlineBreaks;
		this.totalStaves = opts.totalStaves;
		this.labelIndent = opts.labelIndent;
		this.partLabelIndent = opts.partLabelIndent;
		this.laterLabelIndent = opts.laterLabelIndent;
		this.abbreviationIndent = opts.abbreviationIndent;
		this.labelFont = opts.labelFont;
		this.documentFonts = opts.documentFonts ?? false;
		this.notationColor = opts.notationColor;
		this.textColor = opts.textColor;
	}

	/*
	 * Join the whole system across all parts with a shared left line at the
	 * system start, and a closing line at the system end.
	 */
	drawConnectors(column: ConnectorColumn): void {
		this.drawGroupTimes(column);
		const { systemTop, systemBottom } = column;
		if (!systemTop || !systemBottom) {
			return;
		}
		const staveCount = column.systemStaves?.totalStaves ?? this.totalStaves;
		if (column.isSystemStart) {
			this.drawSystemStart(column);
		} else if (column.hasLeadingGap && staveCount > 1) {
			drawBarConnector(this.context, {
				top: systemTop,
				bottom: systemBottom,
				type: 'singleLeft',
			});
		}
		if (staveCount > 1) {
			// A repeat's bars run the full height of the system like any other barline, but its
			// dots belong to each stave, and no connector type draws dots. So each stave draws
			// the whole sign itself and a connector retraces just the bars, using the same
			// stroke geometry to fill the gaps between staves.
			if (column.begRepeatX !== null) {
				this.drawRepeatConnector(
					column,
					'boldDoubleLeft',
					column.begRepeatX - systemTop.getX(),
				);
			}
			// Every measure's end line gets a connector joining the part's staves, so
			// internal barlines are tied across staves and not just drawn per-stave.
			// The piece's final measure gets a bold thin-thick connector to match its
			// end barline; all other measure ends get a plain single line.
			const endBarShift =
				column.endBarX !== null && column.endBarX !== undefined
					? column.endBarX - (systemTop.getX() + systemTop.getWidth())
					: 0;
			if (column.repeatEnd) {
				this.drawRepeatConnector(column, 'boldDoubleRight', endBarShift);
				// A back-to-back sign closes and reopens on the same line: the reopening half
				// sits at the same x, so its connector shifts out to the measure's right edge.
				if (column.repeatBoth) {
					this.drawRepeatConnector(
						column,
						'boldDoubleLeft',
						systemTop.getWidth() + endBarShift,
					);
				}
				return;
			}
			const customStyle =
				column.barStyle && Object.hasOwn(CUSTOM_BAR_STYLES, column.barStyle)
					? CUSTOM_BAR_STYLES[column.barStyle]
					: undefined;
			if (customStyle) {
				// Abbreviated per-stave dividers (`tick`, `short`) never bridge across staves;
				// drawCustomBarline already painted each stave's own mark.
				if (customStyle.span) {
					return;
				}
				for (const run of this.barlineRuns(column)) {
					this.paintCustomBarConnector(
						run.top,
						run.bottom,
						customStyle,
						column.barColor,
						column.endBarX,
					);
				}
				return;
			}
			let type: 'singleRight' | 'thinDouble' | 'final' = 'singleRight';
			if (column.barStyle === 'light-light') {
				type = 'thinDouble';
			} else if (
				drawsFinalBarline(
					column.barStyle,
					column.isLastMeasure,
					column.repeatEnd,
				)
			) {
				type = 'final';
			}
			if (type === 'singleRight' && this.mensurstrichSpans.length > 0) {
				for (const run of this.barlineRuns(column, this.mensurstrichParts)) {
					drawBarConnector(this.context, {
						top: run.top,
						bottom: run.bottom,
						type,
						xShift: endBarShift,
					});
				}
				this.drawMensurstrichBarlines(column);
			} else {
				for (const run of this.barlineRuns(column)) {
					drawBarConnector(this.context, {
						top: run.top,
						bottom: run.bottom,
						type,
						xShift: endBarShift,
					});
				}
			}
		}
	}

	/*
	 * Draw `<group-barline>Mensurstrich</group-barline>` barlines: vertical strokes placed ONLY
	 * in the gaps between consecutive staves of each Mensurstrich part-group, never through the
	 * staff lines themselves.
	 */
	private drawMensurstrichBarlines(column: ConnectorColumn): void {
		for (const span of this.mensurstrichSpans) {
			const staves: Stave[] = [];
			for (let p = span.fromPart; p <= span.toPart; p++) {
				if (column.partBarStyles?.[p] === 'none') {
					continue;
				}
				const partList = column.partAllStaves?.[p];
				if (partList && partList.length > 0) {
					staves.push(...partList);
				} else {
					const bounds = column.partStaves[p];
					if (bounds) {
						staves.push(bounds.top);
						if (bounds.bottom !== bounds.top) {
							staves.push(bounds.bottom);
						}
					}
				}
			}
			if (staves.length < 2) {
				continue;
			}
			this.context.openGroup('vexml-staveconnector');
			try {
				this.context.save();
				this.context.setFillStyle(this.notationColor);
				for (let i = 0; i < staves.length - 1; i++) {
					const upper = staves[i];
					const lower = staves[i + 1];
					if (!upper || !lower) {
						continue;
					}
					const topY =
						typeof upper.getNumLines === 'function'
							? upper.getYForLine(upper.getNumLines() - 1)
							: upper.getBottomLineY();
					const bottomY = lower.getYForLine(0);
					if (bottomY <= topY) {
						continue;
					}
					const x = column.endBarX ?? upper.getX() + upper.getWidth();
					for (const [offset, width] of barRects(['light'])) {
						this.context.fillRect(x + offset, topY, width, bottomY - topY);
					}
				}
				this.context.restore();
			} finally {
				this.context.closeGroup();
			}
		}
	}

	/*
	 * Each `<group-time/>` group's one large time signature, stood across its staves from the
	 * first part's top stave to the last part's bottom one.
	 */
	private resolveGroupSpan(
		group: Pick<PartGroup, 'fromPart' | 'toPart'>,
		systemStaves?: SystemStavePlan,
	): { fromPart: number; toPart: number } | null {
		if (systemStaves && this.parts.length > 0) {
			return systemStaves.activeGroupSpan(this.parts, group);
		}
		if (
			this.parts.length > 0 &&
			typeof this.staves.activeGroupSpan === 'function'
		) {
			return this.staves.activeGroupSpan(this.parts, group);
		}
		return { fromPart: group.fromPart, toPart: group.toPart };
	}

	private drawGroupTimes(column: ConnectorColumn): void {
		const activePlan = column.systemStaves ?? this.staves;
		for (const [index, sign] of column.groupTimes ?? []) {
			const span = this.groupTimeSpans[index];
			const visible =
				span &&
				this.parts.length > 0 &&
				typeof activePlan.visibleSpanOf === 'function'
					? activePlan.visibleSpanOf(this.parts, span)
					: span;
			const top = visible
				? column.partStaves[visible.fromPart]?.top
				: undefined;
			const bottom = visible
				? column.partStaves[visible.toPart]?.bottom
				: undefined;
			if (top && bottom) {
				sign.draw(this.context, top, bottom);
			}
		}
	}

	/*
	 * The furniture left of a system's first measure that spans parts: the plain left line
	 * closing the staves' left edge, the bracket of a notation+tab pair split across parts,
	 * and the <part-group> connectors and names. A lone stave still draws an explicit
	 * single-part `<part-group>` symbol (Behind Bars pp. 516, 597).
	 */
	drawSystemStart(column: ConnectorColumn): void {
		const { systemTop, systemBottom } = column;
		if (!systemTop || !systemBottom) {
			return;
		}
		const staveCount = column.systemStaves?.totalStaves ?? this.totalStaves;
		const activePlan = column.systemStaves ?? this.staves;
		if (staveCount > 1) {
			// Every multi-stave system gets a plain left line closing the staves' left
			// edge. A notation+tab pair split across separate parts also gets a bracket
			// (the cross-part analog of the single-part bracket), drawn just outside it.
			drawBarConnector(this.context, {
				top: systemTop,
				bottom: systemBottom,
				type: 'singleLeft',
			});
			if (activePlan.partsPairTabWithNotation(this.parts)) {
				// The bracket's x comes entirely from its top stave; nudge that 4px left
				// so the bracket sits just outside the system line with a small gap, then
				// restore.
				withShiftedStaveX(systemTop, column.measureX - BRACKET_X_SHIFT, () => {
					this.context.openGroup('vexml-staveconnector');
					try {
						new StaveConnector(systemTop, systemBottom)
							.setType('bracket')
							.setContext(this.context)
							.draw();
					} finally {
						this.context.closeGroup();
					}
				});
			}
		}
		if (staveCount > 1 || this.partGroups.length > 0) {
			this.drawPartGroupConnectors(column);
			this.drawPartGroupNames(column);
		}
	}

	/*
	 * Join a part's own staves at a system start with the symbol and staff range its
	 * <part-symbol> names (brace by default; bracket for guitar notation+tab pairs;
	 * square, line, or nothing for 'none').
	 */
	drawPartSymbol(
		part: Part,
		stavesByNumber: ReadonlyMap<string, Stave>,
		measureX: number,
		systemStaves?: SystemStavePlan,
	): void {
		const spec = (systemStaves ?? this.staves).partSymbolOf(part);
		if (!spec) {
			return;
		}
		const top = stavesByNumber.get(spec.topStaff);
		const bottom = stavesByNumber.get(spec.bottomStaff);
		if (!top || !bottom || top === bottom) {
			return;
		}
		if (spec.kind === 'square') {
			this.drawSquareBracket(top, bottom, measureX - BRACKET_X_SHIFT);
			return;
		}
		// Match the cross-part path: a bracket or line's x comes entirely from its top stave,
		// so nudge it 4px left to sit just outside the system line with a small gap, then
		// restore. A brace keeps its own placement.
		const connectorType = spec.kind === 'line' ? 'singleLeft' : spec.kind;
		const targetX =
			spec.kind === 'bracket' || spec.kind === 'line'
				? measureX - BRACKET_X_SHIFT
				: measureX;
		withShiftedStaveX(top, targetX, () => {
			this.context.openGroup('vexml-staveconnector');
			try {
				new StaveConnector(top, bottom)
					.setType(connectorType)
					.setContext(this.context)
					.draw();
			} finally {
				this.context.closeGroup();
			}
		});
	}

	/*
	 * Square up closing barlines across a column when any stave carries system-end courtesy
	 * key or time signatures: every stave's end barline (and any courtesy clef or
	 * before-barline cancel ahead of it) shifts left to the leftmost barline x, and its
	 * note/tie end x follows so slurs, ties, hairpins and lyric extenders stop at the shared
	 * barline. Returns that shared x, or null when every barline sits at the stave edge.
	 */
	alignEndBarlines(staves: readonly Stave[]): number | null {
		if (staves.length === 0) {
			return null;
		}
		let minBarX = Infinity;
		let pulledLeft = false;
		for (const stave of staves) {
			const barline = stave.getModifiers(
				StaveModifierPosition.END,
				Barline.CATEGORY,
			)[0];
			if (!barline) {
				continue;
			}
			const x = barline.getX();
			if (x < minBarX) {
				minBarX = x;
			}
			if (x < stave.getX() + stave.getWidth() - EPSILON) {
				pulledLeft = true;
			}
		}
		if (!pulledLeft || !Number.isFinite(minBarX)) {
			return null;
		}
		for (const stave of staves) {
			const barline = stave.getModifiers(
				StaveModifierPosition.END,
				Barline.CATEGORY,
			)[0];
			if (!barline) {
				continue;
			}
			const shift = minBarX - barline.getX();
			if (shift >= -EPSILON) {
				continue;
			}
			barline.setX(minBarX);
			for (const modifier of stave.getModifiers(StaveModifierPosition.END)) {
				const category = modifier.getCategory();
				if (
					category === Barline.CATEGORY ||
					category === KeySignature.CATEGORY ||
					category === TimeSignature.CATEGORY
				) {
					continue;
				}
				modifier.setX(modifier.getX() + shift);
			}
			if (stave instanceof DetailedStave || stave instanceof DocumentTabStave) {
				stave.setNoteEndX(stave.getNoteEndX() + shift);
			}
		}
		return minBarX;
	}

	/* A connected pair uses the top stave's spacing so mixed-size staves share two strokes. */
	alignBarlines(column: ConnectorColumn, staves: readonly Stave[]): void {
		const { systemTop } = column;
		if (systemTop && (column.repeatEnd || column.begRepeatX !== null)) {
			for (const stave of staves) {
				if (column.repeatEnd) {
					alignBarline(stave, systemTop);
				}
				if (column.begRepeatX !== null) {
					alignBarline(stave, systemTop, StaveModifierPosition.BEGIN);
				}
			}
		}
		if (column.barStyle !== 'light-light' || column.repeatEnd) {
			return;
		}
		for (const { top, bottom } of this.barlineRuns(column)) {
			for (const stave of staves) {
				if (stave.getY() >= top.getY() && stave.getY() <= bottom.getY()) {
					alignBarline(stave, top);
				}
			}
		}
	}

	/*
	 * The vertical runs a measure's barline connector is drawn in: one per unbroken stretch of
	 * parts (see barlineBreaks), which by default means one run per part. A run always spans
	 * whole parts: a part's own staves are joined by its barline, which is what the brace on a
	 * grand staff means. An ungrouped single-part system has no breaks and yields one run.
	 */
	barlineRuns(
		column: ConnectorColumn,
		skipParts?: ReadonlySet<number>,
	): Array<{ top: Stave; bottom: Stave }> {
		const systemTop = column.systemTop;
		const systemBottom = column.systemBottom;
		if (!systemTop || !systemBottom) {
			return [];
		}
		const suppressed = (partIndex: number): boolean =>
			column.partBarStyles?.[partIndex] === 'none' ||
			(skipParts?.has(partIndex) ?? false);
		const anySuppressed =
			(skipParts !== undefined && skipParts.size > 0) ||
			(column.partBarStyles !== undefined
				? column.partBarStyles.some((style) => style === 'none')
				: column.barStyle === 'none');
		const activePlan = column.systemStaves ?? this.staves;
		const hasPartialPartSymbol = this.parts.some(
			(part) => activePlan.partSymbolOf?.(part)?.partial === true,
		);
		if (
			this.barlineBreaks.size === 0 &&
			!anySuppressed &&
			!hasPartialPartSymbol
		) {
			return [{ top: systemTop, bottom: systemBottom }];
		}
		if (column.partStaves.length === 0) {
			return anySuppressed ? [] : [{ top: systemTop, bottom: systemBottom }];
		}
		const runs: Array<{ top: Stave; bottom: Stave }> = [];
		let top: Stave | undefined;
		let bottom: Stave | undefined;
		for (const [partIndex, staves] of column.partStaves.entries()) {
			if (suppressed(partIndex)) {
				// A part with `<bar-style>none</bar-style>` omits its barline and breaks any
				// run that was spanning into it.
				if (top && bottom) {
					runs.push({ top, bottom });
					top = undefined;
					bottom = undefined;
				}
				continue;
			}
			const part = this.parts[partIndex];
			const spec = part ? activePlan.partSymbolOf?.(part) : null;
			const partAll = column.partAllStaves?.[partIndex];
			if (part && spec?.partial && partAll && partAll.length > 1) {
				const visible = activePlan.visibleNumbers(part);
				const topIdx = visible.indexOf(spec.topStaff);
				const botIdx = visible.indexOf(spec.bottomStaff);
				if (
					topIdx >= 0 &&
					botIdx > topIdx &&
					partAll.length === visible.length
				) {
					if (topIdx > 0) {
						if (top && bottom) {
							runs.push({ top, bottom });
							top = undefined;
							bottom = undefined;
						}
						for (let i = 0; i < topIdx; i++) {
							const lone = partAll[i];
							if (lone) {
								runs.push({ top: lone, bottom: lone });
							}
						}
					}
					top ??= partAll[topIdx];
					bottom = partAll[botIdx];
					if (
						(botIdx < partAll.length - 1 ||
							this.barlineBreaks.has(partIndex)) &&
						top &&
						bottom
					) {
						runs.push({ top, bottom });
						top = undefined;
						bottom = undefined;
					}
					for (let i = botIdx + 1; i < partAll.length; i++) {
						const lone = partAll[i];
						if (lone) {
							runs.push({ top: lone, bottom: lone });
						}
					}
					continue;
				}
			}
			// A part with no measure in this column has no staves; it can't close a run, and
			// leaving the open one running past it matches what the single-connector path did.
			if (staves) {
				top ??= staves.top;
				bottom = staves.bottom;
			}
			if (this.barlineBreaks.has(partIndex) && top && bottom) {
				runs.push({ top, bottom });
				top = undefined;
				bottom = undefined;
			}
		}
		if (top && bottom) {
			runs.push({ top, bottom });
		}
		// A run of one stave draws nothing useful (a connector needs two), but the stave's own
		// end barline already covers it, so the empty case is correct, not a gap.
		return runs;
	}

	/*
	 * Paint this measure's end barline for the <bar-style> values vexflow has no Barline type
	 * for (see CUSTOM_BAR_STYLES). buildStave left the stave's end bar as NONE for these, so
	 * this is the only line drawn there, laid down right after the stave so it sits under the
	 * notes like any other barline. A repeat sign at the same edge wins and is already drawn,
	 * so it suppresses this.
	 */
	drawCustomBarline(stave: Stave, column: ConnectorColumn): void {
		if (column.repeatEnd || column.repeatBoth || !column.barStyle) {
			return;
		}
		const style = Object.hasOwn(CUSTOM_BAR_STYLES, column.barStyle)
			? CUSTOM_BAR_STYLES[column.barStyle]
			: undefined;
		if (!style) {
			return;
		}
		// On a multi-stave system, full-height custom styles draw once across each barline run
		// in drawConnectors so dashes/dots stay continuous and never double-paint per stave.
		const staveCount = column.systemStaves?.totalStaves ?? this.totalStaves;
		if (staveCount > 1 && !style.span) {
			return;
		}
		this.paintBarStyle(
			stave,
			column.endBarX ?? stave.getX() + stave.getWidth(),
			column.barStyle,
			column.barColor,
		);
	}

	/* Paint one <bar-style> vexflow has no Barline type for, as a vertical stroke at `x` on
	 * `stave` (see CUSTOM_BAR_STYLES). A style vexflow does draw is a no-op here: it was
	 * already drawn with the stave, or with the mid-measure BarNote standing in its place. */
	paintBarStyle(
		stave: Stave,
		x: number,
		barStyle: string,
		color?: string | null,
	): void {
		this.context.openGroup('vexml-stavebarline');
		try {
			const style = Object.hasOwn(CUSTOM_BAR_STYLES, barStyle)
				? CUSTOM_BAR_STYLES[barStyle]
				: undefined;
			if (!style) {
				return;
			}
			const spacing = stave.getSpacingBetweenLines();
			const bounds = stave.getBarlineBounds();
			// A `span` is measured in staff spaces down from the top line; without one the bar
			// runs the full barline bounds, the way every vexflow barline does.
			const [from, to] = style.span ?? [0, 0];
			const y = style.span
				? stave.getTopLineTopY() + from * spacing
				: bounds.topY;
			const height = style.span
				? (to - from) * spacing
				: bounds.botY - bounds.topY;
			this.paintCustomBars(x, y, height, spacing, style, color);
		} finally {
			this.context.closeGroup();
		}
	}

	/* Paint a full-height custom `<bar-style>` continuously from `top` to `bottom`. */
	private paintCustomBarConnector(
		top: Stave,
		bottom: Stave,
		style: CustomBarStyle,
		color?: string | null,
		endBarX?: number | null,
	): void {
		this.context.openGroup('vexml-staveconnector');
		try {
			const x = endBarX ?? top.getX() + top.getWidth();
			const spacing = top.getSpacingBetweenLines();
			const y = top.getBarlineBounds().topY;
			const height = bottom.getBarlineBounds().botY - y;
			this.paintCustomBars(x, y, height, spacing, style, color);
		} finally {
			this.context.closeGroup();
		}
	}

	private paintCustomBars(
		x: number,
		y: number,
		height: number,
		spacing: number,
		style: CustomBarStyle,
		color?: string | null,
	): void {
		this.context.save();
		this.context.setFillStyle(color ?? this.notationColor);
		const gap = style.gap === undefined ? undefined : style.gap * spacing;
		for (const [offset, width] of barRects(style.bars, gap)) {
			if (style.dash) {
				// fillRect can't dash, so walk the stroke in [on, off] runs. The last run is
				// clipped to the bar's height rather than overshooting past the bottom line.
				const [on, off] = style.dash;
				for (let dy = 0; dy < height; dy += on + off) {
					this.context.fillRect(
						x + offset,
						y + dy,
						width,
						Math.min(on, height - dy),
					);
				}
			} else {
				// Whole-pixel edges, so a stroke at a fractional x stays solid instead of grey.
				const left = Math.round(x + offset);
				const right = Math.max(left + 1, Math.round(x + offset + width));
				this.context.fillRect(left, y, right - left, height);
			}
		}
		this.context.restore();
	}

	/*
	 * The extent of the stave connector drawn at a system start (a bracket or brace joining a
	 * part's staves, or a notation+tab pair across parts), so the system-start measure box can
	 * grow to contain it. vexflow draws a bracket just left of the stave (BRACKET_X_SHIFT),
	 * insetting its bar/curl glyphs a little further and overhanging the curls past the top and
	 * bottom staff lines; a brace reaches further left but stays within the staff lines
	 * vertically. Returns null away from a system start, or when the only connector is the plain
	 * left line (which sits on measureX, already the box's left edge).
	 */
	connectorExtent(column: ConnectorColumn): {
		left: number;
		top: number;
		bottom: number;
	} | null {
		if (!column.isSystemStart || !column.systemTop || !column.systemBottom) {
			return null;
		}
		const activePlan = column.systemStaves ?? this.staves;
		const symbol = activePlan.systemSymbol(this.parts, this.partGroups);
		if (symbol === null) {
			return null;
		}
		const top = column.systemTop.getYForLine(0);
		const bottom = column.systemBottom.getBottomLineY();
		// The bracket's curls reach past the staves; a brace stops at their outer lines.
		const curl = symbol === 'bracket' ? CONNECTOR_VERTICAL_OVERHANG : 0;
		return {
			left:
				column.measureX -
				activePlan.systemOverhang(this.parts, this.partGroups),
			top: top - curl,
			bottom: bottom + curl,
		};
	}

	/*
	 * Draw the `<part-group>` symbols at a system start: one connector per group, from its
	 * first member part's top stave down to its last member's bottom stave. Nested groups
	 * step further left of the system so an inner symbol doesn't print over its outer one:
	 * the same "the connector's x comes from its top stave" nudge the notation+tab bracket
	 * uses, just repeated per depth.
	 *
	 * The nudge is restored right after each draw, so nothing downstream sees a moved stave.
	 */
	private drawPartGroupConnectors(column: ConnectorColumn): void {
		const drawable: Array<{
			group: PartGroup;
			symbol: NonNullable<PartGroup['symbol']>;
			top: Stave;
			bottom: Stave;
		}> = [];
		const activePlan = column.systemStaves ?? this.staves;
		for (const group of this.partGroups) {
			if (group.symbol === null) {
				continue;
			}
			const span = this.resolveGroupSpan(group, column.systemStaves);
			if (!span) {
				continue;
			}
			const top = column.partStaves[span.fromPart]?.top;
			const bottom = column.partStaves[span.toPart]?.bottom;
			if (!top || !bottom) {
				continue;
			}
			// A single-part <part-group> brace on a multi-stave part (e.g. a Sibelius Piano
			// export) duplicates the brace drawPartSymbol already drew on its staves. On a
			// single-stave part (top === bottom), drawPartSymbol drew nothing, so draw the
			// compressed single-stave brace here (Behind Bars p. 343).
			if (
				group.fromPart === group.toPart &&
				top !== bottom &&
				group.symbol === 'brace'
			) {
				continue;
			}
			drawable.push({ group, symbol: group.symbol, top, bottom });
		}
		for (const { group, symbol, top, bottom } of drawable) {
			const offset = activePlan.partGroupOffset(
				group,
				this.parts,
				this.partGroups,
			);
			if (symbol === 'square') {
				this.drawSquareBracket(
					top,
					bottom,
					column.measureX - BRACKET_X_SHIFT - offset,
				);
				continue;
			}
			const singleStaveBrace = symbol === 'brace' && top === bottom;
			// Groups with no inner sub-group or inner part symbol hug the system; each
			// nested level inside steps the outer connector further left. A single-stave
			// brace keeps the same x as a part's own grand-staff brace (no BRACKET_X_SHIFT)
			// so it aligns with multi-stave braces.
			const targetX =
				column.measureX - (singleStaveBrace ? 0 : BRACKET_X_SHIFT) - offset;
			withShiftedStaveX(top, targetX, () => {
				this.context.openGroup('vexml-staveconnector');
				try {
					new StaveConnector(top, bottom)
						.setType(symbol === 'line' ? 'singleLeft' : symbol)
						.setContext(this.context)
						.draw();
				} finally {
					this.context.closeGroup();
				}
			});
		}
	}

	/*
	 * Draw a thin right-angled `<group-symbol>square</group-symbol>` secondary bracket
	 * (Behind Bars pp. 518, 597): a vertical spine with short top and bottom horizontal arms
	 * pointing toward the staves, ending at `rightX`.
	 */
	private drawSquareBracket(top: Stave, bottom: Stave, rightX: number): void {
		const topY = top.getYForLine(0);
		const botY =
			bottom.getYForLine(bottom.getNumLines() - 1) + DEFAULT_STAFF_LINE_WIDTH;
		const leftX = rightX - SQUARE_BRACKET_ARM;
		const t = SQUARE_BRACKET_THICKNESS;
		this.context.openGroup('vexml-staveconnector');
		try {
			this.context.save();
			this.context.setFillStyle(this.notationColor);
			this.context.fillRect(leftX, topY, t, botY - topY);
			this.context.fillRect(leftX, topY, SQUARE_BRACKET_ARM, t);
			this.context.fillRect(leftX, botY - t, SQUARE_BRACKET_ARM, t);
			this.context.restore();
		} finally {
			this.context.closeGroup();
		}
	}

	/*
	 * Print each `<part-group>`'s `<group-name>` at the first system's start (its `<group-abbreviation>` on later ones), in the column of
	 * the left indent that sits OUTSIDE the part labels (see ScoreLayout.partLabelIndent) and
	 * vertically centered on the parts the group spans: the section heading a bracket in an
	 * orchestral score carries ("Oboe through Clarinet" over its three staves).
	 *
	 * Right-aligned like the part labels, so with several groups every name ends at the same x.
	 * Only drawn with showPartLabels on; the indent it needs is only reserved then.
	 */
	private drawPartGroupNames(column: ConnectorColumn): void {
		const first = column.systemIndex === 0;
		const total = first ? this.labelIndent : this.laterLabelIndent;
		const inner = first ? this.partLabelIndent : this.abbreviationIndent;
		if (column.partStaves.length === 0 || total <= inner) {
			return;
		}
		for (const group of this.partGroups) {
			const span = this.resolveGroupSpan(group, column.systemStaves);
			if (!span) {
				continue;
			}
			const top = column.partStaves[span.fromPart]?.top;
			const bottom = column.partStaves[span.toPart]?.bottom;
			const spans = first
				? (group.nameSpans ??
					(group.name ? [{ text: group.name, format: null }] : null))
				: (group.abbreviationSpans ??
					(group.abbreviation
						? [{ text: group.abbreviation, format: null }]
						: null));
			if (!spans || spans.length === 0 || !top || !bottom) {
				continue;
			}
			// Centered on the staff lines the group spans, the same measure a part label uses.
			const cy = (top.getYForLine(0) + bottom.getBottomLineY()) / 2;
			drawLabelSpans(this.context, spans, {
				rightX: column.measureX - inner - LABEL_GAP,
				cy,
				labelFont: this.labelFont,
				textColor: this.textColor,
				documentFonts: this.documentFonts,
			});
		}
	}

	/*
	 * A pair of thick parallel diagonal strokes separating two consecutive systems on a page
	 * (Behind Bars p. 521), centered at `(centerX, centerY)` so half protrudes into the margin.
	 */
	drawSystemDivider(centerX: number, centerY: number): void {
		const leftX = centerX - SYSTEM_DIVIDER_HALF_WIDTH;
		const rightX = centerX + SYSTEM_DIVIDER_HALF_WIDTH;
		const halfThick = SYSTEM_DIVIDER_THICKNESS / 2;
		this.context.openGroup('vexml-system-divider');
		try {
			this.context.save();
			this.context.setFillStyle(this.notationColor);
			for (const dy of [-SYSTEM_DIVIDER_HALF_SEP, SYSTEM_DIVIDER_HALF_SEP]) {
				const yLeft = centerY + dy + SYSTEM_DIVIDER_HALF_RISE;
				const yRight = centerY + dy - SYSTEM_DIVIDER_HALF_RISE;
				this.context.beginPath();
				this.context.moveTo(leftX, yLeft - halfThick);
				this.context.lineTo(rightX, yRight - halfThick);
				this.context.lineTo(rightX, yRight + halfThick);
				this.context.lineTo(leftX, yLeft + halfThick);
				this.context.closePath();
				this.context.fill();
			}
			this.context.restore();
		} finally {
			this.context.closeGroup();
		}
	}

	/* One half of a repeat sign carried down the system. `xShift` moves a left-sided connector
	 * off the stave's left edge: an opening repeat prints after the clef and signatures, and a
	 * back-to-back one prints at the measure's right edge. */
	private drawRepeatConnector(
		column: ConnectorColumn,
		type: 'boldDoubleLeft' | 'boldDoubleRight',
		xShift: number,
	): void {
		if (!column.systemTop || !column.systemBottom) {
			return;
		}
		drawBarConnector(this.context, {
			top: column.systemTop,
			bottom: column.systemBottom,
			type,
			xShift,
		});
	}
}

/* System divider stroke geometry in px (1 staff space = 10px): two parallel bold diagonal
 * bars rising left-to-right at ~24 deg, 2 spaces wide so half protrudes into the margin. */
export const SYSTEM_DIVIDER_HALF_WIDTH = 10;
const SYSTEM_DIVIDER_HALF_RISE = 4.5;
const SYSTEM_DIVIDER_THICKNESS = 3.8;
const SYSTEM_DIVIDER_HALF_SEP = 4;

/*
 * The bars of each <bar-style> vexflow has no type for, left to right, laid out by barRects
 * at the document's barline widths (a beam-weight heavy bar by default, the final barline's),
 * so a custom style sits flush with the plain dividers around it. `gap` is the space between
 * its bars in staff spaces, a repeat sign's third of a space, where it is not barRects' 2px.
 * `dash` turns the stroke into a broken line ([on, off]
 * lengths).
 *
 * 'tick' and 'short' are the abbreviated dividers: both are single thin strokes that cover
 * only part of the stave height, so they carry a `span` in staff-space units measured down
 * from the top line: a tick straddles the top line, a short one fills the middle two spaces.
 */
type CustomBarStyle = {
	bars: BarStroke[];
	gap?: number;
	dash?: [number, number];
	span?: [from: number, to: number];
};

const CUSTOM_BAR_STYLES: Record<string, CustomBarStyle> = {
	dotted: { bars: ['light'], dash: [1, 3] },
	dashed: { bars: ['light'], dash: [4, 4] },
	heavy: { bars: ['heavy'] },
	'heavy-light': { bars: ['heavy', 'ordinary'], gap: 1 / 3 },
	'heavy-heavy': { bars: ['heavy', 'heavy'], gap: 1 / 3 },
	tick: { bars: ['light'], span: [-0.5, 0.5] },
	short: { bars: ['light'], span: [1, 3] },
};

export interface ConnectorDrawerOptions {
	/** The score's parts, in render order. */
	parts: Part[];
	/** The <part-group> spans from the <part-list>, outermost first. Fixed for the score. */
	partGroups: PartGroup[];
	/** The part runs whose time signature draws once across them (`<group-time/>`). */
	groupTimeSpans?: ReadonlyArray<{ fromPart: number; toPart: number }>;
	/** The part runs whose ordinary barlines draw only in the gaps between staves (`<group-barline>Mensurstrich</group-barline>`). */
	mensurstrichSpans?: ReadonlyArray<{ fromPart: number; toPart: number }>;
	/** Part boundaries a barline must not run across (<group-barline>no</group-barline>).
	 * Empty for every score that doesn't ask, which is nearly all of them. */
	barlineBreaks: ReadonlySet<number>;
	/** Which kinds of stave the render shows, forwarded to every reader query so the
	 * connectors agree with the stave rows actually drawn. */
	totalStaves: number;
	/** The first system's reserved left indents (see ScoreLayout): the whole label column,
	 * and the inner band the part labels print in; group names go outside that. */
	labelIndent: number;
	partLabelIndent: number;
	/** The same two columns on systems after the first, holding the abbreviations. */
	laterLabelIndent: number;
	abbreviationIndent: number;
	labelFont: string;
	documentFonts?: boolean;
	notationColor: string;
	textColor: string;
}

/*
 * Temporarily shift `stave.x` to draw a StaveConnector, then restore both `x` and
 * vexml's aligned note start/end coordinates: VexFlow's `Stave.setX` marks the stave
 * unformatted, which would otherwise make the next `getNoteStartX()` re-run `format()`
 * and discard aligned coordinates for downstream spanners and lyric extenders.
 */
function withShiftedStaveX(
	stave: Stave,
	targetX: number,
	draw: () => void,
): void {
	const origX = stave.getX();
	if (targetX === origX) {
		draw();
		return;
	}
	const hasNoteStart =
		typeof stave.getNoteStartX === 'function' &&
		typeof stave.setNoteStartX === 'function';
	const origNoteStartX = hasNoteStart ? stave.getNoteStartX() : null;
	const hasNoteEnd =
		(stave instanceof DetailedStave || stave instanceof DocumentTabStave) &&
		typeof stave.getNoteEndX === 'function';
	const origNoteEndX = hasNoteEnd ? stave.getNoteEndX() : null;
	stave.setX(targetX);
	try {
		draw();
	} finally {
		stave.setX(origX);
		if (origNoteStartX !== null) {
			stave.setNoteStartX(origNoteStartX);
		}
		if (
			origNoteEndX !== null &&
			(stave instanceof DetailedStave || stave instanceof DocumentTabStave)
		) {
			stave.setNoteEndX(origNoteEndX);
		}
	}
}
