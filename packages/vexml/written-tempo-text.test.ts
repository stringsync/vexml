import { describe, expect, it } from 'bun:test';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';

describe('written tempo text', () => {
	const reader = new ScoreReader(new DynamicGlyphs());

	it('preserves written per-minute text across plain, parenthesised, and arrow forms', async () => {
		const plain = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>c. 108</per-minute></metronome></direction-type><sound tempo="108"/></direction>',
		);
		expect(reader.tempoOf(plain)).toMatchObject({
			bpm: 108,
			bpmText: 'c. 108',
			parenthesis: false,
		});
		expect(reader.temposOf(plain)[0]?.tempo).toMatchObject({
			bpm: 108,
			bpmText: 'c. 108',
			parenthesis: false,
		});

		const paren = await measureOf(
			'<direction><direction-type><metronome parentheses="yes"><beat-unit>quarter</beat-unit><per-minute>ca. 96</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.tempoOf(paren)).toMatchObject({
			bpm: 96,
			bpmText: 'ca. 96',
			parenthesis: true,
		});
		expect(reader.temposOf(paren)[0]?.tempo).toMatchObject({
			bpm: 96,
			bpmText: 'ca. 96',
			parenthesis: true,
		});

		const arrows = await measureOf(
			'<direction><direction-type><metronome><metronome-arrows/><beat-unit>quarter</beat-unit><per-minute>108-112</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.rateModulationOf(arrows)).toMatchObject({
			rate: '108-112',
			arrows: true,
		});
		expect(reader.temposOf(arrows)[0]?.modulations[0]).toMatchObject({
			rate: '108-112',
			arrows: true,
		});

		const nonNumeric = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>approx.</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.tempoOf(nonNumeric)).toMatchObject({
			bpm: 120,
			bpmText: 'approx.',
		});
	});

	it('keeps plain numeric controls 72 and 95.5 as numbers without bpmText', async () => {
		const intControl = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>72</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.tempoOf(intControl)).toMatchObject({ bpm: 72 });
		expect(reader.tempoOf(intControl)?.bpmText).toBeUndefined();
		expect(reader.playbackTempoChangesOf(intControl)).toEqual([
			{ beat: 0, bpm: 72 },
		]);

		const decimalControl = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>95.5</per-minute></metronome></direction-type><sound tempo="100"/></direction>',
		);
		expect(reader.tempoOf(decimalControl)).toMatchObject({ bpm: 95.5 });
		expect(reader.tempoOf(decimalControl)?.bpmText).toBeUndefined();
		expect(reader.playbackTempoChangesOf(decimalControl)).toEqual([
			{ beat: 0, bpm: 95.5 },
		]);
	});

	it('uses sound tempo for non-numeric text, otherwise first number, otherwise 120', async () => {
		const withSound = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>c. 108</per-minute></metronome></direction-type><sound tempo="156"/></direction>',
		);
		expect(reader.playbackTempoChangesOf(withSound)).toEqual([
			{ beat: 0, bpm: 156 },
		]);
		expect(reader.tempoOf(withSound)).toMatchObject({
			bpm: 104,
			bpmText: 'c. 108',
		});

		const approxNoSound = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>ca. 96</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.playbackTempoChangesOf(approxNoSound)).toEqual([
			{ beat: 0, bpm: 144 },
		]);

		const rangeNoSound = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>108-112</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.playbackTempoChangesOf(rangeNoSound)).toEqual([
			{ beat: 0, bpm: 108 },
		]);

		const noNumbers = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>approx.</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.playbackTempoChangesOf(noNumbers)).toEqual([
			{ beat: 0, bpm: 120 },
		]);
	});
});

async function measureOf(directionXml: string) {
	const doc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
		<score-partwise version="4.0">
			<part-list><score-part id="P1"><part-name/></score-part></part-list>
			<part id="P1">
				<measure number="1">
					<attributes>
						<divisions>4</divisions>
						<time><beats>4</beats><beat-type>4</beat-type></time>
						<clef><sign>G</sign><line>2</line></clef>
					</attributes>
					${directionXml}
					<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
				</measure>
			</part>
		</score-partwise>`);
	const measure = doc.score.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('missing measure');
	}
	return measure;
}
