import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { VexFlow } from 'vexflow/core';
import { renderedScore } from './render-harness';

describe('two-voice rests', () => {
	describe('unequal dots', () => {
		it('prints both rests when durations match with different dots (dotted first)', async () => {
			await assertUnequalDots(false);
		});

		it('prints both rests when durations match with different dots (plain first)', async () => {
			await assertUnequalDots(true);
		});
	});

	describe('merged rest fermatas', () => {
		it('prints one upright fermata without blank space above the system (v1 first)', async () => {
			await assertMergedRestFermatas(false);
		});

		it('prints one upright fermata without blank space above the system (v2 first)', async () => {
			await assertMergedRestFermatas(true);
		});
	});

	describe('cross-staff rests', () => {
		it('keeps rests on their own staff beside a cross-staff voice (v5 first)', async () => {
			await assertCrossStaffRests(false);
		});

		it('keeps rests on their own staff beside a cross-staff voice (v1 first)', async () => {
			await assertCrossStaffRests(true);
		});
	});

	describe('hidden voice rests and words', () => {
		it('ignores an all-hidden second voice for rest height and below-staff words (visible first)', async () => {
			await assertHiddenVoice(false);
		});

		it('ignores an all-hidden second voice for rest height and below-staff words (hidden first)', async () => {
			await assertHiddenVoice(true);
		});
	});

	describe('controls', () => {
		it('still splits rests around the middle line for two visible voices', async () => {
			const doc = new MDOMParser().parseFromString(
				scoreXml(
					'<measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key>' +
						'<time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>' +
						'<note><rest/><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>' +
						'<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>' +
						'<backup><duration>32</duration></backup>' +
						'<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff></note>' +
						'<note><rest/><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff></note>' +
						'</measure>',
				),
			);
			const { stage } = await renderedScore(doc);
			const ops = stage.engravings.at(-1)?.ops ?? [];
			const rests = glyphs(ops, REST_HALF);
			expect(rests).toHaveLength(2);
			const [r0, r1] = rests;
			if (!r0 || !r1) {
				throw new Error('expected two half rests');
			}
			expect(r0.y).toBeLessThan(r1.y - 10);
		});

		it('keeps explicit display-step rests where the score puts them', async () => {
			const doc = new MDOMParser().parseFromString(
				scoreXml(
					'<measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key>' +
						'<time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>' +
						'<note><rest><display-step>G</display-step><display-octave>5</display-octave></rest><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>' +
						'<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>' +
						'<backup><duration>32</duration></backup>' +
						'<note><rest><display-step>D</display-step><display-octave>4</display-octave></rest><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff></note>' +
						'<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff></note>' +
						'</measure>',
				),
			);
			const { stage } = await renderedScore(doc);
			const ops = stage.engravings.at(-1)?.ops ?? [];
			const rests = glyphs(ops, REST_HALF);
			expect(rests).toHaveLength(2);
			const [r0, r1] = rests;
			if (!r0 || !r1) {
				throw new Error('expected two half rests');
			}
			expect(Math.abs(r0.y - r1.y)).toBeGreaterThan(40);
		});
	});
});

const REST_WHOLE = new Set([
	VexFlow.Glyphs.restWhole,
	VexFlow.Glyphs.restWholeLegerLine,
]);
const REST_HALF = new Set([
	VexFlow.Glyphs.restHalf,
	VexFlow.Glyphs.restHalfLegerLine,
]);
const REST_QUARTER = new Set([VexFlow.Glyphs.restQuarter]);
const FERMATA_ABOVE = new Set([VexFlow.Glyphs.fermataAbove]);
const FERMATA_BELOW = new Set([VexFlow.Glyphs.fermataBelow]);
const F_CLEF = VexFlow.Glyphs.fClef;

type DrawOp = NonNullable<
	Awaited<ReturnType<typeof renderedScore>>['stage']['engravings'][number]
>['ops'][number];

function scoreXml(measures: string): string {
	return (
		'<?xml version="1.0" encoding="UTF-8"?>' +
		'<score-partwise version="4.0">' +
		'<part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list>' +
		`<part id="P1">${measures}</part>` +
		'</score-partwise>'
	);
}

function glyphs(
	ops: readonly DrawOp[],
	match: ReadonlySet<string> | string,
): Array<{ x: number; y: number }> {
	const out: Array<{ x: number; y: number }> = [];
	for (const op of ops) {
		if (
			op.call.kind === 'fillText' &&
			(typeof match === 'string'
				? op.call.text === match
				: match.has(op.call.text))
		) {
			out.push({ x: op.call.x, y: op.call.y });
		}
	}
	return out;
}

