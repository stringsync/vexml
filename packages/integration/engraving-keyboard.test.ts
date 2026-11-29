import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { centre, markBox } from './engraving-spacing-measures';
import { bottomEdge, rightEdge } from './engraving-spanners';

describe('Behind Bars keyboard conventions (pp. 301–313)', () => {
	it.concurrent('draws keyboard system, parenthesized unison and cross-staff ties', async () => {
		expect(await draw('keyboard-system')).toMatchScreenshot(
			'engraving_keyboard-system.png',
		);
	});

	it.concurrent('draws keyboard fingering placement, chord stacking and substitutions', async () => {
		expect(await draw('keyboard-fingering')).toMatchScreenshot(
			'engraving_keyboard-fingering.png',
		);
	});

	it.concurrent('draws three-voice keyboard part-writing on a single stave', async () => {
		expect(await draw('keyboard-three-voices')).toMatchScreenshot(
			'engraving_keyboard-three-voices.png',
		);
	});

	it.concurrent('kbd-braced-system (p. 303): joins two keyboard staves with a curly brace spanning from the upper top line to the lower bottom line', async () => {
		const e = await engrave('keyboard-system', 'kbd-braced-system');
		const upperTop = must(e.lines(0, 0, 1)[0], 'upper stave top');
		const lowerBottom = must(e.lines(0, 0, 2)[4], 'lower stave bottom');
		const m1 = e.measureRect(0);
		const space = e.space(0);
		const span = lowerBottom - upperTop;
		// Find the brace ink at the left edge of measure 1 spanning the full grand staff height.
		const braces = e.inks.filter(
			(ink) =>
				ink.box.x < m1.x + space &&
				ink.box.h >= span * 0.85 &&
				ink.box.w >= 0.4 * space &&
				ink.box.w <= 3 * space &&
				ink.box.y <= upperTop + space &&
				bottomEdge(ink.box) >= lowerBottom - space,
		);
		expect(braces.length).toBeGreaterThanOrEqual(1);
		const brace = must(braces[0], 'curly brace');
		markBox(e, brace.box, 'Curly brace');
		const alignsEdges =
			Math.abs(brace.box.y - upperTop) <= space &&
			Math.abs(bottomEdge(brace.box) - lowerBottom) <= space;
		expect(e.check(alignsEdges)).toMatchMeasurements(true);
	});

	it.concurrent('kbd-unison-both-hands-parentheses (p. 308): encloses the secondary unison notehead in parentheses', async () => {
		const e = await engrave(
			'keyboard-system',
			'kbd-unison-both-hands-parentheses',
		);
		const upper = e.headsIn(1, { part: 0, voice: '1' });
		const parenthesized = must(upper[4], 'parenthesized C4');
		const plain = must(upper[0], 'plain E4');
		markBox(e, parenthesized.ink ?? parenthesized.head, 'Parenthesized C4');
		markBox(e, plain.ink ?? plain.head, 'Plain E4');
		const parenInk = parenthesized.ink ?? parenthesized.head;
		const plainInk = plain.ink ?? plain.head;
		// Parentheses widen the note's ink box noticeably beyond a plain notehead.
		const widened = parenInk.w > plainInk.w + 0.4 * e.space(1);
		expect(e.check(widened)).toMatchMeasurements(true);
	});

	it.concurrent('kbd-tie-cross-staff (p. 308): cross-staff ties connect directly between both noteheads', async () => {
		const e = await engrave('keyboard-system', 'kbd-tie-cross-staff');
		const connects = (measure: number, label: string): boolean => {
			const space = e.space(measure);
			const heads = e.headsIn(measure, { part: 0, voice: '2' });
			const start = must(heads[0], `${label} start`).head;
			const stop = must(heads[1], `${label} stop`).head;
			const ties = e.inMeasure('tie', measure);
			if (ties.length !== 1) {
				return false;
			}
			const tie = must(ties[0], `${label} tie`);
			markBox(e, start, `${label} start`);
			markBox(e, stop, `${label} stop`);
			markBox(e, tie.box, `${label} tie`);
			const topHead = start.y < stop.y ? start : stop;
			const bottomHead = start.y < stop.y ? stop : start;
			return (
				tie.box.x >= start.x - 0.5 * space &&
				tie.box.x <= rightEdge(start) + 0.5 * space &&
				rightEdge(tie.box) >= stop.x - 0.5 * space &&
				rightEdge(tie.box) <= rightEdge(stop) + 0.5 * space &&
				tie.box.y <= bottomEdge(topHead) + space &&
				bottomEdge(tie.box) >= bottomHead.y - space
			);
		};
		const downward = connects(2, 'Downward');
		const upward = connects(3, 'Upward');
		expect(e.check([downward, upward])).toMatchMeasurements([true, true]);
	});

	it.concurrent('kbd-fingering-side-default (p. 309): places unplaced upper-stave fingerings above and lower-stave fingerings below', async () => {
		const e = await engrave('keyboard-fingering', 'kbd-fingering-side-default');
		const m1 = e.measureRect(0);
		const space = e.space(0);
		const upperLines = e.lines(0, 0, 1);
		const lowerLines = e.lines(0, 0, 2);
		const upperTop = must(upperLines[0], 'upper stave top');
		const upperBottom = must(upperLines[4], 'upper stave bottom');
		const lowerTop = must(lowerLines[0], 'lower stave top');
		const lowerBottom = must(lowerLines[4], 'lower stave bottom');
		const heads = e
			.of('notehead')
			.filter((t) => centre(t.box) >= m1.x && centre(t.box) <= rightEdge(m1));
		const above = heads.filter((t) => t.box.y < upperTop - space);
		const below = heads.filter((t) => bottomEdge(t.box) > lowerBottom + space);
		for (const t of above) {
			markBox(e, t.box, 'Upper fingering');
		}
		for (const t of below) {
			markBox(e, t.box, 'Lower fingering');
		}
		const middleClear =
			above.every((t) => bottomEdge(t.box) <= upperBottom + 0.5 * space) &&
			below.every((t) => t.box.y >= lowerTop - 0.5 * space);
		expect(
			e.check([above.length === 4, below.length === 4, middleClear]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('kbd-fingering-chord-stack (p. 309): stacks chord fingerings vertically outside the stave', async () => {
		const e = await engrave('keyboard-fingering', 'kbd-fingering-chord-stack');
		const m2 = e.measureRect(1);
		const space = e.space(1);
		const staves = e
			.of('stave')
			.filter((s) => centre(s.box) >= m2.x && centre(s.box) <= rightEdge(m2))
			.sort((a, b) => a.box.y - b.box.y);
		const upperTop = must(staves[0], 'upper stave').box.y;
		const lowerBottom = bottomEdge(must(staves[1], 'lower stave').box);
		const heads = e
			.of('notehead')
			.filter((t) => centre(t.box) >= m2.x && centre(t.box) <= rightEdge(m2));
		const above = heads.filter((t) => t.box.y < upperTop - 2 * space);
		const below = heads.filter(
			(t) => bottomEdge(t.box) > lowerBottom + 2 * space,
		);
		for (const t of [...above, ...below]) {
			markBox(e, t.box, 'Chord fingering stack');
		}
		const aboveTop = Math.min(...above.map((t) => t.box.y));
		const belowBot = Math.max(...below.map((t) => bottomEdge(t.box)));
		const stackedAbove = above.length > 0 && upperTop - aboveTop >= 3 * space;
		const stackedBelow =
			below.length > 0 && belowBot - lowerBottom >= 3 * space;
		expect(e.check([stackedAbove, stackedBelow])).toMatchMeasurements([
			true,
			true,
		]);
	});

	it.concurrent('kbd-fingering-inner-voice (p. 309): places upper-voice fingering above the stave and lower-voice fingering below its notes or stem ends', async () => {
		const e = await engrave('keyboard-fingering', 'kbd-fingering-inner-voice');
		const m3 = e.measureRect(2);
		const space = e.space(2);
		const upperLines = e.lines(2, 0, 1);
		const lowerLines = e.lines(2, 0, 2);
		const upperTop = must(upperLines[0], 'upper stave top');
		const upperBottom = must(upperLines[4], 'upper stave bottom');
		const lowerTop = must(lowerLines[0], 'lower stave top');
		const heads = e
			.of('notehead')
			.filter((t) => centre(t.box) >= m3.x && centre(t.box) <= rightEdge(m3));
		const above = heads.filter(
			(t) =>
				t.box.y < upperTop - 2 * space &&
				bottomEdge(t.box) <= upperBottom + 0.5 * space,
		);
		const below = heads.filter(
			(t) =>
				t.box.y >= upperTop - 0.5 * space &&
				bottomEdge(t.box) > upperBottom + 3 * space &&
				bottomEdge(t.box) < lowerTop,
		);
		for (const t of above) {
			markBox(e, t.box, 'Upper-voice fingering');
		}
		for (const t of below) {
			markBox(e, t.box, 'Lower-voice fingering');
		}
		expect(
			e.check([above.length === 2, below.length === 2]),
		).toMatchMeasurements([true, true]);
	});

	it.concurrent('kbd-fingering-substitution (p. 309): draws finger substitutions joining both numerals clear of the stave', async () => {
		const e = await engrave('keyboard-fingering', 'kbd-fingering-substitution');
		const m4 = e.measureRect(3);
		const space = e.space(3);
		const staves = e
			.of('stave')
			.filter((s) => centre(s.box) >= m4.x && centre(s.box) <= rightEdge(m4))
			.sort((a, b) => a.box.y - b.box.y);
		const upperTop = must(staves[0], 'upper stave').box.y;
		const lowerBottom = bottomEdge(must(staves[1], 'lower stave').box);
		const heads = e
			.of('notehead')
			.filter((t) => centre(t.box) >= m4.x && centre(t.box) <= rightEdge(m4));
		const above = heads.filter(
			(t) => t.box.y < upperTop - space && t.box.w >= 1.4 * space,
		);
		const below = heads.filter(
			(t) => bottomEdge(t.box) > lowerBottom + space && t.box.w >= 1.4 * space,
		);
		for (const t of [...above, ...below]) {
			markBox(e, t.box, 'Substitution');
		}
		expect(e.check([above.length >= 2, below.length >= 1])).toMatchMeasurements(
			[true, true],
		);
	});

	it.concurrent('kbd-three-voices-same-stem-offset (p. 313): displaces the lower same-direction voice to the right with vertical notehead overlap', async () => {
		const e = await engrave(
			'keyboard-three-voices',
			'kbd-three-voices-same-stem-offset',
		);
		const v1 = e.headsIn(0, { part: 0, voice: '1' });
		const v2 = e.headsIn(0, { part: 0, voice: '2' });
		const v3 = e.headsIn(0, { part: 0, voice: '3' });
		const space = e.space(0);
		const ok = [0, 1].map((i) => {
			const upper = must(v1[i], `v1[${i}]`);
			const higher = must(v2[i], `v2[${i}]`);
			const lower = must(v3[i], `v3[${i}]`);
			markBox(e, higher.head, `v2 higher #${i + 1}`);
			markBox(e, lower.head, `v3 lower #${i + 1}`);
			return (
				Math.abs(higher.head.x - upper.head.x) <= 0.1 * space &&
				lower.head.x > higher.head.x + 0.3 * space &&
				lower.head.x < rightEdge(higher.head)
			);
		});
		expect(e.check(ok)).toMatchMeasurements([true, true]);
	});

	it.concurrent('kbd-three-voices-flag-beam-right (p. 313): moves a beamed same-direction voice to the right of the un-beamed voice', async () => {
		const e = await engrave(
			'keyboard-three-voices',
			'kbd-three-voices-flag-beam-right',
		);
		const v2 = e.headsIn(1, { part: 0, voice: '2' });
		const v3 = e.headsIn(1, { part: 0, voice: '3' });
		const space = e.space(1);
		// Beat 1: v2[0] (beamed B4) vs v3[0] (half E4); Beat 3: v2[4] (beamed B4) vs v3[1] (half D4).
		const pairs: [number, number][] = [
			[0, 0],
			[4, 1],
		];
		const ok = pairs.map(([i2, i3], idx) => {
			const beamed = must(v2[i2], `v2[${i2}]`);
			const plain = must(v3[i3], `v3[${i3}]`);
			markBox(e, beamed.head, `v2 beamed #${idx + 1}`);
			markBox(e, plain.head, `v3 plain #${idx + 1}`);
			return beamed.head.x > plain.head.x + 0.3 * space;
		});
		expect(e.check(ok)).toMatchMeasurements([true, true]);
	});
});

describe('Behind Bars keyboard conventions (pp. 314–328)', () => {
	it.concurrent('draws cross-staff beams, angles, subdivisions, articulations and rests', async () => {
		expect(await draw('keyboard-cross-staff-beams')).toMatchScreenshot(
			'engraving_keyboard-cross-staff-beams.png',
		);
	});

	it.concurrent('draws cross-staff beamed and unbeamed tuplets', async () => {
		expect(await draw('keyboard-cross-staff-tuplets')).toMatchScreenshot(
			'engraving_keyboard-cross-staff-tuplets.png',
		);
	});

	it.concurrent('draws cross-staff slurs', async () => {
		expect(await draw('keyboard-cross-staff-slurs')).toMatchScreenshot(
			'engraving_keyboard-cross-staff-slurs.png',
		);
	});

	it.concurrent('draws keyboard dynamics, hairpins and cross-staff glissandos', async () => {
		expect(await draw('keyboard-dynamics-glissando')).toMatchScreenshot(
			'engraving_keyboard-dynamics-glissando.png',
		);
	});

	it.concurrent('kbd-cross-staff-beam-between-staves (pp. 314–315): draws inward stems joined by a common beam between the staves', async () => {
		const e = await engrave(
			'keyboard-cross-staff-beams',
			'kbd-cross-staff-beam-between-staves',
		);
		const upperBottom = must(e.lines(0, 0, 1)[4], 'upper stave bottom');
		const lowerTop = must(e.lines(0, 0, 2)[0], 'lower stave top');
		const beams = e.inMeasure('beam', 0).sort((a, b) => a.box.x - b.box.x);
		for (const b of beams) {
			markBox(e, b.box, 'Cross-staff beam');
		}
		const between =
			beams.length === 2 &&
			beams.every((b) => b.box.y > upperBottom && bottomEdge(b.box) < lowerTop);
		expect(e.check(between)).toMatchMeasurements(true);
	});

	it.concurrent('kbd-cross-staff-beam-angle (p. 315): slopes monotonic cross-staff beams and keeps alternating beams horizontal', async () => {
		const e = await engrave(
			'keyboard-cross-staff-beams',
			'kbd-cross-staff-beam-angle',
		);
		const m2 = e.measureRect(1);
		const beams = e
			.of('beam')
			.filter((b) => centre(b.box) >= m2.x && centre(b.box) <= rightEdge(m2))
			.sort((a, b) => a.box.x - b.box.x);
		expect(beams.length).toBe(2);
		const ascending = must(beams[0], 'ascending beam');
		const alternating = must(beams[1], 'alternating beam');
		markBox(e, ascending.box, 'Ascending beam');
		markBox(e, alternating.box, 'Alternating beam');
		const bandMid = (b: typeof ascending, x: number): number => {
			const band = must(b.bandsAt(Math.round(x))[0], 'beam band');
			return (band[0] + band[1]) / 2;
		};
		const ascLeft = bandMid(ascending, ascending.box.x + 2);
		const ascRight = bandMid(ascending, rightEdge(ascending.box) - 2);
		const altLeft = bandMid(alternating, alternating.box.x + 2);
		const altRight = bandMid(alternating, rightEdge(alternating.box) - 2);
		const slopesUp = ascLeft - ascRight >= 3;
		const staysFlat = Math.abs(altLeft - altRight) <= 1;
		expect(e.check([slopesUp, staysFlat])).toMatchMeasurements([true, true]);
	});

	it.concurrent('kbd-cross-staff-additional-beams (pp. 316–317): places secondary and fractional beams on the stem side of each subdivision', async () => {
		const e = await engrave(
			'keyboard-cross-staff-beams',
			'kbd-cross-staff-additional-beams',
		);
		const m3 = e.measureRect(2);
		const beams = e
			.of('beam')
			.filter((b) => centre(b.box) >= m3.x && centre(b.box) <= rightEdge(m3))
			.sort((a, b) => a.box.x - b.box.x);
		expect(beams.length).toBe(3);
		const beat1 = must(beams[0], 'beat 1 beam');
		const beat2 = must(beams[1], 'beat 2 beam');
		const beat3 = must(beams[2], 'beat 3 beam');
		markBox(e, beat1.box, 'Beat 1 subdivisions');
		markBox(e, beat2.box, 'Beat 2 fractional');
		markBox(e, beat3.box, 'Beat 3 subdivision');
		// Beat 1: lower-stave pair (left) has secondary beam below primary; upper-stave
		// pair (right) has secondary beam above primary; primary stays continuous at middle.
		const b1LeftBands = beat1.bandsAt(Math.round(beat1.box.x + 4));
		const b1MidBands = beat1.bandsAt(Math.round(centre(beat1.box)));
		const b1RightBands = beat1.bandsAt(Math.round(rightEdge(beat1.box) - 4));
		const b1PrimaryMid = must(b1MidBands[0], 'beat 1 primary');
		const b1LeftSplit =
			b1LeftBands.length === 2 &&
			(b1LeftBands[1]?.[0] ?? 0) > b1PrimaryMid[1] - 2;
		const b1RightSplit =
			b1RightBands.length === 2 &&
			(b1RightBands[0]?.[1] ?? Infinity) < b1PrimaryMid[0] + 2;
		// Beat 2: backward 16th hook on lower-stave note sits below primary beam.
		const b2LeftBands = beat2.bandsAt(Math.round(beat2.box.x + 4));
		const b2RightBands = beat2.bandsAt(Math.round(rightEdge(beat2.box) - 4));
		const b2HookBelow =
			b2LeftBands.length === 1 &&
			b2RightBands.length === 2 &&
			(b2RightBands[1]?.[0] ?? 0) > (b2RightBands[0]?.[1] ?? Infinity);
		// Beat 3: upper-stave 16th pair sits above primary beam.
		const b3LeftBands = beat3.bandsAt(Math.round(beat3.box.x + 4));
		const b3RightBands = beat3.bandsAt(Math.round(rightEdge(beat3.box) - 4));
		const b3Above =
			b3LeftBands.length === 1 &&
			b3RightBands.length === 2 &&
			(b3RightBands[0]?.[1] ?? Infinity) < (b3RightBands[1]?.[0] ?? 0);
		expect(
			e.check([b1LeftSplit, b1RightSplit, b2HookBelow, b3Above]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('kbd-cross-staff-articulation (p. 317): places articulations on outer notehead sides clear of the centre beam', async () => {
		const e = await engrave(
			'keyboard-cross-staff-beams',
			'kbd-cross-staff-articulation',
		);
		const m4 = e.measureRect(3);
		const space = e.space(3);
		const upperBottom = must(e.lines(3, 0, 1)[4], 'upper stave bottom');
		const lowerTop = must(e.lines(3, 0, 2)[0], 'lower stave top');
		const lowerBottom = must(e.lines(3, 0, 2)[4], 'lower stave bottom');
		const artics = ['staccato-dot', 'accent', 'tenuto']
			.flatMap((kind) => e.of(kind))
			.filter(
				(a) =>
					centre(a.box) >= m4.x &&
					centre(a.box) <= rightEdge(m4) &&
					a.box.y <= lowerBottom + 4 * space,
			);
		for (const a of artics) {
			markBox(e, a.box, 'Articulation');
		}
		const upperCount = artics.filter(
			(a) => bottomEdge(a.box) <= upperBottom,
		).length;
		const lowerCount = artics.filter((a) => a.box.y >= lowerTop).length;
		const noneBetween = artics.every(
			(a) => bottomEdge(a.box) <= upperBottom || a.box.y >= lowerTop,
		);
		expect(
			e.check([upperCount === 4, lowerCount === 4, noneBetween]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('kbd-cross-staff-beam-rest-clear (p. 319): keeps internal rests clear of cross-staff beams', async () => {
		const e = await engrave(
			'keyboard-cross-staff-beams',
			'kbd-cross-staff-beam-rest-clear',
		);
		const m5 = e.measureRect(4);
		const beams = e
			.of('beam')
			.filter((b) => centre(b.box) >= m5.x && centre(b.box) <= rightEdge(m5));
		const rests = e.restsIn(4);
		for (const r of rests) {
			markBox(e, r.ink ?? r.head, 'Rest');
		}
		for (const b of beams) {
			markBox(e, b.box, 'Beam');
		}
		const clear =
			rests.length >= 2 &&
			beams.length >= 2 &&
			rests.every((r) => {
				const box = r.ink ?? r.head;
				const rx = Math.round(centre(box));
				return beams.every((b) => {
					if (rx < b.box.x || rx > rightEdge(b.box)) {
						return true;
					}
					const bands = b.bandsAt(rx);
					return bands.every(
						([top, bot]) => bottomEdge(box) <= top || box.y >= bot,
					);
				});
			});
		expect(e.check(clear)).toMatchMeasurements(true);
	});

	it.concurrent('kbd-cross-staff-tuplet-beamed (pp. 319–320): places cross-staff beamed triplet numerals above beams above the upper stave', async () => {
		const e = await engrave(
			'keyboard-cross-staff-tuplets',
			'kbd-cross-staff-tuplet-beamed',
		);
		const m1 = e.measureRect(0);
		const space = e.space(0);
		const upperTop = must(e.lines(0, 0, 1)[0], 'upper stave top');
		const beams = e
			.of('beam')
			.filter((b) => centre(b.box) >= m1.x && centre(b.box) <= rightEdge(m1))
			.sort((a, b) => a.box.x - b.box.x);
		const tuplets = e
			.of('tuplet')
			.filter((t) => centre(t.box) >= m1.x && centre(t.box) <= rightEdge(m1))
			.sort((a, b) => a.box.x - b.box.x);
		expect(beams).toHaveLength(2);
		expect(tuplets).toHaveLength(2);
		for (const b of beams) {
			markBox(e, b.box, 'Beam');
		}
		for (const t of tuplets) {
			markBox(e, t.box, 'Tuplet');
		}
		const ok = beams.map((beam, i) => {
			const tuplet = must(tuplets[i], `tuplet ${i + 1}`);
			const tx = Math.round(centre(tuplet.box));
			const beamTop = beam.bandsAt(tx)[0]?.[0] ?? beam.box.y;
			const beamAboveUpper = beam.box.y < upperTop;
			const bareNumeral = tuplet.box.w < 2 * space;
			const centredOverBeam =
				Math.abs(centre(tuplet.box) - centre(beam.box)) <= space;
			const clearAboveBeam =
				bottomEdge(tuplet.box) <= beamTop && bottomEdge(tuplet.box) < upperTop;
			return beamAboveUpper && bareNumeral && centredOverBeam && clearAboveBeam;
		});
		expect(e.check(ok)).toMatchMeasurements([true, true]);
	});

	it.concurrent('kbd-cross-staff-tuplet-unbeamed (p. 320): places a horizontal unbeamed cross-staff tuplet bracket above the upper stave', async () => {
		const e = await engrave(
			'keyboard-cross-staff-tuplets',
			'kbd-cross-staff-tuplet-unbeamed',
		);
		const upperTop = must(e.lines(1, 0, 1)[0], 'upper stave top');
		const space = e.space(1);
		const heads = [...e.headsIn(1)].sort((a, b) => a.head.x - b.head.x);
		const tuplet = must(
			e.inMeasure('tuplet', 1)[0],
			'unbeamed cross-staff tuplet',
		);
		markBox(e, tuplet.box, 'Unbeamed cross-staff tuplet');
		const first = must(heads[0], 'first triplet note');
		const last = must(heads.at(-1), 'last triplet note');
		const aboveUpper = bottomEdge(tuplet.box) <= upperTop + 0.5 * space;
		const spansTriplet =
			tuplet.box.x <= centre(first.head) + space &&
			rightEdge(tuplet.box) >= centre(last.head) - space;
		const horizontal = tuplet.box.h <= 2.5 * space;
		expect(
			e.check({ aboveUpper, spansTriplet, horizontal }),
		).toMatchMeasurements({
			aboveUpper: true,
			spansTriplet: true,
			horizontal: true,
		});
	});

	it.concurrent('kbd-slur-cross-staff (p. 321): connects ascending and descending cross-staff slurs smoothly between their start and end noteheads within the measure', async () => {
		const e = await engrave(
			'keyboard-cross-staff-slurs',
			'kbd-slur-cross-staff',
		);
		const m1 = e.measureRect(0);
		const space = e.space(0);
		const upperBottom = must(e.lines(0, 0, 1)[4], 'upper stave bottom');
		const lowerTop = must(e.lines(0, 0, 2)[0], 'lower stave top');
		const heads = [...e.headsIn(0)].sort((a, b) => a.head.x - b.head.x);
		const slurs = e
			.of('slur')
			.filter((s) => s.box.x < rightEdge(m1))
			.sort((a, b) => a.box.x - b.box.x);
		for (const [i, s] of slurs.entries()) {
			markBox(e, s.box, `Cross-staff slur ${i + 1}`);
		}
		const asc = must(slurs[0], 'ascending cross-staff slur');
		const desc = must(slurs[1], 'descending cross-staff slur');
		const ascStart = must(heads[0], 'G2 start note').head;
		const ascEnd = must(heads[3], 'G4 end note').head;
		const descStart = must(heads[4], 'A4 start note').head;
		const descEnd = must(heads[7], 'B2 end note').head;
		const midGap = (upperBottom + lowerTop) / 2;
		const connects = (
			slur: typeof asc,
			start: typeof ascStart,
			end: typeof ascEnd,
		) =>
			rightEdge(slur.box) <= rightEdge(m1) &&
			Math.abs(slur.box.x - centre(start)) <= 1.5 * space &&
			Math.abs(rightEdge(slur.box) - centre(end)) <= 1.5 * space &&
			slur.box.y < midGap &&
			bottomEdge(slur.box) > lowerTop;
		expect(
			e.check([
				slurs.length === 2,
				connects(asc, ascStart, ascEnd),
				connects(desc, descStart, descEnd),
			]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('kbd-slur-cross-staff-beam (p. 322): places cross-staff beamed slurs on the majority-note side clear of beams', async () => {
		const e = await engrave(
			'keyboard-cross-staff-slurs',
			'kbd-slur-cross-staff-beam',
		);
		const m2 = e.measureRect(1);
		const slurs = e
			.of('slur')
			.filter((s) => centre(s.box) >= m2.x && centre(s.box) <= rightEdge(m2))
			.sort((a, b) => a.box.x - b.box.x);
		const beams = e
			.of('beam')
			.filter((b) => centre(b.box) >= m2.x && centre(b.box) <= rightEdge(m2))
			.sort((a, b) => a.box.x - b.box.x);
		const heads = e
			.headsIn(1, { part: 0, voice: '1' })
			.sort((a, b) => a.head.x - b.head.x);
		const firstSlur = must(slurs[0], 'upper-majority slur');
		const secondSlur = must(slurs[1], 'lower-majority slur');
		const firstBeam = must(beams[0], 'upper-majority beam');
		const secondBeam = must(beams[1], 'lower-majority beam');
		const upperPeak = must(heads[3], 'B4 in upper-majority group');
		const lowerTrough = must(heads[7], 'G2 in lower-majority group');
		markBox(e, firstSlur.box, 'Upper-majority slur');
		markBox(e, secondSlur.box, 'Lower-majority slur');
		markBox(e, firstBeam.box, 'First beam');
		markBox(e, secondBeam.box, 'Second beam');
		const intersects = (
			a: (typeof slurs)[number],
			b: (typeof beams)[number],
		) => {
			const left = Math.ceil(Math.max(a.box.x, b.box.x));
			const right = Math.floor(Math.min(rightEdge(a.box), rightEdge(b.box)));
			for (let x = left; x <= right; x++) {
				for (const [aTop, aBot] of a.bandsAt(x)) {
					for (const [bTop, bBot] of b.bandsAt(x)) {
						if (aTop < bBot && aBot > bTop) {
							return true;
						}
					}
				}
			}
			return false;
		};
		const firstAbove = firstSlur.box.y < upperPeak.head.y;
		const secondBelow =
			bottomEdge(secondSlur.box) > bottomEdge(lowerTrough.head);
		const clearOfBeams =
			!intersects(firstSlur, firstBeam) && !intersects(secondSlur, secondBeam);
		expect(
			e.check([slurs.length === 2, firstAbove, secondBelow, clearOfBeams]),
		).toMatchMeasurements([true, true, true, true]);
	});

	it.concurrent('kbd-dynamics-between-staves (p. 323): centres shared keyboard dynamics between the two staves', async () => {
		const e = await engrave(
			'keyboard-dynamics-glissando',
			'kbd-dynamics-between-staves',
		);
		const m1 = e.measureRect(0);
		const upperBottom = must(e.lines(0, 0, 1)[4], 'upper stave bottom');
		const lowerTop = must(e.lines(0, 0, 2)[0], 'lower stave top');
		const dyns = e
			.of('words')
			.filter((d) => centre(d.box) >= m1.x && centre(d.box) <= rightEdge(m1));
		for (const d of dyns) {
			markBox(e, d.box, 'Dynamic');
		}
		const between =
			dyns.length >= 2 &&
			dyns.every(
				(d) => d.box.y >= upperBottom && bottomEdge(d.box) <= lowerTop,
			);
		expect(e.check(between)).toMatchMeasurements(true);
	});

	it.concurrent('kbd-hairpin-cross-staff-beam (pp. 323–324): keeps hairpins clear of cross-staff beams', async () => {
		const e = await engrave(
			'keyboard-dynamics-glissando',
			'kbd-hairpin-cross-staff-beam',
		);
		const m2 = e.measureRect(1);
		const beams = e
			.of('beam')
			.filter((b) => centre(b.box) >= m2.x && centre(b.box) <= rightEdge(m2));
		const wedges = e
			.of('hairpin')
			.filter((w) => centre(w.box) >= m2.x && centre(w.box) <= rightEdge(m2));
		for (const w of wedges) {
			markBox(e, w.box, 'Hairpin');
		}
		for (const b of beams) {
			markBox(e, b.box, 'Beam');
		}
		const overlaps = (
			a: { x: number; y: number; w: number; h: number },
			b: { x: number; y: number; w: number; h: number },
		) =>
			a.x < rightEdge(b) &&
			rightEdge(a) > b.x &&
			a.y < bottomEdge(b) &&
			bottomEdge(a) > b.y;
		const clear =
			wedges.length >= 1 &&
			beams.length >= 2 &&
			wedges.every((w) => beams.every((b) => !overlaps(w.box, b.box)));
		expect(e.check(clear)).toMatchMeasurements(true);
	});

	it.concurrent('kbd-glissando-cross-staff (p. 326): connects cross-staff glissandos diagonally between start and end noteheads across staves', async () => {
		const e = await engrave(
			'keyboard-dynamics-glissando',
			'kbd-glissando-cross-staff',
		);
		const space = e.space(2);
		const upperBottom = must(e.lines(2, 0, 1)[4], 'upper stave bottom');
		const lowerTop = must(e.lines(2, 0, 2)[0], 'lower stave top');
		const heads = [...e.headsIn(2)].sort((a, b) => a.head.x - b.head.x);
		const lines = [...e.inMeasure('glissando', 2)].sort(
			(a, b) => a.box.x - b.box.x,
		);
		for (const [i, line] of lines.entries()) {
			markBox(e, line.box, `Cross-staff glissando ${i + 1}`);
		}
		const down = must(lines[0], 'downward cross-staff glissando');
		const up = must(lines[1], 'upward cross-staff glissando');
		const e5 = must(heads[0], 'E5 start note');
		const c3 = must(heads[1], 'C3 end note');
		const d3 = must(heads[2], 'D3 start note');
		const f5 = must(heads[3], 'F5 end note');
		const yAt = (line: typeof down, x: number) => {
			const [top, bottom] = line.bandsAt(Math.round(x))[0] ?? [0, 0];
			return (top + bottom) / 2;
		};
		const connects = (
			line: typeof down,
			from: typeof e5,
			to: typeof c3,
			descending: boolean,
		) => {
			const startY = yAt(line, line.box.x + 1);
			const endY = yAt(line, rightEdge(line.box) - 2);
			const crossesStaves = descending
				? startY < upperBottom && endY > lowerTop
				: startY > lowerTop && endY < upperBottom;
			return (
				line.box.x >= rightEdge(from.head) - 0.5 * space &&
				rightEdge(line.box) <= to.head.x + 0.5 * space &&
				Math.abs(startY - from.cy) <= 1.5 * space &&
				Math.abs(endY - to.cy) <= 1.5 * space &&
				crossesStaves
			);
		};
		expect(
			e.check([
				lines.length === 2,
				connects(down, e5, c3, true),
				connects(up, d3, f5, false),
			]),
		).toMatchMeasurements([true, true, true]);
	});
});
