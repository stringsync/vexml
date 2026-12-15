import { type Measure as MMeasure, Note as MNote } from '@stringsync/mdom';
import { Disposer, type Resource } from 'core/disposable';
import { Dispatcher, type Eventful, type Events } from 'core/events';
import { Rect } from 'core/geometry';
import { Barline } from './barline';
import { DefaultEditingBindings } from './default-editing-bindings';
import type {
	EditingBindings,
	EditingCommand,
	EditingKey,
} from './editing-bindings';
import { editingCaretRect } from './editing-caret';
import type { EditingNavigator } from './editing-navigator';
import type {
	EditingBarline,
	EditingMarking,
	EditingSession,
	EditingStructuralTarget,
	EditingVoice,
} from './editing-session';
import type { EditingPresentation, EditingView } from './editing-view';
import { type Element, type Highlightable, isHighlightable } from './element';
import type { ElementIndex } from './element-index';
import type { HoverEvent, PointerTargetEvent, ScoreEventMap } from './events';
import { Marking } from './marking';
import { Measure } from './measure';
import {
	collectMusicalRangeNotes,
	type MusicalSlot,
	resolveMusicalSlot,
} from './musical-range';
import type { Note } from './note';
import type { Scroller, ScrollerOptions } from './scroller';
import type { SelectionOverlayOptions } from './selection-overlay';
import {
	type VerticalDrag,
	type VerticalDragLabel,
	type VerticalDragPreview,
	VerticalDragTarget,
} from './vertical-drag-target';
import type { VoiceFocus } from './voice-filter';

export interface EditingControllerOptions {
	bindings?: EditingBindings;
	/** Disable input, selection visuals and following without losing document selection. */
	enabled?: boolean;
	keyboard?: boolean;
	pointer?: boolean;
	/** Drag selection strategy: geometric rectangle (`'marquee'`, default) or contiguous musical time range across system breaks (`'musical-range'`). */
	dragSelection?: DragSelectionMode;
	/** Enable vertical note and rest dragging. Subscribe to the drag events to audition and commit. */
	verticalDrag?: boolean;
	/** Spell the floating drag label, for example in the bar's key or with a transposition note. Return null for the default text. */
	verticalDragLabel?: VerticalDragLabel;
	/** A plain click on the focused note clears selection when enabled. */
	toggleOnClick?: boolean;
	/** When false, dismissing selection retains focus and toggling cannot remove its final note. */
	allowDeselect?: boolean;
	/** Follow focus changes, never manual viewport scrolling. Defaults to true. */
	follow?: boolean;
	/** Dim non-active voices on the rendered score as the session's active voice changes.
	 * Defaults to false so opening an editor does not dim until enabled. */
	dimInactiveVoices?: boolean;
	/** Dimmed ink strength in (0, 1] when `dimInactiveVoices` is true. */
	dimOpacity?: number;
	/** Default overlay appearance, or false for no built-in view. */
	selection?: SelectionOverlayOptions | false;
	/** Desktop pointer hover feedback (pointer cursor, ink recolor, and shape-aware halo) over
	 * clickable notes, tab frets, and markings. Defaults to true (inheriting `selection.color`
	 * when set); pass false to disable or `{ color, haloColor }` to customize. Touch pointers
	 * never hover. */
	hover?: boolean | { readonly color?: string; readonly haloColor?: string };
	/** A custom view, owned and disposed by the controller. */
	view?: EditingView;
}

/* Default hover ink color matching SelectionOverlay's accent; halo derives a soft 14% fill. */
const DEFAULT_HOVER_INK = '#155dfc';
const DEFAULT_HOVER_HALO_ALPHA = 0.14;
const DRAG_THRESHOLD = 4;

