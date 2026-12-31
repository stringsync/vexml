import type {
	Measure as MMeasure,
	Note as MNote,
	Part as MPart,
} from '@stringsync/mdom';
import { noteMidi, resolvePitchContour } from './bend-curve';
import {
	ornamentTechniqueOf,
	resolveMeasureOrnaments,
} from './ornament-resolver';
import { type MeasurePedalMark, PartDirections } from './part-directions';
import {
	type AttackStyle,
	DEFAULT_GATE,
	DEFAULT_NOTE_EXPRESSION,
	DEFAULT_VELOCITY,
	isDefaultExpression,
	type NoteExpression,
	type OrnamentPlayback,
	type PlaybackTechnique,
	type VibratoSpec,
} from './playback-expression';

const ARPEGGIO_STEP_MS = 25;
const BEAT_EPSILON = 1e-6;
const STANDARD_VIBRATO: VibratoSpec = Object.freeze({
	depthSemitones: 0.25,
	rateHz: 5.5,
	delay: 0.15,
});
const WIDE_VIBRATO: VibratoSpec = Object.freeze({
	depthSemitones: 0.45,
	rateHz: 5.5,
	delay: 0.15,
});

export type { MeasurePedalMark } from './part-directions';

/**
 * Resolves MusicXML notation across a score's parts into synth-agnostic
 * {@link NoteExpression} instructions per note and {@link MeasurePedalMark}s
 * per measure.
 *
 * One pass per part tracks carried state (dynamics, hairpins, slurs, vibrato
 * spans, palm-mute/let-ring/pizzicato spans, tied bends, arpeggio rolls) so
 * rendered scores, cached snapshots, and headless `readTimeline` calls all
 * report identical playback instructions.
 */
export class ExpressionResolver {
	private readonly expressions = new Map<MNote, NoteExpression>();
	private readonly pedalsByMeasure = new Map<number, MeasurePedalMark[]>();

	constructor(parts: readonly MPart[]) {
		for (const part of parts) {
			this.resolvePart(part);
		}
	}

	/** Playback expression for `note`, or the shared unmarked default if absent. */
	of(note: MNote): NoteExpression {
		return this.expressions.get(note) ?? DEFAULT_NOTE_EXPRESSION;
	}

	/** Pedal state changes occurring in document measure `measureIndex`, in beat order. */
	pedalsOf(measureIndex: number): readonly MeasurePedalMark[] {
		return this.pedalsByMeasure.get(measureIndex) ?? [];
	}

	/**
	 * Single-note fallback when a caller inspects an isolated `MNoteFacts`
	 * without a whole-part `ExpressionResolver` (e.g. unit tests).
	 */
	static ofNote(note: MNote, chord: readonly MNote[]): NoteExpression {
		const part = note.parent?.parent;
		if (part && 'measures' in part) {
			return new ExpressionResolver([part as MPart]).of(note);
		}
		return resolveSingleNote(note, chord, {
			baseVelocity: DEFAULT_VELOCITY,
			inSlur: false,
			startsSlur: false,
			slurArrival: false,
			inVibrato: null,
			inPalmMute: false,
			inLetRing: false,
			inPizzicato: false,
			incomingBend: 0,
			arpeggioDelayMs: 0,
			hasArpeggio: note.arpeggiate !== null,
			hasNotations: note.child('notations') !== null,
			ornament: null,
		}).expression;
	}

