import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge, rightEdge } from './engraving-spanners';

// Behind Bars, pp. 576–588: part notation, cues, combined-instrument parts, and percussion playing scores.
// - part-cue-stave-layout.musicxml: cue-sized stave above a player's stave with tempo and rehearsal mark above the cue stave.
// - part-volta-multirest.musicxml: multi-bar rests inside repeat barlines and first/second-time volta brackets.
// - part-combined-layout.musicxml: two-stave combined part with bracket, continuous barlines, per-stave dynamics/multirests/instructions, and top-stave tempo/rehearsal/cue.
// - part-percussion-playing-score.musicxml: three-player percussion playing score (two 1-line staves + one 5-line stave) with bracket and continuous barlines.

describe('Behind Bars part notation, cues and percussion (pp. 576–588)', () => {
	it.concurrent('draws part-cue-stave-layout', async () => {
		expect(await draw('part-cue-stave-layout')).toMatchScreenshot(
			'engraving_part-cue-stave-layout.png',
		);
	});

	it.concurrent('draws part-volta-multirest', async () => {
		expect(await draw('part-volta-multirest')).toMatchScreenshot(
			'engraving_part-volta-multirest.png',
		);
	});

	it.concurrent('draws part-combined-layout', async () => {
		expect(await draw('part-combined-layout')).toMatchScreenshot(
			'engraving_part-combined-layout.png',
		);
	});

	it.concurrent('draws part-percussion-playing-score', async () => {
		expect(await draw('part-percussion-playing-score')).toMatchScreenshot(
			'engraving_part-percussion-playing-score.png',
		);
	});

	it.concurrent('part-cue-stave-size-and-barlines (p. 576): draws cue stave smaller than player stave and joins them with systemic and coinciding barlines', async () => {
		const e = await engrave(
			'part-cue-stave-layout',
			'part-cue-stave-size-and-barlines',
		);
		const cueSpace = e.space(0, 0);
		const playerSpace = e.space(0, 1);
		const cueTop = must(e.lines(0, 0, 1)[0], 'cue stave top');
		const playerBottom = must(e.lines(0, 1, 1).at(-1), 'player stave bottom');
		const m1Cue = e.measureRect(0);
		const m2Cue = e.measureRect(1);
		const connectors = e.of('staveconnector');
		const spansBoth = (x: number) =>
			connectors.some(
				(c) =>
					c.box.x <= x + 4 &&
					rightEdge(c.box) >= x - 4 &&
					c.box.y <= cueTop + 2 &&
					bottomEdge(c.box) >= playerBottom - 2,
			);
		for (const c of connectors) {
			markBox(e, c.box, 'Connector');
		}
		const smallerCue = cueSpace < playerSpace * 0.85;
		const systemicJoined = spansBoth(m1Cue.x);
		const m1BarJoined = spansBoth(rightEdge(m1Cue));
		const m2BarJoined = spansBoth(rightEdge(m2Cue));
		expect(
			e.check([smallerCue, systemicJoined, m1BarJoined, m2BarJoined]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('part-cue-stave-tempo-rehearsal (p. 576): places rehearsal marks and tempo markings above the cue stave', async () => {
		const e = await engrave(
			'part-cue-stave-layout',
			'part-cue-stave-tempo-rehearsal',
		);
		const cueTop = must(e.lines(0, 0, 1)[0], 'cue stave top');
		const m2Rect = e.measureRect(1);
		const m3Rect = e.measureRect(2);
		const rehearsal = must(
			e
				.of('rehearsal')
				.find((r) => r.box.x >= m2Rect.x - 10 && r.box.x <= rightEdge(m2Rect)),
			'M2 rehearsal mark',
		);
		const tempo = must(
			e
				.of('words')
				.find((w) => w.box.x >= m3Rect.x - 10 && w.box.x <= rightEdge(m3Rect)),
			'M3 tempo text',
		);
		markBox(e, rehearsal.box, 'Rehearsal A');
		markBox(e, tempo.box, 'Più mosso');
		const rehearsalAboveCue = bottomEdge(rehearsal.box) < cueTop;
		const tempoAboveCue = bottomEdge(tempo.box) < cueTop;
		expect(e.check([rehearsalAboveCue, tempoAboveCue])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('part-volta-over-multirest (p. 579): places volta brackets above multi-bar rest numerals and draws the closing backward repeat barline', async () => {
		const e = await engrave(
			'part-volta-multirest',
			'part-volta-over-multirest',
		);
		const topLine = must(e.lines(4)[0], 'M5 top line');
		const space = e.space(4);
		const m5Rect = e.measureRect(4);
		const voltas = e.of('volta').sort((a, b) => a.box.x - b.box.x);
		const v1 = must(voltas[0], '1st ending volta');
		const v2 = must(voltas[1], '2nd ending volta');
		markBox(e, v1.box, 'Volta 1.');
		markBox(e, v2.box, 'Volta 2.');
		const v1Above = bottomEdge(v1.box) < topLine;
		const v2Above = bottomEdge(v2.box) < topLine;
		const repeatX = rightEdge(m5Rect);
		const bwdRepeat = e
			.of('stavebarline')
			.some(
				(b) =>
					b.box.w > space &&
					b.box.x <= repeatX + space &&
					rightEdge(b.box) >= repeatX - space,
			);
		expect(e.check([v1Above, v2Above, bwdRepeat])).toMatchMeasurements([
			true,
			true,
			true,
		]);
	});

	it.concurrent('part-combined-bracket-and-barlines (p. 583): brackets and bars through combined staves with top-stave tempo/rehearsal, per-stave dynamics/instructions/multirests, and upper-stave cue', async () => {
		const e = await engrave(
			'part-combined-layout',
			'part-combined-bracket-and-barlines',
		);
		const p1Top = must(e.lines(0, 0, 1)[0], 'P1 top line');
		const p1Bottom = must(e.lines(0, 0, 1).at(-1), 'P1 bottom line');
		const p2Top = must(e.lines(0, 1, 1)[0], 'P2 top line');
		const p2Bottom = must(e.lines(0, 1, 1).at(-1), 'P2 bottom line');
		const m1Rect = e.measureRect(0);
		const m1StaveX = must(
			e.raw.staves.find((s) => s.measure === 0 && (s.part ?? 0) === 0),
			'M1 P1 stave',
		).box.x;
		const connectors = e.of('staveconnector');
		const hasBracket = connectors.some(
			(c) =>
				c.box.x < m1StaveX && c.box.y <= p1Top && bottomEdge(c.box) >= p2Bottom,
		);
		const hasBarThrough = connectors.some(
			(c) =>
				Math.abs(c.box.x - rightEdge(m1Rect)) <= 6 &&
				c.box.y <= p1Top + 2 &&
				bottomEdge(c.box) >= p2Bottom - 2,
		);
		const m1Words = e
			.of('words')
			.filter((w) => w.box.x >= m1Rect.x && w.box.x < rightEdge(m1Rect));
		const tempoAboveP1 = m1Words.some((w) => bottomEdge(w.box) < p1Top);
		const dynBelowP1 = m1Words.some(
			(d) => d.box.y > p1Bottom && bottomEdge(d.box) < p2Top,
		);
		const dynBelowP2 = m1Words.some((d) => d.box.y > p2Bottom);
		const m4Rect = e.measureRect(3);
		const m4Words = e
			.of('words')
			.filter((w) => w.box.x >= m4Rect.x - 10 && w.box.x < rightEdge(m4Rect));
		const techAboveP1 = m4Words.some((w) => bottomEdge(w.box) < p1Top);
		const techAboveP2 = m4Words.some(
			(w) => w.box.y > p1Bottom && bottomEdge(w.box) < p2Top,
		);
		const rehearsalAboveP1 = e
			.of('rehearsal')
			.some((r) => bottomEdge(r.box) < p1Top);
		const m5Rect = e.measureRect(4);
		const p1CueHeads = e
			.of('notehead')
			.filter(
				(n) =>
					n.box.x >= m5Rect.x &&
					n.box.x < rightEdge(m5Rect) &&
					bottomEdge(n.box) < p2Top,
			);
		const p1NormalHeads = e
			.of('notehead')
			.filter(
				(n) =>
					n.box.x >= m1Rect.x &&
					n.box.x < rightEdge(m1Rect) &&
					bottomEdge(n.box) < p2Top,
			);
		const cueSmaller =
			p1CueHeads.length === 3 &&
			p1NormalHeads.length > 0 &&
			must(p1CueHeads[0], 'cue head').box.h <
				must(p1NormalHeads[0], 'normal head').box.h * 0.85;
		for (const c of connectors) {
			markBox(e, c.box, 'Connector');
		}
		expect(
			e.check([
				hasBracket,
				hasBarThrough,
				tempoAboveP1,
				dynBelowP1,
				dynBelowP2,
				techAboveP1,
				techAboveP2,
				rehearsalAboveP1,
				cueSmaller,
			]),
		).toMatchMeasurements([
			true,
			true,
			true,
			true,
			true,
			true,
			true,
			true,
			true,
		]);
	});

	it.concurrent('part-percussion-playing-score-barlines (p. 588): joins single-line and five-line percussion playing-score staves with a margin bracket and continuous barlines', async () => {
		const e = await engrave(
			'part-percussion-playing-score',
			'part-percussion-playing-score-barlines',
		);
		const p1Line = must(e.lines(0, 0, 1)[0], 'P1 1-line stave');
		const p3Bottom = must(e.lines(0, 2, 1).at(-1), 'P3 5-line bottom');
		const m1Rect = e.measureRect(0);
		const m1StaveX = must(
			e.raw.staves.find((s) => s.measure === 0 && (s.part ?? 0) === 0),
			'M1 P1 stave',
		).box.x;
		const m2Rect = e.measureRect(1);
		const connectors = e.of('staveconnector');
		for (const c of connectors) {
			markBox(e, c.box, 'Connector');
		}
		const hasBracket = connectors.some(
			(c) =>
				c.box.x < m1StaveX &&
				c.box.y <= p1Line &&
				bottomEdge(c.box) >= p3Bottom,
		);
		const m1BarThrough = connectors.some(
			(c) =>
				Math.abs(c.box.x - rightEdge(m1Rect)) <= 6 &&
				c.box.y <= p1Line &&
				bottomEdge(c.box) >= p3Bottom - 2,
		);
		const m2BarThrough = connectors.some(
			(c) =>
				Math.abs(c.box.x - rightEdge(m2Rect)) <= 6 &&
				c.box.y <= p1Line &&
				bottomEdge(c.box) >= p3Bottom - 2,
		);
		expect(
			e.check([hasBracket, m1BarThrough, m2BarThrough]),
		).toMatchMeasurements([true, true, true]);
	});
});
