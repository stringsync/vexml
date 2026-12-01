import type { PedalKind } from '@stringsync/vexml';
import { disposables, type Resource } from 'core/disposable';
import { Duration, SystemTimer } from 'core/time';
import { WorkletSynthesizer } from 'spessasynth_lib';
import processorUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url';
import type { Instrument, PlayOptions } from './instrument';
import { programForInstrument } from './instruments';
import {
	CC_ATTACK_TIME,
	CC_BRIGHTNESS,
	CC_RELEASE_TIME,
	MELODIC_CHANNELS,
	MidiChannelPool,
} from './midi-channel-pool';
import {
	clamp,
	evalPitchCurve,
	evalVibrato,
	hasPitchModulation,
	needsDedicatedChannel,
	PITCH_BEND_RANGE_SEMITONES,
	PITCH_WHEEL_CENTER,
	parsePitchToMidi,
	resolveTimbreCcs,
	semitonesToPitchWheel14,
	velocityToMidi,
} from './midi-expression';

const SOUNDFONT_URL =
	'https://cdn.jsdelivr.net/gh/musescore/MuseScore@2.1/share/sound/FluidR3Mono_GM.sf3';

// Update interval for continuous pitch-bend curves and vibrato modulation (~60 Hz).
const MODULATION_INTERVAL = Duration.ms(16);

// Fallback duration when a note with a pitch curve or vibrato lacks an explicit span.
const FALLBACK_DURATION_MS = 500;

/*
 * General MIDI SoundFont3 instrument backed by SpessaSynth's AudioWorklet synthesizer.
 *
 * One SoundFont3 bank serves every instrument in the picker via instant MIDI program changes.
 * Plain notes share a per-part base channel, while notes with pitch bends, slides, vibrato, or
 * attack/filter shaping allocate a pooled melodic channel (LRU) so modulation never bleeds into
 * simultaneous chord tones or release tails.
 */
export class MidiInstrument implements Instrument {
	private ctx: AudioContext | null = null;
	private outputGain: GainNode | null = null;
	private synth: WorkletSynthesizer | null = null;
	private workletLoaded = false;
	private synthInit: Promise<void> | null = null;
	private ready = false;
	private loading: Promise<void> | null = null;
	private loaded = false;
	private muted = false;
	private disposed = false;
	private program: number;

	private readonly timer = new SystemTimer();
	private readonly channels = new MidiChannelPool();
	private readonly activeTimers = new Set<Resource>();
	private readonly pendingPlucks = new Set<Resource>();

	constructor(instrumentName: string) {
		this.program = programForInstrument(instrumentName);
	}

	play(pitch: string, opts?: PlayOptions): Resource {
		const midi = parsePitchToMidi(pitch);
		if (midi === null) {
			return disposables.noop();
		}
		this.ensure();
		if (!this.synth || !this.ready) {
			return disposables.noop();
		}
		if (this.running()) {
			return this.startVoice(midi, opts);
		}
		// Context is still resuming inside a gesture: defer strike until running unless released first.
		let voice: Resource | null = null;
		let released = false;
		this.whenRunning(() => {
			if (!released && !this.disposed && this.ready) {
				voice = this.startVoice(midi, opts);
			}
		});
		return disposables.callback(() => {
			released = true;
			voice?.dispose();
		});
	}

	pluck(pitch: string, durationMs: number, opts?: PlayOptions): void {
		const midi = parsePitchToMidi(pitch);
		if (midi === null) {
			return;
		}
		this.ensure();
		if (!this.ready) {
			return;
		}
		this.whenRunning(() => {
			if (this.disposed || !this.ready) {
				return;
			}
			const voice = this.startVoice(midi, {
				...opts,
				expression: {
					...opts?.expression,
					durationMs: opts?.expression?.durationMs ?? durationMs,
				},
			});
			const handle = this.timer.setTimeout(() => {
				this.pendingPlucks.delete(handle);
				voice.dispose();
			}, Duration.ms(durationMs));
			this.pendingPlucks.add(handle);
		});
	}

	setPedal(part: string, pedal: PedalKind, depth: number): void {
		this.channels.setPedal(part, pedal, depth, this.ready ? this.synth : null);
	}

	setInstrument(name: string): void {
		const nextProgram = programForInstrument(name);
		if (nextProgram === this.program) {
			return;
		}
		this.program = nextProgram;
		if (this.synth && this.ready) {
			for (const channel of MELODIC_CHANNELS) {
				this.synth.programChange(channel, this.program);
			}
		}
	}

	stopAll(): void {
		for (const handle of this.pendingPlucks) {
			handle.dispose();
		}
		this.pendingPlucks.clear();
		for (const timer of this.activeTimers) {
			timer.dispose();
		}
		this.activeTimers.clear();
		this.channels.resetAll(this.ready ? this.synth : null);
		if (this.synth && this.ready) {
			this.synth.stopAll(false);
		}
	}

