import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DynamicGlyphs } from './dynamic-glyphs';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';

const glyphs = new DynamicGlyphs();

const ATTRS =
	'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';

const NOTE = (step: string) =>
	`<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>`;

const FOUR_QUARTERS = `${NOTE('C')}${NOTE('D')}${NOTE('E')}${NOTE('F')}`;

const scoreXml = (measures: string[]) =>
	`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
${measures.map((body, i) => `<measure number="${i + 1}">${i === 0 ? ATTRS : ''}${body}</measure>`).join('\n')}
</part></score-partwise>`;

async function drawnTexts(xml: string): Promise<string[]> {
	const { stage } = await renderedScore(new MDOMParser().parseFromString(xml));
	const ops: readonly PaintOp[] = stage.engravings.at(-1)?.ops ?? [];
	return ops.flatMap((op) =>
		op.call.kind === 'fillText' ? [op.call.text] : [],
	);
}

describe('dynamics-not-dropped', () => {
	it('prints all four R1_dynamics cases: sub. + p, hairpin to p, sfmp, and ffz', async () => {
		const xml = scoreXml([
			`<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
			`<direction placement="below"><direction-type><words font-style="italic">sub.</words></direction-type></direction><direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
			`<direction placement="below"><direction-type><wedge type="crescendo" number="1"/></direction-type></direction>${NOTE('C')}${NOTE('D')}${NOTE('E')}<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type><direction-type><dynamics><p/></dynamics></direction-type></direction>${NOTE('F')}`,
			`<direction placement="below"><direction-type><dynamics><mp/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
			`<direction placement="below"><direction-type><dynamics><sf/><mp/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
			`<direction placement="below"><direction-type><dynamics><ff/><other-dynamics>z</other-dynamics></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
		]);

		const texts = await drawnTexts(xml);
		expect(texts.filter((t) => t === glyphs.spell('p'))).toHaveLength(3);
		expect(texts).toContain(glyphs.spell('mp'));
		expect(texts).toContain(glyphs.spell('sfmp'));
		expect(texts).toContain(glyphs.spell('ffz'));
		expect(texts).not.toContain(glyphs.spell('sf'));
		expect(texts).not.toContain(glyphs.spell('ff'));
		expect(texts).not.toContain(glyphs.spell('z'));
	});

	it('resets the repeat check after cresc. and dim. words, and across above-stave hairpins and system breaks', async () => {
		const xml = scoreXml([
			`<direction placement="above"><direction-type><dynamics><p/></dynamics></direction-type></direction>${NOTE('C')}${NOTE('D')}<direction placement="above"><direction-type><words font-style="italic">cresc.</words></direction-type></direction>${NOTE('E')}${NOTE('F')}`,
			`<direction placement="above"><direction-type><dynamics><p/></dynamics></direction-type></direction><direction placement="above"><direction-type><wedge type="diminuendo" number="1"/></direction-type></direction>${FOUR_QUARTERS}`,
			`<print new-system="yes"/><direction placement="above"><direction-type><wedge type="stop" number="1"/></direction-type></direction><direction placement="above"><direction-type><dynamics><p/></dynamics></direction-type></direction>${NOTE('C')}${NOTE('D')}<direction placement="below"><direction-type><words font-style="italic">dim.</words></direction-type></direction>${NOTE('E')}${NOTE('F')}`,
			`<direction placement="above"><direction-type><dynamics><p/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
		]);

		const texts = await drawnTexts(xml);
		expect(texts.filter((t) => t === glyphs.spell('p'))).toHaveLength(4);
	});

	it('joins multi-child <dynamics> into one entry in both <direction> and <notations>', () => {
		const xml = scoreXml([
			`<direction placement="below"><direction-type><dynamics><sf/><mp/></dynamics></direction-type></direction>` +
				`<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>` +
				`<notations><dynamics><ff/><other-dynamics>z</other-dynamics></dynamics></notations></note>` +
				`<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>` +
				`<notations><dynamics><p/><other-dynamics>sub.</other-dynamics></dynamics></notations></note>${NOTE('E')}${NOTE('F')}`,
		]);
		const mdoc = new MDOMParser().parseFromString(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const measure = mdoc.score.parts[0]?.measures[0];
		if (!measure) {
			throw new Error('missing measure');
		}
		const dynamics = reader.dynamicsOf(measure);
		expect(dynamics.map((d) => ({ text: d.text, glyph: d.glyph }))).toEqual([
			{ text: 'sfmp', glyph: true },
			{ text: 'ffz', glyph: true },
			{ text: 'psub.', glyph: false },
		]);
	});

	it('still suppresses a plain per-measure repeat of the same sustained dynamic', async () => {
		const xml = scoreXml([
			`<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
			`<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
			`<direction placement="above"><direction-type><words>Allegro</words></direction-type></direction><direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>${FOUR_QUARTERS}`,
		]);

		const texts = await drawnTexts(xml);
		expect(texts.filter((t) => t === glyphs.spell('p'))).toHaveLength(1);
	});
});
