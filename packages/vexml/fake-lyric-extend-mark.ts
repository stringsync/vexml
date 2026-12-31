import type { LyricExtendMark, LyricPlacement } from './lyric-mark';

/* Test fake for a textless `<lyric><extend type="continue|stop"/></lyric>` marker. */
export class FakeLyricExtendMark implements LyricExtendMark {
	readonly kind = 'lyric-extend' as const;

	constructor(
		public verseIndex: number,
		readonly extendType: 'continue' | 'stop',
		readonly placement: LyricPlacement = 'below',
		public verseKey?: string,
	) {}

	shiftVerses(rows: number): void {
		this.verseIndex += rows;
	}

	setVerseIndex(index: number): void {
		this.verseIndex = index;
	}

	setVerseKey(verseKey: string): void {
		this.verseKey = verseKey;
	}
}
