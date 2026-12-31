import type { Chord, Note } from '@stringsync/mdom';
import type { PedalMarking, Stave, StaveNote } from 'vexflow/core';
import type { Appearance } from './appearance';
import { Ink } from './ink';
import { noteAnchorX } from './note-anchor';
import type { PaintVoice } from './paint-op';
import { PedalLine } from './pedal-line';
import type { PedalMark } from './score-reader';
import { type SpanScope, WHOLE_SCORE } from './span-scope';

/* Builds pedal signs and lines. */
export type PedalOptions = {
	scope?: SpanScope;
	/** The system index a drawn note sits on; when provided, cross-system pedals split per system. */
	systemOf?: (note: StaveNote) => number;
	/** The stave row a drawn note sits on, so cross-system spans stay on their own row. */
	rowOf?: (note: StaveNote) => number | undefined;
	/** The right barline x of the system row `stave` sits on, for open-ended continuation segments. */
	systemEndX?: (stave: Stave) => number;
};

export type BuiltPedal = {
	marking: PedalMarking;
	notes: StaveNote[];
	sostenuto?: boolean;
	voice?: PaintVoice;
};

export class PedalBuilder {
	constructor(private readonly appearance: Appearance) {}

	/*
	 * Pedals (<direction><pedal>): a start..stop pair, with any changes between, drawn as a
	 * PedalLine under the stave: the "Ped…*" signs by default, a bracket line when the
	 * MusicXML carries line="yes", or both under sign="yes". Paired by `number` and resolved
	 * over the whole score (a pedal can span barlines) like the other spanners; the markers
	 * arrive in document order, so each stop closes the matching open start, and a change
	 * re-pedals the one open under its number.
	 *
	 * A pedal whose stop wraps onto a later system splits per system (Behind Bars pp. 332–333):
	 * each earlier system's line runs open to its right barline, and each new system confirms
	 * the continuing pedal with "(Ped.)" (or "(Sost. Ped.)").
	 *
	 * Each line comes back with the notes it covers so the caller can drop it clear
	 * of any that reach down into its band (see DrawPass.finishPass).
	 */
	build(
		markers: PedalMark[],
		byLead: Map<Note, StaveNote>,
		chords: Chord[],
		{ scope = WHOLE_SCORE, systemOf, rowOf, systemEndX }: PedalOptions = {},
	): BuiltPedal[] {
		const pedals: BuiltPedal[] = [];
		const chordIndex = new Map<StaveNote, number>();
		const notesByRow = new Map<
			string,
			Array<{ index: number; note: StaveNote }>
		>();
		const rowKeyOf = (note: StaveNote): string => {
			const row = rowOf?.(note);
			return row !== undefined
				? `r:${row}`
				: `y:${note.getStave()?.getY() ?? 'none'}`;
		};
		for (let idx = 0; idx < chords.length; idx++) {
			const chord = chords[idx];
			if (!chord) {
				continue;
			}
			const note = byLead.get(chord.lead);
			if (!note) {
				continue;
			}
			if (!chordIndex.has(note)) {
				chordIndex.set(note, idx);
			}
			const rowKey = rowKeyOf(note);
			let list = notesByRow.get(rowKey);
			if (!list) {
				list = [];
				notesByRow.set(rowKey, list);
			}
			list.push({ index: idx, note });
		}
		const open = new Map<
			string,
			{ note: StaveNote; mark: PedalMark; changes: StaveNote[] }
		>();
		for (const marker of markers) {
			const staveNote = byLead.get(marker.lead);
			if (!staveNote) {
				continue;
			}
			if (marker.type === 'start') {
				open.set(marker.number, { note: staveNote, mark: marker, changes: [] });
				continue;
			}
			const from = open.get(marker.number);
			if (marker.type === 'change') {
				// A change on the note the pedal went down on has nothing to lift.
				if (from && from.note !== staveNote) {
					from.changes.push(staveNote);
				}
				continue;
			}
			open.delete(marker.number);
			if (!from || !scope.owns(from.note, staveNote)) {
				continue;
			}
			const spanNotes = this.pedalSpan(
				chordIndex,
				notesByRow,
				from.note,
				staveNote,
				rowOf,
			);
			const segments = systemOf
				? this.splitBySystem(spanNotes, systemOf)
				: [spanNotes];
			segments.forEach((segment, index) => {
				const isFirst = index === 0;
				const isLast = index === segments.length - 1;
				const down = isFirst ? from.note : (segment[0] ?? from.note);
				const up = isLast ? staveNote : (segment.at(-1) ?? staveNote);
				const segSystem = systemOf?.(down);
				const segChanges =
					segments.length === 1 || segSystem === undefined
						? from.changes
						: from.changes.filter(
								(c) => systemOf?.(c) === segSystem && c !== down,
							);
				const upStave = up.getStave();
				const subBeatX = (note: StaveNote, subBeat: PedalMark['subBeat']) => {
					if (!subBeat) {
						return undefined;
					}
					const stave = note.getStave();
					if (!stave) {
						return undefined;
					}
					const next = subBeat.nextLead
						? byLead.get(subBeat.nextLead)
						: undefined;
					const start = noteAnchorX(note, stave);
					const end = next ? noteAnchorX(next, stave) : stave.getNoteEndX();
					return start + subBeat.fraction * (end - start);
				};
				const startX = isFirst
					? subBeatX(from.note, from.mark.subBeat)
					: undefined;
				const stopSubBeatX = isLast
					? subBeatX(staveNote, marker.subBeat)
					: undefined;
				const marking = new PedalLine(down, segChanges, up, {
					line: from.mark.line,
					sign: from.mark.sign,
					abbreviated: from.mark.abbreviated,
					sostenuto: from.mark.sostenuto,
					resumed: isFirst ? from.mark.unmarked : !from.mark.sign,
					confirmed: !isFirst && from.mark.sign,
					discontinued: isLast ? marker.unmarked : true,
					startX,
					endX:
						!isLast && upStave && systemEndX
							? systemEndX(upStave)
							: stopSubBeatX,
				});
				// vexflow paints a pedal in its own black, over the context's notation ink.
				marking.renderOptions.color = from.mark.color ?? Ink.NOTATION;
				marking.renderOptions.bracketLineWidth =
					this.appearance.lineWidth('pedal') ??
					marking.renderOptions.bracketLineWidth;
				pedals.push({
					marking,
					notes: segment,
					sostenuto: from.mark.sostenuto,
					...(from.mark.voice ? { voice: from.mark.voice } : {}),
				});
			});
		}
		return pedals;
	}

