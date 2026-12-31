import {
	type Key,
	type Measure as MMeasure,
	type Note as MNote,
	type Ornament as MOrnament,
	transposePitch,
} from '@stringsync/mdom';
import {
	MORDENT_STEP_MS,
	TRILL_STEP_MS,
	TURN_STEP_MS,
	UNMEASURED_TREMOLO_STEP_MS,
} from './ornament-playback';
import type {
	OrnamentPlayback,
	OrnamentPlaybackKind,
	PlaybackTechnique,
} from './playback-expression';

/**
 * Resolves all realized `<ornaments>` within `measure` into per-note
 * {@link OrnamentPlayback} specs: single-note and two-note tremolos (sharing
 * chord-wide tremolos across chord members), trills, mordents, inverted mordents,
 * and turns / inverted turns / delayed turns, with auxiliary pitches resolved from
 * the active key signature, carried measure accidentals, and qualifying
 * `<accidental-mark>` children.
 */
export function resolveMeasureOrnaments(
	measure: MMeasure,
	chords: readonly MNote[][],
	posOf: (note: MNote) => number,
): Map<MNote, OrnamentPlayback> {
	const result = new Map<MNote, OrnamentPlayback>();
	const hasAnyOrnament = measure.notes.some(
		(note) =>
			!note.isRest &&
			!note.isCue &&
			!note.isGrace &&
			note.child('notations') !== null &&
			note.ornaments.length > 0,
	);
	if (!hasAnyOrnament) {
		return result;
	}

	// Chronological order prevents a later voice-1 accidental from leaking back to an earlier voice-2 ornament on the same staff.
	const accidentalEvents: AccidentalEvent[] = [];
	for (const [order, note] of measure.notes.entries()) {
		if (note.isRest || note.isCue || !note.pitch) {
			continue;
		}
		accidentalEvents.push({
			staff: note.staff,
			pos: posOf(note),
			step: note.pitch.step.toUpperCase(),
			octave: note.pitch.octave,
			alter: note.pitch.alter,
			order,
		});
	}
	accidentalEvents.sort((a, b) => a.pos - b.pos || a.order - b.order);

	const openTwoNote = new Map<string, OpenTwoNoteTremolo>();

	for (const chord of chords) {
		const pitched = chord.filter(
			(note) => !note.isRest && !note.isCue && !note.isGrace && note.pitch,
		);
		const lead = pitched[0];
		if (!lead) {
			continue;
		}

		const tremolo = findChordTremolo(pitched);
		if (tremolo?.tremoloType === 'start') {
			openTwoNote.set(lead.voice, {
				lead,
				pitched,
				marks: Math.max(0, tremolo.tremoloMarks ?? 3),
			});
			continue;
		}
		if (tremolo?.tremoloType === 'stop') {
			const start = openTwoNote.get(lead.voice);
			if (start) {
				openTwoNote.delete(lead.voice);
				assignTwoNoteTremolo(result, start, {
					lead,
					pitched,
					marks: Math.max(0, tremolo.tremoloMarks ?? 3),
				});
				continue;
			}
		}

		if (
			tremolo &&
			(tremolo.tremoloType === 'single' || tremolo.tremoloType === 'unmeasured')
		) {
			const spec = buildSingleTremolo(lead, tremolo);
			for (const note of pitched) {
				result.set(note, spec);
			}
			continue;
		}

		for (const note of pitched) {
			if (note.child('notations') === null) {
				continue;
			}
			const spec = resolveNoteOrnament(note, posOf(note), accidentalEvents);
			if (spec) {
				result.set(note, spec);
			}
		}
	}

	return result;
}

/** Maps an ornament kind to its coarse `PlaybackTechnique` tag. */
export function ornamentTechniqueOf(
	kind: OrnamentPlaybackKind,
): PlaybackTechnique {
	switch (kind) {
		case 'tremolo':
			return 'tremolo';
		case 'trill':
			return 'trill';
		case 'mordent':
		case 'inverted-mordent':
			return 'mordent';
		case 'turn':
		case 'inverted-turn':
		case 'delayed-turn':
		case 'delayed-inverted-turn':
			return 'turn';
	}
}

