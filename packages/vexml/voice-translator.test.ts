import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { GraceNoteGroup, StaveNote } from 'vexflow/core';
import { AfterGraceGroup } from './after-grace-group';
import { BarlineTranslator } from './barline-translator';
import { ChordTranslator } from './chord-translator';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { GraceHostGhostNote } from './grace-host-ghost-note';
import { NotationTranslator } from './notation-translator';
import { ScoreReader } from './score-reader';
import { VoiceTranslator } from './voice-translator';

describe('VoiceTranslator cross-staff grace notes', () => {
	it('places separate cross-staff grace groups on their own main-note beats', () => {
		const { reader, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><grace slash="no"/><pitch><step>G</step><octave>5</octave></pitch><voice>1</voice><type>16th</type><staff>2</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><grace slash="no"/><pitch><step>G</step><octave>5</octave></pitch><voice>1</voice><type>16th</type><staff>2</staff><beam number="1">begin</beam><beam number="2">begin</beam></note>
      <note><grace slash="no"/><pitch><step>A</step><octave>5</octave></pitch><voice>1</voice><type>16th</type><staff>2</staff><beam number="1">end</beam><beam number="2">end</beam></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><rest measure="yes"/><duration>16</duration><voice>2</voice><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`);
		const voice = reader.staffVoices(measure, '2')[0];
		if (!voice) {
			throw new Error('expected staff 2 voice 1');
		}
		const tickables = translator.tickables(voice.chords, 'treble', {
			endBeat: 4,
			run: voice.run,
		});
		expect(tickables).toHaveLength(2);
		expect(tickables[0]).toBeInstanceOf(GraceHostGhostNote);
		expect(tickables[1]).toBeInstanceOf(GraceHostGhostNote);

		const group0 = translator.findModifier<GraceNoteGroup>(
			tickables[0] as GraceHostGhostNote,
			GraceNoteGroup.CATEGORY,
		);
		const group1 = translator.findModifier<GraceNoteGroup>(
			tickables[1] as GraceHostGhostNote,
			GraceNoteGroup.CATEGORY,
		);
		expect(group0?.getGraceNotes()).toHaveLength(1);
		expect(group1?.getGraceNotes()).toHaveLength(2);
	});

	it('attaches a beat-1 cross-staff grace to beat 1 rather than a beat-3 local note', () => {
		const { reader, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><grace slash="no"/><pitch><step>B</step><octave>3</octave></pitch><voice>1</voice><type>16th</type><staff>2</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`);
		const voice = reader.staffVoices(measure, '2')[0];
		if (!voice) {
			throw new Error('expected staff 2 voice 1');
		}
		const tickables = translator.tickables(voice.chords, 'bass', {
			endBeat: 4,
			run: voice.run,
		});
		expect(tickables).toHaveLength(2);
		expect(tickables[0]).toBeInstanceOf(GraceHostGhostNote);
		expect(tickables[1]).toBeInstanceOf(StaveNote);

		const ghostGroup = translator.findModifier<GraceNoteGroup>(
			tickables[0] as GraceHostGhostNote,
			GraceNoteGroup.CATEGORY,
		);
		const localGroup = translator.findModifier<GraceNoteGroup>(
			tickables[1] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		expect(ghostGroup?.getGraceNotes()).toHaveLength(1);
		expect(localGroup).toBeUndefined();
	});

	it('attaches a beat-3 cross-staff grace to beat 3 instead of treating it as an after-grace on beat 1', () => {
		const { reader, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>2</staff></note>
      <note><grace slash="no"/><pitch><step>B</step><octave>3</octave></pitch><voice>1</voice><type>16th</type><staff>2</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`);
		const voice = reader.staffVoices(measure, '2')[0];
		if (!voice) {
			throw new Error('expected staff 2 voice 1');
		}
		const tickables = translator.tickables(voice.chords, 'bass', {
			endBeat: 4,
			run: voice.run,
		});
		expect(tickables).toHaveLength(2);
		expect(tickables[0]).toBeInstanceOf(StaveNote);
		expect(tickables[1]).toBeInstanceOf(GraceHostGhostNote);

		const beat1Group = translator.findModifier<GraceNoteGroup>(
			tickables[0] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		const beat3Group = translator.findModifier<GraceNoteGroup>(
			tickables[1] as GraceHostGhostNote,
			GraceNoteGroup.CATEGORY,
		);
		expect(beat1Group).toBeUndefined();
		expect(beat3Group?.getGraceNotes()).toHaveLength(1);
	});

	it('still attaches trailing measure-end graces with no following note as after-graces', () => {
		const { reader, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      <note><grace slash="no"/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
    </measure>
  </part>
</score-partwise>`);
		const voice = reader.staffVoices(measure, '1')[0];
		if (!voice) {
			throw new Error('expected voice 1');
		}
		const tickables = translator.tickables(voice.chords, 'treble', {
			endBeat: 4,
			run: voice.run,
		});
		expect(tickables).toHaveLength(1);
		const group = translator.findModifier<GraceNoteGroup>(
			tickables[0] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		expect(group).toBeInstanceOf(AfterGraceGroup);
	});
});

function makeTranslator() {
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const chords = new ChordTranslator(
		durations,
		new NotationTranslator(reader),
		reader,
	);
	const translator = new VoiceTranslator(
		chords,
		durations,
		new BarlineTranslator(),
		reader,
	);
	return { reader, translator };
}

function parseMeasure(xml: string) {
	const measure = new MDOMParser().parseFromString(xml).score.parts[0]
		?.measures[0];
	if (!measure) {
		throw new Error('expected a measure');
	}
	return measure;
}
