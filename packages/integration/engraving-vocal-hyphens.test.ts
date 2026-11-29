import { describe, expect, it } from 'bun:test';
import { draw, engrave, must } from './engraving-render';
import { markBox } from './engraving-spacing-measures';

// Behind Bars, pp. 448–449: vocal hyphens centred at mid-height (never extenders between
// syllables), regular hyphen spacing across wide melismas, and system-break hyphens.

describe('Behind Bars vocal hyphens (pp. 448–449)', () => {
	it.concurrent('draws vocal-hyphens', async () => {
		expect(await draw('vocal-hyphens')).toMatchScreenshot(
			'engraving_vocal-hyphens.png',
		);
	});

	it.concurrent('vocal-hyphen-mid-height-not-extender (p. 448): centres hyphens at mid-height between syllables rather than using baseline extenders', async () => {
		const e = await engrave(
			'vocal-hyphens',
			'vocal-hyphen-mid-height-not-extender',
		);
		const bottomLine = must(e.lines(0).at(-1), 'bottom stave line');
		const space = e.space(0);
		const marks = e
			.inMeasure('lyric', 0)
			.filter((l) => l.box.y > bottomLine && l.box.y < bottomLine + space * 6.5)
			.sort((a, b) => a.box.x - b.box.x);
		const syllables = marks.filter((m) => m.box.h > space * 0.4);
		const hyphens = marks.filter((m) => m.box.h <= space * 0.4);
		expect(syllables.length).toBe(4);
		for (const h of hyphens) {
			markBox(e, h.box, 'Centred hyphen');
		}
		const val = must(syllables[0], 'val');
		const ley = must(syllables[1], 'ley');
		const gleam = must(syllables[2], 'gleam');
		const ing = must(syllables[3], 'ing');
		const valLeyHyphens = hyphens.filter(
			(h) => h.box.x > val.box.x + val.box.w && h.box.x < ley.box.x,
		);
		const gleamIngHyphens = hyphens.filter(
			(h) => h.box.x > gleam.box.x + gleam.box.w && h.box.x < ing.box.x,
		);
		expect(valLeyHyphens.length).toBeGreaterThanOrEqual(1);
		expect(gleamIngHyphens.length).toBe(1);
		const valLeyMeanMid =
			valLeyHyphens.reduce((sum, h) => sum + h.box.x + h.box.w / 2, 0) /
			valLeyHyphens.length;
		const gap1Mid = (val.box.x + val.box.w + ley.box.x) / 2;
		const h2 = must(gleamIngHyphens[0], 'hyphen between gleam and ing');
		const h2Mid = h2.box.x + h2.box.w / 2;
		const gap2Mid = (gleam.box.x + gleam.box.w + ing.box.x) / 2;
		const centredHorizontally =
			Math.abs(valLeyMeanMid - gap1Mid) <= space * 0.8 &&
			Math.abs(h2Mid - gap2Mid) <= space * 0.6;
		// Short hyphen (not a long extender) positioned at mid-height of the syllables (above baseline).
		const shortNotExtender = hyphens.every((h) => h.box.w < space);
		const midHeight = hyphens.every(
			(h) => h.box.y > val.box.y && h.box.y + h.box.h < val.box.y + val.box.h,
		);
		expect(
			e.check([centredHorizontally, shortNotExtender, midHeight]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('vocal-hyphen-regular-intervals (pp. 448-449): spaces hyphens regularly across a wide melisma without placing any directly beneath a notehead', async () => {
		const e = await engrave('vocal-hyphens', 'vocal-hyphen-regular-intervals');
		const bandOf = (m: number) => {
			const bottom = must(e.lines(m).at(-1), `bottom line m${m}`);
			const sp = e.space(m);
			return e
				.inMeasure('lyric', m)
				.filter((l) => l.box.y > bottom && l.box.y < bottom + sp * 6.5)
				.sort((a, b) => a.box.x - b.box.x);
		};
		const space = e.space(1);
		const m2 = bandOf(1);
		const m3 = bandOf(2);
		const m2Hyphens = m2.filter((l) => l.box.h <= space * 0.4);
		const m3Hyphens = m3.filter((l) => l.box.h <= space * 0.4);
		const re = must(
			m2.find((l) => l.box.h > space * 0.4),
			'Re in m2',
		);
		const joice = must(
			m3.find((l) => l.box.h > space * 0.4),
			'joice in m3',
		);
		const allHyphens = [...m2Hyphens, ...m3Hyphens].sort(
			(a, b) => a.box.x - b.box.x,
		);
		for (const h of allHyphens) {
			markBox(e, h.box, 'Melisma hyphen');
		}
		const multipleInBothMeasures =
			m2Hyphens.length >= 2 && m3Hyphens.length >= 2;
		const anchors = [
			re.box.x + re.box.w,
			...allHyphens.map((h) => h.box.x + h.box.w / 2),
			joice.box.x,
		];
		const steps = anchors.slice(1).map((x, i) => x - (anchors[i] ?? 0));
		const minStep = Math.min(...steps);
		const maxStep = Math.max(...steps);
		const evenlySpaced = minStep > 0 && maxStep / minStep <= 1.5;
		const interveningHeads = [
			...e.headsIn(1).slice(1),
			...e.headsIn(2).slice(0, -1),
		];
		const avoidsNoteheads = allHyphens.every((h) =>
			interveningHeads.every(
				(nh) =>
					h.box.x + h.box.w <= nh.head.x || h.box.x >= nh.head.x + nh.head.w,
			),
		);
		expect(
			e.check([multipleInBothMeasures, evenlySpaced, avoidsNoteheads]),
		).toMatchMeasurements([true, true, true]);
	});

	it.concurrent('vocal-hyphen-system-break (p. 448): adds end-of-system and start-of-new-system hyphens across a system break and cautionary signatures', async () => {
		const e = await engrave('vocal-hyphens', 'vocal-hyphen-system-break');
		const bandOf = (m: number) => {
			const bottom = must(e.lines(m).at(-1), `bottom line m${m}`);
			const sp = e.space(m);
			return e
				.inMeasure('lyric', m)
				.filter((l) => l.box.y > bottom && l.box.y < bottom + sp * 6.5)
				.sort((a, b) => a.box.x - b.box.x);
		};
		const space = e.space(3);
		const m4 = bandOf(3);
		const m4Hyphens = m4.filter((l) => l.box.h <= space * 0.4);
		const m4Syllables = m4.filter((l) => l.box.h > space * 0.4);
		const m5 = bandOf(4);
		const m5Hyphens = m5.filter((l) => l.box.h <= space * 0.4);
		const m5Syllables = m5.filter((l) => l.box.h > space * 0.4);
		const m7 = bandOf(6);
		const m7Hyphens = m7.filter((l) => l.box.h <= space * 0.4);
		const m7Syllables = m7.filter((l) => l.box.h > space * 0.4);
		for (const h of [...m4Hyphens, ...m5Hyphens, ...m7Hyphens]) {
			markBox(e, h.box, 'Break hyphen');
		}
		const di = must(m4Syllables.at(-1), 'di in m4');
		const trailingM4 = must(m4Hyphens.at(-1), 'trailing hyphen in m4');
		const ant = must(m5Syllables[0], 'ant in m5');
		const leadingM5 = must(m5Hyphens[0], 'leading hyphen in m5');
		const ing = must(m7Syllables[0], 'ing in m7');
		const leadingM7 = must(m7Hyphens[0], 'leading hyphen in m7');
		const hasTrailingBeforeSignatures = trailingM4.box.x > di.box.x + di.box.w;
		const hasLeadingM5 = leadingM5.box.x + leadingM5.box.w < ant.box.x;
		const hasLeadingM7 = leadingM7.box.x + leadingM7.box.w < ing.box.x;
		expect(
			e.check([hasTrailingBeforeSignatures, hasLeadingM5, hasLeadingM7]),
		).toMatchMeasurements([true, true, true]);
	});
});
