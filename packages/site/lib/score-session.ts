import type {
	CursorController,
	EditingController,
	EditingKey,
	EditingSession,
	Element,
	Loupe,
	Marker,
	Playhead,
	Score,
} from '@stringsync/vexml';
import { Note, TabPosition } from '@stringsync/vexml';
import { AnimationLoop, type Frame, raf } from 'core/browser';
import { Disposer, type Resource } from 'core/disposable';
import { Dispatcher, type Eventful, type Events } from 'core/events';
import { Duration, SystemClock, SystemTimer } from 'core/time';
import {
	ACTIVE_COLOR,
	CURSOR_COLOR,
	CURSOR_WIDTH_PX,
	DRAG_HOLD_MS,
	DRAG_SLOP_PX,
	HALO_COLOR,
	HOVER_COLOR,
	KNOB_DIAMETER_PX,
	SELECTION_OUTLINE_COLOR,
} from './constants';
import type { EditingVoices } from './editing-voices';
import { formatPitch } from './format';
import type { Instrument } from './instrument';
import type { LoupeSettings } from './loupe-settings';
import { PlayheadFollow } from './playhead-follow';
import { SiteEditingBindings } from './site-editing-bindings';
import { SiteVoices } from './site-voices';

type ScoreTouchAction = 'none' | 'pan-y pinch-zoom' | 'auto';

export type ScoreMode = 'view' | 'edit';

/* Where a session finds the instrument to sound notes on, read at each note: the user can switch
 * instruments while a score is open. Null when there is none to play. */
export interface InstrumentSource {
	current(): Instrument | null;
}

type ScoreSessionEvents = {
	/* Anything a component reads has moved: time, playing, selection, duration. */
	changed: undefined;
};

/*
 * Everything that happens to a rendered score while the user is looking at it: playback position,
 * which notes are sounding and which voices are sounding them, which note is hovered, and
 * the selected document note.
 *
 * One session owns one Score. Disposing it detaches every listener, releases every voice, and
 * disposes the score.
 */
export class ScoreSession implements Eventful<ScoreSessionEvents>, Resource {
	// Playback and hover share decoration state: a note's cursor
	// color and its hover halo share a single color channel, and a voice has to be released exactly
	// when its note leaves the sounding set. Splitting them would mean each half reaching into the
	// other.
	private readonly dispatcher = new Dispatcher<ScoreSessionEvents>();
	readonly events = this.dispatcher.events;

	readonly cursor: CursorController;
	// A live score's length moves with its edits (see the 'render' listener).
	durationMs: number;
	readonly editing: EditingController;
	private readonly follower: PlayheadFollow;
	private readonly playhead: Playhead;
	// While the notation is dragged: a round handle on the playhead's top, and a magnifier
	// anchored above the playhead so a finger doesn't hide what it's scrubbing.
	private readonly knob: Marker;
	// Null while the settings turn the loupe off.
	private loupe: Loupe | null = null;
	// Where the press went down (client px), until it lifts.
	private press: { x: number; y: number } | null = null;
	// Leave playback alone while a touch could still turn into a native scroll.
	private touchPress: {
		id: number;
		x: number;
		y: number;
		moved: boolean;
	} | null = null;
	// Whether the press has moved past the slop, or been held, into a drag: a tap never shows the
	// knob or loupe.
	private dragging = false;
	// The pending hold that turns a still press into a drag.
	private hold: Resource | null = null;
	// The dragging pointer's height (score px): the loupe magnifies the staff the pointer is on.
	private pointerY = 0;
	// Where the playhead bar last landed (score px), for the knob and the loupe.
	private bar: { x: number; y: number; w: number; h: number } | null = null;
	// CSS px per score px: the score shrinks to fit a narrow container, and the playhead and knob
	// are sized to hold their on-screen size through it.
	private scale = 1;
	timeMs = 0;
	playing = false;
	// Play was pressed but the instrument is still loading, so the clock has not started.
	private loading = false;
	// Bumped by every stop, so a load that settles after a pause (or a later play) starts nothing.
	private attempt = 0;

