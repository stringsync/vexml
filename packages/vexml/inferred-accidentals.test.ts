import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { Accidental, StaveNote } from 'vexflow/core';
import { ChordTranslator } from './chord-translator';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { NotationTranslator } from './notation-translator';
import { ScoreReader } from './score-reader';
import { keyAltersOf } from './signature-translator';

describe('supports accidental=no inference', () => {
	it('infers accidentals from pitch alter, suppresses same-octave repeats, and resets at barlines', () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <identification>
    <encoding>
      <supports element="accidental" type="no"/>
    </encoding>
  </identification>
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>G</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

		const [m1, m2] = translateAll(xml);
		// M1: E5 (none), F#5 (#), F#5 (suppressed), G#5 (#)
		expect(m1?.[0]).toEqual([[], ['#'], [], ['#']]);
		// M2: F#5 (reset -> #), F5 (natural), F#4 (different octave -> #), F#5 (restored -> #)
		expect(m2?.[0]).toEqual([['#'], ['n'], ['#'], ['#']]);
	});

	it('respects active key signature and mid-measure key changes', () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <identification>
    <encoding>
      <supports element="accidental" type="no"/>
    </encoding>
  </identification>
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>1</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <attributes><key><fifths>-1</fifths></key></attributes>
      <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

		const [m1] = translateAll(xml);
		// G major: F#5 in key (none), F5 natural (n); mid-bar F major: Bb4 in key (none), F#5 (#)
		expect(m1?.[0]).toEqual([[], ['n'], [], ['#']]);
	});

	it('shares bar-local state across voices on the same staff and includes grace notes', () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <identification>
    <encoding>
      <supports element="accidental" type="no"/>
    </encoding>
  </identification>
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>2</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><grace/><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

		const [m1] = translateAll(xml);
		// Voice 1: grace F#5 (#), main F#5 (suppressed), G5 (none)
		expect(m1?.[0]).toEqual([['#'], [], []]);
		// Voice 2: C4 (none), beat-2 F5 natural cancels voice 1's F#5 (n)
		expect(m1?.[1]).toEqual([[], ['n']]);
	});

	it('skips tied-into notes inside a system and does not carry cross-bar ties to later notes', () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <identification>
    <encoding>
      <supports element="accidental" type="no"/>
    </encoding>
  </identification>
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>2</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><tie type="start"/><notations><tied type="start"/></notations></note>
    </measure>
    <measure number="2">
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><tie type="stop"/><notations><tied type="stop"/></notations></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

		const [m1, m2] = translateAll(xml);
		expect(m1?.[0]).toEqual([[], ['#']]);
		// Beat 0 tied-into F#5 omits sign; beat 1 re-struck F#5 prints # after barline reset.
		expect(m2?.[0]).toEqual([[], ['#']]);
	});

	it('infers the new accidental on an enharmonic tie and updates bar-local state', () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <identification>
    <encoding>
      <supports element="accidental" type="no"/>
    </encoding>
  </identification>
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>3</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><tie type="start"/><notations><tied type="start"/></notations></note>
      <note><pitch><step>G</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><tie type="stop"/><notations><tied type="stop"/></notations></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

		const [m1] = translateAll(xml);
		expect(m1?.[0]).toEqual([['#'], ['b'], ['n']]);
	});

	it('does not infer plain accidentals when supports accidental=no is absent or attribute-scoped', () => {
		const withoutSupports = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

		const attributeScoped = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <identification>
    <encoding>
      <supports element="accidental" attribute="cautionary" type="no"/>
    </encoding>
  </identification>
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

		expect(translateAll(withoutSupports)[0]?.[0]).toEqual([[]]);
		expect(translateAll(attributeScoped)[0]?.[0]).toEqual([[]]);
	});
});

function translateAll(xml: string, opensSystemMeasures = new Set<number>()) {
	const score = new MDOMParser().parseFromString(xml).score;
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const translator = new ChordTranslator(
		durations,
		new NotationTranslator(reader),
		reader,
	);
	const measures = score.parts[0]?.measures ?? [];
	return measures.map((measure, measureIndex) => {
		const opensSystem = opensSystemMeasures.has(measureIndex);
		const keyAlters = keyAltersOf(measure.getKey('1'));
		const voices = reader.staffVoices(measure, '1');
		return voices.map((voice) =>
			voice.chords.map((chord, chordIndex) => {
				const note = translator.staveNote(chord, 'treble', {
					opensSystem: opensSystem && chordIndex === 0,
					keyAlters: opensSystem && chordIndex === 0 ? keyAlters : undefined,
				});
				return accidentalTypes(note);
			}),
		);
	});
}

function accidentalTypes(note: StaveNote): string[] {
	return (note.getModifiersByType('Accidental') as Accidental[]).map(
		(acc) => acc.type,
	);
}
