import { STAVE_CLEARANCE } from './constants';
import type { StaveSpill } from './spill-tracker';

/* What pass one measured, as the resolver reads it off DrawPass.run()'s result. */
export interface SpillReport {
	observedStaveSpill: ReadonlyMap<number, ReadonlyMap<number, StaveSpill>>;
	observedOverflow: ReadonlyMap<number, number>;
	lyricsStepped: boolean;
	harmoniesStepped?: boolean;
	voltasLifted: boolean;
	hairpinsStacked: boolean;
	ottavasStacked?: boolean;
	slursStacked?: boolean;
	trillsLifted?: boolean;
}

/* The resolver's verdict on a first pass: the re-spaced offsets, whether a second pass
 * has to redraw at all, and how much the tallest system grew (what the page floor and
 * scratch canvas must gain before the redraw). */
export interface PassRevision {
	systemStaveOffsets: Map<number, number[]>;
	needed: boolean;
	grewBy: number;
}

/*
 * Turns pass one's measurements into pass two's layout: re-space each system's staves
 * around the music actually drawn on them, and decide whether a redraw is needed at all.
 *
 * The layout planner gaps staves by fixed constants, which is right until a part's
 * content spills far enough past its staff lines to reach the next stave (deep ledger
 * lines, tall chords, a words direction or chord symbol riding above it). Given pass
 * one's measured spill, widen any gap that has to grow so the lower stave's highest
 * content clears the upper stave's lowest by STAVE_CLEARANCE. Gaps that already fit are
 * left exactly as planned, so ordinary scores keep their planned spacing.
 *
 * Resolved PER SYSTEM, which is what a reference engraving does: a piano's two staves
 * ride close together through a plain bar and open up under a bar that needs it, on the
 * same page. Sharing one worst case across the score instead would let the densest
 * measure in the piece set the gap for every line of it.
 *
 * Within a system, gaps planned at the same size stay the same size: the planned size is
 * what says whether a gap is within a part or between two of them, so widening one for a
 * single stave's chord symbol (and leaving its siblings alone) would read as uneven
 * part spacing rather than as room made for the symbol. Different planned sizes stay
 * independent, so a grand staff's inner gap doesn't drag the gaps around it open with it.
 */
type SpacedOffsetsOptions = {
	plannedBySystem?: ReadonlyMap<number, number[]>;
	fixedBySystem?: ReadonlyMap<number, readonly boolean[]>;
};

export class SpillResolver {
	/*
	 * Weigh a first pass: re-spaced offsets plus whether any of the four redraw triggers
	 * fired: a gap that had to widen, a system that rose above its own top (only
	 * meaningful with a system above it to collide with, hence systemCount), a stepped
	 * lyric verse, or a volta bracket the notes climbed through. `plannedBySystem` is the
	 * planned offsets of each system that has its own (the document's stave gaps), floors
	 * as `planned` is for the rest; `fixedBySystem` marks the gaps (by the row below them)
	 * kept as planned however far the music reaches (documentLayout 'strict').
	 */
	revise(
		planned: number[],
		report: SpillReport,
		systemCount: number,
		plannedBySystem?: ReadonlyMap<number, number[]>,
		fixedBySystem?: ReadonlyMap<number, readonly boolean[]>,
	): PassRevision {
		const plannedOf = (system: number) =>
			plannedBySystem?.get(system) ?? planned;
		const systemStaveOffsets = this.spacedOffsets(
			planned,
			report.observedStaveSpill,
			{ plannedBySystem, fixedBySystem },
		);
		const respace = [...systemStaveOffsets].some(([system, offsets]) =>
			offsets.some((o, i) => o !== plannedOf(system)[i]),
		);
		const needsOverflow =
			systemCount > 1 &&
			[...report.observedOverflow.values()].some((v) => v > 0);
		// A verse hangs at one height per system, but each measure column is formatted alone
		// and can only see its own notes, so a system whose columns wanted different heights
		// drew a stepped verse, and pass two pins the whole row to the deepest of them.
		const needsLyricPin = report.lyricsStepped;
		// Chord symbols above the staff and Roman numerals below likewise share one baseline
		// per system row; redraw when columns disagreed on pass one.
		const needsHarmonyPin = Boolean(report.harmoniesStepped);
		// A volta bracket is drawn with its stave, before the notes it spans are formatted, so
		// a measure whose notes climb through it is only visible after the fact. Pass two
		// redraws the brackets lifted clear.
		const needsVoltaLift = report.voltasLifted;
		// Likewise a hairpin, resolved once its system is drawn, can land on words placed with
		// their measure: pass two drops the words under it.
		const needsHairpinRoom = report.hairpinsStacked;
		// Likewise an above-stave ottava bracket, resolved once its system is drawn, can land
		// on tempo or other annotations placed with their measure: pass two lifts them clear.
		const needsOttavaRoom = Boolean(report.ottavasStacked);
		// Likewise a cross-measure slur, resolved once its system is drawn, can crowd
		// above-stave words placed with their measure: pass two lifts them clear.
		const needsSlurRoom = Boolean(report.slursStacked);
		// Likewise a trill wavy line that had to lift clear of spanned grace notes needs its
		// `tr` sign raised to match on pass two.
		const needsTrillLift = Boolean(report.trillsLifted);
		// Re-spacing makes a system taller, so the page floor and the scratch canvas both
		// have to grow before the redraw. Sized off the system that grew MOST: systems
		// grow by different amounts, and every one of them has to fit. Over-allocating
		// costs nothing: the final crop trims back to the content actually drawn.
		const grewBy = Math.max(
			0,
			...[...systemStaveOffsets].map(
				([system, offsets]) =>
					(offsets.at(-1) ?? 0) - (plannedOf(system).at(-1) ?? 0),
			),
		);
		return {
			systemStaveOffsets,
			needed:
				respace ||
				needsOverflow ||
				needsLyricPin ||
				needsHarmonyPin ||
				needsVoltaLift ||
				needsHairpinRoom ||
				needsOttavaRoom ||
				needsSlurRoom ||
				needsTrillLift,
			grewBy,
		};
	}

