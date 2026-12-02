import {
	DEFAULT_NOTE_EXPRESSION,
	type NoteExpression,
} from './playback-expression';
import type { PlayableNote } from './voice-scheduler';

/** Lightweight structural fake implementing `PlayableNote` for `VoiceScheduler` tests. */
export class FakePlayableNote implements PlayableNote {
	private readonly expression: NoteExpression;

	constructor(
		private readonly pitch: string | null,
		private readonly partId = 'P1',
		expression: Partial<NoteExpression> = {},
		private readonly graces: readonly PlayableNote[] = [],
	) {
		this.expression = { ...DEFAULT_NOTE_EXPRESSION, ...expression };
	}

	getPitch(): string | null {
		return this.pitch;
	}

	getMeasure(): { getPart(): { getId(): string } } {
		return { getPart: () => ({ getId: () => this.partId }) };
	}

	getGraceNotes(): readonly PlayableNote[] {
		return this.graces;
	}

	getExpression(): NoteExpression {
		return this.expression;
	}
}