	private readonly disposer = new Disposer();
	private readonly timer = new SystemTimer();
	private readonly clock = new SystemClock();
	private readonly loop = new AnimationLoop(this.clock);
	// Every frame of a drag calls beginSeek, so the flag latches the gesture: the second frame
	// would otherwise read the state the first one just paused and forget a resume was owed.
	private seeking = false;
	private resumeAfterSeek = false;
	// Whether the open scrub scrolls to keep the cursor in view as it moves. The seek bar's does;
	// a notation drag's doesn't, since the cursor is already under the finger and scrolling would
	// slide a different system under it, seeking there and scrolling again.
	private followSeek = false;
	// A scrub moves the cursor at most once per frame: touch moves arrive at up to 120Hz, and each
	// seek repaints note colors on a score-sized canvas. Only the latest seek of a frame runs.
	private pendingSeek: (() => void) | null = null;
	private seekFrame: Frame | null = null;
	// The notes currently sounding, so a change can tell what newly started and what stopped.
	private readonly lit = new Set<Note>();
	// Sounding voices and pedal controllers for the current rendered score.
	private voices: SiteVoices;
	private hovered: Element | null = null;
	// The note whose halo is lit, so the next move can turn it back off.
	private halo: Note | null = null;

	constructor(
		readonly score: Score,
		private readonly container: HTMLDivElement,
		private readonly instrument: InstrumentSource,
		readonly editingVoices: EditingVoices,
		private readonly loupeSettings: LoupeSettings,
		public mode: ScoreMode,
		private readonly viewTouchAction: ScoreTouchAction,
	) {
		this.durationMs = score.getDurationMs();
		this.voices = new SiteVoices(
			instrument,
			this.timer,
			score.getSequence().getPedalEvents(),
		);
		this.disposer.use(this.dispatcher);
		this.disposer.use(this.loop);
		this.disposer.adopt(score, (s) => s.dispose());
		this.disposer.defer(() => this.stop());
		this.disposer.defer(() => this.seekFrame?.dispose());
		this.disposer.defer(() => this.hold?.dispose());
		this.disposer.defer(() => this.clearHighlight());

		// Headless cursor plus the built-in bar view. Page-turn scrolling: when the bar crosses out
		// of the scroll box (by moving, or the user scrolling it away), bring it back.
		this.cursor = score.createCursor();
		this.follower = new PlayheadFollow(this.cursor);
		this.playhead = score.createPlayhead({
			color: CURSOR_COLOR,
			widthPx: CURSOR_WIDTH_PX,
		});
		this.playhead.setVisible(mode === 'view');
		this.disposer.use(this.cursor.sync(this.playhead));
		this.knob = score.createMarker(1);
		this.applyLoupe();
		this.watch(this.loupeSettings.events, 'changed', () => this.applyLoupe());
		this.disposer.defer(() => this.loupe?.dispose());
		this.rescale();
		this.watch(this.score.events, 'resize', () => this.rescale());
		this.watch(this.cursor.events, 'visibility', (e) => {
			if (!e.fullyVisible) {
				this.follower.update(this.playing);
			}
		});
		// The loop only runs between start() and stop(), so a frame here means playing.
		this.watch(this.loop.events, 'frame', ({ dt }) => {
			const next = this.cursor.getTimeMs() + dt.ms;
			if (next >= this.durationMs) {
				this.cursor.seekMs(this.durationMs);
				this.stop();
				return;
			}
			this.cursor.seekMs(next);
		});

		this.watch(this.cursor.events, 'change', (e) => {
			this.timeMs = e.timeMs;
			this.bar = e.position.rect;
			this.placeDragAids();
			this.paint(this.mode === 'view' || this.playing ? e.highlighted : []);
			// Advance pedal releases, release stopped notes, transfer ties, advance pedal depresses,
			// then attack started ones (only while playing, so seeking and scrubbing stay silent).
			if (this.playing) {
				const stepStartMs =
					this.score.getSequence().getStep(e.index)?.startMs ?? e.timeMs;
				const boundaryMs =
					e.stopped.length > 0 || e.started.length > 0 ? stepStartMs : e.timeMs;
				this.voices.advancePedalsBeforeRelease(e.timeMs, boundaryMs);
				for (const n of e.stopped) {
					this.voices.release(n);
				}
				this.voices.sustain(e.active, e.sustained);
				this.voices.advancePedalsAfterRelease(e.timeMs);
				for (const n of e.started) {
					this.attack(n, e.index);
				}
			} else {
				for (const n of e.stopped) {
					this.voices.release(n);
				}
			}
			this.follower.update(this.seeking && this.followSeek);
			this.dispatcher.dispatch('changed');
		});

		// The live score swapped in its document's next render: the notes held here are the old
		// render's, so release their voices and rebuild pedal tracking for the new render. The
		// cursor's change on the new render follows and lights what sounds there.
		this.watch(this.score.events, 'render', () => {
			this.durationMs = score.getDurationMs();
			this.voices.releaseAll();
			this.voices = new SiteVoices(
				this.instrument,
				this.timer,
				this.score.getSequence().getPedalEvents(),
			);
			this.lit.clear();
			this.halo = null;
			this.hovered = null;
			this.dispatcher.dispatch('changed');
		});
		this.watch(this.score.events, 'hover', (e) => {
			this.hovered = e.target;
			this.apply();
		});
		this.editing = score.createEditingController(this.editor, {
			enabled: false,
			bindings: new SiteEditingBindings(),
			selection: { color: CURSOR_COLOR, focusColor: SELECTION_OUTLINE_COLOR },
			allowDeselect: false,
		});
		this.watch(this.editor.events, 'voicechange', () =>
			this.dispatcher.dispatch('changed'),
		);
		this.watch(this.editing.events, 'change', () =>
			this.dispatcher.dispatch('changed'),
		);

		// A mouse can seek immediately. A finger on a phone waits for a tap or a horizontal
		// gesture in stacked notation so the browser gets first claim on a swipe.
		this.watch(this.score.events, 'pointerdown', (e) => {
			if (
				this.mode !== 'view' ||
				e.native.button !== 0 ||
				!e.native.isPrimary
			) {
				return;
			}
			if (this.viewTouchAction !== 'none' && e.native.pointerType === 'touch') {
				this.touchPress = {
					id: e.native.pointerId,
					x: e.native.clientX,
					y: e.native.clientY,
					moved: false,
				};
				return;
			}
			this.container.focus({ preventScroll: true });
			this.container.setPointerCapture(e.native.pointerId);
			this.beginSeek({ follow: false });
			this.scrub(() => this.seekTo(e.point));
			this.press = { x: e.native.clientX, y: e.native.clientY };
			this.hold?.dispose();
			this.hold = this.timer.setTimeout(() => {
				this.hold = null;
				this.dragging = true;
				this.placeDragAids();
			}, Duration.ms(DRAG_HOLD_MS));
			this.magnify(e.point, e.native);
		});
		this.watch(this.score.events, 'pointermove', (e) => {
			if (
				this.mode !== 'view' ||
				e.native.buttons !== 1 ||
				!e.native.isPrimary
			) {
				return;
			}
			if (this.viewTouchAction !== 'none' && e.native.pointerType === 'touch') {
				const press = this.touchPress;
				if (press?.id !== e.native.pointerId) {
					return;
				}
				const across = Math.abs(e.native.clientX - press.x);
				const down = Math.abs(e.native.clientY - press.y);
				if (!press.moved && Math.hypot(across, down) >= DRAG_SLOP_PX) {
					press.moved = true;
					if (this.viewTouchAction === 'pan-y pinch-zoom' && across > down) {
						this.container.setPointerCapture(e.native.pointerId);
						this.press = press;
					}
				}
				if (!this.press) {
					return;
				}
			}
			this.beginSeek({ follow: false });
			this.scrub(() => this.seekTo(e.point));
			this.magnify(e.point, e.native);
		});
		this.watch(this.score.events, 'pointerup', (e) => {
			if (this.mode !== 'view' || !e.native.isPrimary) {
				return;
			}
			const press = this.touchPress;
			if (
				press?.id === e.native.pointerId &&
				!press.moved &&
				Math.hypot(e.native.clientX - press.x, e.native.clientY - press.y) <
					DRAG_SLOP_PX
			) {
				this.beginSeek({ follow: false });
				this.scrub(() => this.seekTo(e.point));
			}
			this.endSeek();
		});
		// A drag released off the score never reaches the score's own pointerup, so the window's
		// is what guarantees the gesture closes. endSeek does nothing when none is open.
		const onPointerUp = (e: PointerEvent) => {
			if (e.isPrimary) {
				this.endSeek();
			}
		};
		window.addEventListener('pointerup', onPointerUp);
		window.addEventListener('pointercancel', onPointerUp);
		this.disposer.defer(() =>
			window.removeEventListener('pointercancel', onPointerUp),
		);
		this.disposer.defer(() =>
			window.removeEventListener('pointerup', onPointerUp),
		);

		if (mode === 'edit' && !this.editor.getFocus()) {
			this.selectAtPlayhead();
		}
		this.updateMode();
	}