	spacedOffsets(
		planned: number[],
		spillBySystem: ReadonlyMap<number, ReadonlyMap<number, StaveSpill>>,
		opts: SpacedOffsetsOptions = {},
	): Map<number, number[]> {
		const { plannedBySystem, fixedBySystem } = opts;
		const bySystem = new Map<number, number[]>();
		for (const [system, spill] of spillBySystem) {
			bySystem.set(
				system,
				this.systemOffsets(
					plannedBySystem?.get(system) ?? planned,
					spill,
					fixedBySystem?.get(system),
				),
			);
		}
		return bySystem;
	}

	/* One system's stave offsets, from the spill measured on that system alone. */
	private systemOffsets(
		planned: number[],
		spill: ReadonlyMap<number, StaveSpill>,
		fixed?: readonly boolean[],
	): number[] {
		const drawnRows: number[] = [];
		for (let i = 0; i < planned.length; i++) {
			if (spill.has(i)) {
				drawnRows.push(i);
			}
		}
		if (drawnRows.length <= 1) {
			return [...planned];
		}
		// planned gap size -> the widest any gap of that size turned out to need.
		const resolved = new Map<number, number>();
		const plannedGaps: (number | null)[] = [];
		for (let j = 1; j < drawnRows.length; j++) {
			const prevRow = drawnRows[j - 1] as number;
			const row = drawnRows[j] as number;
			const above = spill.get(prevRow);
			const below = spill.get(row);
			const plannedGap = (planned[row] ?? 0) - (planned[prevRow] ?? 0);
			// A fixed gap stays as planned, and takes no part in the size groups below.
			if (fixed?.[row]) {
				plannedGaps.push(null);
				continue;
			}
			// Content bottom of the upper stave, and content top of the lower one, both
			// relative to their own stave y, so their difference is the gap they need.
			const needed =
				above && below
					? above.lineBottom +
						this.worstColumn(above.drop, below.rise) +
						STAVE_CLEARANCE -
						below.lineTop
					: plannedGap;
			plannedGaps.push(plannedGap);
			resolved.set(
				plannedGap,
				Math.max(resolved.get(plannedGap) ?? plannedGap, needed),
			);
		}

		const offsets = [...planned];
		let prevRow = drawnRows[0] as number;
		for (let j = 1; j < drawnRows.length; j++) {
			const row = drawnRows[j] as number;
			const plannedGap = plannedGaps[j - 1];
			const gap =
				plannedGap === null || plannedGap === undefined
					? (planned[row] ?? 0) - (planned[prevRow] ?? 0)
					: (resolved.get(plannedGap) ?? plannedGap);
			const nextOffset = (offsets[prevRow] ?? 0) + gap;
			const shift = nextOffset - (planned[row] ?? 0);
			// Carry any suppressed/spacer rows between prevRow and row along cleanly.
			for (let r = prevRow + 1; r < row; r++) {
				offsets[r] = (planned[r] ?? 0) + shift;
			}
			offsets[row] = nextOffset;
			prevRow = row;
		}
		// Carry any trailing suppressed/spacer rows after the last drawn row by its shift.
		const lastRow = drawnRows.at(-1) as number;
		const trailingShift = (offsets[lastRow] ?? 0) - (planned[lastRow] ?? 0);
		for (let r = lastRow + 1; r < planned.length; r++) {
			offsets[r] = (planned[r] ?? 0) + trailingShift;
		}
		return offsets;
	}

	/*
	 * How far two staves' content reaches into the gap between them, at the worst single x.
	 * `drop` is the upper stave's profile below its bottom line, `rise` the lower stave's above
	 * its top line, both columned by SPILL_COLUMN.
	 *
	 * Summed per column, not overall: the whole point is that a deep stem hanging over an empty
	 * patch of the stave below costs nothing. Taking the two maxima independently would size
	 * every gap for a collision that never happens: the run beamed low in bar 3 against the
	 * chord reaching high in bar 9. Columns absent from a map contribute 0, so a lone extreme
	 * still gets its own clearance and a gap with nothing in it comes out at 0 (the caller
	 * floors that at the planned spacing).
	 */
	private worstColumn(
		drop: ReadonlyMap<number, number>,
		rise: ReadonlyMap<number, number>,
	): number {
		let worst = 0;
		for (const [column, px] of drop) {
			worst = Math.max(worst, px + (rise.get(column) ?? 0));
		}
		for (const [column, px] of rise) {
			worst = Math.max(worst, px + (drop.get(column) ?? 0));
		}
		return worst;
	}
}
