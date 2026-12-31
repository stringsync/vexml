import { Disposer, type Resource } from 'core/disposable';
import {
	Dispatcher,
	type Eventful,
	type Events,
	type Unlisten,
} from 'core/events';
import type { Rect } from 'core/geometry';
import { Barline } from './barline';
import { ColorStyle } from './color-style';
import { CompleteDrawing } from './complete-drawing';
import { LOUPE_OPTIONS } from './constants';
import { CursorController } from './cursor-controller';
import { CursorHostAdapter } from './cursor-host-adapter';
import type { Drawing } from './drawing';
import {
	EditingController,
	type EditingControllerOptions,
} from './editing-controller';
import { EditingNavigator } from './editing-navigator';
import type { EditingSession } from './editing-session';
import type { Element } from './element';
import type { ElementIndex } from './element-index';
import type { ScoreEventMap } from './events';
import type { ColoredGlyph } from './glyph-color-overrides';
import type { Host } from './host';
import type { Layer, LayerKind } from './layer';
import { LazyLayer } from './lazy-layer';
import { type Loupe, type LoupeOptions, resolveLoupeOptions } from './loupe';
import type { Marker } from './marker';
import { Measure } from './measure';
import { MeasureBox } from './measure-box';
import { NoopEditingView } from './noop-editing-view';
import { Note } from './note';
import type { Page } from './page';
import type { Part } from './part';
import { Playhead, type PlayheadOptions } from './playhead';
import { ScoreEditingLayout } from './score-editing-layout';
import type { RenderChange, RenderSource } from './score-render';
import type { ScoreSnapshot } from './score-snapshot';
import type { Scroller } from './scroller';
import { SelectionOverlay } from './selection-overlay';
import type { Sequence } from './sequence';
import type { SnapshotSource } from './snapshot-source';
import type { System } from './system';
import { TabPosition } from './tab-position';
import type { VoiceFocus } from './voice-filter';

/** Options for `Score.paintRegion`. */
export interface PaintRegionOptions {
	/** Device px per score px to paint at; defaults to the stage's pixel ratio. */
	scale?: number;
}

/** A rendered gap measure's sync metadata: see `Config.gaps` and `Score.getGaps`. */
export interface GapInfo {
	/** The document measure index the gap landed on (gaps shift the indexes of the
	 * measures after them, but not the printed measure numbers). */
	measureIndex: number;
	label: string | null;
	/** When the gap plays, in absolute playback ms (first occurrence under repeats). */
	startMs: number;
	endMs: number;
}

/*
 * A rendered score: the handle render() returns. Owns the DOM vexml built (the Stage/Host) and
 * lets callers subscribe to pointer/scroll/resize events through the Listenable interface,
 * and stack their own drawing layers over the score. Pointer events are hit-tested against the
 * element index to the element under the pointer. dispose() tears the whole thing down so a caller
 * can re-render or unmount cleanly.
 *
 * Pointer/scroll DOM listeners are bound lazily: the underlying source is attached only while at
 * least one caller is subscribed, so an unobserved score does no per-pointer hit-testing. Resize
 * is observed from construction instead: it also resizes viewport layers, which must happen even
 * with no resize subscriber.
 */
export interface ScoreOptions {
	/** The pages of a paged layout, top to bottom; none when absent. */
	pages?: readonly Page[];
	/** Absent for a score a test built by hand, which has nothing to snapshot. */
	snapshots?: SnapshotSource | null;
	/** How far the engraving has come: whole when absent, unless the render is progressive. */
	drawing?: Drawing;
	/** A live score's renders (renderLive): each one it swaps in replaces the elements, timeline,
	 * gaps, pages and snapshot given here. Disposed with the score. */
	renders?: RenderSource;
}

export class Score implements Eventful<ScoreEventMap> {
	private readonly dispatcher = new Dispatcher<ScoreEventMap>();
	private readonly disposer = new Disposer();
	// Live subscriptions per event type, so the DOM sources below can be bound on the first one
	// and released on the last. Counted here because a dispatcher doesn't report its listeners.
	private readonly listening = new Map<keyof ScoreEventMap, number>();