	get editor(): EditingSession {
		return this.editingVoices.editor;
	}

	selectVoice(value: string): void {
		const voice = this.editingVoices.options.find(
			(option) => option.value === value,
		);
		if (voice) {
			this.editing.selectVoice(voice);
		}
	}

	get selectionDescription(): string {
		const focus = this.editor.getFocus();
		if (!focus) {
			return 'No selection';
		}
		const pitch = focus.pitch;
		let label = focus.isRest ? 'R' : 'Unpitched note';
		if (pitch) {
			label = formatPitch(pitch);
		}
		return `${label} · Measure ${focus.measure.number} · Beat ${focus.measureBeat === null ? '?' : focus.measureBeat + 1} · Voice ${focus.voice}`;
	}

	handleKey(key: EditingKey | string, shiftKey = false): boolean {
		const input =
			typeof key === 'string'
				? { key, shiftKey, altKey: false, ctrlKey: false, metaKey: false }
				: key;
		return this.editing.handleKey(input);
	}

	setMode(mode: ScoreMode): void {
		if (this.mode === mode) {
			return;
		}
		this.forgetSeek();
		this.cursor.cancelScroll();
		this.mode = mode;
		if (mode === 'edit') {
			this.selectAtPlayhead();
		}
		this.updateMode();
		this.dispatcher.dispatch('changed');
	}