/** One render's interaction and presentation. Disposing it never disposes the editing session. */
export class EditingController
	implements Eventful<EditingControllerEvents>, Resource
{
	private readonly dispatcher = new Dispatcher<EditingControllerEvents>();
	readonly events = this.dispatcher.events;
	private readonly disposer = new Disposer();
	private readonly bindings: EditingBindings;
	private readonly hoverColors: {
		readonly ink: string;
		readonly halo: string;
	} | null;
	private disposed = false;
	private enabled: boolean;
	private dimInactiveVoices: boolean;
	private ownsVoiceFocus = false;
	private presentation: EditingPresentation;
	private hovered: (Element & Highlightable) | null = null;
	private lastHoverTarget: (Element & Highlightable) | null = null;
	private savedCursor: string | null = null;
	private drag: {
		pointerId: number;
		start: { x: number; y: number };
		client: { x: number; y: number };
		initial: readonly MNote[];
		additive: boolean;
		touch: boolean;
		target: VerticalDragTarget | null;
		grabbed: Note | null;
		vertical: { result: VerticalDrag; preview: VerticalDragPreview } | null;
		rect: Rect | null;
		anchor: MusicalSlot | null;
		rangeActive: boolean;
		notes: readonly MNote[];
	} | null = null;
	private suppressedClick: number | null = null;

	constructor(
		readonly editor: EditingSession,
		// Its elements are replaced by rebind when a live score swaps renders.
		private deps: EditingControllerDeps,
		private readonly opts: EditingControllerOptions = {},
	) {
		this.enabled = opts.enabled ?? true;
		this.dimInactiveVoices = opts.dimInactiveVoices ?? false;
		this.bindings = opts.bindings ?? new DefaultEditingBindings();
		this.hoverColors = resolveHoverColors(opts);
		this.presentation = this.resolve();
		this.disposer.use(deps.view);
		this.disposer.defer(
			editor.events.on('selectionchange', () => this.refresh()),
		);
		this.disposer.defer(editor.events.on('caretchange', () => this.refresh()));
		this.disposer.defer(
			editor.events.on('voicechange', () => this.syncVoiceFocus()),
		);
		this.disposer.defer(
			editor.events.on('documentchange', () => this.refresh()),
		);
		if (opts.pointer !== false) {
			this.disposer.defer(
				deps.events.on('pointerdown', (event) => this.pointerDown(event)),
			);
			this.disposer.defer(
				deps.events.on('pointermove', (event) => this.pointerMove(event)),
			);
			this.disposer.defer(
				deps.events.on('pointerup', (event) => this.pointerUp(event)),
			);
			const captureEnd = (event: Event) => {
				const pointer = event as PointerEvent;
				if (pointer.pointerId !== this.drag?.pointerId) {
					return;
				}
				if (
					event.type === 'lostpointercapture' &&
					(pointer.buttons & 1) === 0
				) {
					// Chrome can release capture before pointerup. Capture-loss coordinates
					// are unreliable, so commit the last displayed preview.
					this.commitDrag();
				} else {
					this.endDrag();
				}
			};
			for (const type of ['pointercancel', 'lostpointercapture']) {
				deps.dom.addEventListener(type, captureEnd);
				this.disposer.defer(() =>
					deps.dom.removeEventListener(type, captureEnd),
				);
			}
			if (opts.verticalDrag) {
				// A vertical touchmove can claim a pressed glyph before the browser starts
				// panning. Leave swipes from empty space and multi-touch gestures native.
				const touchmove = (event: Event) => this.touchMove(event as TouchEvent);
				deps.dom.addEventListener('touchmove', touchmove, { passive: false });
				this.disposer.defer(() =>
					deps.dom.removeEventListener('touchmove', touchmove),
				);
			}

			this.disposer.defer(
				deps.events.on('click', (event) => this.click(event)),
			);
			if (this.hoverColors !== null) {
				this.disposer.defer(
					deps.events.on('hover', (event) => this.handleHover(event)),
				);
			}
		}
		if (opts.keyboard !== false) {
			const keydown = (event: Event) => {
				if (event.target !== deps.dom) {
					return;
				}
				const key = event as KeyboardEvent;
				if (key.defaultPrevented || key.isComposing) {
					return;
				}
				if (this.handleKey(key)) {
					key.preventDefault();
				}
			};
			deps.dom.addEventListener('keydown', keydown);
			this.disposer.defer(() =>
				deps.dom.removeEventListener('keydown', keydown),
			);
			if (
				typeof HTMLElement !== 'undefined' &&
				deps.dom instanceof HTMLElement &&
				!deps.dom.hasAttribute('tabindex')
			) {
				const element = deps.dom;
				element.tabIndex = 0;
				this.disposer.defer(() => {
					if (element.getAttribute('tabindex') === '0') {
						element.removeAttribute('tabindex');
					}
				});
			}
		}
		this.renderView();
		this.syncVoiceFocus();
	}

	/** Switching interaction never changes selection, scroll position or the rendered score. */
	setEnabled(enabled: boolean): void {
		if (this.disposed || this.enabled === enabled) {
			return;
		}
		this.endDrag();
		if (!enabled) {
			this.clearHover();
		}
		this.enabled = enabled;
		if (
			enabled &&
			!this.drag &&
			this.hoverColors !== null &&
			this.lastHoverTarget
		) {
			this.applyHover(this.lastHoverTarget);
		}
		this.renderView();
		this.syncVoiceFocus();
	}

	/** Toggle paint-time dimming of inactive voices synced to the session's active voice. */
	setDimInactiveVoices(enabled: boolean): void {
		if (this.disposed || this.dimInactiveVoices === enabled) {
			return;
		}
		this.dimInactiveVoices = enabled;
		this.syncVoiceFocus();
	}

	private syncVoiceFocus(): void {
		const setVoiceFocus = this.deps.setVoiceFocus;
		if (!setVoiceFocus) {
			return;
		}
		if (!this.disposed && this.enabled && this.dimInactiveVoices) {
			const active = this.editor.getActiveVoice();
			this.ownsVoiceFocus = true;
			setVoiceFocus(
				active
					? {
							partId: active.part.id,
							voiceId: active.voice,
							...(this.opts.dimOpacity !== undefined
								? { opacity: this.opts.dimOpacity }
								: {}),
						}
					: null,
			);
		} else if (this.ownsVoiceFocus) {
			this.ownsVoiceFocus = false;
			setVoiceFocus(null);
		}
	}

	private dragActiveVoice(): EditingVoice | null {
		return this.dimInactiveVoices || this.deps.getVoiceFocus?.() != null
			? this.editor.getActiveVoice()
			: null;
	}

	private renderView(): void {
		this.deps.view.render(
			this.enabled
				? this.presentation
				: {
						selected: [],
						focus: null,
						caret: null,
						measures: [],
						barline: null,
						structuralFocus: null,
						markings: [],
						marking: null,
						position: null,
					},
		);
	}

	get navigator(): EditingNavigator {
		return this.deps.navigator;
	}
	getPresentation(): EditingPresentation {
		return this.presentation;
	}

	handleKey(key: EditingKey): boolean {
		if (this.disposed || !this.enabled) {
			return false;
		}
		if (key.key === 'Escape' && this.drag) {
			this.endDrag();
			return true;
		}
		const command = this.bindings.resolve(key);
		if (!command) {
			return false;
		}
		this.execute(command);
		return true;
	}

	execute(command: EditingCommand): boolean {
		if (this.disposed || !this.enabled) {
			return false;
		}
		let moved = false;
		switch (command.type) {
			case 'undo':
				moved = this.editor.undo();
				break;
			case 'redo':
				moved = this.editor.redo();
				break;
			case 'move':
				moved = this.navigator.move(command.move, { extend: command.extend });
				break;
			case 'select':
				if (command.chordEdge) {
					moved = this.navigator.selectChordEdge(
						command.note,
						command.chordEdge,
					);
				} else {
					this.editor.select(command.note);
					moved = true;
				}
				break;
			case 'clear':
				if (this.opts.allowDeselect === false) {
					const focus = this.editor.getFocus();
					const measure = this.editor.getStructuralFocus();
					if (focus && this.editor.getSelection().length > 1) {
						this.editor.select(focus);
						moved = true;
					} else if (
						measure &&
						!this.isBarline(measure) &&
						this.editor.getSelectedMeasures().length > 1
					) {
						this.editor.selectMeasure(measure);
						moved = true;
					}
					break;
				}
				moved =
					this.editor.getSelection().length > 0 ||
					this.editor.getCaret() !== null ||
					this.editor.getStructuralFocus() !== null ||
					this.editor.getSelectedMarking() !== null;
				this.editor.clearSelection();
				break;
		}
		this.dispatcher.dispatch('command', { command, moved });
		return moved;
	}

	selectVoice(voice: EditingVoice): boolean {
		return !this.disposed && this.enabled && this.navigator.selectVoice(voice);
	}

	/* Follow a live score onto another render of its document (Score calls this on a swap). The
	 * session's selection and caret are document nodes, so they carry over; the presentation is
	 * resolved again against the new elements, scrolling only if the focus moved. An active drag
	 * is cancelled because its geometry belongs to the old render. */
	rebind(elements: ElementIndex): void {
		if (this.disposed) {
			return;
		}
		this.lastHoverTarget = null;
		this.clearHover();
		this.deps = { ...this.deps, elements };
		this.releaseDrag();
		this.refresh();
	}

	scrollIntoView(opts?: ScrollerOptions): void {
		if (!this.disposed && this.presentation.position) {
			this.deps.scroller.scrollIntoView(this.presentation.position, opts);
		}
	}

	dispose(): void {
		if (this.disposed) {
			return;
		}
		this.lastHoverTarget = null;
		this.clearHover();
		this.endDrag();
		this.disposed = true;
		this.syncVoiceFocus();
		this.disposer.dispose();
		this.dispatcher.dispatch('dispose');
		this.dispatcher.dispose();
	}

	private pointerDown(event: PointerTargetEvent): void {
		const key = event.native;
		if (
			!this.enabled ||
			key.defaultPrevented ||
			key.button !== 0 ||
			key.isPrimary === false ||
			this.drag
		) {
			return;
		}
		this.suppressedClick = null;
		const additive = key.ctrlKey || key.metaKey;
		const touch = key.pointerType === 'touch';
		const target =
			this.opts.verticalDrag && !additive
				? VerticalDragTarget.from(event.target)
				: null;
		if (touch && !target) {
			return;
		}
		const activeVoice = this.dragActiveVoice();
		const anchor =
			this.opts.dragSelection === 'musical-range'
				? resolveMusicalSlot(
						this.deps.elements,
						event.point,
						event.target,
						null,
						activeVoice,
					)
				: null;
		const grabbed = target?.note ?? null;
		this.drag = {
			pointerId: key.pointerId,
			start: event.point,
			client: { x: key.clientX, y: key.clientY },
			initial: this.editor.getSelection(),
			additive,
			touch,
			target,
			grabbed,
			vertical: null,
			rect: null,
			anchor,
			rangeActive: false,
			notes: [],
		};
		const dom = this.domElement();
		dom?.focus({ preventScroll: true });
		dom?.setPointerCapture(key.pointerId);
		key.preventDefault();
		if (grabbed) {
			this.clearHoverEffects();
			this.setCursor('grabbing');
			this.refresh();
		}
	}

	private touchMove(event: TouchEvent): void {
		const drag = this.drag;
		if (!drag?.touch) {
			return;
		}
		const finger = event.touches[0];
		if (event.touches.length !== 1 || !finger) {
			this.endDrag();
		} else if (
			drag.vertical ||
			Math.abs(finger.clientY - drag.client.y) >
				Math.abs(finger.clientX - drag.client.x)
		) {
			event.preventDefault();
		}
	}

	private pointerMove(event: PointerTargetEvent): void {
		const drag = this.drag;
		if (!drag || event.native.pointerId !== drag.pointerId) {
			return;
		}
		const dx = event.native.clientX - drag.client.x;
		const dy = event.native.clientY - drag.client.y;
		const selectionActive = drag.rect !== null || drag.rangeActive;
		if (
			!selectionActive &&
			!drag.vertical &&
			Math.hypot(dx, dy) < DRAG_THRESHOLD
		) {
			return;
		}
		this.suppressedClick = drag.pointerId;
		if (
			drag.target &&
			(drag.vertical || (!selectionActive && Math.abs(dy) > Math.abs(dx)))
		) {
			this.clearHoverEffects();
			const result = drag.target.snap(drag.start.y - event.point.y);
			const changed = result.staffSteps !== drag.vertical?.result.staffSteps;
			if (!changed && !drag.touch) {
				return;
			}
			drag.vertical = {
				result,
				preview: drag.target.preview(
					result,
					drag.touch ? event.point.y : null,
					this.opts.verticalDragLabel,
				),
			};
			this.refresh();
			if (changed && this.drag === drag) {
				this.dispatcher.dispatch('verticaldrag', result);
			}
			return;
		}
		if (drag.touch) {
			this.endDrag();
			return;
		}
		drag.grabbed = null;
		this.clearHover();
		const activeVoice = this.dragActiveVoice();
		let notes: MNote[];
		if (this.opts.dragSelection === 'musical-range') {
			drag.anchor ??=
				resolveMusicalSlot(
					this.deps.elements,
					drag.start,
					null,
					null,
					activeVoice,
				) ??
				resolveMusicalSlot(
					this.deps.elements,
					event.point,
					event.target,
					null,
					activeVoice,
				);
			drag.rangeActive = true;
			drag.rect = null;
			const current = drag.anchor
				? resolveMusicalSlot(
						this.deps.elements,
						event.point,
						event.target,
						drag.anchor.part,
						activeVoice,
					)
				: null;
			notes =
				drag.anchor && current
					? collectMusicalRangeNotes(drag.anchor, current, activeVoice)
					: [];
		} else {
			drag.rect = new Rect(
				Math.min(drag.start.x, event.point.x),
				Math.min(drag.start.y, event.point.y),
				Math.abs(event.point.x - drag.start.x),
				Math.abs(event.point.y - drag.start.y),
			);
			const hits = new Set(
				this.deps.elements
					.intersecting(drag.rect)
					.flatMap((element) =>
						element
							.getSources()
							.filter((source): source is MNote => source instanceof MNote),
					),
			);
			notes = this.editor.document.score.parts.flatMap((part) =>
				part.measures.flatMap((measure) =>
					measure.notes.filter(
						(note) =>
							hits.has(note) &&
							(!activeVoice ||
								(note.part === activeVoice.part &&
									note.voice === activeVoice.voice)),
					),
				),
			);
		}
		drag.notes = [
			...new Set([...(drag.additive ? drag.initial : []), ...notes]),
		];
		if (!drag.notes.length && this.opts.allowDeselect === false) {
			drag.notes = drag.initial;
		}
		this.refresh();
	}

	private pointerUp(event: PointerTargetEvent): void {
		const drag = this.drag;
		if (!drag || event.native.pointerId !== drag.pointerId) {
			return;
		}
		this.pointerMove(event);
		this.commitDrag();
	}

	private commitDrag(): void {
		const drag = this.drag;
		const result = drag?.vertical?.result;
		if (result) {
			this.endDrag();
			if (result.staffSteps !== 0) {
				this.dispatcher.dispatch('verticaldragcommit', result);
			}
			return;
		}
		if (drag?.rangeActive) {
			this.editor.selectNotes(drag.notes, { preserveActiveVoice: true });
		} else if (drag?.rect) {
			this.editor.selectNotes(drag.notes);
		}
		this.endDrag();
	}

	private endDrag(): void {
		if (!this.releaseDrag()) {
			return;
		}
		this.presentation = this.resolve();
		this.renderView();
		this.dispatcher.dispatch('change', this.presentation);
	}

	// Drop a drag in flight and its pointer capture, presenting nothing; whether there was one.
	private releaseDrag(): boolean {
		const drag = this.drag;
		if (!drag) {
			return false;
		}
		const hadGrabbed = drag.grabbed !== null;
		this.drag = null;
		const dom = this.domElement();
		if (dom?.hasPointerCapture(drag.pointerId)) {
			dom.releasePointerCapture(drag.pointerId);
		}
		if (hadGrabbed) {
			this.restoreCursor();
		}
		return true;
	}

	private domElement(): HTMLElement | null {
		return typeof HTMLElement !== 'undefined' &&
			this.deps.dom instanceof HTMLElement
			? this.deps.dom
			: null;
	}

	private click(event: PointerTargetEvent): void {
		if (event.native.pointerId === this.suppressedClick) {
			this.suppressedClick = null;
			return;
		}
		if (!this.enabled || event.native.defaultPrevented) {
			return;
		}
		const note = event.target
			?.getSources()
			.find((source): source is MNote => source instanceof MNote);
		const marking = note ? null : this.markingTarget(event.target);
		const structural =
			note || marking ? null : this.structuralTarget(event.target);
		const key = event.native;
		const selection = this.editor.getSelection();
		if (marking) {
			if (!key.ctrlKey && !key.metaKey) {
				this.clickMarking(marking);
			}
		} else if (structural) {
			if (!key.ctrlKey && !key.metaKey) {
				this.clickStructural(structural, key.shiftKey);
			}
		} else if (
			this.opts.allowDeselect === false &&
			selection.length > 1 &&
			(!note || !selection.includes(note)) &&
			!key.shiftKey &&
			!key.ctrlKey &&
			!key.metaKey
		) {
			this.execute({ type: 'clear' });
		} else if (!note) {
			if (!key.ctrlKey && !key.metaKey) {
				this.execute({ type: 'clear' });
			}
		} else if (key.shiftKey) {
			if (this.editor.canExtendTo(note)) {
				this.editor.select(note, { extend: true });
			}
		} else if (key.ctrlKey || key.metaKey) {
			if (
				this.opts.allowDeselect !== false ||
				this.editor.getSelection().length !== 1 ||
				this.editor.getFocus() !== note
			) {
				this.editor.toggle(note);
			}
		} else if (
			this.opts.allowDeselect !== false &&
			this.opts.toggleOnClick &&
			this.editor.getFocus() === note &&
			this.editor.getSelection().length === 1
		) {
			this.editor.clearSelection();
		} else {
			this.editor.select(note);
		}
		if (
			typeof HTMLElement !== 'undefined' &&
			this.deps.dom instanceof HTMLElement
		) {
			this.deps.dom.focus({ preventScroll: true });
		}
	}

	/** The non-note marking a pointer target stands for; null for a snapshot's, which has no document. */
	private markingTarget(target: Element | null): EditingMarking | null {
		if (!(target instanceof Marking)) {
			return null;
		}
		const measure = target.getMeasure().getSources()[0];
		const source = target.getSources()[0];
		return measure &&
			source &&
			measure.part.score === this.editor.document.score
			? {
					kind: target.getKind(),
					measure,
					staff: target.getStaff(),
					source,
				}
			: null;
	}

	private clickMarking(target: EditingMarking): void {
		const current = this.editor.getSelectedMarking();
		if (
			this.opts.allowDeselect !== false &&
			this.opts.toggleOnClick &&
			current &&
			current.kind === target.kind &&
			current.measure === target.measure &&
			current.staff === target.staff &&
			current.source === target.source
		) {
			this.editor.clearSelection();
			return;
		}
		this.editor.selectMarking(target);
	}

	private handleHover(event: HoverEvent): void {
		const next =
			event.target && isHighlightable(event.target) ? event.target : null;
		this.lastHoverTarget = next;
		if (!this.enabled || this.drag || this.hoverColors === null) {
			if (this.drag?.grabbed) {
				this.clearHoverEffects();
			} else {
				this.clearHover();
			}
			return;
		}
		if (next === this.hovered) {
			return;
		}
		this.applyHover(next);
	}

	private applyHover(next: (Element & Highlightable) | null): void {
		this.clearHoverEffects();
		if (next && this.hoverColors !== null) {
			next.color.on(this.hoverColors.ink);
			next.halo.on(this.hoverColors.halo);
			this.hovered = next;
			const cursor =
				this.opts.verticalDrag && VerticalDragTarget.from(next) !== null
					? 'grab'
					: 'pointer';
			this.setCursor(cursor);
		} else {
			this.restoreCursor();
		}
	}

	private clearHover(): void {
		this.clearHoverEffects();
		this.restoreCursor();
	}

	private clearHoverEffects(): void {
		if (this.hovered) {
			this.hovered.color.off();
			this.hovered.halo.off();
			this.hovered = null;
		}
	}

	private setCursor(cursor: string): void {
		const style = cursorStyleOf(this.deps.dom);
		if (style) {
			if (this.savedCursor === null) {
				this.savedCursor = style.cursor;
			}
			style.cursor = cursor;
		}
	}

	private restoreCursor(): void {
		if (this.savedCursor !== null) {
			const style = cursorStyleOf(this.deps.dom);
			if (style) {
				style.cursor = this.savedCursor;
			}
			this.savedCursor = null;
		}
	}

	/** The measure or barline a pointer target stands for; null for a snapshot's, which has no document. */
	private structuralTarget(
		target: Element | null,
	): EditingStructuralTarget | null {
		if (target instanceof Measure) {
			const measure = target.getSources()[0] ?? null;
			return measure && measure.part.score === this.editor.document.score
				? measure
				: null;
		}
		if (target instanceof Barline) {
			const measure = target.getMeasure().getSources()[0];
			return measure && measure.part.score === this.editor.document.score
				? {
						measure,
						location: target.getLocation(),
						barline: target.getSources()[0] ?? null,
					}
				: null;
		}
		return null;
	}

	/** Shift extends a measure range from the structural anchor, or from the focus note's bar,
	 * within one part; a target in another part, or a barline, starts afresh. */
	private clickStructural(
		target: EditingStructuralTarget,
		extend: boolean,
	): void {
		const focus = this.editor.getStructuralFocus();
		if (
			this.opts.allowDeselect !== false &&
			this.opts.toggleOnClick &&
			!extend &&
			focus &&
			this.sameTarget(focus, target) &&
			this.editor.getSelectedMeasures().length <= 1
		) {
			this.editor.clearSelection();
			return;
		}
		if (this.isBarline(target)) {
			this.editor.selectBarline(target);
			return;
		}
		const anchor = this.editor.getStructuralAnchor();
		const note = this.editor.getFocus();
		if (extend && anchor && !this.isBarline(anchor)) {
			this.editor.selectMeasure(target, {
				extend: anchor.part === target.part,
			});
		} else if (extend && note && note.part === target.part) {
			this.editor.selectMeasure(note.measure);
			this.editor.selectMeasure(target, { extend: true });
		} else {
			this.editor.selectMeasure(target);
		}
	}

	private sameTarget(
		a: EditingStructuralTarget,
		b: EditingStructuralTarget,
	): boolean {
		if (this.isBarline(a) && this.isBarline(b)) {
			return (
				a.measure === b.measure &&
				a.location === b.location &&
				a.barline === b.barline
			);
		}
		return a === b;
	}

	private isBarline(target: EditingStructuralTarget): target is EditingBarline {
		return 'barline' in target;
	}

	private refresh(): void {
		const previous = this.presentation.position;
		this.presentation = this.resolve();
		this.renderView();
		this.syncVoiceFocus();
		const position = this.presentation.position;
		if (
			this.enabled &&
			!this.drag &&
			this.opts.follow !== false &&
			position !== previous &&
			(!position || !previous || !position.isEqual(previous))
		) {
			this.scrollIntoView({ behavior: 'smooth' });
		}
		this.dispatcher.dispatch('change', this.presentation);
	}

	private resolve(): EditingPresentation {
		const source = this.editor.getFocus();
		const focus = source
			? (this.deps.elements.noteLookup.get(source) ?? null)
			: null;
		const fallback = source
			? this.deps.elements
					.measureBoxes()
					.find((box) => box.getSources().includes(source.measure))
			: null;
		const selectionActive = Boolean(this.drag?.rect || this.drag?.rangeActive);
		const target = selectionActive ? null : this.editor.getCaret();
		const caret = target ? editingCaretRect(this.deps.elements, target) : null;
		const structural = selectionActive ? null : this.resolveStructural();
		const resolvedMarking = selectionActive ? null : this.resolveMarking();
		return {
			selected: selectionActive
				? (this.drag?.notes ?? []).flatMap((note) => {
						const element = this.deps.elements.noteLookup.get(note);
						return element ? [element] : [];
					})
				: this.editor.getSelectedElements(this.deps.elements),
			...(this.drag?.rect ? { marquee: this.drag.rect } : {}),
			...(this.drag?.vertical
				? { verticalDrag: this.drag.vertical.preview }
				: {}),
			...(this.drag?.grabbed ? { grabbed: this.drag.grabbed } : {}),
			focus: this.drag?.rangeActive ? null : focus,
			caret,
			measures: structural?.measures ?? [],
			barline: structural?.barline ?? null,
			structuralFocus: structural?.focus ?? null,
			markings: resolvedMarking?.markings ?? [],
			marking: resolvedMarking?.focus ?? null,
			position:
				caret ??
				focus?.rect ??
				fallback?.rect ??
				structural?.focus?.rect ??
				structural?.measure?.rect ??
				resolvedMarking?.focus?.rect ??
				resolvedMarking?.measure?.rect ??
				null,
		};
	}

	/** The current render's element(s) for the session's selected marking. A slur spanning a
	 * system break resolves every drawn segment sharing its mdom Slur source. */
	private resolveMarking(): {
		markings: Marking[];
		focus: Marking | null;
		measure: Measure | null;
	} | null {
		const selected = this.editor.getSelectedMarking();
		if (!selected) {
			return null;
		}
		const markings = this.deps.elements.markings().filter((element) => {
			if (
				element.getKind() !== selected.kind ||
				element.getSources()[0] !== selected.source
			) {
				return false;
			}
			// A system-wrapped slur shares one mdom Slur across segments on different measures;
			// every other marking stays scoped to its clicked measure and staff so selecting a
			// system-start clef or key signature doesn't highlight reminders on later systems.
			if (selected.kind === 'slur') {
				return true;
			}
			return (
				element.getMeasure().getSources()[0] === selected.measure &&
				element.getStaff() === selected.staff
			);
		});
		const measure =
			this.deps.elements
				.measures()
				.find((candidate) =>
					candidate.getSources().includes(selected.measure),
				) ?? null;
		return {
			markings,
			focus: markings[0] ?? null,
			measure,
		};
	}

	/** The current render's elements for the session's measures and barline. */
	private resolveStructural(): {
		measures: Measure[];
		barline: Barline | null;
		focus: Measure | Barline | null;
		/* The focus's measure, which places an undrawn barline. */
		measure: Measure | null;
	} | null {
		const target = this.editor.getStructuralFocus();
		if (!target) {
			return null;
		}
		const measureOf = new Map<MMeasure, Measure>();
		for (const measure of this.deps.elements.measures()) {
			for (const source of measure.getSources()) {
				measureOf.set(source, measure);
			}
		}
		const measures = this.editor
			.getSelectedMeasures()
			.flatMap((source) => measureOf.get(source) ?? []);
		const selected = this.editor.getSelectedBarline();
		const barline = selected
			? (this.deps.elements
					.barlines()
					.find(
						(element) =>
							element.getLocation() === selected.location &&
							element.getMeasure() === measureOf.get(selected.measure) &&
							(element.getSources()[0] ?? null) === selected.barline,
					) ?? null)
			: null;
		const measure =
			measureOf.get(this.isBarline(target) ? target.measure : target) ?? null;
		return {
			measures,
			barline,
			focus: this.isBarline(target) ? barline : measure,
			measure,
		};
	}
}