async function assertUnequalDots(reversed: boolean): Promise<void> {
	const hDotted =
		'<note><rest/><duration>24</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>' +
		'<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note>';
	const hPlain =
		'<note><rest/><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff></note>' +
		'<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff></note>';
	const qDotted =
		'<note><rest/><duration>12</duration><voice>1</voice><type>quarter</type><dot/><staff>1</staff></note>' +
		'<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><stem>up</stem><staff>1</staff></note>' +
		'<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>';
	const qPlain =
		'<note><rest/><duration>8</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>' +
		'<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>quarter</type><stem>down</stem><staff>1</staff></note>' +
		'<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff></note>';
	const m1 = reversed
		? `${hPlain}<backup><duration>32</duration></backup>${hDotted}`
		: `${hDotted}<backup><duration>32</duration></backup>${hPlain}`;
	const m2 = reversed
		? `${qPlain}<backup><duration>32</duration></backup>${qDotted}`
		: `${qDotted}<backup><duration>32</duration></backup>${qPlain}`;
	const m3 =
		'<note><rest/><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>' +
		'<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>' +
		'<backup><duration>32</duration></backup>' +
		'<note><rest/><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff></note>' +
		'<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff></note>';

	const doc = new MDOMParser().parseFromString(
		scoreXml(
			'<measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key>' +
				'<time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>' +
				`${m1}</measure><measure number="2">${m2}</measure><measure number="3">${m3}</measure>`,
		),
	);
	const { stage } = await renderedScore(doc);
	const ops = stage.engravings.at(-1)?.ops ?? [];

	const halfRests = glyphs(ops, REST_HALF);
	const quarterRests = glyphs(ops, REST_QUARTER);
	expect(halfRests).toHaveLength(3);
	expect(quarterRests).toHaveLength(2);
	const [h0, h1] = halfRests;
	const [q0, q1] = quarterRests;
	if (!h0 || !h1 || !q0 || !q1) {
		throw new Error('expected two half rests and two quarter rests');
	}
	expect(Math.abs(h0.x - h1.x)).toBeLessThan(2);
	expect(Math.abs(h0.y - h1.y)).toBeGreaterThan(8);
	expect(Math.abs(q0.x - q1.x)).toBeLessThan(2);
	expect(Math.abs(q0.y - q1.y)).toBeGreaterThan(15);
}

async function assertMergedRestFermatas(reversed: boolean): Promise<void> {
	const bar = (v1Fermata: string, v2Fermata: string) => {
		const v1 =
			'<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>' +
			`<note><rest/><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff>${v1Fermata}</note>`;
		const v2 =
			'<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff></note>' +
			`<note><rest/><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff>${v2Fermata}</note>`;
		return reversed
			? `${v2}<backup><duration>32</duration></backup>${v1}`
			: `${v1}<backup><duration>32</duration></backup>${v2}`;
	};
	const upright = '<notations><fermata type="upright"/></notations>';
	const plain = '<notations><fermata/></notations>';
	const doc = new MDOMParser().parseFromString(
		scoreXml(
			'<measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key>' +
				'<time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>' +
				`${bar(upright, upright)}</measure>` +
				`<measure number="2">${bar('', plain)}</measure>` +
				`<measure number="3">${bar(plain, '')}</measure>`,
		),
	);
	const { stage } = await renderedScore(doc);
	const engraving = stage.engravings.at(-1);
	const ops = engraving?.ops ?? [];

	const above = glyphs(ops, FERMATA_ABOVE);
	const below = glyphs(ops, FERMATA_BELOW);
	expect(above).toHaveLength(3);
	expect(below).toHaveLength(0);
	expect(engraving?.height ?? Infinity).toBeLessThan(260);
}

