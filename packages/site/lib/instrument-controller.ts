import { disposables, type Resource } from 'core/disposable';
import { Dispatcher, type Eventful } from 'core/events';
import { INSTRUMENT_KEY } from './constants';
import type { Instrument } from './instrument';
import { INSTRUMENTS, OPENING_INSTRUMENT } from './instruments';
import { MidiInstrument } from './midi-instrument';

type InstrumentControllerEvents = { changed: undefined };

/*
 * Owns the site's active instrument: which one is selected, whether it is muted, and the live
 * voice a caller plays through. Read current() for the Instrument to play, call setName() to
 * switch instruments, and setMuted() or toggleMuted() to mute. Dispose it when the site no
 * longer needs it.
 */
export class InstrumentController
	implements Eventful<InstrumentControllerEvents>, Resource
{
	private readonly dispatcher = new Dispatcher<InstrumentControllerEvents>();
	readonly events = this.dispatcher.events;

	name: string;
	muted = false;

	private instrument: Instrument;

	constructor(private readonly storage: Storage) {
		this.name = openingName(storage.getItem(INSTRUMENT_KEY));
		this.instrument = new MidiInstrument(this.name);
	}

	/* The instrument to play through. Never null, so a caller does not have to check. */
	current(): Instrument {
		return this.instrument;
	}

	/*
	 * Warm the SoundFont3 bank so the first play does not wait on it. Safe before any user gesture:
	 * the context stays suspended (Chrome logs that it "was not allowed to start", which is
	 * harmless) while the AudioWorklet and SoundFont3 finish loading, and the play click's own
	 * load() resumes it.
	 */
	preload(): void {
		this.instrument.load().catch(() => {});
	}

	/*
	 * Switches the active General MIDI program in place without rebuilding the AudioContext or
	 * re-downloading the SoundFont3 bank, so instrument swaps are instant and preserve mute state.
	 */
	setName(name: string): void {
		if (name === this.name) {
			return;
		}
		this.name = name;
		this.storage.setItem(INSTRUMENT_KEY, name);
		this.instrument.setInstrument(name);
		this.dispatcher.dispatch('changed');
	}

	setMuted(muted: boolean): void {
		if (muted === this.muted) {
			return;
		}
		this.muted = muted;
		this.instrument.setMuted(muted);
		this.dispatcher.dispatch('changed');
	}

	toggleMuted(): void {
		this.setMuted(!this.muted);
	}

	dispose(): void {
		this.instrument.dispose();
		this.dispatcher.dispose();
	}
}

/*
 * The instrument to open with, from whatever the last visit stored.
 *
 * A name the menu no longer offers falls back to OPENING_INSTRUMENT: smplr fetches samples by
 * name, so a stale one 404s and the site plays nothing at all, which looks exactly like broken
 * audio. '' is the one to expect: the grand piano was stored that way before it had a value of
 * its own.
 */
function openingName(stored: string | null): string {
	return INSTRUMENTS.some((i) => i.value === stored) && stored
		? stored
		: OPENING_INSTRUMENT;
}

/* For a caller that wants an Instrument-shaped nothing (no Web Audio available). */
export const SILENT: Instrument = {
	play: () => disposables.noop(),
	pluck: () => {},
	setPedal: () => {},
	setInstrument: () => {},
	stopAll: () => {},
	load: () => Promise.resolve(),
	isLoaded: () => true,
	setMuted: () => {},
	dispose: () => {},
};
