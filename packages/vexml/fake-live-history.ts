import type { MHistoryChange } from '@stringsync/mdom';
import { Dispatcher } from 'core/events';
import type { LiveHistory } from './live-renders';

/* Fake fulfilling the LiveHistory seam: a test moves it to a step and it reports the change. */
export class FakeLiveHistory implements LiveHistory {
	private readonly dispatcher = new Dispatcher<{ change: MHistoryChange }>();
	readonly events = this.dispatcher.events;
	stepId = 0;

	move(kind: MHistoryChange['kind'], stepId: number): void {
		this.stepId = stepId;
		this.dispatcher.dispatch('change', {
			kind,
			label: kind,
			stepId,
			affectedParts: [],
			affectedMeasures: [],
			wholeScore: false,
		});
	}
}
