import { describe, expect, it } from 'bun:test';
import { draw, engrave, must, quarters } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

describe('Behind Bars orchestral reduction layout (pp. 549–553)', () => {
	it.concurrent('draws cue-sized stave above braced piano grand staff excluded from the piano brace', async () => {
		expect(await draw('reduction-cue-stave')).toMatchScreenshot(
			'engraving_reduction-cue-stave.png',
		);
	});

	it.concurrent('reduction-cue-stave-outside-brace (pp. 549–550): draws cue stave at 75% size outside the margin piano brace', async () => {
		const e = await engrave(
			'reduction-cue-stave',
			'reduction-cue-stave-outside-brace',
		);
		const cueLines = e.lines(0, 0, 1);
		const pianoTopLines = e.lines(0, 1, 1);
		const pianoBotLines = e.lines(0, 1, 2);
		const cueSpace =
			must(cueLines[1], 'cue line 2') - must(cueLines[0], 'cue line 1');
		const pianoSpace =
			must(pianoTopLines[1], 'piano line 2') -
			must(pianoTopLines[0], 'piano line 1');
		const cueBot = must(cueLines.at(-1), 'cue bottom');
		const pianoTop = must(pianoTopLines[0], 'piano top');
		const pianoBot = must(pianoBotLines.at(-1), 'piano bottom');

		const m0 = e.measureRect(0);
		const pianoBrace = e.inks.find(
			(ink) =>
				ink.box.x < m0.x + 10 &&
				ink.box.y > cueBot &&
				ink.box.y <= pianoTop + 5 &&
				bottomEdge(ink.box) >= pianoBot - 5,
		);
		if (pianoBrace) {
			markBox(e, pianoBrace.box, 'Piano brace');
		}

		const ratio = quarters(cueSpace, pianoSpace);
		expect(e.check([ratio, pianoBrace !== undefined])).toMatchMeasurements([
			0.75,
			true,
		]);
	});

	it.concurrent('draws cue-sized notes alongside full-sized notes on piano reduction staves', async () => {
		expect(await draw('reduction-cue-notes')).toMatchScreenshot(
			'engraving_reduction-cue-notes.png',
		);
	});

	it.concurrent('reduction-cue-notes-in-piano (pp. 550, 552): draws cue notes noticeably smaller than full-sized piano notes', async () => {
		const e = await engrave(
			'reduction-cue-notes',
			'reduction-cue-notes-in-piano',
		);
		const fullHead = must(
			e.headsIn(0, { part: 0, voice: '1' })[0],
			'full-sized RH note',
		);
		const cueHead = must(
			e.headsIn(0, { part: 0, voice: '2' })[0],
			'cue-sized RH note',
		);
		const bassFullHead = must(
			e.headsIn(1, { part: 0, voice: '3' })[0],
			'full-sized LH note',
		);
		const bassCueHead = must(
			e.headsIn(1, { part: 0, voice: '4' })[0],
			'cue-sized LH note',
		);

		markBox(e, fullHead.head, 'Full head');
		markBox(e, cueHead.head, 'Cue head');
		markBox(e, bassFullHead.head, 'Full bass head');
		markBox(e, bassCueHead.head, 'Cue bass head');

		const rhSmaller = cueHead.head.w < fullHead.head.w * 0.85;
		const lhSmaller = bassCueHead.head.w < bassFullHead.head.w * 0.85;
		expect(e.check([rhSmaller, lhSmaller])).toMatchMeasurements([true, true]);
	});

	it.concurrent('draws single-line indefinite-pitch percussion cue stave below piano grand staff', async () => {
		expect(await draw('reduction-perc-cue')).toMatchScreenshot(
			'engraving_reduction-perc-cue.png',
		);
	});

	it.concurrent('reduction-indefinite-pitch-cue-line (p. 553): draws single-line cue stave below piano grand staff outside its brace', async () => {
		const e = await engrave(
			'reduction-perc-cue',
			'reduction-indefinite-pitch-cue-line',
		);
		const pianoTopLines = e.lines(0, 0, 1);
		const pianoBotLines = e.lines(0, 0, 2);
		const percLines = e.lines(0, 1, 1);
		const pianoSpace =
			must(pianoTopLines[1], 'piano line 2') -
			must(pianoTopLines[0], 'piano line 1');
		const percSpace =
			must(percLines[1], 'perc line 2') - must(percLines[0], 'perc line 1');
		const pianoTop = must(pianoTopLines[0], 'piano top');
		const pianoBot = must(pianoBotLines.at(-1), 'piano bottom');
		const percLine = must(percLines[2], 'percussion cue line');

		const m0 = e.measureRect(0);
		const pianoBrace = e.inks.find(
			(ink) =>
				ink.box.x < m0.x + 10 &&
				ink.box.y <= pianoTop + 5 &&
				bottomEdge(ink.box) >= pianoBot - 5 &&
				bottomEdge(ink.box) < percLine - 5,
		);
		if (pianoBrace) {
			markBox(e, pianoBrace.box, 'Piano brace');
		}
		const percHeads = e.inMeasure('notehead', 0, 1);
		for (const h of percHeads) {
			markBox(e, h.box, 'Perc cue head');
		}
		const ratio = quarters(percSpace, pianoSpace);

		expect(
			e.check([
				ratio,
				percLine > pianoBot,
				pianoBrace !== undefined,
				percHeads.length >= 2,
			]),
		).toMatchMeasurements([0.75, true, true, true]);
	});
});