export type DragSelectionMode = 'marquee' | 'musical-range';

export interface EditingControllerDeps {
	elements: ElementIndex;
	navigator: EditingNavigator;
	events: Events<ScoreEventMap>;
	dom: EventTarget;
	scroller: Scroller;
	view: EditingView;
	/** Paint-time voice dimming callback wired by Score when `dimInactiveVoices` is enabled. */
	setVoiceFocus?: (focus: VoiceFocus | null) => void;
	/** Read the score's active paint-time voice focus, including externally managed dimming. */
	getVoiceFocus?: () => VoiceFocus | null;
}

export type EditingControllerEvents = {
	change: EditingPresentation;
	command: { command: EditingCommand; moved: boolean };
	/** A new snapped position, including a return to the origin. */
	verticaldrag: VerticalDrag;
	/** Emitted once on release for a nonzero move. The host owns document edits and undo. */
	verticaldragcommit: VerticalDrag;
	dispose: undefined;
};

function resolveHoverColors(
	opts: EditingControllerOptions,
): { readonly ink: string; readonly halo: string } | null {
	if (opts.pointer === false || opts.hover === false) {
		return null;
	}
	const accent =
		(typeof opts.selection === 'object' ? opts.selection.color : undefined) ??
		DEFAULT_HOVER_INK;
	if (typeof opts.hover === 'object') {
		const ink = opts.hover.color ?? accent;
		return {
			ink,
			halo: opts.hover.haloColor ?? hoverHaloFromAccent(ink),
		};
	}
	return {
		ink: accent,
		halo: hoverHaloFromAccent(accent),
	};
}

function hoverHaloFromAccent(color: string): string {
	const trimmed = color.trim();
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
	if (hex?.[1]) {
		const digits = hex[1];
		const full =
			digits.length === 3
				? `${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`
				: digits;
		const r = Number.parseInt(full.slice(0, 2), 16);
		const g = Number.parseInt(full.slice(2, 4), 16);
		const b = Number.parseInt(full.slice(4, 6), 16);
		return `rgba(${r}, ${g}, ${b}, ${DEFAULT_HOVER_HALO_ALPHA})`;
	}
	const rgb =
		/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(
			trimmed,
		);
	if (rgb?.[1] && rgb[2] && rgb[3]) {
		return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${DEFAULT_HOVER_HALO_ALPHA})`;
	}
	return `color-mix(in srgb, ${trimmed} ${Math.round(DEFAULT_HOVER_HALO_ALPHA * 100)}%, transparent)`;
}

function cursorStyleOf(dom: EventTarget): { cursor: string } | null {
	if (
		'style' in dom &&
		typeof dom.style === 'object' &&
		dom.style !== null &&
		'cursor' in dom.style &&
		typeof dom.style.cursor === 'string'
	) {
		return dom.style as { cursor: string };
	}
	return null;
}
