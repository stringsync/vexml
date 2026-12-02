import type { Resource } from 'core/disposable';
import type { PlaybackTimer } from './voice-scheduler';

/** Manual millisecond timeout scheduler for deterministic `VoiceScheduler` tests. */
export class FakePlaybackTimer implements PlaybackTimer {
	private readonly entries: { callback: () => void; delayMs: number }[] = [];

	setTimeout(callback: () => void, delayMs: number): Resource {
		const entry = { callback, delayMs };
		this.entries.push(entry);
		return {
			dispose: () => {
				const idx = this.entries.indexOf(entry);
				if (idx >= 0) {
					this.entries.splice(idx, 1);
				}
			},
		};
	}

	pendingDelays(): number[] {
		return this.entries.map((entry) => entry.delayMs);
	}

	fireAt(index: number): void {
		const [entry] = this.entries.splice(index, 1);
		entry?.callback();
	}

	fireAll(): void {
		const pending = this.entries.splice(0, this.entries.length);
		for (const entry of pending) {
			entry.callback();
		}
	}
}
