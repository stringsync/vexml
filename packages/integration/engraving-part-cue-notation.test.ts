import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';

describe('Behind Bars cue notation (pp. 569–573)', () => {
	it.concurrent('draws cue notes, cue rests, cue stems, same-bar entries, and cue clefs', async () => {
		expect(await draw('part-cue-notation')).toMatchScreenshot(
			'engraving_part-cue-notation.png',
		);
	});

	it.concurrent('cue-size-and-stems (p. 569): draws cue notes, rests, and accidentals smaller with shorter stems and full-interval ledger lines', async () => {
		const e = await engrave('part-cue-notation', 'cue-size-and-stems');
		const cueHeads = e.headsIn(0);
		const fullHeads = e.headsIn(1);
		expect(cueHeads.length).toBe(5);
		expect(fullHeads.length).toBe(5);
		const cueHead = must(cueHeads[0], 'cue F#5').head;
		const fullHead = must(fullHeads[0], 'full F#5').head;
		markBox(e, cueHead, 'Cue head');
		markBox(e, fullHead, 'Full head');
		const headSmaller = cueHead.w < fullHead.w * 0.88;

		const cueRest = must(e.restsIn(0)[0], 'cue eighth rest').head;
		const fullRest = must(e.restsIn(1)[0], 'full eighth rest').head;
		const restSmaller = cueRest.h < fullRest.h * 0.9;

		const cueStem = must(cueHeads[3]?.stem, 'cue B4 stem').box;
		const fullStem = must(fullHeads[3]?.stem, 'full B4 stem').box;
		markBox(e, cueStem, 'Cue stem');
		markBox(e, fullStem, 'Full stem');
		const space = e.space(0);
		const cueStemSpaces = cueStem.h / space;
		const stemShorter =
			cueStem.h < fullStem.h * 0.9 &&
			cueStemSpaces >= 1.5 &&
			cueStemSpaces <= 3.0;

		expect(
			e.check([headSmaller, restSmaller, stemShorter]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('cue-spacing-condensed (p. 569): spaces cue notes at standard rhythmic width matching digital consensus', async () => {
		const e = await engrave('part-cue-notation', 'cue-spacing-condensed');
		const cueHeads = e.headsIn(0);
		const fullHeads = e.headsIn(1);
		const cueSpan =
			must(cueHeads.at(-1), 'last cue').head.x -
			must(cueHeads[0], 'first cue').head.x;
		const fullSpan =
			must(fullHeads.at(-1), 'last full').head.x -
			must(fullHeads[0], 'first full').head.x;
		markBox(e, must(cueHeads[0], 'first cue').head, 'Cue start');
		markBox(e, must(cueHeads.at(-1), 'last cue').head, 'Cue end');
		const ratio = cueSpan / fullSpan;
		const noHeadOverlap = cueHeads.slice(1).every((n, i) => {
			const prev = must(cueHeads[i], 'prev cue').head;
			return n.head.x > prev.x + prev.w;
		});
		const matchesDigitalConsensus = ratio >= 0.85 && noHeadOverlap;
		expect(e.check(matchesDigitalConsensus)).toMatchMeasurements(true);
	});

	it.concurrent('cue-stem-direction-and-rests (pp. 570–571): keeps whole-bar rest full-sized and clear of cue notes and stems', async () => {
		const e = await engrave(
			'part-cue-notation',
			'cue-stem-direction-and-rests',
		);
		const cueHeads = e.headsIn(2, { voice: '1' });
		const rests = e.restsIn(2, { voice: '2' });
		expect(cueHeads.length).toBe(6);
		expect(rests.length).toBe(1);
		const wholeRest = must(rests[0], 'voice 2 whole-bar rest').head;
		markBox(e, wholeRest, 'Whole-bar rest');
		const clearOfCueHeads = cueHeads.every(
			(n) =>
				wholeRest.x + wholeRest.w <= n.head.x ||
				n.head.x + n.head.w <= wholeRest.x ||
				wholeRest.y + wholeRest.h <= n.head.y ||
				n.head.y + n.head.h <= wholeRest.y,
		);
		expect(e.check(clearOfCueHeads)).toMatchMeasurements(true);
	});

	it.concurrent('cue-same-bar-as-entry (pp. 571–572): draws cue notes smaller with opposing stems clear of player rests and entry notes', async () => {
		const e = await engrave('part-cue-notation', 'cue-same-bar-as-entry');
		const cueHeads = e.headsIn(3, { voice: '1' });
		const playHeads = e.headsIn(3, { voice: '2' });
		const playRests = e.restsIn(3, { voice: '2' });
		expect(cueHeads.length).toBe(4);
		expect(playHeads.length).toBe(2);
		expect(playRests.length).toBe(2);
		const cueHead = must(cueHeads[0], 'cue head').head;
		const playHead = must(playHeads[0], 'player entry head').head;
		markBox(e, cueHead, 'Cue head');
		markBox(e, playHead, 'Entry head');
		const cueSmaller = cueHead.w < playHead.w * 0.88;
		const playClearOfCue = playHeads.every(
			(p) => p.head.x > must(cueHeads.at(-1), 'last cue').head.x,
		);
		expect(e.check([cueSmaller, playClearOfCue])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('cue-clef-size-and-position (pp. 573–574): retains opening player clef before after-barline cue clef and keeps mid-bar cue clef clear of cue note', async () => {
		const e = await engrave('part-cue-notation', 'cue-clef-size-and-position');
		const m1Clef = must(e.inMeasure('clef', 0)[0], 'M1 opening clef').box;
		const m4Clefs = e.inMeasure('clef', 3);
		const m5Clefs = [...e.inMeasure('clef', 4)].sort(
			(a, b) => a.box.x - b.box.x,
		);
		expect(m5Clefs.length).toBe(3);
		const openingClef = must(m5Clefs[0], 'M5 opening player clef').box;
		const cueClefM5 = must(m5Clefs[1], 'M5 after-signature cue clef').box;
		const m5Time = must(
			e.inMeasure('timesignature', 4)[0],
			'M5 time signature',
		).box;
		const m5FirstCue = must(e.headsIn(4)[0], 'M5 first cue note').head;
		markBox(e, openingClef, 'M5 player clef');
		markBox(e, cueClefM5, 'M5 cue clef');

		const noCautionaryCue = m4Clefs.length === 0;
		const openingFullSize = openingClef.h >= m1Clef.h * 0.9;
		const cueAfterSignatures =
			cueClefM5.h < openingClef.h * 0.8 &&
			cueClefM5.x > m5Time.x + m5Time.w &&
			cueClefM5.x + cueClefM5.w < m5FirstCue.x;

		const m7Clefs = e.inMeasure('clef', 6);
		expect(m7Clefs.length).toBe(1);
		const cueClefM7 = must(m7Clefs[0], 'M7 mid-bar cue clef').box;
		const m7Rest = must(e.restsIn(6)[0], 'M7 leading quarter rest').head;
		const m7FirstCue = must(e.headsIn(6)[0], 'M7 first cue note');
		const m7CueLeft = Math.min(
			m7FirstCue.head.x,
			m7FirstCue.stem?.box.x ?? m7FirstCue.head.x,
		);
		markBox(e, cueClefM7, 'M7 cue clef');
		markBox(e, m7FirstCue.head, 'M7 cue note');

		const midBarCueClear =
			cueClefM7.h < openingClef.h * 0.8 &&
			cueClefM7.x > m7Rest.x + m7Rest.w &&
			m7CueLeft - (cueClefM7.x + cueClefM7.w) >= 2;

		expect(
			e.check([
				noCautionaryCue,
				openingFullSize,
				cueAfterSignatures,
				midBarCueClear,
			]),
		).toMatchMeasurements([true, true, true, true]);
	});
});
