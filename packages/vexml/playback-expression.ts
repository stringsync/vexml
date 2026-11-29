/** Default mf loudness when no dynamic marking is in effect. */
export const DEFAULT_VELOCITY = 0.63;

/** Default natural gate ratio when no articulation or slur modifies note length. */
export const DEFAULT_GATE = 0.9;

/** Shared expression for an unmarked note with no active dynamics, bends, or techniques. */
export const DEFAULT_NOTE_EXPRESSION: NoteExpression = Object.freeze({
	velocity: DEFAULT_VELOCITY,
	gate: DEFAULT_GATE,
	onsetDelayMs: 0,
	attack: 'normal',
	pitchCurve: Object.freeze([]),
	pitchStepped: false,
	vibrato: null,
	letRing: false,
	techniques: Object.freeze([]),
});

/** Whether `expression` equals the shared unmarked default (used to keep snapshots compact). */
export function isDefaultExpression(expression: NoteExpression): boolean {
	return (
		expression === DEFAULT_NOTE_EXPRESSION ||
		(expression.velocity === DEFAULT_VELOCITY &&
			expression.gate === DEFAULT_GATE &&
			expression.onsetDelayMs === 0 &&
			expression.attack === 'normal' &&
			expression.pitchCurve.length === 0 &&
			!expression.pitchStepped &&
			expression.vibrato === null &&
			!expression.letRing &&
			expression.techniques.length === 0)
	);
}

/**
 * A single waypoint along a note's continuous pitch trajectory, expressed as a
 * fraction of the note's sounding span (`offset`: 0 = onset, 1 = end) and a
 * semitone offset from the note's base pitch (`semitones`: +2 = whole-step
 * bend up, -2 = whole-step dip or slide down).
 */
export interface PitchPoint {
	/** Fraction of the note's sounding duration, in [0, 1]. */
	readonly offset: number;
	/** Pitch offset in semitones relative to the note's base pitch. */
	readonly semitones: number;
}

/**
 * Periodic pitch modulation (vibrato) applied to a sounding note.
 */
export interface VibratoSpec {
	/** Peak pitch excursion in semitones (e.g. 0.25 for standard, 0.45 for wide). */
	readonly depthSemitones: number;
	/** Oscillation rate in Hz. */
	readonly rateHz: number;
	/** Fraction of the note's duration before vibrato fades in, in [0, 1]. */
	readonly delay: number;
}

/**
 * How a note's onset is articulated, so a synth can skip pick transients or
 * select legato, ghost, or muted samples.
 */
export type AttackStyle =
	| 'normal'
	| 'legato'
	| 'hammer-on'
	| 'pull-off'
	| 'tap'
	| 'ghost'
	| 'muted';

/**
 * Named musical technique tags active on a note, for sample-based synths with
 * dedicated patches or keyswitches.
 */
export type PlaybackTechnique =
	| 'staccato'
	| 'staccatissimo'
	| 'tenuto'
	| 'accent'
	| 'strong-accent'
	| 'soft-accent'
	| 'detached-legato'
	| 'spiccato'
	| 'slur'
	| 'bend'
	| 'pre-bend'
	| 'bend-release'
	| 'whammy-dip'
	| 'whammy-scoop'
	| 'slide'
	| 'glissando'
	| 'scoop'
	| 'plop'
	| 'doit'
	| 'falloff'
	| 'hammer-on'
	| 'pull-off'
	| 'tap'
	| 'vibrato'
	| 'palm-mute'
	| 'dead-note'
	| 'ghost-note'
	| 'harmonic-natural'
	| 'harmonic-artificial'
	| 'let-ring'
	| 'pizzicato'
	| 'stopped'
	| 'arpeggio'
	| 'fermata'
	| 'breath-mark'
	| 'caesura';

/**
 * Synth-agnostic performance instructions for one sounding note.
 *
 * Consumers (Web Audio samplers, MIDI exporters, SoundFont synths) can apply
 * the numeric fields directly (`velocity`, `gate`, `onsetDelayMs`, `pitchCurve`,
 * `vibrato`, `letRing`) and optionally inspect `attack` and `techniques` for
 * dedicated sample patches or keyswitches.
 */
export interface NoteExpression {
	/** Normalized strike loudness in [0, 1] (mf ≈ 0.63). */
	readonly velocity: number;
	/**
	 * Fraction of the note's written span that it sounds before releasing:
	 * < 1 shortens (staccato ≈ 0.5, palm-mute ≈ 0.45, dead-note ≈ 0.15),
	 * 1.0 = full length (tenuto / slur), > 1 = extended (fermata).
	 */
	readonly gate: number;
	/** Milliseconds to delay this note's onset from its step start (e.g. arpeggio roll). */
	readonly onsetDelayMs: number;
	/** How the note's onset is articulated. */
	readonly attack: AttackStyle;
	/**
	 * Continuous pitch trajectory relative to the note's base pitch, in semitones.
	 * Empty when pitch stays flat; populated for bends, slides, glissandos,
	 * scoops, plops, doits, and falloffs.
	 */
	readonly pitchCurve: readonly PitchPoint[];
	/**
	 * True when `pitchCurve` steps through discrete semitones (MusicXML `<glissando>`)
	 * rather than gliding continuously (bends, `<slide>`, scoops/falls).
	 */
	readonly pitchStepped: boolean;
	/** Periodic pitch vibrato when active, or null. */
	readonly vibrato: VibratoSpec | null;
	/** Whether the note rings past its nominal release (let-ring). */
	readonly letRing: boolean;
	/** Active technique tags, in stable order. */
	readonly techniques: readonly PlaybackTechnique[];
}

export type PedalKind = 'damper' | 'soft' | 'sostenuto';

/**
 * A sustain (damper), soft, or sostenuto pedal state change on a part's
 * playback timeline, unrolled across repeats and voltas.
 */
export interface PedalEvent {
	readonly partId: string;
	readonly timeMs: number;
	readonly beat: number;
	readonly pedal: PedalKind;
	/** Depressed depth in [0, 1]: 0 = released, 1 = fully down, 0..1 = half-pedaling. */
	readonly depth: number;
}
