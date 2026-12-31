import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { LYRIC_LINE_HEIGHT } from './constants';
import { renderedScore } from './render-harness';

describe('cross-voice lyric rows and hyphens', () => {
	it('shares one baseline and joins hyphens across non-overlapping voices (lyric_cross_voice_hyphen)', async () => {
		const { byText, hyphens } = await renderLyrics(CROSS_VOICE_HYPHEN_XML);
		const the = byText.get('The');
		const ri = byText.get('ri');
		const sing = byText.get('sing');
		const glo = byText.get('glo');
		const ry = byText.get('ry');
		if (!the || !ri || !sing || !glo || !ry) {
			throw new Error('expected all five syllables');
		}
		const baselines = new Set([
			the.rect.bottom,
			ri.rect.bottom,
			sing.rect.bottom,
			glo.rect.bottom,
			ry.rect.bottom,
		]);
		expect(baselines.size).toBe(1);
		const y = the.rect.bottom;
		const riSingHyphens = hyphens.filter(
			(h) => Math.abs(h.y - y) <= 1 && h.x > ri.rect.right && h.x < sing.rect.x,
		);
		expect(riSingHyphens.length).toBeGreaterThanOrEqual(1);
		const midRiSing = (ri.rect.right + sing.rect.x) / 2;
		const centeredRiSing = riSingHyphens.some(
			(h) => Math.abs(h.x - midRiSing) < (sing.rect.x - ri.rect.right) * 0.35,
		);
		expect(centeredRiSing).toBe(true);
		const gloRyHyphens = hyphens.filter(
			(h) => Math.abs(h.y - y) <= 1 && h.x > glo.rect.right && h.x < ry.rect.x,
		);
		expect(gloRyHyphens.length).toBeGreaterThanOrEqual(1);
	});

	it('shares one baseline and joins hyphens across non-overlapping voices with placement="above"', async () => {
		const { score, byText, hyphens } = await renderLyrics(
			CROSS_VOICE_ABOVE_XML,
		);
		const the = byText.get('The');
		const ri = byText.get('ri');
		const sing = byText.get('sing');
		const sun = byText.get('sun');
		if (!the || !ri || !sing || !sun) {
			throw new Error('expected all four above syllables');
		}
		const m0 = score.getElements().measures()[0];
		expect(m0).toBeDefined();
		expect(the.rect.bottom).toBeLessThan(m0?.rect.top ?? 0);
		expect(
			new Set([
				the.rect.bottom,
				ri.rect.bottom,
				sing.rect.bottom,
				sun.rect.bottom,
			]).size,
		).toBe(1);
		const y = the.rect.bottom;
		const riSingHyphens = hyphens.filter(
			(h) => Math.abs(h.y - y) <= 1 && h.x > ri.rect.right && h.x < sing.rect.x,
		);
		expect(riSingHyphens.length).toBeGreaterThanOrEqual(1);
	});

	it('continues cross-voice hyphens across a system break', async () => {
		const { byText, hyphens } = await renderLyrics(
			CROSS_VOICE_SYSTEM_BREAK_XML,
		);
		const the = byText.get('The');
		const ri = byText.get('ri');
		const sing = byText.get('sing');
		if (!the || !ri || !sing) {
			throw new Error('expected syllables across both systems');
		}
		expect(ri.rect.bottom).toBe(the.rect.bottom);
		const trailingSys0 = hyphens.find(
			(h) => Math.abs(h.y - ri.rect.bottom) <= 1 && h.x > ri.rect.right,
		);
		expect(trailingSys0).toBeDefined();
		const leadingSys1 = hyphens.find(
			(h) => Math.abs(h.y - sing.rect.bottom) <= 1 && h.x < sing.rect.x,
		);
		expect(leadingSys1).toBeDefined();
	});

	it('keeps simultaneous two-voice lyrics stacked on separate rows with isolated hyphens', async () => {
		const { score, stage } = await renderedScore('lyrics_two_voices.musicxml', {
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
		expect((m0[1] ?? 0) - (m0[0] ?? 0)).toBe(LYRIC_LINE_HEIGHT);
		expect(m1).toEqual(m0);
		expect(m2).toHaveLength(3);
		expect(m2.slice(0, 2)).toEqual(m0);
		expect((m2[2] ?? 0) - (m2[1] ?? 0)).toBe(LYRIC_LINE_HEIGHT);
		expect(m3).toHaveLength(2);
		expect(m3[1]).toBe(m0[0]);

		const slow = lyrics.find(
			(l) => l.getSources()[0]?.child('text')?.text === 'slow',
		);
		const ly = lyrics.find(
			(l) => l.getSources()[0]?.child('text')?.text === 'ly',
		);
		expect(slow).toBeDefined();
		expect(ly).toBeDefined();
		const hyphens = extractHyphens(stage);
		const slowLyHyphens = hyphens.filter(
			(h) =>
				Math.abs(h.y - (slow?.rect.bottom ?? 0)) <= 1 &&
				h.x > (slow?.rect.right ?? 0) &&
				h.x < (ly?.rect.x ?? 0),
		);
		expect(slowLyHyphens.length).toBeGreaterThanOrEqual(1);
	});

	it('keeps lyrics and lyrics_melisma single-voice controls intact', async () => {
		const single = await renderedScore('lyrics.musicxml', {
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 1200 },
		});
		const singleLyrics = single.score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'lyric');
		expect(singleLyrics.length).toBeGreaterThan(0);

		const melisma = await renderedScore('lyrics_melisma.musicxml', {
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 1200 },
		});
		const melismaLyrics = melisma.score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'lyric');
		expect(melismaLyrics.length).toBeGreaterThan(0);
		const melismaHyphens = extractHyphens(melisma.stage);
		expect(melismaHyphens.length).toBeGreaterThan(0);
	});
});

