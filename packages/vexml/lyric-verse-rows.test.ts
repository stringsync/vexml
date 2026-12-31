import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { LYRIC_LINE_HEIGHT } from './constants';
import { renderedScore } from './render-harness';

describe('lyric verse rows', () => {
	it('keeps verse 2 on row 2 and preserves verse 1 extenders across verse 1 gaps (verse_gap)', async () => {
		const { byVerse, horizontalStrokes } = await renderLyrics(VERSE_GAP_XML);
		const y1 = uniqueBaseline(byVerse, '1');
		const y2 = uniqueBaseline(byVerse, '2');
		expect(y2 - y1).toBe(LYRIC_LINE_HEIGHT);
		const extendersOnRow1 = horizontalStrokes.filter(
			(s) => Math.abs(s.y - (Math.round(y1) + 0.5)) <= 1 && s.x2 - s.x1 > 10,
		);
		expect(extendersOnRow1.length).toBeGreaterThanOrEqual(1);
	});

	it('keeps verse 2 hyphens on row 2 and verse 1 extender on row 1 (verse_gap_hyphen)', async () => {
		const { byVerse, hyphens, horizontalStrokes } =
			await renderLyrics(VERSE_GAP_HYPHEN_XML);
		const y1 = uniqueBaseline(byVerse, '1');
		const y2 = uniqueBaseline(byVerse, '2');
		expect(y2 - y1).toBe(LYRIC_LINE_HEIGHT);
		expect(hyphens.length).toBeGreaterThanOrEqual(3);
		expect([...new Set(hyphens.map((h) => h.y))]).toEqual([y2]);
		const extendersOnRow1 = horizontalStrokes.filter(
			(s) => Math.abs(s.y - (Math.round(y1) + 0.5)) <= 1 && s.x2 - s.x1 > 10,
		);
		expect(extendersOnRow1.length).toBeGreaterThanOrEqual(1);
	});

	it('keeps three verses on their own rows when earlier verses drop out (verse_gap_rest)', async () => {
		const { byVerse } = await renderLyrics(VERSE_GAP_REST_XML);
		const y1 = uniqueBaseline(byVerse, '1');
		const y2 = uniqueBaseline(byVerse, '2');
		const y3 = uniqueBaseline(byVerse, '3');
		expect(y2 - y1).toBe(LYRIC_LINE_HEIGHT);
		expect(y3 - y2).toBe(LYRIC_LINE_HEIGHT);
	});

	it('orders numbered verses numerically and named verses in score first-appearance order (verse_alpha)', async () => {
		const { byVerse } = await renderLyrics(VERSE_ALPHA_XML);
		const y1 = uniqueBaseline(byVerse, '1');
		const y2 = uniqueBaseline(byVerse, '2');
		const yChorus = uniqueBaseline(byVerse, 'chorus');
		const yV2 = uniqueBaseline(byVerse, 'part1verse2');
		const yV1 = uniqueBaseline(byVerse, 'part1verse1');
		expect(y2 - y1).toBe(LYRIC_LINE_HEIGHT);
		expect(yChorus - y2).toBe(LYRIC_LINE_HEIGHT);
		expect(yV2 - yChorus).toBe(LYRIC_LINE_HEIGHT);
		expect(yV1 - yV2).toBe(LYRIC_LINE_HEIGHT);
	});

	it('leaves no blank row on a system where an earlier verse is absent', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="1"><syllabic>single</syllabic><text>one</text></lyric></note>
</measure>
<measure number="2"><print new-system="yes"/>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="2"><syllabic>single</syllabic><text>two</text></lyric></note>
</measure>
</part></score-partwise>`;
		const { score, lyrics } = await renderLyrics(xml);
		const measures = score.getElements().measures();
		const m0 = measures[0];
		const m1 = measures[1];
		const l0 = lyrics.find((l) => l.getMeasure().getIndex() === 0);
		const l1 = lyrics.find((l) => l.getMeasure().getIndex() === 1);
		if (!m0 || !m1 || !l0 || !l1) {
			throw new Error('expected two measures with lyrics');
		}
		const offset0 = l0.rect.bottom - m0.rect.bottom;
		const offset1 = l1.rect.bottom - m1.rect.bottom;
		expect(Math.abs(offset1 - offset0)).toBeLessThan(1);
	});

	it('carries hyphens and explicit extenders across a system break when an earlier verse drops out', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>
  <lyric number="1"><syllabic>single</syllabic><text>top</text></lyric>
  <lyric number="2"><syllabic>begin</syllabic><text>Al</text></lyric>
  <lyric number="3"><syllabic>single</syllabic><text>hold</text><extend type="start"/></lyric>
</note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>
  <lyric number="1"><syllabic>single</syllabic><text>end</text></lyric>
</note>
</measure>
<measure number="2"><print new-system="yes"/>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>
  <lyric number="2"><syllabic>end</syllabic><text>le</text></lyric>
  <lyric number="3"><extend type="stop"/></lyric>
</note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>
  <lyric number="2"><syllabic>single</syllabic><text>done</text></lyric>
</note>
</measure>
</part></score-partwise>`;
		const { lyrics, hyphens, horizontalStrokes } = await renderLyrics(xml);
		const sys1Lyrics = lyrics.filter((l) => l.getMeasure().getIndex() === 1);
		const sys1V2 = sys1Lyrics.find(
			(l) => l.getSources()[0]?.getAttribute('number') === '2',
		);
		if (!sys1V2) {
			throw new Error('expected verse 2 lyric on system 2');
		}
		const sys1V2Y = sys1V2.rect.bottom;
		const leadingHyphenOnSys1 = hyphens.find(
			(h) => Math.abs(h.y - sys1V2Y) <= 1 && h.x < sys1V2.rect.x,
		);
		expect(leadingHyphenOnSys1).toBeDefined();
		const sys1V3Y = sys1V2Y + LYRIC_LINE_HEIGHT;
		const resumedExtenderOnSys1 = horizontalStrokes.find(
			(s) =>
				Math.abs(s.y - (Math.round(sys1V3Y) + 0.5)) <= 1 && s.x2 - s.x1 > 5,
		);
		expect(resumedExtenderOnSys1).toBeDefined();
	});

	it('keeps placement="above" verses on their own rows with hyphens and extenders', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type>
  <lyric number="1" placement="above"><syllabic>single</syllabic><text>one</text><extend/></lyric>
  <lyric number="2" placement="above"><syllabic>begin</syllabic><text>Al</text></lyric>
</note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type>
  <lyric number="2" placement="above"><syllabic>middle</syllabic><text>le</text></lyric>
</note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type>
  <lyric number="2" placement="above"><syllabic>middle</syllabic><text>lu</text></lyric>
</note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type>
  <lyric number="1" placement="above"><syllabic>single</syllabic><text>two</text></lyric>
  <lyric number="2" placement="above"><syllabic>end</syllabic><text>ia</text></lyric>
</note>
</measure>
</part></score-partwise>`;
		const { byVerse, hyphens, horizontalStrokes } = await renderLyrics(xml);
		const y1 = uniqueBaseline(byVerse, '1');
		const y2 = uniqueBaseline(byVerse, '2');
		expect(y1 - y2).toBe(LYRIC_LINE_HEIGHT);
		expect(hyphens.length).toBeGreaterThanOrEqual(3);
		expect([...new Set(hyphens.map((h) => h.y))]).toEqual([y2]);
		const extendersOnRow1 = horizontalStrokes.filter(
			(s) => Math.abs(s.y - (Math.round(y1) + 0.5)) <= 1 && s.x2 - s.x1 > 10,
		);
		expect(extendersOnRow1.length).toBeGreaterThanOrEqual(1);
	});

	it('keeps lyrics_two_voices control rows intact across single- and two-verse measures', async () => {
		const { score } = await renderedScore('lyrics_two_voices.musicxml', {
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 1200 },
		});
		const lyrics = score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'lyric');
		const ysIn = (measureIndex: number) =>
			[
				...new Set(
					lyrics
						.filter((l) => l.getMeasure().getIndex() === measureIndex)
						.map((l) => l.rect.bottom),
				),
			].sort((a, b) => a - b);
		const m0 = ysIn(0);
		const m1 = ysIn(1);
		const m2 = ysIn(2);
		const m3 = ysIn(3);
		expect(m0).toHaveLength(2);
		expect(m1).toEqual(m0);
		expect(m2).toHaveLength(3);
		expect(m2.slice(0, 2)).toEqual(m0);
		const [m2Row0, m2Row1, m2Row2] = m2;
		expect(m2Row0).toBeDefined();
		expect((m2Row2 ?? 0) - (m2Row1 ?? 0)).toBe(LYRIC_LINE_HEIGHT);
		expect(m3).toHaveLength(2);
		expect(m3[1]).toBe(m0[0]);
	});
});

const VERSE_GAP_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>begin</syllabic><text>Glo</text></lyric><lyric number="2"><syllabic>single</syllabic><text>Now</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>end</syllabic><text>ria</text><extend/></lyric><lyric number="2"><syllabic>single</syllabic><text>sing</text></lyric></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="2"><syllabic>single</syllabic><text>we</text></lyric></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>sing</text></lyric><lyric number="2"><syllabic>single</syllabic><text>all</text></lyric></note>
</measure>
<measure number="2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="2"><syllabic>single</syllabic><text>on</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="2"><syllabic>single</syllabic><text>ly</text></lyric></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>both</text></lyric><lyric number="2"><syllabic>single</syllabic><text>both</text></lyric></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>end</text></lyric><lyric number="2"><syllabic>single</syllabic><text>end</text></lyric></note>
</measure>
</part></score-partwise>`;

const VERSE_GAP_HYPHEN_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>one</text><extend/></lyric><lyric number="2"><syllabic>begin</syllabic><text>Al</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="2"><syllabic>middle</syllabic><text>le</text></lyric></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="2"><syllabic>middle</syllabic><text>lu</text></lyric></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>two</text></lyric><lyric number="2"><syllabic>end</syllabic><text>ia</text></lyric></note>
</measure>
</part></score-partwise>`;

const VERSE_GAP_REST_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>a</text></lyric><lyric number="2"><syllabic>single</syllabic><text>b</text></lyric><lyric number="3"><syllabic>single</syllabic><text>c</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="3"><syllabic>single</syllabic><text>c only</text></lyric></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>a</text></lyric><lyric number="3"><syllabic>single</syllabic><text>c</text></lyric></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="2"><syllabic>single</syllabic><text>b</text></lyric><lyric number="3"><syllabic>single</syllabic><text>c</text></lyric></note>
</measure>
</part></score-partwise>`;

const VERSE_ALPHA_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="chorus"><syllabic>single</syllabic><text>ch</text></lyric><lyric number="2"><syllabic>single</syllabic><text>two</text></lyric><lyric number="1"><syllabic>single</syllabic><text>one</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="2"><syllabic>single</syllabic><text>two</text></lyric><lyric number="chorus"><syllabic>single</syllabic><text>ch</text></lyric><lyric number="1"><syllabic>single</syllabic><text>one</text></lyric></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>one</text></lyric><lyric number="2"><syllabic>single</syllabic><text>two</text></lyric><lyric number="chorus"><syllabic>single</syllabic><text>ch</text></lyric></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="part1verse2"><syllabic>single</syllabic><text>v2</text></lyric><lyric number="part1verse1"><syllabic>single</syllabic><text>v1</text></lyric></note>
</measure>
</part></score-partwise>`;

async function renderLyrics(xml: string, width = 900) {
	const { score, stage } = await renderedScore(
		new MDOMParser().parseFromString(xml),
		{ layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: width } },
	);
	const lyrics = score
		.getElements()
		.markings()
		.filter((m) => m.getKind() === 'lyric');
	const engraving = stage.engravings.at(-1);
	const ops = engraving?.ops ?? [];
	const ox = engraving?.origin.x ?? 0;
	const oy = engraving?.origin.y ?? 0;
	const hyphens = ops
		.filter((op) => op.call.kind === 'fillText' && op.call.text === '-')
		.map((op) => {
			if (op.call.kind !== 'fillText') {
				return { x: 0, y: 0 };
			}
			const m = op.state.matrix;
			return {
				x: m.a * op.call.x + m.c * op.call.y + m.e + ox,
				y: m.b * op.call.x + m.d * op.call.y + m.f + oy,
			};
		});
	const horizontalStrokes = ops
		.filter(
			(op) =>
				op.call.kind === 'stroke' &&
				op.path &&
				op.path.length === 2 &&
				op.path[0]?.kind === 'moveTo' &&
				op.path[1]?.kind === 'lineTo',
		)
		.flatMap((op) => {
			const p0 = op.path?.[0];
			const p1 = op.path?.[1];
			if (!p0 || !p1) {
				return [];
			}
			const x0 = Number(p0.args[0] ?? 0);
			const y0 = Number(p0.args[1] ?? 0);
			const x1 = Number(p1.args[0] ?? 0);
			const y1 = Number(p1.args[1] ?? 0);
			const ty0 = p0.matrix.b * x0 + p0.matrix.d * y0 + p0.matrix.f + oy;
			const ty1 = p1.matrix.b * x1 + p1.matrix.d * y1 + p1.matrix.f + oy;
			if (Math.abs(ty0 - ty1) > 0.5) {
				return [];
			}
			const tx0 = p0.matrix.a * x0 + p0.matrix.c * y0 + p0.matrix.e + ox;
			const tx1 = p1.matrix.a * x1 + p1.matrix.c * y1 + p1.matrix.e + ox;
			return [{ x1: tx0, x2: tx1, y: ty0 }];
		});
	const byVerse = new Map<string, number[]>();
	for (const m of lyrics) {
		const verse = m.getSources()[0]?.getAttribute('number') ?? '1';
		const ys = byVerse.get(verse) ?? [];
		ys.push(m.rect.bottom);
		byVerse.set(verse, ys);
	}
	return { score, lyrics, byVerse, hyphens, horizontalStrokes };
}

function uniqueBaseline(
	byVerse: ReadonlyMap<string, number[]>,
	verse: string,
): number {
	const ys = byVerse.get(verse);
	expect(ys && ys.length > 0).toBe(true);
	const unique = [...new Set(ys)];
	expect(unique).toHaveLength(1);
	const [baseline] = unique;
	if (baseline === undefined) {
		throw new Error(`expected baseline for verse ${verse}`);
	}
	return baseline;
}
