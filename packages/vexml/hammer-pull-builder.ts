import type { Chord, Note } from '@stringsync/mdom';
import type { TabNote } from 'vexflow/core';
import type { CurveConnectors } from './curve-connectors';
import { type SpanScope, WHOLE_SCORE } from './span-scope';
import { TabCurve } from './tab-curve';
import { tieSpecs } from './tie-specs';

/* Builds the arcs of hammer-ons and pull-offs on a tab stave. */
export class HammerPullBuilder {
	constructor(private readonly connectors: CurveConnectors) {}

	/*
	 * Hammer-ons and pull-offs on a TAB stave. Both are notated with a plain <slur> and draw
	 * as a TabCurve: the same bow the notation stave's slurs get, rather than vexflow's
	 * flatter TabTie arc. Which of the two it is doesn't change the drawing: the arc plus the
	 * fret motion says it (higher target = hammer-on, lower = pull-off), so the "H"/"P" letters
	 * vexflow prints are left off. Reads the same slurConnectors SlurBuilder does, so a
	 * <hammer-on>/<pull-off> written WITHOUT a companion <slur> draws on the tab stave too;
	 * otherwise the notation stave shows an arc the tab is missing.
	 */
	build(
		chords: Chord[],
		byTabLead: Map<Note, TabNote>,
		scope: SpanScope = WHOLE_SCORE,
	): TabCurve[] {
		const ties: TabCurve[] = [];
		const spans = this.connectors.slurSpans(chords);
		const endpoints = new Map<
			Note,
			{ tab: TabNote; index: number; lead: boolean }
		>();
		for (const chord of chords) {
			const tab = byTabLead.get(chord.lead);
			if (!tab) {
				continue;
			}
			const positions = tab.getPositions();
			chord.notes.forEach((note, i) => {
				// Held strings can be omitted from a partially struck chord.
				const index =
					positions.length === chord.notes.length
						? i
						: positions.findIndex((p) => p.str === note.string);
				endpoints.set(note, { tab, index, lead: note === chord.lead });
			});
		}
		for (const chord of chords) {
			const firstNote = byTabLead.get(chord.lead);
			if (!firstNote) {
				continue;
			}
			// A chord slur and an explicit technique can describe the same string pair.
			const pairs: {
				lastNote: TabNote;
				firstIndex: number;
				lastIndex: number;
			}[] = [];
			for (const note of chord.notes) {
				const from = endpoints.get(note);
				if (!from) {
					continue;
				}
				for (const slur of this.connectors.slurConnectors(note, spans)) {
					if (slur.slurType !== 'start' || !slur.partner) {
						continue;
					}
					const to = endpoints.get(slur.partner.note);
					if (!to || !scope.owns(firstNote, to.tab)) {
						continue;
					}
					const indexes =
						from.lead && to.lead
							? this.pairByString(firstNote, to.tab)
							: [[from.index, to.index] as const];
					for (const [firstIndex, lastIndex] of indexes) {
						if (firstIndex < 0 || lastIndex < 0) {
							continue;
						}
						if (
							!pairs.some(
								(pair) =>
									pair.lastNote === to.tab &&
									pair.firstIndex === firstIndex &&
									pair.lastIndex === lastIndex,
							)
						) {
							pairs.push({ lastNote: to.tab, firstIndex, lastIndex });
						}
					}
				}
			}
			for (const { lastNote, firstIndex, lastIndex } of pairs) {
				for (const notes of tieSpecs(
					firstNote,
					lastNote,
					[firstIndex],
					[lastIndex],
				)) {
					ties.push(
						new TabCurve(
							notes,
							notes.firstNote ? firstIndex : lastIndex,
							notes.lastNote ? lastIndex : firstIndex,
						),
					);
				}
			}
		}
		return ties;
	}

	/* A lead-to-lead slur covers every shared string. Keep a visible lead arc
	 * for a cross-string slur when there are no shared strings. */
	private pairByString(
		firstNote: TabNote,
		lastNote: TabNote,
	): [number, number][] {
		const lastPositions = lastNote.getPositions();
		const pairs: [number, number][] = [];
		firstNote.getPositions().forEach((position, i) => {
			const j = lastPositions.findIndex((other) => other.str === position.str);
			if (j >= 0) {
				pairs.push([i, j]);
			}
		});
		return pairs.length ? pairs : [[0, 0]];
	}
}
