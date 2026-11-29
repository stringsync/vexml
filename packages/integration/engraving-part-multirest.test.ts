import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

describe('Behind Bars multiple rests (pp. 564–565)', () => {
	it.concurrent('draws standard, traditional-symbol, and divided multiple rests', async () => {
		expect(await draw('part-multirest')).toMatchScreenshot(
			'engraving_part-multirest.png',
		);
	});

	it.concurrent('part-multirest-bar-and-numeral (pp. 564–565): draws an H-bar centred on the middle line with numeral above the stave', async () => {
		const e = await engrave('part-multirest', 'part-multirest-bar-and-numeral');
		const m0Stave = must(
			e.raw.staves.find((s) => s.measure === 0),
			'measure 1 stave',
		);
		const topLine = must(m0Stave.lines[0], 'top stave line');
		const midLine = must(m0Stave.lines[2], 'middle stave line');
		const botLine = must(m0Stave.lines[4], 'bottom stave line');
		const multiRestInks = e.inks.filter(
			(ink) =>
				ink.kind !== 'clef' &&
				ink.kind !== 'timesignature' &&
				ink.kind !== 'stave' &&
				ink.kind !== 'stavebarline' &&
				ink.box.x >= m0Stave.box.x &&
				ink.box.x + ink.box.w <= m0Stave.box.x + m0Stave.box.w + 4 &&
				ink.box.y < topLine - 4 &&
				bottomEdge(ink.box) > midLine &&
				bottomEdge(ink.box) <= botLine + 2,
		);
		for (const ink of multiRestInks) {
			markBox(e, ink.box, 'Multi-rest H-bar + numeral');
		}
		expect(e.check(multiRestInks.length >= 1)).toMatchMeasurements(true);
	});

	it.concurrent('part-multirest-traditional-symbols (p. 564): uses traditional symbols for 2–9 bars and switches to an H-bar at 10+ bars', async () => {
		const e = await engrave(
			'part-multirest',
			'part-multirest-traditional-symbols',
		);
		const multiRestIn = (measureIndex: number, label: string) => {
			const stave = must(
				e.raw.staves.find((s) => s.measure === measureIndex),
				`measure ${measureIndex + 1} stave`,
			);
			const topLine = must(stave.lines[0], 'top stave line');
			const secondLine = must(stave.lines[1], 'second stave line');
			const botLine = must(stave.lines[4], 'bottom stave line');
			const bar = must(
				e.inks.find(
					(ink) =>
						ink.kind !== 'clef' &&
						ink.kind !== 'timesignature' &&
						ink.kind !== 'stave' &&
						ink.kind !== 'stavebarline' &&
						ink.box.x >= stave.box.x &&
						ink.box.x + ink.box.w <= stave.box.x + stave.box.w + 4 &&
						ink.box.y < topLine - 4 &&
						bottomEdge(ink.box) > secondLine &&
						bottomEdge(ink.box) <= botLine + 2,
				),
				`multi-rest in measure ${measureIndex + 1}`,
			);
			markBox(e, bar.box, label);
			return { stave, bar };
		};
		const twoBar = multiRestIn(4, '2-bar symbols');
		const fourBar = multiRestIn(6, '4-bar symbols');
		const sixBar = multiRestIn(10, '6-bar symbols');
		const tenBar = multiRestIn(16, '10-bar H-bar');
		expect(
			e.check(
				twoBar.bar.box.w < twoBar.stave.box.w * 0.25 &&
					fourBar.bar.box.w < fourBar.stave.box.w * 0.25 &&
					sixBar.bar.box.w < sixBar.stave.box.w * 0.25 &&
					tenBar.bar.box.w > tenBar.stave.box.w * 0.5,
			),
		).toMatchMeasurements(true);
	});

	it.concurrent('part-multirest-divided-events (p. 565): draws rehearsal marks and words on divided multiple-rest bars clear of numerals', async () => {
		const e = await engrave('part-multirest', 'part-multirest-divided-events');
		const m39Stave = must(
			e.raw.staves.find((s) => s.measure === 38),
			'measure 39 stave',
		);
		const m42Stave = must(
			e.raw.staves.find((s) => s.measure === 41),
			'measure 42 stave',
		);
		const m44Stave = must(
			e.raw.staves.find((s) => s.measure === 43),
			'measure 44 stave',
		);
		const m39Top = must(m39Stave.lines[0], 'measure 39 top stave line');
		const m42Top = must(m42Stave.lines[0], 'measure 42 top stave line');
		const m44Top = must(m44Stave.lines[0], 'measure 44 top stave line');
		const rehearsal = e.inks.find(
			(ink) =>
				ink.kind === 'rehearsal' &&
				ink.box.x >= m39Stave.box.x - 10 &&
				ink.box.x <= m39Stave.box.x + m39Stave.box.w,
		);
		const ritard = e.inks.find(
			(ink) =>
				ink.kind === 'words' &&
				ink.box.x >= m42Stave.box.x &&
				ink.box.x <= m42Stave.box.x + m42Stave.box.w,
		);
		const gp = e.inks.find(
			(ink) =>
				ink.kind === 'words' &&
				ink.box.x >= m44Stave.box.x &&
				ink.box.x <= m44Stave.box.x + m44Stave.box.w,
		);
		if (rehearsal) {
			markBox(e, rehearsal.box, 'Rehearsal A');
		}
		if (ritard) {
			markBox(e, ritard.box, 'ritard.');
		}
		if (gp) {
			markBox(e, gp.box, 'G.P.');
		}
		expect(
			e.check(
				rehearsal !== undefined &&
					bottomEdge(rehearsal.box) < m39Top &&
					ritard !== undefined &&
					bottomEdge(ritard.box) < m42Top &&
					gp !== undefined &&
					bottomEdge(gp.box) < m44Top,
			),
		).toMatchMeasurements(true);
	});

	it.concurrent('part-multirest-relative-width (p. 565): proportions longer multiple-rest bars wider than shorter ones when space allows', async () => {
		const e = await engrave('part-multirest', 'part-multirest-relative-width');
		const m27Stave = must(
			e.raw.staves.find((s) => s.measure === 26),
			'measure 27 stave',
		);
		const m39Stave = must(
			e.raw.staves.find((s) => s.measure === 38),
			'measure 39 stave',
		);
		const multiRestBar = (stave: typeof m27Stave) => {
			const topLine = must(stave.lines[0], 'top stave line');
			const midLine = must(stave.lines[2], 'middle stave line');
			const botLine = must(stave.lines[4], 'bottom stave line');
			return must(
				e.inks.find(
					(ink) =>
						ink.kind !== 'clef' &&
						ink.kind !== 'timesignature' &&
						ink.kind !== 'stave' &&
						ink.kind !== 'stavebarline' &&
						ink.kind !== 'rehearsal' &&
						ink.kind !== 'words' &&
						ink.box.x >= stave.box.x &&
						ink.box.x + ink.box.w <= stave.box.x + stave.box.w + 4 &&
						ink.box.y < topLine - 4 &&
						bottomEdge(ink.box) > midLine &&
						bottomEdge(ink.box) <= botLine + 2,
				),
				`multi-rest bar in measure ${stave.measure + 1}`,
			);
		};
		const m27Bar = multiRestBar(m27Stave);
		const m39Bar = multiRestBar(m39Stave);
		markBox(e, m27Bar.box, '12-bar rest');
		markBox(e, m39Bar.box, '3-bar rest');
		expect(e.check(m27Bar.box.w > m39Bar.box.w * 1.2)).toMatchMeasurements(
			true,
		);
	});
});
