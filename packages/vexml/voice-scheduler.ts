import { Disposer, type Resource } from 'core/disposable';
import { hasPitchModulation } from './midi-math';
import { expandOrnament } from './ornament-playback';
import type {
	AttackStyle,
	NoteExpression,
	OrnamentPlayback,
	PedalEvent,
	PedalKind,
	PitchPoint,
	PlaybackTechnique,
	VibratoSpec,
} from './playback-expression';

/** Nominal duration in ms each grace note sounds before its main note at 1x speed. */
export const GRACE_DURATION_MS = 80;

/** Minimum gate duration in ms so very short notes still articulate audibly. */
export const MIN_GATE_MS = 15;

/** Minimum remaining sounding span after an arpeggio onset delay, in ms. */
export const MIN_AFTER_DELAY_MS = 20;

/** Tolerance in ms for matching pedal events placed on a step boundary. */
export const PEDAL_BOUNDARY_EPS_MS = 0.5;

/** Maximum velocity attenuation applied when the soft (una corda) pedal is fully down. */
export const SOFT_PEDAL_ATTENUATION = 0.25;

const DEFAULT_SOUNDING_MS = 500;
const MIN_PLAYBACK_RATE = 0.1;
const MIN_SOFT_VELOCITY = 0.05;

/**
 * Schedules sounding voices and part pedals for a playing score, applying
 * note expressions (velocity, gate cutoffs, arpeggio onset delays, grace notes,
 * attack/technique shaping, pitch curves, vibrato, let-ring), tie handoffs,
 * playback speed scaling, and damper/sostenuto/soft pedals.
 *
 * When the active target defines `setPedal`, pedal state changes forward with
 * continuous depth in [0, 1] and damper sustain delegates to the target's CC64
 * handling; otherwise damper sustain is held in software until pedal lift,
 * restrike, or backward seek.
 */
export class VoiceScheduler {
	// Keyed by note identity, so a re-struck pitch releases its old voice cleanly.
	private readonly voices = new Map<PlayableNote, ActiveVoice>();
	private readonly pedalEvents: readonly PedalEvent[];
	private nextPedalIndex = 0;
	private lastPedalTimeMs: number | null = null;
	private readonly damperDepth = new Map<string, number>();
	private readonly softDepth = new Map<string, number>();
	private readonly sostenutoDepth = new Map<string, number>();
	// Voices held past release by software damper pedal, keyed by part -> pitch.
	private readonly damperHeld = new Map<string, Map<string, Resource>>();
	// Voices captured at the moment sostenuto went down, per part.
	private readonly sostenutoCaptured = new Map<string, Set<ActiveVoice>>();
	// Sostenuto-captured voices already released by the cursor, waiting on pedal up.
	private readonly sostenutoHeld = new Map<string, Set<Resource>>();
	// Voices ringing past cursor release via let-ring, keyed by part -> pitch.
	private readonly letRingHeld = new Map<string, Map<string, Resource>>();

	constructor(
		private readonly target: PlaybackTargetSource,
		private readonly timer: PlaybackTimer,
		opts: VoiceSchedulerOptions = {},
	) {
		const pedalEvents = opts.pedalEvents ?? [];
		// Preserve relative order of simultaneous events (e.g. retake UP before DOWN).
		this.pedalEvents = pedalEvents
			.map((event, index) => ({ event, index }))
			.sort((a, b) => a.event.timeMs - b.event.timeMs || a.index - b.index)
			.map((entry) => entry.event);
	}

	/**
	 * Initializes pedal states at `timeMs` when playback starts or resumes from
	 * the middle of a score, forwarding active pedal depths if the target supports
	 * hardware pedals.
	 */
	syncPedalsAt(timeMs: number): void {
		this.clearPedalStates();
		this.nextPedalIndex = 0;
		while (this.nextPedalIndex < this.pedalEvents.length) {
			const event = this.pedalEvents[this.nextPedalIndex];
			if (!event || event.timeMs > timeMs + PEDAL_BOUNDARY_EPS_MS) {
				break;
			}
			this.applyPedalStateOnly(event);
			this.nextPedalIndex++;
		}
		const target = this.currentTarget();
		if (target?.setPedal) {
			for (const [part, depth] of this.damperDepth) {
				target.setPedal(part, 'damper', depth);
			}
			for (const [part, depth] of this.softDepth) {
				target.setPedal(part, 'soft', depth);
			}
			for (const [part, depth] of this.sostenutoDepth) {
				target.setPedal(part, 'sostenuto', depth);
			}
		}
		this.lastPedalTimeMs = timeMs;
	}