	/* Partition a pedal's covered notes into contiguous runs on the same system. */
	private splitBySystem(
		notes: readonly StaveNote[],
		systemOf: (note: StaveNote) => number,
	): StaveNote[][] {
		const segments: StaveNote[][] = [];
		let currentSystem: number | undefined;
		for (const note of notes) {
			const system = systemOf(note);
			if (segments.length === 0 || system !== currentSystem) {
				segments.push([note]);
				currentSystem = system;
			} else {
				segments.at(-1)?.push(note);
			}
		}
		return segments;
	}

	/*
	 * Every note a pedal covers: its two endpoints plus everything drawn between them, kept
	 * to the endpoints' own stave row. vexflow anchors the pedal's y to each note's stave, so
	 * a note on another row (a grand staff's other hand) sits in somebody else's band and
	 * can't clash with this one. Same-row measures share a row (or y within one system).
	 */
	private pedalSpan(
		chordIndex: ReadonlyMap<StaveNote, number>,
		notesByRow: ReadonlyMap<
			string,
			ReadonlyArray<{ index: number; note: StaveNote }>
		>,
		from: StaveNote,
		to: StaveNote,
		rowOf?: (note: StaveNote) => number | undefined,
	): StaveNote[] {
		const i = chordIndex.get(from);
		const j = chordIndex.get(to);
		if (i === undefined || j === undefined || j < i) {
			return [from, to];
		}
		const row = rowOf?.(from);
		const rowKey =
			row !== undefined ? `r:${row}` : `y:${from.getStave()?.getY() ?? 'none'}`;
		const list = notesByRow.get(rowKey);
		if (!list || list.length === 0) {
			return [];
		}
		let lo = 0;
		let hi = list.length;
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			const entry = list[mid];
			if (entry && entry.index < i) {
				lo = mid + 1;
			} else {
				hi = mid;
			}
		}
		const out: StaveNote[] = [];
		for (let k = lo; k < list.length; k++) {
			const entry = list[k];
			if (!entry || entry.index > j) {
				break;
			}
			out.push(entry.note);
		}
		return out;
	}
}