	/*
	 * Waits for the AudioWorklet and SoundFont3 bank to finish loading, the AudioContext to reach
	 * "running", and the audio output device to render its first frame. Safe to call before a user
	 * gesture (downloads and loads the SoundFont3 while suspended); calling again inside Play
	 * resumes the context and resolves quickly.
	 */
	load(): Promise<void> {
		this.ensure();
		const ctx = this.ctx;
		const synthInit = this.synthInit;
		if (!ctx || !synthInit) {
			return Promise.resolve();
		}
		if (!this.loading) {
			const loading = (async () => {
				await synthInit;
				await running(ctx);
				await rendered(ctx);
			})();
			this.loading = loading;
			loading.then(
				() => {
					if (this.loading === loading) {
						this.loaded = true;
					}
				},
				() => {
					if (this.loading === loading) {
						this.loading = null;
					}
				},
			);
		}
		return this.loading;
	}

	isLoaded(): boolean {
		return this.loaded;
	}

	setMuted(muted: boolean): void {
		this.muted = muted;
		if (this.outputGain && this.ctx) {
			this.outputGain.gain.setValueAtTime(muted ? 0 : 1, this.ctx.currentTime);
		}
	}

	dispose(): void {
		this.disposed = true;
		this.stopAll();
		this.synth?.destroy();
		this.outputGain?.disconnect();
		void this.ctx?.close();
		this.synth = null;
		this.outputGain = null;
		this.ctx = null;
		this.synthInit = null;
		this.ready = false;
		this.loading = null;
		this.loaded = false;
	}

	private startVoice(midi: number, opts?: PlayOptions): Resource {
		const synth = this.synth;
		const ctx = this.ctx;
		if (!synth || !ctx || !this.ready) {
			return disposables.noop();
		}
		const part = opts?.part ?? '';
		const expression = opts?.expression;
		const { channel, isDedicated } = this.channels.allocate(
			part,
			needsDedicatedChannel(expression),
			synth,
		);

		const pedals = this.channels.pedalState(part);
		const timbre = resolveTimbreCcs(expression);
		const velocity = velocityToMidi(expression?.velocity);
		const durationMs = Math.max(
			20,
			expression?.durationMs ?? FALLBACK_DURATION_MS,
		);
		const curve = expression?.pitchCurve ?? [];
		const stepped = expression?.pitchStepped ?? false;
		const vibrato = expression?.vibrato ?? null;
		const modulate = hasPitchModulation(expression);

		this.channels.applyPedalsToChannel(synth, channel, pedals);
		if (isDedicated) {
			synth.controllerChange(channel, CC_ATTACK_TIME, timbre.attackCc);
			synth.controllerChange(channel, CC_RELEASE_TIME, timbre.releaseCc);
			synth.controllerChange(channel, CC_BRIGHTNESS, timbre.brightnessCc);
		}

		const initialSemi = modulate
			? evalPitchCurve(curve, 0, stepped) + evalVibrato(vibrato, 0, durationMs)
			: 0;
		let lastWheel = modulate
			? semitonesToPitchWheel14(initialSemi)
			: PITCH_WHEEL_CENTER;
		if (isDedicated || lastWheel !== PITCH_WHEEL_CENTER) {
			synth.pitchWheel(channel, lastWheel);
		}

		synth.noteOn(channel, midi, velocity);

		let modTimer: Resource | null = null;
		if (modulate) {
			const startCtxSecs = ctx.currentTime;
			modTimer = this.timer.setInterval(() => {
				if (!this.synth || !this.ctx) {
					return;
				}
				const elapsedMs = Math.max(
					0,
					(this.ctx.currentTime - startCtxSecs) * 1000,
				);
				const offset = clamp(elapsedMs / durationMs, 0, 1);
				const semi =
					evalPitchCurve(curve, offset, stepped) +
					evalVibrato(vibrato, elapsedMs, durationMs);
				const wheel = semitonesToPitchWheel14(semi);
				if (wheel !== lastWheel) {
					lastWheel = wheel;
					this.synth.pitchWheel(channel, wheel);
				}
			}, MODULATION_INTERVAL);
			this.activeTimers.add(modTimer);
		}

		let stopped = false;
		return disposables.callback(() => {
			if (stopped) {
				return;
			}
			stopped = true;
			if (modTimer) {
				modTimer.dispose();
				this.activeTimers.delete(modTimer);
				modTimer = null;
			}
			if (this.synth && this.ready) {
				this.synth.noteOff(channel, midi);
			}
			if (isDedicated) {
				this.channels.releaseDedicated(channel, part);
			}
		});
	}

	private running(): boolean {
		return this.ctx?.state === 'running';
	}

	private whenRunning(start: () => void): void {
		if (this.running()) {
			start();
			return;
		}
		void this.ctx?.resume().then(start);
	}

