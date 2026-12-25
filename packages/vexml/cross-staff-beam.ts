import { Rect } from 'core/geometry';
import {
	type Beam,
	type RenderContext,
	type Stave,
	Stem,
	type StemmableNote,
} from 'vexflow/core';

export interface CrossStaffBeamGeometry {
	slope: number;
	/** Primary beam centre Y at the first note's stem X. */
	y0: number;
	/** Primary beam top-edge Y at the first note's stem X. */
	primaryTopAtX0: number;
}

export interface CrossStaffBeamSegment {
	start: number;
	end: number;
	level: number;
	/** +1 = below primary beam (Stem.UP side), -1 = above primary beam (Stem.DOWN side), 0 = primary beam. */
	side: -1 | 0 | 1;
	noteIndices: number[];
}

export interface BeamLineSpan {
	start: number;
	end?: number;
}

export interface OuterCrossStaffNote {
	/** VexFlow key-line coordinate on the note's own stave (1 = bottom line, 5 = top line). */
	line: number;
	/** Middle line of the note's own stave in VexFlow key-line coordinates. */
	middleLine: number;
	/** Top visible line of the note's own stave in VexFlow key-line coordinates. */
	topLine: number;
	/** True when the note sits on a lower stave of the cross-staff group. */
	isLowerStaff: boolean;
}

/**
 * Top visible line in VexFlow key-line coordinates for a stave showing `staffLines`
 * visible lines centered in the 5-line frame (matches `staffMiddleLine`).
 */
export function staffTopLine(staffLines = 5): number {
	const lines = Math.min(5, Math.max(1, staffLines));
	return 5 - Math.floor((5 - lines) / 2);
}

/**
 * Unified outer stem direction for a cross-staff beamed group in `'outer'` mode:
 * - Any note on the lower staff rising above its top visible line (into the inter-staff gap)
 *   turns the group downward so the outer beam parks below the lower staff.
 * - Otherwise, count noteheads at/above vs below their own staff's middle line, breaking ties
 *   downward (`'down'`).
 */
export function outerCrossStaffStem(
	entries: readonly OuterCrossStaffNote[],
): 'up' | 'down' {
	let atOrAbove = 0;
	let below = 0;
	for (const entry of entries) {
		if (entry.isLowerStaff && entry.line > entry.topLine) {
			return 'down';
		}
		if (entry.line >= entry.middleLine) {
			atOrAbove += 1;
		} else {
			below += 1;
		}
	}
	return atOrAbove >= below ? 'down' : 'up';
}

/**
 * Whether `notes` form an inward-pointing double-stemmed cross-staff beam group:
 * notes span at least two staves, with upper-stave note(s) stemmed down and
 * lower-stave note(s) stemmed up (Behind Bars pp. 314–315).
 */
export function isCrossStaffDoubleStemmed(
	notes: readonly StemmableNote[],
): boolean {
	if (notes.length < 2) {
		return false;
	}
	const staves = distinctStaves(notes);
	if (staves.length < 2) {
		return false;
	}
	const upper = staves[0];
	const lower = staves[staves.length - 1];
	let hasUpperDown = false;
	let hasLowerUp = false;
	for (const note of notes) {
		if (note.isRest()) {
			continue;
		}
		const stave = note.getStave();
		if (stave === upper && note.getStemDirection() === Stem.DOWN) {
			hasUpperDown = true;
		} else if (stave === lower && note.getStemDirection() === Stem.UP) {
			hasLowerUp = true;
		}
	}
	return hasUpperDown && hasLowerUp;
}

/**
 * Compute slope and inter-staff vertical placement for a double-stemmed cross-staff beam
 * (Behind Bars pp. 314–315):
 * - Slope follows monotonic or outer-note pitch contour, staying horizontal when there is
 *   no net contour change, an alternating/repeated pattern, or when the majority of steps
 *   contradict the outer pitches.
 * - Vertical position equalizes the shortest stems in both directions while keeping the
 *   beam stack clear of both staves in the inter-staff space whenever room allows.
 */
