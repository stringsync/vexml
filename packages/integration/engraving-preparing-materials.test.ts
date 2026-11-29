import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge, rightEdge } from './engraving-spanners';

describe('Behind Bars preparing materials and score conventions (pp. 479–494)', () => {
	it.concurrent('draws system-start bar numbers', async () => {
		expect(await draw('prep-bar-numbers')).toMatchScreenshot(
			'engraving_prep-bar-numbers.png',
		);
	});

	it.concurrent('draws framed rehearsal marks above barlines', async () => {
		expect(await draw('prep-rehearsal-marks')).toMatchScreenshot(
			'engraving_prep-rehearsal-marks.png',
		);
	});

	it.concurrent('draws rehearsal mark coinciding with tempo indication', async () => {
		expect(await draw('prep-rehearsal-tempo')).toMatchScreenshot(
			'engraving_prep-rehearsal-tempo.png',
		);
	});

	it.concurrent('draws two-system piano score for stave and system spacing', async () => {
		expect(await draw('prep-stave-system-distance')).toMatchScreenshot(
			'engraving_prep-stave-system-distance.png',
		);
	});

	it.concurrent('draws simultaneous adjacent-note chords across staves', async () => {
		expect(await draw('prep-vertical-alignment')).toMatchScreenshot(
			'engraving_prep-vertical-alignment.png',
		);
	});

	it.concurrent('draws technical instruction with dashed continuation line and end hook', async () => {
		expect(await draw('prep-technical-instructions')).toMatchScreenshot(
			'engraving_prep-technical-instructions.png',
		);
	});

	it.concurrent('draws two-part single-stave instructions and dynamics', async () => {
		expect(await draw('prep-two-part-instructions')).toMatchScreenshot(
			'engraving_prep-two-part-instructions.png',
		);
	});

	it.concurrent('prep-bar-numbers-system-start (p. 484): shows system-start bar numbers above top stave on system 2 while omitting pickup and bar 1', async () => {
		const e = await engrave(
			'prep-bar-numbers',
			'prep-bar-numbers-system-start',
		);
		const space = e.space(0);
		const m0Top = must(e.lines(0, 0, 1)[0], 'pickup top line');
		const m4Top = must(e.lines(4, 0, 1)[0], 'bar 4 top line');
		const m0Left = e.measureRect(0).x;
		const m4Left = e.measureRect(4).x;
		// System-start bar numbers sit above the top stave line near the opening barline (not clefs/notes).
		const isBarNumInk = (
			box: { x: number; y: number; w: number; h: number },
			left: number,
			top: number,
		) =>
			box.x >= left - space * 1.5 &&
			box.x <= left + space * 1.5 &&
			bottomEdge(box) <= top - 1 &&
			box.y >= top - space * 4 &&
			box.w < space * 2 &&
			box.h < space * 2;
		const sys1Nums = e.inks.filter((ink) =>
			isBarNumInk(ink.box, m0Left, m0Top),
		);
		const sys2Nums = e.inks.filter((ink) =>
			isBarNumInk(ink.box, m4Left, m4Top),
		);
		for (const bn of [...sys1Nums, ...sys2Nums]) {
			markBox(e, bn.box, 'bar number');
		}
		expect(
			e.check([sys1Nums.length === 0, sys2Nums.length >= 1]),
		).toMatchMeasurements([true, true]);
	});

	it.concurrent('prep-rehearsal-framed-above-barline (pp. 484–485): frames rehearsal marks above the stave at the opening barline', async () => {
		const e = await engrave(
			'prep-rehearsal-marks',
			'prep-rehearsal-framed-above-barline',
		);
		const staveTop = must(e.lines(1, 0, 1)[0], 'measure 2 stave top');
		const m2Left = e.measureRect(1).x;
		const m3Left = e.measureRect(2).x;
		const marks = e.inks
			.filter((ink) => ink.kind === 'rehearsal')
			.sort((a, b) => a.box.x - b.box.x);
		for (const m of marks) {
			markBox(e, m.box, 'rehearsal');
		}
		const [first, second] = marks;
		const bothAbove =
			first !== undefined &&
			second !== undefined &&
			bottomEdge(first.box) < staveTop &&
			bottomEdge(second.box) < staveTop;
		const nearBarlines =
			first !== undefined &&
			second !== undefined &&
			Math.abs(first.box.x - m2Left) < e.space(1) * 1.5 &&
			Math.abs(second.box.x - m3Left) < e.space(2) * 1.5;
		expect(
			e.check([marks.length === 2, bothAbove, nearBarlines]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('prep-rehearsal-with-tempo (pp. 485–486): places rehearsal mark at barline ahead of or above coinciding tempo text without overlap', async () => {
		const e = await engrave(
			'prep-rehearsal-tempo',
			'prep-rehearsal-with-tempo',
		);
		const staveTop = must(e.lines(1, 0, 1)[0], 'measure 2 stave top');
		const rehearsal = must(
			e.inks.find((ink) => ink.kind === 'rehearsal'),
			'rehearsal mark',
		);
		const tempo = must(
			e.inks.find((ink) => ink.kind === 'tempo' || ink.kind === 'words'),
			'tempo text',
		);
		markBox(e, rehearsal.box, 'rehearsal');
		markBox(e, tempo.box, 'tempo');
		const bothAbove =
			bottomEdge(rehearsal.box) < staveTop && bottomEdge(tempo.box) < staveTop;
		const noOverlap =
			rightEdge(rehearsal.box) <= tempo.box.x + 1 ||
			bottomEdge(rehearsal.box) <= tempo.box.y + 1 ||
			bottomEdge(tempo.box) <= rehearsal.box.y + 1;
		const rehearsalNotAfterTempo = rehearsal.box.x <= tempo.box.x + 2;
		expect(
			e.check([bothAbove, noOverlap, rehearsalNotAfterTempo]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('prep-stave-system-distance (pp. 488–489): keeps staves at least one stave height apart and system gap wider than stave gap', async () => {
		const e = await engrave(
			'prep-stave-system-distance',
			'prep-stave-system-distance',
		);
		const s1UpperTop = must(e.lines(0, 0, 1)[0], 'sys1 upper top');
		const s1UpperBot = must(e.lines(0, 0, 1).at(-1), 'sys1 upper bottom');
		const s1LowerTop = must(e.lines(0, 0, 2)[0], 'sys1 lower top');
		const s1LowerBot = must(e.lines(0, 0, 2).at(-1), 'sys1 lower bottom');
		const s2UpperTop = must(e.lines(2, 0, 1)[0], 'sys2 upper top');
		const s2UpperBot = must(e.lines(2, 0, 1).at(-1), 'sys2 upper bottom');
		const s2LowerTop = must(e.lines(2, 0, 2)[0], 'sys2 lower top');
		const staveHeight = s1UpperBot - s1UpperTop;
		const intraSys1 = s1LowerTop - s1UpperBot;
		const intraSys2 = s2LowerTop - s2UpperBot;
		const systemGap = s2UpperTop - s1LowerBot;
		expect(
			e.check([
				intraSys1 >= staveHeight,
				intraSys2 >= staveHeight,
				systemGap > Math.max(intraSys1, intraSys2),
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('prep-vertical-alignment-chords (pp. 490–491): aligns simultaneous adjacent-note chords across staves by their normal-side noteheads', async () => {
		const e = await engrave(
			'prep-vertical-alignment',
			'prep-vertical-alignment-chords',
		);
		const note = (measure: number, part: number, pitch: string) =>
			must(
				e.notes.find(
					(n) => n.measure === measure && n.part === part && n.pitch === pitch,
				),
				`measure ${measure + 1} part ${part + 1} ${pitch}`,
			);
		// Measure 1: down-stem G4/A4 (normal head A4), up-stem E3/F3 (normal head E3), cello C3.
		const m1G4 = note(0, 0, 'G/4');
		const m1A4 = note(0, 0, 'A/4');
		const m1E3 = note(0, 0, 'E/3');
		const m1F3 = note(0, 0, 'F/3');
		const m1C3 = note(0, 1, 'C/3');
		// Measure 2: whole-note D5/E5 (normal head E5), whole-note G3/A3 (normal head A3), cello C3.
		const m2D5 = note(1, 0, 'D/5');
		const m2E5 = note(1, 0, 'E/5');
		const m2G3 = note(1, 0, 'G/3');
		const m2A3 = note(1, 0, 'A/3');
		const m2C3 = note(1, 1, 'C/3');

		for (const n of [
			m1G4,
			m1A4,
			m1E3,
			m1F3,
			m1C3,
			m2D5,
			m2E5,
			m2G3,
			m2A3,
			m2C3,
		]) {
			markBox(e, n.head, n.pitch ?? '');
		}

		const m1Aligned =
			Math.abs(m1A4.head.x - m1C3.head.x) <= 1 &&
			Math.abs(m1E3.head.x - m1C3.head.x) <= 1;
		const m1DisplacedOutside =
			m1G4.head.x < m1A4.head.x - 1 && m1F3.head.x > m1E3.head.x + 1;
		const m2Aligned =
			Math.abs(m2E5.head.x - m2C3.head.x) <= 1 &&
			Math.abs(m2A3.head.x - m2C3.head.x) <= 1;
		const m2DisplacedOutside =
			m2D5.head.x < m2E5.head.x - 1 && m2G3.head.x < m2A3.head.x - 1;

		expect(
			e.check([m1Aligned, m1DisplacedOutside, m2Aligned, m2DisplacedOutside]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('prep-technical-instruction-line (pp. 492–493): draws technical instruction above the stave with a dashed continuation line inline after it and an end hook', async () => {
		const e = await engrave(
			'prep-technical-instructions',
			'prep-technical-instruction-line',
		);
		const staveTop = must(e.lines(0, 0, 1)[0], 'stave top');
		const space = e.space(0);
		const word = must(
			e.inks.find((ink) => ink.kind === 'words'),
			'technical instruction word',
		);
		const bracket = must(
			e.inks.find((ink) => ink.kind === 'bracket' || ink.kind === 'dashes'),
			'continuation bracket',
		);
		markBox(e, word.box, 'sul G');
		markBox(e, bracket.box, 'continuation line');
		const wordAbove = bottomEdge(word.box) < staveTop;
		const lineAbove = bottomEdge(bracket.box) < staveTop;
		const startsAfterWord = bracket.box.x >= rightEdge(word.box);
		const inlineVertically =
			bracket.box.y >= word.box.y - 2 &&
			bracket.box.y <= bottomEdge(word.box) + 2;
		const hasEndHook = bracket.box.h >= 0.4 * space;
		expect(
			e.check([
				wordAbove,
				lineAbove,
				startsAfterWord,
				inlineVertically,
				hasEndHook,
			]),
		).toMatchMeasurements([true, true, true, true, true]);
	});

	it.concurrent('prep-two-part-stave-instructions (p. 493): places upper instructions above, lower instructions below, and dynamics between stave and instructions', async () => {
		const e = await engrave(
			'prep-two-part-instructions',
			'prep-two-part-stave-instructions',
		);
		const staveTop = must(e.lines(0, 0, 1)[0], 'stave top');
		const staveBot = must(e.lines(0, 0, 1).at(-1), 'stave bottom');
		const marks = e.of('words');
		const above = marks
			.filter((w) => bottomEdge(w.box) < staveTop)
			.sort((a, b) => a.box.y - b.box.y);
		const below = marks
			.filter((w) => w.box.y > staveBot)
			.sort((a, b) => a.box.y - b.box.y);
		const [upperWord, upperDyn] = above;
		const [lowerDyn, lowerWord] = below;
		if (upperWord) {
			markBox(e, upperWord.box, 'upper words');
		}
		if (upperDyn) {
			markBox(e, upperDyn.box, 'upper dyn');
		}
		if (lowerDyn) {
			markBox(e, lowerDyn.box, 'lower dyn');
		}
		if (lowerWord) {
			markBox(e, lowerWord.box, 'lower words');
		}
		const upperOrder =
			above.length === 2 &&
			upperWord !== undefined &&
			upperDyn !== undefined &&
			upperWord.box.w > upperDyn.box.w &&
			bottomEdge(upperWord.box) <= upperDyn.box.y + 2;
		const lowerOrder =
			below.length === 2 &&
			lowerDyn !== undefined &&
			lowerWord !== undefined &&
			lowerWord.box.w > lowerDyn.box.w &&
			bottomEdge(lowerDyn.box) <= lowerWord.box.y + 2;
		expect(e.check([upperOrder, lowerOrder])).toMatchMeasurements([true, true]);
	});
});
