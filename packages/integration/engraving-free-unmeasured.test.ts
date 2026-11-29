import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { centre, markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

const FERMATA_KINDS = new Set(['fermata', 'vexml-fermata']);

describe('Behind Bars rhythmic independence and unmeasured bars (pp. 611–628)', () => {
	it.concurrent('draws senza misura X, curlew signs, stemless black notes, and single-stave winged repeats', async () => {
		expect(await draw('free-unmeasured')).toMatchScreenshot(
			'engraving_free-unmeasured.png',
		);
	});

	it.concurrent('free-senza-misura-x (pp. 611–612): omits the X symbol in senza misura bars and restates 2/4 when metred music resumes', async () => {
		const e = await engrave('free-unmeasured', 'free-senza-misura-x');
		const m2Time = e.inMeasure('timesignature', 1);
		const m3Time = e.inMeasure('timesignature', 2);
		for (const [i, t] of m3Time.entries()) {
			markBox(e, t.box, `M3 time ${i + 1}`);
		}
		expect(
			e.check([m2Time.length === 0, m3Time.length >= 1]),
		).toMatchMeasurements([true, true]);
	});

	it.concurrent('free-curlew-sign (p. 612): places Britten’s Curlew sign above a sustained note and a whole rest', async () => {
		const e = await engrave('free-unmeasured', 'free-curlew-sign');
		const results: boolean[] = [];
		for (const [m, label] of [
			[3, 'M4 note curlew'],
			[4, 'M5 rest curlew'],
		] as const) {
			const topLine = must(e.lines(m)[0], `M${m + 1} top stave line`);
			const space = e.space(m);
			const rect = e.measureRect(m);
			const fermatas = e.inks.filter(
				(ink) =>
					FERMATA_KINDS.has(ink.kind) &&
					centre(ink.box) >= rect.x &&
					centre(ink.box) <= rect.x + rect.w,
			);
			const target =
				m === 3
					? must(e.headsIn(m)[0], 'M4 whole note').head
					: must(e.restsIn(m)[0], 'M5 whole rest').head;
			const curlew = must(fermatas[0], label);
			markBox(e, curlew.box, label);
			results.push(
				bottomEdge(curlew.box) < topLine &&
					Math.abs(centre(curlew.box) - centre(target)) <= 0.5 * space,
			);
		}
		expect(e.check(results)).toMatchMeasurements([true, true]);
	});

	it.concurrent('free-stemless-black-notes (p. 628): draws stemless black noteheads for free-duration notes', async () => {
		const e = await engrave('free-unmeasured', 'free-stemless-black-notes');
		const heads = e.headsIn(5);
		const stems = e.inMeasure('stem', 5);
		for (const [i, h] of heads.entries()) {
			markBox(e, h.head, `head ${i + 1}`);
		}
		expect(
			e.check([heads.length === 4, stems.length === 0]),
		).toMatchMeasurements([true, true]);
	});

	it.concurrent('free-winged-repeat (p. 623): draws curved wings above and below single-stave independent-repetition barlines', async () => {
		const e = await engrave('free-unmeasured', 'free-winged-repeat');
		const topLine = must(e.lines(6)[0], 'M7 top stave line');
		const bottomLine = must(e.lines(6)[4], 'M7 bottom stave line');
		const wings = e.inMeasure('repeat-wing', 6);
		for (const [i, w] of wings.entries()) {
			markBox(e, w.box, `wing ${i + 1}`);
		}
		const hasAbove = wings.some((w) => w.box.y < topLine);
		const hasBelow = wings.some((w) => bottomEdge(w.box) > bottomLine);
		expect(
			e.check([wings.length >= 1, hasAbove, hasBelow]),
		).toMatchMeasurements([true, true, true]);
	});
});
