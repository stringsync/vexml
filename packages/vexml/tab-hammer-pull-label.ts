import { Rect } from 'core/geometry';
import {
	type RenderContext,
	type Stave,
	type TabNote,
	Vibrato,
} from 'vexflow/core';
import {
	TAB_HAMMER_PULL_CURVE_GAP,
	TAB_HAMMER_PULL_FONT_SIZE,
	TAB_HAMMER_PULL_LABEL_HEIGHT,
	TAB_HAMMER_PULL_LINE_GAP,
	TAB_HAMMER_PULL_STACK_GAP,
	TAB_HAMMER_PULL_X_GAP,
} from './constants';
import { Ink } from './ink';
import type { MarkingCurve } from './marking';
import { TabBend } from './tab-bend';
import { TabMark } from './tab-mark';
import { TabTextAnnotation } from './tab-text-annotation';

/** One resolved "H" or "P" label anchored to a pair of TAB notes (or an opening
 * stub when wrapping across a system break). */
export interface TabHammerPullLabelSpec {
	firstNote: TabNote;
	/** Closing note on the same system, or null when the technique wraps onto a later system. */
	lastNote: TabNote | null;
	text: 'H' | 'P';
	/** Highest (uppermost) TAB string number covered by this label (1 = top string). */
	stringNumber?: number;
}

/** Draw-time inputs for placing and painting a {@link TabHammerPullLabelSpec} above its TAB stave. */
export interface TabHammerPullDrawOptions {
	context: RenderContext;
	labelFont: string;
	curves: readonly MarkingCurve[];
	rowNotes: readonly TabNote[];
	vibratoRects?: readonly Rect[];
	placed: Rect[];
}

const CURVE_SAMPLES = 24;

/**
 * Minimum Y (highest top ink edge) of a cubic Bezier curve within horizontal bounds
 * `[left, right]`, or null when the curve does not intersect that column.
 */
export function curveTopInRange(
	curve: MarkingCurve,
	left: number,
	right: number,
): number | null {
	const { p0, cp1, cp2, p1, thickness } = curve;
	const minX = Math.min(p0.x, cp1.x, cp2.x, p1.x);
	const maxX = Math.max(p0.x, cp1.x, cp2.x, p1.x);
	if (maxX < left || minX > right) {
		return null;
	}
	const halfThickness = thickness / 2;
	let minTop = Infinity;
	let prevX = p0.x;
	let prevY = p0.y;
	if (prevX >= left && prevX <= right) {
		minTop = Math.min(minTop, prevY - halfThickness);
	}
	for (let i = 1; i <= CURVE_SAMPLES; i++) {
		const t = i / CURVE_SAMPLES;
		const mt = 1 - t;
		const mt2 = mt * mt;
		const t2 = t * t;
		const x =
			mt2 * mt * p0.x +
			3 * mt2 * t * cp1.x +
			3 * mt * t2 * cp2.x +
			t2 * t * p1.x;
		const y =
			mt2 * mt * p0.y +
			3 * mt2 * t * cp1.y +
			3 * mt * t2 * cp2.y +
			t2 * t * p1.y;
		if (x >= left && x <= right) {
			minTop = Math.min(minTop, y - halfThickness);
		}
		if (x !== prevX) {
			for (const edge of [left, right]) {
				if ((prevX < edge && x > edge) || (x < edge && prevX > edge)) {
					const ratio = (edge - prevX) / (x - prevX);
					const edgeY = prevY + ratio * (y - prevY);
					minTop = Math.min(minTop, edgeY - halfThickness);
				}
			}
		}
		prevX = x;
		prevY = y;
	}
	return minTop < Infinity ? minTop : null;
}

/**
 * Highest top Y of any TAB stave obstacle (top-string arc, top-string fret digit, upward
 * stem/beam, bend, vibrato, or pinned TAB text annotation) overlapping `[left, right]`.
 */
