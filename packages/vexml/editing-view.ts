import type { Rect } from 'core/geometry';
import type { Barline } from './barline';
import type { Marking } from './marking';
import type { Measure } from './measure';
import type { Note } from './note';
import type { VerticalDragPreview } from './vertical-drag-target';

export interface EditingPresentation {
	/** Active drag rectangle in score coordinates; selection is a preview until release. */
	readonly marquee?: Rect;
	/** Engraved glyph and snapped position while a note or rest is dragged. */
	readonly verticalDrag?: VerticalDragPreview;
	/** Note or rest currently held on pointerdown for a potential vertical drag; cleared on release, cancel, or when range selection takes over. */
	readonly grabbed?: Note | null;
	readonly selected: readonly Note[];
	readonly focus: Note | null;
	/** Zero-width step-entry caret on its target staff, in score coordinates. */
	readonly caret: Rect | null;
	/** Selected per-part measures, in part order; empty unless a measure range is selected. */
	readonly measures: readonly Measure[];
	/** The selected barline to highlight; null when none is selected or the selected edge is not drawn. */
	readonly barline: Barline | null;
	/** The measure a range last moved to, or the selected barline. */
	readonly structuralFocus: Measure | Barline | null;
	/** Selected marking(s) to highlight (more than one when a slur wraps across a system break). */
	readonly markings: readonly Marking[];
	/** Primary focused marking; null when none is selected or it is not drawn. */
	readonly marking: Marking | null;
	/** The caret, focus glyph, its measure box if it has no indexed glyph, the structural focus, or the marking. */
	readonly position: Rect | null;
}

/** Independent from playback's view and decoration color channels. */
export interface EditingView {
	render(state: EditingPresentation): void;
	dispose(): void;
}