	/* Subscribe to what happens to the score. Each event's DOM source is attached on its first
	 * listener and released with its last, so an unwatched score does no hit-testing: `on` hands
	 * back the unlisten that ends it. */
	readonly events: Events<ScoreEventMap> = {
		on: (type, listener, opts) => {
			const release = this.retain(type);
			const unlisten = this.dispatcher.events.on(
				type,
				// A `once` listener unsubscribes itself when it fires, so its source is released
				// there rather than waiting for an unlisten the caller has no reason to call.
				opts?.once
					? (event) => {
							release();
							listener(event);
						}
					: listener,
				opts,
			);
			return () => {
				unlisten();
				release();
			};
		},
		// A universal listener hears whatever the per-type subscribers have bound, and binds
		// nothing itself: it is for watching a score someone else is already driving.
		all: (listener, opts) => this.dispatcher.events.all(listener, opts),
	};
	// The live DOM listeners backing each Score event, so unbind can remove the exact references.
	// Most events map to one DOM listener; hover maps to several (move/down/leave). Resize isn't
	// here: it's a ResizeObserver, set up once below.
	private readonly bound = new Map<
		keyof ScoreEventMap,
		Array<[string, EventListener]>
	>();
	// Last container size we emitted a 'resize' for, so a base-only reflow (same container size)
	// relayouts without re-emitting. null until the first notification.
	private lastResize: { width: number; height: number } | null = null;
	// Hover state: the element last reported and the last pointer position (client coords) to
	// re-hit-test on scroll. unlistenScroll releases hover's host-scroll subscription.
	private hovered: Element | null = null;
	private lastClient: { x: number; y: number } | null = null;
	private unlistenScroll: Unlisten | null = null;
	// Live playback cursors, disposed with the score; each removes itself on its own dispose.
	private readonly cursors = new Set<CursorController>();
	private readonly editors = new Set<EditingController>();

	// What the shown render answers: replaced together when a live score swaps renders.
	private pages: readonly Page[];
	private snapshots: SnapshotSource | null;
	private readonly drawing: Drawing;

	constructor(
		private readonly host: Host,
		private elements: ElementIndex,
		decorations: Resource,
		private sequence: Sequence,
		private readonly scroller: Scroller & {
			cancel(): void;
			suspendForResize(): void;
		},
		private gaps: readonly GapInfo[],
		opts: ScoreOptions = {},
	) {
		this.pages = opts.pages ?? [];
		this.snapshots = opts.snapshots ?? null;
		const drawing = opts.drawing ?? new CompleteDrawing();
		this.drawing = drawing;
		// Released in reverse: editors and cursors first, the host they draw on last.
		this.disposer.use(host);
		this.disposer.use(this.dispatcher);
		this.disposer.use(decorations);
		// Disposing cancels whatever a progressive render has left to draw.
		this.disposer.use(drawing);
		this.disposer.defer(
			drawing.events.on('draw', (event) =>
				this.dispatcher.dispatch('draw', event),
			),
		);
		this.disposer.defer(
			drawing.events.on('complete', () => this.dispatcher.dispatch('complete')),
		);
		// Fires on any change to the container OR the base canvas's rendered box (e.g. a web-font
		// reflow growing the engraving without the container resizing). Re-sync the layers to the
		// base's live box every time: that stale placement is exactly what drifts when the base grows
		// without a container resize. Viewport layers are refit and cleared; content layers just
		// re-track the base canvas, so a viewport-layer redraw in the resize handler lands on a
		// correctly sized, cleared surface.
		const unlistenResize = host.events.on('resize', (size) => {
			host.relayoutLayers();
			// Only an actual container-size change is a 'resize' for the caller. A base-only reflow
			// reports the unchanged container size, so dedupe: relayout above, but don't suspend
			// scrolling or emit a spurious 'resize' carrying a size that didn't change.
			if (
				size.width === this.lastResize?.width &&
				size.height === this.lastResize?.height
			) {
				return;
			}
			this.lastResize = size;
			// Suspend scrolling for the duration of the resize burst; it resumes once the size settles.
			this.scroller.suspendForResize();
			this.dispatcher.dispatch('resize', size);
		});
		this.disposer.defer(unlistenResize);
		this.disposer.defer(() => this.unbindAll());
		// Cursors and editors drop out of these sets when they dispose themselves, which a Disposer
		// can't do, so the sets are what the score releases.
		this.disposer.defer(() => {
			for (const cursor of [...this.cursors]) {
				cursor.dispose();
			}
			this.cursors.clear();
		});
		this.disposer.defer(() => {
			for (const editor of this.editors) {
				editor.dispose();
			}
			this.editors.clear();
		});
		const renders = opts.renders;
		if (renders) {
			this.disposer.use(renders);
			this.disposer.defer(
				renders.events.on('render', (change) => this.swap(change)),
			);
		}
	}