	private selectAtPlayhead(): void {
		const target = this.score
			.getSequence()
			.getNoteNearMs(this.cursor.getTimeMs());
		const note = target?.note.getSources()[0];
		if (note) {
			this.editor.select(note);
		}
	}

	private updateMode(): void {
		this.editing.setEnabled(this.mode === 'edit' && !this.playing);
		this.playhead.setVisible(this.mode === 'view' || this.playing);
		this.container.style.touchAction =
			this.mode === 'view' ? this.viewTouchAction : '';
		this.paint(
			this.mode === 'view' || this.playing
				? this.cursor.getHighlightedElements()
				: [],
		);
	}

	/*
	 * Start or stop the play loop. Starting from the end restarts from the top. Pressed while the
	 * instrument is loading, it cancels the pending start.
	 */
	togglePlay(): void {
		this.forgetSeek();
		if (this.playing || this.loading) {
			this.stop();
			return;
		}
		if (this.mode === 'edit') {
			const focus = this.editing.getPresentation().focus;
			const at = focus
				? this.score.getSequence().getNoteNearMs(0, { note: focus })
				: null;
			this.cursor.seekMs(at?.timeMs ?? 0);
		} else if (this.cursor.isDone()) {
			this.cursor.seekMs(0);
		}
		// Bring the cursor into view when starting (e.g. after scrolling away while paused).
		this.begin();
	}

	/*
	 * Play on from wherever the cursor is, as a session replacing a playing one does. Unlike
	 * togglePlay it never pauses and never jumps back to the start or the selection.
	 */
	resume(): void {
		this.forgetSeek();
		if (!this.playing) {
			this.begin();
		}
	}

	/* True between pressing play and the instrument being ready to sound its first note. */
	isLoading(): boolean {
		return this.loading;
	}

	/* Step to the previous onset, pausing first: stepping is a paused-only move. */
	previous(): void {
		this.stop();
		this.cursor.previous();
	}

	next(): void {
		this.stop();
		this.cursor.next();
	}

