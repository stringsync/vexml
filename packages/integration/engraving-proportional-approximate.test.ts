import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { centre, markBox } from './engraving-spacing-measures';

describe('Behind Bars proportional spacing and approximate pitch (pp. 629–650)', () => {
	it.concurrent('draws stemless black noteheads with slurs and articulations', async () => {
		expect(await draw('proportional-stemless')).toMatchScreenshot(
			'engraving_proportional-stemless.png',
		);
	});

	it.concurrent('draws headless stems and crossed noteheads for approximate pitch on a five-line stave', async () => {
		expect(await draw('approx-pitch-stave')).toMatchScreenshot(
			'engraving_approx-pitch-stave.png',
		);
	});

	it.concurrent('draws approximate-pitch noteheads on 1-line, 2-line, and 3-line staves', async () => {
		expect(await draw('approx-pitch-lines')).toMatchScreenshot(
			'engraving_approx-pitch-lines.png',
		);
	});

	it.concurrent('prop-stemless-notes (p. 631): draws stemless black noteheads with slur and articulations', async () => {
		const e = await engrave('proportional-stemless', 'prop-stemless-notes');
		const heads = e.headsIn(0);
		const stems = e.inMeasure('stem', 0);
		const slurs = e.inMeasure('slur', 0);
		const staccatos = e.inMeasure('staccato-dot', 0);
		const accents = e.inMeasure('accent', 0);
		expect(heads).toHaveLength(4);
		for (const [i, n] of heads.entries()) {
			markBox(e, n.head, `head ${i + 1}`);
		}
		expect(
			e.check([
				stems.length === 0,
				slurs.length === 1,
				staccatos.length === 2,
				accents.length === 1,
			]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('approx-headless-stems (p. 640): draws headless stems at varying staff heights with beams, flag, dot, and accent', async () => {
		const e = await engrave('approx-pitch-stave', 'approx-headless-stems');
		const noteheads = e.inMeasure('notehead', 0);
		const stems = e.inMeasure('stem', 0).sort((a, b) => a.box.x - b.box.x);
		const beams = e.inMeasure('beam', 0);
		const accents = e.inMeasure('accent', 0);
		for (const [i, s] of stems.entries()) {
			markBox(e, s.box, `stem ${i + 1}`);
		}
		expect(
			e.check([
				noteheads.length === 0,
				stems.length === 8,
				beams.length >= 2,
				accents.length === 1,
			]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('approx-crossed-noteheads (pp. 640–641): draws crossed noteheads at varying heights including chords and outer notes', async () => {
		const e = await engrave('approx-pitch-stave', 'approx-crossed-noteheads');
		const heads = e.headsIn(1);
		const topLine = must(e.lines(1)[0], 'top stave line');
		const bottomLine = must(e.lines(1)[4], 'bottom stave line');
		const accents = e.inMeasure('accent', 1);
		for (const [i, n] of heads.entries()) {
			markBox(e, n.head, `x-head ${i + 1}`);
		}
		const hasAbove = heads.some((h) => h.cy < topLine);
		const hasBelow = heads.some((h) => h.cy > bottomLine);
		expect(
			e.check([heads.length === 6, hasAbove, hasBelow, accents.length === 2]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('approx-single-line-pitch (p. 641): draws ordinary noteheads below, on, and above a single stave line', async () => {
		const e = await engrave('approx-pitch-lines', 'approx-single-line-pitch');
		// Reduced 1-line stave draws the middle nominal line (index 2).
		const lineY = must(e.lines(0, 0)[2], 'single stave line');
		const space = e.space(0, 0);
		const heads = e
			.inMeasure('notehead', 0, 0)
			.filter((h) => {
				const cy = h.box.y + h.box.h / 2;
				return cy >= lineY - 3 * space && cy <= lineY + 3 * space;
			})
			.sort((a, b) => a.box.x - b.box.x);
		for (const [i, h] of heads.entries()) {
			markBox(e, h.box, `head ${i + 1}`);
		}
		const cys = heads.map((h) => h.box.y + h.box.h / 2);
		const hasBelow = cys.some((cy) => cy > lineY + 0.3 * space);
		const hasOn = cys.some((cy) => Math.abs(cy - lineY) <= 0.3 * space);
		const hasAbove = cys.some((cy) => cy < lineY - 0.3 * space);
		expect(
			e.check([heads.length === 5, hasBelow, hasOn, hasAbove]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('approx-two-line-band (p. 641): draws ordinary noteheads across and around a two-line band', async () => {
		const e = await engrave('approx-pitch-lines', 'approx-two-line-band');
		// Reduced 2-line stave draws nominal lines 1 (upper) and 2 (lower).
		const lines = e.lines(0, 1);
		const topLine = must(lines[1], 'upper band line');
		const bottomLine = must(lines[2], 'lower band line');
		const space = e.space(0, 1);
		const heads = e
			.inMeasure('notehead', 0, 1)
			.filter((h) => {
				const cy = h.box.y + h.box.h / 2;
				return cy >= topLine - 3 * space && cy <= bottomLine + 3 * space;
			})
			.sort((a, b) => a.box.x - b.box.x);
		for (const [i, h] of heads.entries()) {
			markBox(e, h.box, `head ${i + 1}`);
		}
		const cys = heads.map((h) => h.box.y + h.box.h / 2);
		const hasBelow = cys.some((cy) => cy > bottomLine + 0.3 * space);
		const hasBetweenOrOn = cys.some(
			(cy) => cy >= topLine - 0.3 * space && cy <= bottomLine + 0.3 * space,
		);
		const hasAbove = cys.some((cy) => cy < topLine - 0.3 * space);
		const accents = e
			.inMeasure('accent', 0, 1)
			.filter(
				(a) =>
					a.box.y >= topLine - 5 * space && a.box.y <= bottomLine + 3 * space,
			);
		expect(
			e.check([
				heads.length === 5,
				hasBelow,
				hasBetweenOrOn,
				hasAbove,
				accents.length === 1,
			]),
		).toMatchMeasurements([true, true, true, true, true]);
	});

	it.concurrent('approx-three-line-grid (p. 642): draws ordinary noteheads and a chord across a three-line grid', async () => {
		const e = await engrave('approx-pitch-lines', 'approx-three-line-grid');
		// Reduced 3-line stave draws nominal lines 1 (top), 2 (middle), and 3 (bottom).
		const lines = e.lines(0, 2);
		const topLine = must(lines[1], 'top grid line');
		const bottomLine = must(lines[3], 'bottom grid line');
		const space = e.space(0, 2);
		const heads = e
			.inMeasure('notehead', 0, 2)
			.filter((h) => {
				const cy = h.box.y + h.box.h / 2;
				return cy >= topLine - 3 * space && cy <= bottomLine + 3 * space;
			})
			.sort((a, b) => a.box.x - b.box.x);
		for (const [i, h] of heads.entries()) {
			markBox(e, h.box, `head ${i + 1}`);
		}
		const chordHeads = heads.slice(2, 5);
		const chordAligned =
			chordHeads.length === 3 &&
			Math.abs(
				centre(must(chordHeads[0], 'chord low').box) -
					centre(must(chordHeads[2], 'chord high').box),
			) <= space;
		const cys = heads.map((h) => h.box.y + h.box.h / 2);
		const spansGrid =
			Math.min(...cys) <= topLine + 0.3 * space &&
			Math.max(...cys) >= bottomLine - 0.3 * space;
		const accents = e
			.inMeasure('accent', 0, 2)
			.filter(
				(a) =>
					a.box.y >= topLine - 5 * space && a.box.y <= bottomLine + 3 * space,
			);
		expect(
			e.check([
				heads.length === 6,
				chordAligned,
				spansGrid,
				accents.length === 1,
			]),
		).toMatchMeasurements([true, true, true, true]);
	});
});