export function crossStaffBeamGeometry(
	notes: readonly StemmableNote[],
	beamWidth: number,
	levelDistance: number,
	aboveLevels: number,
	belowLevels: number,
): CrossStaffBeamGeometry | null {
	const first = notes[0];
	const last = notes[notes.length - 1];
	const staves = distinctStaves(notes);
	if (!first || !last || staves.length < 2) {
		return null;
	}
	const upper = staves[0];
	const lower = staves[staves.length - 1];
	if (!upper || !lower) {
		return null;
	}
	const x0 = first.getStemX();
	const dx = last.getStemX() - x0;
	if (dx <= 0) {
		return null;
	}
	const space = upper.getSpacingBetweenLines();
	const upperBottom = upper.getYForLine(upper.getNumLines() - 1);
	const lowerTop = lower.getYForLine(0);

	const pitched = notes.filter((n) => !n.isRest());
	const headY = (note: StemmableNote): number => {
		const ys = note.getYs();
		return note.getStemDirection() === Stem.DOWN
			? Math.max(...ys)
			: Math.min(...ys);
	};

	let rise = crossStaffRise(pitched.map(headY), space, dx);

	const padTop = beamWidth / 2 + aboveLevels * levelDistance + 0.5 * space;
	const padBot = beamWidth / 2 + belowLevels * levelDistance + 0.5 * space;
	const avail = lowerTop - upperBottom - padTop - padBot;
	if (avail >= 0 && Math.abs(rise) > avail) {
		rise = Math.sign(rise) * avail;
	}

	let maxDown = -Infinity;
	let minUp = Infinity;
	for (const note of pitched) {
		const along = (rise * (note.getStemX() - x0)) / dx;
		const y = headY(note) - along;
		if (note.getStemDirection() === Stem.DOWN) {
			maxDown = Math.max(maxDown, y);
		} else {
			minUp = Math.min(minUp, y);
		}
	}

	const clearLo = upperBottom + padTop - Math.min(0, rise);
	const clearHi = lowerTop - padBot - Math.max(0, rise);
	const midGap = (upperBottom + lowerTop) / 2 - rise / 2;
	const yEqual =
		Number.isFinite(maxDown) && Number.isFinite(minUp)
			? (maxDown + minUp) / 2
			: midGap;

	const y0 =
		clearLo <= clearHi ? Math.min(Math.max(yEqual, clearLo), clearHi) : midGap;

	return {
		slope: rise / dx,
		y0,
		primaryTopAtX0: y0 - beamWidth / 2,
	};
}

/**
 * Determine secondary and fractional beam segments and their sides relative to the
 * primary beam (Behind Bars pp. 316–317):
 * - Fractional beams (hooks) always go on their note's stem side.
 * - Subdivisions whose stems share one direction (or whose outer stems share one
 *   direction) go on that stem side.
 * - A continuous secondary beam spanning two or more same-direction runs of length >= 2
 *   splits at the stem-direction change so each run sits on its own stem side without
 *   jutting corners.
 * - Subdivisions with opposing outer stems at the start of the group sit opposite the
 *   first stem; at the end of the group, on the first stem's side.
 */
export function crossStaffBeamSegments(
	beam: Beam,
	notes: readonly StemmableNote[],
	getLines: (duration: string) => BeamLineSpan[],
): CrossStaffBeamSegment[] {
	const levels = ['4', '8', '16', '32', '64', '128', '256', '512'];
	const stemXs = notes.map((n) => n.getStemX() - Stem.WIDTH / 2);
	const segments: CrossStaffBeamSegment[] = [];

	levels.forEach((duration, level) => {
		for (const line of getLines(duration)) {
			const end = line.end ?? line.start;
			if (level === 0) {
				segments.push({
					start: line.start,
					end,
					level: 0,
					side: 0,
					noteIndices: notes.map((_, i) => i),
				});
				continue;
			}
			const lo = Math.min(line.start, end) - 0.5;
			const hi = Math.max(line.start, end) + 0.5;
			const covered: number[] = [];
			for (let i = 0; i < stemXs.length; i++) {
				const sx = stemXs[i];
				if (sx !== undefined && sx >= lo && sx <= hi) {
					covered.push(i);
				}
			}
			if (covered.length === 0) {
				// Fallback to nearest note to line.start.
				let best = 0;
				let bestDist = Infinity;
				for (let i = 0; i < stemXs.length; i++) {
					const dist = Math.abs((stemXs[i] ?? 0) - line.start);
					if (dist < bestDist) {
						bestDist = dist;
						best = i;
					}
				}
				const dir = toSide(
					notes[best]?.getStemDirection() ?? beam.getStemDirection(),
				);
				segments.push({
					start: line.start,
					end,
					level,
					side: dir,
					noteIndices: [best],
				});
				continue;
			}
			if (covered.length === 1) {
				const idx = covered[0] ?? 0;
				const dir = toSide(
					notes[idx]?.getStemDirection() ?? beam.getStemDirection(),
				);
				segments.push({
					start: line.start,
					end,
					level,
					side: dir,
					noteIndices: [idx],
				});
				continue;
			}

			// Partition into contiguous same-stem-direction runs.
			const runs = sameDirectionRuns(covered, notes);
			if (runs.length === 1) {
				const dir = toSide(runs[0]?.dir ?? beam.getStemDirection());
				segments.push({
					start: line.start,
					end,
					level,
					side: dir,
					noteIndices: covered,
				});
			} else if (runs.every((r) => r.indices.length >= 2)) {
				// Each run has at least two notes: split onto each run's stem side.
				for (const run of runs) {
					const firstIdx = run.indices[0] ?? 0;
					const lastIdx = run.indices[run.indices.length - 1] ?? firstIdx;
					segments.push({
						start: stemXs[firstIdx] ?? line.start,
						end: stemXs[lastIdx] ?? end,
						level,
						side: toSide(run.dir),
						noteIndices: run.indices,
					});
				}
			} else {
				const firstIdx = covered[0] ?? 0;
				const lastIdx = covered[covered.length - 1] ?? firstIdx;
				const firstDir = toSide(
					notes[firstIdx]?.getStemDirection() ?? beam.getStemDirection(),
				);
				const lastDir = toSide(
					notes[lastIdx]?.getStemDirection() ?? beam.getStemDirection(),
				);
				let side: -1 | 1;
				if (firstDir === lastDir) {
					side = firstDir;
				} else if (firstIdx === 0 && lastIdx < notes.length - 1) {
					side = firstDir === 1 ? -1 : 1;
				} else {
					side = firstDir;
				}
				segments.push({
					start: line.start,
					end,
					level,
					side,
					noteIndices: covered,
				});
			}
		}
	});

	return segments;
}