	/* Add a caller-owned drawing layer over the score; returns it for drawing (via ctx) and removal
	 * (via dispose). A content layer spans the engraved score; a viewport layer spans the visible
	 * box and is re-fit on resize.
	 *
	 * zIndex (an integer, may be negative) orders the layer relative to the canvas the score is drawn
	 * on, which sits at zIndex 0: positive draws in front, negative behind (showing through the
	 * score's transparent pixels). Layers with the same zIndex stack in creation order. Omit it to
	 * use the kind's default (background behind, everything else in front). */
	addLayer(kind: LayerKind, zIndex?: number): Layer {
		if (zIndex !== undefined && !Number.isInteger(zIndex)) {
			throw new Error('vexml: layer zIndex must be an integer');
		}
		return this.host.createLayer(kind, zIndex);
	}

	/* Add a caller-owned box over the score, placed in score px (see Marker). Unlike a layer it holds
	 * no bitmap, so moving or restyling it every pointer move stays compositor-only: reach for it over
	 * a layer for anything that tracks a drag. zIndex orders it against the score canvas exactly as
	 * addLayer's does: negative sits behind the engraving, so a translucent tint doesn't dull the
	 * notes. Disposed when the score is. */
	createMarker(zIndex?: number): Marker {
		if (zIndex !== undefined && !Number.isInteger(zIndex)) {
			throw new Error('vexml: marker zIndex must be an integer');
		}
		return this.host.createMarker(zIndex);
	}

	/* Add a magnifier that floats over the page and shows the score enlarged around a point: the
	 * engraving, content and background layers, and markers (the playhead included). Sizes are CSS
	 * px; `zoom` is relative to the score's on-screen size; omitted options take vexml's defaults
	 * (sized for a thumb on a phone), and configure() changes them later. Show it on each pointer
	 * move: it repaints only its own small canvas. Disposed when the score is. */
	createLoupe(opts: LoupeOptions = {}): Loupe {
		return this.host.createLoupe(resolveLoupeOptions(LOUPE_OPTIONS, opts));
	}

	/* Change `Config.maxHeight` after the fact: cap the score at `px` (scrolling vertically past it),
	 * or null to remove the cap. The cap only sizes the container: the engraving is independent of
	 * it, so nothing re-renders; layers relayout and a 'resize' fires if the box actually changed. */
	setMaxHeight(px: number | null): void {
		this.host.setMaxHeight(px);
	}

	/** Cancel any pending view animation frame and synchronously paint visible tiles, update the
	 * sticky fold, and reposition viewport layers for the current scroll offset. Call this after
	 * programmatic scrolling during headless frame stepping so the new frame can be captured
	 * without waiting for `requestAnimationFrame`. */
	flush(): void {
		this.host.flush();
	}

	/** Paint the engraving over a score-space `region` into a caller-owned 2D canvas context
	 * already transformed into score space (for example via
	 * `ctx.setTransform(scale, 0, 0, scale, -region.x * scale, -region.y * scale)`).
	 *
	 * On progressive renders, any undrawn systems intersecting `region` are engraved first so
	 * off-screen regions paint completely rather than blank or forecasted. Honors the score's
	 * active ink colors and voice focus, defaults `opts.scale` to the stage's pixel ratio, and
	 * throws once the score is disposed. */
	paintRegion(
		ctx: CanvasRenderingContext2D,
		region: Rect,
		opts?: PaintRegionOptions,
	): void {
		if (this.disposer.disposed) {
			throw new Error('vexml: the score was disposed');
		}
		if (region.w > 0 && region.h > 0 && !this.drawing.isComplete()) {
			let drawnThrough = -1;
			// Advance one system at a time until a settled system reaches `region.bottom`:
			// forecast systems can underestimate real heights (placing the target past the
			// forecast bottom) or overestimate them (shifting a later system up into `region`).
			while (!this.drawing.isComplete()) {
				let target = -1;
				for (const system of this.elements.systems()) {
					const last = system.getMeasureBoxes().at(-1);
					if (!last) {
						continue;
					}
					const measureIndex = last.getIndex();
					if (measureIndex <= drawnThrough) {
						if (system.rect.bottom >= region.bottom) {
							target = -1;
							break;
						}
						continue;
					}
					if (system.rect.y >= region.bottom) {
						break;
					}
					target = measureIndex;
					if (system.rect.bottom > region.y) {
						break;
					}
				}
				if (target <= drawnThrough) {
					break;
				}
				this.drawing.drawThroughMeasure(target);
				drawnThrough = target;
			}
		}
		this.host.paintEngraving(ctx, region, opts?.scale ?? this.host.pixelRatio);
	}

