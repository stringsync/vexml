import { describe, expect, it } from 'bun:test';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { INTER_PART_SPACING } from './constants';
import type { PaintOp } from './paint-op';
import { render, textOpsOf } from './progressive-fake-stage';

describe('hide empty staves with staff-details print-object="no"', () => {
	it('suppresses whole-system empty staves and collapses vertical slot, labels, connectors, and measure numbers', async () => {
		const { score, stage } = await render(hidstaffXml(), {
			showPartLabels: true,
		});
		const engraving = stage.engravings[0];
		const [voice, flute] = score.getParts();

		expect(voice?.getMeasures().map((m) => m.getStaves().length)).toEqual([
			0, 0, 1, 1, 0, 0,
		]);
		expect(flute?.getMeasures().map((m) => m.getStaves().length)).toEqual([
			1, 1, 1, 1, 1, 1,
		]);

		expect(textOpsOf(engraving, 'Voice')).toHaveLength(0);
		expect(textOpsOf(engraving, 'Flute')).toHaveLength(1);

		const markings = score.getElements().markings();
		const barNumbers = markings.filter((m) => m.getKind() === 'bar-number');
		expect(
			barNumbers.map((m) => ({
				measure: m.getMeasure().getIndex(),
				part: m.getMeasure().getPart().getId(),
				staff: m.getStaff(),
			})),
		).toEqual([
			{ measure: 0, part: 'P2', staff: 1 },
			{ measure: 2, part: 'P1', staff: 1 },
			{ measure: 4, part: 'P2', staff: 1 },
		]);

		const clefs = markings.filter((m) => m.getKind() === 'clef');
		const voiceClefs = clefs.filter(
			(m) => m.getMeasure().getPart().getId() === 'P1',
		);
		expect(voiceClefs).toHaveLength(1);
		expect(voiceClefs[0]?.getMeasure().getIndex()).toBe(2);

		const ops = engraving?.ops ?? [];
		const sys1Stave = flute?.getMeasures()[0]?.getStaves()[0];
		const sys2Voice = voice?.getMeasures()[2]?.getStaves()[0];
		const sys2Flute = flute?.getMeasures()[2]?.getStaves()[0];
		const sys3Stave = flute?.getMeasures()[4]?.getStaves()[0];
		expect(sys1Stave).toBeDefined();
		expect(sys2Voice).toBeDefined();
		expect(sys2Flute).toBeDefined();
		expect(sys3Stave).toBeDefined();

		const originY = engraving?.origin.y ?? 0;
		const toScratch = (y: number) => y - originY;
		expect(
			connectorOpCountInYRange(
				ops,
				toScratch((sys1Stave?.getRect().y ?? 0) - 20),
				toScratch((sys1Stave?.getRect().bottom ?? 0) + 20),
			),
		).toBe(0);
		expect(
			connectorOpCountInYRange(
				ops,
				toScratch((sys2Voice?.getRect().y ?? 0) - 20),
				toScratch((sys2Flute?.getRect().bottom ?? 0) + 20),
			),
		).toBeGreaterThan(0);
		expect(
			connectorOpCountInYRange(
				ops,
				toScratch((sys3Stave?.getRect().y ?? 0) - 20),
				toScratch((sys3Stave?.getRect().bottom ?? 0) + 20),
			),
		).toBe(0);
	});

	it('reserves a blank vertical cutaway slot only when print-spacing="yes" is explicit', async () => {
		const collapsed = await render(hidstaffXml());
		const explicitNo = await render(hidstaffXml('print-spacing="no"'));
		const explicitYes = await render(hidstaffXml('print-spacing="yes"'));

		const collapsedFluteY =
			collapsed.score.getParts()[1]?.getMeasures()[0]?.getStaves()[0]?.getRect()
				.y ?? 0;
		const explicitNoFluteY =
			explicitNo.score
				.getParts()[1]
				?.getMeasures()[0]
				?.getStaves()[0]
				?.getRect().y ?? 0;
		const spacerFluteY =
			explicitYes.score
				.getParts()[1]
				?.getMeasures()[0]
				?.getStaves()[0]
				?.getRect().y ?? 0;

		expect(collapsedFluteY).toBe(explicitNoFluteY);
		expect(spacerFluteY - collapsedFluteY).toBeGreaterThanOrEqual(
			INTER_PART_SPACING - 5,
		);
		expect(
			explicitYes.score.getParts()[0]?.getMeasures()[0]?.getStaves(),
		).toEqual([]);
		expect(textOpsOf(explicitYes.stage.engravings[0], 'Voice')).toHaveLength(0);
	});

	it('keeps cutaway lines-only behavior when notes are present on a print-object="no" measure', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <staff-details print-object="no"/>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;
		const { score } = await render(xml);
		const measure = score.getParts()[0]?.getMeasures()[0];
		expect(measure?.getStaves()).toHaveLength(1);
		expect(
			score
				.getElements()
				.markings()
				.filter((m) => m.getKind() === 'clef'),
		).toHaveLength(1);
		expect(score.getElements().notes()).toHaveLength(4);
	});

	it('draws normal staff lines on partial-system rest measures after reflow', async () => {
		const { score } = await render(hidstaffXml(), {
			layout: {
				...DEFAULT_STANDARD_LAYOUT,
				honorSystemBreaks: false,
				referenceWidth: 1200,
			},
		});
		const voice = score.getParts()[0];
		const m1Stave = voice?.getMeasures()[0]?.getStaves()[0];
		const m3Stave = voice?.getMeasures()[2]?.getStaves()[0];
		expect(m1Stave).toBeDefined();
		expect(m1Stave?.getLineYs()).toHaveLength(5);
		expect(m3Stave?.getLineYs()).toHaveLength(5);
	});

	it('keeps unmarked empty staves visible when print-object is omitted or yes', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Flute</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <staff-details print-object="yes"/>
      </attributes>
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
		const { score, stage } = await render(xml, { showPartLabels: true });
		expect(score.getParts()[0]?.getMeasures()[0]?.getStaves()).toHaveLength(1);
		expect(textOpsOf(stage.engravings[0], 'Voice')).toHaveLength(1);
	});

	it('keeps the system visible when every staff would be suppressed', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Flute</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <staff-details print-object="no"/>
      </attributes>
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <staff-details print-object="no"/>
      </attributes>
      <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
    </measure>
  </part>
</score-partwise>`;
		const { score } = await render(xml);
		expect(score.getParts()[0]?.getMeasures()[0]?.getStaves()).toHaveLength(1);
		expect(score.getParts()[1]?.getMeasures()[0]?.getStaves()).toHaveLength(1);
	});

	it('drops the grand-staff brace when one staff of a piano part collapses on a system', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
        <staff-details number="2" print-object="no"/>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><rest measure="yes"/><duration>16</duration><voice>2</voice><staff>2</staff></note>
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      <attributes>
        <staff-details number="2" print-object="yes"/>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>2</voice><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
		const { score, stage } = await render(xml);
		const piano = score.getParts()[0];
		const sys1Staves = piano?.getMeasures()[0]?.getStaves() ?? [];
		const sys2Staves = piano?.getMeasures()[1]?.getStaves() ?? [];
		expect(sys1Staves.map((s) => s.getNumber())).toEqual([1]);
		expect(sys2Staves.map((s) => s.getNumber())).toEqual([1, 2]);

		const engraving = stage.engravings[0];
		const ops = engraving?.ops ?? [];
		const originY = engraving?.origin.y ?? 0;
		const toScratch = (y: number) => y - originY;
		expect(
			connectorOpCountInYRange(
				ops,
				toScratch((sys1Staves[0]?.getRect().y ?? 0) - 20),
				toScratch((sys1Staves[0]?.getRect().bottom ?? 0) + 20),
			),
		).toBe(0);
		expect(
			connectorOpCountInYRange(
				ops,
				toScratch((sys2Staves[0]?.getRect().y ?? 0) - 20),
				toScratch((sys2Staves[1]?.getRect().bottom ?? 0) + 20),
			),
		).toBeGreaterThan(0);
	});
});

function hidstaffXml(printSpacingAttr = ''): string {
	const details = `<staff-details print-object="no"${printSpacingAttr ? ` ${printSpacingAttr}` : ''}/>`;
	const notes = `
		<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
		<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
		<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
		<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`;
	const rest = `<note><rest measure="yes"/><duration>16</duration><voice>1</voice><staff>1</staff></note>`;
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Flute</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        ${details}
      </attributes>
      ${rest}
    </measure>
    <measure number="2">${rest}</measure>
    <measure number="3"><print new-system="yes"/><attributes><staff-details print-object="yes"/></attributes>${notes}</measure>
    <measure number="4">${notes}</measure>
    <measure number="5"><print new-system="yes"/><attributes>${details}</attributes>${rest}</measure>
    <measure number="6">${rest}</measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef number="1"><sign>G</sign><line>2</line></clef>
      </attributes>
      ${notes}
    </measure>
    <measure number="2">${notes}</measure>
    <measure number="3"><print new-system="yes"/>${notes}</measure>
    <measure number="4">${notes}</measure>
    <measure number="5"><print new-system="yes"/>${notes}</measure>
    <measure number="6">${notes}</measure>
  </part>
</score-partwise>`;
}

function connectorOpCountInYRange(
	ops: readonly PaintOp[],
	minY: number,
	maxY: number,
): number {
	let count = 0;
	for (const op of ops) {
		if (!op.element?.kind.includes('staveconnector') || !op.bounds) {
			continue;
		}
		if (op.bounds.bottom >= minY && op.bounds.y <= maxY) {
			count++;
		}
	}
	return count;
}