export function tabObstaclesTopInRange(
	stave: Stave,
	left: number,
	right: number,
	curves: readonly MarkingCurve[],
	rowNotes: readonly TabNote[],
	vibratoRects: readonly Rect[] = [],
): number | null {
	const pad = TAB_HAMMER_PULL_X_GAP;
	const lo = left - pad;
	const hi = right + pad;
	const lineTop = stave.getYForLine(0);
	const spacing = stave.getSpacingBetweenLines();
	let minTop = Infinity;

	for (const curve of curves) {
		const top = curveTopInRange(curve, lo, hi);
		if (top !== null && top < lineTop) {
			minTop = Math.min(minTop, top);
		}
	}

	for (const rect of vibratoRects) {
		if (rect.right >= lo && rect.left <= hi && rect.top < lineTop) {
			minTop = Math.min(minTop, rect.top);
		}
	}

	const checkedBeams = new Set<object>();
	for (const note of rowNotes) {
		const noteX = note.getAbsoluteX();
		const halfW = Math.max(4, note.getWidth() / 2);
		if (noteX + halfW >= lo && noteX - halfW <= hi) {
			const ys = note.getYs();
			if (ys.length > 0 && Math.min(...ys) < lineTop + spacing * 0.5) {
				minTop = Math.min(minTop, lineTop - spacing * 0.55);
			}
		}

		if (note.hasStem() && note.getStemDirection() === 1) {
			const stemX = note.getStemX();
			const ext = note.getStemExtents();
			if (
				typeof ext?.topY === 'number' &&
				Number.isFinite(ext.topY) &&
				ext.topY < lineTop
			) {
				if (stemX + 4 >= lo && stemX - 4 <= hi) {
					minTop = Math.min(minTop, ext.topY);
				}
				const beam = note.getBeam();
				if (beam && !checkedBeams.has(beam)) {
					checkedBeams.add(beam);
					const beamNotes = beam.getNotes();
					if (beamNotes.length >= 2) {
						const xs = beamNotes.map((n) => n.getStemX());
						const beamLeft = Math.min(...xs);
						const beamRight = Math.max(...xs);
						if (beamRight >= lo && beamLeft <= hi) {
							const beamTop = Math.min(
								...beamNotes.map((n) => n.getStemExtents().topY),
							);
							if (Number.isFinite(beamTop) && beamTop < lineTop) {
								minTop = Math.min(minTop, beamTop - 3);
							}
						}
					}
				}
			}
		}

		for (const mod of note.getModifiers()) {
			if (mod instanceof TabBend) {
				const rect = mod.inkRect();
				if (rect.right >= lo && rect.left <= hi && rect.top < lineTop) {
					minTop = Math.min(minTop, rect.top);
				}
			} else if (mod instanceof TabTextAnnotation) {
				const baseline = mod.getBaselineY();
				if (baseline !== null) {
					const w = mod.getWidth();
					if (noteX + w / 2 >= lo && noteX - w / 2 <= hi) {
						minTop = Math.min(minTop, baseline - 14);
					}
				}
			} else if (mod instanceof TabMark && mod.side === 'above') {
				const rect = mod.inkRect(noteX);
				if (rect && rect.right >= lo && rect.left <= hi) {
					minTop = Math.min(minTop, rect.top);
				}
			} else if (mod instanceof Vibrato) {
				const w = mod.getWidth();
				if (noteX + w >= lo && noteX <= hi) {
					minTop = Math.min(minTop, lineTop - spacing * 0.55 - 10);
				}
			}
		}
	}

	return minTop < Infinity ? minTop : null;
}

/**
 * Place and paint one TAB hammer-on/pull-off label above its stave, clearing arcs,
 * top-string frets, upward stems/beams, bends, and previously placed overlapping labels
 * from staggered voices. Returns the painted bounding box, or null when unanchored.
 */
export function drawTabHammerPullLabel(
	spec: TabHammerPullLabelSpec,
	opts: TabHammerPullDrawOptions,
): { stave: Stave; rect: Rect } | null {
	const stave = spec.firstNote.getStave();
	if (!stave) {
		return null;
	}
	const { context, labelFont, curves, rowNotes, vibratoRects, placed } = opts;
	const firstX = spec.firstNote.getTieRightX();
	const lastX = spec.lastNote
		? spec.lastNote.getTieLeftX()
		: stave.getTieEndX();
	const centerX =
		!spec.lastNote && lastX <= firstX
			? (spec.firstNote.getAbsoluteX() +
					Math.max(lastX, spec.firstNote.getAbsoluteX())) /
				2
			: (firstX + lastX) / 2;

	context.save();
	try {
		context.setFont(labelFont, TAB_HAMMER_PULL_FONT_SIZE, 'bold', 'italic');
		const measured =
			typeof context.measureText === 'function'
				? context.measureText(spec.text).width
				: 0;
		const width =
			measured > 0
				? measured
				: spec.text.length * TAB_HAMMER_PULL_FONT_SIZE * 0.7;
		const left = centerX - width / 2;
		const right = left + width;

		const lineTop = stave.getYForLine(0);
		let baselineY = lineTop - TAB_HAMMER_PULL_LINE_GAP;
		const obstacleTop = tabObstaclesTopInRange(
			stave,
			left,
			right,
			curves,
			rowNotes,
			vibratoRects,
		);
		if (obstacleTop !== null) {
			baselineY = Math.min(baselineY, obstacleTop - TAB_HAMMER_PULL_CURVE_GAP);
		}

		let rect = new Rect(
			left,
			baselineY - TAB_HAMMER_PULL_LABEL_HEIGHT,
			width,
			TAB_HAMMER_PULL_LABEL_HEIGHT,
		);
		for (let moved = true; moved; ) {
			moved = false;
			for (const other of placed) {
				if (
					other.left - TAB_HAMMER_PULL_X_GAP < rect.right &&
					other.right + TAB_HAMMER_PULL_X_GAP > rect.left &&
					other.top - TAB_HAMMER_PULL_STACK_GAP < rect.bottom &&
					other.bottom + TAB_HAMMER_PULL_STACK_GAP > rect.top
				) {
					const lift = rect.bottom - (other.top - TAB_HAMMER_PULL_STACK_GAP);
					if (lift > 0) {
						rect = rect.translate(0, -lift);
						baselineY -= lift;
						moved = true;
					}
				}
			}
		}

		context.setFillStyle(Ink.NOTATION);
		context.setStrokeStyle(Ink.NOTATION);
		context.fillText(spec.text, rect.x, baselineY);
		placed.push(rect);
		return { stave, rect };
	} finally {
		context.restore();
	}
}
