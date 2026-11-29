import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { centre, markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

// Behind Bars, pp. 433–434: vocal tenor octave-down treble clef, dynamics/expression above
// the stave, and vocal articulation placement with lyrics.

describe('Behind Bars vocal clefs, dynamics, and articulations (pp. 433–434)', () => {
	it.concurrent('draws vocal-tenor-clef', async () => {
		expect(await draw('vocal-tenor-clef')).toMatchScreenshot(
			'engraving_vocal-tenor-clef.png',
		);
	});

	it.concurrent('draws vocal-clef-dynamics', async () => {
		expect(await draw('vocal-clef-dynamics')).toMatchScreenshot(
			'engraving_vocal-clef-dynamics.png',
		);
	});

	it.concurrent('vocal-tenor-octave-clef (p. 433): draws an octave-down treble clef with a small 8 centred beneath its tail', async () => {
		const e = await engrave('vocal-tenor-clef', 'vocal-tenor-octave-clef');
		const clef = must(e.inMeasure('clef', 0)[0], 'tenor octave clef');
		const bottomLine = must(e.lines(0)[4], 'bottom stave line');
		const space = e.space(0);
		markBox(e, clef.box, 'Tenor 8vb clef');
		const belowBottomSpaces = (bottomEdge(clef.box) - bottomLine) / space;
		// Standard treble clef extends ~1.6 spaces below line 4; with the 8 beneath, it reaches >= 2.2 spaces.
		const hasSubscriptOctave =
			belowBottomSpaces >= 2.2 && belowBottomSpaces <= 4.0;
		expect(e.check(hasSubscriptOctave)).toMatchMeasurements(true);
	});

	it.concurrent('vocal-dynamics-above (p. 434): places dynamics, hairpins, and expression text above the stave when lyrics are present', async () => {
		const e = await engrave('vocal-clef-dynamics', 'vocal-dynamics-above');
		const results = [0, 1].map((measure) => {
			const topLine = must(e.lines(measure)[0], `m${measure + 1} top line`);
			const bottomLine = must(
				e.lines(measure)[4],
				`m${measure + 1} bottom line`,
			);
			const words = e.inMeasure('words', measure);
			const hairpin = must(
				e.inMeasure('hairpin', measure)[0],
				`m${measure + 1} hairpin`,
			);
			const lyrics = e.inMeasure('lyric', measure);
			for (const [i, w] of words.entries()) {
				markBox(e, w.box, `M${measure + 1} text ${i + 1}`);
			}
			markBox(e, hairpin.box, `M${measure + 1} hairpin`);
			const allWordsAbove =
				words.length >= 2 && words.every((w) => bottomEdge(w.box) < topLine);
			const hairpinAbove = bottomEdge(hairpin.box) < topLine;
			const lyricsBelow =
				lyrics.length >= 4 && lyrics.every((l) => l.box.y > bottomLine);
			const wordsClearHairpin = words.every(
				(w) =>
					w.box.x + w.box.w <= hairpin.box.x ||
					hairpin.box.x + hairpin.box.w <= w.box.x ||
					bottomEdge(w.box) <= hairpin.box.y ||
					bottomEdge(hairpin.box) <= w.box.y,
			);
			return allWordsAbove && hairpinAbove && lyricsBelow && wordsClearHairpin;
		});
		expect(e.check(results)).toMatchMeasurements([true, true]);
	});

	it.concurrent('vocal-articulation-placement (p. 434): keeps vocal articulations on the notehead side below up-stem notes and clear of lyrics', async () => {
		const e = await engrave(
			'vocal-clef-dynamics',
			'vocal-articulation-placement',
		);
		const kinds = ['accent', 'tenuto', 'staccato-dot', 'staccatissimo'];
		const results = [2, 3].map((measure) => {
			const bottomLine = must(e.lines(measure)[4], `m${measure + 1} bottom`);
			const heads = e.headsIn(measure);
			const articulations = kinds.flatMap((k) => e.inMeasure(k, measure));
			const lyrics = e
				.inMeasure('lyric', measure)
				.filter((l) => l.box.y > bottomLine);
			for (const [i, a] of articulations.entries()) {
				markBox(e, a.box, `M${measure + 1} art ${i + 1}`);
			}
			const minLyricTop = Math.min(...lyrics.map((l) => l.box.y));
			const hasMarks = articulations.length >= 4 && heads.length === 4;
			const clearOfLyrics =
				lyrics.length > 0 &&
				articulations.every((a) => bottomEdge(a.box) <= minLyricTop);
			const noteheadSide = articulations.every((a) => {
				const artCx = centre(a.box);
				const nearest = heads.reduce((best, h) =>
					Math.abs(centre(h.head) - artCx) < Math.abs(centre(best.head) - artCx)
						? h
						: best,
				);
				return a.box.y >= nearest.cy;
			});
			return hasMarks && clearOfLyrics && noteheadSide;
		});
		expect(e.check(results)).toMatchMeasurements([true, true]);
	});
});