	/* Dim every voice other than `focus` at paint time by repainting visible tiles in place,
	 * with zero re-layout or re-engrave, while shared structural ink (staff lines, clefs,
	 * signatures, barlines, connectors) stays crisp. Pass null to restore every voice. */
	setVoiceFocus(focus: VoiceFocus | null): void {
		this.host.setVoiceFocus(focus);
	}

	/** The active paint-time voice focus, or null when every voice paints at full ink. */
	getVoiceFocus(): VoiceFocus | null {
		return this.host.getVoiceFocus();
	}

	/** Recolor engraved elements in a single paint-time pass on the base surface for the
	 * editing selection channel (layered above `.color` hover/playback toggles, with zero overlay
	 * anti-aliasing bleed). Pass an empty list to clear selection recoloring. */
	setSelectionColors(
		targets: ReadonlyArray<{
			readonly element: Element;
			readonly color: string;
		}>,
	): void {
		if (!this.host.setGlyphColors) {
			return;
		}
		const style = new ColorStyle();
		const entries: ColoredGlyph[] = [];
		for (const { element, color } of targets) {
			const glyphs = element.getColorGlyphs?.();
			if (!glyphs || glyphs.length === 0) {
				continue;
			}
			const bounds = style.bounds(element);
			for (const glyph of glyphs) {
				entries.push({
					text: glyph.text,
					x: glyph.x,
					y: glyph.y,
					bounds,
					color,
				});
			}
		}
		this.host.setGlyphColors('selection', entries);
	}

	/* Add a playback cursor over this score's timeline. Headless by default: sync a view
	 * (createPlayhead) and/or follow the scroller for visuals. Disposed when the score is. */
	createCursor(): CursorController {
		const cursor = new CursorController(
			this.sequence,
			new CursorHostAdapter(this.host),
			this.scroller,
			this.drawing,
		);
		// The cursor announces its own disposal, so the score can let go without the cursor
		// having to know who is holding it.
		cursor.events.on('dispose', () => this.cursors.delete(cursor));
		this.cursors.add(cursor);
		return cursor;
	}

	/** Compose editing input, written/layout navigation, selection visuals and scrolling.
	 * Throws for a score rendered from a snapshot: editing needs the document. */
	createEditingController(
		editor: EditingSession,
		opts: EditingControllerOptions = {},
	): EditingController {
		if (this.snapshots && !this.snapshots.hasDocument) {
			throw new Error(
				'vexml: a score rendered from a snapshot has no document to edit; render the MusicXML',
			);
		}
		const view =
			opts.view ??
			(opts.selection === false
				? new NoopEditingView()
				: new SelectionOverlay(
						// Lazy: a viewer that never edits never pays for two score-sized canvases.
						new LazyLayer(this.host, 'background'),
						{
							paperColor: () => this.host.paperColor?.() ?? '#fff',
							setGlyphColors: this.host.setGlyphColors
								? (entries) => this.host.setGlyphColors?.('selection', entries)
								: undefined,
							...opts.selection,
						},
						// Keep selected glyphs and the cursor outline above hover coloring.
						new LazyLayer(this.host, 'content', 2),
					));
		const controller = new EditingController(
			editor,
			{
				elements: this.elements,
				navigator: new EditingNavigator(editor, new ScoreEditingLayout(this)),
				events: this.events,
				dom: this.host.dom,
				scroller: this.scroller,
				view,
				setVoiceFocus: (focus) => this.setVoiceFocus(focus),
				getVoiceFocus: () => this.getVoiceFocus(),
			},
			opts,
		);
		controller.events.on('dispose', () => this.editors.delete(controller));
		this.editors.add(controller);
		return controller;
	}

