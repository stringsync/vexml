import type { Note, NoteExpression, PedalEvent } from '@stringsync/vexml';
import { Disposer, type Resource } from 'core/disposable';
import { Duration, type Timer } from 'core/time';
import type { Instrument, VoiceExpression } from './instrument';

/** How long each grace note sounds before its main note. */
const GRACE = Duration.ms(80);
/** Minimum gate duration in ms so very short notes still articulate audibly. */
const MIN_GATE_MS = 15;
/** Minimum remaining sounding span after an arpeggio onset delay, in ms. */
const MIN_AFTER_DELAY_MS = 20;
/** Tolerance in ms for matching pedal events placed on a step boundary. */
const BOUNDARY_EPS_MS = 0.5;
/** Maximum velocity attenuation applied when the soft (una corda) pedal is fully down. */
const SOFT_PEDAL_ATTENUATION = 0.25;

export interface VoiceInstrumentSource {
	current(): Instrument | null;
}

export interface AttackTiming {
	readonly spanMs?: number;
	readonly tiedForward?: boolean;
}

interface ActiveVoice {
	readonly part: string;
	readonly pitch: string;
	readonly letRing: boolean;
	isSounding(): boolean;
	detachSounding(): Resource | null;
	cancelTimers(): void;
	dispose(): void;
}

/*
 * Manages sounding MIDI voices for a playing score, applying VexML note expressions
 * (velocity, gate, arpeggio onset delay, grace notes, attack/technique shaping, pitch curves,
 * vibrato, let-ring), tied note continuations, and part pedal events (damper CC64,
 * sostenuto CC66, soft CC67).
 */
export class SiteVoices {
	private readonly voices = new Map<Note, ActiveVoice>();
	private readonly pedalEvents: readonly PedalEvent[];
	private nextPedalIndex = 0;
	private lastPedalTimeMs: number | null = null;
	private readonly damperDepth = new Map<string, number>();
	private readonly softDepth = new Map<string, number>();
	private readonly sostenutoDown = new Set<string>();
	// Voices captured at the moment sostenuto went down, per part.
	private readonly sostenutoCaptured = new Map<string, Set<ActiveVoice>>();
	// Sostenuto-captured voices already released by the cursor, waiting on pedal up.
	private readonly sostenutoHeld = new Map<string, Set<Resource>>();
	// Voices ringing past cursor release via let-ring, keyed by part -> pitch.
	private readonly letRingHeld = new Map<string, Map<string, Resource>>();

	constructor(
		private readonly instrument: VoiceInstrumentSource,
		private readonly timer: Timer,
		pedalEvents: readonly PedalEvent[] = [],
	) {
		// Preserve relative order of simultaneous events (e.g. retake UP before DOWN).
		this.pedalEvents = pedalEvents
			.map((event, index) => ({ event, index }))
			.sort((a, b) => a.event.timeMs - b.event.timeMs || a.index - b.index)
			.map((entry) => entry.event);
	}

	/**
	 * Initializes pedal states at `timeMs` when playback starts or resumes from
	 * the middle of a score, syncing MIDI pedal CCs onto the instrument.
	 */
	syncPedalsAt(timeMs: number): void {
		this.clearPedalStates();
		this.nextPedalIndex = 0;
		while (this.nextPedalIndex < this.pedalEvents.length) {
			const event = this.pedalEvents[this.nextPedalIndex];
			if (!event || event.timeMs > timeMs + BOUNDARY_EPS_MS) {
				break;
			}
			this.applyPedalStateOnly(event);
			this.nextPedalIndex++;
		}
		const instrument = this.instrument.current();
		if (instrument) {
			for (const [part, depth] of this.damperDepth) {
				instrument.setPedal(part, 'damper', depth);
			}
			for (const [part, depth] of this.softDepth) {
				instrument.setPedal(part, 'soft', depth);
			}
			for (const part of this.sostenutoDown) {
				instrument.setPedal(part, 'sostenuto', 1);
			}
		}
		this.lastPedalTimeMs = timeMs;
	}