	private resolvePart(part: MPart): void {
		const directions = new PartDirections(part);
		for (const pedal of directions.pedals) {
			const list = this.pedalsByMeasure.get(pedal.measureIndex) ?? [];
			list.push(pedal);
			this.pedalsByMeasure.set(pedal.measureIndex, list);
		}

		const activeSlurs = new Map<string, Set<string>>();
		const activeVibratos = new Map<string, Map<string, VibratoSpec>>();
		const activeTrillWavyLines = new Map<string, Set<string>>();
		const activeTrills = new Map<string, OrnamentPlayback>();
		const tiedBendByPitch = new Map<string, number>();

		for (const measure of part.measures) {
			const chords = groupChords(measure);
			const posOf = (note: MNote) => directions.posOf(note);
			const arpDelays = arpeggioDelays(chords, posOf);
			const measureOrnaments = resolveMeasureOrnaments(measure, chords, posOf);
			for (const chord of chords) {
				const hasArpeggio = chord.some((n) => n.arpeggiate !== null);

				for (const note of chord) {
					if (note.isRest || note.isCue) {
						continue;
					}
					const staff = note.staff;
					const voiceKey = `${staff}:${note.voice}`;
					const pos = directions.posOf(note);
					const hasNotations = note.child('notations') !== null;

					// Slur tracking: the opening note keeps normal attack with connected gate;
					// later notes up to the stop are legato arrivals.
					const slurs = activeSlurs.get(voiceKey) ?? new Set<string>();
					const wasInSlur = slurs.size > 0;
					let startsSlur = false;
					let stopsSlur = false;
					if (hasNotations) {
						const noteSlurs = note.slurs;
						for (const slur of noteSlurs) {
							if (slur.slurType === 'stop') {
								slurs.delete(slur.number);
								stopsSlur = true;
							}
						}
						for (const slur of noteSlurs) {
							if (slur.slurType === 'start') {
								slurs.add(slur.number);
								startsSlur = true;
							}
						}
					}
					if (slurs.size > 0 || wasInSlur) {
						activeSlurs.set(voiceKey, slurs);
					}

					// Standalone <wavy-line> (not paired with <trill-mark> or continuing a trill's
					// extension line) marks vibrato.
					const vibMap = activeVibratos.get(voiceKey);
					let vibratoOnNote: VibratoSpec | null = null;
					let trillStoppedOnNote = false;
					if (hasNotations) {
						const wavyLines = note.wavyLines;
						if (wavyLines.length > 0) {
							const hasTrillMark = note.ornaments.some(
								(o) => o.ornamentType === 'trill-mark',
							);
							const trillWavies =
								activeTrillWavyLines.get(voiceKey) ?? new Set<string>();
							const vibratoWavies = [];
							for (const wavy of wavyLines) {
								if (hasTrillMark) {
									if (
										wavy.wavyLineType === 'start' ||
										wavy.wavyLineType === 'continue'
									) {
										trillWavies.add(wavy.number);
									} else if (wavy.wavyLineType === 'stop') {
										trillWavies.delete(wavy.number);
										if (trillWavies.size === 0) {
											trillStoppedOnNote = true;
										}
									}
									continue;
								}
								if (trillWavies.has(wavy.number)) {
									if (wavy.wavyLineType === 'stop') {
										trillWavies.delete(wavy.number);
										if (trillWavies.size === 0) {
											trillStoppedOnNote = true;
										}
									}
									continue;
								}
								vibratoWavies.push(wavy);
							}
							if (trillWavies.size > 0) {
								activeTrillWavyLines.set(voiceKey, trillWavies);
							} else {
								activeTrillWavyLines.delete(voiceKey);
							}
							if (vibratoWavies.length > 0) {
								const map = vibMap ?? new Map<string, VibratoSpec>();
								for (const wavy of vibratoWavies) {
									const spec = vibratoSpecOf(wavy.getAttribute('smufl'));
									if (
										wavy.wavyLineType === 'start' ||
										wavy.wavyLineType === 'continue'
									) {
										map.set(wavy.number, spec);
										vibratoOnNote = spec;
									} else if (wavy.wavyLineType === 'stop') {
										vibratoOnNote = map.get(wavy.number) ?? spec;
										map.delete(wavy.number);
									}
								}
								activeVibratos.set(voiceKey, map);
							}
						}
					}
					if (!vibratoOnNote && vibMap && vibMap.size > 0) {
						vibratoOnNote = vibMap.values().next().value ?? null;
					}

					const hasTieChild = note.child('tie') !== null;
					const ties = hasNotations ? note.ties : [];
					const isTieStop =
						(hasTieChild && note.playbackTies.includes('stop')) ||
						ties.some((t) => t.tieType === 'stop');
					const isTieStart =
						(hasTieChild && note.playbackTies.includes('start')) ||
						ties.some((t) => t.tieType === 'start');
					let tieKey: string | null = null;
					let incomingBend = 0;
					if (isTieStop || isTieStart) {
						const midi = noteMidi(note);
						if (midi !== null) {
							tieKey = `${voiceKey}:${Math.round(midi * 100)}`;
							if (isTieStop) {
								incomingBend = tiedBendByPitch.get(tieKey) ?? 0;
							}
						}
					}

					let ornament = measureOrnaments.get(note) ?? null;
					if (ornament === null && isTieStop && tieKey !== null) {
						ornament = activeTrills.get(tieKey) ?? null;
					}

					const { expression, endSemitones } = resolveSingleNote(note, chord, {
						baseVelocity: directions.velocityAt(note, pos, staff),
						inSlur: slurs.size > 0,
						startsSlur,
						slurArrival: wasInSlur || stopsSlur,
						inVibrato: vibratoOnNote,
						inPalmMute: directions.isPalmMutedAt(pos, staff),
						inLetRing: directions.isLetRingAt(pos, staff),
						inPizzicato: directions.isPizzicatoAt(pos, staff),
						incomingBend,
						arpeggioDelayMs: arpDelays.get(note) ?? 0,
						hasArpeggio,
						hasNotations,
						ornament,
					});

					if (expression !== DEFAULT_NOTE_EXPRESSION) {
						this.expressions.set(note, expression);
					}

					if (tieKey !== null) {
						if (isTieStart && endSemitones !== 0) {
							tiedBendByPitch.set(tieKey, endSemitones);
						} else if (!isTieStart) {
							tiedBendByPitch.delete(tieKey);
						}
						if (
							isTieStart &&
							ornament?.kind === 'trill' &&
							!trillStoppedOnNote
						) {
							activeTrills.set(tieKey, ornament);
						} else {
							activeTrills.delete(tieKey);
						}
					}
				}
			}
		}
	}
}