	/**
	 * Advances pedal events occurring before note releases at this frame.
	 * Releases (`depth <= 0`) at `boundaryMs` run now so a pedal retake lifts
	 * before stopping notes release; depresses at `boundaryMs` wait for
	 * `advancePedalsAfterRelease`.
	 */
	advancePedalsBeforeRelease(timeMs: number, boundaryMs = timeMs): void {
		if (this.lastPedalTimeMs !== null && timeMs < this.lastPedalTimeMs) {
			this.releaseAllPedalHolds();
			this.resetActiveHardwarePedals();
			this.clearPedalStates();
			this.nextPedalIndex = 0;
		}
		while (this.nextPedalIndex < this.pedalEvents.length) {
			const event = this.pedalEvents[this.nextPedalIndex];
			if (!event) {
				break;
			}
			if (event.timeMs < boundaryMs - PEDAL_BOUNDARY_EPS_MS) {
				this.applyPedalEvent(event);
				this.nextPedalIndex++;
				continue;
			}
			if (
				event.timeMs <= boundaryMs + PEDAL_BOUNDARY_EPS_MS &&
				event.depth <= 0
			) {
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
			if (!event || event.timeMs > timeMs + PEDAL_BOUNDARY_EPS_MS) {
				break;
			}
			this.applyPedalEvent(event);
			this.nextPedalIndex++;
		}
		this.lastPedalTimeMs = timeMs;
	}

	/**
	 * Transfers voices from tied-out notes onto their tied continuations so a
	 * tie chain releases cleanly when its final note stops, and hands off any
	 * continuation pitch curve or vibrato (such as a tied bend hold or release)
	 * to the sustaining voice without re-striking it.
	 */
	sustain(
		active: readonly PlayableNote[],
		sustained: readonly PlayableNote[],
		timing: SustainTiming = {},
	): void {
		if (sustained.length === 0 || this.voices.size === 0) {
			return;
		}
		const activeSet = new Set(active);
		const rate = Math.max(MIN_PLAYBACK_RATE, timing.rate ?? 1);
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
					const rawSpanMs =
						typeof timing.spanMs === 'number'
							? timing.spanMs
							: timing.spanMs?.get(nextNote);
					const scoreSpanMs =
						rawSpanMs !== undefined && rawSpanMs > 0
							? rawSpanMs
							: DEFAULT_SOUNDING_MS * rate;
					const durationMs = scoreSpanMs / rate;
					const rawExpression = nextNote.getExpression();
					const nextOrnament = rawExpression.ornament ?? null;
					const nextExpression = this.buildVoiceExpression(
						part,
						rawExpression,
						durationMs,
					);
					if (nextExpression.letRing) {
						voice.letRing = true;
					}
					if (nextOrnament) {
						voice.continueOrnament(
							nextNote,
							rawExpression,
							nextOrnament,
							scoreSpanMs,
							rate,
						);
					} else {
						voice.finishOrnamentOnPrincipal(nextExpression);
						const nextModulated = hasPitchModulation(nextExpression);
						if (nextModulated || voice.hadPitchModulation) {
							voice.modulate(nextExpression);
							voice.hadPitchModulation = nextModulated;
						}
					}
					break;
				}
			}
		}
	}

	/**
	 * Releases a note's voice, holding it if let-ring, sostenuto, or software
	 * damper applies.
	 */
	release(note: PlayableNote): void {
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
			for (const entry of active.detachSounding()) {
				this.holdByPitch(
					this.letRingHeld,
					active.part,
					entry.pitch,
					entry.voice,
				);
			}
			return;
		}

		if (capturedBySostenuto && this.sostenutoDepth.has(active.part)) {
			const entries = active.detachSounding();
			if (entries.length > 0) {
				const set = this.sostenutoHeld.get(active.part) ?? new Set<Resource>();
				this.sostenutoHeld.set(active.part, set);
				for (const entry of entries) {
					set.add(entry.voice);
				}
			}
			return;
		}

		if (!active.usesHardwareDamper() && this.damperDepth.has(active.part)) {
			for (const entry of active.detachSounding()) {
				this.holdByPitch(
					this.damperHeld,
					active.part,
					entry.pitch,
					entry.voice,
				);
			}
			return;
		}

		active.dispose();
	}

	/** Releases every sounding and held note and resets pedal state. */
	releaseAll(): void {
		for (const voice of this.voices.values()) {
			voice.dispose();
		}
		this.voices.clear();
		this.releaseAllPedalHolds();
		this.releaseHeldPitchMap(this.letRingHeld);
		this.clearPedalStates();
		this.nextPedalIndex = 0;
		this.lastPedalTimeMs = null;
		this.currentTarget()?.stopAll();
	}

	/** Attacks one note, scheduling any grace notes, onset delay, and gate cutoff. */
	attack(note: PlayableNote, timing: AttackTiming = {}): void {
		const pitch = note.getPitch();
		if (!pitch || this.voices.has(note)) {
			return;
		}
		const part = note.getMeasure().getPart().getId();
		const expression = note.getExpression();
		const rate = Math.max(MIN_PLAYBACK_RATE, timing.rate ?? 1);
		const realSpanMs =
			timing.spanMs !== undefined && timing.spanMs > 0
				? timing.spanMs / rate
				: undefined;

		const graces = note.getGraceNotes();
		const graceDurationMs = GRACE_DURATION_MS / rate;
		const graceRunMs =
			graces.filter((grace) => grace.getPitch()).length * graceDurationMs;
		const rawOnsetDelayMs = expression.onsetDelayMs / rate;
		const onsetDelayMs =
			realSpanMs !== undefined
				? Math.min(
						rawOnsetDelayMs,
						Math.max(0, realSpanMs - graceRunMs - MIN_AFTER_DELAY_MS),
					)
				: rawOnsetDelayMs;

		const remainingMs =
			realSpanMs !== undefined
				? Math.max(MIN_AFTER_DELAY_MS, realSpanMs - onsetDelayMs)
				: undefined;
		const gateMs =
			remainingMs !== undefined &&
			!timing.tiedForward &&
			!expression.letRing &&
			expression.gate < 1
				? Math.max(MIN_GATE_MS, remainingMs * expression.gate)
				: undefined;
		const soundingMs = gateMs ?? remainingMs ?? DEFAULT_SOUNDING_MS;

		let currentExpression = this.buildVoiceExpression(
			part,
			expression,
			soundingMs,
		);

		let pending = new Disposer();
		let sounding: SoundingEntry[] = [];
		let hardwareDamper = false;
		let disposed = false;
		let lastStruckPitch: string | null = null;

		const resetPending = () => {
			pending.dispose();
			pending = new Disposer();
		};

		const disposeSounding = () => {
			for (const entry of sounding) {
				entry.voice.dispose();
			}
			sounding = [];
		};

		const strikePitches = (
			pitches: readonly string[],
			voiceExpr: VoiceExpression,
		) => {
			disposeSounding();
			if (disposed || pitches.length === 0) {
				return;
			}
			const target = this.currentTarget();
			if (!target) {
				return;
			}
			hardwareDamper = target.setPedal !== undefined;
			for (const strikePitch of pitches) {
				// Re-striking a pitch held by damper or let-ring clears the prior tail cleanly.
				this.releaseHeldPitch(this.damperHeld, part, strikePitch);
				this.releaseHeldPitch(this.letRingHeld, part, strikePitch);
				sounding.push({
					pitch: strikePitch,
					voice: target.play(part, strikePitch, voiceExpr),
				});
			}
			lastStruckPitch = pitches[0] ?? lastStruckPitch;
		};

		const scheduleOrnament = (
			ownerNote: PlayableNote,
			expr: NoteExpression,
			ornament: OrnamentPlayback,
			scoreSpanMs: number,
			playRate: number,
			tiedForward: boolean,
			flipStart: boolean,
		) => {
			const subNotes = expandOrnament(pitch, ornament, scoreSpanMs, {
				flipStart,
			});
			for (const [i, sub] of subNotes.entries()) {
				const isLast = i === subNotes.length - 1;
				const realStartMs = sub.startMs / playRate;
				const realDurMs = sub.durationMs / playRate;
				const lastGateMs =
					isLast &&
					!tiedForward &&
					!expr.letRing &&
					expr.gate < 1 &&
					sub.pitches.length > 0
						? Math.max(MIN_GATE_MS, realDurMs * expr.gate)
						: undefined;
				const subSoundingMs = lastGateMs ?? Math.max(MIN_GATE_MS, realDurMs);
				const subAttack =
					i === 0 || ornament.kind === 'tremolo' ? expr.attack : 'legato';
				const subExpr = this.buildVoiceExpression(
					part,
					{
						...expr,
						attack: subAttack,
						letRing: isLast && expr.letRing,
						pitchCurve: isLast ? expr.pitchCurve : [],
						vibrato: isLast ? expr.vibrato : null,
					},
					subSoundingMs,
				);
				const runStep = () => {
					if (disposed) {
						return;
					}
					currentExpression = subExpr;
					strikePitches(sub.pitches, subExpr);
					if (lastGateMs !== undefined) {
						pending.use(
							this.timer.setTimeout(() => this.release(ownerNote), lastGateMs),
						);
					}
				};
				if (realStartMs <= 0) {
					runStep();
				} else {
					pending.use(this.timer.setTimeout(runStep, realStartMs));
				}
			}
		};

		const ornament = expression.ornament ?? null;
		const scoreRemainingMs =
			remainingMs !== undefined ? remainingMs * rate : DEFAULT_SOUNDING_MS;

		const strikeMain = () => {
			if (disposed) {
				return;
			}
			if (ornament) {
				scheduleOrnament(
					note,
					expression,
					ornament,
					scoreRemainingMs,
					rate,
					Boolean(timing.tiedForward),
					false,
				);
				return;
			}
			strikePitches([pitch], currentExpression);
			if (gateMs !== undefined && sounding.length > 0) {
				pending.use(this.timer.setTimeout(() => this.release(note), gateMs));
			}
		};

		const activeVoice: ActiveVoice = {
			part,
			pitch,
			letRing: expression.letRing,
			hadPitchModulation: hasPitchModulation(currentExpression),
			isSounding: () => sounding.length > 0,
			usesHardwareDamper: () => hardwareDamper,
			modulate: (nextExpression) => {
				currentExpression = nextExpression;
				for (const entry of sounding) {
					entry.voice.modulate?.(nextExpression);
				}
			},
			continueOrnament: (
				nextNote,
				nextExpr,
				nextOrnament,
				nextScoreSpanMs,
				nextRate,
			) => {
				resetPending();
				const firstCandidate =
					expandOrnament(pitch, nextOrnament, nextScoreSpanMs)[0]?.pitches[0] ??
					null;
				const flipStart =
					lastStruckPitch !== null && firstCandidate === lastStruckPitch;
				scheduleOrnament(
					nextNote,
					nextExpr,
					nextOrnament,
					nextScoreSpanMs,
					nextRate,
					true,
					flipStart,
				);
			},
			finishOrnamentOnPrincipal: (nextExpression) => {
				if (
					sounding.length > 0 &&
					sounding.every((entry) => entry.pitch !== pitch)
				) {
					resetPending();
					currentExpression = nextExpression;
					strikePitches([pitch], nextExpression);
				}
			},
			detachSounding: () => {
				const entries = sounding;
				sounding = [];
				return entries;
			},
			cancelTimers: () => {
				pending.dispose();
			},
			dispose: () => {
				disposed = true;
				pending.dispose();
				disposeSounding();
			},
		};
		this.voices.set(note, activeVoice);

		if (graces.length > 0) {
			// Grace notes take no timeline span, so pluck them ahead of the main note.
			let offsetMs = 0;
			for (const grace of graces) {
				const gracePitch = grace.getPitch();
				if (gracePitch) {
					const graceExpr = this.buildVoiceExpression(
						part,
						grace.getExpression(),
						graceDurationMs,
					);
					pending.use(
						this.timer.setTimeout(() => {
							this.currentTarget()?.pluck(
								part,
								gracePitch,
								graceDurationMs,
								graceExpr,
							);
						}, offsetMs),
					);
					offsetMs += graceDurationMs;
				}
			}
			// A rolled note keeps its place in the roll once its graces have played.
			pending.use(this.timer.setTimeout(strikeMain, offsetMs + onsetDelayMs));
			return;
		}

		if (onsetDelayMs > 0) {
			pending.use(this.timer.setTimeout(strikeMain, onsetDelayMs));
			return;
		}

		strikeMain();
	}

	private currentTarget(): PlaybackTarget | null {
		return 'current' in this.target ? this.target.current() : this.target;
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
						MIN_SOFT_VELOCITY,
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
				this.sostenutoDepth.set(event.partId, Math.min(1, event.depth));
			} else {
				this.sostenutoDepth.delete(event.partId);
			}
		}
	}

	private applyPedalEvent(event: PedalEvent): void {
		const target = this.currentTarget();
		if (event.pedal === 'damper') {
			if (event.depth > 0) {
				const depth = Math.min(1, event.depth);
				this.damperDepth.set(event.partId, depth);
				target?.setPedal?.(event.partId, 'damper', depth);
			} else {
				this.damperDepth.delete(event.partId);
				target?.setPedal?.(event.partId, 'damper', 0);
				this.releasePartPitchMap(this.damperHeld, event.partId);
			}
			return;
		}
		if (event.pedal === 'soft') {
			if (event.depth > 0) {
				const depth = Math.min(1, event.depth);
				this.softDepth.set(event.partId, depth);
				target?.setPedal?.(event.partId, 'soft', depth);
			} else {
				this.softDepth.delete(event.partId);
				target?.setPedal?.(event.partId, 'soft', 0);
			}
			return;
		}
		if (event.pedal === 'sostenuto') {
			if (event.depth > 0) {
				const depth = Math.min(1, event.depth);
				const alreadyDown = this.sostenutoDepth.has(event.partId);
				this.sostenutoDepth.set(event.partId, depth);
				target?.setPedal?.(event.partId, 'sostenuto', depth);
				if (!alreadyDown) {
					// Sostenuto holds only voices already sounding on depress, not notes struck afterward.
					const captured = new Set<ActiveVoice>();
					for (const voice of this.voices.values()) {
						if (voice.part === event.partId && voice.isSounding()) {
							captured.add(voice);
						}
					}
					this.sostenutoCaptured.set(event.partId, captured);
				}
			} else {
				this.sostenutoDepth.delete(event.partId);
				this.sostenutoCaptured.delete(event.partId);
				target?.setPedal?.(event.partId, 'sostenuto', 0);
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

	private resetActiveHardwarePedals(): void {
		const target = this.currentTarget();
		if (!target?.setPedal) {
			return;
		}
		for (const part of this.damperDepth.keys()) {
			target.setPedal(part, 'damper', 0);
		}
		for (const part of this.softDepth.keys()) {
			target.setPedal(part, 'soft', 0);
		}
		for (const part of this.sostenutoDepth.keys()) {
			target.setPedal(part, 'sostenuto', 0);
		}
	}

	private holdByPitch(
		map: Map<string, Map<string, Resource>>,
		part: string,
		pitch: string,
		voice: Resource,
	): void {
		const byPitch = map.get(part) ?? new Map<string, Resource>();
		map.set(part, byPitch);
		byPitch.get(pitch)?.dispose();
		byPitch.set(pitch, voice);
	}

	private releaseHeldPitch(
		map: Map<string, Map<string, Resource>>,
		part: string,
		pitch: string,
	): void {
		const byPitch = map.get(part);
		const held = byPitch?.get(pitch);
		if (held) {
			held.dispose();
			byPitch?.delete(pitch);
		}
	}

	private releasePartPitchMap(
		map: Map<string, Map<string, Resource>>,
		part: string,
	): void {
		const byPitch = map.get(part);
		if (!byPitch) {
			return;
		}
		for (const voice of byPitch.values()) {
			voice.dispose();
		}
		map.delete(part);
	}

	private releaseHeldPitchMap(map: Map<string, Map<string, Resource>>): void {
		for (const byPitch of map.values()) {
			for (const voice of byPitch.values()) {
				voice.dispose();
			}
		}
		map.clear();
	}

	private releaseAllPedalHolds(): void {
		this.releaseHeldPitchMap(this.damperHeld);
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
		this.sostenutoDepth.clear();
	}
}

/**
 * The note surface `VoiceScheduler` reads when striking and releasing notes.
 * VexML's `Note` satisfies this structurally; callers and tests can supply a plain fake.
 */
export interface PlayableNote {
	getPitch(): string | null;
	getMeasure(): { getPart(): { getId(): string } };
	getGraceNotes(): readonly PlayableNote[];
	getExpression(): NoteExpression;
}

/** Optional real-time timing context for an attacked note. */
export interface AttackTiming {
	/** Nominal score-time span of the note in ms (before playback rate scaling). */
	readonly spanMs?: number;
	/** Playback speed multiplier (e.g. 0.5 for half speed, 1 for normal). */
	readonly rate?: number;
	/** True when the note ties forward into a continuation note (skips early gate cutoff). */
	readonly tiedForward?: boolean;
}

/** Optional real-time timing context for tied continuation notes. */
export interface SustainTiming {
	/**
	 * Nominal score-time span in ms (before playback rate scaling) for each tied
	 * continuation note, or a single span shared by every sustained note.
	 */
	readonly spanMs?: number | ReadonlyMap<PlayableNote, number>;
	/** Playback speed multiplier (e.g. 0.5 for half speed, 1 for normal). */
	readonly rate?: number;
}

/**
 * Sounding voice handle returned by `PlaybackTarget.play`. Disposing releases
 * the voice; implementing optional `modulate` lets `VoiceScheduler.sustain`
 * apply tied pitch-curve continuations and releases without re-striking.
 */
export interface PlaybackVoice extends Resource {
	modulate?(expression: VoiceExpression): void;
}

/** Resolved expressive parameters forwarded to a playback target on note onset. */
export interface VoiceExpression {
	readonly velocity: number;
	readonly durationMs: number;
	readonly attack: AttackStyle;
	readonly pitchCurve: readonly PitchPoint[];
	readonly pitchStepped: boolean;
	readonly vibrato: VibratoSpec | null;
	readonly letRing: boolean;
	readonly techniques: readonly PlaybackTechnique[];
}

/** Plain millisecond timeout scheduler injected into `VoiceScheduler`. */
export interface PlaybackTimer {
	setTimeout(callback: () => void, delayMs: number): Resource;
}

/** Instrument or ensemble target driven by `VoiceScheduler`. */
export interface PlaybackTarget {
	/** Strikes a part's pitch now; dispose the returned voice to release it. */
	play(part: string, pitch: string, expression: VoiceExpression): PlaybackVoice;
	/** Sounds a part's pitch for a fixed duration in ms, used for grace notes. */
	pluck(
		part: string,
		pitch: string,
		durationMs: number,
		expression: VoiceExpression,
	): void;
	/** Releases every sounding voice and resets instrument state (e.g. on stop or pause). */
	stopAll(): void;
	/**
	 * Optional hardware/MIDI pedal controller (damper CC64, sostenuto CC66, soft CC67).
	 * When present, pedal state changes forward with continuous depth in [0, 1] and
	 * damper sustain is handled by the target instead of software voice holds.
	 */
	setPedal?(part: string, pedal: PedalKind, depth: number): void;
}

/** Either a fixed `PlaybackTarget` or a swappable/nullable source read at each strike and pedal change. */
export type PlaybackTargetSource =
	| PlaybackTarget
	| { current(): PlaybackTarget | null };

/** Construction options for `VoiceScheduler`. */
export interface VoiceSchedulerOptions {
	readonly pedalEvents?: readonly PedalEvent[];
}

interface SoundingEntry {
	readonly pitch: string;
	readonly voice: PlaybackVoice;
}

interface ActiveVoice {
	readonly part: string;
	readonly pitch: string;
	letRing: boolean;
	hadPitchModulation: boolean;
	isSounding(): boolean;
	usesHardwareDamper(): boolean;
	modulate(expression: VoiceExpression): void;
	continueOrnament(
		nextNote: PlayableNote,
		expression: NoteExpression,
		ornament: OrnamentPlayback,
		scoreSpanMs: number,
		rate: number,
	): void;
	finishOrnamentOnPrincipal(expression: VoiceExpression): void;
	detachSounding(): SoundingEntry[];
	cancelTimers(): void;
	dispose(): void;
}
