import { Modifier } from 'vexflow/core';
import type { LyricExtendMark } from './lyric-mark';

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
	) {
		super();
		this.setPosition(Modifier.Position.BELOW);
		this.setWidth(0);
	}

	override getCategory(): string {
		return LyricExtendAnnotation.CATEGORY;
	}

	shiftVerses(rows: number): void {
		this.verseIndex += rows;
	}

	override draw(): void {
		this.setRendered();
	}
}
