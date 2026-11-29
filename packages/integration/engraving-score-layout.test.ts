import { describe, expect, it } from 'bun:test';
import { draw, engrave, must, quarters } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

describe('Behind Bars score brackets, barlines, rehearsal marks, dividers, and cue staves (pp. 511–524)', () => {
	it.concurrent('draws single-stave bracketed section above multi-stave bracketed section', async () => {
		expect(await draw('score-single-stave-bracket')).toMatchScreenshot(
			'engraving_score-single-stave-bracket.png',
		);
	});

	it.concurrent('draws outer section bracket with inner secondary square bracket', async () => {
		expect(await draw('score-secondary-square-bracket')).toMatchScreenshot(
			'engraving_score-secondary-square-bracket.png',
		);
	});

	it.concurrent('draws orchestral section barlines broken between sections and around braced piano', async () => {
		expect(await draw('score-section-barlines')).toMatchScreenshot(
			'engraving_score-section-barlines.png',
		);
	});

	it.concurrent('draws rehearsal mark and volta ending with tempo indications', async () => {
		expect(await draw('score-rehearsal-tempo')).toMatchScreenshot(
			'engraving_score-rehearsal-tempo.png',
		);
	});

	it.concurrent('draws two-system score with system dividers declared', async () => {
		expect(await draw('score-system-dividers')).toMatchScreenshot(
			'engraving_score-system-dividers.png',
		);
	});

	it.concurrent('draws chamber playing score with 75% cue staves above full-size piano', async () => {
		expect(await draw('score-chamber-cue-staves')).toMatchScreenshot(
			'engraving_score-chamber-cue-staves.png',
		);
	});

	it.concurrent('score-single-stave-bracket (p. 516): draws a curved margin bracket beside a single-stave instrumental section', async () => {
		const e = await engrave(
			'score-single-stave-bracket',
			'score-single-stave-bracket',
		);
		const p0Top = must(e.lines(0, 0, 1)[0], 'flute top');
		const p0Bot = must(e.lines(0, 0, 1).at(-1), 'flute bottom');
		const p1Top = must(e.lines(0, 1, 1)[0], 'violin I top');
		const p2Bot = must(e.lines(0, 2, 1).at(-1), 'violin II bottom');
		const m0 = e.measureRect(0);
		const leftInks = e.inks.filter(
			(ink) => ink.box.x < m0.x + 25 && ink.box.w >= 3 && ink.box.h > 25,
		);
		const fluteBracket = leftInks.find(
			(ink) =>
				ink.box.y <= p0Top + 5 &&
				bottomEdge(ink.box) >= p0Bot - 5 &&
				bottomEdge(ink.box) < p1Top - 5,
		);
		const violinBracket = leftInks.find(
			(ink) =>
				ink.box.y > p0Bot + 5 &&
				ink.box.y <= p1Top + 5 &&
				bottomEdge(ink.box) >= p2Bot - 5,
		);
		if (fluteBracket) {
			markBox(e, fluteBracket.box, 'Single-stave Flute bracket');
		}
		if (violinBracket) {
			markBox(e, violinBracket.box, 'Violin section bracket');
		}
		expect(
			e.check([
				fluteBracket !== undefined,
				violinBracket !== undefined,
				fluteBracket !== undefined && fluteBracket.box.x >= 0,
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('score-secondary-square-bracket (p. 518): draws a thin square secondary bracket inside an outer curved section bracket', async () => {
		const e = await engrave(
			'score-secondary-square-bracket',
			'score-secondary-square-bracket',
		);
		const p0Top = must(e.lines(0, 0, 1)[0], 'solo top');
		const p1Top = must(e.lines(0, 1, 1)[0], 'div 1 top');
		const p2Bot = must(e.lines(0, 2, 1).at(-1), 'div 2 bottom');
		const m0 = e.measureRect(0);
		const leftInks = e.inks.filter(
			(ink) => ink.box.x < m0.x + 25 && ink.box.w >= 3 && ink.box.h > 25,
		);
		const outerBracket = leftInks.find(
			(ink) => ink.box.y <= p0Top + 5 && bottomEdge(ink.box) >= p2Bot - 5,
		);
		const innerSquare = leftInks.find(
			(ink) =>
				ink.box.y > p0Top + 20 &&
				ink.box.y <= p1Top + 5 &&
				bottomEdge(ink.box) >= p2Bot - 5 &&
				ink !== outerBracket,
		);
		if (outerBracket) {
			markBox(e, outerBracket.box, 'Outer section bracket');
		}
		if (innerSquare) {
			markBox(e, innerSquare.box, 'Inner square bracket');
		}
		expect(
			e.check([
				outerBracket !== undefined,
				innerSquare !== undefined,
				outerBracket !== undefined &&
					innerSquare !== undefined &&
					outerBracket.box.x >= 0 &&
					outerBracket.box.x < innerSquare.box.x,
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('score-barline-section-breaks (pp. 518–519, 521): joins interior barlines within bracketed sections and braced parts while breaking between them', async () => {
		const e = await engrave(
			'score-section-barlines',
			'score-barline-section-breaks',
		);
		const p0Top = must(e.lines(0, 0, 1)[0], 'flute top');
		const p0Bot = must(e.lines(0, 0, 1).at(-1), 'flute bottom');
		const p1Top = must(e.lines(0, 1, 1)[0], 'oboe top');
		const p1Bot = must(e.lines(0, 1, 1).at(-1), 'oboe bottom');
		const p2Top1 = must(e.lines(0, 2, 1)[0], 'piano RH top');
		const p2Bot1 = must(e.lines(0, 2, 1).at(-1), 'piano RH bottom');
		const p2Top2 = must(e.lines(0, 2, 2)[0], 'piano LH top');
		const p2Bot2 = must(e.lines(0, 2, 2).at(-1), 'piano LH bottom');
		const p3Top = must(e.lines(0, 3, 1)[0], 'violin top');
		const p3Bot = must(e.lines(0, 3, 1).at(-1), 'violin bottom');
		const p4Top = must(e.lines(0, 4, 1)[0], 'cello top');
		const p4Bot = must(e.lines(0, 4, 1).at(-1), 'cello bottom');

		const m0 = e.measureRect(0);
		const boundaryX = m0.x + m0.w;
		const isBarAtBoundary = (ink: { box: { x: number; w: number } }) =>
			ink.box.w <= 12 && Math.abs(ink.box.x + ink.box.w / 2 - boundaryX) < 12;

		const spans = (y1: number, y2: number) =>
			e.inks.some(
				(ink) =>
					isBarAtBoundary(ink) &&
					ink.box.y <= y1 + 3 &&
					bottomEdge(ink.box) >= y2 - 3,
			);

		const windJoined = spans(p0Bot, p1Top);
		const pianoJoined = spans(p2Bot1, p2Top2);
		const stringJoined = spans(p3Bot, p4Top);
		const breakAfterWind = !spans(p1Bot, p2Top1);
		const breakAfterPiano = !spans(p2Bot2, p3Top);

		const systemicLine = e.inks.find(
			(ink) =>
				ink.box.x < m0.x + 15 &&
				ink.box.h > 80 &&
				ink.box.y <= p0Top + 5 &&
				bottomEdge(ink.box) >= p4Bot - 5,
		);
		if (systemicLine) {
			markBox(e, systemicLine.box, 'Systemic barline');
		}
		markBox(
			e,
			{ x: boundaryX - 4, y: p0Bot, w: 8, h: p1Top - p0Bot },
			'Woodwind barline',
		);
		markBox(
			e,
			{ x: boundaryX - 4, y: p1Bot, w: 8, h: p2Top1 - p1Bot },
			'Woodwind-Piano break',
		);
		markBox(
			e,
			{ x: boundaryX - 4, y: p2Bot2, w: 8, h: p3Top - p2Bot2 },
			'Piano-Strings break',
		);
		markBox(
			e,
			{ x: boundaryX - 4, y: p3Bot, w: 8, h: p4Top - p3Bot },
			'Strings barline',
		);

		expect(
			e.check([
				windJoined,
				pianoJoined,
				stringJoined,
				breakAfterWind,
				breakAfterPiano,
				systemicLine !== undefined,
			]),
		).toMatchMeasurements([true, true, true, true, true, true]);
	});

	it.concurrent('score-rehearsal-above-tempo (p. 520): places rehearsal marks and volta ending brackets above tempo indications', async () => {
		const e = await engrave(
			'score-rehearsal-tempo',
			'score-rehearsal-above-tempo',
		);
		const topLine = must(e.lines(0, 0, 1)[0], 'top staff line');
		const rehearsal = must(e.inMeasure('rehearsal', 0)[0], 'm1 rehearsal mark');
		const m1Tempo = must(e.inMeasure('words', 0)[0], 'm1 tempo');
		const volta = must(e.inMeasure('volta', 1)[0], 'm2 volta bracket');
		const m2Tempo = must(e.inMeasure('words', 1)[0], 'm2 tempo');
		markBox(e, rehearsal.box, 'Rehearsal A');
		markBox(e, m1Tempo.box, 'Allegro');
		markBox(e, volta.box, '1st ending volta');
		markBox(e, m2Tempo.box, 'Più mosso');
		expect(
			e.check([
				bottomEdge(rehearsal.box) < m1Tempo.box.y,
				bottomEdge(volta.box) < m2Tempo.box.y,
				bottomEdge(m2Tempo.box) < topLine,
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('score-system-dividers (p. 521): draws pairs of thick diagonal system dividers midway between consecutive systems at the left and right margins', async () => {
		const e = await engrave('score-system-dividers', 'score-system-dividers');
		const s0Bottom = must(e.lines(0, 1, 1).at(-1), 'system 1 bottom line');
		const s1Top = must(e.lines(1, 0, 1)[0], 'system 2 top line');
		const expectedMidY = (s0Bottom + s1Top) / 2;
		const m0 = e.measureRect(0);
		const m1 = e.measureRect(1);
		const dividers = e.inks
			.filter((ink) => ink.kind === 'system-divider')
			.sort((a, b) => a.box.x - b.box.x);
		const left = dividers[0];
		const right = dividers[1];
		if (left) {
			markBox(e, left.box, 'Left system divider');
		}
		if (right) {
			markBox(e, right.box, 'Right system divider');
		}
		const leftCenterY = left ? left.box.y + left.box.h / 2 : Number.NaN;
		const rightCenterY = right ? right.box.y + right.box.h / 2 : Number.NaN;
		const rightEdge = m0.x + m0.w;
		expect(
			e.check([
				dividers.length === 2,
				left !== undefined &&
					left.box.x >= 0 &&
					left.box.x < m1.x + 15 &&
					left.box.x + left.box.w > m1.x + 15,
				right !== undefined &&
					right.box.x < rightEdge &&
					right.box.x + right.box.w > rightEdge,
				Math.abs(leftCenterY - expectedMidY) <= 2,
				Math.abs(rightCenterY - expectedMidY) <= 2,
			]),
		).toMatchMeasurements([true, true, true, true, true]);
	});

	it.concurrent('score-chamber-cue-staves (pp. 520, 523): renders cue-sized instrument staves at 75% above full-size piano with restated tempo', async () => {
		const e = await engrave(
			'score-chamber-cue-staves',
			'score-chamber-cue-staves',
		);
		const pianoSpace = e.space(0, 2);
		const violinLines = e.lines(0, 0, 1);
		const celloLines = e.lines(0, 1, 1);
		const violinSpace =
			must(violinLines[1], 'violin line 2') -
			must(violinLines[0], 'violin line 1');
		const celloSpace =
			must(celloLines[1], 'cello line 2') - must(celloLines[0], 'cello line 1');
		const celloBot = must(celloLines.at(-1), 'cello bottom');
		const pianoTop = must(e.lines(0, 2, 1)[0], 'piano RH top');
		const pianoTempo = e.inks.find(
			(ink) =>
				ink.kind === 'words' &&
				ink.box.y > celloBot &&
				bottomEdge(ink.box) < pianoTop,
		);
		if (pianoTempo) {
			markBox(e, pianoTempo.box, 'Piano tempo');
		}
		expect(
			e.check([
				quarters(violinSpace, pianoSpace),
				quarters(celloSpace, pianoSpace),
				pianoTempo !== undefined,
			]),
		).toMatchMeasurements([0.75, 0.75, true]);
	});
});
