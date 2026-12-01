import type { PedalKind } from '@stringsync/vexml';
import type { WorkletSynthesizer } from 'spessasynth_lib';
import { clamp, NEUTRAL_CC, PITCH_WHEEL_CENTER } from './midi-expression';

// General MIDI melodic channels (skip channel 9, reserved for GM percussion).
export const MELODIC_CHANNELS: readonly number[] = [
	0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15,
];

export type MidiCc = Parameters<WorkletSynthesizer['controllerChange']>[1];
export const CC_DAMPER = 64 as MidiCc;
export const CC_SOSTENUTO = 66 as MidiCc;
export const CC_SOFT = 67 as MidiCc;
export const CC_RELEASE_TIME = 72 as MidiCc;
export const CC_ATTACK_TIME = 73 as MidiCc;
export const CC_BRIGHTNESS = 74 as MidiCc;

const PEDAL_CC: Readonly<Record<PedalKind, MidiCc>> = {
	damper: CC_DAMPER,
	sostenuto: CC_SOSTENUTO,
	soft: CC_SOFT,
};

export interface PedalState {
	damper: number;
	sostenuto: number;
	soft: number;
}

/*
 * Manages per-part base channels, an LRU pool of dedicated expressive channels, and per-part MIDI
 * pedal state so pitch bends, vibrato, and filter CCs never bleed into chord neighbors or
 * damper-sustained release tails.
 */
export class MidiChannelPool {
	private readonly partBaseChannels = new Map<string, number>();
	private readonly partPedals = new Map<string, PedalState>();
	// Dedicated expressive channels currently owned by an active voice.
	private readonly busyDedicated = new Map<number, string>();
	// Dedicated expressive channels whose voice received noteOff while damper was down.
	private readonly damperHeldDedicated = new Map<number, string>();
	// LRU free pool so releasing bent tails finish cleanly before the channel is reused.
	private readonly freeDedicated: number[] = [...MELODIC_CHANNELS].reverse();

	allocate(
		part: string,
		dedicated: boolean,
		synth: WorkletSynthesizer,
	): { channel: number; isDedicated: boolean } {
		const base = this.baseChannelFor(part, synth);
		if (!dedicated) {
			return { channel: base, isDedicated: false };
		}
		const free = this.freeDedicated.shift();
		if (free !== undefined) {
			this.busyDedicated.set(free, part);
			return { channel: free, isDedicated: true };
		}
		// Pool exhausted: reclaim the oldest damper-held expressive channel if one exists.
		const oldestHeld = this.damperHeldDedicated.keys().next().value;
		if (oldestHeld !== undefined) {
			this.damperHeldDedicated.delete(oldestHeld);
			synth.controllerChange(oldestHeld, CC_DAMPER, 0);
			this.busyDedicated.set(oldestHeld, part);
			return { channel: oldestHeld, isDedicated: true };
		}
		// More than 14 simultaneous expressive voices: fall back to the part's base channel.
		return { channel: base, isDedicated: false };
	}

	releaseDedicated(channel: number, part: string): void {
		this.busyDedicated.delete(channel);
		const damperDown = (this.partPedals.get(part)?.damper ?? 0) >= 0.5;
		if (damperDown) {
			this.damperHeldDedicated.set(channel, part);
		} else {
			this.returnFreeChannel(channel);
		}
	}

	setPedal(
		part: string,
		pedal: PedalKind,
		depth: number,
		synth: WorkletSynthesizer | null,
	): void {
		const clampedDepth = clamp(depth, 0, 1);
		const state = this.pedalState(part);
		state[pedal] = clampedDepth;

		if (!synth) {
			return;
		}
		const cc = PEDAL_CC[pedal];
		const value = clamp(Math.round(clampedDepth * 127), 0, 127);
		for (const channel of this.channelsForPart(part, synth)) {
			synth.controllerChange(channel, cc, value);
		}
		if (pedal === 'damper' && value < 64) {
			for (const [channel, ownerPart] of [...this.damperHeldDedicated]) {
				if (ownerPart === part) {
					this.damperHeldDedicated.delete(channel);
					this.returnFreeChannel(channel);
				}
			}
		}
	}

