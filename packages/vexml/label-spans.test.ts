import { describe, expect, it } from 'bun:test';
import type { RenderContext } from 'vexflow/core';
import { LABEL_CHAR_WIDTH, LABEL_FONT_SIZE } from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { drawLabelSpans, estimateLabelSpansWidth } from './label-spans';
import { type LabelSpan, ScoreReader, type TextFormat } from './score-reader';

function format(overrides: Partial<TextFormat>): TextFormat {
	return {
		valign: null,
		family: null,
		italic: null,
		bold: null,
		scale: 1,
		enclosure: null,
		underline: 0,
		rotation: 0,
		align: null,
		...overrides,
	};
}

describe('label spans', () => {
	it('reads per-span styling from part-name-display, print overrides, and group-name-display', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list>
    <part-group type="start" number="1">
      <group-name>Strings</group-name>
      <group-name-display>
        <display-text color="#112233" font-weight="bold">Str </display-text>
        <display-text font-style="italic" font-size="8">Sec</display-text>
      </group-name-display>
      <group-symbol>bracket</group-symbol>
    </part-group>
    <score-part id="P1">
      <part-name>Music</part-name>
      <part-name-display>
        <display-text xml:space="preserve" color="#FF0000" font-size="20">Player </display-text>
        <display-text color="#0000FF" font-size="8" font-style="italic">One</display-text>
      </part-name-display>
    </score-part>
    <part-group type="stop" number="1"/>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <print new-system="yes">
        <part-name-display>
          <display-text color="#008800" font-weight="bold">Solo </display-text>
          <display-text font-size="15">A</display-text>
        </part-name-display>
      </print>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);

		const reader = new ScoreReader(new DynamicGlyphs());
		const part = mdoc.score.parts[0];
		if (!part) {
			throw new Error('expected part');
		}

		const m0 = reader.partLabelSpansAt(part, 0);
		expect(m0.name).toHaveLength(2);
		expect(m0.name?.[0]?.text).toBe('Player ');
		expect(m0.name?.[0]?.format?.color).toBe('#FF0000');
		expect(m0.name?.[0]?.format?.scale).toBe(2);
		expect(m0.name?.[1]?.text).toBe('One');
		expect(m0.name?.[1]?.format?.color).toBe('#0000FF');
		expect(m0.name?.[1]?.format?.scale).toBe(0.8);
		expect(m0.name?.[1]?.format?.italic).toBe(true);

		const m1 = reader.partLabelSpansAt(part, 1);
		expect(m1.nameHere).toBe(true);
		expect(m1.name?.map((s) => s.text)).toEqual(['Solo ', 'A']);
		expect(m1.name?.[0]?.format?.color).toBe('#008800');
		expect(m1.name?.[0]?.format?.bold).toBe(true);
		expect(m1.name?.[1]?.format?.scale).toBe(1.5);

		const groups = reader.partGroups(mdoc.score);
		expect(groups).toHaveLength(1);
		expect(groups[0]?.name).toBe('Str Sec');
		expect(groups[0]?.nameSpans?.map((s) => s.text)).toEqual(['Str ', 'Sec']);
		expect(groups[0]?.nameSpans?.[0]?.format?.color).toBe('#112233');
		expect(groups[0]?.nameSpans?.[0]?.format?.bold).toBe(true);
		expect(groups[0]?.nameSpans?.[1]?.format?.italic).toBe(true);
		expect(groups[0]?.nameSpans?.[1]?.format?.scale).toBe(0.8);
	});

	it('scales estimated width per span while preserving unstyled width', () => {
		const plain: LabelSpan[] = [{ text: 'Player One', format: null }];
		expect(estimateLabelSpansWidth(plain)).toBe(10 * LABEL_CHAR_WIDTH);

		const styled: LabelSpan[] = [
			{ text: 'Player ', format: format({ scale: 2 }) },
			{ text: 'One', format: format({ scale: 0.8, italic: true }) },
		];
		expect(estimateLabelSpansWidth(styled)).toBeCloseTo(
			7 * LABEL_CHAR_WIDTH * 2 + 3 * LABEL_CHAR_WIDTH * 0.8,
			5,
		);
		expect(estimateLabelSpansWidth(styled)).toBeGreaterThan(
			estimateLabelSpansWidth(plain),
		);
	});

	it('draws each span with its own font and color, right-aligned on a shared baseline', () => {
		const calls: Array<{
			text: string;
			x: number;
			y: number;
			font: string;
			fill: string;
		}> = [];
		let currentFont = '';
		let currentSize = LABEL_FONT_SIZE;
		let currentFill = '';
		const fakeContext = {
			save() {},
			restore() {},
			setFont(face: string, size: number, weight: string, style: string) {
				currentSize = size;
				currentFont = `${style} ${weight} ${size}px ${face}`;
			},
			setFillStyle(color: string) {
				currentFill = color;
			},
			measureText(text: string) {
				return { width: text.length * currentSize * 0.5 };
			},
			fillText(text: string, x: number, y: number) {
				calls.push({ text, x, y, font: currentFont, fill: currentFill });
			},
		} as unknown as RenderContext;

		drawLabelSpans(
			fakeContext,
			[
				{ text: 'Player ', format: format({ color: '#FF0000', scale: 2 }) },
				{
					text: 'One',
					format: format({ color: '#0000FF', scale: 0.8, italic: true }),
				},
			],
			{
				rightX: 200,
				cy: 100,
				labelFont: 'Arial',
				textColor: '#000000',
				documentFonts: false,
			},
		);

		expect(calls).toHaveLength(2);
		const w0 = 7 * (LABEL_FONT_SIZE * 2) * 0.5;
		const w1 = 3 * (LABEL_FONT_SIZE * 0.8) * 0.5;
		expect(calls[0]?.text).toBe('Player ');
		expect(calls[0]?.fill).toBe('#FF0000');
		expect(calls[0]?.font).toBe('normal normal 26px Arial');
		expect(calls[0]?.x).toBeCloseTo(200 - w0 - w1, 5);

		expect(calls[1]?.text).toBe('One');
		expect(calls[1]?.fill).toBe('#0000FF');
		expect(calls[1]?.font).toBe('italic normal 10.4px Arial');
		expect(calls[1]?.x).toBeCloseTo(200 - w1, 5);
		expect(calls[1]?.y).toBe(calls[0]?.y);
	});
});
