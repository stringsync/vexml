import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

describe('Behind Bars band score layout (pp. 541–547)', () => {
	it.concurrent('draws wind band instrumental families with separate square brackets, family barlines, and per-stave labels', async () => {
		expect(await draw('band-family-brackets')).toMatchScreenshot(
			'engraving_band-family-brackets.png',
		);
	});

	it.concurrent('wind-band-family-brackets-barlines (pp. 541–543): brackets and bars each instrumental family separately with per-stave labels', async () => {
		const e = await engrave(
			'band-family-brackets',
			'wind-band-family-brackets-barlines',
		);
		const p0Top = must(e.lines(0, 0, 1)[0], 'flute top');
		const p0Bot = must(e.lines(0, 0, 1).at(-1), 'flute bottom');
		const p1Top = must(e.lines(0, 1, 1)[0], 'clarinet top');
		const p1Bot = must(e.lines(0, 1, 1).at(-1), 'clarinet bottom');
		const p2Top = must(e.lines(0, 2, 1)[0], 'horn top');
		const p2Bot = must(e.lines(0, 2, 1).at(-1), 'horn bottom');
		const p3Top = must(e.lines(0, 3, 1)[0], 'trumpet top');
		const p3Bot = must(e.lines(0, 3, 1).at(-1), 'trumpet bottom');

		const m0 = e.measureRect(0);
		const leftInks = e.inks.filter(
			(ink) => ink.box.x < m0.x + 15 && ink.box.h > 60,
		);
		const wwBracket = leftInks.find(
			(ink) =>
				ink.box.y <= p0Top + 5 &&
				bottomEdge(ink.box) >= p1Bot - 5 &&
				bottomEdge(ink.box) < p2Top,
		);
		const brassBracket = leftInks.find(
			(ink) =>
				ink.box.y > p1Bot &&
				ink.box.y <= p2Top + 5 &&
				bottomEdge(ink.box) >= p3Bot - 5,
		);

		const boundaryX = m0.x + m0.w;
		const barInks = e.inks.filter(
			(ink) =>
				ink.box.w <= 12 && Math.abs(ink.box.x + ink.box.w / 2 - boundaryX) < 12,
		);
		const wwBar = barInks.some(
			(ink) => ink.box.y <= p0Bot && bottomEdge(ink.box) >= p1Top,
		);
		const brassBar = barInks.some(
			(ink) => ink.box.y <= p2Bot && bottomEdge(ink.box) >= p3Top,
		);
		const gapBetweenFamilies = !barInks.some(
			(ink) => ink.box.y <= p1Bot && bottomEdge(ink.box) >= p2Top,
		);

		if (wwBracket) {
			markBox(e, wwBracket.box, 'Woodwind bracket');
		}
		if (brassBracket) {
			markBox(e, brassBracket.box, 'Brass bracket');
		}
		markBox(
			e,
			{ x: boundaryX - 4, y: p1Bot + 2, w: 8, h: p2Top - p1Bot - 4 },
			'Family barline break',
		);

		expect(
			e.check([
				wwBracket !== undefined,
				brassBracket !== undefined,
				wwBar,
				brassBar,
				gapBetweenFamilies,
			]),
		).toMatchMeasurements([true, true, true, true, true]);
	});

	it.concurrent('draws brass band timpani and single-line percussion bracketed and barred together below brass', async () => {
		expect(await draw('brass-band-percussion')).toMatchScreenshot(
			'engraving_brass-band-percussion.png',
		);
	});

	// vet-ignore simple-test-setup: engraving rule test title leads with rule id for vex rules settle
	it.concurrent('brass-band-percussion-barring (pp. 546–547): brackets and bars timpani and percussion staves together separate from brass', async () => {
		const e = await engrave(
			'brass-band-percussion',
			'brass-band-percussion-barring',
		);
		const p0Bot = must(e.lines(0, 0, 1).at(-1), 'brass bottom');
		const p1Top = must(e.lines(0, 1, 1)[0], 'timpani top');
		const p1Bot = must(e.lines(0, 1, 1).at(-1), 'timpani bottom');
		const p2Line = must(e.lines(0, 2, 1)[0], 'percussion line');

		const m0 = e.measureRect(0);
		const leftInks = e.inks.filter(
			(ink) => ink.box.x < m0.x + 15 && ink.box.h > 40,
		);
		const percBracket = leftInks.find(
			(ink) =>
				ink.box.y > p0Bot &&
				ink.box.y <= p1Top + 5 &&
				bottomEdge(ink.box) >= p2Line - 5,
		);

		const boundaryX = m0.x + m0.w;
		const barInks = e.inks.filter(
			(ink) =>
				ink.box.w <= 12 && Math.abs(ink.box.x + ink.box.w / 2 - boundaryX) < 12,
		);
		const percBarConnected = barInks.some(
			(ink) => ink.box.y <= p1Bot && bottomEdge(ink.box) >= p2Line - 2,
		);
		const brassGap = !barInks.some(
			(ink) => ink.box.y <= p0Bot && bottomEdge(ink.box) >= p1Top,
		);

		if (percBracket) {
			markBox(e, percBracket.box, 'Percussion bracket');
		}
		markBox(
			e,
			{ x: boundaryX - 4, y: p0Bot + 2, w: 8, h: p1Top - p0Bot - 4 },
			'Brass-percussion gap',
		);

		expect(
			e.check([percBracket !== undefined, percBarConnected, brassGap]),
		).toMatchMeasurements([true, true, true]);
	});
});
