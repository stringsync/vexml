import type { Measure, Note } from '@stringsync/mdom';
import {
	DYNAMIC_LETTER_WIDTH,
	EPSILON,
	HAIRPIN_DYNAMIC_GAP,
	HAIRPIN_MIN_SPACES,
	STAVE_LINE_DISTANCE,
	WORDS_CHAR_WIDTH,
} from './constants';
import type { ScoreReader, WedgeMark } from './score-reader';

/*
 * The horizontal room each note of a measure needs so a hairpin between dynamics there
 * keeps HAIRPIN_MIN_SPACES of wedge: mp > p on neighbouring notes otherwise set their
 * glyphs side by side with no readable wedge between. Keyed by lead note, in px from the
 * note's left edge to the next onset; the formatter reads it as the note's least width.
 *
 * Dynamics are centered on their notes and the wedge stops HAIRPIN_DYNAMIC_GAP short of
 * each, so a wedge needs half of each end's dynamic plus that gap on top of its own length.
 * Room goes to the notes the wedge spans, shared evenly, so the space opens where the
 * wedge is instead of across the whole bar. A wedge inside one note (sub-beat anchors)
 * scales its note's room by the share of the note it covers.
 *
 * Only wedges that start and stop in the measure with a dynamic at either end ask for room;
 * a wedge with no extent stays suppressed and asks for nothing.
 */
export function wedgeRoomOf(
	reader: ScoreReader,
	measure: Measure,
): ReadonlyMap<Note, number> {
	const room = new Map<Note, number>();
	const dynamics = reader.dynamicsOf(measure);
	if (dynamics.length === 0) {
		return room;
	}
	const voices = reader.voicesOf(measure);
	const dynamicHalf = (mark: WedgeMark) => {
		const dynamic = dynamics.find(
			(d) =>
				d.lead === mark.lead &&
				d.placement === mark.placement &&
				Math.abs((d.subBeat?.fraction ?? 0) - (mark.subBeat?.fraction ?? 0)) <
					EPSILON,
		);
		if (!dynamic) {
			return 0;
		}
		const letter = dynamic.glyph ? DYNAMIC_LETTER_WIDTH : WORDS_CHAR_WIDTH;
		return (
			(dynamic.text.length * letter * dynamic.format.scale) / 2 +
			HAIRPIN_DYNAMIC_GAP
		);
	};
	const reserve = (note: Note, px: number) => {
		room.set(note, Math.max(room.get(note) ?? 0, px));
	};
	const open = new Map<string, WedgeMark>();
	for (const mark of reader.wedgesOf(measure)) {
		if (mark.type === 'start') {
			open.set(mark.number, mark);
			continue;
		}
		const from = open.get(mark.number);
		open.delete(mark.number);
		if (!from || mark.trailing) {
			continue;
		}
		const clearance = dynamicHalf(from) + dynamicHalf(mark);
		if (clearance === 0) {
			continue;
		}
		const need = clearance + HAIRPIN_MIN_SPACES * STAVE_LINE_DISTANCE;
		if (from.lead === mark.lead) {
			const share =
				(mark.subBeat?.fraction ?? 0) - (from.subBeat?.fraction ?? 0);
			if (share > EPSILON) {
				reserve(from.lead, need / share);
			}
			continue;
		}
		const startBeat = reader.measureBeatOf(from.lead);
		const stopBeat = reader.measureBeatOf(mark.lead);
		const chords = voices
			.find((voice) => voice.chords.some((c) => c.lead === from.lead))
			?.chords.filter((c) => {
				const beat = reader.measureBeatOf(c.lead);
				return (
					beat !== null &&
					startBeat !== null &&
					stopBeat !== null &&
					beat >= startBeat - EPSILON &&
					beat < stopBeat - EPSILON
				);
			});
		if (!chords || chords.length === 0 || from.subBeat || mark.subBeat) {
			continue;
		}
		for (const chord of chords) {
			reserve(chord.lead, need / chords.length);
		}
	}
	return room;
}
