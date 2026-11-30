import type { RenderContext } from 'vexflow/core';
import { DEFAULT_HYPHEN_DISTANCE, LYRIC_PADDING } from './constants';
import type { LyricPlacement } from './lyric-mark';
import type { PinnedMeasure } from './lyric-melismas';
import type { PinnedSyllable } from './lyric-placer';
import { RecordingCanvasContext } from './recording-canvas-context';

/* One rest's horizontal position and duration (in VexFlow ticks), for hyphen-across-rest placement. */
export interface RestSpan {
	readonly x: number;
	readonly ticks: number;
}

interface NoteheadSpan {
	readonly beginX: number;
	readonly endX: number;
}

// Half rest in VexFlow ticks (RESOLUTION / 2 = 8192): rests summing to at least this
// duration are treated as an extended rest passage, getting hyphens before and after the
// rests rather than running hyphens through them (Behind Bars p. 449).
const EXTENDED_REST_TICKS = 8192;

// Offset (px) of a hyphen placed beside a syllable next to an extended rest or system edge.
const HYPHEN_EDGE_OFFSET = 12;

// Horizontal clearance (px) kept between a hyphen's centre and a notehead's edges so a
// hyphen never sits directly beneath a notehead where it could read as a tenuto line
// (Behind Bars pp. 448–449).
const HYPHEN_NOTEHEAD_CLEARANCE = 4;

export interface SystemHyphenInput {
	readonly system: number;
	readonly pinned: readonly PinnedSyllable[];
	readonly restsByRow: ReadonlyMap<number, readonly RestSpan[]> | undefined;
	readonly measuresByRow?: ReadonlyMap<number, readonly PinnedMeasure[]>;
	readonly hyphenDistance: number | null;
	readonly notationColor: string;
	readonly context: RenderContext;
}

/*
 * Draw hyphens across all verses of `system` once every measure in the system has been
 * pinned (Behind Bars pp. 448–449).
 *
 * - Between two syllables on the same system with no extended rest in between (including
 *   across a short rest like an eighth or quarter rest): distribute evenly spaced hyphens
 *   at `<distance type="hyphen">` (or `DEFAULT_HYPHEN_DISTANCE` when unset), nudging any
 *   hyphen that would land directly beneath a notehead to the nearer clear side.
 * - Across an extended rest passage (total rest duration >= half rest): place one hyphen
 *   after the preceding syllable and one before the following syllable, leaving the rest
 *   passage clear of hyphens.
 * - Across a system break: place one hyphen after the trailing syllable on the outgoing
 *   system, and a leading hyphen before the continuing syllable on the incoming system.
 */
export function drawSystemHyphens(input: SystemHyphenInput): void {
	const {
		system,
		pinned,
		restsByRow,
		measuresByRow,
		hyphenDistance,
		notationColor,
		context,
	} = input;
	const groups = new Map<string, PinnedSyllable[]>();
	for (const p of pinned) {
		if (p.system !== system) {
			continue;
		}
		const key = `${p.row}:${p.lyric.placement}:${p.verseIndex}`;
		let list = groups.get(key);
		if (!list) {
			list = [];
			groups.set(key, list);
		}
		list.push(p);
	}
	if (groups.size === 0) {
		return;
	}
	context.save();
	context.setFillStyle(notationColor);
	for (const list of groups.values()) {
		list.sort((a, b) => a.left - b.left);
		const first = list[0];
		if (
			first &&
			system > 0 &&
			first.lyric.continues &&
			endedHyphenated(
				pinned,
				system - 1,
				first.row,
				first.lyric.placement,
				first.verseIndex,
			)
		) {
			const to = first.left + LYRIC_PADDING;
			const staveLeft =
				typeof first.stave.getX === 'function'
					? first.stave.getX() + 4
					: to - HYPHEN_EDGE_OFFSET;
			RecordingCanvasContext.withVoice(context, first.voice ?? null, () => {
				first.lyric.drawHyphen(
					context,
					Math.max(to - HYPHEN_EDGE_OFFSET, staveLeft),
				);
			});
		}
		const rowRests = (first ? restsByRow?.get(first.row) : undefined) ?? [];
		const rowNoteheads = first
			? collectRowNoteheads(measuresByRow?.get(first.row))
			: [];
		const stepDistance = hyphenDistance ?? DEFAULT_HYPHEN_DISTANCE;
		for (let i = 0; i < list.length; i++) {
			const cur = list[i];
			if (!cur?.lyric.hyphenated) {
				continue;
			}
			const from = Math.max(
				cur.left + cur.width - LYRIC_PADDING,
				cur.melismaEndX ?? -Infinity,
			);
			const next = list[i + 1];
			if (!next) {
				const staveRight =
					typeof cur.stave.getX === 'function' &&
					typeof cur.stave.getWidth === 'function'
						? cur.stave.getX() + cur.stave.getWidth()
						: from + HYPHEN_EDGE_OFFSET * 2;
				const x =
					from +
					Math.min(HYPHEN_EDGE_OFFSET, Math.max(4, (staveRight - from) / 2));
				RecordingCanvasContext.withVoice(context, cur.voice ?? null, () => {
					cur.lyric.drawHyphen(context, x);
				});
				continue;
			}
			const to = next.left + LYRIC_PADDING;
			const gap = to - from;
			if (gap <= 0) {
				continue;
			}
			const restTicks = rowRests.reduce(
				(sum, r) => (r.x > from && r.x < to ? sum + r.ticks : sum),
				0,
			);
			if (
				restTicks >= EXTENDED_REST_TICKS &&
				gap > 2 * HYPHEN_EDGE_OFFSET + 10
			) {
				const curStaveRight =
					typeof cur.stave.getX === 'function' &&
					typeof cur.stave.getWidth === 'function'
						? cur.stave.getX() + cur.stave.getWidth() - 4
						: from + HYPHEN_EDGE_OFFSET;
				const nextStaveLeft =
					typeof next.stave.getX === 'function'
						? next.stave.getX() + 4
						: to - HYPHEN_EDGE_OFFSET;
				RecordingCanvasContext.withVoice(context, cur.voice ?? null, () => {
					cur.lyric.drawHyphen(
						context,
						Math.min(from + HYPHEN_EDGE_OFFSET, curStaveRight),
					);
				});
				RecordingCanvasContext.withVoice(context, next.voice ?? null, () => {
					next.lyric.drawHyphen(
						context,
						Math.max(to - HYPHEN_EDGE_OFFSET, nextStaveLeft),
					);
				});
				continue;
			}
			RecordingCanvasContext.withVoice(context, cur.voice ?? null, () => {
				for (const x of hyphenPositions(from, to, stepDistance, rowNoteheads)) {
					cur.lyric.drawHyphen(context, x);
				}
			});
		}
	}
	context.restore();
}

