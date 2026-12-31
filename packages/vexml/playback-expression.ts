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
	ornament: null,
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
			expression.techniques.length === 0 &&
			(expression.ornament ?? null) === null)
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
	| 'tremolo'
	| 'trill'
	| 'mordent'
	| 'turn'
	| 'fermata'
	| 'breath-mark'
	| 'caesura';

/** Realized ornament family attached to a note's playback expression. */
export type OrnamentPlaybackKind =
	| 'tremolo'
	| 'trill'
	| 'mordent'
	| 'inverted-mordent'
	| 'turn'
	| 'inverted-turn'
	| 'delayed-turn'
	| 'delayed-inverted-turn';

/**
 * Synth-agnostic ornament expansion parameters resolved from MusicXML `<ornaments>`,
 * the active key signature, carried measure accidentals, and qualifying `<accidental-mark>`s.
 * Consumed by `VoiceScheduler` and `readTimeline()` via `expandOrnament()`.
 */
export interface OrnamentPlayback {
	readonly kind: OrnamentPlaybackKind;
	/**
	 * Exact subdivision count across the note's span for measured tremolos (and trills
	 * carrying an explicit `beats` attribute), or null for rate-driven ornaments.
	 */
	readonly count: number | null;
	/**
	 * Target score-time duration in ms per ornamental sub-note for rate-driven ornaments
	 * (unmeasured tremolos, trills, mordents, turns), or null when `count` governs.
	 */
	readonly stepMs: number | null;
	/** Upper auxiliary pitch as a vexflow key ("D/4", "F#/4"), or null when unused. */
	readonly upperPitch: string | null;
	/** Lower auxiliary pitch as a vexflow key ("B/3", "Bb/3"), or null when unused. */
	readonly lowerPitch: string | null;
	/** Sounding partner pitch(es) for a two-note `<tremolo type="start|stop">`; empty otherwise. */
	readonly partnerPitches: readonly string[];
	/** Which side sounds on even slots (0, 2, 4...) for alternating ornaments. */
	readonly startOn: 'principal' | 'auxiliary';
	/**
	 * True on non-lead chord members of a two-note tremolo so they stay silent on the
	 * partner chord's slots while the lead note emits the partner chord once.
	 */
	readonly silentOnAlternate?: boolean;
	/** True for `<mordent long="yes"/>` / `<inverted-mordent long="yes"/>` (5 notes instead of 3). */
	readonly long?: boolean;
}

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
	 * 1.0 = full length (tenuto / slur / fermata). A fermata's hold is in the timeline, whose
	 * steps last longer under it, so a gate never adds it again.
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
	/** Resolved ornament expansion instructions when present, or null. */
	readonly ornament?: OrnamentPlayback | null;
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
