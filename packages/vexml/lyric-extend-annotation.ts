import { Modifier } from 'vexflow/core';
import type { LyricExtendMark, LyricPlacement } from './lyric-mark';

/*
 * Zero-width, non-drawing modifier carrying a textless `<lyric><extend type="continue|stop"/></lyric>`
 * through voice building into LyricPlacer without claiming horizontal space or drawing text.
 */
export class LyricExtendAnnotation extends Modifier implements LyricExtendMark {
	static override get CATEGORY(): string {
		return 'LyricExtendAnnotation';
	}

	readonly kind = 'lyric-extend' as const;

	constructor(
		public verseIndex: number,
		readonly extendType: 'continue' | 'stop',
		readonly placement: LyricPlacement = 'below',
		public verseKey?: string,
	) {
		super();
		this.setPosition(
			placement === 'above' ? Modifier.Position.ABOVE : Modifier.Position.BELOW,
		);
		this.setWidth(0);
	}

	override getCategory(): string {
		return LyricExtendAnnotation.CATEGORY;
	}

	shiftVerses(rows: number): void {
		this.verseIndex += rows;
	}

	setVerseIndex(index: number): void {
		this.verseIndex = index;
	}

	setVerseKey(verseKey: string): void {
		this.verseKey = verseKey;
	}

	override draw(): void {
		this.setRendered();
	}
}
