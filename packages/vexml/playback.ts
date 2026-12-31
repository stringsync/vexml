/*
 * `@stringsync/vexml/playback`: shared voice/pedal scheduler and MIDI pitch/vibrato
 * math for playing rendered scores. Kept apart from the main entry so notation-only
 * bundles stay tree-shaken and playback-only callers pull in no parser, layout, or vexflow.
 */
export type { Resource } from 'core/disposable';
export {
	combinePitchCurves,
	DEFAULT_BEND_RANGE,
	DEFAULT_PITCH_SAMPLE_STEP_MS,
	evalPitchCurve,
	evalVibrato,
	hasPitchModulation,
	MAX_BEND_RANGE,
	MELODIC_CHANNELS,
	PEDAL_CC,
	PITCH_WHEEL_CENTER,
	type PitchCurveSegment,
	type PitchModulationInput,
	type PitchSample,
	parsePitchToMidi,
	type RequiredBendRangeOptions,
	requiredBendRange,
	type SamplePitchCurveOptions,
	samplePitchCurve,
	semitonesToPitchBend14,
	semitonesToPitchWheel14,
} from './midi-math';
export {
	type ExpandOrnamentOptions,
	expandOrnament,
	MIN_ORNAMENT_STEP_MS,
	MORDENT_STEP_MS,
	type OrnamentSubNote,
	TRILL_STEP_MS,
	TURN_STEP_MS,
	UNMEASURED_TREMOLO_STEP_MS,
} from './ornament-playback';
export {
	type AttackStyle,
	DEFAULT_GATE,
	DEFAULT_NOTE_EXPRESSION,
	DEFAULT_VELOCITY,
	isDefaultExpression,
	type NoteExpression,
	type OrnamentPlayback,
	type OrnamentPlaybackKind,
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
	type PlaybackVoice,
	SOFT_PEDAL_ATTENUATION,
	type SustainTiming,
	type VoiceExpression,
	VoiceScheduler,
	type VoiceSchedulerOptions,
} from './voice-scheduler';
