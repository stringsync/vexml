import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { Config } from './config';
import { renderedScore } from './render-harness';

const GLYPHS = {
	notehead: '\uE0A4',
	flag: '\uE240',
	dot: '\uE1E7',
	'opening parenthesis': '\uE0F5',
	'closing parenthesis': '\uE0F6',
	accent: '\uE4A1',
	staccato: '\uE4A3',
	trill: '\uE566',
	turn: '\uE567',
	'ornament accidental': '\uE262',
	tremolo: '\uE220',
	'mid-bar clef': '\uE062',
} as const;

const FLAG_UP = GLYPHS.flag;
const FLAG_DOWN = '\uE241';
const TIME_DIGIT = '\uE084';
const HALF_NOTEHEAD = '\uE0A3';

describe('StaffScaler', () => {
	it.each(Object.entries(GLYPHS))(
		'draws every %s at the staff size',
		async (_name, glyph) => {
			const full = fontSizes(await opsOf(notation(100)), glyph);
			const small = fontSizes(await opsOf(notation(60)), glyph);

			expect(full.length).toBeGreaterThan(0);
			expect(small).toEqual(full.map((size) => expect.closeTo(size * 0.6, 3)));
		},
	);

	it('sizes glyphs by scaling when it differs from the staff size', async () => {
		const full = fontSizes(await opsOf(notation(100)), GLYPHS.trill);
		const scaled = fontSizes(await opsOf(notation(120, 75)), GLYPHS.trill);

		expect(scaled).toEqual(full.map((size) => expect.closeTo(size * 0.75, 3)));
	});

	it('leaves a 100 percent staff exactly as one with no staff size', async () => {
		expect(await opsOf(notation(100))).toEqual(await opsOf(notation(null)));
	});

	it.each(['up', 'down'])('thins %s stems and their beams', async (stem) => {
		const full = await opsOf(beamed(100, stem));
		const small = await opsOf(beamed(60, stem));

		const [fullStem, smallStem] = [stemWidth(full), stemWidth(small)];
		expect(smallStem).toBeCloseTo(fullStem * 0.6, 3);

		const [fullBeam, smallBeam] = [beamHeight(full), beamHeight(small)];
		expect(smallBeam).toBeCloseTo(fullBeam * 0.6, 3);
	});

	it('restores the stem width for the full-size staff that follows', async () => {
		const before = stemWidth(await opsOf(beamed(100, 'up')));
		await opsOf(beamed(60, 'up'));
		expect(stemWidth(await opsOf(beamed(100, 'up')))).toBe(before);
	});

	it.each([
		['grace fret', '7'],
		['fret', '12'],
	])('draws a TAB %s at the staff size', async (_name, fret) => {
		const full = fontSizes(await opsOf(tab(100)), fret);
		const small = fontSizes(await opsOf(tab(60)), fret);

		expect(full).toHaveLength(1);
		expect(small).toEqual(full.map((size) => expect.closeTo(size * 0.6, 3)));
	});

	it.each([
		{ placement: 'above', size: 100, flag: FLAG_UP },
		{ placement: 'above', size: 60, flag: FLAG_UP },
		{ placement: 'below', size: 100, flag: FLAG_DOWN },
		{ placement: 'below', size: 60, flag: FLAG_DOWN },
	] as const)(
		'keeps a TAB flag on the tip of its stem $placement a $size percent staff',
		async ({ placement, size, flag }) => {
			const ops = await opsOf(flaggedTab(size), {
				tabStemPlacement: placement,
			});
			const [flagY = Number.NaN] = ysOf(ops, flag);
			expect(stemEnds(ops)).toContainEqual(expect.closeTo(flagY, 3));
		},
	);

	it.each([60, 100])(
		'keeps an opening grace off the time signature at %i percent whatever trails its main note',
		async (size) => {
			const plain = openingGrace(await opsOf(opening(size, '')));
			const dotted = openingGrace(
				await opsOf(
					opening(
						size,
						'<dot/>',
						'<notehead parentheses="yes">normal</notehead>',
					),
				),
			);

			expect(plain.grace).toBeGreaterThan(plain.time);
			expect(dotted.grace).toBeGreaterThan(dotted.time);
			expect(dotted.main - dotted.grace).toBeGreaterThanOrEqual(
				plain.main - plain.grace,
			);
		},
	);

	it('keeps a standalone TAB opening grace off the time signature at 100 percent', async () => {
		const ops = await opsOf(openingTab(100));
		const [grace = Number.NaN] = xsOf(ops, '7');
		const [main = Number.NaN] = xsOf(ops, '12');
		const time = Math.max(...xsOf(ops, TIME_DIGIT));

		expect(grace).toBeGreaterThan(time);
		expect(grace).toBeLessThan(main);
	});

	it('keeps a paired TAB opening grace aligned under its notation grace at 100 percent', async () => {
		const ops = await opsOf(pairedOpening(100));
		const [notationGrace = Number.NaN] = xsOf(ops, GLYPHS.notehead);
		const [tabGrace = Number.NaN] = xsOf(ops, '7');
		const time = Math.max(...xsOf(ops, TIME_DIGIT));

		expect(notationGrace).toBeGreaterThan(time);
		expect(tabGrace).toBeGreaterThan(time);
		expect(Math.abs(tabGrace - notationGrace)).toBeLessThan(10);
	});

	it('does not push a leading grace onto its main note when the note also carries an after-grace', async () => {
		const ops = await opsOf(
			score(
				trebleStaff(100),
				`<note><grace slash="yes"/><pitch><step>F</step><octave>4</octave></pitch><type>16th</type></note>
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><type>half</type></note>
        <note><grace/><pitch><step>A</step><octave>4</octave></pitch><type>16th</type></note>
        <note><grace/><pitch><step>B</step><octave>4</octave></pitch><type>16th</type></note>`,
			),
		);
		const [leadingGrace = Number.NaN] = xsOf(ops, GLYPHS.notehead);
		const [main = Number.NaN] = xsOf(ops, HALF_NOTEHEAD);
		const time = Math.max(...xsOf(ops, TIME_DIGIT));

		expect(leadingGrace).toBeGreaterThan(time);
		expect(leadingGrace).toBeLessThan(main - 8);
	});
});

