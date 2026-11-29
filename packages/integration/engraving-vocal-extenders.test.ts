import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';

// Behind Bars, p. 447: vocal melisma extender baseline level, endpoint at the last written
// notehead, continuation across short rests, and system-break continuation.

describe('Behind Bars vocal extenders (p. 447)', () => {
	it.concurrent('draws vocal-extenders', async () => {
		expect(await draw('vocal-extenders')).toMatchScreenshot(
			'engraving_vocal-extenders.png',
		);
	});

	it.concurrent('vocal-extender-baseline-and-end (p. 447): draws baseline-level extenders after punctuation, omits on single notes, and crosses barlines to the final written notehead', async () => {
		const e = await engrave(
			'vocal-extenders',
			'vocal-extender-baseline-and-end',
		);
		const bottomLine = must(e.lines(0).at(-1), 'bottom stave line');
		const space = e.space(0);
		const m1Rect = e.measureRect(0);
		const m2Rect = e.measureRect(1);
		const m1Lyrics = e
			.inMeasure('lyric', 0)
			.filter((l) => l.box.y > bottomLine && l.box.y < bottomLine + space * 6.5)
			.sort((a, b) => a.box.x - b.box.x);
		const waitLyric = must(m1Lyrics[0], 'wait, lyric in measure 1');
		const stillLyric = must(m1Lyrics[1], 'still lyric in measure 1');
		const callLyric = must(m1Lyrics[2], 'call! lyric in measure 1');
		const m1Heads = e.headsIn(0);
		const secondHead = must(m1Heads[1], 'second eighth notehead in measure 1');
		const m2Head = must(e.headsIn(1)[0], 'tied half notehead in measure 2');

		const extenders = e.inks
			.filter(
				(ink) =>
					ink.box.x >= m1Rect.x &&
					ink.box.x + ink.box.w <= m2Rect.x + m2Rect.w + 4 &&
					ink.box.y > bottomLine &&
					ink.box.y < bottomLine + space * 6.5 &&
					ink.box.h <= 4 &&
					ink.box.w > space * 2,
			)
			.sort((a, b) => a.box.x - b.box.x);

		const waitExtender = extenders.find(
			(ink) =>
				ink.box.x >= waitLyric.box.x + waitLyric.box.w - 4 &&
				ink.box.x < stillLyric.box.x,
		);
		const stillExtender = extenders.find(
			(ink) =>
				ink.box.x >= stillLyric.box.x + stillLyric.box.w - 4 &&
				ink.box.x < callLyric.box.x,
		);
		const callExtender = extenders.find(
			(ink) => ink.box.x >= callLyric.box.x + callLyric.box.w - 4,
		);

		markBox(e, waitLyric.box, 'wait,');
		markBox(e, callLyric.box, 'call!');
		if (waitExtender) {
			markBox(e, waitExtender.box, 'wait extender');
		}
		if (callExtender) {
			markBox(e, callExtender.box, 'call cross-barline extender');
		}

		const waitOk =
			waitExtender !== undefined &&
			waitExtender.box.x + waitExtender.box.w >= secondHead.head.x &&
			waitExtender.box.x + waitExtender.box.w <=
				secondHead.head.x + secondHead.head.w + space;
		const callOk =
			callExtender !== undefined &&
			callExtender.box.x + callExtender.box.w > m1Rect.x + m1Rect.w &&
			callExtender.box.x + callExtender.box.w >= m2Head.head.x &&
			callExtender.box.x + callExtender.box.w <=
				m2Head.head.x + m2Head.head.w + space &&
			Math.abs(callExtender.box.y - (callLyric.box.y + callLyric.box.h)) <=
				space * 0.6;
		const ok = waitOk && stillExtender === undefined && callOk;
		expect(e.check(ok)).toMatchMeasurements(true);
	});

	it.concurrent('vocal-extender-across-rests (p. 447): continues an extender uninterrupted beneath short rests within a syllable', async () => {
		const e = await engrave('vocal-extenders', 'vocal-extender-across-rests');
		const bottomLine = must(e.lines(2).at(-1), 'bottom stave line');
		const space = e.space(2);
		const lyric = must(
			e
				.inMeasure('lyric', 2)
				.find(
					(l) => l.box.y > bottomLine && l.box.y < bottomLine + space * 6.5,
				),
			'drift lyric in measure 3',
		);
		const heads = e.headsIn(2);
		const lastHead = must(heads.at(-1), 'final quarter note in measure 3');
		// Find the horizontal extender ink below the stave in measure 3 spanning past the rests to the last notehead.
		const mRect = e.measureRect(2);
		const extender = e.inks.find(
			(ink) =>
				ink.box.x >= mRect.x &&
				ink.box.x + ink.box.w <= mRect.x + mRect.w + 4 &&
				ink.box.y > bottomLine &&
				ink.box.y < bottomLine + space * 6.5 &&
				ink.box.h <= 4 &&
				ink.box.w > space * 5,
		);
		markBox(e, lyric.box, 'Syllable');
		if (extender) {
			markBox(e, extender.box, 'Extender across rests');
		}
		const reachesLastHead =
			extender !== undefined &&
			extender.box.x >= lyric.box.x + lyric.box.w - 4 &&
			extender.box.x + extender.box.w >= lastHead.head.x;
		expect(e.check(reachesLastHead)).toMatchMeasurements(true);
	});

	it.concurrent('vocal-extender-system-break (p. 447): stops at system-end barline before cautionary signatures and resumes before first note of new system', async () => {
		const e = await engrave('vocal-extenders', 'vocal-extender-system-break');
		const m5Bottom = must(e.lines(4).at(-1), 'bottom stave line in measure 5');
		const m6Bottom = must(e.lines(5).at(-1), 'bottom stave line in measure 6');
		const space = e.space(4);
		const m5Rect = e.measureRect(4);
		const m6Rect = e.measureRect(5);
		const wardLyric = must(
			e
				.inMeasure('lyric', 4)
				.filter((l) => l.box.y > m5Bottom && l.box.y < m5Bottom + space * 6.5)
				.sort((a, b) => a.box.x - b.box.x)
				.at(-1),
			'ward lyric in measure 5',
		);
		const nowLyric = must(
			e
				.inMeasure('lyric', 5)
				.find((l) => l.box.y > m6Bottom && l.box.y < m6Bottom + space * 6.5),
			'now. lyric in measure 6',
		);
		const m6Heads = e.headsIn(5);
		const m6First = must(m6Heads[0], 'first notehead in measure 6');
		const m6Second = must(m6Heads[1], 'second notehead in measure 6');

		const outgoing = e.inks.find(
			(ink) =>
				ink.box.x >= wardLyric.box.x + wardLyric.box.w - 4 &&
				ink.box.x + ink.box.w <= m5Rect.x + m5Rect.w + 4 &&
				ink.box.y > m5Bottom &&
				ink.box.y < m5Bottom + space * 6.5 &&
				ink.box.h <= 4 &&
				ink.box.w > space,
		);
		const resumed = e.inks.find(
			(ink) =>
				ink.box.x >= m6Rect.x &&
				ink.box.x < m6First.head.x &&
				ink.box.x + ink.box.w <= m6Rect.x + m6Rect.w + 4 &&
				ink.box.y > m6Bottom &&
				ink.box.y < m6Bottom + space * 6.5 &&
				ink.box.h <= 4 &&
				ink.box.w > space * 2,
		);

		markBox(e, wardLyric.box, 'ward');
		if (outgoing) {
			markBox(e, outgoing.box, 'System-end extender');
		}
		if (resumed) {
			markBox(e, resumed.box, 'Resumed extender');
		}

		// Outgoing extender stops at the closing barline before the cautionary Bb key and 3/4 time.
		const outgoingOk =
			outgoing !== undefined &&
			outgoing.box.x + outgoing.box.w < m5Rect.x + m5Rect.w - space * 3 &&
			Math.abs(outgoing.box.y - (wardLyric.box.y + wardLyric.box.h)) <=
				space * 0.6;
		// Resumed extender starts just before the first note and runs to the second notehead.
		const resumedOk =
			resumed !== undefined &&
			resumed.box.x >= m6Rect.x + space * 3 &&
			resumed.box.x < m6First.head.x &&
			resumed.box.x + resumed.box.w >= m6Second.head.x &&
			resumed.box.x + resumed.box.w <=
				m6Second.head.x + m6Second.head.w + space &&
			Math.abs(resumed.box.y - (nowLyric.box.y + nowLyric.box.h)) <=
				space * 0.6;
		expect(e.check(outgoingOk && resumedOk)).toMatchMeasurements(true);
	});
});
