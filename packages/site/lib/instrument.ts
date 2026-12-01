import type {
	AttackStyle,
	PedalKind,
	PitchPoint,
	PlaybackTechnique,
	VibratoSpec,
} from '@stringsync/vexml';
import type { Resource } from 'core/disposable';

/* Expressive MIDI parameters for a single note strike. */
export interface VoiceExpression {
	readonly velocity?: number;
	readonly durationMs?: number;
	readonly attack?: AttackStyle;
	readonly pitchCurve?: readonly PitchPoint[];
	readonly pitchStepped?: boolean;
	readonly vibrato?: VibratoSpec | null;
	readonly letRing?: boolean;
	readonly techniques?: readonly PlaybackTechnique[];
}

export interface PlayOptions {
	readonly part?: string;
	readonly expression?: VoiceExpression;
}

// A pitched instrument the player drives. Pitches are vexflow keys ("C#/4", "Bb/3").
export interface Instrument extends Resource {
	// Strike a pitch now and return the voice sounding it, which the caller disposes to release
	// that voice. Each call is a fresh attack, so re-struck pitches (and unisons) each get their
	// own voice: the caller keys the returned voice by the Note it came from.
	play(pitch: string, opts?: PlayOptions): Resource;
	// One-shot preview: sound a pitch for a fixed duration (e.g. grace notes or note preview).
	pluck(pitch: string, durationMs: number, opts?: PlayOptions): void;
	// Update a part's pedal controller (damper CC64, sostenuto CC66, soft CC67).
	setPedal(part: string, pedal: PedalKind, depth: number): void;
	// Switch the active General MIDI instrument by its picker value.
	setInstrument(name: string): void;
	// Release every sounding voice and reset pedal/pitch state at once (e.g. on pause).
	stopAll(): void;
	// Resolves once a note struck now would sound at once: soundbank loaded, audio running, and
	// the output actually playing. Repeated calls share one load. Call it inside a user gesture
	// too, since that call is what lets a suspended context start.
	load(): Promise<void>;
	isLoaded(): boolean;
	setMuted(muted: boolean): void;
}