type Ops = Awaited<ReturnType<typeof opsOf>>;

async function opsOf(xml: string, config: Partial<Config> = {}) {
	const doc = new MDOMParser().parseFromString(xml);
	const { stage } = await renderedScore(doc, config);
	return stage.engravings.at(-1)?.ops ?? [];
}

function fontSizes(ops: Ops, text: string): number[] {
	return ops.flatMap((op) =>
		op.call.kind === 'fillText' && op.call.text === text
			? [Number(/([\d.]+)pt/.exec(String(op.state.props.font))?.[1])]
			: [],
	);
}

function xsOf(ops: Ops, text: string): number[] {
	return ops.flatMap((op) =>
		op.call.kind === 'fillText' && op.call.text === text ? [op.call.x] : [],
	);
}

function ysOf(ops: Ops, text: string): number[] {
	return ops.flatMap((op) =>
		op.call.kind === 'fillText' && op.call.text === text ? [op.call.y] : [],
	);
}

function stemEnds(ops: Ops): number[] {
	return ops.flatMap((op) => {
		const [from, to] = op.path ?? [];
		return op.call.kind === 'stroke' &&
			from &&
			to &&
			from.args[0] === to.args[0]
			? [Number(from.args[1]), Number(to.args[1])]
			: [];
	});
}

/* The line width of the vertical strokes, which the beamed fixture draws only as stems. */
function stemWidth(ops: Ops): number {
	const widths = new Set(
		ops.flatMap((op) => {
			const [from, to] = op.path ?? [];
			return op.call.kind === 'stroke' &&
				from?.kind === 'moveTo' &&
				to?.kind === 'lineTo' &&
				from.args[0] === to.args[0]
				? [Number(op.state.props.lineWidth)]
				: [];
		}),
	);
	expect(widths.size).toBe(1);
	return [...widths][0] ?? Number.NaN;
}

function beamHeight(ops: Ops): number {
	const heights = ops.flatMap((op) => {
		if (op.call.kind !== 'fill') {
			return [];
		}
		const ys = (op.path ?? []).flatMap((step) =>
			step.kind === 'moveTo' || step.kind === 'lineTo'
				? [Number(step.args[1])]
				: [],
		);
		return [Math.max(...ys) - Math.min(...ys)];
	});
	expect(heights).toHaveLength(1);
	return heights[0] ?? Number.NaN;
}

