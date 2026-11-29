import { beforeEach, describe, expect, it } from 'bun:test';
import { MDOMParser, MDocument, MXLSerializer } from '@stringsync/mdom';
import { DefaultScoreParser } from './default-score-parser';

describe('DefaultScoreParser', () => {
	let parser: DefaultScoreParser;

	beforeEach(() => {
		parser = new DefaultScoreParser();
	});

	it('reuses an editor-owned document and its note identities across parses', async () => {
		const document = MDocument.empty();
		const note = document.score
			.addPart()
			.addMeasure()
			.getOrCreateVoice('1')
			.addNote({ step: 'C', octave: 4, type: 'quarter' });
		expect(await parser.parse(document)).toBe(document);
		note.setPitch({ step: 'D', octave: 4 });
		const reparsed = await parser.parse(document);
		expect(reparsed.score.parts[0]?.measures[0]?.notes[0]).toBe(note);
		expect(reparsed.score.parts[0]?.measures[0]?.notes[0]?.pitch?.step).toBe(
			'D',
		);
	});

	it('parses a MusicXML string into a document', async () => {
		const mdoc = await parser.parse(XML);
		expect(mdoc.score.parts).toHaveLength(1);
		expect(mdoc.score.parts[0]?.measures).toHaveLength(1);
	});

	it('leaves a chain-middle slur written start-before-stop paired to its neighbors', async () => {
		const mdoc = await parser.parse(CHAIN_XML);
		const notes = mdoc.score.parts[0]?.measures[0]?.notes ?? [];
		const partners = notes.map((note) =>
			note.slurs.map((slur) => {
				const octave = slur.partner?.note.pitch?.octave;
				return `${slur.slurType}->${octave ?? 'none'}`;
			}),
		);
		expect(partners).toEqual([
			['start->5'],
			['start->6', 'stop->4'],
			['stop->5'],
		]);
	});

	it('rejects input that is not a string, Blob or MDocument', async () => {
		await expect(parser.parse(42 as unknown as string)).rejects.toThrow(
			new TypeError('render: input is not a string, Blob or MDocument'),
		);
	});
	it('regroups a timewise score as partwise', async () => {
		const mdoc = await parser.parse(TIMEWISE_XML);
		expect(mdoc.root.tag).toBe('score-partwise');
		expect(mdoc.score.parts.map((part) => part.measures.length)).toEqual([
			2, 2,
		]);
		expect(
			mdoc.score.parts[0]?.measures.map((m) => m.getAttribute('number')),
		).toEqual(['1', '2']);
		expect(mdoc.score.parts[1]?.measures[1]?.notes[0]?.pitch?.step).toBe('G');
	});

	it('inflates a compressed partwise .mxl Blob', async () => {
		const blob = await toMxlBlob(XML);
		const mdoc = await parser.parse(blob);
		expect(mdoc.root.tag).toBe('score-partwise');
		expect(mdoc.score.parts).toHaveLength(1);
		expect(mdoc.score.parts[0]?.measures).toHaveLength(1);
		expect(mdoc.score.parts[0]?.measures[0]?.notes[0]?.pitch?.step).toBe('C');
	});

	it('inflates a compressed timewise .mxl Blob and regroups it as partwise', async () => {
		const blob = await toMxlBlob(TIMEWISE_XML);
		const mdoc = await parser.parse(blob);
		expect(mdoc.root.tag).toBe('score-partwise');
		expect(mdoc.score.parts.map((part) => part.id)).toEqual(['P1', 'P2']);
		expect(mdoc.score.parts[0]?.measures[1]?.notes[0]?.pitch?.step).toBe('D');
		expect(mdoc.score.parts[1]?.measures[1]?.notes[0]?.pitch?.step).toBe('G');
	});

	it('rejects a corrupt .mxl Blob', async () => {
		const corrupt = new Blob(['not a zip archive'], {
			type: 'application/vnd.recordare.musicxml',
		});
		await expect(parser.parse(corrupt)).rejects.toThrow();
	});

	it('preserves header metadata, measure attributes, and out-of-order parts in timewise scores', async () => {
		const mdoc = await parser.parse(TIMEWISE_EDGE_XML);
		expect(mdoc.root.tag).toBe('score-partwise');
		expect(mdoc.root.getAttribute('version')).toBe('4.0');
		expect(mdoc.root.child('movement-title')?.text).toBe('Duet & Trio');
		expect(mdoc.score.parts.map((part) => part.id)).toEqual(['P1', 'P2', 'P3']);

		// Every part's measure inherits the timewise <measure>'s attributes.
		const p1 = mdoc.score.parts[0];
		const p2 = mdoc.score.parts[1];
		const p3 = mdoc.score.parts[2];
		expect(
			p1?.measures.map((m) => ({
				number: m.getAttribute('number'),
				implicit: m.getAttribute('implicit'),
				width: m.getAttribute('width'),
			})),
		).toEqual([
			{ number: '0', implicit: 'yes', width: '120' },
			{ number: '1', implicit: null, width: '240' },
		]);
		expect(p2?.measures[0]?.getAttribute('implicit')).toBe('yes');
		expect(p2?.measures[1]?.getAttribute('width')).toBe('240');

		// P2 appeared after P1 in measure 0 and before P1 in measure 1; P3 only entered in measure 1.
		expect(p1?.measures.map((m) => m.notes[0]?.pitch?.step)).toEqual([
			'C',
			'D',
		]);
		expect(p2?.measures.map((m) => m.notes[0]?.pitch?.step)).toEqual([
			'E',
			'F',
		]);
		expect(p3?.measures.map((m) => m.getAttribute('number'))).toEqual(['1']);
		expect(p3?.measures[0]?.notes[0]?.pitch?.step).toBe('A');
	});
});