	/**
	 * Advances pedal events occurring before note releases at this frame.
	 * Releases (`depth === 0`) at `boundaryMs` run now so a pedal retake lifts
	 * before stopping notes release; depresses at `boundaryMs` wait for
	 * `advancePedalsAfterRelease`.
	 */
	advancePedalsBeforeRelease(timeMs: number, boundaryMs = timeMs): void {
		if (this.lastPedalTimeMs !== null && timeMs < this.lastPedalTimeMs) {
			this.releaseSostenutoHolds();
			this.clearPedalStates();
			this.nextPedalIndex = 0;
		}
		while (this.nextPedalIndex < this.pedalEvents.length) {
			const event = this.pedalEvents[this.nextPedalIndex];
			if (!event) {
				break;
			}
			if (event.timeMs < boundaryMs - BOUNDARY_EPS_MS) {
				this.applyPedalEvent(event);
				this.nextPedalIndex++;
				continue;
			}
			if (event.timeMs <= boundaryMs + BOUNDARY_EPS_MS && event.depth === 0) {
				this.applyPedalEvent(event);
				this.nextPedalIndex++;
				continue;
			}
			break;
		}
	}

	/**
	 * Advances remaining pedal events up to `timeMs` after stopping notes have
	 * released and before newly starting notes strike.
	 */
	advancePedalsAfterRelease(timeMs: number): void {
		while (this.nextPedalIndex < this.pedalEvents.length) {
			const event = this.pedalEvents[this.nextPedalIndex];
			if (!event || event.timeMs > timeMs + BOUNDARY_EPS_MS) {
				break;
			}
			this.applyPedalEvent(event);
			this.nextPedalIndex++;
		}
		this.lastPedalTimeMs = timeMs;
	}

	/**
	 * Transfers voices from tied-out notes onto their tied continuations so a
	 * tie chain releases cleanly when its final note stops.
	 */
	sustain(active: readonly Note[], sustained: readonly Note[]): void {
		if (sustained.length === 0 || this.voices.size === 0) {
			return;
		}
		const activeSet = new Set(active);
		for (const nextNote of sustained) {
			if (this.voices.has(nextNote)) {
				continue;
			}
			const pitch = nextNote.getPitch();
			if (!pitch) {
				continue;
			}
			const part = nextNote.getMeasure().getPart().getId();
			for (const [prevNote, voice] of this.voices) {
				if (
					!activeSet.has(prevNote) &&
					voice.part === part &&
					voice.pitch === pitch
				) {
					this.voices.delete(prevNote);
					this.voices.set(nextNote, voice);
					break;
				}
			}
		}
	}

	/** Releases a note's voice, holding it if let-ring or sostenuto applies (damper is handled via MIDI CC64). */
	release(note: Note): void {
		const active = this.voices.get(note);
		if (!active) {
			return;
		}
		this.voices.delete(note);
		active.cancelTimers();

		const capturedSet = this.sostenutoCaptured.get(active.part);
		const capturedBySostenuto = capturedSet?.has(active) ?? false;
		if (capturedBySostenuto) {
			capturedSet?.delete(active);
		}

		if (!active.isSounding()) {
			active.dispose();
			return;
		}

		if (active.letRing) {
			const sounding = active.detachSounding();
			if (sounding) {
				this.holdLetRing(active.part, active.pitch, sounding);
			}
			return;
		}

		if (capturedBySostenuto && this.sostenutoDown.has(active.part)) {
			const sounding = active.detachSounding();
			if (sounding) {
				const set = this.sostenutoHeld.get(active.part) ?? new Set<Resource>();
				this.sostenutoHeld.set(active.part, set);
				set.add(sounding);
			}
			return;
		}

		active.dispose();
	}

