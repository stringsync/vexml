import { describe, expect, it } from 'bun:test';
import { draw, engrave, must, quarters } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

function boxesOverlap(
	a: { x: number; y: number; w: number; h: number },
	b: { x: number; y: number; w: number; h: number },
): boolean {
	return (
		a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
	);
}

describe('Behind Bars electroacoustic music (pp. 589–606)', () => {
	it.concurrent('draws electronic part brackets, single-stave bracket, and sub-bracket', async () => {
		expect(await draw('ea-brackets')).toMatchScreenshot(
			'engraving_ea-brackets.png',
		);
	});

	it.concurrent('ea-electronic-brackets (p. 597): joins electronic staves with single-stave and nested margin brackets', async () => {
		const e = await engrave('ea-brackets', 'ea-electronic-brackets');
		const p0Top = must(e.lines(0, 0, 1)[0], 'perc line');
		const p1Top = must(e.lines(0, 1, 1)[0], 'playback top');
		const p1Bot = must(e.lines(0, 1, 1).at(-1), 'playback bottom');
		const p2Top = must(e.lines(0, 2, 1)[0], 'birdsong line');
		const p3Top = must(e.lines(0, 3, 1)[0], 'metal 1 line');
		const p4Bot = must(e.lines(0, 4, 1).at(-1), 'metal 2 line');
		const m0 = e.measureRect(0);
		const leftInks = e.inks.filter(
			(ink) => ink.box.x < m0.x + 15 && ink.box.h > 25,
		);
		const singleBracket = leftInks.find(
			(ink) =>
				ink.box.y > p0Top + 10 &&
				ink.box.y <= p1Top + 5 &&
				bottomEdge(ink.box) >= p1Bot - 5 &&
				bottomEdge(ink.box) < p2Top - 5,
		);
		const outerBracket = leftInks.find(
			(ink) =>
				ink.box.y > p1Bot + 5 &&
				ink.box.y <= p2Top + 5 &&
				bottomEdge(ink.box) >= p4Bot - 5,
		);
		const subBracket = leftInks.find(
			(ink) =>
				ink.box.y > p2Top + 5 &&
				ink.box.y <= p3Top + 5 &&
				bottomEdge(ink.box) >= p4Bot - 5 &&
				ink !== outerBracket,
		);
		if (singleBracket) {
			markBox(e, singleBracket.box, 'Single-stave bracket');
		}
		if (outerBracket) {
			markBox(e, outerBracket.box, 'Outer electronic bracket');
		}
		if (subBracket) {
			markBox(e, subBracket.box, 'Sub-bracket');
		}
		expect(
			e.check([
				singleBracket !== undefined,
				outerBracket !== undefined,
				subBracket !== undefined,
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('draws cue-sized electronic staves above and below a full-sized trigger keyboard', async () => {
		expect(await draw('ea-cue-staves')).toMatchScreenshot(
			'engraving_ea-cue-staves.png',
		);
	});

	it.concurrent('ea-cue-sized-staves (pp. 597, 602–603): draws cue-sized sounding and delay staves at 75% of the full-sized performer stave', async () => {
		const e = await engrave('ea-cue-staves', 'ea-cue-sized-staves');
		const fullSpace = e.space(0, 1);
		const soundingLines = e.lines(0, 0, 1);
		const delayLines = e.lines(0, 2, 1);
		const soundingSpace =
			must(soundingLines[1], 'sounding line 2') -
			must(soundingLines[0], 'sounding line 1');
		const delaySpace =
			must(delayLines[1], 'delay line 2') - must(delayLines[0], 'delay line 1');
		const m0 = e.measureRect(0);
		markBox(
			e,
			{
				x: m0.x,
				y: must(soundingLines[0], 'sounding top'),
				w: m0.w,
				h:
					must(soundingLines.at(-1), 'sounding bottom') -
					must(soundingLines[0], 'sounding top'),
			},
			'Sounding cue stave',
		);
		markBox(
			e,
			{
				x: m0.x,
				y: must(delayLines[0], 'delay top'),
				w: m0.w,
				h:
					must(delayLines.at(-1), 'delay bottom') -
					must(delayLines[0], 'delay top'),
			},
			'Delay cue stave',
		);
		expect(
			e.check([
				quarters(soundingSpace, fullSpace),
				quarters(delaySpace, fullSpace),
			]),
		).toMatchMeasurements([0.75, 0.75]);
	});

	it.concurrent('draws framed operational numerals in square, circle, diamond, and rectangle enclosures above the stave', async () => {
		expect(await draw('ea-operational-marks')).toMatchScreenshot(
			'engraving_ea-operational-marks.png',
		);
	});

	it.concurrent('ea-operational-enclosures (p. 598): places square, circle, diamond, and rectangle operational marks above the stave clear of notes', async () => {
		const e = await engrave(
			'ea-operational-marks',
			'ea-operational-enclosures',
		);
		const staveTop = must(e.lines(0)[0], 'stave top');
		const marks = e.inks
			.filter(
				(ink) =>
					(ink.kind === 'rehearsal' || ink.kind === 'words') &&
					bottomEdge(ink.box) < staveTop,
			)
			.sort((a, b) => a.box.x - b.box.x);
		for (const [i, m] of marks.entries()) {
			markBox(e, m.box, `Mark ${i + 1}`);
		}
		const allClearOfNotes = marks.every((m) =>
			e.notes.every((n) => !n.ink || !boxesOverlap(m.box, n.ink)),
		);
		expect(e.check([marks.length, allClearOfNotes])).toMatchMeasurements([
			4,
			true,
		]);
	});

	it.concurrent('draws footpedal trigger numerals and descriptions below the stave clear of dynamics and hairpins', async () => {
		expect(await draw('ea-footpedal')).toMatchScreenshot(
			'engraving_ea-footpedal.png',
		);
	});

	it.concurrent('ea-footpedal-below-stave (p. 598): places footpedal numerals and labels below the stave clear of dynamics and hairpins', async () => {
		const e = await engrave('ea-footpedal', 'ea-footpedal-below-stave');
		const staveBot = must(e.lines(0).at(-1), 'stave bottom');
		const words = e.inks
			.filter((ink) => ink.kind === 'words' && ink.box.y > staveBot)
			.sort((a, b) => a.box.x - b.box.x);
		const dynAndWedge = e.inks.filter(
			(ink) =>
				(ink.kind === 'dynamics' || ink.kind === 'wedge') &&
				ink.box.y > staveBot,
		);
		for (const [i, w] of words.entries()) {
			markBox(e, w.box, `Footpedal ${i + 1}`);
		}
		const noWordsOverlapDyn = words.every((w) =>
			dynAndWedge.every((d) => !boxesOverlap(w.box, d.box)),
		);
		const noWordsOverlapEachOther = words.every((w, i) =>
			words.slice(i + 1).every((other) => !boxesOverlap(w.box, other.box)),
		);
		expect(
			e.check([words.length, noWordsOverlapDyn, noWordsOverlapEachOther]),
		).toMatchMeasurements([6, true, true]);
	});

	it.concurrent('draws barlines on the acoustic part while omitting interior barlines on an independent electronic stave', async () => {
		expect(await draw('ea-barlines')).toMatchScreenshot(
			'engraving_ea-barlines.png',
		);
	});

	it.concurrent('ea-barlines-coordination (pp. 599–600): omits interior barlines on an independent electronic stave while keeping acoustic barlines', async () => {
		const e = await engrave('ea-barlines', 'ea-barlines-coordination');
		const elecY = must(e.lines(0, 1, 1)[0], 'electronics line');
		const vlnTop = must(e.lines(0, 0, 1)[0], 'violin top');
		const vlnBot = must(e.lines(0, 0, 1).at(-1), 'violin bottom');
		const b0 = e.measureRect(0).x + e.measureRect(0).w;
		const b1 = e.measureRect(1).x + e.measureRect(1).w;
		const hasBarOnStave = (x: number, yTop: number, yBot: number) =>
			e.inks.some(
				(ink) =>
					ink.box.w <= 8 &&
					Math.abs(ink.box.x + ink.box.w / 2 - x) < 8 &&
					ink.box.y <= yTop + 4 &&
					bottomEdge(ink.box) >= yBot - 4,
			);
		const vlnBarsPresent =
			hasBarOnStave(b0, vlnTop, vlnBot) && hasBarOnStave(b1, vlnTop, vlnBot);
		const elecBarsOmitted =
			!hasBarOnStave(b0, elecY - 10, elecY + 10) &&
			!hasBarOnStave(b1, elecY - 10, elecY + 10);
		markBox(e, { x: b0 - 4, y: elecY - 12, w: 8, h: 24 }, 'No barline 1');
		markBox(e, { x: b1 - 4, y: elecY - 12, w: 8, h: 24 }, 'No barline 2');
		expect(e.check([vlnBarsPresent, elecBarsOmitted])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('draws boxed MIDI sequence trigger labels aligned above notes and divided rests', async () => {
		expect(await draw('ea-midi-sequence')).toMatchScreenshot(
			'engraving_ea-midi-sequence.png',
		);
	});

	it.concurrent('ea-midi-sequence-triggers (p. 602): aligns framed Seq. 4 and Seq. 5 above their trigger beats clear of notes and accents', async () => {
		const e = await engrave('ea-midi-sequence', 'ea-midi-sequence-triggers');
		const staveTop = must(e.lines(0, 0, 1)[0], 'treble stave top');
		const labels = e.inks
			.filter((ink) => ink.kind === 'words' && bottomEdge(ink.box) < staveTop)
			.sort((a, b) => a.box.x - b.box.x);
		for (const [i, l] of labels.entries()) {
			markBox(e, l.box, `Seq label ${i + 1}`);
		}
		const m0 = e.measureRect(0);
		const m1 = e.measureRect(1);
		const seq4 = labels[0];
		const seq5 = labels[1];
		const inCorrectMeasures =
			seq4 !== undefined &&
			seq5 !== undefined &&
			seq4.box.x > m0.x + m0.w * 0.4 &&
			seq4.box.x < m0.x + m0.w &&
			seq5.box.x > m1.x &&
			seq5.box.x < m1.x + m1.w * 0.65;
		const clearOfNotes = labels.every((l) =>
			e.notes.every((n) => !n.ink || !boxesOverlap(l.box, n.ink)),
		);
		expect(
			e.check([labels.length, inCorrectMeasures, clearOfNotes]),
		).toMatchMeasurements([2, true, true]);
	});

	it.concurrent('draws framed program change labels with descriptions above the stave and boxed fader instruction below', async () => {
		expect(await draw('ea-program-changes')).toMatchScreenshot(
			'engraving_ea-program-changes.png',
		);
	});

	it.concurrent('ea-program-changes (p. 604): places framed Prog. labels with descriptions above the stave and boxed Fader label below without collisions', async () => {
		const e = await engrave('ea-program-changes', 'ea-program-changes');
		const staveTop = must(e.lines(0)[0], 'cello stave top');
		const staveBot = must(e.lines(0).at(-1), 'cello stave bottom');
		const aboveMarks = e.inks
			.filter(
				(ink) =>
					(ink.kind === 'rehearsal' || ink.kind === 'words') &&
					bottomEdge(ink.box) < staveTop,
			)
			.sort((a, b) => a.box.x - b.box.x);
		const belowMarks = e.inks
			.filter((ink) => ink.kind === 'words' && ink.box.y > staveBot)
			.sort((a, b) => a.box.x - b.box.x);
		for (const [i, m] of aboveMarks.entries()) {
			markBox(e, m.box, `Above ${i + 1}`);
		}
		for (const [i, m] of belowMarks.entries()) {
			markBox(e, m.box, `Below ${i + 1}`);
		}
		const noAboveOverlap = aboveMarks.every((m, i) =>
			aboveMarks.slice(i + 1).every((other) => !boxesOverlap(m.box, other.box)),
		);
		expect(
			e.check([aboveMarks.length, belowMarks.length, noAboveOverlap]),
		).toMatchMeasurements([6, 2, true]);
	});
});