async function toMxlBlob(xml: string): Promise<Blob> {
	const raw = new MDOMParser().parseFromString(xml);
	return new MXLSerializer().serializeToBlob(raw);
}

const TIMEWISE_EDGE_XML = `<?xml version="1.0"?>
<score-timewise version="4.0">
  <movement-title>Duet &amp; Trio</movement-title>
  <part-list>
    <score-part id="P1"><part-name>Violin</part-name></score-part>
    <score-part id="P2"><part-name>Viola</part-name></score-part>
    <score-part id="P3"><part-name>Cello</part-name></score-part>
  </part-list>
  <measure number="0" implicit="yes" width="120">
    <part id="P1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note></part>
    <part id="P2"><attributes><divisions>1</divisions></attributes><note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note></part>
  </measure>
  <measure number="1" width="240">
    <part id="P2"><note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></part>
    <part id="P1"><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></part>
    <part id="P3"><attributes><divisions>1</divisions></attributes><note><pitch><step>A</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></part>
  </measure>
</score-timewise>`;

const TIMEWISE_XML = `<?xml version="1.0"?>
<score-timewise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>A</part-name></score-part>
    <score-part id="P2"><part-name>B</part-name></score-part>
  </part-list>
  <measure number="1">
    <part id="P1"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></part>
    <part id="P2"><note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></part>
  </measure>
  <measure number="2">
    <part id="P1"><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></part>
    <part id="P2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></part>
  </measure>
</score-timewise>`;

const XML = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

// C4 -> C5 -> C6, where the middle note ends one slur and starts another but writes the
// start FIRST: the exporter ordering (Guitar Pro, Finale) that mdom used to self-pair into
// a zero-length span, leaving the first note's start to reach all the way to the third and
// bow one long arc over the middle one. mdom 0.2.4 pairs it; this is the regression guard,
// since the symptom only ever showed up as a wrong arc in a screenshot.
const CHAIN_XML = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><slur type="start"/></notations></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><slur type="start"/><slur type="stop"/></notations></note>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><slur type="stop"/></notations></note>
    </measure>
  </part>
</score-partwise>`;
