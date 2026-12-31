import { describe, expect, it } from 'bun:test';
import { BarlineType, StaveModifierPosition } from 'vexflow/core';
import { DefaultScoreParser } from './default-score-parser';
import { DocumentBarline } from './document-barline';
import { ExtendedTimeSignature } from './extended-time-signature';
import { SignatureTranslator } from './signature-translator';
import { scaleTimeSignature, staveRatio } from './staff-key-signature';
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

	it('keeps stave lines visible in silent ossia measures and rest-only print-object="no" measures, hiding lines only when notes are present', async () => {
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
			<measure number="3">
				<attributes>
					<staff-details print-object="no" />
				</attributes>
				<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
			</measure>
		`);
		const part = required(score.parts[0], 'part');
		const m1 = required(part.measures[0], 'measure 1');
		const m2 = required(part.measures[1], 'measure 2');
		const m3 = required(part.measures[2], 'measure 3');
		const staves = new StavePlan({ showTabs: true, showNotation: true });
		const factory = new StaveFactory(new SignatureTranslator(), staves);

		const visible = factory.create(part, m1, '1', 0, 0, 200);
		expect(visible.stave.getConfigForLines().every((c) => c.visible)).toBe(
			true,
		);

		const partialRest = factory.create(part, m2, '1', 0, 0, 200);
		expect(partialRest.stave.getConfigForLines().every((c) => c.visible)).toBe(
			true,
		);

		const cutawayWithNotes = factory.create(part, m3, '1', 0, 0, 200);
		expect(
			cutawayWithNotes.stave.getConfigForLines().every((c) => !c.visible),
		).toBe(true);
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

	it('gives one-line TAB the same barline height as one-line percussion', async () => {
		const tabScore = await scoreFrom(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<clef><sign>TAB</sign><line>1</line></clef>
					<staff-details>
						<staff-lines>1</staff-lines>
						<staff-tuning line="1"><tuning-step>C</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
					</staff-details>
				</attributes>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><notations><technical><string>1</string><fret>0</fret></technical></notations></note>
			</measure>
		`);
		const percScore = await scoreFrom(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<clef><sign>percussion</sign></clef>
					<staff-details><staff-lines>1</staff-lines></staff-details>
				</attributes>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
			</measure>
		`);
		const staves = new StavePlan({ showTabs: true, showNotation: true });
		const factory = new StaveFactory(new SignatureTranslator(), staves);

		const tabPart = required(tabScore.parts[0], 'tab part');
		const tabMeasure = required(tabPart.measures[0], 'tab measure');
		const tab = factory.create(tabPart, tabMeasure, '1', 0, 0, 200);
		const tabBounds = tab.stave.getBarlineBounds();
		const tabLineY = tab.stave.getYForLine(0);

		const percPart = required(percScore.parts[0], 'perc part');
		const percMeasure = required(percPart.measures[0], 'perc measure');
		const perc = factory.create(percPart, percMeasure, '1', 0, 0, 200);
		const percBounds = perc.stave.getBarlineBounds();
		const percLineY = perc.stave.getYForLine(2);

		const tabLineWidth = tab.stave.getStyle().lineWidth ?? 1;
		const percLineWidth = perc.stave.getStyle().lineWidth ?? 1;
		expect(tabLineY - tabBounds.topY).toBeCloseTo(
			percLineY - percBounds.topY,
			3,
		);
		expect(tabBounds.botY - tabLineWidth - tabLineY).toBeCloseTo(
			percBounds.botY - percLineWidth - percLineY,
			3,
		);
	});

	it('keeps a readable TAB clef size on one- and two-line TAB staves', async () => {
		const tabScoreFor = (lines: number) => {
			const tunings = Array.from(
				{ length: lines },
				(_, i) =>
					`<staff-tuning line="${i + 1}"><tuning-step>C</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>`,
			).join('');
			return scoreFrom(`
				<measure number="1">
					<attributes>
						<divisions>1</divisions>
						<clef><sign>TAB</sign><line>${lines}</line></clef>
						<staff-details>
							<staff-lines>${lines}</staff-lines>
							${tunings}
						</staff-details>
					</attributes>
					<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><notations><technical><string>1</string><fret>0</fret></technical></notations></note>
				</measure>
			`);
		};

		const staves = new StavePlan({ showTabs: true, showNotation: true });
		const factory = new StaveFactory(new SignatureTranslator(), staves);

		const inspectTab = async (lines: number) => {
			const score = await tabScoreFor(lines);
			const part = required(score.parts[0], 'part');
			const measure = required(part.measures[0], 'measure');
			const placed = factory.create(part, measure, '1', 0, 0, 200);
			factory.addOpening(placed, measure, '1');
			const [clef] = placed.stave.getModifiers(undefined, 'Clef');
			clef?.setStave(placed.stave);
			const bounds = placed.stave.getBarlineBounds();
			return {
				lines,
				size: Number.parseFloat(String(clef?.fontInfo.size)),
				matchesOuterLines:
					Math.abs(bounds.topY - placed.stave.getTopLineTopY()) < 0.001 &&
					Math.abs(bounds.botY - placed.stave.getBottomLineBottomY()) < 0.001,
			};
		};

		const fewLines = await Promise.all([1, 2].map(inspectTab));
		expect(
			fewLines.map(({ lines, size }) => ({
				lines,
				readable: Number.isFinite(size) && size >= 16,
			})),
		).toEqual([
			{ lines: 1, readable: true },
			{ lines: 2, readable: true },
		]);

		const controls = await Promise.all([3, 4, 5, 6].map(inspectTab));
		expect(
			controls.map(({ lines, size, matchesOuterLines }) => ({
				lines,
				finite: Number.isFinite(size),
				matchesOuterLines,
			})),
		).toEqual([
			{ lines: 3, finite: true, matchesOuterLines: true },
			{ lines: 4, finite: true, matchesOuterLines: true },
			{ lines: 5, finite: true, matchesOuterLines: true },
			{ lines: 6, finite: true, matchesOuterLines: true },
		]);
	});

	it('draws repeat and final barlines across the full one-line TAB barline span', async () => {
		const score = await scoreFrom(`
			<measure number="1">
				<attributes>
					<divisions>1</divisions>
					<clef><sign>TAB</sign><line>1</line></clef>
					<staff-details>
						<staff-lines>1</staff-lines>
						<staff-tuning line="1"><tuning-step>C</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
					</staff-details>
				</attributes>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><notations><technical><string>1</string><fret>0</fret></technical></notations></note>
			</measure>
		`);
		const staves = new StavePlan({ showTabs: true, showNotation: true });
		const factory = new StaveFactory(new SignatureTranslator(), staves);
		const part = required(score.parts[0], 'part');
		const measure = required(part.measures[0], 'measure');
		const placed = factory.create(part, measure, '1', 0, 0, 200);
		const rects: Array<{ y: number; h: number }> = [];
		const dots: number[] = [];
		const fakeCtx = {
			fillRect: (_x: number, y: number, _w: number, h: number) => {
				rects.push({ y, h });
			},
			beginPath: () => {},
			arc: (_x: number, y: number) => {
				dots.push(y);
			},
			fill: () => {},
			save: () => {},
			restore: () => {},
			setFillStyle: () => {},
			setStrokeStyle: () => {},
		};
		placed.stave.setContext(
			fakeCtx as unknown as ReturnType<typeof placed.stave.checkContext>,
		);

		const lineY = placed.stave.getYForLine(0);
		const bounds = placed.stave.getBarlineBounds();
		const expectedSpan = { y: bounds.topY, h: bounds.botY - bounds.topY };

		const finalBar = new DocumentBarline(BarlineType.END);
		finalBar.setPosition(StaveModifierPosition.END);
		finalBar.drawVerticalEndBar(placed.stave, 200);
		expect(rects).toEqual([expectedSpan, expectedSpan]);

		rects.length = 0;
		const repeatBar = new DocumentBarline(BarlineType.REPEAT_END);
		repeatBar.setPosition(StaveModifierPosition.END);
		repeatBar.drawRepeatBar(placed.stave, 200, false);
		expect(rects).toEqual([expectedSpan, expectedSpan]);
		expect(dots.length).toBe(2);
		expect(dots[0]).toBeLessThan(lineY);
		expect(dots[1]).toBeGreaterThan(lineY);
	});
});
