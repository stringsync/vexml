import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';

describe('Behind Bars single-line spoken rhythm (p. 457)', () => {
	it.concurrent('draws narrator spoken rhythms on a single-line stave', async () => {
		expect(await draw('vocal-speech-single-line')).toMatchScreenshot(
			'engraving_vocal-speech-single-line.png',
		);
	});

	it.concurrent('vocal-spoken-single-line (p. 457): aligns noteheads on the single line with upward stems and lyrics below', async () => {
		const e = await engrave(
			'vocal-speech-single-line',
			'vocal-spoken-single-line',
		);
		const lineY = must(e.lines(0)[2], 'M1 single stave line');
		const space = e.space(0);
		const heads = [0, 1].flatMap((m) => e.inMeasure('notehead', m));
		const stems = [0, 1].flatMap((m) => e.inMeasure('stem', m));
		const lyrics = [0, 1].flatMap((m) => e.inMeasure('lyric', m));
		const tuplets = e.inMeasure('tuplet', 0);

		for (const h of heads) {
			markBox(e, h.box, 'head');
		}
		for (const s of stems) {
			markBox(e, s.box, 'stem');
		}
		for (const l of lyrics) {
			markBox(e, l.box, 'lyric');
		}
		for (const t of tuplets) {
			markBox(e, t.box, 'tuplet');
		}

		const headsOnLine =
			heads.length === 9 &&
			heads.every(
				(h) => Math.abs(h.box.y + h.box.h / 2 - lineY) <= 0.25 * space,
			);
		const stemsUp =
			stems.length === 9 &&
			stems.every((s) => s.box.y + s.box.h / 2 < lineY - 0.5 * space);
		const tupletAbove =
			tuplets.length >= 1 &&
			tuplets.every((t) => t.box.y + t.box.h < lineY - 0.5 * space);
		const lyricsBelow =
			lyrics.length >= 9 && lyrics.every((l) => l.box.y > lineY + 0.5 * space);

		expect(
			e.check({
				headsOnLine,
				stemsUp,
				tupletAbove,
				lyricsBelow,
			}),
		).toMatchMeasurements({
			headsOnLine: true,
			stemsUp: true,
			tupletAbove: true,
			lyricsBelow: true,
		});
	});
});
