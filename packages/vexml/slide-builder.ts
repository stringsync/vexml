import type { Chord, Note } from '@stringsync/mdom';
import { type TabNote, TabSlide, type TieNotes } from 'vexflow/core';
import { SINGLE_SLIDE_GAP } from './constants';
import { CrispTabSlide } from './crisp-tab-slide';
import { lineDashOf } from './score-reader';
import { SingleSlide } from './single-slide';
import { type SpanScope, WHOLE_SCORE } from './span-scope';
import { TabSlideLine } from './tab-slide-line';

/* How SlideBuilder draws and which slides it owns. */
export interface SlideOptions {
	/** Print the "sl." label on each paired slide (the line always draws). */
	showText: boolean;
	scope?: SpanScope;
}

type OpenTabSlide = {
	note: TabNote;
	index: number;
	fret: number;
	source: Note;
	dash: number[] | null;
};

/* Builds the slide lines and ticks of a tab stave. */
export class SlideBuilder {
	/*
	 * Slides on a TAB stave: a <slide> (or <glissando>) start..stop pair, drawn as a
	 * TabSlide: a diagonal line between the two frets, angled up or down by the fret
	 * motion. Paired by `number` like every spanner; resolved over the whole score so a
	 * slide can cross a barline. Reads every chord member (not just the lead) so multi-note
	 * chord slides each draw on their own string with their own line-type.
	 */
	build(
		chords: Chord[],
		byTabLead: Map<Note, TabNote>,
		opts: SlideOptions,
	): Array<TabSlideLine | SingleSlide> {
		const { showText, scope = WHOLE_SCORE } = opts;
		const slides: Array<TabSlideLine | SingleSlide> = [];
		const open = new Map<string, OpenTabSlide>();
		for (const chord of chords) {
			const tabNote = byTabLead.get(chord.lead);
			if (!tabNote) {
				continue;
			}
			for (let noteIndex = 0; noteIndex < chord.notes.length; noteIndex++) {
				const note = chord.notes[noteIndex] as Note;
				const index = positionIndexOf(chord, note, noteIndex, tabNote);
				const fret = note.fret ?? 0;
				const markers = [
					...note.slides.map((s) => ({
						number: s.number,
						type: s.slideType,
						dash: lineDashOf(s),
					})),
					...note.glissandos.map((g) => ({
						number: g.number,
						type: g.glissandoType,
						dash: lineDashOf(g),
					})),
				];
				for (const marker of markers) {
					const number = marker.number;
					if (marker.type === 'start') {
						open.set(number, {
							note: tabNote,
							index,
							fret,
							source: note,
							dash: marker.dash,
						});
					} else if (marker.type === 'stop') {
						const from = open.get(number);
						open.delete(number);
						if (!from) {
							// A stop with no matching start is a slide *into* this note from an
							// indeterminate origin: a "/8" tick left of the fret, not a line.
							if (scope.owns(tabNote, tabNote)) {
								slides.push(
									new SingleSlide(tabNote, index, 'in', SINGLE_SLIDE_GAP, {
										dash: marker.dash,
									}),
								);
							}
							continue;
						}
						if (!scope.owns(from.note, tabNote)) {
							continue;
						}
						const notes: TieNotes = {
							firstNote: from.note,
							lastNote: tabNote,
							firstIndexes: [from.index],
							lastIndexes: [index],
						};
						const slide = new CrispTabSlide(
							notes,
							fret > from.fret ? TabSlide.SLIDE_UP : TabSlide.SLIDE_DOWN,
							{
								dash: from.dash ?? marker.dash,
							},
						);
						if (!showText) {
							// The line always draws; clear the "sl." label when the text is off.
							slide.setText('');
						}
						slides.push(new TabSlideLine(slide));
					}
				}
			}
		}
		// A start left unclosed is a slide *out* of that note to an indeterminate target: a
		// tick right of the fret. (showText only labels paired "sl." lines, not these ticks.)
		for (const { note, index, source, dash } of open.values()) {
			if (scope.ownsOpen(source)) {
				slides.push(
					new SingleSlide(note, index, 'out', SINGLE_SLIDE_GAP, {
						dash,
					}),
				);
			}
		}
		return slides;
	}
}

function positionIndexOf(
	chord: Chord,
	note: Note,
	noteIndex: number,
	tabNote: TabNote,
): number {
	const positions = tabNote.getPositions();
	if (positions.length === chord.notes.length) {
		return noteIndex;
	}
	if (note.string != null) {
		const byString = positions.findIndex((p) => p.str === note.string);
		if (byString >= 0) {
			return byString;
		}
	}
	return Math.min(noteIndex, Math.max(0, positions.length - 1));
}