/**
 * Maximum number of secondary beam levels sitting on the opposite side of the primary
 * beam from each note's own stem (0 when all secondary beams covering the note sit on
 * its own stem side).
 */
export function oppositeSideLevels(
	notes: readonly StemmableNote[],
	segments: readonly CrossStaffBeamSegment[],
): number[] {
	const counts = notes.map(() => 0);
	for (const seg of segments) {
		if (seg.level === 0 || seg.side === 0) {
			continue;
		}
		for (const idx of seg.noteIndices) {
			const note = notes[idx];
			if (!note) {
				continue;
			}
			const noteSide = toSide(note.getStemDirection());
			if (seg.side !== noteSide) {
				counts[idx] = Math.max(counts[idx] ?? 0, seg.level);
			}
		}
	}
	return counts;
}

export interface CrossStaffBeamLayout {
	slope: number;
	yShift: number;
	primaryTop: number;
	segments: CrossStaffBeamSegment[];
}

export function layoutCrossStaffBeam(
	beam: Beam,
	notes: readonly StemmableNote[],
	beamWidth: number,
	levelDistance: number,
	getLines: (duration: string) => BeamLineSpan[],
): CrossStaffBeamLayout | null {
	const first = notes[0];
	if (!first) {
		return null;
	}
	const segments = crossStaffBeamSegments(beam, notes, getLines);
	let aboveLevels = 0;
	let belowLevels = 0;
	for (const seg of segments) {
		if (seg.side === -1) {
			aboveLevels = Math.max(aboveLevels, seg.level);
		} else if (seg.side === 1) {
			belowLevels = Math.max(belowLevels, seg.level);
		}
	}
	const geom = crossStaffBeamGeometry(
		notes,
		beamWidth,
		levelDistance,
		aboveLevels,
		belowLevels,
	);
	if (!geom) {
		return null;
	}
	const y1 = geom.y0 - (beam.getStemDirection() * beamWidth) / 2;
	return {
		slope: geom.slope,
		yShift: y1 - first.getStemExtents().topY,
		primaryTop: geom.primaryTopAtX0,
		segments,
	};
}

export function applyCrossStaffStemExtensions(
	beam: Beam,
	notes: readonly StemmableNote[],
	segments: readonly CrossStaffBeamSegment[],
	levelDistance: number,
	beamWidth: number,
): void {
	const opp = oppositeSideLevels(notes, segments);
	const baseDir = beam.getStemDirection();
	for (let i = 0; i < notes.length; i++) {
		const note = notes[i];
		const stem = note?.getStem();
		if (!note || !stem) {
			continue;
		}
		const oppCount = opp[i] ?? 0;
		if (note.getStemDirection() === baseDir) {
			if (oppCount > 0) {
				stem.setExtension(stem.getExtension() + oppCount * levelDistance);
			}
		} else {
			const levels = note.getGlyphProps().beamCount - 1;
			const delta = oppCount * levelDistance - levels * beamWidth * 1.5;
			if (delta !== 0) {
				stem.setExtension(stem.getExtension() + delta);
			}
		}
	}
}

export function drawCrossStaffBeamLines(
	ctx: RenderContext,
	beam: Beam,
	notes: readonly StemmableNote[],
	layout: CrossStaffBeamLayout,
	beamWidth: number,
	levelDistance: number,
): void {
	const first = notes[0];
	if (!first) {
		return;
	}
	const firstX = first.getStemX();
	for (const seg of layout.segments) {
		const offset = seg.level === 0 ? 0 : seg.side * seg.level * levelDistance;
		const topAt = (x: number) =>
			beam.getSlopeY(x, firstX, layout.primaryTop, beam.slope) + offset;
		ctx.beginPath();
		ctx.moveTo(seg.start, topAt(seg.start));
		ctx.lineTo(seg.start, topAt(seg.start) + beamWidth);
		ctx.lineTo(seg.end + 1, topAt(seg.end) + beamWidth);
		ctx.lineTo(seg.end + 1, topAt(seg.end));
		ctx.closePath();
		ctx.fill();
	}
}