	/* vexml's default cursor visual: a full per-system-height vertical bar on music and inside gap
	 * measures (paired with a configurable soft sweep wash inside gaps), moved as DOM boxes rather
	 * than repainted. Hand it to a cursor with cursor.sync(playhead). Style it with
	 * `color`/`widthPx`/`gapWash`/`gapMode`, or implement CursorView for your own. */
	createPlayhead(opts?: PlayheadOptions): Playhead {
		return new Playhead(this.host.createMarker(1), {
			...opts,
			gapMarkers: () => ({
				tint: this.host.createMarker(0),
				track: this.host.createMarker(0),
				rail: this.host.createMarker(0),
			}),
		});
	}

	/** A recording of this score that `render` turns back into the same Score, without parsing,
	 * laying out or drawing it: plain data to cache as JSON. It holds the engraving, the elements
	 * and the timeline, not the document, so a score rendered from it can't be edited and its
	 * elements' getSources() are empty. A score rendered from a snapshot hands back that same
	 * snapshot object. Encoding is paid here, on the first call and every call after. */
	snapshot(): ScoreSnapshot {
		if (!this.snapshots) {
			throw new Error('vexml: this score has nothing to snapshot');
		}
		// A snapshot holds the whole engraving: a progressive render draws the rest now.
		this.drawing.drawAll();
		return this.snapshots.snapshot();
	}

	/** Whether every system is drawn: true from the start unless the render is progressive
	 * (see Config.progressive), then once the last slice lands. */
	isComplete(): boolean {
		return this.drawing.isComplete();
	}

	/** Resolves once every system is drawn (at once for a score drawn whole). Await it before
	 * reading geometry across the whole score. Never settles for a score disposed first. */
	whenComplete(): Promise<void> {
		return this.drawing.whenComplete();
	}

	/* Total playback time of the score, repeats and voltas expanded. */
	getDurationMs(): number {
		return this.sequence.getDurationMs();
	}

	/* Total playback length in quarter-note beats, repeats and voltas expanded. */
	getDurationBeats(): number {
		return this.sequence.getDurationBeats();
	}

	/* The total number of measures in document order (not repeat-expanded). */
	getMeasureCount(): number {
		return this.sequence.getMeasureCount();
	}

	/* The document measure index playing at `ms` (before the first onset clamps to 0). */
	getMeasureIndexAtMs(ms: number): number {
		return this.sequence.getMeasureIndexAtMs(ms);
	}

	/* The document measure index playing at `beats` (before the first onset clamps to 0). */
	getMeasureIndexAtBeats(beats: number): number {
		return this.sequence.getMeasureIndexAtBeats(beats);
	}

	/** The playback timeline, for callers that schedule audio themselves. */
	getSequence(): Sequence {
		return this.sequence;
	}

	/* The rendered gap measures (see Config.gaps), in the same order they were passed:
	 * gaps[i] in is getGaps()[i] out, so callers join by position to sync media. */
	getGaps(): readonly GapInfo[] {
		return this.gaps;
	}

	/* Every element built for this score: enumeration by kind plus spatial queries (at/within).
	 * The same identities pointer events and the playback timeline report. */
	getElements(): ElementIndex {
		return this.elements;
	}

	/* The musical axis: document-scoped parts, each Part -> Measure -> Voice -> Note. */
	getParts(): Part[] {
		return this.elements.parts();
	}

	/* The layout axis: one System per engraved line, each System -> MeasureBox, top to bottom. In
	 * a progressive render, the systems not yet drawn are a forecast: their count and measures
	 * can change until the `draw` event names them. */
	getSystems(): System[] {
		return this.elements.systems();
	}

	/* The pages of a score rendered with a paged layout, top to bottom; none for any other layout.
	 * Each draws itself on its own canvas (see Page.toBlob). */
	getPages(): Page[] {
		return [...this.pages];
	}