const BEAT_EPSILON = 1e-6;
const DIATONIC_STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const STEP_SEMITONES: Readonly<Record<string, number>> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'] as const;
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'] as const;

const TYPE_BEAMS: Readonly<Record<string, number>> = {
	eighth: 1,
	'16th': 2,
	'32nd': 3,
	'64th': 4,
	'128th': 5,
	'256th': 6,
	'512th': 7,
	'1024th': 8,
};

const ACCIDENTAL_ALTERS: Readonly<Record<string, number>> = {
	sharp: 1,
	natural: 0,
	flat: -1,
	'double-sharp': 2,
	'sharp-sharp': 2,
	'flat-flat': -2,
	'double-flat': -2,
	'natural-sharp': 1,
	'natural-flat': -1,
	'quarter-flat': -0.5,
	'quarter-sharp': 0.5,
	'three-quarters-flat': -1.5,
	'three-quarters-sharp': 1.5,
	'triple-sharp': 3,
	'triple-flat': -3,
};

interface AccidentalEvent {
	readonly staff: string;
	readonly pos: number;
	readonly step: string;
	readonly octave: number;
	readonly alter: number;
	readonly order: number;
}

interface ParsedOrnament {
	readonly ornament: MOrnament;
	upperAlter: number | null;
	lowerAlter: number | null;
}

interface OpenTwoNoteTremolo {
	readonly lead: MNote;
	readonly pitched: readonly MNote[];
	readonly marks: number;
}

function findChordTremolo(chord: readonly MNote[]): MOrnament | null {
	for (const note of chord) {
		if (note.child('notations') === null) {
			continue;
		}
		const found = note.ornaments.find((o) => o.ornamentType === 'tremolo');
		if (found) {
			return found;
		}
	}
	return null;
}

function buildSingleTremolo(lead: MNote, tremolo: MOrnament): OrnamentPlayback {
	if (tremolo.tremoloType === 'unmeasured') {
		return {
			kind: 'tremolo',
			count: null,
			stepMs: UNMEASURED_TREMOLO_STEP_MS,
			upperPitch: null,
			lowerPitch: null,
			partnerPitches: [],
			startOn: 'principal',
		};
	}
	const marks = Math.max(1, tremolo.tremoloMarks ?? 3);
	const totalBeams = baseBeamsOf(lead) + marks;
	const tm = lead.timeModification;
	const tupletScale = tm && tm.actual > 0 ? tm.normal / tm.actual : 1;
	const subdivisionBeats = (1 / 2 ** totalBeams) * tupletScale;
	const beats = lead.beats ?? 0;
	const count =
		beats > 0
			? Math.max(2, Math.round(beats / subdivisionBeats))
			: Math.max(2, 2 ** marks);
	return {
		kind: 'tremolo',
		count,
		stepMs: null,
		upperPitch: null,
		lowerPitch: null,
		partnerPitches: [],
		startOn: 'principal',
	};
}