/**
 * Tight axis-aligned slices covering every drawn beam bar of a between-staves
 * cross-staff beam, so collision checks follow the beam's true local slope and
 * thickness without blocking open inter-staff space over its low or high end.
 */
export function crossStaffBeamSlices(
	beam: Beam,
	notes: readonly StemmableNote[],
	layout: CrossStaffBeamLayout,
	beamWidth: number,
	levelDistance: number,
	maxSliceWidth = 12,
): Rect[] {
	const first = notes[0];
	if (!first) {
		return [];
	}
	const firstX = first.getStemX();
	const slices: Rect[] = [];
	const flat = Math.abs(beam.slope) < 1e-6;
	for (const seg of layout.segments) {
		const segLeft = Math.min(seg.start, seg.end + 1);
		const segRight = Math.max(seg.start, seg.end + 1);
		const span = segRight - segLeft;
		if (span <= 0) {
			continue;
		}
		const offset = seg.level === 0 ? 0 : seg.side * seg.level * levelDistance;
		const topAt = (x: number) =>
			beam.getSlopeY(x, firstX, layout.primaryTop, beam.slope) + offset;
		if (flat) {
			slices.push(new Rect(segLeft, topAt(segLeft), span, beamWidth));
			continue;
		}
		const steps = Math.max(1, Math.ceil(span / maxSliceWidth));
		for (let i = 0; i < steps; i++) {
			const a = segLeft + (span * i) / steps;
			const b = segLeft + (span * (i + 1)) / steps;
			const ya = topAt(a);
			const yb = topAt(b);
			const top = Math.min(ya, yb);
			const bottom = Math.max(ya, yb) + beamWidth;
			slices.push(new Rect(a, top, b - a, bottom - top));
		}
	}
	return slices;
}

function distinctStaves(notes: readonly StemmableNote[]): Stave[] {
	const seen = new Set<Stave>();
	for (const note of notes) {
		const stave = note.getStave();
		if (stave) {
			seen.add(stave);
		}
	}
	return [...seen].sort((a, b) => a.getYForLine(0) - b.getYForLine(0));
}

function crossStaffRise(
	ys: readonly number[],
	space: number,
	dx: number,
): number {
	if (ys.length < 2) {
		return 0;
	}
	const first = ys[0] ?? 0;
	const last = ys[ys.length - 1] ?? first;
	const outerDelta = last - first;
	const outerSign = Math.abs(outerDelta) < 1 ? 0 : Math.sign(outerDelta);
	if (outerSign === 0) {
		return 0;
	}
	const steps: number[] = [];
	for (let i = 1; i < ys.length; i++) {
		const diff = (ys[i] ?? 0) - (ys[i - 1] ?? 0);
		steps.push(Math.abs(diff) < 1 ? 0 : Math.sign(diff));
	}
	// Alternating steps (up, down, up...) carry no net contour change.
	if (
		steps.length >= 3 &&
		steps.every((s, i) => s !== 0 && (i === 0 || s === -(steps[i - 1] ?? 0)))
	) {
		return 0;
	}
	// Repeated pattern (first half equals second half) stays horizontal.
	const half = ys.length / 2;
	if (
		ys.length >= 4 &&
		Number.isInteger(half) &&
		ys.slice(0, half).every((y, i) => Math.abs(y - (ys[half + i] ?? 0)) < 1)
	) {
		return 0;
	}
	// Horizontal when the majority of steps contradict the outer pitch direction.
	let withOuter = 0;
	let againstOuter = 0;
	for (const s of steps) {
		if (s === outerSign) {
			withOuter++;
		} else if (s === -outerSign) {
			againstOuter++;
		}
	}
	if (againstOuter > withOuter) {
		return 0;
	}
	return outerSign * Math.min(space, 0.2 * dx);
}

function sameDirectionRuns(
	indices: readonly number[],
	notes: readonly StemmableNote[],
): Array<{ dir: number; indices: number[] }> {
	const runs: Array<{ dir: number; indices: number[] }> = [];
	for (const idx of indices) {
		const dir = notes[idx]?.getStemDirection() ?? Stem.UP;
		const last = runs[runs.length - 1];
		if (last && last.dir === dir) {
			last.indices.push(idx);
		} else {
			runs.push({ dir, indices: [idx] });
		}
	}
	return runs;
}

function toSide(stemDirection: number): -1 | 1 {
	return stemDirection === Stem.DOWN ? -1 : 1;
}