	/* The playback time at a score-space point (jump-aware: a repeated spot maps to its first pass),
	 * or null on empty space. Hit-tests the point, then interpolates the exact time/beat under it:
	 * a note/fret within its onset step, a measure across its full width (see Sequence.resolveX). The
	 * `step*` fields are the closest onset (the step the point lands in), for snap-to-note callers. */
	getTimeAt(point: { x: number; y: number }): {
		ms: number;
		beat: number;
		stepMs: number;
		stepBeat: number;
		stepIndex: number;
	} | null {
		const range = this.stepRangeAt(point);
		if (!range) {
			return null;
		}
		const resolved = this.sequence.resolveX(point.x, range.start, range.end);
		const step = resolved && this.sequence.getStep(resolved.stepIndex);
		if (!resolved || !step) {
			return null;
		}
		return {
			ms: this.sequence.beatsToMs(resolved.beat),
			beat: resolved.beat,
			stepMs: step.startMs,
			stepBeat: step.startBeat,
			stepIndex: resolved.stepIndex,
		};
	}

	// The step range an element spans: a note/fret is its single onset step; a measure is its first
	// occurrence's contiguous run, so a point maps across the whole bar. Walk all elements under the
	// point so clicks on non-timing overlays (such as a multi-measure rest bar or repeat marking)
	// fall through to the underlying measure.
	private stepRangeAt(point: {
		x: number;
		y: number;
	}): { start: number; end: number } | null {
		for (const target of this.elements.allAt(point)) {
			if (target instanceof Note || target instanceof TabPosition) {
				const note = target instanceof Note ? target : target.getNote();
				const index = this.sequence.getFirstStepOfNote(note);
				return index !== null
					? { start: index, end: index }
					: this.sequence.getStepRangeOfMeasure(note.getMeasure().getIndex());
			}
			if (target instanceof Measure || target instanceof Barline) {
				const measure =
					target instanceof Measure ? target : target.getMeasure();
				return this.sequence.getStepRangeOfMeasure(measure.getIndex());
			}
			if (target instanceof MeasureBox) {
				return this.sequence.getStepRangeOfMeasure(target.getIndex());
			}
		}
		return null;
	}

	dispose(): void {
		this.disposer.dispose();
	}

	// Take on another render of a live score's document: this stays the caller's handle, and the
	// cursors and editing controllers made on it follow after `render` fires (each keeps its time
	// or its session's document selection, resolved again here). Hover is tested again last.
	private swap(change: RenderChange): void {
		const { render } = change;
		this.elements = render.elements;
		this.sequence = render.sequence;
		this.gaps = render.gaps;
		this.pages = render.pages;
		this.snapshots = render.snapshots;
		// Before the cursors and controllers follow, so a listener lets go of what it holds of the
		// old render (lit notes, sounding voices) and their changes then land on the new one.
		this.dispatcher.dispatch('render', {
			stepId: change.stepId,
			cached: change.cached,
		});
		for (const cursor of this.cursors) {
			cursor.rebind(render.sequence);
		}
		for (const editor of this.editors) {
			editor.rebind(render.elements);
		}
		if (this.listening.get('hover')) {
			this.recomputeHover();
		} else {
			this.hovered = null;
		}
	}

	private unbindAll(): void {
		for (const handlers of this.bound.values()) {
			for (const [domType, handler] of handlers) {
				this.sourceOf(domType).removeEventListener(domType, handler);
			}
		}
		this.bound.clear();
		this.unlistenScroll?.();
		this.unlistenScroll = null;
	}

	// Count a new subscriber to a type, binding its source if it's the first, and hand back the
	// matching release. The release is guarded because it can be reached twice (a caller keeping
	// its unlisten around, or a `once` listener that already fired), and the count must move once.
	private retain(type: keyof ScoreEventMap): () => void {
		const count = this.listening.get(type) ?? 0;
		this.listening.set(type, count + 1);
		if (count === 0) {
			this.bind(type);
		}
		let released = false;
		return () => {
			if (released) {
				return;
			}
			released = true;
			const left = (this.listening.get(type) ?? 1) - 1;
			this.listening.set(type, left);
			if (left === 0) {
				this.unbind(type);
			}
		};
	}

