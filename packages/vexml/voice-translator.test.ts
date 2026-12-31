import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import {
	Beam,
	Formatter,
	type GraceNote,
	GraceNoteGroup,
	Stave,
	StaveNote,
	Voice,
} from 'vexflow/core';
import { AfterGraceGroup } from './after-grace-group';
import { AttributedClefNote } from './attributed-clef-note';
import { BarlineTranslator } from './barline-translator';
import { ChordTranslator } from './chord-translator';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { GraceHostGhostNote } from './grace-host-ghost-note';
import { NotationTranslator } from './notation-translator';
import { ScoreReader } from './score-reader';
import { SignatureTranslator } from './signature-translator';
import type { SpannerBuilder } from './spanner-builder';
import type { TabVoiceTranslator } from './tab-voice-translator';
import { VoiceBuilder } from './voice-builder';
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

describe('VoiceTranslator grace notes around mid-bar clef changes', () => {
	it('positions grace notes after a treble-to-bass clef change on bass staff lines', () => {
		const { reader, signatures, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><grace/><pitch><step>C</step><octave>3</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><grace/><pitch><step>D</step><octave>3</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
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
			midClefs: signatures.midClefSpecs(reader.midClefsOf(measure, '1')),
		});
		expect(tickables[1]).toBeInstanceOf(AttributedClefNote);
		const host = tickables[2] as StaveNote;
		const group = translator.findModifier<GraceNoteGroup>(
			host,
			GraceNoteGroup.CATEGORY,
		);
		const graces = (group?.getGraceNotes() ?? []) as GraceNote[];
		expect(graces.map((note) => note.getKeyLine(0))).toEqual([2.5, 3]);
		expect(host.getKeyLine(0)).toBe(3.5);
	});

	it('positions every grace in a group split by a mid-bar clef element in the clef drawn before it', () => {
		const { reader, signatures, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><grace/><pitch><step>A</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><grace/><pitch><step>B</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><grace/><pitch><step>C</step><octave>3</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><grace/><pitch><step>D</step><octave>3</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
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
			midClefs: signatures.midClefSpecs(reader.midClefsOf(measure, '1')),
		});
		expect(tickables[1]).toBeInstanceOf(AttributedClefNote);
		const host = tickables[2] as StaveNote;
		const group = translator.findModifier<GraceNoteGroup>(
			host,
			GraceNoteGroup.CATEGORY,
		);
		const graces = (group?.getGraceNotes() ?? []) as GraceNote[];
		expect(graces.map((note) => note.getKeyLine(0))).toEqual([8.5, 9, 2.5, 3]);
	});

	it('positions grace notes after a bass-to-treble clef change on treble staff lines', () => {
		const { reader, signatures, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <attributes><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><grace/><pitch><step>C</step><octave>5</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><grace/><pitch><step>D</step><octave>5</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`);
		const voice = reader.staffVoices(measure, '1')[0];
		if (!voice) {
			throw new Error('expected voice 1');
		}
		const tickables = translator.tickables(voice.chords, 'bass', {
			endBeat: 4,
			run: voice.run,
			midClefs: signatures.midClefSpecs(reader.midClefsOf(measure, '1')),
		});
		expect(tickables[1]).toBeInstanceOf(AttributedClefNote);
		const host = tickables[2] as StaveNote;
		const group = translator.findModifier<GraceNoteGroup>(
			host,
			GraceNoteGroup.CATEGORY,
		);
		const graces = (group?.getGraceNotes() ?? []) as GraceNote[];
		expect(graces.map((note) => note.getKeyLine(0))).toEqual([3.5, 4]);
		expect(host.getKeyLine(0)).toBe(4.5);
	});

	it('keeps graces without a clef change and measure-end after-graces in their existing clef', () => {
		const { reader, signatures, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><grace/><pitch><step>G</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <note><grace/><pitch><step>C</step><octave>5</octave></pitch><voice>1</voice><type>16th</type></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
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
			midClefs: signatures.midClefSpecs(reader.midClefsOf(measure, '1')),
		});
		const firstGroup = translator.findModifier<GraceNoteGroup>(
			tickables[0] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		const afterGroup = translator.findModifier<GraceNoteGroup>(
			tickables[1] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		expect(
			((firstGroup?.getGraceNotes() ?? []) as GraceNote[]).map((n) =>
				n.getKeyLine(0),
			),
		).toEqual([2]);
		expect(afterGroup).toBeInstanceOf(AfterGraceGroup);
		expect(
			((afterGroup?.getGraceNotes() ?? []) as GraceNote[]).map((n) =>
				n.getKeyLine(0),
			),
		).toEqual([3.5]);
		expect(tickables[2]).toBeInstanceOf(AttributedClefNote);
	});

	it('updates grace clefs for a second voice on the same staff and isolates staves on a grand staff', () => {
		const { reader, signatures, translator } = makeTranslator();
		const twoVoiceMeasure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>
      <note><grace/><pitch><step>C</step><octave>3</octave></pitch><voice>2</voice><type>16th</type></note>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const voice2 = reader.staffVoices(twoVoiceMeasure, '1')[1];
		if (!voice2) {
			throw new Error('expected voice 2');
		}
		const midClefs = signatures.midClefSpecs(
			reader.midClefsOf(twoVoiceMeasure, '1'),
		);
		const v2Tickables = translator.tickables(voice2.chords, 'treble', {
			endBeat: 4,
			run: voice2.run,
			midClefs,
			drawMidClefs: false,
		});
		const v2Group = translator.findModifier<GraceNoteGroup>(
			v2Tickables[1] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		expect(
			((v2Group?.getGraceNotes() ?? []) as GraceNote[]).map((n) =>
				n.getKeyLine(0),
			),
		).toEqual([2.5]);

		const grandStaffMeasure = parseMeasure(`<?xml version="1.0"?>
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
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>
      <note><grace/><pitch><step>C</step><octave>3</octave></pitch><voice>1</voice><type>16th</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>
      <attributes><clef number="2"><sign>G</sign><line>2</line></clef></attributes>
      <note><grace/><pitch><step>C</step><octave>5</octave></pitch><voice>2</voice><type>16th</type><staff>2</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`);
		const staff1Voice = reader.staffVoices(grandStaffMeasure, '1')[0];
		const staff2Voice = reader.staffVoices(grandStaffMeasure, '2')[0];
		if (!staff1Voice || !staff2Voice) {
			throw new Error('expected both grand staff voices');
		}
		const staff1Tickables = translator.tickables(staff1Voice.chords, 'treble', {
			endBeat: 4,
			run: staff1Voice.run,
			midClefs: signatures.midClefSpecs(
				reader.midClefsOf(grandStaffMeasure, '1'),
			),
		});
		const staff2Tickables = translator.tickables(staff2Voice.chords, 'bass', {
			endBeat: 4,
			run: staff2Voice.run,
			midClefs: signatures.midClefSpecs(
				reader.midClefsOf(grandStaffMeasure, '2'),
			),
		});
		const staff1Group = translator.findModifier<GraceNoteGroup>(
			staff1Tickables[2] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		const staff2Group = translator.findModifier<GraceNoteGroup>(
			staff2Tickables[2] as StaveNote,
			GraceNoteGroup.CATEGORY,
		);
		expect(
			((staff1Group?.getGraceNotes() ?? []) as GraceNote[]).map((n) =>
				n.getKeyLine(0),
			),
		).toEqual([2.5]);
		expect(
			((staff2Group?.getGraceNotes() ?? []) as GraceNote[]).map((n) =>
				n.getKeyLine(0),
			),
		).toEqual([3.5]);
	});
});

describe('VoiceTranslator inline clef clearance', () => {
	const formatGap = (
		tickables: ReturnType<VoiceTranslator['tickables']>,
		extraWidth: number,
	) => {
		const stave = new Stave(0, 0, 500);
		const voice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
		voice.addTickables(tickables);
		for (const tickable of tickables) {
			tickable.setStave(stave);
		}
		const formatter = new Formatter().joinVoices([voice]);
		const minWidth = formatter.preCalculateMinTotalWidth([voice]);
		formatter.format([voice], minWidth + extraWidth);
		const clefIndex = tickables.findIndex(
			(t) => t instanceof AttributedClefNote,
		);
		const clefNote = tickables[clefIndex] as AttributedClefNote;
		const nextNote = tickables[clefIndex + 1] as StaveNote;
		const clefInkRight =
			clefNote.getAbsoluteX() + clefNote.getClef().getWidth();
		const noteheadLeft = nextNote.getNoteHeadBeginX();
		return noteheadLeft - clefInkRight;
	};

	const midClefGap = (
		initialClef: 'treble' | 'bass',
		initialSign: string,
		initialLine: number,
		midSign: string,
		midLine: number,
		step: string,
		octave: number,
		extraWidth: number,
	) => {
		const { reader, signatures, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>${initialSign}</sign><line>${initialLine}</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <attributes><clef><sign>${midSign}</sign><line>${midLine}</line></clef></attributes>
      <note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const voice = reader.staffVoices(measure, '1')[0];
		if (!voice) {
			throw new Error('expected voice 1');
		}
		const tickables = translator.tickables(voice.chords, initialClef, {
			endBeat: 4,
			run: voice.run,
			midClefs: signatures.midClefSpecs(reader.midClefsOf(measure, '1')),
		});
		return formatGap(tickables, extraWidth);
	};

	it('keeps at least a half-space gap after a mid-bar treble clef in tight and wide systems', () => {
		expect(
			midClefGap('bass', 'F', 4, 'G', 2, 'E', 5, 0),
		).toBeGreaterThanOrEqual(5);
		expect(
			midClefGap('bass', 'F', 4, 'G', 2, 'E', 5, 120),
		).toBeGreaterThanOrEqual(5);
	});

	it('keeps at least a half-space gap after a mid-bar bass clef in tight and wide systems', () => {
		expect(
			midClefGap('treble', 'G', 2, 'F', 4, 'E', 3, 0),
		).toBeGreaterThanOrEqual(5);
		expect(
			midClefGap('treble', 'G', 2, 'F', 4, 'E', 3, 120),
		).toBeGreaterThanOrEqual(5);
	});

	it('keeps at least a half-space gap after a mid-bar C clef in tight and wide systems', () => {
		expect(
			midClefGap('treble', 'G', 2, 'C', 3, 'C', 4, 0),
		).toBeGreaterThanOrEqual(5);
		expect(
			midClefGap('treble', 'G', 2, 'C', 3, 'C', 4, 120),
		).toBeGreaterThanOrEqual(5);
	});

	it('keeps clearance across two voices, a grand staff, and grace notes after the clef', () => {
		const { reader, signatures, translator } = makeTranslator();
		const twoVoiceMeasure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><grace/><pitch><step>D</step><octave>3</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const [v1, v2] = reader.staffVoices(twoVoiceMeasure, '1');
		if (!v1 || !v2) {
			throw new Error('expected two voices');
		}
		const midClefs = signatures.midClefSpecs(
			reader.midClefsOf(twoVoiceMeasure, '1'),
		);
		const v1Tickables = translator.tickables(v1.chords, 'treble', {
			endBeat: 4,
			run: v1.run,
			midClefs,
			drawMidClefs: true,
		});
		const v2Tickables = translator.tickables(v2.chords, 'treble', {
			endBeat: 4,
			run: v2.run,
			midClefs,
			drawMidClefs: false,
		});
		expect(v2Tickables.some((t) => t instanceof AttributedClefNote)).toBe(
			false,
		);
		expect(formatGap(v1Tickables, 0)).toBeGreaterThanOrEqual(5);

		const grandStaffMeasure = parseMeasure(`<?xml version="1.0"?>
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
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>
      <attributes><clef number="2"><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`);
		const s1 = reader.staffVoices(grandStaffMeasure, '1')[0];
		const s2 = reader.staffVoices(grandStaffMeasure, '2')[0];
		if (!s1 || !s2) {
			throw new Error('expected both grand staff voices');
		}
		const s1Tickables = translator.tickables(s1.chords, 'treble', {
			endBeat: 4,
			run: s1.run,
			midClefs: signatures.midClefSpecs(
				reader.midClefsOf(grandStaffMeasure, '1'),
			),
		});
		const s2Tickables = translator.tickables(s2.chords, 'bass', {
			endBeat: 4,
			run: s2.run,
			midClefs: signatures.midClefSpecs(
				reader.midClefsOf(grandStaffMeasure, '2'),
			),
		});
		expect(formatGap(s1Tickables, 0)).toBeGreaterThanOrEqual(5);
		expect(formatGap(s2Tickables, 0)).toBeGreaterThanOrEqual(5);
	});

	it('does not add inline clef clearance for barline clefs', () => {
		const { reader, signatures, translator } = makeTranslator();
		const measure = parseMeasure(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);
		const voice = reader.staffVoices(measure, '1')[0];
		if (!voice) {
			throw new Error('expected voice 1');
		}
		const tickables = translator.tickables(voice.chords, 'bass', {
			endBeat: 4,
			run: voice.run,
			midClefs: signatures.midClefSpecs(reader.midClefsOf(measure, '1')),
		});
		expect(tickables.some((t) => t instanceof AttributedClefNote)).toBe(false);
		expect(tickables).toHaveLength(1);
	});
});

function makeTranslator() {
	const reader = new ScoreReader(new DynamicGlyphs());
	const signatures = new SignatureTranslator();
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
	return { reader, signatures, translator };
}

function parseMeasure(xml: string) {
	const measure = new MDOMParser().parseFromString(xml).score.parts[0]
		?.measures[0];
	if (!measure) {
		throw new Error('expected a measure');
	}
	return measure;
}

function buildFormattedStaff(
	xml: string,
	staffNumber: string,
	clef: string,
	measureIndex = 0,
) {
	const { reader, signatures, translator } = makeTranslator();
	const measure = new MDOMParser().parseFromString(xml).score.parts[0]
		?.measures[measureIndex];
	if (!measure) {
		throw new Error(`expected measure ${measureIndex}`);
	}
	const voices = reader.staffVoices(measure, staffNumber);
	const midClefs = signatures.midClefSpecs(
		reader.midClefsOf(measure, staffNumber),
	);
	const builder = new VoiceBuilder(
		translator,
		{} as TabVoiceTranslator,
		reader,
		{
			buildBeams: () => [],
			buildTuplets: () => [],
		} as unknown as SpannerBuilder,
		{
			softmaxFactor: 100,
			octaveShiftByNote: new Map(),
			byLead: new Map(),
			byTabLead: new Map(),
			byTabGhost: new Map(),
		},
	);
	const stave = new Stave(0, 0, 500);
	stave.addClef(clef);
	const pending = builder.buildNotes(stave, 0, voices, clef, {
		meterFloor: 4,
		midClefs,
	});
	new Formatter().joinVoices(pending.vexVoices).format(pending.vexVoices, 400);
	for (const voice of pending.vexVoices) {
		for (const tickable of voice.getTickables()) {
			tickable.setStave(stave);
		}
	}
	return pending.vexVoices.map((v) => v.getTickables());
}

describe('VoiceBuilder mid-bar clefs across voices', () => {
	it('draws a second-voice mid-bar clef before its note under a whole note and under halves', () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>8</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef number="1"><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>32</duration></backup>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
      <attributes><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>32</duration></backup>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
      <attributes><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;

		const [bar1V1, bar1V2] = buildFormattedStaff(xml, '1', 'treble', 0);
		if (!bar1V1 || !bar1V2) {
			throw new Error('expected two voices in bar 1');
		}
		const bar1Clefs = [...bar1V1, ...bar1V2].filter(
			(t) => t instanceof AttributedClefNote,
		);
		expect(bar1Clefs).toHaveLength(2);
		expect(bar1V1.filter((t) => t instanceof AttributedClefNote)).toHaveLength(
			0,
		);
		const bar1V2Notes = bar1V2.filter((t) => t instanceof StaveNote);
		expect(bar1Clefs[0]?.getAbsoluteX()).toBeLessThan(
			bar1V2Notes[2]?.getAbsoluteX() ?? 0,
		);
		expect(bar1Clefs[0]?.getAbsoluteX()).toBeGreaterThan(
			bar1V2Notes[1]?.getAbsoluteX() ?? Infinity,
		);
		expect(bar1Clefs[1]?.getAbsoluteX()).toBeLessThan(
			bar1V2Notes[3]?.getAbsoluteX() ?? 0,
		);
		expect(bar1Clefs[1]?.getAbsoluteX()).toBeGreaterThan(
			bar1V2Notes[2]?.getAbsoluteX() ?? Infinity,
		);

		const [bar2V1, bar2V2] = buildFormattedStaff(xml, '1', 'treble', 1);
		if (!bar2V1 || !bar2V2) {
			throw new Error('expected two voices in bar 2');
		}
		const bar2AllClefs = [...bar2V1, ...bar2V2].filter(
			(t) => t instanceof AttributedClefNote,
		);
		expect(bar2AllClefs).toHaveLength(2);
		const bar2V1Clefs = bar2V1.filter((t) => t instanceof AttributedClefNote);
		const bar2V2Clefs = bar2V2.filter((t) => t instanceof AttributedClefNote);
		expect(bar2V2Clefs).toHaveLength(1);
		expect(bar2V1Clefs).toHaveLength(1);
		const bar2V2Notes = bar2V2.filter((t) => t instanceof StaveNote);
		expect(bar2V2Clefs[0]?.getAbsoluteX()).toBeLessThan(
			bar2V2Notes[1]?.getAbsoluteX() ?? 0,
		);
		expect(bar2V2Clefs[0]?.getAbsoluteX()).toBeGreaterThan(
			bar2V2Notes[0]?.getAbsoluteX() ?? Infinity,
		);
		expect(bar2V1Clefs[0]?.getAbsoluteX()).toBeLessThan(
			bar2V2Notes[2]?.getAbsoluteX() ?? 0,
		);
		expect(bar2V1Clefs[0]?.getAbsoluteX()).toBeGreaterThan(
			bar2V2Notes[1]?.getAbsoluteX() ?? Infinity,
		);
	});

	it('places a mid-bar clef in the third voice, a voice starting on another staff, and a grand staff', () => {
		const threeVoiceXml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>3</voice><type>quarter</type></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><voice>3</voice><type>quarter</type></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>3</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;

		const [v1, v2, v3] = buildFormattedStaff(threeVoiceXml, '1', 'treble');
		if (!v1 || !v2 || !v3) {
			throw new Error('expected three voices');
		}
		expect(v1.filter((t) => t instanceof AttributedClefNote)).toHaveLength(0);
		expect(v2.filter((t) => t instanceof AttributedClefNote)).toHaveLength(0);
		const v3Clefs = v3.filter((t) => t instanceof AttributedClefNote);
		expect(v3Clefs).toHaveLength(1);
		const v3Notes = v3.filter((t) => t instanceof StaveNote);
		expect(v3Clefs[0]?.getAbsoluteX()).toBeLessThan(
			v3Notes[1]?.getAbsoluteX() ?? 0,
		);

		const crossStaffXml = `<?xml version="1.0"?>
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
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>
      <attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;

		const [csV1, csV2] = buildFormattedStaff(crossStaffXml, '1', 'treble');
		if (!csV1 || !csV2) {
			throw new Error('expected two voices on staff 1');
		}
		expect(csV1.filter((t) => t instanceof AttributedClefNote)).toHaveLength(0);
		const csClefs = csV2.filter((t) => t instanceof AttributedClefNote);
		expect(csClefs).toHaveLength(1);
		const csV2Notes = csV2.filter((t) => t instanceof StaveNote);
		expect(csClefs[0]?.getAbsoluteX()).toBeLessThan(
			csV2Notes[0]?.getAbsoluteX() ?? 0,
		);

		const grandStaffXml = `<?xml version="1.0"?>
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
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
      <attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>3</voice><type>whole</type><staff>2</staff></note>
      <backup><duration>16</duration></backup>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>8</duration><voice>4</voice><type>half</type><staff>2</staff></note>
      <attributes><clef number="2"><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>4</voice><type>half</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

		const [gs1V1, gs1V2] = buildFormattedStaff(grandStaffXml, '1', 'treble');
		const [gs2V1, gs2V2] = buildFormattedStaff(grandStaffXml, '2', 'bass');
		if (!gs1V1 || !gs1V2 || !gs2V1 || !gs2V2) {
			throw new Error('expected two voices on each grand staff');
		}
		expect(gs1V1.filter((t) => t instanceof AttributedClefNote)).toHaveLength(
			0,
		);
		expect(gs1V2.filter((t) => t instanceof AttributedClefNote)).toHaveLength(
			1,
		);
		expect(gs2V1.filter((t) => t instanceof AttributedClefNote)).toHaveLength(
			0,
		);
		expect(gs2V2.filter((t) => t instanceof AttributedClefNote)).toHaveLength(
			1,
		);
	});

	it('keeps voice-1 and barline clefs on voice 1', () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <attributes><clef><sign>G</sign><line>2</line></clef></attributes>
      <backup><duration>16</duration></backup>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;

		const [v1, v2] = buildFormattedStaff(xml, '1', 'treble');
		if (!v1 || !v2) {
			throw new Error('expected two voices');
		}
		const v1Clefs = v1.filter((t) => t instanceof AttributedClefNote);
		expect(v1Clefs).toHaveLength(2);
		expect(v2.filter((t) => t instanceof AttributedClefNote)).toHaveLength(0);
		const v1Notes = v1.filter((t) => t instanceof StaveNote);
		expect(v1Clefs[0]?.getAbsoluteX()).toBeLessThan(
			v1Notes[1]?.getAbsoluteX() ?? 0,
		);
		expect(v1Clefs[1]?.getAbsoluteX()).toBeGreaterThan(
			v1Notes[1]?.getAbsoluteX() ?? Infinity,
		);
	});
});

describe('VoiceTranslator grace beaming and slashes', () => {
	function formatMeasureVoices(xml: string) {
		const { reader, translator } = makeTranslator();
		const measure = parseMeasure(xml);
		const voice = reader.staffVoices(measure, '1')[0];
		if (!voice) {
			throw new Error('expected staff 1 voice 1');
		}
		const tickables = translator.tickables(voice.chords, 'treble', {
			endBeat: 4,
			run: voice.run,
		});
		const stave = new Stave(0, 40, 400);
		for (const tickable of tickables) {
			tickable.setStave(stave);
		}
		const vfVoice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
		vfVoice.addTickables(tickables);
		new Formatter().joinVoices([vfVoice]).format([vfVoice], 300);
		return { translator, tickables };
	}

	it('splits two beamed grace groups before one note so each group draws one slash', () => {
		const { translator, tickables } = formatMeasureVoices(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><grace slash="yes"/><pitch><step>D</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
      <note><grace slash="yes"/><pitch><step>E</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>
      <note><grace slash="yes"/><pitch><step>F</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
      <note><grace slash="yes"/><pitch><step>G</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);

		const host = tickables[0] as StaveNote;
		const group = translator.findModifier<GraceNoteGroup>(
			host,
			GraceNoteGroup.CATEGORY,
		);
		if (!group) {
			throw new Error('expected GraceNoteGroup');
		}
		const elements = group.getLayoutElements();
		const graces = group.getGraceNotes() as GraceNote[];
		const beams = elements.filter((el): el is Beam => el instanceof Beam);
		expect(graces).toHaveLength(4);
		expect(beams).toHaveLength(2);
		expect(beams[0]?.notes).toEqual(graces.slice(0, 2));
		expect(beams[1]?.notes).toEqual(graces.slice(2, 4));
		expect(graces.map((g) => g.getSlash() !== undefined)).toEqual([
			true,
			false,
			true,
			false,
		]);
	});

	it('draws one slash on a beamed after-grace group and keeps individual slashes on unbeamed neighbouring graces', () => {
		const { tickables } = formatMeasureVoices(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><grace slash="yes"/><pitch><step>F</step><octave>5</octave></pitch><voice>1</voice><type>quarter</type></note>
      <note><grace slash="yes"/><pitch><step>G</step><octave>5</octave></pitch><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      <note><grace slash="yes"/><pitch><step>G</step><octave>5</octave></pitch><voice>1</voice><type>16th</type><beam number="1">begin</beam><beam number="2">begin</beam></note>
      <note><grace slash="yes"/><pitch><step>F</step><octave>5</octave></pitch><voice>1</voice><type>16th</type><beam number="1">end</beam><beam number="2">end</beam></note>
    </measure>
  </part>
</score-partwise>`);

		const host = tickables[0] as StaveNote;
		const groups = host
			.getModifiers()
			.filter((m): m is GraceNoteGroup => m instanceof GraceNoteGroup);
		const leading = groups.find((g) => !(g instanceof AfterGraceGroup));
		const trailing = groups.find((g) => g instanceof AfterGraceGroup);
		if (!leading || !trailing) {
			throw new Error('expected leading and trailing grace groups');
		}
		leading.getLayoutElements();
		trailing.getLayoutElements();

		const unbeamed = leading.getGraceNotes() as GraceNote[];
		expect(unbeamed.map((g) => g.getSlash() !== undefined)).toEqual([
			true,
			true,
		]);

		const after = trailing.getGraceNotes() as GraceNote[];
		expect(after.map((g) => g.getSlash() !== undefined)).toEqual([true, false]);
	});
});