const CROSS_VOICE_HYPHEN_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>single</syllabic><text>The</text></lyric></note>
<backup><duration>16</duration></backup>
<note><rest/><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><lyric number="1"><syllabic>begin</syllabic><text>ri</text></lyric></note>
</measure>
<measure number="2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>end</syllabic><text>sing</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>begin</syllabic><text>glo</text></lyric></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>end</syllabic><text>ry</text></lyric></note>
<backup><duration>16</duration></backup>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type><stem>down</stem><staff>1</staff></note>
</measure>
</part></score-partwise>`;

const CROSS_VOICE_ABOVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><stem>up</stem><staff>1</staff><lyric number="1" placement="above"><syllabic>single</syllabic><text>The</text></lyric></note>
<backup><duration>16</duration></backup>
<note><rest/><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><lyric number="1" placement="above"><syllabic>begin</syllabic><text>ri</text></lyric></note>
</measure>
<measure number="2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><lyric number="1" placement="above"><syllabic>end</syllabic><text>sing</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><lyric number="1" placement="above"><syllabic>single</syllabic><text>sun</text></lyric></note>
<backup><duration>16</duration></backup>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type><stem>down</stem><staff>1</staff></note>
</measure>
</part></score-partwise>`;

const CROSS_VOICE_SYSTEM_BREAK_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>single</syllabic><text>The</text></lyric></note>
<backup><duration>16</duration></backup>
<note><rest/><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><lyric number="1"><syllabic>begin</syllabic><text>ri</text></lyric></note>
</measure>
<measure number="2"><print new-system="yes"/>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>end</syllabic><text>sing</text></lyric></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>begin</syllabic><text>glo</text></lyric></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff><lyric number="1"><syllabic>end</syllabic><text>ry</text></lyric></note>
<backup><duration>16</duration></backup>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type><stem>down</stem><staff>1</staff></note>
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
	const byText = new Map<string, (typeof lyrics)[number]>();
	for (const lyric of lyrics) {
		const text = lyric.getSources()[0]?.child('text')?.text;
		if (text) {
			byText.set(text, lyric);
		}
	}
	return { score, lyrics, byText, hyphens: extractHyphens(stage) };
}

function extractHyphens(
	stage: Awaited<ReturnType<typeof renderedScore>>['stage'],
) {
	const engraving = stage.engravings.at(-1);
	const ops = engraving?.ops ?? [];
	const ox = engraving?.origin.x ?? 0;
	const oy = engraving?.origin.y ?? 0;
	return ops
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
}
