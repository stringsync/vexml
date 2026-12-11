import type { Rect } from 'core/geometry';
import type { Bounded } from './decoration';
import type { DrawEvent } from './drawing';
import type { Element } from './element';
import type { Note } from './note';

/* A mouse interaction over the score (contextmenu, dblclick): the element under the pointer
 * (null on empty space), the position in score space, and the raw DOM event for modifier keys,
 * buttons, or preventDefault. */
export interface MouseTargetEvent {
	readonly target: Element | null;
	readonly point: { x: number; y: number };
	readonly native: MouseEvent;
}

/* A pointer interaction over the score: the element under the pointer (null on empty space), the
 * pointer position in score space, and the raw DOM event for everything else (buttons, modifier
 * keys, preventDefault). */
export interface PointerTargetEvent extends MouseTargetEvent {
	readonly native: PointerEvent;
}

/* The element under the pointer changed: entered, left, or moved between elements. `target` is null
 * when nothing is under the pointer (empty space, or the pointer left the score); `point` is the
 * pointer in score space, or null once the pointer is off the score. Unlike pointermove, this also
 * fires when scrolling slides a different element under a stationary pointer, so it fires at most
 * once per change, not once per pixel. Touch pointers never hover. */
export interface HoverEvent {
	readonly target: Element | null;
	readonly point: { x: number; y: number } | null;
}

/* The container (or Config.scrollContainer, when set) scrolled: its new scroll offset plus the raw
 * event. */
export interface ScoreScrollEvent {
	readonly left: number;
	readonly top: number;
	readonly native: Event;
}

/* The rendered area changed size (the caller's container resized, or their scrollContainer when
 * set): its new client-box size. */
export interface ScoreResizeEvent {
	readonly width: number;
	readonly height: number;
}

/* A live score (renderLive) showing another render of its document after an edit, undo or redo:
 * the history step it shows, and whether the render was kept from before (no engraving ran).
 * The score answers from the new render when it fires, and the decorations are already off.
 * Cursors and editing controllers follow just after, each with a `change` on the new render, so
 * a listener lets go here of elements it holds from the old one (lit notes, sounding voices). */
export interface ScoreRenderEvent {
	readonly stepId: number;
	readonly cached: boolean;
}

/* The events a Score dispatches, keyed by name. Pointer events hit-test; scroll/resize don't.
 * `draw` and `complete` come from a progressive render (see Config.progressive): `draw` names
 * the systems a slice drew, whose geometry is now exact; `complete` fires once every system
 * is drawn. A score drawn whole dispatches neither. */
export type ScoreEventMap = {
	pointermove: PointerTargetEvent;
	pointerdown: PointerTargetEvent;
	pointerup: PointerTargetEvent;
	click: PointerTargetEvent;
	dblclick: MouseTargetEvent;
	contextmenu: MouseTargetEvent;
	hover: HoverEvent;
	scroll: ScoreScrollEvent;
	resize: ScoreResizeEvent;
	draw: DrawEvent;
	complete: undefined;
	render: ScoreRenderEvent;
};

/* Playback state inside a non-musical gap measure: the gap's written measure index, the visual
 * card bounds and corner radius in score px, and elapsed progress across the gap clamped to [0, 1]. */
export interface CursorGap {
	readonly measureIndex: number;
	readonly rect: Rect;
	readonly radius: number;
	readonly progress: number;
}

/* What changed entering the current cursor position. `started` are (re)attacks (a re-struck pitch
 * shows in both `started` and `stopped`); `sustained` are notes held or tied through (do not
 * re-press); `stopped` are releases (a note tied into this step is excluded: it keeps ringing).
 * `active` is the full sounding set (onset-based: use for audio). `highlighted` is `active` plus any
 * notes tied into them, so a tie chain stays lit until it releases: use for visual highlighting.
 * `position` is the bar in score space, mappable to the page. `gap` is non-null while the cursor
 * is inside a non-musical gap measure. */
export interface CursorChangeEvent {
	readonly timeMs: number;
	readonly timeBeats: number;
	readonly index: number;
	readonly position: Bounded;
	readonly gap: CursorGap | null;
	readonly active: readonly Note[];
	readonly highlighted: readonly Note[];
	readonly started: readonly Note[];
	readonly sustained: readonly Note[];
	readonly stopped: readonly Note[];
	readonly done: boolean;
}

/* The cursor's bar crossed the viewport edge: `fullyVisible` is true when the whole bar sits inside
 * the viewport, false when any part is off-screen. Fires on a transition only: driven by the
 * cursor's own moves and by viewport scroll/resize, so it also fires while paused if the user
 * scrolls the bar away. */
export interface CursorVisibilityEvent {
	readonly fullyVisible: boolean;
}

/* The events a CursorController dispatches, keyed by name. `dispose` fires once, as the cursor
 * is disposed, so whoever is holding it can let go. Payload-free: the cursor that fired it is
 * the one you subscribed to. */
export type CursorEventMap = {
	change: CursorChangeEvent;
	visibility: CursorVisibilityEvent;
	dispose: undefined;
};
