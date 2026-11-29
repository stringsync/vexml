import { describe, expect, it } from 'bun:test';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('words on multiple-rest lead measures', () => {
	it('draws words on a multiple-rest lead measure and lifts wide text clear of the bar-count numeral', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Trumpet</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <measure-style><multiple-rest>4</multiple-rest></measure-style>
      </attributes>
      <direction placement="above">
        <direction-type><words font-style="italic">poco a poco ritardando</words></direction-type>
      </direction>
      <note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>
    </measure>
    <measure number="2"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="3"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="4"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="5"><attributes><measure-style><multiple-rest>2</multiple-rest></measure-style></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="6"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="7"><attributes><measure-style><multiple-rest>2</multiple-rest></measure-style></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="8"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="9"><attributes><measure-style><multiple-rest>2</multiple-rest></measure-style></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
    <measure number="10"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>
  </part>
</score-partwise>`;
		const document = await new DefaultScoreParser().parse(xml);
		const { stage } = await renderedScore(document);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const wordOps = ops.filter(
			(op) => op.element?.kind === 'words' && op.call.kind === 'fillText',
		);
		const numeralOps = ops.filter(
			(op) =>
				op.element?.kind === 'multi-rest' &&
				op.call.kind === 'fillText' &&
				op.call.text.includes('\uE084'),
		);
		expect(wordOps.length).toBe(1);
		expect(numeralOps.length).toBe(1);
		const word = wordOps[0]?.bounds;
		const numeral = numeralOps[0]?.bounds;
		expect(word).toBeDefined();
		expect(numeral).toBeDefined();
		// Wide text overlaps the centered numeral horizontally and must lift strictly above it.
		expect((word?.right ?? 0) > (numeral?.x ?? Infinity)).toBe(true);
		expect((word?.bottom ?? Infinity) <= (numeral?.y ?? -Infinity)).toBe(true);
	});
});
