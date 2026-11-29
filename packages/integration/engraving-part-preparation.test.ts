import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

describe('Behind Bars part preparation layout (p. 558)', () => {
	it.concurrent('leaves generous vertical separation between adjacent systems in an instrumental part', async () => {
		expect(await draw('part-system-spacing')).toMatchScreenshot(
			'engraving_part-system-spacing.png',
		);
	});

	// vet-ignore simple-test-setup: engraving rule test title leads with rule id for vex rules settle
	it.concurrent('part-system-spacing (p. 558): keeps below-stave markings on system 1 clear of high ledger lines and tempo text on system 2', async () => {
		const e = await engrave('part-system-spacing', 'part-system-spacing');
		const sys1Bot = must(e.lines(0, 0, 1).at(-1), 'system 1 bottom');
		const sys2Top = must(e.lines(2, 0, 1)[0], 'system 2 top');
		const space = e.space(0, 0);

		const m0 = e.measureRect(0);
		const betweenTexts = e.inks
			.filter(
				(ink) =>
					(ink.kind === 'words' || ink.kind === 'dynamic') &&
					ink.box.x < m0.x + m0.w &&
					ink.box.y > sys1Bot &&
					bottomEdge(ink.box) < sys2Top,
			)
			.sort((a, b) => a.box.y - b.box.y);

		const sys1Mark = must(betweenTexts[0], 'system 1 below-stave dynamic');
		const sys2Mark = must(
			betweenTexts.at(-1),
			'system 2 above-stave tempo text',
		);
		const gap = sys2Mark.box.y - bottomEdge(sys1Mark.box);

		markBox(e, sys1Mark.box, 'System 1 dynamic');
		markBox(e, sys2Mark.box, 'System 2 tempo');

		expect(
			e.check([
				betweenTexts.length >= 2,
				gap > 0,
				sys2Top - sys1Bot >= 6 * space,
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('keeps the measure 1 crescendo hairpin clear of below-stave accents', async () => {
		const e = await engrave('part-system-spacing');
		const hairpin = must(
			e.inMeasure('hairpin', 0, 0)[0],
			'measure 1 crescendo',
		);
		const accents = e
			.inMeasure('accent', 0, 0)
			.filter(
				(a) =>
					a.box.x + a.box.w >= hairpin.box.x &&
					a.box.x <= hairpin.box.x + hairpin.box.w,
			);
		expect(accents.length).toBeGreaterThanOrEqual(2);
		const lowestAccentBottom = Math.max(
			...accents.map((a) => bottomEdge(a.box)),
		);
		expect(hairpin.box.y).toBeGreaterThan(lowestAccentBottom);
	});
});
