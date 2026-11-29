import { describe, expect, it } from 'bun:test';
import { DefaultScoreParser } from './default-score-parser';
import { ExtendedTimeSignature } from './extended-time-signature';
import { SignatureTranslator } from './signature-translator';
import { scaleTimeSignature, staveRatio } from './staff-scaled-signatures';
import { StaveFactory } from './stave-factory';
import { StavePlan } from './stave-plan';

function required<T>(value: T | null | undefined, name: string): T {
	if (value == null) {
		throw new Error(`missing ${name}`);
	}
	return value;
}

async function scoreFrom(measuresXml: string) {
	const doc =
		await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list>
  <part id="P1">${measuresXml}</part>
</score-partwise>`);
	return doc.score;
}

describe('StaveFactory', () => {
	it('defaults ossia staves to full size while keeping cue staves at 75%', async () => {
		const score = await scoreFrom(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<staves>2</staves>
					<staff-details number="1"><staff-type>ossia</staff-type></staff-details>
					<staff-details number="2"><staff-type>cue</staff-type></staff-details>
				</attributes>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff></note>
				<backup><duration>4</duration></backup>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff></note>
			</measure>
			<measure number="2">
				<attributes>
					<staff-details number="1"><staff-type>ossia</staff-type><staff-size>65</staff-size></staff-details>
				</attributes>
				<note><rest measure="yes"/><duration>4</duration><staff>1</staff></note>
			</measure>
		`);
		const part = required(score.parts[0], 'part');
		const m1 = required(part.measures[0], 'measure 1');
		const m2 = required(part.measures[1], 'measure 2');
		expect(StaveFactory.staffSizing(m1, '1').size).toBe(100);
		expect(StaveFactory.staffSizing(m1, '2').size).toBe(75);
		expect(StaveFactory.staffSizing(m2, '1').size).toBe(65);
	});

	it('keeps stave lines visible in silent ossia measures unless print-object is no', async () => {
		const score = await scoreFrom(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<staff-details><staff-type>ossia</staff-type></staff-details>
				</attributes>
				<note><rest measure="yes"/><duration>4</duration></note>
			</measure>
			<measure number="2">
				<attributes>
					<staff-details print-object="no"><staff-type>ossia</staff-type></staff-details>
				</attributes>
				<note><rest measure="yes"/><duration>4</duration></note>
			</measure>
		`);
		const part = required(score.parts[0], 'part');
		const m1 = required(part.measures[0], 'measure 1');
		const m2 = required(part.measures[1], 'measure 2');
		const staves = new StavePlan({ showTabs: true, showNotation: true });
		const factory = new StaveFactory(new SignatureTranslator(), staves);

		const visible = factory.create(part, m1, '1', 0, 0, 200);
		expect(visible.stave.getConfigForLines().every((c) => c.visible)).toBe(
			true,
		);

		const hidden = factory.create(part, m2, '1', 0, 0, 200);
		expect(hidden.stave.getConfigForLines().every((c) => !c.visible)).toBe(
			true,
		);
	});

	it('honors beat-0 post-backup staff-details and segments mid-measure staff-details changes', async () => {
		const score = await scoreFrom(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<staves>2</staves>
					<clef number="1"><sign>G</sign><line>2</line></clef>
				</attributes>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type><staff>1</staff></note>
				<attributes><staff-details number="1"><staff-lines>1</staff-lines></staff-details></attributes>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type><staff>1</staff></note>
				<backup><duration>4</duration></backup>
				<attributes>
					<clef number="2"><sign>F</sign><line>4</line></clef>
					<staff-details number="2"><staff-lines>3</staff-lines><staff-size>80</staff-size></staff-details>
				</attributes>
				<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff></note>
			</measure>
		`);
		const part = required(score.parts[0], 'part');
		const m1 = required(part.measures[0], 'measure 1');
		expect(StaveFactory.effectiveStaveLines(m1, '2')).toBe(3);
		expect(StaveFactory.staffSizing(m1, '2').size).toBe(80);

		const staves = new StavePlan({ showTabs: true, showNotation: true });
		const factory = new StaveFactory(new SignatureTranslator(), staves);
		const segmented = factory.create(part, m1, '1', 0, 0, 200);
		// Mid-measure staff-details hides VexFlow's full-width lines so DetailedStave draws the segments.
		expect(segmented.stave.getConfigForLines().every((c) => !c.visible)).toBe(
			true,
		);
	});

	it('honors <staff-size scaling> independently of line spacing and scales extended time signatures', async () => {
		const score = await scoreFrom(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<staves>2</staves>
					<clef number="1"><sign>G</sign><line>2</line></clef>
					<clef number="2"><sign>G</sign><line>2</line></clef>
					<staff-details number="1"><staff-size scaling="75">120</staff-size></staff-details>
					<staff-details number="2"><staff-size>70</staff-size></staff-details>
				</attributes>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff></note>
				<backup><duration>4</duration></backup>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff></note>
			</measure>
		`);
		const part = required(score.parts[0], 'part');
		const m1 = required(part.measures[0], 'measure 1');
		expect(StaveFactory.staffSizing(m1, '1')).toMatchObject({
			size: 120,
			scaling: 75,
		});
		expect(StaveFactory.staffSizing(m1, '2')).toMatchObject({
			size: 70,
			scaling: 70,
		});

		const staves = new StavePlan({ showTabs: true, showNotation: true });
		const factory = new StaveFactory(new SignatureTranslator(), staves);
		const wideStave = factory.create(part, m1, '1', 0, 0, 200).stave;
		expect(wideStave.getSpacingBetweenLines()).toBeCloseTo(12, 3);
		expect(staveRatio(wideStave)).toBeCloseTo(0.75, 3);

		const fullSig = new ExtendedTimeSignature({
			separator: 'diagonal',
			faces: [{ beats: '3', beatType: '4', note: null }],
			interchange: null,
		});
		const scaledSig = new ExtendedTimeSignature({
			separator: 'diagonal',
			faces: [{ beats: '3', beatType: '4', note: null }],
			interchange: null,
		});
		scaleTimeSignature(scaledSig, wideStave);
		expect(scaledSig.getWidth()).toBeLessThan(fullSig.getWidth());
	});
});