	private ensure(): void {
		if (!this.ctx) {
			const Ctor = window.AudioContext;
			if (!Ctor || !('audioWorklet' in Ctor.prototype)) {
				return;
			}
			playThroughSilentSwitch();
			const ctx = new Ctor();
			const outputGain = ctx.createGain();
			outputGain.gain.value = this.muted ? 0 : 1;
			outputGain.connect(ctx.destination);
			this.ctx = ctx;
			this.outputGain = outputGain;
		}
		if (!this.ready && !this.synthInit && this.ctx && this.outputGain) {
			const ctx = this.ctx;
			const outputGain = this.outputGain;
			const init = (async () => {
				const workletTask = this.workletLoaded
					? Promise.resolve()
					: ctx.audioWorklet.addModule(processorUrl).then(() => {
							this.workletLoaded = true;
						});
				const [, soundBankData] = await Promise.all([
					workletTask,
					fetchSoundBank(),
				]);
				if (this.disposed || this.ctx !== ctx) {
					return;
				}
				const synth = new WorkletSynthesizer(ctx, { eventsEnabled: false });
				synth.connect(outputGain);
				this.synth = synth;
				await synth.isReady;
				if (this.disposed || this.synth !== synth) {
					synth.destroy();
					return;
				}
				// addSoundBank transfers/detaches the ArrayBuffer, so pass a copy from the cache.
				await synth.soundBankManager.addSoundBank(
					soundBankData.slice(0),
					'main',
				);
				if (this.disposed || this.synth !== synth) {
					return;
				}
				for (const channel of MELODIC_CHANNELS) {
					synth.programChange(channel, this.program);
					synth.pitchWheelRange(channel, PITCH_BEND_RANGE_SEMITONES);
					this.channels.resetChannelControllers(synth, channel);
				}
				this.ready = true;
			})();
			this.synthInit = init;
			init.catch(() => {
				if (this.synthInit === init) {
					this.synthInit = null;
				}
			});
		}
		if (this.ctx?.state === 'suspended') {
			void this.ctx.resume();
		}
	}
}

/*
 * Resolves when the context reaches "running". Waits on statechange rather than on resume(),
 * whose promise can settle before the state does. Rejects if the context closes first (the
 * instrument was disposed mid-load), so a waiter is not left hanging.
 */
function running(ctx: AudioContext): Promise<void> {
	return new Promise((resolve, reject) => {
		const check = (): boolean => {
			if (ctx.state === 'running') {
				resolve();
				return true;
			}
			if (ctx.state === 'closed') {
				reject(new Error('AudioContext closed while loading'));
				return true;
			}
			return false;
		};
		if (check()) {
			return;
		}
		const onChange = () => {
			if (check()) {
				ctx.removeEventListener('statechange', onChange);
			}
		};
		ctx.addEventListener('statechange', onChange);
	});
}

// Plays one sample of silence. Its "ended" fires only once the output has really played it,
// which on macOS can be a beat after the context reads "running". A closed context never ends
// it, so closing rejects instead.
function rendered(ctx: AudioContext): Promise<void> {
	return new Promise((resolve, reject) => {
		const source = ctx.createBufferSource();
		source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
		source.connect(ctx.destination);
		const onChange = () => {
			if (ctx.state === 'closed') {
				ctx.removeEventListener('statechange', onChange);
				reject(new Error('AudioContext closed while loading'));
			}
		};
		ctx.addEventListener('statechange', onChange);
		source.addEventListener('ended', () => {
			ctx.removeEventListener('statechange', onChange);
			source.disconnect();
			resolve();
		});
		source.start();
	});
}

/*
 * iOS gives Web Audio the "ambient" audio session, which the ring/silent switch mutes, so a
 * silenced phone plays nothing. Every iOS browser runs on WebKit, so this holds for iOS Chrome
 * too. "playback" is the session a media player gets, which plays regardless of the switch. The
 * Audio Session API is WebKit-only and not yet in TypeScript's DOM types, hence the cast.
 */
function playThroughSilentSwitch(): void {
	const session = (navigator as { audioSession?: { type: string } })
		.audioSession;
	if (session) {
		session.type = 'playback';
	}
}

// Cache the downloaded SoundFont3 bytes across MidiInstrument lifetimes so reopening or rebuilding
// never re-downloads the ~14.5 MB bank. Failed fetches clear the cache so retries succeed.
let cachedSoundBank: Promise<ArrayBuffer> | null = null;

function fetchSoundBank(): Promise<ArrayBuffer> {
	if (!cachedSoundBank) {
		const pending = fetch(SOUNDFONT_URL).then((response) => {
			if (!response.ok) {
				throw new Error(`Failed to fetch SoundFont3: HTTP ${response.status}`);
			}
			return response.arrayBuffer();
		});
		cachedSoundBank = pending;
		pending.catch(() => {
			if (cachedSoundBank === pending) {
				cachedSoundBank = null;
			}
		});
	}
	return cachedSoundBank;
}
