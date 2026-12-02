import { GuitarProParser, MDOMParser, type MDocument } from '@stringsync/mdom';
import {
	type ConfigInput,
	EditingSession,
	renderLive,
} from '@stringsync/vexml';
import { Disposer, type Resource } from 'core/disposable';
import { messageOf } from 'core/error';
import { Dispatcher, type Eventful } from 'core/events';
import { SystemClock } from 'core/time';
import {
	type DocumentFormat,
	DocumentSource,
	type Fixtures,
} from './document-source';
import { EditingVoices } from './editing-voices';
import { InstrumentController } from './instrument-controller';
import { LoupeSettings } from './loupe-settings';
import { NoteEditing } from './note-editing';
import { RenderConfig } from './render-config';
import { RenderGuard } from './render-guard';
import { type ScoreMode, ScoreSession } from './score-session';

type SiteModelEvents = { changed: undefined };

/*
 * The playground's model: what to render, how to render it, what came out, and the synth that
 * sounds it. The component reads projections of this and calls its methods; nothing about the
 * interaction is modeled in React.
 *
 * The parts are separate objects because they are separately readable (the config panel does not
 * care about playback), but the render itself is the seam that binds them, so it lives here: a
 * render is driven by the document and the applied config, and produces the session everything
 * downstream reads.
 */
export class SiteModel implements Eventful<SiteModelEvents>, Resource {
	private readonly dispatcher = new Dispatcher<SiteModelEvents>();
	readonly events = this.dispatcher.events;

	readonly config = new RenderConfig();
	readonly loupe = new LoupeSettings();
	readonly document: DocumentSource;
	readonly instrument: InstrumentController;

	/* The live score and everything happening to it, or null before the first render lands. */
	session: ScoreSession | null = null;
	/* The last render's failure message, or null. */
	error: string | null = null;
	/* False until the first render settles, one way or the other; drives the loading overlay. */
	initialized = false;
	rendering = false;

	private readonly disposer = new Disposer();
	// Bumped per render request. A render that resolves after a newer one started is dropped, so a
	// late score never leaks a canvas into a container a newer render already owns.
	private generation = 0;
	private mode: ScoreMode = 'view';
	private editorDisposer = new Disposer();
	private sessionDisposer = new Disposer();
	noteEditing: NoteEditing | null = null;
	editorVersion = 0;
	private editingSource: {
		input: string | Blob;
		voices: EditingVoices;
	} | null = null;

	// What the live session was rendered into and with, so an edit's text coming back as the
	// input is told from a change that needs a new render (a config, the scroll box).
	private shown: {
		container: HTMLDivElement;
		config: ConfigInput;
		scrollContainer: HTMLElement | null;
	} | null = null;

	private readonly clock = new SystemClock();
	private readonly guard: RenderGuard;
	// A re-render swaps in a new session, so what the old one was doing is handed to the new one:
	// where its cursor was (same document only) and whether to play once it lands. playOnRender
	// also holds a Play pressed mid-render, when there is no session to press it on.
	private resumeMs: number | null = null;
	private playOnRender = false;

	constructor(fixtures: Fixtures, storage: Storage) {
		this.document = new DocumentSource(fixtures, storage);
		this.guard = new RenderGuard(storage);
		this.instrument = new InstrumentController(storage);
		this.disposer.use(this.config);
		this.disposer.use(this.loupe);
		this.disposer.defer(() => this.editorDisposer.dispose());
		this.disposer.use(this.document);
		this.disposer.use(this.instrument);
		this.disposer.use(this.dispatcher);
		this.disposer.defer(() => this.disposeSession());
		// Every part's change is the model's change, so a component reads one object.
		for (const part of [
			this.config,
			this.document,
			this.instrument,
			this.loupe,
		]) {
			this.disposer.defer(
				part.events.on('changed', () => this.dispatcher.dispatch('changed')),
			);
		}
	}

	/* Open the saved score, holding it back if the last session never finished rendering. */
	restore(opts: RestoreOptions = {}): Promise<void> {
		return this.document.restore({
			reset: opts.reset,
			unfinished: this.guard.tripped,
		});
	}

