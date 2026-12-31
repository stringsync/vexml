import { describe, expect, test } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { Stroke, type TabNote } from 'vexflow/core';
import type { Config } from './config';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';
import { TabMark } from './tab-mark';
import { TabSlideTick } from './tab-slide-tick';
import { TabTextAnnotation } from './tab-text-annotation';
import { TabVoiceTranslator } from './tab-voice-translator';

describe('TAB-only playing marks', () => {
	test('attaches all stacked <other-technical> labels even on paired TAB', () => {
		const notes = translateTab(
			`<measure number="1">
        ${TAB_ATTRIBUTES}
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>4</duration><voice>1</voice><type>quarter</type>
          <notations><technical><string>3</string><fret>5</fret><other-technical>P.M.</other-technical><other-technical>Slap</other-technical></technical></notations>
        </note>
      </measure>`,
			{ tabOnly: false },
		);

		const anns = notes[0]
			?.getModifiers()
			.filter((m): m is TabTextAnnotation => m instanceof TabTextAnnotation);
		expect(anns?.map((a) => a.getText())).toEqual(['P.M.', 'Slap']);
	});

	test('attaches pick strokes, tap, fingering, pluck, fermata, and ornaments on TAB-only and omits string numbers', () => {
		const notes = translateTab(
			`<measure number="1">
        ${TAB_ATTRIBUTES}
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>4</duration><voice>1</voice><type>quarter</type>
          <notations><technical><string>3</string><fret>5</fret><down-bow/><up-bow/><tap/><fingering>3</fingering><pluck>i</pluck></technical><fermata/><ornaments><trill-mark/></ornaments></notations>
        </note>
      </measure>`,
			{ tabOnly: true },
		);

		const marks = notes[0]
			?.getModifiers()
			.filter((m): m is TabMark => m instanceof TabMark);
		expect(marks).toHaveLength(7);
		expect(marks?.map((m) => m.glyphText)).toEqual([
			'\uE610',
			'\uE612',
			'T',
			'3',
			'i',
			'\uE4C0',
			expect.any(String),
		]);
		expect(marks?.every((m) => m.side === 'above')).toBe(true);
	});

	test('attaches chord arpeggio arrows with MusicXML direction mapping on TAB-only', () => {
		const notes = translateTab(
			`<measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><arpeggiate direction="up"/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><arpeggiate direction="up"/><technical><string>2</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><arpeggiate direction="down"/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><arpeggiate direction="down"/><technical><string>2</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><arpeggiate/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><arpeggiate/><technical><string>2</string><fret>5</fret></technical></notations></note>
      </measure>`,
			{ tabOnly: true },
		);

		const strokeTypes = notes.map((n) => {
			const stroke = n
				.getModifiers()
				.find((m): m is Stroke => m instanceof Stroke);
			return stroke ? (stroke as unknown as { type: number }).type : undefined;
		});
		expect(strokeTypes).toEqual([
			Stroke.Type.ROLL_DOWN,
			Stroke.Type.ROLL_UP,
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
		]);
	});

	test('attaches diagonal slide ticks for scoop, plop, doit, and falloff and reserves horizontal space', () => {
		const notes = translateTab(
			`<measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><scoop/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><plop/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><doit/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><falloff/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>`,
			{ tabOnly: true },
		);

		const ticks = notes.map((n) =>
			n
				.getModifiers()
				.find((m): m is TabSlideTick => m instanceof TabSlideTick),
		);
		expect(ticks.map((t) => [t?.kind, t?.side, t?.rising])).toEqual([
			['scoop', 'left', true],
			['plop', 'left', false],
			['doit', 'right', true],
			['falloff', 'right', false],
		]);
		expect(notes[0]?.getLeftDisplacedHeadPx()).toBeGreaterThan(10);
		expect(notes[2]?.getRightDisplacedHeadPx()).toBeGreaterThan(10);
	});

	test('places articulations below TAB with upright strong-accent and honors explicit placement', () => {
		const notes = translateTab(
			`<measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><accent/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><strong-accent/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><staccato/><tenuto/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations><accent placement="above"/></articulations><fermata type="inverted"/><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>`,
			{ tabOnly: true },
		);

		const strongAccent = notes[1]
			?.getModifiers()
			.find((m): m is TabMark => m instanceof TabMark);
		expect(strongAccent?.side).toBe('below');
		expect(strongAccent?.glyphText).toBe('\uE4AC');

		const explicitMarks = notes[3]
			?.getModifiers()
			.filter((m): m is TabMark => m instanceof TabMark);
		expect(explicitMarks?.map((m) => [m.role, m.side])).toEqual([
			['articulation', 'above'],
			['fermata', 'below'],
		]);
	});

	test('pins stemless tremolos below TAB and draws stemmed tremolos on the stem', async () => {
		const xml = wrapScore(`<measure number="1">
      ${TAB_ATTRIBUTES}
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><tremolo type="single">3</tremolo></ornaments><articulations><accent/></articulations><technical><string>3</string><fret>5</fret></technical></notations></note>
    </measure>`);
		const doc = new MDOMParser().parseFromString(xml);

		const stemless = await renderedScore(doc, { tabStemPlacement: 'none' });
		const stemlessOps = stemless.stage.engravings.at(-1)?.ops ?? [];
		const stemlessFret = must(textOps(stemlessOps, '5')[0]);
		const stemlessTremolos = textOps(stemlessOps, '\uE220');
		const stemlessAccent = must(textOps(stemlessOps, '\uE4A0')[0]);
		expect(stemlessTremolos).toHaveLength(3);
		expect(must(stemlessTremolos[0]).y).toBeGreaterThan(stemlessFret.y);
		expect(stemlessAccent.y).toBeGreaterThan(must(stemlessTremolos[2]).y);

		const stemmed = await renderedScore(doc, { tabStemPlacement: 'below' });
		const stemmedOps = stemmed.stage.engravings.at(-1)?.ops ?? [];
		const stemmedTremolos = textOps(stemmedOps, '\uE220');
		const stemmedAccent = must(textOps(stemmedOps, '\uE4A0')[0]);
		expect(stemmedTremolos).toHaveLength(3);
		expect(stemmedAccent.y).toBeGreaterThan(stemlessAccent.y);
	});

	test('keeps paired notation+TAB unchanged and enables TAB-only marks when showNotation is false', async () => {
		const xml = wrapScore(`<measure number="1">
      ${PAIRED_ATTRIBUTES}
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><articulations><accent/></articulations><technical><down-bow/></technical><fermata/></notations></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>2</staff><notations><articulations><accent/></articulations><technical><string>3</string><fret>5</fret><down-bow/><other-technical>P.M.</other-technical><other-technical>Slap</other-technical></technical><fermata/></notations></note>
    </measure>`);
		const doc = new MDOMParser().parseFromString(xml);

		const paired = await renderedScore(doc, {
			showNotation: true,
			showTabs: true,
		});
		const pairedOps = paired.stage.engravings.at(-1)?.ops ?? [];
		expect(textOps(pairedOps, 'P.M.')).toHaveLength(1);
		expect(textOps(pairedOps, 'Slap')).toHaveLength(1);
		expect(textOps(pairedOps, '\uE610')).toHaveLength(1);
		expect(
			textOps(pairedOps, '\uE4A0').length + textOps(pairedOps, '\uE4A1').length,
		).toBe(1);
		expect(textOps(pairedOps, '\uE4C0')).toHaveLength(1);

		const tabOnly = await renderedScore(doc, {
			showNotation: false,
			showTabs: true,
		});
		const tabOnlyOps = tabOnly.stage.engravings.at(-1)?.ops ?? [];
		expect(textOps(tabOnlyOps, 'P.M.')).toHaveLength(1);
		expect(textOps(tabOnlyOps, 'Slap')).toHaveLength(1);
		expect(textOps(tabOnlyOps, '\uE610')).toHaveLength(1);
		expect(textOps(tabOnlyOps, '\uE4A0')).toHaveLength(1);
		expect(textOps(tabOnlyOps, '\uE4C0')).toHaveLength(1);
	});
});

const TAB_ATTRIBUTES = `
  <attributes>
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

const PAIRED_ATTRIBUTES = `
  <attributes>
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

function must<T>(value: T | undefined): T {
	if (value === undefined) {
		throw new Error('expected value');
	}
	return value;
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

function translateTab(measures: string, opts: TranslateTabOptions = {}) {
	const score = new MDOMParser().parseFromString(wrapScore(measures)).score;
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const translator = new TabVoiceTranslator(
		durations,
		reader,
		opts.tabStemPlacement ?? 'none',
	);
	const measure = score.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('missing measure');
	}
	const voice = reader.staffVoices(measure, '1')[0];
	if (!voice) {
		throw new Error('missing voice');
	}
	return translator.tickables(voice.chords, null, {
		tabOnly: opts.tabOnly ?? false,
	}) as TabNote[];
}

interface TranslateTabOptions {
	tabOnly?: boolean;
	tabStemPlacement?: Config['tabStemPlacement'];
}