	/*
	 * Step to the first onset of the previous measure, or to the start of the current one when the
	 * cursor is somewhere inside it: the usual transport behavior, where "back" first rewinds the
	 * bar you are in. Pauses first, like the note steps.
	 */
	previousMeasure(): void {
		this.stop();
		const steps = this.score.getSequence().getSteps();
		const index = this.stepIndex();
		const start = this.measureStart(index);
		// Already parked on the downbeat, so "back" means the measure before this one.
		const target = start === index ? this.measureStart(start - 1) : start;
		const step = steps[target];
		if (step) {
			this.cursor.seekMs(step.startMs);
		}
	}

	/* Step to the first onset of the next measure in playback order, if there is one. */
	nextMeasure(): void {
		this.stop();
		const steps = this.score.getSequence().getSteps();
		const index = this.stepIndex();
		const here = steps[index]?.measureIndex;
		for (let i = index + 1; i < steps.length; i++) {
			const step = steps[i];
			if (step && step.measureIndex !== here) {
				this.cursor.seekMs(step.startMs);
				return;
			}
		}
	}

	/* Move the cursor. Inside a scrub gesture it lands on the next frame, coalesced with the
	 * gesture's other seeks. */
	seekMs(ms: number): void {
		if (this.seeking) {
			this.scrub(() => this.cursor.seekMs(ms));
		} else {
			this.cursor.seekMs(ms);
		}
	}

	/*
	 * Opens a scrub gesture. Seeking pauses, so the gesture records whether it interrupted
	 * playback and `endSeek` hands it back. Both the notation drag and the transport's seek bar
	 * go through this pair, so a drag behaves the same wherever it started. Calling it again
	 * mid-gesture is a no-op: every frame of a drag arrives here, and only the first has the
	 * pre-seek state to read. `follow` scrolls to keep the cursor in view while the gesture moves
	 * it; either way, closing the gesture brings it into view.
	 */
	beginSeek({ follow = true }: { follow?: boolean } = {}): void {
		if (this.seeking) {
			return;
		}
		this.followSeek = follow;
		// A play still waiting on the instrument is owed a resume just like a running one.
		const wasPlaying = this.playing || this.loading;
		this.stop();
		this.seeking = true;
		this.resumeAfterSeek = wasPlaying;
	}

	/* Closes the gesture, resuming if it was playing when the gesture began, and scrolls the cursor
	 * into view if the gesture left it off-screen. */
	endSeek(): void {
		this.touchPress = null;
		this.press = null;
		this.dragging = false;
		this.hold?.dispose();
		this.hold = null;
		this.placeDragAids();
		if (!this.seeking) {
			return;
		}
		this.flushSeek();
		this.seeking = false;
		this.follower.update(true);
		if (this.resumeAfterSeek) {
			this.resumeAfterSeek = false;
			this.begin();
			this.dispatcher.dispatch('changed');
		}
	}

	/* The step the cursor sits on, clamped to the first (before the first onset there is none). */
	private stepIndex(): number {
		const sequence = this.score.getSequence();
		return sequence.getStepIndexAtMs(this.cursor.getTimeMs()) ?? 0;
	}

	/*
	 * Walk back to the first step of the measure `index` is in. Measure runs are scanned rather than
	 * looked up by measure number because a repeated measure has one number and several runs, and
	 * the one wanted is whichever the cursor is playing now.
	 */
	private measureStart(index: number): number {
		const steps = this.score.getSequence().getSteps();
		const measureIndex = steps[index]?.measureIndex;
		if (measureIndex === undefined) {
			return 0;
		}
		let start = index;
		while (start > 0 && steps[start - 1]?.measureIndex === measureIndex) {
			start--;
		}
		return start;
	}

	dispose(): void {
		this.disposer.dispose();
	}

	/*
	 * Start once the instrument can sound the first note at once. Starting the clock before that
	 * leaves the first notes silent or late: the samples are still downloading, the context is
	 * still resuming, or the output device is still waking up. load() is called here,
	 * synchronously, so that its resume lands inside the user's click.
	 */
	private begin(): void {
		const instrument = this.instrument.current();
		// Already loaded: start now, so the spinner never flashes.
		if (!instrument || instrument.isLoaded()) {
			this.start();
			return;
		}
		if (this.loading) {
			return;
		}
		this.loading = true;
		const attempt = this.attempt;
		const go = () => {
			if (attempt === this.attempt) {
				this.loading = false;
				this.start();
			}
		};
		// A failed load plays silently rather than never.
		instrument.load().then(go, go);
		this.dispatcher.dispatch('changed');
	}