function collectRowNoteheads(
	measures: readonly PinnedMeasure[] | undefined,
): NoteheadSpan[] {
	if (!measures) {
		return [];
	}
	const spans: NoteheadSpan[] = [];
	for (const measure of measures) {
		for (const note of measure.notes) {
			if (typeof note.isRest === 'function' && note.isRest()) {
				continue;
			}
			const beginX = note.getNoteHeadBeginX();
			const endX = note.getNoteHeadEndX();
			if (endX > beginX) {
				spans.push({ beginX, endX });
			}
		}
	}
	spans.sort((a, b) => a.beginX - b.beginX);
	return spans;
}

/*
 * Evenly spaced hyphen x positions across `(from, to)` at `distance` intervals, shifting
 * any hyphen that would sit directly beneath an intervening notehead to the nearer clear
 * side so it cannot be mistaken for a tenuto line.
 */
function hyphenPositions(
	from: number,
	to: number,
	distance: number,
	rowNoteheads: readonly NoteheadSpan[],
): number[] {
	const gap = to - from;
	const count = Math.max(1, Math.floor(gap / distance));
	const intervening = rowNoteheads.filter((nh) => {
		const mid = (nh.beginX + nh.endX) / 2;
		return mid > from && mid < to;
	});
	const positions: number[] = [];
	const minEdge = from + HYPHEN_NOTEHEAD_CLEARANCE;
	const maxEdge = to - HYPHEN_NOTEHEAD_CLEARANCE;
	for (let k = 1; k <= count; k++) {
		const ideal = from + (gap * k) / (count + 1);
		if (count === 1 || intervening.length === 0 || minEdge >= maxEdge) {
			positions.push(ideal);
			continue;
		}
		const prevLimit =
			positions.length > 0
				? (positions[positions.length - 1] ?? minEdge) +
					2 * HYPHEN_NOTEHEAD_CLEARANCE
				: minEdge;
		const low = Math.max(minEdge, prevLimit);
		const high = maxEdge;
		positions.push(avoidNoteheads(ideal, low, high, intervening));
	}
	return positions;
}

function hitsNotehead(x: number, noteheads: readonly NoteheadSpan[]): number {
	return noteheads.findIndex(
		(nh) =>
			x > nh.beginX - HYPHEN_NOTEHEAD_CLEARANCE &&
			x < nh.endX + HYPHEN_NOTEHEAD_CLEARANCE,
	);
}

function avoidNoteheads(
	ideal: number,
	low: number,
	high: number,
	noteheads: readonly NoteheadSpan[],
): number {
	const hit = hitsNotehead(ideal, noteheads);
	if (hit === -1) {
		return ideal;
	}
	// Walk left and right from the blocking notehead to the nearest clear gap within [low, high].
	let leftCandidate: number | null = null;
	for (let i = hit; i >= 0; i--) {
		const nh = noteheads[i];
		if (!nh) {
			break;
		}
		const x = nh.beginX - HYPHEN_NOTEHEAD_CLEARANCE;
		if (x < low) {
			break;
		}
		if (hitsNotehead(x, noteheads) === -1) {
			leftCandidate = x;
			break;
		}
	}
	let rightCandidate: number | null = null;
	for (let i = hit; i < noteheads.length; i++) {
		const nh = noteheads[i];
		if (!nh) {
			break;
		}
		const x = nh.endX + HYPHEN_NOTEHEAD_CLEARANCE;
		if (x > high) {
			break;
		}
		if (hitsNotehead(x, noteheads) === -1) {
			rightCandidate = x;
			break;
		}
	}
	if (leftCandidate !== null && rightCandidate !== null) {
		return Math.abs(ideal - leftCandidate) <= Math.abs(rightCandidate - ideal)
			? leftCandidate
			: rightCandidate;
	}
	return leftCandidate ?? rightCandidate ?? ideal;
}

/* Whether the last syllable of `(system, row, placement, verseIndex)` opened or continued a word. */
function endedHyphenated(
	pinned: readonly PinnedSyllable[],
	system: number,
	row: number,
	placement: LyricPlacement,
	verseIndex: number,
): boolean {
	let last: PinnedSyllable | undefined;
	for (const p of pinned) {
		if (
			p.system === system &&
			p.row === row &&
			p.lyric.placement === placement &&
			p.verseIndex === verseIndex &&
			(!last || p.left >= last.left)
		) {
			last = p;
		}
	}
	return last?.lyric.hyphenated === true;
}
