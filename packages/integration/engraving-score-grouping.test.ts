import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

describe('Behind Bars percussion and divided-string grouping and barring (pp. 533–536)', () => {
	it.concurrent('draws percussion-section-brackets', async () => {
		expect(await draw('percussion-section-brackets')).toMatchScreenshot(
			'engraving_percussion-section-brackets.png',
		);
	});

	it.concurrent('draws percussion-single-line-barlines', async () => {
		expect(await draw('percussion-single-line-barlines')).toMatchScreenshot(
			'engraving_percussion-single-line-barlines.png',
		);
	});

	it.concurrent('draws divided-strings-layout', async () => {
		expect(await draw('divided-strings-layout')).toMatchScreenshot(
			'engraving_divided-strings-layout.png',
		);
	});

	it.concurrent('score-perc-margin-brackets (pp. 533–534): leaves timpani unbracketed above square-bracketed percussion with inner marimba brace', async () => {
		const e = await engrave(
			'percussion-section-brackets',
			'score-perc-margin-brackets',
		);
		const timpTop = must(e.lines(0, 0, 1)[0], 'timpani top');
		const timpBottom = must(e.lines(0, 0, 1).at(-1), 'timpani bottom');
		const marTop = must(e.lines(0, 1, 1)[0], 'marimba top');
		const marBottom = must(e.lines(0, 1, 2).at(-1), 'marimba bottom');
		const snareLine = must(e.lines(0, 2, 1)[0], 'snare line');
		const m0 = e.measureRect(0);
		const leftInks = e.inks.filter(
			(ink) => ink.box.x < m0.x + 35 && ink.box.h > 60,
		);
		const systemicLine = leftInks.find(
			(ink) => ink.box.y <= timpTop + 5 && bottomEdge(ink.box) >= snareLine - 5,
		);
		const percBracket = leftInks.find(
			(ink) =>
				ink.box.y > timpBottom &&
				ink.box.y <= marTop + 5 &&
				bottomEdge(ink.box) >= snareLine - 5,
		);
		const marBrace = leftInks.find(
			(ink) =>
				ink.box.y > timpBottom &&
				ink.box.y <= marTop + 5 &&
				bottomEdge(ink.box) >= marBottom - 5 &&
				bottomEdge(ink.box) < snareLine - 10,
		);
		if (systemicLine) {
			markBox(e, systemicLine.box, 'Systemic barline');
		}
		if (percBracket) {
			markBox(e, percBracket.box, 'Percussion bracket');
		}
		if (marBrace) {
			markBox(e, marBrace.box, 'Marimba brace');
		}
		const ok =
			systemicLine !== undefined &&
			percBracket !== undefined &&
			marBrace !== undefined &&
			percBracket !== marBrace &&
			percBracket.box.x >= 0 &&
			percBracket.box.x < marBrace.box.x &&
			marBrace.box.x + marBrace.box.w <= systemicLine.box.x + 1;
		expect(e.check(ok)).toMatchMeasurements(true);
	});

	it.concurrent('score-perc-timpani-separate-barlines (p. 534): keeps timpani barlines separate from continuous percussion barlines', async () => {
		const e = await engrave(
			'percussion-section-brackets',
			'score-perc-timpani-separate-barlines',
		);
		const timpBottom = must(e.lines(0, 0, 1).at(-1), 'timpani bottom');
		const marTop = must(e.lines(0, 1, 1)[0], 'marimba top');
		const snareLine = must(e.lines(0, 2, 1)[0], 'snare line');
		const m0 = e.measureRect(0);
		const boundaryX = m0.x + m0.w;
		const barInks = e.inks.filter(
			(ink) =>
				ink.box.w <= 12 && Math.abs(ink.box.x + ink.box.w / 2 - boundaryX) < 12,
		);
		const crossesTimpGap = barInks.some(
			(ink) => ink.box.y <= timpBottom + 2 && bottomEdge(ink.box) >= marTop - 2,
		);
		const percContinuous = barInks.find(
			(ink) =>
				ink.box.y > timpBottom &&
				ink.box.y <= marTop + 5 &&
				bottomEdge(ink.box) >= snareLine - 5,
		);
		markBox(
			e,
			{ x: boundaryX - 4, y: timpBottom + 2, w: 8, h: marTop - timpBottom - 4 },
			'Timpani gap clear',
		);
		if (percContinuous) {
			markBox(e, percContinuous.box, 'Percussion barline');
		}
		const ok = !crossesTimpGap && percContinuous !== undefined;
		expect(e.check(ok)).toMatchMeasurements(true);
	});

	it.concurrent('score-perc-single-line-barlines (p. 534): extends continuous barlines beyond outside single-line percussion staves', async () => {
		const e = await engrave(
			'percussion-single-line-barlines',
			'score-perc-single-line-barlines',
		);
		const topLines = e.lines(0, 0, 1);
		const botLines = e.lines(0, 2, 1);
		const topLine = must(
			topLines[Math.floor(topLines.length / 2)],
			'perc 1 visible line',
		);
		const botLine = must(
			botLines[Math.floor(botLines.length / 2)],
			'perc 3 visible line',
		);
		const m0 = e.measureRect(0);
		const boundaryX = m0.x + m0.w;
		const bar = e.inks.find(
			(ink) =>
				ink.box.w <= 12 &&
				Math.abs(ink.box.x + ink.box.w / 2 - boundaryX) < 12 &&
				ink.box.h > 40,
		);
		if (bar) {
			markBox(e, bar.box, 'Continuous barline');
		}
		const topExtend = bar ? topLine - bar.box.y : 0;
		const botExtend = bar ? bottomEdge(bar.box) - botLine : 0;
		const ok = bar !== undefined && topExtend >= 5 && botExtend >= 5;
		expect(e.check(ok)).toMatchMeasurements(true);
	});

	it.concurrent('score-divided-strings-barlines (pp. 534–536): joins each divided string section with its own bracket and continuous barlines', async () => {
		const e = await engrave(
			'divided-strings-layout',
			'score-divided-strings-barlines',
		);
		const v1aTop = must(e.lines(0, 0, 1)[0], 'vln 1a top');
		const v1bBottom = must(e.lines(0, 1, 1).at(-1), 'vln 1b bottom');
		const v2aTop = must(e.lines(0, 2, 1)[0], 'vln 2a top');
		const v2bBottom = must(e.lines(0, 3, 1).at(-1), 'vln 2b bottom');
		const m0 = e.measureRect(0);
		const boundaryX = m0.x + m0.w;
		const leftInks = e.inks.filter(
			(ink) => ink.box.x < m0.x + 15 && ink.box.h > 60,
		);
		const v1Bracket = leftInks.find(
			(ink) =>
				ink.box.y <= v1aTop + 5 &&
				bottomEdge(ink.box) >= v1bBottom - 5 &&
				bottomEdge(ink.box) < v2aTop - 5,
		);
		const v2Bracket = leftInks.find(
			(ink) =>
				ink.box.y > v1bBottom + 5 &&
				ink.box.y <= v2aTop + 5 &&
				bottomEdge(ink.box) >= v2bBottom - 5,
		);
		const barInks = e.inks.filter(
			(ink) =>
				ink.box.w <= 12 && Math.abs(ink.box.x + ink.box.w / 2 - boundaryX) < 12,
		);
		const v1Bar = barInks.find(
			(ink) =>
				ink.box.y <= v1aTop + 5 &&
				bottomEdge(ink.box) >= v1bBottom - 5 &&
				bottomEdge(ink.box) < v2aTop - 5,
		);
		const v2Bar = barInks.find(
			(ink) =>
				ink.box.y > v1bBottom + 5 &&
				ink.box.y <= v2aTop + 5 &&
				bottomEdge(ink.box) >= v2bBottom - 5,
		);
		const crossesSectionGap = barInks.some(
			(ink) => ink.box.y <= v1bBottom + 2 && bottomEdge(ink.box) >= v2aTop - 2,
		);
		if (v1Bracket) {
			markBox(e, v1Bracket.box, 'Vln I bracket');
		}
		if (v2Bracket) {
			markBox(e, v2Bracket.box, 'Vln II bracket');
		}
		if (v1Bar) {
			markBox(e, v1Bar.box, 'Vln I barline');
		}
		if (v2Bar) {
			markBox(e, v2Bar.box, 'Vln II barline');
		}
		const ok =
			v1Bracket !== undefined &&
			v2Bracket !== undefined &&
			v1Bar !== undefined &&
			v2Bar !== undefined &&
			!crossesSectionGap;
		expect(e.check(ok)).toMatchMeasurements(true);
	});
});
