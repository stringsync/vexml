import type { Note } from '@stringsync/mdom';
import type { StaveNote } from 'vexflow/core';
import type { Appearance } from './appearance';
import { Hairpin } from './hairpin';
import { noteAnchorX } from './note-anchor';
import type { WedgeMark } from './score-reader';
import { type SpanScope, WHOLE_SCORE } from './span-scope';
import { pairWedges } from './wedge-pairs';

// A trailing hairpin leaves air before its measure’s barline.
const HAIRPIN_BARLINE_GAP = 4;

export type WedgeOptions = {
	scope?: SpanScope;
	wraps?: (from: StaveNote, to: StaveNote) => boolean;
};

/* Builds hairpins. */
export class WedgeBuilder {
	constructor(private readonly appearance: Appearance) {}

	/*
	 * Hairpins (<direction><wedge>): a start..stop pair drawn as a vexflow StaveHairpin
	 * (an opening wedge for a crescendo, a closing one for a diminuendo), on the side of the
	 * staff the direction's placement names (below by default). Paired by
	 * {@link pairWedges} and resolved over the whole score (a hairpin can span barlines) like
	 * the other spanners.
	 * A hairpin whose stop wraps onto a later system is split in two, like a wrapped tie: one
	 * running off the right edge of the start's stave and one in from the left edge of the stop's.
	 * `wraps` tells a later system from another stave of the same one (a hairpin from the right
	 * hand to the left sits lower on the page without wrapping); without it, a lower stave wraps.
	 */
	build(
		markers: WedgeMark[],
		byLead: Map<Note, StaveNote>,
		{
			scope = WHOLE_SCORE,
			wraps = (from, to) =>
				(to.getStave()?.getY() ?? 0) > (from.getStave()?.getY() ?? 0),
		}: WedgeOptions = {},
	): Hairpin[] {
		const wedges: Hairpin[] = [];
		const rowBoundsByY = new Map<
			number,
			{ minStartX: number; maxEndX: number }
		>();
		const rowsByPartStaff = new Map<
			string,
			Map<
				number,
				{
					first: StaveNote;
					last: StaveNote;
					minStartX: number;
					maxEndX: number;
				}
			>
		>();
		const partIds = new Map<object, number>();
		const partStaffKey = (part: object | undefined, staff: string) => {
			if (!part) {
				return `*:${staff}`;
			}
			let id = partIds.get(part);
			if (id === undefined) {
				id = partIds.size;
				partIds.set(part, id);
			}
			return `${id}:${staff}`;
		};
		for (const [otherLead, otherNote] of byLead) {
			const stave = otherNote.getStave();
			if (!stave) {
				continue;
			}
			const y = stave.getY();
			const startX = stave.getNoteStartX();
			const endX = stave.getNoteEndX();
			const rowBounds = rowBoundsByY.get(y);
			if (!rowBounds) {
				rowBoundsByY.set(y, { minStartX: startX, maxEndX: endX });
			} else {
				if (startX < rowBounds.minStartX) {
					rowBounds.minStartX = startX;
				}
				if (endX > rowBounds.maxEndX) {
					rowBounds.maxEndX = endX;
				}
			}
			const key = partStaffKey(otherLead.measure?.part, otherLead.staff);
			let byY = rowsByPartStaff.get(key);
			if (!byY) {
				byY = new Map();
				rowsByPartStaff.set(key, byY);
			}
			const entry = byY.get(y);
			if (!entry) {
				byY.set(y, {
					first: otherNote,
					last: otherNote,
					minStartX: startX,
					maxEndX: endX,
				});
			} else {
				if (stave.getX() < entry.first.checkStave().getX()) {
					entry.first = otherNote;
				}
				if (stave.getX() > entry.last.checkStave().getX()) {
					entry.last = otherNote;
				}
				if (startX < entry.minStartX) {
					entry.minStartX = startX;
				}
				if (endX > entry.maxEndX) {
					entry.maxEndX = endX;
				}
			}
		}
		for (const { from, to: marker } of pairWedges(markers).pairs) {
			const firstNote = byLead.get(from.lead);
			const lastNote = byLead.get(marker.lead);
			const subBeatX = (note: StaveNote, subBeat: WedgeMark['subBeat']) => {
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
			const startX = firstNote ? subBeatX(firstNote, from.subBeat) : undefined;
			const endX = lastNote ? subBeatX(lastNote, marker.subBeat) : undefined;
			const sameNoteSubBeat =
				firstNote !== undefined &&
				firstNote === lastNote &&
				!marker.trailing &&
				(endX ?? noteAnchorX(firstNote)) > (startX ?? noteAnchorX(firstNote));
			// An endpoint on a hidden staff leaves nothing to span. Same for a zero-width span
			// (both ends on one note with no sub-beat span).
			if (
				!firstNote ||
				!lastNote ||
				(firstNote === lastNote && !marker.trailing && !sameNoteSubBeat) ||
				!scope.owns(firstNote, lastNote)
			) {
				continue;
			}
			// The mouth is the wider end; an exporter that writes the spread on the wrong end
			// still sizes it.
			const spreads = [from.spread, marker.spread].filter(
				(spread): spread is number => spread !== null,
			);
			const opts = {
				crescendo: from.crescendo,
				placement: from.placement,
				dash: from.dash ?? marker.dash,
				niente: from.niente || marker.niente,
				spread: spreads.length > 0 ? Math.max(...spreads) : null,
				voice: from.voice,
				color: from.color ?? marker.color ?? null,
				source: from.source ?? null,
			};
			// A half runs to the system's edge, not just its own measure's: the system's
			// staves are every one at that height.
			const firstY = firstNote.getStave()?.getY();
			const lastY = lastNote.getStave()?.getY();
			const rowEnd =
				firstY !== undefined
					? (rowBoundsByY.get(firstY)?.maxEndX ?? -Infinity)
					: -Infinity;
			const rowStart =
				lastY !== undefined
					? (rowBoundsByY.get(lastY)?.minStartX ?? Infinity)
					: Infinity;
			// A stop trailing its opening note ends at that measure, not the system edge.
			const trailing = firstNote === lastNote && !sameNoteSubBeat;
			const wrapped = trailing || wraps(firstNote, lastNote);
			const middleRows: Array<{
				y: number;
				first: StaveNote;
				last: StaveNote;
				minStartX: number;
				maxEndX: number;
			}> = [];
			if (wrapped && !trailing) {
				const fromPart = from.lead.measure?.part;
				const fromStaff = from.lead.staff;
				const fromY = firstNote.getStave()?.getY();
				const toY = lastNote.getStave()?.getY();
				const candidates =
					fromPart !== undefined
						? [rowsByPartStaff.get(partStaffKey(fromPart, fromStaff))]
						: [...rowsByPartStaff.values()];
				for (const byY of candidates) {
					if (!byY) {
						continue;
					}
					for (const [y, entry] of byY) {
						if (
							y === fromY ||
							y === toY ||
							!wraps(firstNote, entry.first) ||
							!wraps(entry.first, lastNote)
						) {
							continue;
						}
						middleRows.push({ y, ...entry });
					}
				}
			}
			const middles = middleRows
				.sort((a, b) => a.y - b.y)
				.map(
					({ first, last, minStartX, maxEndX }) =>
						new Hairpin(first, last, {
							...opts,
							runsOff: 'both',
							openPoint: true,
							startX: minStartX,
							endX: maxEndX,
						}),
				);
			const halves = wrapped
				? [
						new Hairpin(firstNote, firstNote, {
							...opts,
							startX,
							runsOff: 'right',
							openPoint: !trailing && !opts.crescendo,
							edgeX: trailing
								? firstNote.checkStave().getNoteEndX() - HAIRPIN_BARLINE_GAP
								: rowEnd,
						}),
						...middles,
						...(trailing
							? []
							: [
									new Hairpin(lastNote, lastNote, {
										...opts,
										endX,
										runsOff: 'left',
										openPoint: opts.crescendo,
										edgeX: rowStart,
									}),
								]),
					]
				: [
						new Hairpin(firstNote, lastNote, {
							...opts,
							startX,
							endX,
							stopOnDownbeat: marker.downbeat ?? false,
							stopPositioned: marker.positioned ?? false,
						}),
					];
			for (const half of halves) {
				wedges.push(half.setLineWidth(this.appearance.lineWidth('wedge')));
			}
		}
		return wedges;
	}
}
