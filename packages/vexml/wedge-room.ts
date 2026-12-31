import type { Measure, Note } from '@stringsync/mdom';
import { Element, VexFlow } from 'vexflow/core';
import {
	DYNAMIC_LETTER_WIDTH,
	DYNAMIC_NEIGHBOUR_GAP,
	DYNAMICS_FONT_SIZE,
	ENCLOSURE_PADDING,
	EPSILON,
	HAIRPIN_DYNAMIC_GAP,
	HAIRPIN_MIN_SPACES,
	STAVE_LINE_DISTANCE,
	WORDS_CHAR_WIDTH,
	WORDS_FONT_SIZE,
} from './constants';
import { DynamicGlyphs } from './dynamic-glyphs';
import type { ScoreReader, WedgeMark } from './score-reader';
import { pairWedges } from './wedge-pairs';

// Distance (px) from stave.getNoteStartX() to the first notehead center on a continuation bar;
// a wider opening dynamic is nudged right by placeBeside, pushing its right edge further past beat 0.
const FIRST_NOTE_LEAD_PX = 16;

// Matches DirectionPlacer's sustained-dynamic dedupe: consecutive repeats of these in the
// same measure without an intervening hairpin or word are suppressed and need no room.
const SUSTAINED_DYNAMIC = /^(p+|f+|mp|mf)$/;

const dynamicGlyphs = new DynamicGlyphs();

type DynamicMark = ReturnType<ScoreReader['dynamicsOf']>[number];

