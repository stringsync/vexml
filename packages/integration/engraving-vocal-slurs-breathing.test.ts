import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

// Behind Bars, pp. 435–436: vocal syllabic slurs (short on mid/low pitches, long above)
// and vocal breath tick and comma above the stave.

describe('Behind Bars vocal syllabic slurs and breathing marks (pp. 435–436)', () => {
	it.concurrent('draws vocal-slurs-breathing', async () => {
		expect(await draw('vocal-slurs-breathing')).toMatchScreenshot(
			'engraving_vocal-slurs-breathing.png',
		);
	});

	it.concurrent('vocal-short-slur-placement (p. 436): keeps short syllabic slurs on the notehead side below up-stem notes and clear of lyrics', async () => {
		const e = await engrave(
			'vocal-slurs-breathing',
			'vocal-short-slur-placement',
		);
		const results = [0, 1].map((measure) => {
			const heads = e.headsIn(measure);
			const slurs = e
				.inMeasure('slur', measure)
				.sort((a, b) => a.box.x - b.box.x);
			const lyrics = e.inMeasure('lyric', measure);
			for (const [i, s] of slurs.entries()) {
				markBox(e, s.box, `M${measure + 1} slur ${i + 1}`);
			}
			const minLyricTop = Math.min(...lyrics.map((l) => l.box.y));
			const hasTwo = slurs.length === 2;
			const belowHeads = slurs.every((s, idx) => {
				const left = must(
					heads[idx * 2],
					`m${measure + 1} pair ${idx + 1} left`,
				);
				return s.box.y >= left.cy;
			});
			const clearOfLyrics = slurs.every(
				(s) => bottomEdge(s.box) <= minLyricTop,
			);
			return hasTwo && belowHeads && clearOfLyrics;
		});
		expect(e.check(results)).toMatchMeasurements([true, true]);
	});

	it.concurrent('vocal-long-slur-above (p. 436): keeps the long syllabic slur on the notehead side below up-stem notes and clear of lyrics', async () => {
		const e = await engrave('vocal-slurs-breathing', 'vocal-long-slur-above');
		const bottomLine = must(e.lines(2)[4], 'M3 bottom stave line');
		const heads = e.headsIn(2);
		const slur = must(e.inMeasure('slur', 2)[0], 'M3 long syllabic slur');
		const lyrics = e.inMeasure('lyric', 2).filter((l) => l.box.y > bottomLine);
		markBox(e, slur.box, 'Long syllabic slur');
		const first = must(heads[0], 'M3 first note');
		const last = must(heads.at(-1), 'M3 last note');
		const minLyricTop = Math.min(...lyrics.map((l) => l.box.y));
		const belowHeads = slur.box.y >= Math.min(first.cy, last.cy);
		const clearOfLyrics =
			lyrics.length > 0 && bottomEdge(slur.box) <= minLyricTop;
		expect(e.check({ belowHeads, clearOfLyrics })).toMatchMeasurements({
			belowHeads: true,
			clearOfLyrics: true,
		});
	});

	it.concurrent('vocal-breath-mark-tick-comma (p. 436): draws a tick on beat 2 and a comma on beat 4 above the stave', async () => {
		const e = await engrave(
			'vocal-slurs-breathing',
			'vocal-breath-mark-tick-comma',
		);
		const space = e.space(3);
		const top = must(e.lines(3)[0], 'top stave line');
		const marks = e
			.inMeasure('breath-mark', 3)
			.sort((a, b) => a.box.x - b.box.x);
		const tick = must(marks[0], 'tick in measure 4');
		const comma = must(marks[1], 'comma in measure 4');
		markBox(e, tick.box, 'Tick');
		markBox(e, comma.box, 'Comma');
		const above =
			bottomEdge(tick.box) <= top + 0.1 * space &&
			bottomEdge(comma.box) <= top + 0.1 * space;
		const distinct = tick.box.w > comma.box.w + 0.05 * space;
		expect(e.check([marks.length === 2, above, distinct])).toMatchMeasurements([
			true,
			true,
			true,
		]);
	});
});
