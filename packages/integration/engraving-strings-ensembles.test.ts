import { describe, expect, it } from 'bun:test';
import type { Box, Ink } from './engraving-ink';
import { draw, engrave, must } from './engraving-render';
import { centre, markBox } from './engraving-spacing-measures';
import { bottomEdge } from './engraving-spanners';

// Behind Bars, pp. 424–430: strings scordatura, technical symbol stacking, and ensembles.
// strings-ensembles.musicxml (treble, 4/4):
// - M1: artificial harmonic double glissando (G4/C5 diamond -> B4/E5 diamond).
// - M2: scordatura tuning indication at the start of the passage.
// - M3: single-voice stacked symbols (articulation, open-string/harmonic, fingering, string, fermata, bowing).
// - M4: two-voice divisi stacked symbols (voice 1 above, voice 2 below).

describe('Behind Bars strings: scordatura, symbol stacking, and ensembles (pp. 424–430)', () => {
	it.concurrent('draws strings-ensembles', async () => {
		expect(await draw('strings-ensembles')).toMatchScreenshot(
			'engraving_strings-ensembles.png',
		);
	});

	it.concurrent('string-artificial-harmonic-gliss (p. 424): draws parallel glissando lines for both fundamental and diamond harmonic heads', async () => {
		const e = await engrave(
			'strings-ensembles',
			'string-artificial-harmonic-gliss',
		);
		const lines = e.inMeasure('glissando', 0);
		const [first, second] = lines;
		if (first) {
			markBox(e, first.box, 'Glissando 1');
		}
		if (second) {
			markBox(e, second.box, 'Glissando 2');
		}
		const space = e.space(0);
		const parallel =
			first !== undefined &&
			second !== undefined &&
			Math.abs(first.box.w - second.box.w) <= 0.5 * space &&
			Math.abs(first.box.x - second.box.x) <= 0.5 * space &&
			Math.abs(first.box.y - second.box.y) >= 0.75 * space;
		expect(
			e.check({ twoLines: lines.length === 2, parallel }),
		).toMatchMeasurements({ twoLines: true, parallel: true });
	});

	it.concurrent('string-scordatura-pitches (p. 424): places altered open-string pitches above the stave at the start of a scordatura passage', async () => {
		const e = await engrave('strings-ensembles', 'string-scordatura-pitches');
		const scordatura = must(
			e.inMeasure('words', 1)[0],
			'scordatura indication',
		);
		const topLine = must(e.lines(1)[0], 'top stave line');
		const firstHead = must(e.headsIn(1)[0], 'first note in M2');
		markBox(e, scordatura.box, 'Scordatura');
		expect(
			e.check({
				aboveStave: bottomEdge(scordatura.box) < topLine,
				startsNearOpening: scordatura.box.x <= centre(firstHead.head),
			}),
		).toMatchMeasurements({ aboveStave: true, startsNearOpening: true });
	});

	it.concurrent('string-symbol-stack-order (p. 427): stacks symbols from articulation closest to bowing furthest, above on single voice and split by voice in divisi', async () => {
		const e = await engrave('strings-ensembles', 'string-symbol-stack-order');
		const top2 = must(e.lines(2)[0], 'measure 3 top stave line');
		const leftToRight = (list: Ink[]) =>
			[...list].sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y);

		// Measure 3: single-voice stacked symbols above the stave.
		const m3Circles = leftToRight(e.inMeasure('harmonic-circle', 2));
		const m3DownBows = leftToRight(e.inMeasure('down-bow', 2));
		const m3UpBows = leftToRight(e.inMeasure('up-bow', 2));
		const m3Strings = leftToRight(e.inMeasure('string-number', 2));
		const m3Fermata = must(e.inMeasure('fermata', 2)[0], 'M3 B2 fermata');
		const m3Tenuto = must(e.inMeasure('tenuto', 2)[0], 'M3 B3 tenuto');
		const m3Accents = leftToRight(e.inMeasure('accent', 2));
		const m3Fingerings = leftToRight(e.inMeasure('notehead', 2))
			.map((mark) => aboveStaveBox(mark, top2))
			.filter((box): box is Box => box !== null);

		expect(m3Circles).toHaveLength(2);
		expect(m3DownBows).toHaveLength(2);
		expect(m3UpBows).toHaveLength(2);
		expect(m3Strings).toHaveLength(2);
		expect(m3Accents).toHaveLength(2);
		expect(m3Fingerings).toHaveLength(2);

		const b1Circle = must(m3Circles[0], 'M3 B1 open-string');
		const b1Fing = must(m3Fingerings[0], 'M3 B1 fingering');
		const b1Bow = must(m3DownBows[0], 'M3 B1 down-bow');

		const b2Circle = must(m3Circles[1], 'M3 B2 harmonic');
		const b2Bow = must(m3UpBows[0], 'M3 B2 up-bow');

		const b3String = must(m3Strings[0], 'M3 B3 string');
		const b3Bow = must(m3DownBows[1], 'M3 B3 down-bow');

		const b4Accent = must(m3Accents[1], 'M3 B4 accent');
		const b4Fing = must(m3Fingerings[1], 'M3 B4 fingering');
		const b4String = must(m3Strings[1], 'M3 B4 string');
		const b4Bow = must(m3UpBows[1], 'M3 B4 up-bow');

		markBox(e, b1Circle.box, 'M3 B1 Open');
		markBox(e, b1Fing, 'M3 B1 Fing');
		markBox(e, b1Bow.box, 'M3 B1 Bow');
		markBox(e, b2Circle.box, 'M3 B2 Harm');
		markBox(e, m3Fermata.box, 'M3 B2 Fermata');
		markBox(e, b2Bow.box, 'M3 B2 Bow');
		markBox(e, m3Tenuto.box, 'M3 B3 Tenuto');
		markBox(e, b3String.box, 'M3 B3 String');
		markBox(e, b3Bow.box, 'M3 B3 Bow');
		markBox(e, b4Accent.box, 'M3 B4 Accent');
		markBox(e, b4Fing, 'M3 B4 Fing');
		markBox(e, b4String.box, 'M3 B4 String');
		markBox(e, b4Bow.box, 'M3 B4 Bow');

		const b1Ok =
			bottomEdge(b1Circle.box) < top2 &&
			bottomEdge(b1Fing) < b1Circle.box.y &&
			bottomEdge(b1Bow.box) < b1Fing.y;
		const b2Ok =
			bottomEdge(b2Circle.box) < top2 &&
			bottomEdge(m3Fermata.box) < b2Circle.box.y &&
			bottomEdge(b2Bow.box) < m3Fermata.box.y;
		const b3Ok =
			bottomEdge(b3String.box) < top2 &&
			bottomEdge(b3String.box) < m3Tenuto.box.y &&
			bottomEdge(b3Bow.box) < b3String.box.y;
		const b4Ok =
			bottomEdge(b4Accent.box) < top2 &&
			bottomEdge(b4Fing) < b4Accent.box.y &&
			bottomEdge(b4String.box) < b4Fing.y &&
			bottomEdge(b4Bow.box) < b4String.box.y;

		// Measure 4: two-voice divisi (voice 1 above, voice 2 below).
		const top3 = must(e.lines(3)[0], 'measure 4 top stave line');
		const bot3 = must(e.lines(3)[4], 'measure 4 bottom stave line');
		const byY = (list: Ink[]) => [...list].sort((a, b) => a.box.y - b.box.y);

		const m4Accents = byY(e.inMeasure('accent', 3));
		const m4Circles = byY(e.inMeasure('harmonic-circle', 3));
		const m4DownBows = byY(e.inMeasure('down-bow', 3));
		const m4UpBows = byY(e.inMeasure('up-bow', 3));
		const m4Tenuto = must(e.inMeasure('tenuto', 3)[0], 'M4 V1 B3 tenuto');

		expect(m4Accents).toHaveLength(2);
		expect(m4Circles).toHaveLength(3);
		expect(m4DownBows).toHaveLength(2);
		expect(m4UpBows).toHaveLength(2);

		const m4V1Accent = must(m4Accents[0], 'M4 V1 accent');
		const m4V2Accent = must(m4Accents[1], 'M4 V2 accent');
		const m4V1Circle = must(m4Circles[0], 'M4 V1 open-string');
		const m4V2Circles = m4Circles.slice(1);
		const m4V1DownBow = must(m4DownBows[0], 'M4 V1 down-bow');
		const m4V2DownBow = must(m4DownBows[1], 'M4 V2 down-bow');
		const m4V1UpBow = must(m4UpBows[0], 'M4 V1 up-bow');
		const m4V2UpBow = must(m4UpBows[1], 'M4 V2 up-bow');

		markBox(e, m4V1DownBow.box, 'M4 V1 DownBow');
		markBox(e, m4V2DownBow.box, 'M4 V2 DownBow');
		markBox(e, m4V1UpBow.box, 'M4 V1 UpBow');
		markBox(e, m4V2UpBow.box, 'M4 V2 UpBow');

		const m4V1Above =
			bottomEdge(m4V1Accent.box) < top3 &&
			bottomEdge(m4V1Circle.box) < m4V1Accent.box.y &&
			bottomEdge(m4V1DownBow.box) < m4V1Circle.box.y &&
			bottomEdge(m4Tenuto.box) < top3 &&
			bottomEdge(m4V1UpBow.box) < m4Tenuto.box.y;
		const m4V2Below =
			m4V2Accent.box.y > bot3 &&
			m4V2Circles.every((c) => c.box.y > bot3) &&
			m4V2DownBow.box.y > bottomEdge(m4V2Accent.box) &&
			m4V2UpBow.box.y > bot3;

		expect(
			e.check({ b1Ok, b2Ok, b3Ok, b4Ok, m4V1Above, m4V2Below }),
		).toMatchMeasurements({
			b1Ok: true,
			b2Ok: true,
			b3Ok: true,
			b4Ok: true,
			m4V1Above: true,
			m4V2Below: true,
		});
	});
});

/** Tight box of the topmost ink band in `mark` above `topLine` (e.g. a fingering drawn in a notehead group). */
function aboveStaveBox(mark: Ink, topLine: number): Box | null {
	const ys = mark.rowYs().filter((y) => y < topLine - 2);
	if (ys.length === 0) {
		return null;
	}
	let minX = Infinity;
	let maxX = -Infinity;
	for (const y of ys) {
		for (const [x0, x1] of mark.segmentsAt(y)) {
			minX = Math.min(minX, x0);
			maxX = Math.max(maxX, x1);
		}
	}
	const minY = must(ys[0], 'top row');
	const maxY = must(ys[ys.length - 1], 'bottom row') + 1;
	return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
