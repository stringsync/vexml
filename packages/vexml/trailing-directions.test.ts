import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DynamicGlyphs } from './dynamic-glyphs';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';

const ATTRS =
	'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';

const NOTE = (step: string, voice = '1') =>
	`<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>4</duration><voice>${voice}</voice><type>quarter</type></note>`;

const FOUR_QUARTERS = `${NOTE('C')}${NOTE('D')}${NOTE('E')}${NOTE('F')}`;

const scoreXml = (measures: string[]) =>
	`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
${measures.map((body, i) => `<measure number="${i + 1}">${i === 0 ? ATTRS : ''}${body}</measure>`).join('\n')}
</part></score-partwise>`;

function requireItem<T>(item: T | undefined, label: string): T {
	if (item === undefined) {
		throw new Error(`missing ${label}`);
	}
	return item;
}

describe('trailing-directions', () => {
	it('marks trailing dynamics, tempos, and navigations as closing the bar in ScoreReader, including before <backup>', () => {
		const xml = scoreXml([
			`<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>` +
				FOUR_QUARTERS +
				`<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>`,
			FOUR_QUARTERS +
				`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>80</per-minute></metronome></direction-type></direction>`,
			FOUR_QUARTERS +
				`<direction placement="above"><direction-type><words>To Coda</words></direction-type><direction-type><coda/></direction-type></direction>`,
			FOUR_QUARTERS +
				`<direction placement="above"><direction-type><segno/></direction-type></direction>` +
				`<direction placement="below"><direction-type><dynamics><ff/></dynamics></direction-type></direction>` +
				`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>120</per-minute></metronome></direction-type></direction>` +
				`<backup><duration>16</duration></backup>${NOTE('G', '2')}${NOTE('G', '2')}${NOTE('G', '2')}${NOTE('G', '2')}`,
			`<direction placement="above"><direction-type><segno/></direction-type></direction>` +
				`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>96</per-minute></metronome></direction-type></direction>` +
				`${NOTE('C')}${NOTE('D')}` +
				`<direction placement="above"><direction-type><coda/></direction-type></direction>` +
				`${NOTE('E')}${NOTE('F')}`,
		]);

		const mdoc = new MDOMParser().parseFromString(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const [m1, m2, m3, m4, m5] = mdoc.score.parts[0]?.measures ?? [];
		if (!m1 || !m2 || !m3 || !m4 || !m5) {
			throw new Error('missing measures');
		}

		const d1 = reader.dynamicsOf(m1);
		expect(d1).toHaveLength(2);
		expect(d1[0]).toMatchObject({ text: 'p', closesBar: false });
		expect(d1[0]?.lead).toBe(m1.notes[0]);
		expect(d1[1]).toMatchObject({ text: 'f', closesBar: true, lead: null });

		const t2 = reader.temposOf(m2);
		expect(t2).toHaveLength(1);
		expect(t2[0]).toMatchObject({ closesBar: true });
		expect(t2[0]?.lead).toBeUndefined();

		const n3 = reader.navigationsOf(m3);
		expect(n3).toHaveLength(1);
		expect(n3[0]).toMatchObject({ kind: 'coda', location: 'right' });

		expect(reader.navigationsOf(m4)[0]).toMatchObject({
			kind: 'segno',
			location: 'right',
		});
		expect(reader.dynamicsOf(m4)[0]).toMatchObject({
			text: 'ff',
			closesBar: true,
			lead: null,
		});
		expect(reader.temposOf(m4)[0]).toMatchObject({ closesBar: true });
		expect(reader.temposOf(m4)[0]?.lead).toBeUndefined();

		expect(reader.navigationsOf(m5)).toMatchObject([
			{ kind: 'segno', location: 'left' },
			{ kind: 'coda', location: 'left' },
		]);
		expect(reader.temposOf(m5)[0]?.closesBar).toBeFalsy();
	});

	it('places trailing dynamic, metronome, To Coda + coda, and segno at the end of each bar', async () => {
		const xml = scoreXml([
			`<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>${FOUR_QUARTERS}<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>`,
			`${FOUR_QUARTERS}<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>80</per-minute></metronome></direction-type></direction>`,
			`${FOUR_QUARTERS}<direction placement="above"><direction-type><words>To Coda</words></direction-type><direction-type><coda/></direction-type><sound tocoda="c"/></direction>`,
			`${FOUR_QUARTERS}<direction placement="above"><direction-type><segno/></direction-type></direction>`,
			FOUR_QUARTERS,
		]);

		const { score } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const markings = score.getElements().markings();
		const staveRect = (index: number) =>
			requireItem(
				markings
					.find((m) => m.getMeasure().getIndex() === index)
					?.getMeasure()
					.getStaves()[0]
					?.getRect(),
				`stave rect ${index}`,
			);

		const m1 = staveRect(0);
		const m2 = staveRect(1);
		const m3 = staveRect(2);
		const m4 = staveRect(3);

		const m1Dynamics = markings.filter(
			(m) => m.getKind() === 'dynamic' && m.getMeasure().getIndex() === 0,
		);
		expect(m1Dynamics).toHaveLength(2);
		const pMark = requireItem(m1Dynamics[0], 'p dynamic');
		const fMark = requireItem(m1Dynamics[1], 'f dynamic');
		expect(pMark.rect.x).toBeLessThan(m1.x + m1.w / 2);
		expect(fMark.rect.x).toBeGreaterThan(m1.x + m1.w / 2);
		expect(Math.abs(fMark.rect.right - m1.right)).toBeLessThan(12);

		const m2Tempo = requireItem(
			markings.find(
				(m) => m.getKind() === 'tempo' && m.getMeasure().getIndex() === 1,
			),
			'bar 2 tempo',
		);
		expect(m2Tempo.rect.x).toBeGreaterThan(m2.x + m2.w / 2);
		expect(Math.abs(m2Tempo.rect.right - m2.right)).toBeLessThan(12);

		const m3Coda = requireItem(
			markings.find(
				(m) => m.getKind() === 'coda' && m.getMeasure().getIndex() === 2,
			),
			'bar 3 coda',
		);
		const m3ToCoda = requireItem(
			markings.find(
				(m) => m.getKind() === 'text' && m.getMeasure().getIndex() === 2,
			),
			'bar 3 To Coda',
		);
		expect(Math.abs(m3Coda.rect.x + m3Coda.rect.w / 2 - m3.right)).toBeLessThan(
			4,
		);
		expect(m3ToCoda.rect.right).toBeLessThan(m3Coda.rect.x);
		expect(Math.abs(m3ToCoda.rect.bottom - m3Coda.rect.bottom)).toBeLessThan(
			10,
		);

		const m4Segno = requireItem(
			markings.find(
				(m) => m.getKind() === 'segno' && m.getMeasure().getIndex() === 3,
			),
			'bar 4 segno',
		);
		expect(
			Math.abs(m4Segno.rect.x + m4Segno.rect.w / 2 - m4.right),
		).toBeLessThan(4);
	});

	it('places trailing marks cleanly on the last bar of a system and keeps bar-opening controls at the start', async () => {
		const xml = scoreXml([
			`<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>` +
				`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>90</per-minute></metronome></direction-type></direction>` +
				`<direction placement="above"><direction-type><segno/></direction-type></direction>` +
				FOUR_QUARTERS,
			FOUR_QUARTERS +
				`<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>` +
				`<direction placement="above"><direction-type><words>To Coda</words></direction-type><direction-type><coda/></direction-type></direction>`,
			`<print new-system="yes"/>` +
				FOUR_QUARTERS +
				`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>110</per-minute></metronome></direction-type></direction>`,
		]);

		const { score } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const markings = score.getElements().markings();
		const staveRect = (index: number) =>
			requireItem(
				markings
					.find((m) => m.getMeasure().getIndex() === index)
					?.getMeasure()
					.getStaves()[0]
					?.getRect(),
				`stave rect ${index}`,
			);

		const m1 = staveRect(0);
		const m2 = staveRect(1);
		const m3 = staveRect(2);

		const m1Dyn = requireItem(
			markings.find(
				(m) => m.getKind() === 'dynamic' && m.getMeasure().getIndex() === 0,
			),
			'bar 1 dynamic',
		);
		const m1Tempo = requireItem(
			markings.find(
				(m) => m.getKind() === 'tempo' && m.getMeasure().getIndex() === 0,
			),
			'bar 1 tempo',
		);
		const m1Segno = requireItem(
			markings.find(
				(m) => m.getKind() === 'segno' && m.getMeasure().getIndex() === 0,
			),
			'bar 1 segno',
		);
		expect(m1Dyn.rect.x).toBeLessThan(m1.x + m1.w / 2);
		expect(m1Tempo.rect.x).toBeLessThan(m1.x + m1.w / 2);
		expect(Math.abs(m1Segno.rect.x + m1Segno.rect.w / 2 - m1.x)).toBeLessThan(
			12,
		);

		const m2Dyn = requireItem(
			markings.find(
				(m) => m.getKind() === 'dynamic' && m.getMeasure().getIndex() === 1,
			),
			'bar 2 dynamic',
		);
		const m2Coda = requireItem(
			markings.find(
				(m) => m.getKind() === 'coda' && m.getMeasure().getIndex() === 1,
			),
			'bar 2 coda',
		);
		const m2ToCoda = requireItem(
			markings.find(
				(m) => m.getKind() === 'text' && m.getMeasure().getIndex() === 1,
			),
			'bar 2 To Coda',
		);
		expect(m2Dyn.rect.x).toBeGreaterThan(m2.x + m2.w / 2);
		expect(m2Coda.rect.x + m2Coda.rect.w / 2).toBeGreaterThan(m2.x + m2.w / 2);
		expect(m2ToCoda.rect.right).toBeLessThan(m2Coda.rect.x);

		const m3Tempo = requireItem(
			markings.find(
				(m) => m.getKind() === 'tempo' && m.getMeasure().getIndex() === 2,
			),
			'bar 3 tempo',
		);
		expect(m3Tempo.rect.x).toBeGreaterThan(m3.x + m3.w / 2);
	});
});