	// ponytail: wall-clock RAF, not an audio clock. Good enough for a demo; swap in the
	// AudioContext's currentTime if drift against the synth ever shows.
	private start(): void {
		this.playing = true;
		this.updateMode();
		this.follower.update(true);
		// The note under the cursor fired its `started` event while paused (during load or a seek),
		// so the loop, which moves within that note's duration, never sees it start. Sync active
		// pedals and attack the already-sounding notes here so resumed playback sounds accurately.
		const index = this.cursor.getIndex();
		this.voices.syncPedalsAt(this.cursor.getTimeMs());
		for (const n of this.cursor.getActiveElements()) {
			this.attack(n, index);
		}
		this.loop.start();
		this.dispatcher.dispatch('changed');
	}

	private stop(): void {
		this.loop.stop();
		// Pause, seek, the steps and dispose all cancel a start still waiting on the instrument.
		if (this.loading) {
			this.loading = false;
			this.attempt++;
			this.dispatcher.dispatch('changed');
		}
		if (!this.playing) {
			return;
		}
		this.playing = false;
		this.updateMode();
		// Cut the sounding voices and reset pedal/pitch controllers: pause, end and teardown land here.
		this.voices.releaseAll();
		this.dispatcher.dispatch('changed');
	}

	private seekTo(point: { x: number; y: number }): void {
		const at = this.score.getTimeAt(point);
		if (at) {
			this.stop();
			this.cursor.seekMs(at.ms);
		}
	}

	// Track the press, and once it has moved past the slop open the drag's visuals, magnifying
	// whichever staff the pointer is on. A tap just seeks, like the platform magnifiers.
	private magnify(point: { x: number; y: number }, native: PointerEvent): void {
		this.pointerY = point.y;
		const press = this.press;
		if (
			press &&
			Math.hypot(native.clientX - press.x, native.clientY - press.y) >=
				DRAG_SLOP_PX
		) {
			this.dragging = true;
		}
		this.placeDragAids();
	}

	// Make, retune or drop the loupe to match the settings.
	private applyLoupe(): void {
		const { enabled, ...options } = this.loupeSettings.values;
		if (!enabled) {
			this.loupe?.dispose();
			this.loupe = null;
		} else if (this.loupe) {
			this.loupe.configure(options);
		} else {
			this.loupe = this.score.createLoupe(options);
		}
	}

	// For as long as a drag lasts, cap the playhead with its handle and anchor the loupe above both,
	// so it follows the playhead rather than the raw pointer and covers neither. Any pointer gets it:
	// a finger hides what it drags, and a mouse or pen still benefits from the closer look.
	private placeDragAids(): void {
		const bar = this.bar;
		if (!this.dragging || !bar) {
			this.knob.hide();
			this.loupe?.hide();
			return;
		}
		const r = KNOB_DIAMETER_PX / 2 / this.scale;
		this.knob.show(
			{ x: bar.x - r, y: bar.y - r, w: r * 2, h: r * 2 },
			CURSOR_COLOR,
			{ radius: r },
		);
		const y = Math.min(Math.max(this.pointerY, bar.y), bar.y + bar.h);
		this.loupe?.show(
			{ x: bar.x - r, y: bar.y - r, w: r * 2, h: bar.h + r },
			{ x: bar.x, y },
		);
	}

	// Re-read the score's on-screen scale from a system's two boxes, then resize what is sized in
	// CSS px.
	private rescale(): void {
		const system = this.score.getSystems()[0];
		const width = system?.getBoundingClientRect().width ?? 0;
		this.scale = system && width > 0 ? width / system.rect.w : 1;
		this.playhead.setWidthPx(CURSOR_WIDTH_PX / this.scale);
		this.placeDragAids();
	}

	private scrub(seek: () => void): void {
		this.pendingSeek = seek;
		this.seekFrame ??= raf(this.clock, () => this.flushSeek());
	}

