/*
 * `@stringsync/vexml/playback`: shared voice/pedal scheduler and MIDI pitch/vibrato
 * math for playing rendered scores. Kept apart from the main entry so notation-only
 * bundles stay tree-shaken and playback-only callers pull in no parser, layout, or vexflow.
 */
export type { Resource } from 'core/disposable';
export {
	DEFAULT_BEND_RANGE,
	evalPitchCurve,
	evalVibrato,
	MAX_BEND_RANGE,
	MELODIC_CHANNELS,
	PEDAL_CC,
	PITCH_WHEEL_CENTER,
	parsePitchToMidi,
	semitonesToPitchBend14,
	semitonesToPitchWheel14,
} from './midi-math';
export {
	type AttackStyle,
	DEFAULT_NOTE_EXPRESSION,
	type NoteExpression,
	type PedalEvent,
	type PedalKind,
	type PitchPoint,
	type PlaybackTechnique,
	type VibratoSpec,
} from './playback-expression';
export {
	type AttackTiming,
	GRACE_DURATION_MS,
	MIN_AFTER_DELAY_MS,
	MIN_GATE_MS,
	PEDAL_BOUNDARY_EPS_MS,
	type PlayableNote,
	type PlaybackTarget,
	type PlaybackTargetSource,
	type PlaybackTimer,
	SOFT_PEDAL_ATTENUATION,
	type VoiceExpression,
	VoiceScheduler,
	type VoiceSchedulerOptions,
} from './voice-scheduler';
