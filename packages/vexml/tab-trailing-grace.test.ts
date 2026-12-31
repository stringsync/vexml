import { describe, expect, test } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import {
	GraceNoteGroup,
	GraceTabNote,
	Modifier,
	type TabNote,
} from 'vexflow/core';
import { AfterGraceGroup } from './after-grace-group';
import { CurveConnectors } from './curve-connectors';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { GraceHostGhostNote } from './grace-host-ghost-note';
import { HammerPullBuilder } from './hammer-pull-builder';
import { ScoreReader } from './score-reader';
import { TabVoiceTranslator } from './tab-voice-translator';

describe('TabVoiceTranslator trailing and ghost-hosted graces', () => {
	test('flushes a trailing grace at the end of a TAB measure onto the last note as an AfterGraceGroup', () => {
		const { tickables, chords, byTabLead, reader } = translateTabMeasure(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><slur type="start" number="1"/><technical><string>3</string><fret>5</fret><hammer-on type="start" number="1">H</hammer-on></technical></notations></note>
        <note><grace/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><notations><slur type="stop" number="1"/><technical><string>3</string><fret>7</fret><hammer-on type="stop" number="1"/></technical></notations></note>
      </measure>`);

		expect(tickables).toHaveLength(4);
		const lastNote = tickables[3];
		const afterGroup = lastNote
			?.getModifiers()
			.find((m): m is AfterGraceGroup => m instanceof AfterGraceGroup);
		expect(afterGroup).toBeInstanceOf(AfterGraceGroup);
		expect(afterGroup?.getPosition()).toBe(Modifier.Position.RIGHT);
		expect(afterGroup?.getGraceNotes()).toHaveLength(1);
		expect(afterGroup?.getGraceNotes()[0]).toBeInstanceOf(GraceTabNote);

		const graceLead = chords[4]?.lead;
		expect(graceLead).toBeDefined();
		expect(graceLead && byTabLead.get(graceLead)).toBeInstanceOf(GraceTabNote);

		const hammerPulls = new HammerPullBuilder(
			new CurveConnectors(reader),
		).build(chords, byTabLead);
		expect(hammerPulls).toHaveLength(1);
	});

	test('keeps leading graces before a struck note unchanged as a left-side GraceNoteGroup', () => {
		const { tickables } = translateTabMeasure(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><grace/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
        <note><grace/><pitch><step>E</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>9</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>`);

		expect(tickables).toHaveLength(2);
		const second = tickables[1];
		const group = second
			?.getModifiers()
			.find((m): m is GraceNoteGroup => m instanceof GraceNoteGroup);
		expect(group).toBeInstanceOf(GraceNoteGroup);
		expect(group).not.toBeInstanceOf(AfterGraceGroup);
		expect(group?.getGraceNotes()).toHaveLength(2);
	});

	test('attaches graces before a rest and before a tied-into held note onto GraceHostGhostNotes', () => {
		const { tickables } = translateTabMeasure(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><tie type="start"/><notations><tied type="start"/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><grace/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><tie type="stop"/><notations><tied type="stop"/><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><grace/><pitch><step>E</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>9</fret></technical></notations></note>
        <note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
      </measure>`);

		expect(tickables).toHaveLength(4);
		expect(tickables[1]).toBeInstanceOf(GraceHostGhostNote);
		expect(tickables[2]).toBeInstanceOf(GraceHostGhostNote);

		const heldGroup = tickables[1]
			?.getModifiers()
			.find((m): m is GraceNoteGroup => m instanceof GraceNoteGroup);
		expect(heldGroup).toBeInstanceOf(GraceNoteGroup);
		expect(heldGroup?.getGraceNotes()).toHaveLength(1);

		const restGroup = tickables[2]
			?.getModifiers()
			.find((m): m is GraceNoteGroup => m instanceof GraceNoteGroup);
		expect(restGroup).toBeInstanceOf(GraceNoteGroup);
		expect(restGroup?.getGraceNotes()).toHaveLength(1);

		const lastNoteGroups = tickables[3]
			?.getModifiers()
			.filter((m) => m instanceof GraceNoteGroup);
		expect(lastNoteGroups).toHaveLength(0);
	});

	test('flushes a trailing grace after a rest onto a GraceHostGhostNote', () => {
		const { tickables } = translateTabMeasure(`
      <measure number="1">
        ${TAB_ATTRIBUTES}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
        <note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>
        <note><grace/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
      </measure>`);

		expect(tickables).toHaveLength(2);
		expect(tickables[1]).toBeInstanceOf(GraceHostGhostNote);
		const afterGroup = tickables[1]
			?.getModifiers()
			.find((m): m is AfterGraceGroup => m instanceof AfterGraceGroup);
		expect(afterGroup).toBeInstanceOf(AfterGraceGroup);
		expect(afterGroup?.getGraceNotes()).toHaveLength(1);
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

function tabScore(measuresXml: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
  <part id="P1">${measuresXml}</part>
</score-partwise>`;
}

function translateTabMeasure(measuresXml: string, measureIndex = 0) {
	const score = new MDOMParser().parseFromString(tabScore(measuresXml)).score;
	const reader = new ScoreReader(new DynamicGlyphs());
	const translator = new TabVoiceTranslator(
		new DurationTranslator(reader),
		reader,
		'none',
	);
	const measure = score.parts[0]?.measures[measureIndex];
	if (!measure) {
		throw new Error(`missing measure ${measureIndex}`);
	}
	const chords = reader.staffVoices(measure, '1')[0]?.chords ?? [];
	const byTabLead = new Map<(typeof chords)[number]['lead'], TabNote>();
	const tickables = translator.tickables(chords, null, {
		record: (lead, tickable) => {
			if ('getPositions' in tickable) {
				byTabLead.set(lead, tickable as TabNote);
			}
		},
	});
	return { score, reader, chords, tickables, byTabLead };
}