	/*
	 * Draw a document into `container`, replacing whatever was there. Safe to call on every change:
	 * a render superseded before it resolves is discarded rather than mounted.
	 *
	 * What to draw is passed in rather than read off this model, so the caller's effect names every
	 * input it re-renders on.
	 */
	async renderInto(
		container: HTMLDivElement,
		opts: RenderIntoOptions,
	): Promise<void> {
		const { input, format, config, scrollContainer } = opts;
		if (input == null) {
			return;
		}
		// An edit's own text coming back: the live score already shows it, on the same stage.
		if (
			this.session &&
			this.shown?.container === container &&
			this.shown.config === config &&
			this.shown.scrollContainer === scrollContainer &&
			this.editingSource?.input === input
		) {
			return;
		}
		this.shown = null;
		const at = ++this.generation;
		this.rendering = true;
		const sameDocument = this.editingSource?.input === input;
		// With no session, a superseded render already took the handoff (or there is none).
		if (this.session) {
			this.resumeMs = sameDocument ? this.session.timeMs : null;
			this.playOnRender =
				sameDocument && (this.session.playing || this.session.isLoading());
		} else if (!sameDocument) {
			this.resumeMs = null;
		}
		const scrollElement = scrollContainer ?? container;
		const scrollTop = sameDocument ? scrollElement.scrollTop : 0;
		const scrollLeft = sameDocument ? scrollElement.scrollLeft : 0;
		const focused = container === container.ownerDocument.activeElement;
		// render() appends a fresh managed canvas, so the previous score has to go first or the
		// canvases stack.
		this.disposeSession();
		this.error = null;
		this.dispatcher.dispatch('changed');
		const start = this.clock.now();
		this.guard.begin(at);
		try {
			let voices =
				this.editingSource?.input === input ? this.editingSource.voices : null;
			if (!voices) {
				const document = await this.parse(input, format);
				if (at !== this.generation) {
					return;
				}
				this.editorDisposer.dispose();
				this.editorDisposer = new Disposer();
				const editor = new EditingSession(document);
				voices = new EditingVoices(editor);
				this.editingSource = { input, voices };
				this.noteEditing = new NoteEditing(editor);
				this.editorVersion++;
				this.editorDisposer.defer(() => document.history.dispose());
				this.editorDisposer.use(editor);
				this.editorDisposer.use(this.noteEditing);
				this.editorDisposer.defer(
					this.noteEditing.events.on('changed', () =>
						this.dispatcher.dispatch('changed'),
					),
				);
				this.editorDisposer.defer(
					editor.events.on('documentchange', () => {
						const xml = this.noteEditing?.serialize();
						if (xml === undefined || !this.editingSource) {
							return;
						}
						this.editingSource.input = xml;
						this.document.acceptEdit(xml);
					}),
				);
			}
			// Live: edits, undo and redo show on this score in place (see renderLive), so the
			// documentchange above only saves the text; it never brings a render back here.
			const score = await renderLive(
				voices.editor.document,
				container,
				scrollContainer
					? { ...config, height: null, maxHeight: null, scrollContainer }
					: config,
			);
			if (at !== this.generation) {
				score.dispose();
				return;
			}
			const mobileTouchAction =
				config.layout?.type === 'panoramic' ? 'auto' : 'pan-y pinch-zoom';
			this.session = new ScoreSession(
				score,
				container,
				this.instrument,
				voices,
				this.loupe,
				this.mode,
				scrollContainer ? mobileTouchAction : 'none',
			);
			this.sessionDisposer.use(this.session);
			this.sessionDisposer.defer(
				this.session.events.on('changed', () =>
					this.dispatcher.dispatch('changed'),
				),
			);
			this.session.cursor.cancelScroll();
			scrollElement.scrollTop = scrollTop;
			scrollElement.scrollLeft = scrollLeft;
			if (this.resumeMs !== null) {
				this.session.seekMs(this.resumeMs);
			}
			if (this.playOnRender) {
				this.session.resume();
			}
			if (focused) {
				container.focus({ preventScroll: true });
			}
			this.shown = { container, config, scrollContainer };
			this.config.reportRenderMs(this.clock.now().subtract(start).ms);
		} catch (e: unknown) {
			if (at !== this.generation) {
				return;
			}
			this.error = messageOf(e);
			this.config.reportRenderMs(null);
		} finally {
			this.guard.end(at);
			if (at === this.generation) {
				this.resumeMs = null;
				this.playOnRender = false;
				this.initialized = true;
				this.rendering = false;
				this.dispatcher.dispatch('changed');
			}
		}
	}

	dispose(): void {
		this.generation++;
		this.disposer.dispose();
	}

	get editor(): EditingSession | null {
		return this.editingSource?.voices.editor ?? null;
	}

	/*
	 * Start or stop playback. Mid-render there is no session, so the press is held for the one
	 * about to land rather than lost.
	 */
	togglePlay(): void {
		if (this.session) {
			this.session.togglePlay();
			return;
		}
		this.playOnRender = !this.playOnRender;
		if (this.playOnRender) {
			// Load inside the press, so its resume() is what lets the audio start.
			this.instrument.preload();
		}
		this.dispatcher.dispatch('changed');
	}

	/* A play is waiting on the instrument, or on a render to play it through. */
	isPlayPending(): boolean {
		return this.session ? this.session.isLoading() : this.playOnRender;
	}

	get currentMode(): ScoreMode {
		return this.session?.mode ?? this.mode;
	}

	setMode(mode: ScoreMode): void {
		this.mode = mode;
		this.session?.setMode(mode);
		this.dispatcher.dispatch('changed');
	}

	private disposeSession(): void {
		this.mode = this.session?.mode ?? this.mode;
		this.sessionDisposer.dispose();
		this.sessionDisposer = new Disposer();
		this.session = null;
	}

	private parse(
		input: string | Blob,
		format: DocumentFormat,
	): Promise<MDocument> {
		// Text is MusicXML whatever the format says: every entry point that produces text sets
		// the format back to 'musicxml', and only an upload can be a Guitar Pro archive.
		if (typeof input === 'string') {
			return Promise.resolve(new MDOMParser().parseFromString(input));
		}
		if (format === 'guitar-pro') {
			// Bends, harmonics, slides, lyrics and chord diagrams throw by default, and a Guitar
			// Pro file without any of them is the exception. A playground that refuses most real
			// files is worse than one that draws the notation it understands, so drop the rest.
			return new GuitarProParser().parseFromBlob(input, {
				unsupported: 'omit',
			});
		}
		return new MDOMParser().parseFromBlob(input);
	}
}

export interface RenderIntoOptions {
	/* MusicXML text, or an .mxl or .gp Blob. Null renders nothing. */
	input: string | Blob | null;
	/* Which parser `input` needs; it is a Blob for anything but 'musicxml'. */
	format: DocumentFormat;
	config: ConfigInput;
	scrollContainer: HTMLElement | null;
}

export interface RestoreOptions {
	/* Forget the saved score and open the default example. */
	reset?: boolean;
}
