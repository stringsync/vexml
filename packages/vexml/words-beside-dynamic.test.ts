import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { type Config, DEFAULT_STANDARD_LAYOUT } from './config';
import { DynamicGlyphs } from './dynamic-glyphs';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';

const glyphs = new DynamicGlyphs();

describe('words-beside-dynamic', () => {
	it('joins separate-direction words and dynamics below and above in document order', async () => {
		const xml = scoreXml([
			'<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>' +
				'<direction placement="below"><direction-type><words font-style="italic">sempre</words></direction-type></direction>' +
				NOTE('C') +
				NOTE('D') +
				'<direction placement="above"><direction-type><dynamics><f/></dynamics></direction-type></direction>' +
				'<direction placement="above"><direction-type><words font-style="italic">espr.</words></direction-type></direction>' +
				NOTE('E') +
				NOTE('F'),
		]);

		const texts = await drawnTexts(xml);
		const p = texts.find((t) => t.text === glyphs.spell('p'));
		const sempre = texts.find((t) => t.text === 'sempre');
		const f = texts.find((t) => t.text === glyphs.spell('f'));
		const espr = texts.find((t) => t.text === 'espr.');
		if (!p || !sempre || !f || !espr) {
			throw new Error('expected p, sempre, f, and espr. to be drawn');
		}
		expect(Math.abs(p.y - sempre.y)).toBeLessThan(1);
		expect(p.x).toBeLessThan(sempre.x);
		expect(Math.abs(f.y - espr.y)).toBeLessThan(1);
		expect(f.x).toBeLessThan(espr.x);
	});

	it('preserves document order when separate-direction words precede a dynamic', async () => {
		const xml = scoreXml([
			'<direction placement="below"><direction-type><words font-style="italic">più</words></direction-type></direction>' +
				'<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>' +
				NOTE('C') +
				NOTE('D') +
				NOTE('E') +
				NOTE('F'),
		]);

		const texts = await drawnTexts(xml);
		const piu = texts.find((t) => t.text === 'più');
		const f = texts.find((t) => t.text === glyphs.spell('f'));
		if (!piu || !f) {
			throw new Error('expected più and f to be drawn');
		}
		expect(Math.abs(piu.y - f.y)).toBeLessThan(1);
		expect(piu.x).toBeLessThan(f.x);
	});

	it('prints separate-direction sub. to the right of p on one baseline even ahead of beat-3 compound dynamics', async () => {
		const xml = scoreXml([
			'<direction placement="below"><direction-type><words font-style="italic">sub.</words></direction-type></direction>' +
				'<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>' +
				NOTE('C') +
				NOTE('D') +
				'<direction placement="below"><direction-type><words font-style="italic">leggero e</words></direction-type><direction-type><dynamics><pp/></dynamics></direction-type></direction>' +
				NOTE('E', 4) +
				NOTE('F', 4),
		]);

		const texts = await drawnTexts(xml);
		const p = texts.find((t) => t.text === glyphs.spell('p'));
		const sub = texts.find((t) => t.text === 'sub.');
		const leggero = texts.find((t) => t.text === 'leggero e');
		if (!p || !sub || !leggero) {
			throw new Error('expected p, sub., and leggero e to be drawn');
		}
		expect(Math.abs(p.y - sub.y)).toBeLessThan(1);
		expect(p.x).toBeLessThan(sub.x);
		expect(leggero.y).toBeGreaterThanOrEqual(p.y);
	});

	it('keeps controls separate: opposite side, different beat, different staff, tempo, directive, roman, character cue, and hairpin start', () => {
		const reader = new ScoreReader(glyphs);
		const singleStaff = scoreXml([
			'<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>' +
				'<direction placement="above"><direction-type><words>opposite</words></direction-type></direction>' +
				NOTE('C') +
				'<direction placement="below"><direction-type><words>later</words></direction-type></direction>' +
				NOTE('D') +
				'<direction placement="above"><direction-type><dynamics><f/></dynamics></direction-type></direction>' +
				'<direction placement="above"><direction-type><words>Allegro</words></direction-type><sound tempo="120"/></direction>' +
				NOTE('E') +
				'<direction placement="above"><direction-type><dynamics><mf/></dynamics></direction-type></direction>' +
				'<direction placement="above" directive="yes"><direction-type><words>Maestoso</words></direction-type></direction>' +
				NOTE('F'),
		]);
		const m1 = new MDOMParser().parseFromString(singleStaff).score.parts[0]
			?.measures[0];
		if (!m1) {
			throw new Error('missing measure');
		}
		const words1 = reader.wordsOf(m1);
		expect(words1.map((w) => [w.text, w.dynamicDirection])).toEqual([
			['opposite', undefined],
			['later', undefined],
			['Allegro', undefined],
			['Maestoso', undefined],
		]);

		const grandStaff = scoreXml(
			[
				'<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type><staff>1</staff></direction>' +
					'<direction placement="below"><direction-type><words>other-staff</words></direction-type><staff>2</staff></direction>' +
					NOTE('C', 5, 1) +
					NOTE('D', 5, 1) +
					NOTE('E', 5, 1) +
					NOTE('F', 5, 1) +
					'<backup><duration>16</duration></backup>' +
					NOTE('C', 3, 2) +
					NOTE('D', 3, 2) +
					NOTE('E', 3, 2) +
					NOTE('F', 3, 2),
			],
			GRAND_ATTRS,
		);
		const m2 = new MDOMParser().parseFromString(grandStaff).score.parts[0]
			?.measures[0];
		if (!m2) {
			throw new Error('missing grand-staff measure');
		}
		const words2 = reader.wordsOf(m2);
		expect(words2.map((w) => [w.text, w.dynamicDirection])).toEqual([
			['other-staff', undefined],
		]);

		const extraControls = scoreXml([
			'<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>' +
				'<direction placement="below"><direction-type><words>pizz.</words></direction-type></direction>' +
				NOTE('C') +
				'<direction placement="above"><direction-type><dynamics><mf/></dynamics></direction-type></direction>' +
				'<direction placement="above"><direction-type><words font-weight="bold">Moderato</words></direction-type></direction>' +
				NOTE('D') +
				'<direction placement="above"><direction-type><words font-style="italic">ANN (to Jack)</words></direction-type></direction>' +
				'<direction placement="above"><direction-type><dynamics><pp/></dynamics></direction-type></direction>' +
				NOTE('E') +
				'<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>' +
				'<direction placement="below"><direction-type><words font-style="italic">espress.</words></direction-type></direction>' +
				'<direction placement="below"><direction-type><wedge type="crescendo"/></direction-type></direction>' +
				NOTE('F'),
		]);
		const m3 = new MDOMParser().parseFromString(extraControls).score.parts[0]
			?.measures[0];
		if (!m3) {
			throw new Error('missing extra-controls measure');
		}
		const words3 = reader.wordsOf(m3);
		expect(words3.map((w) => [w.text, w.dynamicDirection])).toEqual([
			['pizz.', undefined],
			['Moderato', undefined],
			['ANN (to Jack)', undefined],
			['espress.', undefined],
		]);
	});

	it('keeps explicitly positioned words independent when documentLayout follows the document', async () => {
		const xml = scoreXml([
			'<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>' +
				'<direction placement="below"><direction-type><words default-y="-120" font-style="italic">sempre</words></direction-type></direction>' +
				NOTE('C') +
				NOTE('D') +
				NOTE('E') +
				NOTE('F'),
		]);

		const texts = await drawnTexts(xml, {
			layout: { ...DEFAULT_STANDARD_LAYOUT, documentLayout: 'follow' },
		});
		const p = texts.find((t) => t.text === glyphs.spell('p'));
		const sempre = texts.find((t) => t.text === 'sempre');
		if (!p || !sempre) {
			throw new Error('expected p and sempre to be drawn');
		}
		expect(Math.abs(p.y - sempre.y)).toBeGreaterThan(5);
	});
});

const ATTRS =
	'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';

const GRAND_ATTRS =
	'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';

const NOTE = (step: string, octave = 5, staff?: number) =>
	`<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><voice>${staff ?? 1}</voice><type>quarter</type>${staff ? `<staff>${staff}</staff>` : ''}</note>`;

const scoreXml = (measures: string[], attrs = ATTRS) =>
	`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
${measures.map((body, i) => `<measure number="${i + 1}">${i === 0 ? attrs : ''}${body}</measure>`).join('\n')}
</part></score-partwise>`;

interface DrawnText {
	text: string;
	x: number;
	y: number;
}

async function drawnTexts(
	xml: string,
	config?: Partial<Config>,
): Promise<DrawnText[]> {
	const { stage } = await renderedScore(
		new MDOMParser().parseFromString(xml),
		config,
	);
	const ops: readonly PaintOp[] = stage.engravings.at(-1)?.ops ?? [];
	return ops.flatMap((op) =>
		op.call.kind === 'fillText'
			? [{ text: op.call.text, x: op.call.x, y: op.call.y }]
			: [],
	);
}
