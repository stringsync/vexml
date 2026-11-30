import type { Chord, Note } from '@stringsync/mdom';
import type { StaveNote } from 'vexflow/core';
import { Appearance } from './appearance';
import { BowedTremolo } from './bowed-tremolo';
import { DEFAULT_BEAM_WIDTH } from './constants';
import type { ScoreReader } from './score-reader';

/* Builds the beams of two-note tremolos. */
export class TremoloBuilder {
	constructor(
		private readonly reader: ScoreReader,
		private readonly appearance: Appearance = Appearance.NONE,
	) {}

	/*
	 * Two-note tremolos: each <tremolo type="start"> pairs with the next "stop" in the voice's
	 * chords, and the beams between their stems are drawn once the notes are placed.
	 */
	build(chords: Chord[], byLead: Map<Note, StaveNote>): BowedTremolo[] {
		const beamWidth = this.appearance.lineWidth('beam') ?? DEFAULT_BEAM_WIDTH;
		const levelDistance = this.appearance.distance('beam') ?? beamWidth * 1.5;
		const out: BowedTremolo[] = [];
		let open:
			| { lead: Note; note: StaveNote; marks: number; visible: boolean }
			| undefined;
		for (const { lead } of chords) {
			const staveNote = byLead.get(lead);
			const tremolo = this.reader
				.ornamentsOf(lead)
				.find((o) => o.ornamentType === 'tremolo');
			if (!staveNote || !tremolo) {
				continue;
			}
			if (tremolo.tremoloType === 'start') {
				open = {
					lead,
					note: staveNote,
					marks: tremolo.tremoloMarks ?? 0,
					visible: lead.printObject,
				};
			} else if (tremolo.tremoloType === 'stop' && open) {
				if (open.visible) {
					// Two-note tremolos on half/quarter notes may encode some or all bars as <beam>
					// elements (e.g. 1 <beam> + <tremolo>2</tremolo>, or 3 <beam>s + <tremolo>0</tremolo>).
					// When VexFlow Beam was skipped for those durations, fold those levels into marks.
					const beam = open.note.getBeam();
					const sharesBeam =
						beam !== null && beam !== undefined && beam === staveNote.getBeam();
					const unbuiltBeams = sharesBeam
						? 0
						: Math.min(
								this.reader.beamsOf(open.lead).length,
								this.reader.beamsOf(lead).length,
							);
					const marks = open.marks + unbuiltBeams || 1;
					out.push(
						new BowedTremolo(open.note, staveNote, marks, {
							beamWidth,
							levelDistance,
						}),
					);
				}
				open = undefined;
			}
		}
		return out;
	}
}