function assignTwoNoteTremolo(
	out: Map<MNote, OrnamentPlayback>,
	start: OpenTwoNoteTremolo,
	stop: OpenTwoNoteTremolo,
): void {
	const sharedBeams = Math.min(start.lead.beams.length, stop.lead.beams.length);
	const totalBeams = Math.max(
		1,
		Math.max(baseBeamsOf(start.lead), sharedBeams) + start.marks,
	);
	const subdivisionBeats = 1 / 2 ** totalBeams;
	const startBeats = start.lead.beats ?? 0;
	const stopBeats = stop.lead.beats ?? 0;
	const startCount =
		startBeats > 0 ? Math.max(2, Math.round(startBeats / subdivisionBeats)) : 2;
	const stopCount =
		stopBeats > 0 ? Math.max(2, Math.round(stopBeats / subdivisionBeats)) : 2;

	const startPitches = uniqueSoundingPitches(start.pitched);
	const stopPitches = uniqueSoundingPitches(stop.pitched);
	if (startPitches.length === 0 || stopPitches.length === 0) {
		return;
	}

	for (const [index, note] of start.pitched.entries()) {
		out.set(note, {
			kind: 'tremolo',
			count: startCount,
			stepMs: null,
			upperPitch: null,
			lowerPitch: null,
			partnerPitches: index === 0 ? stopPitches : [],
			startOn: 'principal',
			...(index > 0 ? { silentOnAlternate: true } : {}),
		});
	}

	// Stop chord continues the exact alternation phase across the seam without repeating a pitch:
	// even startCount ended on stop chord -> next slot is start chord (auxiliary for stop);
	// odd startCount ended on start chord -> next slot is stop chord (principal for stop).
	const stopStartOn = startCount % 2 === 0 ? 'auxiliary' : 'principal';
	for (const [index, note] of stop.pitched.entries()) {
		out.set(note, {
			kind: 'tremolo',
			count: stopCount,
			stepMs: null,
			upperPitch: null,
			lowerPitch: null,
			partnerPitches: index === 0 ? startPitches : [],
			startOn: stopStartOn,
			...(index > 0 ? { silentOnAlternate: true } : {}),
		});
	}
}

function resolveNoteOrnament(
	note: MNote,
	pos: number,
	accidentalEvents: readonly AccidentalEvent[],
): OrnamentPlayback | null {
	const ornaments = note.ornaments;
	if (ornaments.length === 0) {
		return null;
	}

	const parsed: ParsedOrnament[] = [];
	for (const ornament of ornaments) {
		if (ornament.ornamentType === 'accidental-mark') {
			const target = parsed.at(-1);
			const alter = accidentalMarkAlter(ornament.accidentalMark);
			if (!target || alter === null) {
				continue;
			}
			const placement = ornament.placement;
			if (placement === 'above') {
				target.upperAlter = alter;
			} else if (placement === 'below') {
				target.lowerAlter = alter;
			} else if (target.ornament.ornamentType === 'mordent') {
				if (target.lowerAlter === null) {
					target.lowerAlter = alter;
				} else {
					target.upperAlter = alter;
				}
			} else if (target.upperAlter === null) {
				target.upperAlter = alter;
			} else {
				target.lowerAlter = alter;
			}
			continue;
		}
		parsed.push({ ornament, upperAlter: null, lowerAlter: null });
	}

	for (const entry of parsed) {
		const { ornament, upperAlter, lowerAlter } = entry;
		switch (ornament.ornamentType) {
			case 'trill-mark':
				return buildTrill(note, ornament, upperAlter, pos, accidentalEvents);
			case 'mordent':
				return {
					kind: 'mordent',
					count: null,
					stepMs: MORDENT_STEP_MS,
					upperPitch: null,
					lowerPitch: resolveNeighborPitch(
						note,
						-1,
						lowerAlter,
						pos,
						accidentalEvents,
					),
					partnerPitches: [],
					startOn: 'principal',
					...(ornament.getAttribute('long') === 'yes' ? { long: true } : {}),
				};
			case 'inverted-mordent':
				return {
					kind: 'inverted-mordent',
					count: null,
					stepMs: MORDENT_STEP_MS,
					upperPitch: resolveNeighborPitch(
						note,
						1,
						upperAlter,
						pos,
						accidentalEvents,
					),
					lowerPitch: null,
					partnerPitches: [],
					startOn: 'principal',
					...(ornament.getAttribute('long') === 'yes' ? { long: true } : {}),
				};
			case 'turn':
			case 'vertical-turn':
			case 'inverted-turn':
			case 'inverted-vertical-turn':
			case 'delayed-turn':
			case 'delayed-inverted-turn': {
				const slash = ornament.getAttribute('slash') === 'yes';
				const delayed =
					ornament.ornamentType === 'delayed-turn' ||
					ornament.ornamentType === 'delayed-inverted-turn';
				const baseInverted =
					ornament.ornamentType === 'inverted-turn' ||
					ornament.ornamentType === 'inverted-vertical-turn' ||
					ornament.ornamentType === 'delayed-inverted-turn';
				const inverted = baseInverted !== slash;
				const kind = turnKind(delayed, inverted);
				return {
					kind,
					count: null,
					stepMs: TURN_STEP_MS,
					upperPitch: resolveNeighborPitch(
						note,
						1,
						upperAlter,
						pos,
						accidentalEvents,
					),
					lowerPitch: resolveNeighborPitch(
						note,
						-1,
						lowerAlter,
						pos,
						accidentalEvents,
					),
					partnerPitches: [],
					startOn: delayed ? 'principal' : 'auxiliary',
				};
			}
			default:
				break;
		}
	}

	return null;
}

