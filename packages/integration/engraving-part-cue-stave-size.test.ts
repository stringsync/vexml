import { describe, expect, it } from 'bun:test';
import { draw, engrave, must, quarters } from './engraving-render';
import { markBox } from './engraving-spacing-measures';

describe('Behind Bars cue stave layout (p. 575)', () => {
	it.concurrent('draws a reduced-size cue stave above the full-sized playing stave', async () => {
		expect(await draw('part-cue-stave-size')).toMatchScreenshot(
			'engraving_part-cue-stave-size.png',
		);
	});

	it.concurrent('cue-stave-size-and-placement (p. 575): draws a cue stave at about three-quarters size above the playing stave clear of dynamics', async () => {
		const e = await engrave(
			'part-cue-stave-size',
			'cue-stave-size-and-placement',
		);
		const cueLines = e.lines(0, 0, 1);
		const playLines = e.lines(0, 0, 2);
		const cueSpace =
			must(cueLines[1], 'cue stave line 2') -
			must(cueLines[0], 'cue stave line 1');
		const playSpace =
			must(playLines[1], 'play stave line 2') -
			must(playLines[0], 'play stave line 1');
		const cueAbovePlay =
			must(cueLines.at(-1), 'cue stave bottom') <
			must(playLines[0], 'play stave top');
		const playBottom = must(playLines.at(-1), 'play stave bottom');
		const dynamics = e.inks.filter(
			(ink) => ink.kind === 'words' && ink.box.y >= playBottom - 2,
		);
		for (const d of dynamics) {
			markBox(e, d.box, 'Player dynamic');
		}
		const dynamicsBelow = dynamics.length >= 2;
		const ratio = quarters(cueSpace, playSpace);
		expect(e.check([ratio, cueAbovePlay, dynamicsBelow])).toMatchMeasurements([
			0.75,
			true,
			true,
		]);
	});
});
