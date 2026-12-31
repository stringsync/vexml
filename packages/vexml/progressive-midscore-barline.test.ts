import { describe, expect, it } from 'bun:test';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { render } from './progressive-fake-stage';

describe('progressive mid-score barlines and system boundaries', () => {
	const narrowLayout = { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 500 };

	it('matches whole-render ops on mid-score systems without drawing final barlines early', async () => {
		const xml = wrapScore(
			Array.from({ length: 16 }, (_, i) => quarterMeasure(i + 1)),
		);
		const whole = await render(xml, { layout: narrowLayout });
		const progressive = await render(
			xml,
			{ layout: narrowLayout, progressive: true },
			0,
		);
		progressive.scheduler.runAll(0);

		expect(progressive.score.getSystems().length).toBeGreaterThan(2);
		expect(progressive.stage.engravings.at(-1)?.ops).toEqual(
			whole.stage.engravings[0]?.ops ?? [],
		);
	});

	it('places the final barline on a trailing multirest lead in progressive mode', async () => {
		const measures = Array.from({ length: 10 }, (_, i) =>
			quarterMeasure(i + 1),
		);
		measures.push(
			`    <measure number="11">
      <attributes><measure-style><multiple-rest>3</multiple-rest></measure-style></attributes>
      <note><rest measure="yes"/><duration>4</duration></note>
    </measure>`,
			`    <measure number="12">
      <note><rest measure="yes"/><duration>4</duration></note>
    </measure>`,
			`    <measure number="13">
      <note><rest measure="yes"/><duration>4</duration></note>
    </measure>`,
		);
		const xml = wrapScore(measures);
		const whole = await render(xml, { layout: narrowLayout });
		const progressive = await render(
			xml,
			{ layout: narrowLayout, progressive: true },
			0,
		);
		progressive.scheduler.runAll(0);

		expect(progressive.score.getSystems().length).toBeGreaterThan(2);
		expect(progressive.stage.engravings.at(-1)?.ops).toEqual(
			whole.stage.engravings[0]?.ops ?? [],
		);
	});

	it('places the final barline before a trailing edge gap in progressive mode', async () => {
		const xml = wrapScore(
			Array.from({ length: 12 }, (_, i) => quarterMeasure(i + 1)),
		);
		const gaps = [{ beforeMeasureIndex: 12, durationMs: 2000, label: 'Outro' }];
		const whole = await render(xml, { layout: narrowLayout, gaps });
		const progressive = await render(
			xml,
			{ layout: narrowLayout, gaps, progressive: true },
			0,
		);
		progressive.scheduler.runAll(0);

		expect(progressive.score.getSystems().length).toBeGreaterThan(2);
		expect(progressive.stage.engravings.at(-1)?.ops).toEqual(
			whole.stage.engravings[0]?.ops ?? [],
		);
	});

	it('matches whole-render courtesy signatures and repeats across system breaks in progressive mode', async () => {
		const measures = Array.from({ length: 16 }, (_, i) => {
			const num = i + 1;
			if (num === 8) {
				return `    <measure number="8">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
    </measure>`;
			}
			if (num === 9) {
				return `    <measure number="9">
      <print new-system="yes"/>
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <attributes><key><fifths>2</fifths></key></attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>`;
			}
			return quarterMeasure(num);
		});
		const xml = wrapScore(measures);
		const whole = await render(xml, { layout: narrowLayout });
		const progressive = await render(
			xml,
			{ layout: narrowLayout, progressive: true },
			0,
		);
		progressive.scheduler.runAll(0);

		expect(progressive.score.getSystems().length).toBeGreaterThan(2);
		expect(progressive.stage.engravings.at(-1)?.ops).toEqual(
			whole.stage.engravings[0]?.ops ?? [],
		);
	});
});

function quarterMeasure(num: number, extra = ''): string {
	return `    <measure number="${num}">
${
	num === 1
		? `      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>`
		: ''
}${extra}
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>`;
}

function wrapScore(measures: string[]): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Part 1</part-name></score-part></part-list>
  <part id="P1">
${measures.join('\n')}
  </part>
</score-partwise>`;
}