	/** Releases every sounding and held note and resets pedal state on the MIDI synth. */
	releaseAll(): void {
		for (const voice of this.voices.values()) {
			voice.dispose();
		}
		this.voices.clear();
		this.releaseSostenutoHolds();
		this.releaseAllLetRing();
		this.clearPedalStates();
		this.nextPedalIndex = 0;
		this.lastPedalTimeMs = null;
		this.instrument.current()?.stopAll();
	}

	attack(note: Note, timing: AttackTiming = {}): void {
		const pitch = note.getPitch();
		if (!pitch || this.voices.has(note)) {
			return;
		}
		const part = note.getMeasure().getPart().getId();
		const expression = note.getExpression();
		const spanMs =
			timing.spanMs !== undefined && timing.spanMs > 0
				? timing.spanMs
				: undefined;

		const graces = note.getGraceNotes();
		const rawOnsetDelayMs = graces.length === 0 ? expression.onsetDelayMs : 0;
		const onsetDelayMs =
			spanMs !== undefined
				? Math.min(rawOnsetDelayMs, Math.max(0, spanMs - MIN_AFTER_DELAY_MS))
				: rawOnsetDelayMs;

		const remainingMs =
			spanMs !== undefined
				? Math.max(MIN_AFTER_DELAY_MS, spanMs - onsetDelayMs)
				: undefined;
		const gateMs =
			remainingMs !== undefined &&
			!timing.tiedForward &&
			!expression.letRing &&
			expression.gate < 1
				? Math.max(MIN_GATE_MS, remainingMs * expression.gate)
				: undefined;
		const soundingMs = gateMs ?? remainingMs ?? 500;

		const voiceExpression = this.buildVoiceExpression(
			part,
			expression,
			soundingMs,
		);

		const pending = new Disposer();
		let sounding: Resource | null = null;
		let disposed = false;

		const strikeMain = () => {
			if (disposed) {
				return;
			}
			const instrument = this.instrument.current();
			if (!instrument) {
				return;
			}
			this.releaseLetRingPitch(part, pitch);
			sounding = instrument.play(pitch, { part, expression: voiceExpression });
			if (gateMs !== undefined) {
				pending.use(
					this.timer.setTimeout(() => this.release(note), Duration.ms(gateMs)),
				);
			}
		};

		const activeVoice: ActiveVoice = {
			part,
			pitch,
			letRing: expression.letRing,
			isSounding: () => sounding !== null,
			detachSounding: () => {
				const resource = sounding;
				sounding = null;
				return resource;
			},
			cancelTimers: () => {
				pending.dispose();
			},
			dispose: () => {
				disposed = true;
				pending.dispose();
				sounding?.dispose();
				sounding = null;
			},
		};
		this.voices.set(note, activeVoice);

		if (graces.length > 0) {
			let offset = Duration.zero();
			for (const grace of graces) {
				const gracePitch = grace.getPitch();
				if (gracePitch) {
					const graceExpr = this.buildVoiceExpression(
						part,
						grace.getExpression(),
						GRACE.ms,
					);
					pending.use(
						this.timer.setTimeout(() => {
							this.instrument.current()?.pluck(gracePitch, GRACE.ms, {
								part,
								expression: graceExpr,
							});
						}, offset),
					);
					offset = offset.add(GRACE);
				}
			}
			pending.use(this.timer.setTimeout(strikeMain, offset));
			return;
		}

		if (onsetDelayMs > 0) {
			pending.use(this.timer.setTimeout(strikeMain, Duration.ms(onsetDelayMs)));
			return;
		}

		strikeMain();
	}

	private buildVoiceExpression(
		part: string,
		expression: NoteExpression,
		durationMs: number,
	): VoiceExpression {
		const soft = this.softDepth.get(part) ?? 0;
		const velocity =
			soft > 0
				? Math.max(
						0.05,
						expression.velocity * (1 - SOFT_PEDAL_ATTENUATION * soft),
					)
				: expression.velocity;
		return {
			velocity,
			durationMs,
			attack: expression.attack,
			pitchCurve: expression.pitchCurve,
			pitchStepped: expression.pitchStepped,
			vibrato: expression.vibrato,
			letRing: expression.letRing,
			techniques: expression.techniques,
		};
	}