function turnKind(delayed: boolean, inverted: boolean): OrnamentPlaybackKind {
	if (delayed) {
		return inverted ? 'delayed-inverted-turn' : 'delayed-turn';
	}
	return inverted ? 'inverted-turn' : 'turn';
}

function buildTrill(
	note: MNote,
	ornament: MOrnament,
	upperAlterOverride: number | null,
	pos: number,
	accidentalEvents: readonly AccidentalEvent[],
): OrnamentPlayback {
	const trillStep = ornament.getAttribute('trill-step');
	let upperPitch: string | null;
	if (upperAlterOverride !== null) {
		upperPitch = resolveNeighborPitch(
			note,
			1,
			upperAlterOverride,
			pos,
			accidentalEvents,
		);
	} else if (
		trillStep === 'half' ||
		trillStep === 'whole' ||
		trillStep === 'unison'
	) {
		upperPitch = resolveTrillStepPitch(note, trillStep);
	} else {
		upperPitch = resolveNeighborPitch(note, 1, null, pos, accidentalEvents);
	}

	const startNote = ornament.getAttribute('start-note');
	const lowerPitch =
		startNote === 'below'
			? resolveNeighborPitch(note, -1, null, pos, accidentalEvents)
			: null;

	const rawBeats = ornament.getAttribute('beats');
	const parsedBeats = rawBeats !== null ? Number(rawBeats) : Number.NaN;
	const count =
		Number.isFinite(parsedBeats) && parsedBeats >= 2
			? Math.round(parsedBeats)
			: null;

	return {
		kind: 'trill',
		count,
		stepMs: count === null ? TRILL_STEP_MS : null,
		upperPitch,
		lowerPitch,
		partnerPitches: [],
		startOn: startNote === 'upper' ? 'auxiliary' : 'principal',
	};
}

function resolveTrillStepPitch(
	note: MNote,
	trillStep: 'half' | 'whole' | 'unison',
): string | null {
	const pitch = note.pitch;
	if (!pitch) {
		return null;
	}
	if (trillStep === 'unison') {
		const sounding = note.soundingPitch;
		return sounding ? pitchToKey(sounding) : null;
	}
	const semitones = trillStep === 'half' ? 1 : 2;
	const baseStep = pitch.step.toUpperCase();
	const baseSemis = STEP_SEMITONES[baseStep];
	if (baseSemis === undefined) {
		return null;
	}
	const neighbor = diatonicNeighbor(baseStep, pitch.octave, 1);
	if (!neighbor) {
		return null;
	}
	const neighborBase = STEP_SEMITONES[neighbor.step] ?? 0;
	const targetAbs = pitch.octave * 12 + baseSemis + pitch.alter + semitones;
	const alter = targetAbs - (neighbor.octave * 12 + neighborBase);
	const written = { step: neighbor.step, octave: neighbor.octave, alter };
	const transpose = note.transpose;
	return pitchToKey(transpose ? transposePitch(written, transpose) : written);
}

