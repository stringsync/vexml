import { FakePlaybackTarget } from './fake-playback-target';
import type { PedalKind } from './playback-expression';

export interface PedalCall {
	readonly part: string;
	readonly pedal: PedalKind;
	readonly depth: number;
}

/** In-memory `PlaybackTarget` with hardware `setPedal` forwarding for testing CC pedal paths. */
export class FakeHardwarePlaybackTarget extends FakePlaybackTarget {
	readonly pedalCalls: PedalCall[] = [];

	setPedal(part: string, pedal: PedalKind, depth: number): void {
		this.pedalCalls.push({ part, pedal, depth });
	}
}
