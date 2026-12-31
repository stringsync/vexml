import type { Chord, Note } from '@stringsync/mdom';
import type { Stave, StaveNote } from 'vexflow/core';
import { SINGLE_SLIDE_GAP } from './constants';
import { NotationSlide } from './notation-slide';
import { lineDashOf } from './score-reader';
import { SingleSlide } from './single-slide';
import { type SpanScope, WHOLE_SCORE } from './span-scope';

export type GlissandoOptions = {
	scope?: SpanScope;
	wraps?: (from: StaveNote, to: StaveNote) => boolean;
};

/* Builds the glissando and slide lines of a notation stave. */
export class GlissandoBuilder {
	/*
	 * Glissandos/slides on a standard-notation stave: a <slide> (or <glissando>)
	 * start..stop pair drawn as a StaveLine: a straight line between the two
	 * noteheads (the tab counterpart is SlideBuilder, a tilted TabSlide). Paired by
	 * `number` and resolved over the whole score so a slide can cross a barline. The
	 * grace lead is in byLead too, so this covers a grace note that slides into the
	 * main note it precedes.
	 * `wraps` tells a later system from another stave of the same one (a downward
	 * cross-staff glissando sits lower on the page without wrapping); without it, a
	 * lower stave wraps.
	 */
	build(
		chords: Chord[],
		byLead: Map<Note, StaveNote>,
		{
			scope = WHOLE_SCORE,
			wraps = (from, to) =>
				(to.getStave()?.getY() ?? 0) > (from.getStave()?.getY() ?? 0),
		}: GlissandoOptions = {},
	): Array<NotationSlide | SingleSlide> {
		if (
			!chords.some((c) =>
				c.notes.some((n) => n.slides.length > 0 || n.glissandos.length > 0),
			)
		) {
			return [];
		}
		// A slide can sit on any chord member (a two-note chord may slide both notes,
		// each with its own <slide number>), so map every note (not just the lead)
		// to its StaveNote and notehead index. Otherwise only the lead's line draws.
		const placement = new Map<Note, { staveNote: StaveNote; index: number }>();
		for (const chord of chords) {
			const staveNote = byLead.get(chord.lead);
			if (staveNote) {
				chord.notes.forEach((note, index) => {
					placement.set(note, { staveNote, index });
				});
			}
		}

		const stavesByY = new Map<number, Set<Stave>>();
		for (const other of byLead.values()) {
			const otherStave = other.getStave();
			if (!otherStave) {
				continue;
			}
			const y = otherStave.getY();
			let set = stavesByY.get(y);
			if (!set) {
				set = new Set();
				stavesByY.set(y, set);
			}
			set.add(otherStave);
		}
		const rowStaves = (staveNote: StaveNote): Stave[] => {
			const stave = staveNote.getStave();
			if (!stave) {
				return [];
			}
			const set = stavesByY.get(stave.getY());
			return set ? [...set] : [stave];
		};

		const lines: Array<NotationSlide | SingleSlide> = [];
		for (const chord of chords) {
			for (const note of chord.notes) {
				const at = placement.get(note);
				if (!at) {
					continue;
				}
				const markers = [
					...note.slides.map((s) => ({
						type: s.slideType,
						partner: s.partner,
						dash: lineDashOf(s),
						lineType: s.lineType,
					})),
					...note.glissandos.map((g) => ({
						type: g.glissandoType,
						partner: g.partner,
						dash: lineDashOf(g),
						lineType: g.lineType,
					})),
				];
				for (const marker of markers) {
					if (marker.type === 'start') {
						if (!note.printObject) {
							continue;
						}
						if (!marker.partner) {
							// A start left unclosed is a slide *out* of that note: a "/" tick right of the head.
							if (scope.ownsOpen(note)) {
								lines.push(
									new SingleSlide(
										at.staveNote,
										at.index,
										'out',
										SINGLE_SLIDE_GAP,
									),
								);
							}
							continue;
						}
						const to = placement.get(marker.partner.note);
						if (!to || !scope.owns(at.staveNote, to.staveNote)) {
							continue;
						}
						const lineType = marker.lineType ?? marker.partner.lineType;
						const common = {
							fromIndex: at.index,
							toIndex: to.index,
							dash: marker.dash ?? lineDashOf(marker.partner),
							wavy: lineType === 'wavy',
							direction: sameLetterDirection(note, marker.partner.note),
						};
						if (wraps(at.staveNote, to.staveNote)) {
							const outStaves = rowStaves(at.staveNote);
							const inStaves = rowStaves(to.staveNote);
							if (outStaves.length > 0 && inStaves.length > 0) {
								const outEdgeX = Math.max(
									...outStaves.map((s) => s.getTieEndX()),
								);
								const inEdgeX = Math.min(
									...inStaves.map((s) => s.getTieStartX()),
								);
								lines.push(
									new NotationSlide(at.staveNote, to.staveNote, {
										...common,
										segment: {
											side: 'out',
											edgeX: outEdgeX,
											otherEdgeX: inEdgeX,
										},
									}),
									new NotationSlide(at.staveNote, to.staveNote, {
										...common,
										segment: {
											side: 'in',
											edgeX: inEdgeX,
											otherEdgeX: outEdgeX,
										},
									}),
								);
								continue;
							}
						}
						lines.push(new NotationSlide(at.staveNote, to.staveNote, common));
					} else if (marker.type === 'stop' && !marker.partner) {
						// Stop with no start: a slide *into* this note (a "/" tick left of
						// the head), the notation counterpart of the tab slide-in.
						if (note.printObject && scope.owns(at.staveNote, at.staveNote)) {
							lines.push(new SingleSlide(at.staveNote, at.index, 'in', 0));
						}
					}
				}
			}
		}
		return lines;
	}
}

/** Pitch direction when two notes share a letter name and octave (e.g. F4 to F#4 rises). */
function sameLetterDirection(from: Note, to: Note): 'up' | 'down' | undefined {
	const a = from.pitch;
	const b = to.pitch;
	if (!a || !b || a.step !== b.step || a.octave !== b.octave) {
		return undefined;
	}
	if (b.alter > a.alter) {
		return 'up';
	}
	if (b.alter < a.alter) {
		return 'down';
	}
	return undefined;
}
