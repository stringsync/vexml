import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { centre, markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

// Behind Bars, pp. 437–440, 446: vocal tuplets above stave, text size and horizontal underlay
// baseline, single-note and melisma syllable alignment, vocal note spacing, and elision underties.

describe('Behind Bars vocal tuplets, text underlay, spacing, and elision (pp. 437–440, 446)', () => {
	it.concurrent('draws vocal-underlay', async () => {
		expect(await draw('vocal-underlay')).toMatchScreenshot(
			'engraving_vocal-underlay.png',
		);
	});

	it.concurrent('vocal-tuplet-above (p. 437): places vocal tuplet indications above the stave away from lyrics', async () => {
		const e = await engrave('vocal-underlay', 'vocal-tuplet-above');
		const topLine = must(e.lines(0)[0], 'top stave line');
		const bottomLine = must(e.lines(0).at(-1), 'bottom stave line');
		const space = e.space(0);
		const tuplets = e.inMeasure('tuplet', 0).sort((a, b) => a.box.x - b.box.x);
		expect(tuplets.length).toBeGreaterThanOrEqual(2);
		for (const t of tuplets) {
			markBox(e, t.box, 'Tuplet');
		}
		const lyrics = e
			.inMeasure('lyric', 0)
			.filter(
				(l) =>
					l.box.y > bottomLine &&
					l.box.y < bottomLine + space * 6.5 &&
					l.box.h > space * 0.4,
			);
		expect(lyrics.length).toBe(7);
		for (const l of lyrics) {
			markBox(e, l.box, 'Lyric');
		}
		const allAboveStave = tuplets.every((t) => bottomEdge(t.box) < topLine);
		const allLyricsBelow = lyrics.every((l) => l.box.y > bottomLine);
		expect(e.check([allAboveStave, allLyricsBelow])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('vocal-text-size-and-style (p. 438): sets sung text below the stave in consistent roman type without shrinking long syllables', async () => {
		const e = await engrave('vocal-underlay', 'vocal-text-size-and-style');
		const bottomLine = must(e.lines(6).at(-1), 'bottom stave line');
		const space = e.space(6);
		// Exclude short centred hyphens (h <= 0.4 space) to measure syllable text boxes.
		const lyrics = e
			.inMeasure('lyric', 6)
			.filter(
				(l) =>
					l.box.y > bottomLine &&
					l.box.y < bottomLine + space * 6.5 &&
					l.box.h > space * 0.4,
			);
		expect(lyrics.length).toBe(10);
		for (const l of lyrics) {
			markBox(e, l.box, 'Lyric');
		}
		const allBelowStave = lyrics.every((l) => l.box.y > bottomLine);
		const heights = lyrics.map((l) => l.box.h);
		const minH = Math.min(...heights);
		const maxH = Math.max(...heights);
		// Consistent readable height across lengthy sixteenth-note syllables and short quarter-note syllables.
		const consistentSize = minH >= space * 0.7 && maxH <= space * 1.9;
		expect(e.check([allBelowStave, consistentSize])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('vocal-underlay-level-line (pp. 438–439): keeps sung text on one level horizontal baseline clear of low notes across the system', async () => {
		const e = await engrave('vocal-underlay', 'vocal-underlay-level-line');
		const bottomLine = must(e.lines(1).at(-1), 'bottom stave line');
		const space = e.space(1);
		const lyricsIn = (m: number) =>
			e
				.inMeasure('lyric', m)
				.filter(
					(l) =>
						l.box.y > bottomLine &&
						l.box.y < bottomLine + space * 6.5 &&
						l.box.h > space * 0.4,
				);
		const all = [...lyricsIn(1), ...lyricsIn(2)];
		expect(all.length).toBe(8);
		for (const l of all) {
			markBox(e, l.box, 'Lyric');
		}
		const tops = all.map((l) => l.box.y);
		// Syllables share one horizontal baseline so their top edges stay within ascender tolerance (~0.6 spaces).
		const flatBaseline = Math.max(...tops) - Math.min(...tops) <= space * 0.6;
		const lowNotes = [
			...e.headsIn(1).slice(2),
			must(e.headsIn(2)[2], 'A3 note in measure 3'),
		];
		const lowestHeadBottom = Math.max(
			...lowNotes.map((n) => bottomEdge(n.head)),
		);
		const clearOfLowNotes = all.every((l) => l.box.y > lowestHeadBottom);
		expect(e.check([flatBaseline, clearOfLowNotes])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('vocal-syllable-single-note-align (p. 439): centres both ordinary and very long single-note syllables under their noteheads', async () => {
		const e = await engrave(
			'vocal-underlay',
			'vocal-syllable-single-note-align',
		);
		const results = [3, 4].map((measure) => {
			const bottomLine = must(e.lines(measure).at(-1), 'bottom stave line');
			const space = e.space(measure);
			const heads = e.headsIn(measure);
			const lyrics = e
				.inMeasure('lyric', measure)
				.filter(
					(l) =>
						l.box.y > bottomLine &&
						l.box.y < bottomLine + space * 6.5 &&
						l.box.h > space * 0.4,
				)
				.sort((a, b) => a.box.x - b.box.x);
			for (const l of lyrics) {
				markBox(e, l.box, `M${measure + 1} syllable`);
			}
			const countMatches = lyrics.length === heads.length;
			const allCentred = lyrics.every((l, i) => {
				const head = heads[i];
				if (!head) {
					return false;
				}
				return Math.abs(centre(l.box) - centre(head.head)) <= 0.75 * space;
			});
			return countMatches && allCentred;
		});
		expect(e.check(results)).toMatchMeasurements([true, true]);
	});

	it.concurrent('vocal-syllable-melisma-left-align (pp. 439–440): left-aligns melisma and tied-note syllables under their first notehead', async () => {
		const e = await engrave(
			'vocal-underlay',
			'vocal-syllable-melisma-left-align',
		);
		const bottomLine = must(e.lines(5).at(-1), 'bottom stave line');
		const space = e.space(5);
		// Exclude horizontal extender lines (h <= 0.4 space) to measure syllable text boxes.
		const lyrics = e
			.inMeasure('lyric', 5)
			.filter(
				(l) =>
					l.box.y > bottomLine &&
					l.box.y < bottomLine + space * 6.5 &&
					l.box.h > space * 0.4,
			)
			.sort((a, b) => a.box.x - b.box.x);
		expect(lyrics.length).toBe(2);
		const [stay, tru] = lyrics;
		if (!stay || !tru) {
			throw new Error('expected Stay and true syllables in measure 6');
		}
		const heads = e.headsIn(5);
		expect(heads.length).toBe(6);
		const stayHead = must(heads[0], 'first melisma notehead').head;
		const trueHead = must(heads[4], 'first tied notehead').head;
		markBox(e, stay.box, 'Stay');
		markBox(e, tru.box, 'true');
		// Left edge of each syllable lines up with the left edge of its first notehead (within ~0.35 spaces).
		const stayLeftAligned = Math.abs(stay.box.x - stayHead.x) <= space * 0.35;
		const trueLeftAligned = Math.abs(tru.box.x - trueHead.x) <= space * 0.35;
		expect(e.check([stayLeftAligned, trueLeftAligned])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('vocal-note-spacing-long-syllables (p. 440): expands short-note spacing for long syllables while keeping longer durations wider', async () => {
		const e = await engrave(
			'vocal-underlay',
			'vocal-note-spacing-long-syllables',
		);
		const bottomLine = must(e.lines(6).at(-1), 'bottom stave line');
		const space = e.space(6);
		const lyrics = e
			.inMeasure('lyric', 6)
			.filter(
				(l) =>
					l.box.y > bottomLine &&
					l.box.y < bottomLine + space * 6.5 &&
					l.box.h > space * 0.4,
			)
			.sort((a, b) => a.box.x - b.box.x);
		expect(lyrics.length).toBe(10);
		for (const l of lyrics) {
			markBox(e, l.box, 'Lyric');
		}
		const noOverlap = lyrics.every((l, i) => {
			const next = lyrics[i + 1];
			return !next || l.box.x + l.box.w < next.box.x;
		});
		const heads = e.headsIn(6);
		expect(heads.length).toBe(10);
		const sixteenthGap =
			must(heads[1], '2nd 16th').head.x - must(heads[0], '1st 16th').head.x;
		const quarterGap =
			must(heads[5], '2nd quarter').head.x -
			must(heads[4], '1st quarter').head.x;
		const quarterWider = quarterGap > sixteenthGap;
		expect(e.check([noOverlap, quarterWider])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('vocal-elision-undertie (p. 446): draws a visible curved undertie beneath elided syllables joined by empty <elision/> and explicit <elision>‿</elision>', async () => {
		const e = await engrave('vocal-underlay', 'vocal-elision-undertie');
		const bottomLine = must(e.lines(7).at(-1), 'bottom stave line');
		const space = e.space(7);
		const lyrics = e
			.inMeasure('lyric', 7)
			.filter(
				(l) =>
					l.box.y > bottomLine &&
					l.box.y < bottomLine + space * 6.5 &&
					l.box.h > space * 0.4,
			)
			.sort((a, b) => a.box.x - b.box.x);
		expect(lyrics.length).toBe(4);
		for (const l of lyrics) {
			markBox(e, l.box, 'Lyric');
		}
		const [twoElided, threeElided, explicitUndertie, plain] = lyrics;
		if (!twoElided || !threeElided || !explicitUndertie || !plain) {
			throw new Error('expected four syllables in measure 8');
		}
		// None of the letters in measure 8 have descenders, so the undertie extends below the plain baseline.
		const plainBottom = bottomEdge(plain.box);
		const twoHasUndertie = bottomEdge(twoElided.box) > plainBottom;
		const threeHasUndertie = bottomEdge(threeElided.box) > plainBottom;
		const explicitHasUndertie = bottomEdge(explicitUndertie.box) > plainBottom;
		expect(
			e.check([twoHasUndertie, threeHasUndertie, explicitHasUndertie]),
		).toMatchMeasurements([true, true, true]);
	});
});