/*
 * The horizontal room each note of a measure needs so:
 * 1. a hairpin between dynamics keeps HAIRPIN_MIN_SPACES of wedge (mp > p on neighbouring
 *    notes otherwise set their glyphs side by side with no readable wedge between), and
 * 2. neighbouring dynamics on the same side of the same staff stay on one horizontal line
 *    instead of stepping vertically clear of each other.
 *
 * Keyed by lead note, in px from the note's left edge to the next onset; the formatter
 * reads it as the note's least width.
 *
 * Dynamics are centered on their notes, so a pair needs half of each dynamic's width plus
 * its gap (plus HAIRPIN_MIN_SPACES when a wedge spans them). Room goes to the notes the
 * span covers, shared evenly, so space opens only where two marks would touch instead of
 * across unrelated bars. A span inside one note (sub-beat anchors) scales its note's room
 * by the share of the note it covers.
 *
 * Only wedges that start and stop in the measure with a dynamic at either end ask for wedge
 * room; a wedge with no extent stays suppressed and asks for nothing.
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
	const reserveSpan = (
		fromLead: Note,
		toLead: Note,
		fromFraction: number,
		toFraction: number,
		need: number,
		staffNumber?: string,
	) => {
		if (fromLead === toLead) {
			const share = toFraction - fromFraction;
			if (share > EPSILON) {
				reserve(fromLead, need / share);
			}
			return;
		}
		if (fromFraction > EPSILON || toFraction > EPSILON) {
			return;
		}
		const startBeat = reader.measureBeatOf(fromLead);
		const stopBeat = reader.measureBeatOf(toLead);
		if (
			startBeat === null ||
			stopBeat === null ||
			stopBeat <= startBeat + EPSILON
		) {
			return;
		}
		const chordsIn = (voice: (typeof voices)[number]) =>
			voice.chords.filter((c) => {
				const beat = reader.measureBeatOf(c.lead);
				return (
					beat !== null &&
					beat >= startBeat - EPSILON &&
					beat < stopBeat - EPSILON
				);
			});
		const fromVoice = voices.find((v) =>
			v.chords.some((c) => c.lead === fromLead),
		);
		const sameVoice = fromVoice?.chords.some((c) => c.lead === toLead);
		let chords = fromVoice ? chordsIn(fromVoice) : undefined;
		if (!sameVoice && staffNumber !== undefined) {
			for (const voice of voices) {
				if (!voice.chords.some((c) => c.lead.staff === staffNumber)) {
					continue;
				}
				const candidate = chordsIn(voice);
				if (candidate.length > (chords?.length ?? 0)) {
					chords = candidate;
				}
			}
		}
		if (!chords || chords.length === 0) {
			return;
		}
		for (const chord of chords) {
			reserve(chord.lead, need / chords.length);
		}
	};
	for (const { from, to: mark } of pairWedges(reader.wedgesOf(measure)).pairs) {
		if (mark.trailing) {
			continue;
		}
		const clearance = dynamicHalf(from) + dynamicHalf(mark);
		if (clearance === 0) {
			continue;
		}
		const need = clearance + HAIRPIN_MIN_SPACES * STAVE_LINE_DISTANCE;
		reserveSpan(
			from.lead,
			mark.lead,
			from.subBeat?.fraction ?? 0,
			mark.subBeat?.fraction ?? 0,
			need,
		);
	}

	const bySide = new Map<string, DynamicMark[]>();
	for (const d of dynamics) {
		if (!d.lead || reader.measureBeatOf(d.lead) === null) {
			continue;
		}
		const key = `${d.staffNumber}|${d.placement}`;
		const list = bySide.get(key);
		if (list) {
			list.push(d);
		} else {
			bySide.set(key, [d]);
		}
	}
	const wedges = reader.wedgesOf(measure);
	const words = reader.wordsOf(measure);
	const hasInterveningReset = (
		staffNumber: string,
		placement: DynamicMark['placement'],
		fromBeat: number,
		toBeat: number,
	) => {
		for (const w of wedges) {
			if (w.lead.staff !== staffNumber || w.placement !== placement) {
				continue;
			}
			const beat = reader.measureBeatOf(w.lead);
			if (
				beat !== null &&
				beat >= fromBeat - EPSILON &&
				beat <= toBeat + EPSILON
			) {
				return true;
			}
		}
		for (const w of words) {
			if (
				w.staffNumber !== staffNumber ||
				w.placement !== placement ||
				!w.lead
			) {
				continue;
			}
			const beat = reader.measureBeatOf(w.lead);
			if (
				beat !== null &&
				beat >= fromBeat - EPSILON &&
				beat <= toBeat + EPSILON
			) {
				return true;
			}
		}
		return false;
	};
	for (const group of bySide.values()) {
		if (group.length < 2) {
			continue;
		}
		const staffNumber = group[0]?.staffNumber ?? '1';
		const placement = group[0]?.placement ?? 'below';
		const positioned = group
			.map((d) => ({
				dynamic: d,
				lead: d.lead as Note,
				beat: reader.measureBeatOf(d.lead as Note) as number,
				fraction: d.subBeat?.fraction ?? 0,
				width: dynamicWidthOf(d),
			}))
			.sort((a, b) => a.beat - b.beat || a.fraction - b.fraction);
		const slots: {
			lead: Note;
			beat: number;
			fraction: number;
			width: number;
			text: string;
			direction?: DynamicMark['direction'];
		}[] = [];
		for (const item of positioned) {
			const prev = slots.at(-1);
			if (
				prev &&
				Math.abs(prev.beat - item.beat) < EPSILON &&
				Math.abs(prev.fraction - item.fraction) < EPSILON
			) {
				if (prev.direction && prev.direction === item.dynamic.direction) {
					prev.width += item.width;
				} else {
					prev.width = Math.max(prev.width, item.width);
				}
			} else if (
				prev &&
				prev.text === item.dynamic.text &&
				SUSTAINED_DYNAMIC.test(item.dynamic.text) &&
				!hasInterveningReset(staffNumber, placement, prev.beat, item.beat)
			) {
				// DirectionPlacer suppresses this repeat, so it takes no horizontal room.
			} else {
				slots.push({
					lead: item.lead,
					beat: item.beat,
					fraction: item.fraction,
					width: item.width,
					text: item.dynamic.text,
					direction: item.dynamic.direction,
				});
			}
		}
		for (let i = 0; i + 1 < slots.length; i++) {
			const cur = slots[i];
			const next = slots[i + 1];
			if (!cur || !next) {
				continue;
			}
			const curRight =
				cur.beat < EPSILON && cur.fraction < EPSILON
					? Math.max(cur.width / 2, cur.width - FIRST_NOTE_LEAD_PX)
					: cur.width / 2;
			const need = curRight + next.width / 2 + DYNAMIC_NEIGHBOUR_GAP;
			reserveSpan(
				cur.lead,
				next.lead,
				cur.fraction,
				next.fraction,
				need,
				group[0]?.staffNumber,
			);
		}
	}
	return room;
}

function dynamicWidthOf(dynamic: DynamicMark): number {
	const scale = dynamic.format.scale;
	const size = (dynamic.glyph ? DYNAMICS_FONT_SIZE : WORDS_FONT_SIZE) * scale;
	const font = dynamic.glyph
		? (VexFlow.getFonts()[0] ?? 'Bravura')
		: (dynamic.format.family ?? 'Arial');
	const weight = !dynamic.glyph && dynamic.format.bold ? 'bold' : 'normal';
	const fontStyle =
		!dynamic.glyph && (dynamic.format.italic ?? true) ? 'italic' : 'normal';
	const text = dynamic.glyph ? dynamicGlyphs.spell(dynamic.text) : dynamic.text;
	const measured = Element.getTextMeasurementCanvas()?.getContext('2d')
		? new Element()
				.setFont(font, size, weight, fontStyle)
				.setText(text)
				.getTextMetrics().width
		: 0;
	const textW =
		measured > 0
			? measured
			: dynamic.text.length *
				(dynamic.glyph ? DYNAMIC_LETTER_WIDTH : WORDS_CHAR_WIDTH) *
				scale;
	return textW + (dynamic.format.enclosure ? 2 * ENCLOSURE_PADDING : 0);
}