	// Attach the underlying source for a Score event on its first subscriber. Pointer events
	// hit-test the point under them; scroll carries the new offset; hover tracks the element under
	// the pointer (recomputed on move/down/leave and scroll); resize is already observed from
	// construction (for the layers), so there's nothing to bind here.
	private bind(type: keyof ScoreEventMap): void {
		switch (type) {
			case 'resize':
			case 'draw':
			case 'complete':
			case 'render':
				return;
			case 'scroll': {
				this.listen(type, 'scroll', (native) => {
					this.dispatcher.dispatch('scroll', { ...this.host.scroll, native });
				});
				return;
			}
			case 'hover': {
				const track: EventListener = (native) => {
					const pointer = native as PointerEvent;
					// A finger has no hover: a touch drag would light a halo under the finger, and
					// the halo's layer is a score-sized canvas iOS can't spare.
					if (pointer.pointerType === 'touch') {
						return;
					}
					this.lastClient = { x: pointer.clientX, y: pointer.clientY };
					this.recomputeHover();
				};
				this.listen(type, 'pointermove', track);
				this.listen(type, 'pointerdown', track);
				// Clear on leave and on cancel: a touch pointer ceases to exist on lift (pointerleave
				// follows pointerup) or when the UA steals the gesture to scroll (pointercancel): drop
				// the stale position so a momentum-scroll recompute doesn't relight a phantom target.
				const clear: EventListener = () => {
					this.lastClient = null;
					this.recomputeHover();
				};
				this.listen(type, 'pointerleave', clear);
				this.listen(type, 'pointercancel', clear);
				this.unlistenScroll = this.host.events.on('scroll', () =>
					this.recomputeHover(),
				);
				return;
			}
			case 'dblclick':
			case 'contextmenu': {
				this.listen(type, type, (native) => {
					const mouse = native as MouseEvent;
					const point = this.host.toScoreSpace(mouse.clientX, mouse.clientY);
					this.dispatcher.dispatch(type, {
						target: this.targetAt(mouse.clientX, mouse.clientY, point),
						point,
						native: mouse,
					});
				});
				return;
			}
			default: {
				this.listen(type, type, (native) => {
					const pointer = native as PointerEvent;
					const point = this.host.toScoreSpace(
						pointer.clientX,
						pointer.clientY,
					);
					this.dispatcher.dispatch(type, {
						target: this.targetAt(pointer.clientX, pointer.clientY, point),
						point,
						native: pointer,
					});
				});
			}
		}
	}

	// Detach the underlying source when the last subscriber for a Score event leaves. Resize stays
	// observed (it serves the layers), so it's a no-op here.
	private unbind(type: keyof ScoreEventMap): void {
		if (
			type === 'resize' ||
			type === 'draw' ||
			type === 'complete' ||
			type === 'render'
		) {
			return;
		}
		const handlers = this.bound.get(type);
		if (handlers) {
			for (const [domType, handler] of handlers) {
				this.sourceOf(domType).removeEventListener(domType, handler);
			}
			this.bound.delete(type);
		}
		if (type === 'hover') {
			this.unlistenScroll?.();
			this.unlistenScroll = null;
			this.hovered = null;
			this.lastClient = null;
		}
	}

	private listen(
		type: keyof ScoreEventMap,
		domType: string,
		handler: EventListener,
	): void {
		this.sourceOf(domType).addEventListener(domType, handler);
		const handlers = this.bound.get(type) ?? [];
		handlers.push([domType, handler]);
		this.bound.set(type, handlers);
	}

	// Native scroll doesn't bubble to `dom`, so it binds on the element that actually scrolls.
	private sourceOf(domType: string): EventTarget {
		return domType === 'scroll' ? this.host.scrollTarget : this.host.dom;
	}

	// The element under a pointer, unless something covering the score (a sticky fold) is.
	private targetAt(
		clientX: number,
		clientY: number,
		point: { x: number; y: number },
	): ReturnType<ElementIndex['at']> {
		return this.host.obscures(clientX, clientY)
			? null
			: this.elements.at(point);
	}

	// Re-hit-test the last pointer position and emit hover only when the element changes, so a
	// scroll or a move within the same element stays quiet, but sliding onto/off an element fires.
	private recomputeHover(): void {
		const client = this.lastClient;
		const point = client ? this.host.toScoreSpace(client.x, client.y) : null;
		const target =
			client && point ? this.targetAt(client.x, client.y, point) : null;
		if (target !== this.hovered) {
			this.hovered = target;
			this.dispatcher.dispatch('hover', { target, point });
		}
	}
}
