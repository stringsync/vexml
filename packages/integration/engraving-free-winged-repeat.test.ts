import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

describe('Behind Bars braced winged repeat barlines (p. 623)', () => {
	it.concurrent('draws curved-wing repeat barlines joining a braced piano grand staff', async () => {
		expect(await draw('free-winged-repeat')).toMatchScreenshot(
			'engraving_free-winged-repeat.png',
		);
	});

	it.concurrent('free-winged-repeat-braced (p. 623): joins both staves of a braced part with curved wings above the upper stave and below the lower stave', async () => {
		const e = await engrave('free-winged-repeat', 'free-winged-repeat-braced');
		const upperTop = must(e.lines(0, 0, 1)[0], 'upper stave top line');
		const lowerBottom = must(e.lines(0, 0, 2)[4], 'lower stave bottom line');
		const wings = e.inMeasure('repeat-wing', 0);
		for (const [i, w] of wings.entries()) {
			markBox(e, w.box, `wing ${i + 1}`);
		}
		const hasAboveUpper = wings.some((w) => w.box.y < upperTop);
		const hasBelowLower = wings.some((w) => bottomEdge(w.box) > lowerBottom);
		expect(
			e.check([wings.length >= 1, hasAboveUpper, hasBelowLower]),
		).toMatchMeasurements([true, true, true]);
	});
});