	pedalState(part: string): PedalState {
		let state = this.partPedals.get(part);
		if (!state) {
			state = { damper: 0, sostenuto: 0, soft: 0 };
			this.partPedals.set(part, state);
		}
		return state;
	}

	applyPedalsToChannel(
		synth: WorkletSynthesizer,
		channel: number,
		pedals: PedalState,
	): void {
		synth.controllerChange(
			channel,
			CC_DAMPER,
			clamp(Math.round(pedals.damper * 127), 0, 127),
		);
		synth.controllerChange(
			channel,
			CC_SOSTENUTO,
			clamp(Math.round(pedals.sostenuto * 127), 0, 127),
		);
		synth.controllerChange(
			channel,
			CC_SOFT,
			clamp(Math.round(pedals.soft * 127), 0, 127),
		);
	}

	resetChannelControllers(synth: WorkletSynthesizer, channel: number): void {
		synth.controllerChange(channel, CC_DAMPER, 0);
		synth.controllerChange(channel, CC_SOSTENUTO, 0);
		synth.controllerChange(channel, CC_SOFT, 0);
		synth.controllerChange(channel, CC_RELEASE_TIME, NEUTRAL_CC);
		synth.controllerChange(channel, CC_ATTACK_TIME, NEUTRAL_CC);
		synth.controllerChange(channel, CC_BRIGHTNESS, NEUTRAL_CC);
		synth.pitchWheel(channel, PITCH_WHEEL_CENTER);
	}

	resetAll(synth: WorkletSynthesizer | null): void {
		this.busyDedicated.clear();
		this.damperHeldDedicated.clear();
		this.partBaseChannels.clear();
		this.partPedals.clear();
		this.freeDedicated.length = 0;
		for (let i = MELODIC_CHANNELS.length - 1; i >= 0; i--) {
			const ch = MELODIC_CHANNELS[i];
			if (ch !== undefined) {
				this.freeDedicated.push(ch);
			}
		}
		if (synth) {
			for (const channel of MELODIC_CHANNELS) {
				this.resetChannelControllers(synth, channel);
			}
		}
	}

	private baseChannelFor(part: string, synth: WorkletSynthesizer): number {
		const existing = this.partBaseChannels.get(part);
		if (existing !== undefined) {
			return existing;
		}
		const usedBases = new Set(this.partBaseChannels.values());
		// Reserve at least 8 expressive channels when a score has many parts.
		const maxBaseCount = Math.min(6, MELODIC_CHANNELS.length - 8);
		if (usedBases.size < maxBaseCount) {
			for (const ch of MELODIC_CHANNELS) {
				if (
					!usedBases.has(ch) &&
					!this.busyDedicated.has(ch) &&
					!this.damperHeldDedicated.has(ch)
				) {
					this.partBaseChannels.set(part, ch);
					this.removeFromFreePool(ch);
					this.resetChannelControllers(synth, ch);
					this.applyPedalsToChannel(synth, ch, this.pedalState(part));
					return ch;
				}
			}
		}
		const fallback = MELODIC_CHANNELS[0] ?? 0;
		this.partBaseChannels.set(part, fallback);
		this.removeFromFreePool(fallback);
		return fallback;
	}

	private channelsForPart(part: string, synth: WorkletSynthesizer): number[] {
		const channels = new Set<number>();
		channels.add(this.baseChannelFor(part, synth));
		for (const [ch, owner] of this.busyDedicated) {
			if (owner === part) {
				channels.add(ch);
			}
		}
		for (const [ch, owner] of this.damperHeldDedicated) {
			if (owner === part) {
				channels.add(ch);
			}
		}
		return [...channels];
	}

	private returnFreeChannel(channel: number): void {
		for (const base of this.partBaseChannels.values()) {
			if (base === channel) {
				return;
			}
		}
		if (!this.freeDedicated.includes(channel)) {
			this.freeDedicated.push(channel);
		}
	}

	private removeFromFreePool(channel: number): void {
		const idx = this.freeDedicated.indexOf(channel);
		if (idx >= 0) {
			this.freeDedicated.splice(idx, 1);
		}
	}
}
