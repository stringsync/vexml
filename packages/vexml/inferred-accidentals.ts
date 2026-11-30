import type { Chord, Measure, Note, Score } from '@stringsync/mdom';
import { EPSILON } from './constants';
import type { ScoreReader } from './score-reader';
import { keyAltersOf } from './signature-translator';

// Mid-measure barlines that divide a measure without resetting bar-local accidentals.
const NON_RESETTING_BARLINES = new Set([
	'none',
	'dashed',
	'dotted',
	'tick',
	'short',
]);

/*
 * Whether `<identification><encoding>` declares `<supports element="accidental" type="no"/>`,
 * signaling that the exporter omitted `<accidental>` elements and printed accidentals must be
 * inferred from `<pitch><alter>`, the active key signature, and measure-local accidental state.
 * Attribute- or value-scoped `<supports>` entries (e.g. `attribute="cautionary"`) do not opt in.
 */
export function scoreInfersAccidentals(score: Score): boolean {
	return (
		score.encoding?.supports.some(
			(support) =>
				support.element === 'accidental' &&
				support.type === 'no' &&
				support.attribute === null &&
				support.value === null,
		) ?? false
	);
}

/*
 * Infer printed accidental alterations for every note on `staffNumber` in `measure`, keyed by
 * Note identity. Walks all voices on the staff in chronological onset order (grace notes right
 * before their host), starting from the measure's active key signature and resetting on
 * mid-measure key changes and solid mid-measure barlines.
 *
 * Repeated pitches in the same octave and bar suppress redundant signs; explicit `<accidental>`
 * elements update the bar-local state without being replaced; tied-into notes are skipped so a
 * cross-barline tie does not suppress the accidental on a later re-struck note in the new bar.
 */
export function inferMeasureAccidentals(
	measure: Measure,
	staffNumber: string,
	reader: ScoreReader,
): Map<Note, number> {
	const inferred = new Map<Note, number>();
	const voices = reader.staffVoices(measure, staffNumber);
	if (voices.length === 0) {
		return inferred;
	}

	const entries: Array<{
		chord: Chord;
		beat: number;
		isGrace: boolean;
		voiceIndex: number;
		chordIndex: number;
	}> = [];
	for (let voiceIndex = 0; voiceIndex < voices.length; voiceIndex++) {
		const chords = voices[voiceIndex]?.chords ?? [];
		let lastEndBeat = 0;
		for (let chordIndex = 0; chordIndex < chords.length; chordIndex++) {
			const chord = chords[chordIndex];
			if (!chord) {
				continue;
			}
			const isGrace = chord.lead.isGrace;
			let beat: number;
			if (!isGrace) {
				beat = reader.measureBeatOf(chord.lead) ?? lastEndBeat;
				lastEndBeat = beat + (reader.beatsOf(chord.lead) ?? 0);
			} else {
				const host = chords.slice(chordIndex + 1).find((c) => !c.lead.isGrace);
				beat = host
					? (reader.measureBeatOf(host.lead) ?? lastEndBeat)
					: lastEndBeat;
			}
			entries.push({ chord, beat, isGrace, voiceIndex, chordIndex });
		}
	}

	entries.sort((a, b) => {
		if (Math.abs(a.beat - b.beat) > EPSILON) {
			return a.beat - b.beat;
		}
		if (a.isGrace !== b.isGrace) {
			return a.isGrace ? -1 : 1;
		}
		if (a.voiceIndex !== b.voiceIndex) {
			return a.voiceIndex - b.voiceIndex;
		}
		return a.chordIndex - b.chordIndex;
	});

	let activeKey = keyAltersOf(measure.getKey(staffNumber));
	const localAlters = new Map<string, number>();
	const midKeys = reader.midKeysOf(measure, staffNumber);
	const midBarlines = reader
		.midBarlinesOf(measure)
		.filter((bar) => !NON_RESETTING_BARLINES.has(bar.style));
	let nextKey = 0;
	let nextBar = 0;

	for (const { chord, beat } of entries) {
		for (
			let bar = midBarlines[nextBar];
			bar && bar.beat <= beat + EPSILON;
			bar = midBarlines[++nextBar]
		) {
			localAlters.clear();
		}
		for (
			let change = midKeys[nextKey];
			change && change.beat <= beat + EPSILON;
			change = midKeys[++nextKey]
		) {
			activeKey = keyAltersOf(change.key);
			localAlters.clear();
		}
		for (const note of chord.notes) {
			const pitch = note.pitch;
			if (note.isRest || !pitch || note.notehead?.value === 'x') {
				continue;
			}
			const held = reader.tiesOf(note).some((tie) => tie.tieType === 'stop');
			if (held) {
				continue;
			}
			const pitchKey = `${pitch.step}/${pitch.octave}`;
			const active =
				localAlters.get(pitchKey) ?? activeKey.get(pitch.step) ?? 0;
			if (reader.accidentalOf(note)) {
				localAlters.set(pitchKey, pitch.alter);
				continue;
			}
			if (pitch.alter !== active) {
				inferred.set(note, pitch.alter);
				localAlters.set(pitchKey, pitch.alter);
			}
		}
	}

	return inferred;
}
