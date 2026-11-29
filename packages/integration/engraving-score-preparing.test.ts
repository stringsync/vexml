import { describe, expect, it } from 'bun:test';
import { stemDirection } from './engraving-model';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge, rightEdge } from './engraving-spanners';

describe('Behind Bars preparing materials and score conventions (pp. 495–510)', () => {
	it.concurrent('draws expression marks with dynamics, hairpins, and braced keyboard staves', async () => {
		expect(await draw('score-expression-marks')).toMatchScreenshot(
			'engraving_score-expression-marks.png',
		);
	});

	it.concurrent('score-expression-marks-placement (p. 495): aligns f and hairpin on one line with espress. below, stacks above-stave text, and places piano marks between staves', async () => {
		const e = await engrave(
			'score-expression-marks',
			'score-expression-marks-placement',
		);
		const space = e.space(0);
		const m1Words = e
			.inMeasure('words', 0, 0)
			.sort((a, b) => a.box.y - b.box.y);
		const fDyn = must(m1Words[0], 'm1 f dynamic');
		const espress = must(m1Words[1], 'm1 espress. word');
		const hairpins = e
			.inMeasure('hairpin', 0, 0)
			.sort((a, b) => a.box.x - b.box.x);
		const cresc = must(hairpins[0], 'm1 crescendo');
		const dim = must(hairpins[1], 'm1 diminuendo');
		markBox(e, fDyn.box, 'f');
		markBox(e, cresc.box, 'cresc.');
		markBox(e, dim.box, 'dim.');
		markBox(e, espress.box, 'espress.');

		const fMidY = fDyn.box.y + fDyn.box.h / 2;
		const crescMidY = cresc.box.y + cresc.box.h / 2;
		const hairpinStartsPastDynamic = cresc.box.x > rightEdge(fDyn.box);
		const alignedHorizontally = Math.abs(crescMidY - fMidY) <= 0.5 * space;
		const espressBelowBoth =
			espress.box.y > bottomEdge(fDyn.box) &&
			espress.box.y > bottomEdge(cresc.box);

		const m2Top = must(e.lines(1, 0)[0], 'm2 top stave line');
		const m2AboveWords = e
			.inMeasure('words', 1, 0)
			.filter((w) => bottomEdge(w.box) < m2Top)
			.sort((a, b) => a.box.y - b.box.y);
		const dolce = must(m2AboveWords[0], 'm2 dolce');
		const conSord = must(m2AboveWords[1], 'm2 con sord.');
		const aboveStackedCleanly =
			bottomEdge(dolce.box) < conSord.box.y && bottomEdge(conSord.box) < m2Top;

		const pianoUpperBottom = must(
			e.lines(0, 1, 1).at(-1),
			'piano upper stave bottom line',
		);
		const pianoLowerTop = must(
			e.lines(0, 1, 2)[0],
			'piano lower stave top line',
		);
		const pianoWords = e
			.inMeasure('words', 0, 1)
			.filter((w) => w.box.y > pianoUpperBottom)
			.sort((a, b) => a.box.y - b.box.y);
		const pianoDyn = must(pianoWords[0], 'piano p');
		const cantabile = must(pianoWords[1], 'piano cantabile');
		const pianoBetweenStaves =
			pianoDyn.box.y > pianoUpperBottom &&
			cantabile.box.y > bottomEdge(pianoDyn.box) &&
			bottomEdge(cantabile.box) < pianoLowerTop;

		expect(
			e.check([
				hairpinStartsPastDynamic,
				alignedHorizontally,
				espressBelowBoth,
				aboveStackedCleanly,
				pianoBetweenStaves,
			]),
		).toMatchMeasurements([true, true, true, true, true]);
	});

	it.concurrent('draws Hauptstimme and Nebenstimme principal voice signs', async () => {
		expect(await draw('score-principal-voice')).toMatchScreenshot(
			'engraving_score-principal-voice.png',
		);
	});

	it.concurrent('score-principal-voice (p. 496): places Hauptstimme and Nebenstimme start signs at beat 1 and closing hooks at phrase end above and below the stave', async () => {
		const e = await engrave('score-principal-voice', 'score-principal-voice');
		const m1Top = must(e.lines(0, 0)[0], 'm1 top stave line');
		const m2Top = must(e.lines(1, 0)[0], 'm2 top stave line');
		const m3Bottom = must(e.lines(2, 0).at(-1), 'm3 bottom stave line');

		const m1Marks = e
			.inMeasure('words', 0, 0)
			.sort((a, b) => a.box.x - b.box.x);
		const m2Marks = e
			.inMeasure('words', 1, 0)
			.sort((a, b) => a.box.x - b.box.x);
		const m3Marks = e
			.inMeasure('words', 2, 0)
			.sort((a, b) => a.box.x - b.box.x);

		const m1Start = must(m1Marks[0], 'm1 Hauptstimme start');
		const m1Stop = must(m1Marks[1], 'm1 Hauptstimme stop');
		const m2Start = must(m2Marks[0], 'm2 Nebenstimme start');
		const m2Stop = must(m2Marks[1], 'm2 Nebenstimme stop');
		const m3Start = must(m3Marks[0], 'm3 lower-voice Hauptstimme start');
		const m3Stop = must(m3Marks[1], 'm3 lower-voice Hauptstimme stop');

		markBox(e, m1Start.box, 'H');
		markBox(e, m1Stop.box, 'end');
		markBox(e, m2Start.box, 'N');
		markBox(e, m2Stop.box, 'end');
		markBox(e, m3Start.box, 'H below');
		markBox(e, m3Stop.box, 'end below');

		const lastNoteX = (measureIndex: number) =>
			Math.max(
				...e.notes
					.filter((n) => n.measure === measureIndex && n.pitch !== null)
					.map((n) => n.head.x),
			);

		const m1AboveAndAtPhraseEnd =
			bottomEdge(m1Start.box) < m1Top &&
			bottomEdge(m1Stop.box) < m1Top &&
			m1Stop.box.x > rightEdge(m1Start.box) &&
			m1Stop.box.x >= lastNoteX(0);

		const m2AboveAndAtPhraseEnd =
			bottomEdge(m2Start.box) < m2Top &&
			bottomEdge(m2Stop.box) < m2Top &&
			m2Stop.box.x > rightEdge(m2Start.box) &&
			m2Stop.box.x >= lastNoteX(1);

		const m3BelowAndAtPhraseEnd =
			m3Start.box.y > m3Bottom &&
			m3Stop.box.y > m3Bottom &&
			m3Stop.box.x > rightEdge(m3Start.box) &&
			m3Stop.box.x >= lastNoteX(2);

		expect(
			e.check([
				m1AboveAndAtPhraseEnd,
				m2AboveAndAtPhraseEnd,
				m3BelowAndAtPhraseEnd,
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('draws inline bracketed cue-sized ossia notes on the same stem', async () => {
		expect(await draw('score-ossia-inline')).toMatchScreenshot(
			'engraving_score-ossia-inline.png',
		);
	});

	it.concurrent('score-ossia-inline-note (p. 497): draws cue-sized parenthesized ossia noteheads smaller than main noteheads on the same stem', async () => {
		const e = await engrave('score-ossia-inline', 'score-ossia-inline-note');
		const m1Notes = e.notes
			.filter((n) => n.measure === 0)
			.sort((a, b) => a.head.x - b.head.x || a.head.y - b.head.y);
		const m2Notes = e.notes
			.filter((n) => n.measure === 1)
			.sort((a, b) => a.head.x - b.head.x || a.head.y - b.head.y);
		// Measure 1 beat 3: main C4 (higher, smaller y) + cue E3 (lower, larger y).
		const m1Chord = m1Notes.slice(2, 4).sort((a, b) => a.head.y - b.head.y);
		const m1Main = must(m1Chord[0], 'm1 main C4');
		const m1Ossia = must(m1Chord[1], 'm1 ossia E3');
		// Measure 2 beat 1: main B3 (higher, smaller y) + cue D3 (lower, larger y).
		const m2Chord = m2Notes.slice(0, 2).sort((a, b) => a.head.y - b.head.y);
		const m2Main = must(m2Chord[0], 'm2 main B3');
		const m2Ossia = must(m2Chord[1], 'm2 ossia D3');
		markBox(e, m1Main.head, 'C4');
		markBox(e, m1Ossia.head, 'E3');
		markBox(e, m2Main.head, 'B3');
		markBox(e, m2Ossia.head, 'D3');

		const m1OssiaInk = must(m1Ossia.ink, 'm1 ossia ink');
		const m2OssiaInk = must(m2Ossia.ink, 'm2 ossia ink');
		const m1CueSmaller = m1Ossia.head.w < m1Main.head.w * 0.8;
		const m2CueSmaller = m2Ossia.head.w < m2Main.head.w * 0.8;
		const m1Parenthesized =
			m1OssiaInk.x < m1Ossia.head.x &&
			rightEdge(m1OssiaInk) > rightEdge(m1Ossia.head);
		const m2Parenthesized =
			m2OssiaInk.x < m2Ossia.head.x &&
			rightEdge(m2OssiaInk) > rightEdge(m2Ossia.head);
		const m1AlignedOnStem = Math.abs(m1Ossia.head.x - m1Main.head.x) <= 1;
		const m2AlignedOnStem = Math.abs(m2Ossia.head.x - m2Main.head.x) <= 1;

		expect(
			e.check([
				m1CueSmaller,
				m2CueSmaller,
				m1Parenthesized,
				m2Parenthesized,
				m1AlignedOnStem,
				m2AlignedOnStem,
			]),
		).toMatchMeasurements([true, true, true, true, true, true]);
	});

	it.concurrent('draws full-sized ossia stave above main stave with visible silent interior measure', async () => {
		expect(await draw('score-ossia-stave')).toMatchScreenshot(
			'engraving_score-ossia-stave.png',
		);
	});

	it.concurrent('score-ossia-stave (p. 497): draws ossia stave at full size with rest in silent interior measure and dynamics on both staves', async () => {
		const e = await engrave('score-ossia-stave', 'score-ossia-stave');
		const ossiaSpace = e.space(0, 0);
		const mainSpace = e.space(0, 1);
		const fullSized = Math.abs(ossiaSpace - mainSpace) < 0.01;
		const silentRest = must(
			e.notes.find((n) => n.measure === 1 && n.part === 0 && n.pitch === null),
			'm2 ossia whole-bar rest',
		);
		markBox(e, silentRest.head, 'm2 rest');
		const m1OssiaWords = e.inMeasure('words', 0, 0);
		const m1MainWords = e.inMeasure('words', 0, 1);
		const m3OssiaWords = e.inMeasure('words', 2, 0);
		const m3MainWords = e.inMeasure('words', 2, 1);
		for (const w of [
			...m1OssiaWords,
			...m1MainWords,
			...m3OssiaWords,
			...m3MainWords,
		]) {
			markBox(e, w.box, 'mark');
		}
		const dynamicsOnBoth =
			m1OssiaWords.length >= 2 &&
			m1MainWords.length >= 1 &&
			m3OssiaWords.length >= 1 &&
			m3MainWords.length >= 1;
		expect(e.check([fullSized, true, dynamicsOnBoth])).toMatchMeasurements([
			true,
			true,
			true,
		]);
	});

	it.concurrent('draws cue-sized playing cue alongside a simultaneously playing voice', async () => {
		expect(await draw('score-playing-cue')).toMatchScreenshot(
			'engraving_score-playing-cue.png',
		);
	});

	it.concurrent('score-playing-cue-two-voices (p. 498): draws cue-sized playing cue with opposing stems, cue label, and both voice dynamics', async () => {
		const e = await engrave(
			'score-playing-cue',
			'score-playing-cue-two-voices',
		);
		const m1Top = must(e.lines(0, 0)[0], 'm1 top stave line');
		const m1Bottom = must(e.lines(0, 0).at(-1), 'm1 bottom stave line');
		const m1Words = e.inMeasure('words', 0, 0);
		const aboveMarks = m1Words
			.filter((w) => bottomEdge(w.box) < m1Top)
			.sort((a, b) => a.box.y - b.box.y);
		const belowMarks = m1Words
			.filter((w) => w.box.y > m1Bottom)
			.sort((a, b) => a.box.y - b.box.y);
		const cueLabel = must(aboveMarks[0], 'cue label above stave');
		const cueDyn = must(aboveMarks[1], 'cue pp above stave');
		const playDyn = must(belowMarks[0], 'playing voice pp below stave');
		markBox(e, cueLabel.box, 'cue label');
		markBox(e, cueDyn.box, 'cue pp');
		markBox(e, playDyn.box, 'play pp');

		const m1Notes = e.notes.filter((n) => n.measure === 0);
		const cueNotes = m1Notes.filter((n) => stemDirection(n) === 'up');
		const playNotes = m1Notes.filter((n) => stemDirection(n) === 'down');
		const cueHead = must(cueNotes[0], 'first cue note').head;
		const playHead = must(playNotes[0], 'first playing note').head;
		markBox(e, cueHead, 'cue head');
		markBox(e, playHead, 'play head');

		const cueSmaller = cueHead.w < playHead.w * 0.85;
		const opposingStems = cueNotes.length === 4 && playNotes.length === 2;
		const labelAboveCueDyn =
			bottomEdge(cueLabel.box) < cueDyn.box.y && bottomEdge(cueDyn.box) < m1Top;
		const playDynBelowStave = playDyn.box.y > m1Bottom;

		expect(
			e.check([cueSmaller, opposingStems, labelAboveCueDyn, playDynBelowStave]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('draws mid-system octave-transposing clef change and cautionary clef before system break', async () => {
		expect(await draw('score-octave-clef-exchange')).toMatchScreenshot(
			'engraving_score-octave-clef-exchange.png',
		);
	});

	it.concurrent('score-octave-clef-exchange (p. 507): places mid-system octave clef before entry and cautionary clef before system break', async () => {
		const e = await engrave(
			'score-octave-clef-exchange',
			'score-octave-clef-exchange',
		);
		const clefsM2 = e.inMeasure('clef', 1, 0);
		const clefsM3 = e.inMeasure('clef', 2, 0);
		const clefsM4 = e.inMeasure('clef', 3, 0);
		for (const c of [...clefsM2, ...clefsM3, ...clefsM4]) {
			markBox(e, c.box, 'clef');
		}
		const piccoloNote = must(
			e.notes.find((n) => n.measure === 1 && n.pitch !== null),
			'piccolo entry note',
		);
		const midClefBeforeNote =
			clefsM2.length >= 1 &&
			rightEdge(must(clefsM2[0], 'm2 clef').box) < piccoloNote.head.x;
		expect(
			e.check([midClefBeforeNote, clefsM3.length >= 1, clefsM4.length >= 1]),
		).toMatchMeasurements([true, true, true]);
	});
});
