import type { Resource } from 'core/disposable';
import type { PlaybackTarget, VoiceExpression } from './voice-scheduler';

export interface SoundingRecord {
	readonly part: string;
	readonly pitch: string;
	readonly expression: VoiceExpression;
}

export interface PluckedRecord {
	readonly part: string;
	readonly pitch: string;
	readonly durationMs: number;
	readonly expression: VoiceExpression;
}

/** In-memory `PlaybackTarget` without hardware pedals, for testing software-damper scheduling. */
export class FakePlaybackTarget implements PlaybackTarget {
	readonly sounding: SoundingRecord[] = [];
	readonly plucked: PluckedRecord[] = [];
	playCount = 0;
	stopAllCount = 0;

	play(part: string, pitch: string, expression: VoiceExpression): Resource {
		this.playCount++;
		const record: SoundingRecord = { part, pitch, expression };
		this.sounding.push(record);
		let disposed = false;
		return {
			dispose: () => {
				if (disposed) {
					return;
				}
				disposed = true;
				const idx = this.sounding.indexOf(record);
				if (idx >= 0) {
					this.sounding.splice(idx, 1);
				}
			},
		};
	}

	pluck(
		part: string,
		pitch: string,
		durationMs: number,
		expression: VoiceExpression,
	): void {
		this.plucked.push({ part, pitch, durationMs, expression });
	}

	stopAll(): void {
		this.stopAllCount++;
		this.sounding.length = 0;
	}

	soundingPitches(): string[] {
		return this.sounding.map((entry) => entry.pitch);
	}
}
