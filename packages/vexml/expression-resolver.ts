import type {
	Measure as MMeasure,
	Note as MNote,
	Part as MPart,
} from '@stringsync/mdom';
import { noteMidi, resolvePitchContour } from './bend-curve';
import { type MeasurePedalMark, PartDirections } from './direction-expression';
import {
	type AttackStyle,
	DEFAULT_GATE,
	DEFAULT_NOTE_EXPRESSION,
	DEFAULT_VELOCITY,
	isDefaultExpression,
	type NoteExpression,
	type PlaybackTechnique,
	type VibratoSpec,
} from './playback-expression';

const FERMATA_GATES: Readonly<Record<string, number>> = {
	angled: 1.35,
	normal: 1.75,
	square: 2.25,
	'double-angled': 1.25,
	'double-square': 2.5,
};

const ARPEGGIO_STEP_MS = 25;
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

export type { MeasurePedalMark } from './direction-expression';

/**
 * Resolves MusicXML notation across a score's parts into synth-agnostic
 * {@link NoteExpression} instructions per note and {@link MeasurePedalMark}s
 * per measure.
 *
 * One pass per part tracks carried state (dynamics, hairpins, slurs, vibrato
 * spans, palm-mute/let-ring/pizzicato spans, tied bends, arpeggio chords) so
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
		const tiedBendByPitch = new Map<string, number>();

		for (const measure of part.measures) {
			for (const chord of groupChords(measure)) {
				const arpDelays = computeArpeggioDelays(chord);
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

					// Standalone <wavy-line> (not paired with <trill-mark>) marks vibrato.
					const vibMap = activeVibratos.get(voiceKey);
					let vibratoOnNote: VibratoSpec | null = null;
					if (hasNotations) {
						const wavyLines = note.wavyLines;
						if (
							wavyLines.length > 0 &&
							!note.ornaments.some((o) => o.ornamentType === 'trill-mark')
						) {
							const map = vibMap ?? new Map<string, VibratoSpec>();
							for (const wavy of wavyLines) {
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
		const shape = note.fermataShape ?? 'normal';
		gate *= FERMATA_GATES[shape] ?? 1.75;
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

function computeArpeggioDelays(chord: readonly MNote[]): Map<MNote, number> {
	const delays = new Map<MNote, number>();
	const arp = chord.find((n) => n.arpeggiate !== null)?.arpeggiate;
	if (!arp || chord.length < 2) {
		return delays;
	}
	const pitched = chord
		.map((note) => ({ note, midi: noteMidi(note) }))
		.filter(
			(entry): entry is { note: MNote; midi: number } => entry.midi !== null,
		);
	if (pitched.length < 2) {
		return delays;
	}
	const down = arp.direction === 'down';
	pitched.sort((a, b) => (down ? b.midi - a.midi : a.midi - b.midi));
	for (const [rank, entry] of pitched.entries()) {
		delays.set(entry.note, rank * ARPEGGIO_STEP_MS);
	}
	return delays;
}

function vibratoSpecOf(smufl: string | null): VibratoSpec {
	return smufl && /wide/i.test(smufl) ? WIDE_VIBRATO : STANDARD_VIBRATO;
}

function round3(value: number): number {
	return Math.round(value * 1000) / 1000;
}