function resolveNeighborPitch(
	note: MNote,
	delta: 1 | -1,
	explicitAlter: number | null,
	pos: number,
	accidentalEvents: readonly AccidentalEvent[],
): string | null {
	const pitch = note.pitch;
	if (!pitch) {
		return null;
	}
	const neighbor = diatonicNeighbor(
		pitch.step.toUpperCase(),
		pitch.octave,
		delta,
	);
	if (!neighbor) {
		return null;
	}
	let alter: number;
	if (explicitAlter !== null) {
		alter = explicitAlter;
	} else {
		const carried = carriedMeasureAlter(
			accidentalEvents,
			note.staff,
			pos,
			neighbor.step,
			neighbor.octave,
		);
		alter =
			carried !== null
				? carried
				: keyAlterOf(note.key, neighbor.step, neighbor.octave);
	}
	const written = { step: neighbor.step, octave: neighbor.octave, alter };
	const transpose = note.transpose;
	return pitchToKey(transpose ? transposePitch(written, transpose) : written);
}

function diatonicNeighbor(
	step: string,
	octave: number,
	delta: 1 | -1,
): { step: string; octave: number } | null {
	const index = DIATONIC_STEPS.indexOf(step as (typeof DIATONIC_STEPS)[number]);
	if (index < 0) {
		return null;
	}
	const next = index + delta;
	if (next >= DIATONIC_STEPS.length) {
		return { step: 'C', octave: octave + 1 };
	}
	if (next < 0) {
		return { step: 'B', octave: octave - 1 };
	}
	return { step: DIATONIC_STEPS[next] ?? step, octave };
}

function carriedMeasureAlter(
	events: readonly AccidentalEvent[],
	staff: string,
	pos: number,
	step: string,
	octave: number,
): number | null {
	for (let i = events.length - 1; i >= 0; i--) {
		const ev = events[i];
		if (!ev || ev.pos > pos + BEAT_EPSILON) {
			continue;
		}
		if (ev.staff === staff && ev.step === step && ev.octave === octave) {
			return ev.alter;
		}
	}
	return null;
}

function keyAlterOf(key: Key | null, step: string, octave: number): number {
	if (!key) {
		return 0;
	}
	const alterations = key.alterations;
	if (alterations.length > 0) {
		const exact = alterations.find(
			(a) => a.step.toUpperCase() === step && a.octave === octave,
		);
		if (exact) {
			return exact.alter;
		}
		const generic = alterations.find(
			(a) => a.step.toUpperCase() === step && a.octave === null,
		);
		return generic?.alter ?? 0;
	}
	const fifths = key.fifths;
	if (fifths === null || fifths === 0) {
		return 0;
	}
	if (fifths > 0) {
		const idx = SHARP_ORDER.indexOf(step as (typeof SHARP_ORDER)[number]);
		if (idx >= 0 && idx < fifths) {
			return Math.floor((fifths - 1 - idx) / 7) + 1;
		}
		return 0;
	}
	const flatCount = -fifths;
	const idx = FLAT_ORDER.indexOf(step as (typeof FLAT_ORDER)[number]);
	if (idx >= 0 && idx < flatCount) {
		return -(Math.floor((flatCount - 1 - idx) / 7) + 1);
	}
	return 0;
}

function accidentalMarkAlter(value: string | null): number | null {
	if (!value) {
		return null;
	}
	return ACCIDENTAL_ALTERS[value] ?? null;
}

function baseBeamsOf(note: MNote): number {
	return note.type ? (TYPE_BEAMS[note.type] ?? 0) : 0;
}

function uniqueSoundingPitches(notes: readonly MNote[]): string[] {
	const seen = new Set<string>();
	const pitches: string[] = [];
	for (const note of notes) {
		const sounding = note.soundingPitch;
		if (!sounding) {
			continue;
		}
		const key = pitchToKey(sounding);
		if (!seen.has(key)) {
			seen.add(key);
			pitches.push(key);
		}
	}
	return pitches;
}

function pitchToKey(p: {
	step: string;
	octave: number;
	alter: number;
}): string {
	const n = Math.round(p.alter);
	let accidental = '';
	if (n > 0) {
		accidental = '#'.repeat(n);
	} else if (n < 0) {
		accidental = 'b'.repeat(-n);
	}
	return `${p.step}${accidental}/${p.octave}`;
}