	// Run the frame's pending seek now (the gesture is closing, or the frame arrived).
	private flushSeek(): void {
		this.seekFrame?.dispose();
		this.seekFrame = null;
		const seek = this.pendingSeek;
		this.pendingSeek = null;
		seek?.();
	}

	/* Drops a pending resume, so an explicit play or pause is the last word on the matter. */
	private forgetSeek(): void {
		// The last position scrubbed to still counts; only the resume is dropped.
		this.flushSeek();
		this.seeking = false;
		this.resumeAfterSeek = false;
	}

	// Cursor coloring and the hover halo share one color channel, so this resolves both: hover wins
	// while a note is hovered, otherwise the active color shows, otherwise it clears.
	private recolor(n: Note): void {
		if (n === this.halo) {
			n.color.on(HOVER_COLOR);
		} else if (this.lit.has(n)) {
			n.color.on(ACTIVE_COLOR);
		} else {
			n.color.off();
		}
	}

	// Rests never enter `lit` (no pitch), so only sounding notes get the active color.
	private paint(active: readonly Note[]): void {
		const sounding = active.filter((n) => n.getPitch() !== null);
		for (const n of [...this.lit]) {
			if (!sounding.includes(n)) {
				this.lit.delete(n);
				this.recolor(n);
			}
		}
		for (const n of sounding) {
			if (!this.lit.has(n)) {
				this.lit.add(n);
				this.recolor(n);
			}
		}
	}

	// Attack one sounding note with its nominal score span and tie-forward flag.
	private attack(n: Note, stepIndex: number): void {
		const { spanMs, tiedForward } = this.noteSpan(n, stepIndex);
		this.voices.attack(n, { spanMs, tiedForward });
	}

	// Nominal score-time span of `note` starting at `stepIndex`, and whether it ties forward into
	// a continuation note in the following step.
	private noteSpan(
		note: Note,
		stepIndex: number,
	): { spanMs: number; tiedForward: boolean } {
		const sequence = this.score.getSequence();
		const steps = sequence.getSteps();
		const startStep = steps[stepIndex];
		if (!startStep) {
			return { spanMs: 0, tiedForward: false };
		}
		let endIndex = stepIndex;
		while (
			endIndex + 1 < steps.length &&
			steps[endIndex + 1]?.active.includes(note)
		) {
			endIndex++;
		}
		const lastStep = steps[endIndex];
		const spanMs = lastStep
			? Math.max(0, lastStep.endMs - startStep.startMs)
			: 0;
		const nextIndex = endIndex + 1;
		const tiedForward =
			nextIndex < steps.length &&
			!sequence.classify(endIndex, nextIndex).stopped.includes(note);
		return { spanMs, tiedForward };
	}

	// A fret marker stands in for its note, so a TabPosition target lights that note's halo rather
	// than one of its own.
	private apply(): void {
		const target = this.hovered;
		let note: Note | null = null;
		if (target instanceof Note) {
			note = target;
		} else if (target instanceof TabPosition) {
			note = target.getNote();
		}
		if (note !== this.halo) {
			const prev = this.halo;
			this.halo = note;
			prev?.halo.off();
			// recolor reads this.halo, so it is updated first: prev falls back to its active color
			// (or clears), note picks up the hover color.
			if (prev) {
				this.recolor(prev);
			}
			note?.halo.on(HALO_COLOR);
			if (note) {
				this.recolor(note);
			}
		}
		this.container.style.cursor = note ? 'pointer' : '';
		this.dispatcher.dispatch('changed');
	}

	// Subscribe for the session's lifetime, releasing on dispose. One helper serves both sources
	// now that Events is generic in its map: TypeScript infers the payload type from the source
	// and the event name.
	private watch<M extends Record<string, unknown>, K extends keyof M>(
		events: Events<M>,
		type: K,
		listener: (event: M[K]) => void,
	): void {
		this.disposer.defer(events.on(type, listener));
	}

	private clearHighlight(): void {
		this.halo?.halo.off();
		this.halo?.color.off();
		this.halo = null;
		this.container.style.cursor = '';
		this.container.style.touchAction = '';
	}
}