interface SingleNoteContext {
	readonly baseVelocity: number;
	readonly inSlur: boolean;
	readonly startsSlur: boolean;
	readonly slurArrival: boolean;
	readonly inVibrato: VibratoSpec | null;
	readonly inPalmMute: boolean;
	readonly inLetRing: boolean;
	readonly inPizzicato: boolean;
	readonly incomingBend: number;
	readonly arpeggioDelayMs: number;
	readonly hasArpeggio: boolean;
	readonly hasNotations: boolean;
	readonly ornament: OrnamentPlayback | null;
}

function resolveSingleNote(
	note: MNote,
	_chord: readonly MNote[],
	ctx: SingleNoteContext,
): { expression: NoteExpression; endSemitones: number } {
	let velocity = ctx.baseVelocity;
	let gate = DEFAULT_GATE;
	let attack: AttackStyle = 'normal';
	let letRing = ctx.inLetRing || (ctx.hasNotations && note.isLetRing);
	const techniques: PlaybackTechnique[] = [];
	const addTechnique = (tech: PlaybackTechnique) => {
		if (!techniques.includes(tech)) {
			techniques.push(tech);
		}
	};

	const underSlur = ctx.inSlur || ctx.startsSlur || ctx.slurArrival;
	if (underSlur) {
		addTechnique('slur');
	}
	if (ctx.inSlur || ctx.startsSlur) {
		gate = Math.max(gate, 1.0);
	}
	if (ctx.slurArrival) {
		attack = 'legato';
		velocity *= 0.92;
	}

	if (ctx.hasNotations) {
		const hasHammerStart = note.hammerOns.some(
			(h) => h.hammerOnType === 'start',
		);
		const hasHammerStop = note.hammerOns.some((h) => h.hammerOnType === 'stop');
		const hasPullStart = note.pullOffs.some((p) => p.pullOffType === 'start');
		const hasPullStop = note.pullOffs.some((p) => p.pullOffType === 'stop');

		if (hasHammerStart || hasPullStart) {
			gate = Math.max(gate, 1.0);
		}
		if (hasHammerStop) {
			attack = 'hammer-on';
			velocity = ctx.baseVelocity * 0.78;
			addTechnique('hammer-on');
		} else if (hasPullStop) {
			attack = 'pull-off';
			velocity = ctx.baseVelocity * 0.75;
			addTechnique('pull-off');
		}
		const technicals = note.technicals;
		if (
			note.tap !== null ||
			technicals.some((t) => t.technicalType === 'tap')
		) {
			attack = 'tap';
			velocity = ctx.baseVelocity * 0.88;
			addTechnique('tap');
		}

		const articulations = note.articulations;
		const hasStaccato = articulations.includes('staccato');
		const hasTenuto = articulations.includes('tenuto');

		if (articulations.includes('staccatissimo')) {
			gate = Math.min(gate, 0.25);
			addTechnique('staccatissimo');
		} else if (articulations.includes('spiccato')) {
			gate = Math.min(gate, 0.35);
			addTechnique('spiccato');
		} else if (hasStaccato && (hasTenuto || underSlur)) {
			gate = Math.min(gate, 0.75);
			addTechnique('staccato');
			if (hasTenuto) {
				addTechnique('tenuto');
			}
		} else if (hasStaccato) {
			gate = Math.min(gate, 0.5);
			addTechnique('staccato');
		} else if (articulations.includes('detached-legato')) {
			gate = Math.min(gate, 0.75);
			addTechnique('detached-legato');
		} else if (hasTenuto) {
			gate = Math.max(gate, 1.0);
			velocity *= 1.05;
			addTechnique('tenuto');
		}

		if (articulations.includes('strong-accent')) {
			velocity *= 1.4;
			gate = Math.min(gate, 0.75);
			addTechnique('strong-accent');
		} else if (articulations.includes('accent')) {
			velocity *= 1.25;
			addTechnique('accent');
		} else if (articulations.includes('soft-accent')) {
			velocity *= 1.12;
			addTechnique('soft-accent');
		}

		if (articulations.includes('breath-mark')) {
			gate = Math.min(gate, 0.75);
			addTechnique('breath-mark');
		}
		if (articulations.includes('caesura')) {
			gate = Math.min(gate, 0.65);
			addTechnique('caesura');
		}

		if (technicals.some((t) => t.technicalType === 'stopped')) {
			gate = Math.min(gate, 0.5);
			velocity *= 0.8;
			addTechnique('stopped');
		}

		const harmonic = note.harmonic;
		if (harmonic) {
			addTechnique(
				harmonic.kind === 'artificial'
					? 'harmonic-artificial'
					: 'harmonic-natural',
			);
		}
	}

	const isPalmMuted =
		ctx.inPalmMute ||
		(ctx.hasNotations && note.isPalmMuted) ||
		(note.child('play') !== null && note.play?.mute === 'palm');
	if (isPalmMuted) {
		gate = Math.min(gate, 0.45);
		velocity *= 0.85;
		addTechnique('palm-mute');
	}

	if (letRing) {
		gate = Math.max(gate, 1.0);
		addTechnique('let-ring');
	}

	const rawPizz = note.getAttribute('pizzicato');
	const isPizz = rawPizz === 'yes' || (rawPizz === null && ctx.inPizzicato);
	if (isPizz) {
		gate = Math.min(gate, 0.4);
		addTechnique('pizzicato');
	}

	const head = note.child('notehead') !== null ? note.notehead : null;
	if (head?.value === 'x') {
		attack = 'muted';
		gate = Math.min(gate, 0.15);
		velocity *= 0.65;
		letRing = false;
		addTechnique('dead-note');
	} else if (head?.parentheses) {
		attack = 'ghost';
		velocity *= 0.45;
		addTechnique('ghost-note');
	}

	if (ctx.hasNotations && note.fermata !== null) {
		// The timeline holds the beat (see fermataHolds), so an unshortened note only has to
		// sound through all of it.
		if (gate >= DEFAULT_GATE) {
			gate = 1.0;
		}
		addTechnique('fermata');
	}

	if (ctx.hasArpeggio) {
		addTechnique('arpeggio');
	}

	const contour =
		ctx.hasNotations || ctx.incomingBend !== 0
			? resolvePitchContour(note, ctx.incomingBend)
			: EMPTY_CONTOUR;
	for (const tech of contour.techniques) {
		addTechnique(tech);
	}

	const vibrato = ctx.inVibrato;
	if (vibrato) {
		addTechnique('vibrato');
	}

	if (ctx.ornament) {
		addTechnique(ornamentTechniqueOf(ctx.ornament.kind));
	}

	const expression: NoteExpression = {
		velocity: round3(Math.min(1.0, Math.max(0.05, velocity))),
		gate: round3(Math.max(0.05, gate)),
		onsetDelayMs: ctx.arpeggioDelayMs,
		attack,
		pitchCurve: contour.pitchCurve,
		pitchStepped: contour.pitchStepped,
		vibrato,
		letRing,
		techniques,
		ornament: ctx.ornament,
	};

	return {
		expression: isDefaultExpression(expression)
			? DEFAULT_NOTE_EXPRESSION
			: expression,
		endSemitones: contour.endSemitones,
	};
}

