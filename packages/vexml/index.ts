/* Re-exported so a caller can name what sync()/follow()/observe*() hand back, and the
 * boxes every element reports, without depending on core directly. */
export type { Resource } from 'core/disposable';
export { Rect } from 'core/geometry';
export { Barline } from './barline';
export { BRAVURA_COMMON_RANGE, BRAVURA_REST_RANGE } from './bravura-url';
export { ChordDiagram } from './chord-diagram';
export { ChordNoteOrder } from './chord-note-order';
export type {
	Config,
	ConfigInput,
	CrossStaffBeaming,
	DocumentLayoutMode,
	FontConfig,
	FontFile,
	FontOverride,
	Gap,
	GapAppearance,
	GapDefaults,
	GapHatchPattern,
	GapHatchStyle,
	GapPlacement,
	GapPosition,
	GapStyle,
	Layout,
	LayoutInput,
	MeasureNumbering,
	PagedLayout,
	PanoramicLayout,
	PartStaffFilter,
	StaffFilter,
	StaffFilterTarget,
	StandardLayout,
	SystemOverflow,
} from './config';
export { CursorController } from './cursor-controller';
export type { CursorView } from './cursor-view';
export type { Bounded, HaloShape } from './decoration';
export { DefaultEditingBindings } from './default-editing-bindings';
export type {
	EditingBindings,
	EditingCommand,
	EditingKey,
} from './editing-bindings';
export type { EditingCaret } from './editing-caret';
export {
	type DragSelectionMode,
	EditingController,
	type EditingControllerDeps,
	type EditingControllerEvents,
	type EditingControllerOptions,
} from './editing-controller';
export type { EditingLayout } from './editing-layout';
export {
	type EditingNavigation,
	EditingNavigator,
	type EditingVerticalBoundary,
} from './editing-navigator';
export type {
	BarlineLocation,
	EditingBarline,
	EditingMarking,
	EditingSessionEvents,
	EditingStructuralTarget,
	EditingVoice,
} from './editing-session';
export {
	type EditingMove,
	EditingSession,
	type SelectionOptions,
	type SelectNotesOptions,
} from './editing-session';
export type { EditingPresentation, EditingView } from './editing-view';
export {
	Element,
	type Highlightable,
	isHighlightable,
	isPlayable,
	type Playable,
} from './element';
export type { ElementIndex } from './element-index';
export type {
	CursorChangeEvent,
	CursorEventMap,
	CursorGap,
	CursorVisibilityEvent,
	HoverEvent,
	MouseTargetEvent,
	PointerTargetEvent,
	ScoreEventMap,
	ScoreRenderEvent,
	ScoreResizeEvent,
	ScoreScrollEvent,
} from './events';
export { insertGaps } from './insert-gaps';
export type { Layer, LayerKind } from './layer';
export { LIVE_RENDER_CAPACITY } from './live-renders';
export type { Loupe, LoupeOptions } from './loupe';
export type {
	Marker,
	MarkerClip,
	MarkerOptions,
	MarkerRadius,
	MarkerRect,
} from './marker';
export {
	Marking,
	type MarkingCurve,
	type MarkingKind,
	type MarkingOptions,
	type MarkingPoint,
	type MarkingWedge,
} from './marking';
export { Measure } from './measure';
export { MeasureBox } from './measure-box';
export { Note } from './note';
export {
	type ExpandOrnamentOptions,
	expandOrnament,
	type OrnamentSubNote,
} from './ornament-playback';
export { Page } from './page';
export { Part } from './part';
export type { PitchInput } from './pitch-edit';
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
	type GapCursorMode,
	Playhead,
	type PlayheadGapMarkers,
	type PlayheadOptions,
} from './playhead';
export { type ReadTimelineConfig, readTimeline } from './read-timeline';
export { render, renderLive } from './render';
export { type GapInfo, type PaintRegionOptions, Score } from './score';
export { ScoreEditingLayout } from './score-editing-layout';
export {
	type ScoreSnapshot,
	SNAPSHOT_VERSION,
} from './score-snapshot';
export type { Scroller, ScrollerOptions } from './scroller';
export {
	SelectionOverlay,
	type SelectionOverlayOptions,
} from './selection-overlay';
export { type CursorTransition, Sequence, type Step } from './sequence';
export {
	SnapshotMismatchError,
	type SnapshotMismatchReason,
} from './snapshot-mismatch-error';
export { type KeyAccidental, Stave } from './stave';
export { System } from './system';
export { TabPosition } from './tab-position';
export type { TabPositionInput } from './tab-position-edit';
export {
	Timeline,
	type TimelineBar,
	type TimelineNote,
	type TimelineStep,
} from './timeline';
export type { Toggle } from './toggle';
export type {
	VerticalDrag,
	VerticalDragLabel,
	VerticalDragPreview,
} from './vertical-drag-target';
export { Voice } from './voice';
export {
	DEFAULT_VOICE_DIM_OPACITY,
	type VoiceFocus,
	type VoiceFocusTarget,
} from './voice-filter';
