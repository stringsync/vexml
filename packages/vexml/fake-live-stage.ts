import type { Fold } from './fold';
import type { LiveStage } from './live-renders';
import type { Engraving } from './score-drawer';

/* Fake fulfilling the LiveStage seam: records what it was shown and the fold it holds. */
export class FakeLiveStage implements LiveStage {
	readonly shown: Engraving[] = [];
	folds: Fold[] = [];

	engrave(engraving: Engraving): void {
		this.shown.push(engraving);
	}

	setFold(fold: Fold): void {
		this.folds = [fold];
	}

	clearFold(): void {
		this.folds = [];
	}
}