const EMPTY_CONTOUR = Object.freeze({
	pitchCurve: Object.freeze([]),
	pitchStepped: false,
	endSemitones: 0,
	techniques: Object.freeze([]),
});

function groupChords(measure: MMeasure): MNote[][] {
	const chords: MNote[][] = [];
	let current: MNote[] = [];
	for (const note of measure.notes) {
		if (note.isChordMember && current.length > 0) {
			current.push(note);
		} else {
			current = [note];
			chords.push(current);
		}
	}
	return chords;
}

function arpeggioDelays(
	chords: readonly MNote[][],
	beatOf: (note: MNote) => number,
): Map<MNote, number> {
	const delays = new Map<MNote, number>();
	for (const { members, down } of arpeggioRolls(chords, beatOf)) {
		const pitched = members
			.flatMap((note) => {
				const midi = note.isCue ? null : noteMidi(note);
				return midi === null ? [] : [{ note, midi }];
			})
			.sort((a, b) => (down ? b.midi - a.midi : a.midi - b.midi));
		let rank = -1;
		let previous: number | null = null;
		for (const { note, midi } of pitched) {
			// Two staves can write one pitch: it is one key, struck once.
			if (midi !== previous) {
				rank++;
			}
			previous = midi;
			delays.set(note, rank * ARPEGGIO_STEP_MS);
		}
	}
	return delays;
}