function openingGrace(ops: Ops) {
	const [grace = Number.NaN] = xsOf(ops, GLYPHS.notehead);
	const [main = Number.NaN] = xsOf(ops, HALF_NOTEHEAD);
	return { time: Math.max(...xsOf(ops, TIME_DIGIT)), grace, main };
}

function score(attributes: string, notes: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Small</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${attributes}</attributes>
    ${notes}
  </measure></part>
</score-partwise>`;
}

function trebleStaff(size: number | null, scaling = size): string {
	const details =
		size === null
			? ''
			: `<staff-details><staff-size scaling="${scaling}">${size}</staff-size></staff-details>`;
	return `<clef><sign>G</sign><line>2</line></clef>${details}`;
}

const GRACE =
	'<note><grace slash="yes"/><pitch><step>F</step><octave>4</octave></pitch><type>eighth</type></note>';

function notation(size: number | null, scaling = size): string {
	return score(
		trebleStaff(size, scaling),
		`${GRACE}
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>6</duration><type>quarter</type><dot/><notehead parentheses="yes">normal</notehead>
      <notations><ornaments><trill-mark/></ornaments><articulations><accent/></articulations></notations></note>
    <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><type>eighth</type><notations><articulations><staccato/></articulations></notations></note>
    <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
    <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><notations><ornaments><turn/><accidental-mark placement="above">sharp</accidental-mark></ornaments></notations></note>
    <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><notations><ornaments><tremolo type="single">3</tremolo></ornaments></notations></note>`,
	);
}

function beamed(size: number, stem: string): string {
	const eighth = (beam: string) =>
		`<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><type>eighth</type><stem>${stem}</stem><beam number="1">${beam}</beam></note>`;
	return score(
		trebleStaff(size),
		`${eighth('begin')}${eighth('end')}<note><rest/><duration>12</duration><type>half</type><dot/></note>`,
	);
}

function opening(size: number, dot: string, notehead = ''): string {
	return score(
		trebleStaff(size),
		`${GRACE}<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><type>half</type>${dot}${notehead}</note>`,
	);
}

function openingTab(size: number): string {
	const fret = (value: number, body: string) =>
		`<note>${body.replace('</type>', `</type><notations><technical><string>1</string><fret>${value}</fret></technical></notations>`)}</note>`;
	return score(
		`<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines><staff-size>${size}</staff-size></staff-details>`,
		fret(
			7,
			'<grace/><pitch><step>B</step><octave>4</octave></pitch><type>eighth</type>',
		) +
			fret(
				12,
				'<pitch><step>E</step><octave>5</octave></pitch><duration>12</duration><type>half</type><dot/>',
			),
	);
}

function pairedOpening(size: number): string {
	return score(
		`<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>TAB</sign><line>5</line></clef>
    <staff-details number="1"><staff-size>${size}</staff-size></staff-details>
    <staff-details number="2"><staff-lines>6</staff-lines><staff-size>${size}</staff-size></staff-details>`,
		`<note><grace slash="yes"/><pitch><step>F</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><staff>1</staff></note>
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/><notehead parentheses="yes">normal</notehead><staff>1</staff></note>
    <backup><duration>12</duration></backup>
    <note><grace/><pitch><step>C</step><octave>4</octave></pitch><voice>2</voice><type>eighth</type><staff>2</staff><notations><technical><string>2</string><fret>7</fret></technical></notations></note>
    <note><pitch><step>D</step><octave>4</octave></pitch><duration>12</duration><voice>2</voice><type>half</type><dot/><staff>2</staff><notations><technical><string>2</string><fret>3</fret></technical></notations></note>`,
	);
}

function tab(size: number): string {
	const fret = (value: number, body: string) =>
		`<note>${body.replace('</type>', `</type><notations><technical><string>1</string><fret>${value}</fret></technical></notations>`)}</note>`;
	return score(
		`<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines><staff-size>${size}</staff-size></staff-details>`,
		fret(
			7,
			'<grace/><pitch><step>B</step><octave>4</octave></pitch><type>eighth</type>',
		) +
			fret(
				12,
				'<pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><type>whole</type>',
			),
	);
}

function flaggedTab(size: number): string {
	return score(
		`<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines><staff-size>${size}</staff-size></staff-details>`,
		`<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>eighth</type><notations><technical><string>1</string><fret>12</fret></technical></notations></note>
    <note><rest/><duration>14</duration><type>half</type></note>`,
	);
}
