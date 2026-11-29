import type { LyricExtendMark } from './lyric-mark';

/* Test fake for a textless `<lyric><extend type="continue|stop"/></lyric>` marker. */
export class FakeLyricExtendMark implements LyricExtendMark {
	readonly kind = 'lyric-extend' as const;

	constructor(
		public verseIndex: number,
		readonly extendType: 'continue' | 'stop',
	) {}

	shiftVerses(rows: number): void {
		this.verseIndex += rows;
	}
}
