import { describe, expect, test } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { GhostNote, type TabNote } from 'vexflow/core';
import type { Config } from './config';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';
import { TabRestNote } from './tab-rest-note';
import { TabStemDot } from './tab-stem-dot';
import { TabVoiceTranslator } from './tab-voice-translator';

const DOT_GLYPH = '\uE1E7';
const REST_QUARTER = '\uE4E5';
const REST_HALF = '\uE4E4';
const REST_WHOLE = '\uE4E3';
const TIME_4 = '\uE084';
const TIME_3 = '\uE083';
const TIME_6 = '\uE086';
const TIME_8 = '\uE088';
const TIME_COMMON = '\uE08A';
const TIME_CUT = '\uE08B';

describe('TAB rhythm notation (rests, dots, time signatures)', () => {
	test('draws stem-side dots on single, double, chord, and beamed TabNotes in both below and above orientations', async () => {
		const xml = wrapScore(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><chord/><pitch><step>A</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notations><technical><string>4</string><fret>7</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>
      <measure number="2">
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>7</duration><voice>1</voice><type>quarter</type><dot/><dot/><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration><voice>1</voice><type>eighth</type><dot/><beam number="1">begin</beam><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><beam number="1">end</beam><beam number="2">backward hook</beam><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
        <note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>
      </measure>
    `);
		const doc = new MDOMParser().parseFromString(xml);

		const below = await renderedScore(doc, { tabStemPlacement: 'below' });
		const belowOps = below.stage.engravings.at(-1)?.ops ?? [];
		const belowDots = textOps(belowOps, DOT_GLYPH);
		const belowFretY = must(textOps(belowOps, '5')[0]).y;
		expect(belowDots).toHaveLength(5);
		expect(belowDots.every((d) => d.y > belowFretY)).toBe(true);
		expect(must(belowDots[4]).y).toBeLessThan(must(belowDots[0]).y);

		const above = await renderedScore(doc, { tabStemPlacement: 'above' });
		const aboveOps = above.stage.engravings.at(-1)?.ops ?? [];
		const aboveDots = textOps(aboveOps, DOT_GLYPH);
		const aboveFretY = must(textOps(aboveOps, '5')[0]).y;
		expect(aboveDots).toHaveLength(5);
		expect(aboveDots.every((d) => d.y < aboveFretY)).toBe(true);
		expect(must(aboveDots[4]).y).toBeGreaterThan(must(aboveDots[0]).y);
	});

	test('renders quarter, half, whole-measure, and dotted rests inside the TAB stave while keeping held chords invisible', async () => {
		const xml = wrapScore(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><tie type="start"/><notations><tied type="start"/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><tie type="stop"/><notations><tied type="stop"/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><rest/><duration>6</duration><voice>1</voice><type>quarter</type><dot/></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>
      <measure number="2">
        <note><rest/><duration>8</duration><voice>1</voice><type>half</type></note>
        <note><rest/><duration>8</duration><voice>1</voice><type>half</type></note>
      </measure>
      <measure number="3">
        <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
      </measure>
    `);
		const doc = new MDOMParser().parseFromString(xml);

		const tickables = translateTab(xml, 'below', 0);
		expect(tickables[1]).toBeInstanceOf(GhostNote);
		expect(tickables[2]).toBeInstanceOf(TabRestNote);
		expect((tickables[2] as TabRestNote).dotCount).toBe(1);

		const res = await renderedScore(doc, { tabStemPlacement: 'below' });
		const ops = res.stage.engravings.at(-1)?.ops ?? [];
		const qRests = textOps(ops, REST_QUARTER);
		const hRests = textOps(ops, REST_HALF);
		const wRests = textOps(ops, REST_WHOLE);
		const dots = textOps(ops, DOT_GLYPH);

		expect(qRests).toHaveLength(1);
		expect(hRests).toHaveLength(2);
		expect(wRests).toHaveLength(1);
		expect(dots).toHaveLength(1);
		expect(must(dots[0]).x).toBeGreaterThan(must(qRests[0]).x);
		expect(must(hRests[0]).y).toBeCloseTo(must(wRests[0]).y, 1);
	});

	test('keeps tuplet brackets and multi-voice alignment working with drawn TAB rests', async () => {
		const xml = wrapScore(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start"/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><rest/><duration>2</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="stop"/><technical><string>3</string><fret>7</fret></technical></notations></note>
        <note><rest/><duration>8</duration><voice>1</voice><type>half</type></note>
        <backup><duration>12</duration></backup>
        <note><rest/><duration>4</duration><voice>2</voice><type>quarter</type></note>
        <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><notations><technical><string>5</string><fret>7</fret></technical></notations></note>
      </measure>
    `);
		const doc = new MDOMParser().parseFromString(xml);
		const res = await renderedScore(doc, {
			tabStemPlacement: 'below',
			showTabTuplets: true,
		});
		const ops = res.stage.engravings.at(-1)?.ops ?? [];
		expect(textOps(ops, REST_QUARTER)).toHaveLength(1);
		expect(textOps(ops, REST_HALF)).toHaveLength(1);
		expect(textOps(ops, '5')).toHaveLength(1);
		expect(textOps(ops, '7')).toHaveLength(2);
	});

	test('draws opening, mid-score change, cautionary, and symbolic time signatures on standalone stemmed TAB and honors print-object="no"', async () => {
		const xml = wrapScore(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>
      <measure number="2">
        <attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>
      <measure number="3">
        <print new-system="yes"/>
        <attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>
        <note><rest measure="yes"/><duration>12</duration><voice>1</voice></note>
      </measure>
      <measure number="4">
        <attributes><time symbol="common"><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
      </measure>
      <measure number="5">
        <attributes><time symbol="cut"><beats>2</beats><beat-type>2</beat-type></time></attributes>
        <note><rest measure="yes"/><duration>16</duration><voice>1</voice></note>
      </measure>
      <measure number="6">
        <attributes><time print-object="no"><beats>5</beats><beat-type>4</beat-type></time></attributes>
        <note><rest measure="yes"/><duration>20</duration><voice>1</voice></note>
      </measure>
    `);
		const doc = new MDOMParser().parseFromString(xml);
		const res = await renderedScore(doc, { tabStemPlacement: 'below' });
		const ops = res.stage.engravings.at(-1)?.ops ?? [];

		expect(textOps(ops, TIME_4)).toHaveLength(3);
		expect(textOps(ops, TIME_3)).toHaveLength(1);
		expect(textOps(ops, TIME_6)).toHaveLength(2);
		expect(textOps(ops, TIME_8)).toHaveLength(2);
		expect(textOps(ops, TIME_COMMON)).toHaveLength(1);
		expect(textOps(ops, TIME_CUT)).toHaveLength(1);
		const opening4 = must(textOps(ops, TIME_4)[0]);
		const firstFret = must(textOps(ops, '5')[0]);
		expect(firstFret.x).toBeGreaterThan(opening4.x + 15);
	});

	test('keeps bare TAB (none) completely unchanged and omits TAB time signature on paired notation+TAB', async () => {
		const tabOnlyXml = wrapScore(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><rest/><duration>8</duration><voice>1</voice><type>half</type></note>
      </measure>
    `);
		const tabOnlyDoc = new MDOMParser().parseFromString(tabOnlyXml);
		const bare = await renderedScore(tabOnlyDoc, { tabStemPlacement: 'none' });
		const bareOps = bare.stage.engravings.at(-1)?.ops ?? [];
		expect(textOps(bareOps, DOT_GLYPH)).toHaveLength(0);
		expect(textOps(bareOps, REST_HALF)).toHaveLength(0);
		expect(textOps(bareOps, TIME_4)).toHaveLength(0);

		const pairedXml = wrapScore(`
      <measure number="1">
        ${PAIRED_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><staff>1</staff></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
        <note><rest/><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
        <backup><duration>16</duration></backup>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>2</voice><type>quarter</type><dot/><staff>2</staff><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>2</voice><type>eighth</type><staff>2</staff><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><rest/><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>
      </measure>
    `);
		const pairedDoc = new MDOMParser().parseFromString(pairedXml);

		const paired = await renderedScore(pairedDoc, {
			showNotation: true,
			showTabs: true,
			tabStemPlacement: 'below',
		});
		const pairedOps = paired.stage.engravings.at(-1)?.ops ?? [];
		expect(textOps(pairedOps, DOT_GLYPH)).toHaveLength(2);
		expect(textOps(pairedOps, REST_HALF)).toHaveLength(2);
		expect(textOps(pairedOps, TIME_4)).toHaveLength(2);

		const hiddenNotation = await renderedScore(pairedDoc, {
			showNotation: false,
			showTabs: true,
			tabStemPlacement: 'below',
		});
		const hiddenOps = hiddenNotation.stage.engravings.at(-1)?.ops ?? [];
		expect(textOps(hiddenOps, DOT_GLYPH)).toHaveLength(1);
		expect(textOps(hiddenOps, REST_HALF)).toHaveLength(1);
		expect(textOps(hiddenOps, TIME_4)).toHaveLength(2);
	});

	test('attaches exactly one TabStemDot per dotted chord regardless of fret count', () => {
		const xml = wrapScore(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><chord/><pitch><step>A</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notations><technical><string>4</string><fret>7</fret></technical></notations></note>
        <note><chord/><pitch><step>E</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notations><technical><string>5</string><fret>7</fret></technical></notations></note>
      </measure>
    `);
		const tickables = translateTab(xml, 'below', 0);
		const note = tickables[0] as TabNote;
		const dots = note
			.getModifiers()
			.filter((m): m is TabStemDot => m instanceof TabStemDot);
		expect(dots).toHaveLength(1);
		expect(dots[0]?.count).toBe(1);
	});
});

const TAB_ATTRIBUTES = `<attributes>
  <divisions>4</divisions>
  <key><fifths>0</fifths></key>
  <time><beats>4</beats><beat-type>4</beat-type></time>
  <clef><sign>TAB</sign><line>5</line></clef>
  <staff-details>
    <staff-lines>6</staff-lines>
    <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
    <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
    <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
  </staff-details>
</attributes>`;

const PAIRED_ATTRIBUTES = `<attributes>
  <divisions>4</divisions>
  <key><fifths>0</fifths></key>
  <time><beats>4</beats><beat-type>4</beat-type></time>
  <staves>2</staves>
  <clef number="1"><sign>G</sign><line>2</line></clef>
  <clef number="2"><sign>TAB</sign><line>5</line></clef>
  <staff-details number="2">
    <staff-lines>6</staff-lines>
    <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
    <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
    <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
  </staff-details>
</attributes>`;

function wrapScore(measures: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">${measures}</part>
</score-partwise>`;
}

function translateTab(
	xml: string,
	placement: Config['tabStemPlacement'],
	measureIndex: number,
) {
	const doc = new MDOMParser().parseFromString(xml);
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const translator = new TabVoiceTranslator(durations, reader, placement);
	const measure = doc.score.parts[0]?.measures[measureIndex];
	if (!measure) {
		throw new Error(`Missing measure ${measureIndex}`);
	}
	const voices = reader.staffVoices(measure, '1');
	return translator.tickables(voices[0]?.chords ?? [], null, { tabOnly: true });
}

function textOps(ops: readonly PaintOp[], match: string) {
	const result: Array<{ text: string; x: number; y: number }> = [];
	for (const op of ops) {
		if (op.call.kind === 'fillText' && op.call.text === match) {
			result.push({ text: op.call.text, x: op.call.x, y: op.call.y });
		}
	}
	return result;
}

function must<T>(value: T | undefined): T {
	if (value === undefined) {
		throw new Error('Expected value to be defined');
	}
	return value;
}