	private applyPedalStateOnly(event: PedalEvent): void {
		if (event.pedal === 'damper') {
			if (event.depth > 0) {
				this.damperDepth.set(event.partId, Math.min(1, event.depth));
			} else {
				this.damperDepth.delete(event.partId);
			}
			return;
		}
		if (event.pedal === 'soft') {
			if (event.depth > 0) {
				this.softDepth.set(event.partId, Math.min(1, event.depth));
			} else {
				this.softDepth.delete(event.partId);
			}
			return;
		}
		if (event.pedal === 'sostenuto') {
			if (event.depth > 0) {
				this.sostenutoDown.add(event.partId);
			} else {
				this.sostenutoDown.delete(event.partId);
			}
		}
	}

	private applyPedalEvent(event: PedalEvent): void {
		const instrument = this.instrument.current();
		if (event.pedal === 'damper') {
			if (event.depth > 0) {
				const depth = Math.min(1, event.depth);
				this.damperDepth.set(event.partId, depth);
				instrument?.setPedal(event.partId, 'damper', depth);
			} else {
				this.damperDepth.delete(event.partId);
				instrument?.setPedal(event.partId, 'damper', 0);
			}
			return;
		}
		if (event.pedal === 'soft') {
			if (event.depth > 0) {
				const depth = Math.min(1, event.depth);
				this.softDepth.set(event.partId, depth);
				instrument?.setPedal(event.partId, 'soft', depth);
			} else {
				this.softDepth.delete(event.partId);
				instrument?.setPedal(event.partId, 'soft', 0);
			}
			return;
		}
		if (event.pedal === 'sostenuto') {
			if (event.depth > 0) {
				const alreadyDown = this.sostenutoDown.has(event.partId);
				this.sostenutoDown.add(event.partId);
				instrument?.setPedal(
					event.partId,
					'sostenuto',
					Math.min(1, event.depth),
				);
				if (!alreadyDown) {
					const captured = new Set<ActiveVoice>();
					for (const voice of this.voices.values()) {
						if (voice.part === event.partId && voice.isSounding()) {
							captured.add(voice);
						}
					}
					this.sostenutoCaptured.set(event.partId, captured);
				}
			} else {
				this.sostenutoDown.delete(event.partId);
				this.sostenutoCaptured.delete(event.partId);
				instrument?.setPedal(event.partId, 'sostenuto', 0);
				const held = this.sostenutoHeld.get(event.partId);
				if (held) {
					for (const voice of held) {
						voice.dispose();
					}
					this.sostenutoHeld.delete(event.partId);
				}
			}
		}
	}

	private holdLetRing(part: string, pitch: string, voice: Resource): void {
		const byPitch = this.letRingHeld.get(part) ?? new Map<string, Resource>();
		this.letRingHeld.set(part, byPitch);
		byPitch.get(pitch)?.dispose();
		byPitch.set(pitch, voice);
	}

	private releaseLetRingPitch(part: string, pitch: string): void {
		const byPitch = this.letRingHeld.get(part);
		const held = byPitch?.get(pitch);
		if (held) {
			held.dispose();
			byPitch?.delete(pitch);
		}
	}

	private releaseAllLetRing(): void {
		for (const byPitch of this.letRingHeld.values()) {
			for (const voice of byPitch.values()) {
				voice.dispose();
			}
		}
		this.letRingHeld.clear();
	}

	private releaseSostenutoHolds(): void {
		for (const held of this.sostenutoHeld.values()) {
			for (const voice of held) {
				voice.dispose();
			}
		}
		this.sostenutoHeld.clear();
		this.sostenutoCaptured.clear();
	}

	private clearPedalStates(): void {
		this.damperDepth.clear();
		this.softDepth.clear();
		this.sostenutoDown.clear();
	}
}