async function assertCrossStaffRests(reversed: boolean): Promise<void> {
	const v5m1 =
		'<note><rest measure="yes"/><duration>32</duration><voice>5</voice><type>whole</type><staff>2</staff></note>';
	const v1m1 =
		'<note><pitch><step>G</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>2</staff></note>' +
		'<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>';
	const v5m2 =
		'<note><rest/><duration>8</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>' +
		'<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>' +
		'<note><rest/><duration>16</duration><voice>5</voice><type>half</type><staff>2</staff></note>';
	const v1m2 =
		'<note><pitch><step>G</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>2</staff></note>' +
		'<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note>' +
		'<note><pitch><step>G</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>2</staff></note>';
	const m1 = reversed
		? `${v1m1}<backup><duration>32</duration></backup>${v5m1}`
		: `${v5m1}<backup><duration>32</duration></backup>${v1m1}`;
	const m2 = reversed
		? `${v1m2}<backup><duration>32</duration></backup>${v5m2}`
		: `${v5m2}<backup><duration>32</duration></backup>${v1m2}`;

	const doc = new MDOMParser().parseFromString(
		scoreXml(
			'<measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key>' +
				'<time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>' +
				'<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>' +
				`${m1}</measure><measure number="2">${m2}</measure>`,
		),
	);
	const { stage } = await renderedScore(doc);
	const ops = stage.engravings.at(-1)?.ops ?? [];
	const fClef = glyphs(ops, F_CLEF)[0];
	if (!fClef) {
		throw new Error('expected bass clef');
	}
	const bassTop = fClef.y - 10;
	const bassBottom = fClef.y + 30;

	const wholeRest = glyphs(ops, REST_WHOLE)[0];
	const quarterRest = glyphs(ops, REST_QUARTER)[0];
	const halfRest = glyphs(ops, REST_HALF)[0];
	if (!wholeRest || !quarterRest || !halfRest) {
		throw new Error('expected whole, quarter, and half rests');
	}

	expect(wholeRest.y).toBeGreaterThanOrEqual(bassTop);
	expect(wholeRest.y).toBeLessThanOrEqual(bassBottom + 5);
	expect(quarterRest.y).toBeGreaterThanOrEqual(bassTop);
	expect(halfRest.y).toBeGreaterThanOrEqual(bassTop);
}

async function assertHiddenVoice(reversed: boolean): Promise<void> {
	const visM1 =
		'<note><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>' +
		'<note><rest/><duration>8</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>' +
		'<note><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>' +
		'<note><rest/><duration>8</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>';
	const hidM1 =
		'<note print-object="no"><rest/><duration>32</duration><voice>2</voice><type>whole</type><staff>1</staff></note>';
	const visM3 =
		'<direction placement="below"><direction-type><words>labelA</words></direction-type></direction>' +
		'<note><rest/><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>' +
		'<note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>';
	const hidM3 =
		'<note print-object="no"><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff></note>' +
		'<note print-object="no"><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff></note>';
	const ctrlM4 =
		'<direction placement="below"><direction-type><words>labelB</words></direction-type></direction>' +
		'<note><rest/><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>' +
		'<note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>';

	const m1 = reversed
		? `${hidM1}<backup><duration>32</duration></backup>${visM1}`
		: `${visM1}<backup><duration>32</duration></backup>${hidM1}`;
	const m3 = reversed
		? `${hidM3}<backup><duration>32</duration></backup>${visM3}`
		: `${visM3}<backup><duration>32</duration></backup>${hidM3}`;

	const doc = new MDOMParser().parseFromString(
		scoreXml(
			'<measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key>' +
				'<time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>' +
				`${m1}</measure>` +
				`<measure number="2">${visM1}</measure>` +
				`<measure number="3">${m3}</measure>` +
				`<measure number="4">${ctrlM4}</measure>`,
		),
	);
	const { stage } = await renderedScore(doc);
	const ops = stage.engravings.at(-1)?.ops ?? [];

	const qRests = glyphs(ops, REST_QUARTER);
	expect(qRests).toHaveLength(4);
	const [q0, q1, q2, q3] = qRests;
	if (!q0 || !q1 || !q2 || !q3) {
		throw new Error('expected four quarter rests');
	}
	expect(q0.y).toBeCloseTo(q2.y, 1);
	expect(q1.y).toBeCloseTo(q3.y, 1);

	const hRests = glyphs(ops, REST_HALF);
	expect(hRests).toHaveLength(2);
	const [h0, h1] = hRests;
	if (!h0 || !h1) {
		throw new Error('expected two half rests');
	}
	expect(h0.y).toBeCloseTo(h1.y, 1);

	const wordA = glyphs(ops, 'labelA')[0];
	const wordB = glyphs(ops, 'labelB')[0];
	if (!wordA || !wordB) {
		throw new Error('expected below-staff labels');
	}
	expect(wordA.y).toBeCloseTo(wordB.y, 1);
}
