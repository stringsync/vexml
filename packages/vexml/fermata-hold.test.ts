import { describe, expect, it } from 'bun:test';
import { fermataHolds, type HeldSpan } from './fermata-hold';

describe('fermataHolds', () => {
	it('stretches a lone held note over its whole length', () => {
		expect(fermataHolds([span(0, 2), span(2, 4, 1.75)])).toEqual([
			{ startBeat: 2, endBeat: 4, extraBeats: 1.5 },
		]);
	});

	it('waits after the last note moving under a held one', () => {
		expect(
			fermataHolds([span(0, 4, 1.5), span(0, 1), span(1, 3), span(3, 4)]),
		).toEqual([{ startBeat: 3, endBeat: 4, extraBeats: 2 }]);
	});

	it('holds once for fermatas written over each other, as long as the longest asks', () => {
		expect(
			fermataHolds([span(0, 4, 1.5), span(0, 3), span(3, 4, 1.5)]),
		).toEqual([{ startBeat: 3, endBeat: 4, extraBeats: 2 }]);
	});

	it('holds separately for fermatas that follow one another', () => {
		expect(fermataHolds([span(0, 1, 2), span(1, 2, 1.5)])).toEqual([
			{ startBeat: 0, endBeat: 1, extraBeats: 1 },
			{ startBeat: 1, endBeat: 2, extraBeats: 0.5 },
		]);
	});

	it('makes no hold without a fermata', () => {
		expect(fermataHolds([span(0, 1), span(1, 2)])).toEqual([]);
	});
});

const span = (
	onset: number,
	end: number,
	holdRatio: number | null = null,
): HeldSpan => ({ onset, end, holdRatio });
