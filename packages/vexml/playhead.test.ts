import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import type { CursorChangeEvent, CursorGap } from './events';
import { FakeMarker } from './fake-marker';
import { Playhead } from './playhead';

function changeAt(rect: Rect, gap: CursorGap | null = null): CursorChangeEvent {
	return {
		timeMs: 0,
		timeBeats: 0,
		index: 0,
		position: { rect, getBoundingClientRect: () => ({}) as DOMRect },
		gap,
		active: [],
		highlighted: [],
		started: [],
		sustained: [],
		stopped: [],
		done: false,
	};
}

describe('Playhead', () => {
	it('shows a vertical bar straddling the onset x, spanning the system', () => {
		const marker = new FakeMarker();
		const view = new Playhead(marker); // default width 2
		view.render(changeAt(new Rect(10, 0, 1, 100)));
		expect(marker.shown).toEqual({
			rect: new Rect(9, 0, 2, 100),
			color: '#2563eb',
		});
	});

	it('hides immediately, tracks movement while hidden, and restores only the latest bar', () => {
		const marker = new FakeMarker();
		const view = new Playhead(marker);
		view.render(changeAt(new Rect(10, 0, 1, 100)));
		view.setVisible(false);
		expect(marker.shown).toBeNull();
		view.render(changeAt(new Rect(40, 0, 1, 100)));
		expect(marker.shown).toBeNull();
		view.setVisible(true);
		expect(marker.shown?.rect.x).toBe(39);
		expect(marker.disposed).toBe(false);
	});

	it('can start hidden before the first cursor snapshot', () => {
		const marker = new FakeMarker();
		const view = new Playhead(marker);
		view.setVisible(false);
		view.render(changeAt(new Rect(10, 0, 1, 100)));
		expect(marker.shows).toBe(0);
		view.setVisible(true);
		expect(marker.shows).toBe(1);
	});

	it('honors color and width options', () => {
		const marker = new FakeMarker();
		const view = new Playhead(marker, { color: 'red', widthPx: 4 });
		view.render(changeAt(new Rect(10, 5, 1, 80)));
		expect(marker.shown).toEqual({
			rect: new Rect(8, 5, 4, 80),
			color: 'red',
		});
	});

	it('redraws the current bar at a new width, and draws later bars at it', () => {
		const marker = new FakeMarker();
		const view = new Playhead(marker);
		view.setWidthPx(6);
		expect(marker.shows).toBe(0);
		view.render(changeAt(new Rect(10, 0, 1, 100)));
		expect(marker.shown?.rect).toEqual(new Rect(7, 0, 6, 100));
		view.setWidthPx(4);
		expect(marker.shown?.rect).toEqual(new Rect(8, 0, 4, 100));
	});

	it('moves its marker on each render and disposes it', () => {
		const marker = new FakeMarker();
		const view = new Playhead(marker);
		view.render(changeAt(new Rect(10, 0, 1, 100)));
		view.render(changeAt(new Rect(20, 0, 1, 100)));
		expect(marker.shown?.rect.x).toBe(19);
		view.dispose();
		expect(marker.disposed).toBe(true);
	});

	it('defaults to a full system-height vertical caret and configurable soft sweep wash inside gaps, with opt-in rail modes', () => {
		const caret = new FakeMarker();
		const tint = new FakeMarker();
		const track = new FakeMarker();
		const rail = new FakeMarker();
		const view = new Playhead(caret, {
			color: '#2563eb',
			gapMarkers: { tint, track, rail },
		});
		const card = new Rect(100, 20, 120, 100);

		// Taller system rect than the gap card (e.g. from high ledger notes in the same system).
		view.render(
			changeAt(new Rect(160, 5, 1, 130), {
				measureIndex: 1,
				rect: card,
				radius: 7,
				progress: 0.5,
			}),
		);
		expect(caret.shown).toEqual({
			rect: new Rect(159, 5, 2, 130),
			color: '#2563eb',
		});
		expect(tint.shown).toEqual({
			rect: new Rect(100, 20, 60, 100),
			color: 'rgba(37, 99, 235, 0.085)',
			clip: { rect: card, radius: 7 },
		});
		expect(track.shown).toBeNull();
		expect(rail.shown).toBeNull();

		view.setGapWash(false);
		expect(caret.shown).toEqual({
			rect: new Rect(159, 5, 2, 130),
			color: '#2563eb',
		});
		expect(tint.shown).toBeNull();
		expect(track.shown).toBeNull();
		expect(rail.shown).toBeNull();

		view.setGapWash(true);
		expect(tint.shown?.rect).toEqual(new Rect(100, 20, 60, 100));

		view.setGapMode('fill');
		expect(caret.shown).toBeNull();
		expect(tint.shown).toEqual({
			rect: new Rect(100, 20, 60, 100),
			color: 'rgba(37, 99, 235, 0.085)',
			clip: { rect: card, radius: 7 },
		});
		expect(track.shown).toEqual({
			rect: new Rect(100, 116.5, 120, 3.5),
			color: 'rgba(37, 99, 235, 0.15)',
			clip: { rect: card, radius: 7 },
		});
		expect(rail.shown).toEqual({
			rect: new Rect(100, 116.5, 60, 3.5),
			color: '#2563eb',
			clip: { rect: card, radius: 7 },
		});

		view.setGapMode('rail');
		expect(tint.shown).toEqual({
			rect: card,
			color: 'rgba(37, 99, 235, 0.075)',
			radius: 7,
			borderColor: 'rgba(37, 99, 235, 0.44)',
			borderWidth: 1.5,
		});
		expect(track.shown).toEqual({
			rect: new Rect(100, 116.5, 120, 3.5),
			color: 'rgba(37, 99, 235, 0.15)',
			clip: { rect: card, radius: 7 },
		});
		expect(rail.shown).toEqual({
			rect: new Rect(100, 116.5, 60, 3.5),
			color: '#2563eb',
			clip: { rect: card, radius: 7 },
		});

		view.setGapMode('highlight');
		expect(caret.shown).toBeNull();
		expect(tint.shown?.color).toBe('rgba(37, 99, 235, 0.09)');
		expect(track.shown).toBeNull();
		expect(rail.shown).toBeNull();

		view.setGapMode('caret');
		expect(caret.shown).toEqual({
			rect: new Rect(159, 5, 2, 130),
			color: '#2563eb',
		});
		expect(tint.shown).toBeNull();
		expect(track.shown).toBeNull();
		expect(rail.shown).toBeNull();

		view.setGapMode('caret-wash');
		expect(caret.shown).toEqual({
			rect: new Rect(159, 5, 2, 130),
			color: '#2563eb',
		});
		expect(tint.shown?.rect).toEqual(new Rect(100, 20, 60, 100));

		view.render(changeAt(new Rect(250, 5, 1, 130), null));
		expect(tint.shown).toBeNull();
		expect(track.shown).toBeNull();
		expect(rail.shown).toBeNull();
		expect(caret.shown).toEqual({
			rect: new Rect(249, 5, 2, 130),
			color: '#2563eb',
		});

		view.dispose();
		expect(caret.disposed).toBe(true);
		expect(tint.disposed).toBe(true);
		expect(track.disposed).toBe(true);
		expect(rail.disposed).toBe(true);
	});

	it('respects gapWash: false from construction', () => {
		const caret = new FakeMarker();
		const tint = new FakeMarker();
		const track = new FakeMarker();
		const rail = new FakeMarker();
		const view = new Playhead(caret, {
			color: '#2563eb',
			gapWash: false,
			gapMarkers: { tint, track, rail },
		});
		view.render(
			changeAt(new Rect(160, 20, 1, 100), {
				measureIndex: 0,
				rect: new Rect(100, 20, 120, 100),
				radius: 5,
				progress: 0.5,
			}),
		);
		expect(caret.shown).toEqual({
			rect: new Rect(159, 20, 2, 100),
			color: '#2563eb',
		});
		expect(tint.shown).toBeNull();
		expect(track.shown).toBeNull();
		expect(rail.shown).toBeNull();
	});
});
