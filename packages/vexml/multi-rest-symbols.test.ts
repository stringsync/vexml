import { describe, expect, it } from 'bun:test';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('traditional multiple-rest symbols threshold', () => {
	it('uses traditional rest symbols for 9 bars and switches to an H-bar for 10 bars', async () => {
		const document = await new DefaultScoreParser().parse(
			multirestScore([9, 10]),
		);
		const { stage } = await renderedScore(document);
		const texts = (stage.engravings.at(-1)?.ops ?? [])
			.filter(
				(
					op,
				): op is typeof op & {
					bounds: NonNullable<typeof op.bounds>;
					call: { kind: 'fillText'; text: string };
				} =>
					op.element?.kind === 'multi-rest' &&
					op.call.kind === 'fillText' &&
					op.bounds !== null,
			)
			.map((op) => ({ x: op.bounds.x, text: op.call.text }));

		// First multi-rest (9 bars) is on the left; second (10 bars) is on the right.
		const midX =
			(Math.min(...texts.map((t) => t.x)) +
				Math.max(...texts.map((t) => t.x))) /
			2;
		const nineBar = texts
			.filter((t) => t.x < midX)
			.map((t) => t.text)
			.join('');
		const tenBar = texts
			.filter((t) => t.x >= midX)
			.map((t) => t.text)
			.join('');

		expect(nineBar.includes(REST_LONGA)).toBe(true);
		expect(nineBar.includes(REST_WHOLE)).toBe(true);
		expect(nineBar.includes(REST_HBAR_MIDDLE)).toBe(false);

		expect(tenBar.includes(REST_HBAR_LEFT)).toBe(true);
		expect(tenBar.includes(REST_HBAR_MIDDLE)).toBe(true);
		expect(tenBar.includes(REST_HBAR_RIGHT)).toBe(true);
		expect(tenBar.includes(REST_LONGA)).toBe(false);
	});
});

// SMuFL code points VexFlow uses for traditional rest symbols vs horizontal H-bars.
const REST_LONGA = '\uE4E1';
const REST_WHOLE = '\uE4E3';
const REST_HBAR_LEFT = '\uE4EF';
const REST_HBAR_MIDDLE = '\uE4F0';
const REST_HBAR_RIGHT = '\uE4F1';

function multirestScore(counts: number[]): string {
	let measureNumber = 1;
	const measures: string[] = [];
	for (const count of counts) {
		const isFirst = measureNumber === 1;
		const attrs = isFirst
			? `<divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef><measure-style><multiple-rest use-symbols="yes">${count}</multiple-rest></measure-style>`
			: `<measure-style><multiple-rest use-symbols="yes">${count}</multiple-rest></measure-style>`;
		measures.push(
			`<measure number="${measureNumber++}"><attributes>${attrs}</attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>`,
		);
		for (let i = 1; i < count; i++) {
			measures.push(
				`<measure number="${measureNumber++}"><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note></measure>`,
			);
		}
	}
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Trumpet</part-name></score-part></part-list>
  <part id="P1">${measures.join('')}</part>
</score-partwise>`;
}