interface ArpeggioRoll {
	readonly members: readonly MNote[];
	readonly down: boolean;
}

/*
 * The notes each arpeggio of a measure rolls through. Per MusicXML 4.0 the marks on one beat of
 * a part are one arpeggio, whichever voice or staff they are written on, unless their `number`
 * tells them apart or `unbroken="no"` keeps a chord to itself. Marks heading opposite ways are
 * two rolls, and one with no direction follows the others. A chord marked on some of its notes
 * rolls whole: exporters often mark only the first.
 */
function arpeggioRolls(
	chords: readonly MNote[][],
	beatOf: (note: MNote) => number,
): ArpeggioRoll[] {
	type Mark = { notes: MNote[]; direction: 'up' | 'down' | null };
	const marksByRoll = new Map<string, Mark[]>();
	for (const [i, chord] of chords.entries()) {
		const byNumber = new Map<number, Mark>();
		const unmarked: MNote[] = [];
		let alone = false;
		for (const note of chord) {
			const arpeggiate = note.arpeggiate;
			if (!arpeggiate) {
				unmarked.push(note);
				continue;
			}
			const number = arpeggiate.number ?? 1;
			const mark = byNumber.get(number) ?? { notes: [], direction: null };
			mark.notes.push(note);
			mark.direction ??= arpeggiate.direction;
			byNumber.set(number, mark);
			alone ||=
				note
					.child('notations')
					?.child('arpeggiate')
					?.getAttribute('unbroken') === 'no';
		}
		const lead = chord[0];
		if (!lead || byNumber.size === 0) {
			continue;
		}
		byNumber
			.values()
			.next()
			.value?.notes.push(...unmarked);
		const place =
			alone || lead.isGrace
				? `chord ${i}`
				: `beat ${Math.round(beatOf(lead) / BEAT_EPSILON)}`;
		for (const [number, mark] of byNumber) {
			const key = `${place}:${number}`;
			marksByRoll.set(key, [...(marksByRoll.get(key) ?? []), mark]);
		}
	}
	return [...marksByRoll.values()].flatMap((marks) => {
		const isDown = (mark: Mark) => mark.direction === 'down';
		const up = marks.filter((mark) => mark.direction === 'up');
		const down = marks.filter(isDown);
		const rolls =
			up.length > 0 && down.length > 0
				? [marks.filter((mark) => !isDown(mark)), down]
				: [marks];
		return rolls.map((roll) => ({
			members: roll.flatMap((mark) => mark.notes),
			down: roll.some(isDown),
		}));
	});
}

function vibratoSpecOf(smufl: string | null): VibratoSpec {
	return smufl && /wide/i.test(smufl) ? WIDE_VIBRATO : STANDARD_VIBRATO;
}

function round3(value: number): number {
	return Math.round(value * 1000) / 1000;
}
