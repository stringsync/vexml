import { describe, expect, it } from 'bun:test';
import { MDOMParser, type Measure, type Note } from '@stringsync/mdom';
import {
	Accidental,
	Dot,
	type Element,
	Metrics,
	Modifier,
	NoteHead,
	Ornament,
	Parenthesis,
	Registry,
	Stave,
	StaveNote,
	Stem,
	VexFlow,
} from 'vexflow/core';
import { Appearance } from './appearance';
import { BarlineTranslator } from './barline-translator';
import { ChordParenthesis } from './chord-parenthesis';
import { ChordTranslator } from './chord-translator';
import {
	CUE_HEAD_SCALE,
	GRACE_CUE_HEAD_SCALE,
	LARGE_HEAD_SCALE,
} from './cue-note';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { NotationTranslator } from './notation-translator';
import { ScoreReader } from './score-reader';
import { SpannerBuilder } from './spanner-builder';
import { StaveOrnament } from './stave-ornament';
import { TabVoiceTranslator } from './tab-voice-translator';
import { VexmlStaveNote } from './vexml-stave-note';
import { VoiceBuilder } from './voice-builder';
import { VoiceTranslator } from './voice-translator';

describe('ChordTranslator', () => {
	it('builds each note’s heads only in vexflow’s constructor, beamed or not', () => {
		// vexflow registers every element it creates with the default registry, in creation
		// order: a note's heads follow it, and a head rebuilt later lands after some note
		// and pushes that note past its constructor's one build.
		const registry = new CreationOrder();
		Registry.enableDefaultRegistry(registry);
		try {
			const measure = parse(XML);
			const { builder, byLead } = makeBuilder();
			const reader = new ScoreReader(new DynamicGlyphs());
			builder.planStems(measure, ['1', '2']);
			const pending = ['1', '2'].map((staff, row) =>
				builder.buildNotes(
					new Stave(0, 0, 400),
					row,
					reader.staffVoices(measure, staff),
					staff === '1' ? 'treble' : 'bass',
					{},
				),
			);
			builder.buildPartBeams(pending);

			expect(pending.flatMap((p) => p.beams)).toHaveLength(5);
			// One build per note, the constructor's own: its setStemDirection (or autoStem)
			// resets the note, building a head per key.
			const heads = registry.headsByNote();
			expect(
				[...heads].map(([note, count]) => count / note.keys.length),
			).toEqual([...heads].map(() => 1));
			expect(heads.size).toBe(byLead.size);
			// The beams still point where vexflow's auto-stemming would: the high group down, and
			// the slash head survived it.
			const slash = [...byLead.values()][1];
			expect(slash?.getStemDirection()).toBe(Stem.DOWN);
			expect(slash?.noteHeads[0]?.getText()).toBe('\uE100');
		} finally {
			Registry.disableDefaultRegistry();
		}
	});

	it('circles half and whole cross noteheads unless filled is set explicitly', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const xMeasure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><notehead>x</notehead></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><notehead>x</notehead></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><notehead>x</notehead></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><notehead filled="yes">x</notehead></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><notehead filled="no">x</notehead></note>
    </measure>
  </part>
</score-partwise>`);
		const glyphs = xMeasure.notes.map((n) => {
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{},
			);
			return sn.noteHeads[0]?.getText();
		});
		expect(glyphs).toEqual([
			'\uE0A9', // quarter x -> noteheadXBlack
			'\uE0B3', // half x -> noteheadCircleX
			'\uE0B3', // whole x -> noteheadCircleX
			'\uE0A9', // half x filled="yes" -> noteheadXBlack
			'\uE0A8', // quarter x filled="no" -> noteheadXHalf
		]);
	});

	it('shortens outward stems progressively outside the stave down to 2.5 spaces', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>B</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>E</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type></note>
      <note><pitch><step>A</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type></note>
      <note><pitch><step>F</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type></note>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
    </measure>
  </part>
</score-partwise>`);
		const lengths = measure.notes.map((n) => {
			const defaultStem = n.voice === '1' ? 'up' : 'down';
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{ defaultStem },
			);
			return sn.getStemLength();
		});
		expect(lengths).toEqual([
			35, // F5 up (top line)
			32.5, // G5 up (0.5 above)
			30, // A5 up (1 above)
			27.5, // B5 up (1.5 above)
			25, // C6 up (2 above)
			25, // E6 up (clamped at 2.5)
			35, // E4 down (bottom line)
			32.5, // D4 down (0.5 below)
			30, // C4 down (1 below)
			25, // A3 down (2 below)
			25, // F3 down (clamped at 2.5)
			30, // A5 eighth up
			30, // C6 eighth up (flagged stem floors at 3 so tail clears notehead)
			35, // C6 16th up (2 tails keep full stem)
			35, // C6 beamed eighth (sized by Beam)
		]);
		// Inward ledger-line note in a single voice is not shortened.
		const c6 = measure.notes[4];
		if (!c6) {
			throw new Error('missing C6');
		}
		const inward = chords.staveNote(
			{ lead: c6, notes: [c6], measureBeat: null },
			'treble',
			{},
		);
		expect(inward.getStemDirection()).toBe(Stem.DOWN);
		expect(inward.getStemLength()).toBe(40); // extends to middle line (7 - 3 = 4 spaces)
	});

	it('extends stems for extra flags and adds them on top of middle-line reach on ledger notes', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>16</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>16th</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>32nd</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>64th</type></note>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>16th</type></note>
      <note><pitch><step>E</step><octave>6</octave></pitch><duration>2</duration><voice>1</voice><type>32nd</type></note>
      <note><pitch><step>A</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>16th</type></note>
      <note><pitch><step>F</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>32nd</type></note>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>16th</type><beam number="1">begin</beam></note>
    </measure>
  </part>
</score-partwise>`);
		const lengths = measure.notes.map((n) => {
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{},
			);
			return sn.getStemLength();
		});
		expect(lengths).toEqual([
			35, // G4 eighth (stays 3.5)
			35, // G4 16th (stays 3.5)
			42.5, // G4 32nd (+0.75)
			50, // G4 64th (+1.5)
			40, // C6 16th (reaches middle line)
			57.5, // E6 32nd (reaches middle line + 0.75)
			40, // A3 16th (reaches middle line)
			57.5, // F3 32nd (reaches middle line + 0.75)
			40, // C6 beamed 16th (sized by Beam, keeps middle-line reach)
		]);
	});

	it('lengthens a flagged chord’s stem when a starting tie curves on the stem side', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <!-- Up-stem eighth chord, outer note B4 on a line, tied start -->
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <!-- Up-stem eighth chord, outer note C5 in a space, tied start -->
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <!-- Down-stem eighth chord, outer note B4 on a line, tied start -->
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <!-- Tied stop-only eighth chord (ties arrive from the left, clear of the flag) -->
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>eighth</type><notations><tied type="stop"/></notations></note>
      <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>eighth</type><notations><tied type="stop"/></notations></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>eighth</type><notations><tied type="stop"/></notations></note>
      <!-- Beamed tied chord (no flag) -->
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><beam number="1">begin</beam><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>eighth</type><notations><tied type="start"/></notations></note>
      <!-- 32nd tied chord stacks with extra-flag length -->
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><tie type="start"/><voice>1</voice><type>32nd</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><tie type="start"/><voice>1</voice><type>32nd</type><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><tie type="start"/><voice>1</voice><type>32nd</type><notations><tied type="start"/></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const lengths = measure.chords.map((c) => {
			const sn = chords.staveNote(c, 'treble', {});
			return sn.getStemLength();
		});
		expect(lengths).toEqual([
			45, // E4-G4-B4 up eighth tied (+1 space for line)
			50, // F4-A4-C5 up eighth tied (+1.5 spaces for space)
			45, // B4-D5-F5 down eighth tied (+1 space for line)
			35, // stop-only tied chord (unchanged)
			35, // beamed tied chord (unchanged)
			52.5, // E4-G4-B4 up 32nd tied (+0.75 extra flag + 1 space)
		]);
	});

	it('hangs a lone whole rest from the fourth line and draws a breve rest with its own glyph', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const restMeasure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>8</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><rest/><duration>8</duration><voice>1</voice><type>whole</type></note>
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><rest/><duration>16</duration><voice>1</voice><type>breve</type></note>
    </measure>
  </part>
</score-partwise>`);
		const built = restMeasure.notes.map((n) =>
			chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{},
			),
		);
		expect(built.map((sn) => sn.getKeyLine(0))).toEqual([4, 3, 3]);
		expect(built.map((sn) => sn.glyphProps.codeHead)).toEqual([
			'\uE4E3', // restWhole
			'\uE4E4', // restHalf
			'\uE4E2', // restDoubleWhole
		]);

		// On a three-line stave, a whole rest hangs from the middle line (line 3) instead of line 4.
		const wholeNote = restMeasure.notes[0];
		if (!wholeNote) {
			throw new Error('expected whole rest');
		}
		const wholeChord = {
			lead: wholeNote,
			notes: [wholeNote],
			measureBeat: null,
		};
		expect(
			chords
				.staveNote(wholeChord, 'percussion', { staffLines: 3 })
				.getKeyLine(0),
		).toBe(3);
		expect(
			chords
				.staveNote(wholeChord, 'percussion', { staffLines: 1 })
				.getKeyLine(0),
		).toBe(3);
		expect(
			chords
				.staveNote(wholeChord, 'percussion', { staffLines: 2 })
				.getKeyLine(0),
		).toBe(4);
	});

	it('hangs whole and full-measure rests from the single line on a one-line staff', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measureRest = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Perc</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef><staff-details><staff-lines>1</staff-lines></staff-details></attributes>
      <note><rest measure="yes"/><duration>32</duration><voice>1</voice></note>
    </measure>
  </part>
</score-partwise>`).notes[0];
		const wholeAndHalf = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Perc</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef><staff-details><staff-lines>1</staff-lines></staff-details></attributes>
      <note><rest/><duration>32</duration><voice>1</voice><type>whole</type></note>
      <note><rest/><duration>16</duration><voice>1</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`).notes;
		const wholeRest = wholeAndHalf[0];
		const halfRest = wholeAndHalf[1];
		if (!measureRest || !wholeRest || !halfRest) {
			throw new Error('expected measure, whole, and half rests');
		}
		const chord = (note: typeof measureRest) => ({
			lead: note,
			notes: [note],
			measureBeat: null,
		});

		expect(
			chords
				.staveNote(chord(measureRest), 'percussion', { staffLines: 1 })
				.getKeyLine(0),
		).toBe(3);
		expect(
			chords
				.staveNote(chord(wholeRest), 'percussion', { staffLines: 1 })
				.getKeyLine(0),
		).toBe(3);
		expect(
			chords
				.staveNote(chord(halfRest), 'percussion', { staffLines: 1 })
				.getKeyLine(0),
		).toBe(3);

		expect(
			chords
				.staveNote(chord(measureRest), 'percussion', { staffLines: 3 })
				.getKeyLine(0),
		).toBe(3);
		expect(
			chords
				.staveNote(chord(measureRest), 'percussion', { staffLines: 5 })
				.getKeyLine(0),
		).toBe(4);
		expect(
			chords
				.staveNote(chord(wholeRest), 'percussion', { staffLines: 5 })
				.getKeyLine(0),
		).toBe(4);
	});

	it('draws cue-sized rests smaller than full-sized rests', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><rest/><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><cue/><rest/><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><rest/><duration>2</duration><voice>1</voice><type size="cue">quarter</type></note>
    </measure>
  </part>
</score-partwise>`);
		const built = measure.notes.map((n) =>
			chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{},
			),
		);
		const [fullRest, cueTagRest, cueSizeRest] = built;
		expect(built.every((sn) => sn.isRest())).toBe(true);
		const fullSize = fullRest?.noteHeads[0]?.fontSizeInPoints ?? 0;
		const cueTagSize = cueTagRest?.noteHeads[0]?.fontSizeInPoints ?? 0;
		const cueSize = cueSizeRest?.noteHeads[0]?.fontSizeInPoints ?? 0;
		expect(cueTagSize).toBeGreaterThan(0);
		expect(cueTagSize).toBeLessThan(fullSize);
		expect(cueSize).toBe(cueTagSize);
	});

	it('draws standalone accidental-marks small above the note, or below when placed below', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><accidental-mark>sharp</accidental-mark></notations></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><accidental-mark placement="below">flat</accidental-mark></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><accidental-mark>natural</accidental-mark></ornaments></notations></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><trill-mark/><accidental-mark>flat</accidental-mark></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const ornaments = measure.notes.map((n) => {
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{},
			);
			return sn
				.getModifiers()
				.filter((m): m is Ornament => m instanceof Ornament);
		});
		const small = Metrics.get('Accidental.grace.fontSize');
		expect(
			ornaments.map((list) =>
				list.map((o) => ({
					text: o.getText(),
					position: o.getPosition(),
					size: o.fontSizeInPoints,
				})),
			),
		).toEqual([
			[{ text: '\uE262', position: Modifier.Position.ABOVE, size: small }],
			[{ text: '\uE260', position: Modifier.Position.BELOW, size: small }],
			[{ text: '\uE261', position: Modifier.Position.ABOVE, size: small }],
			[{ text: '\uE566', position: Modifier.Position.ABOVE, size: 30 }],
		]);
	});

	it('repeats a tied-into accidental only when opening a new system', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <!-- 0: tied-into G#4 with explicit <accidental> -->
      <note><pitch><step>G</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type><accidental>sharp</accidental><notations><tied type="stop"/></notations></note>
      <!-- 1: tied-into G#4 without <accidental> (differs from G major key) -->
      <note><pitch><step>G</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type><notations><tied type="stop"/></notations></note>
      <!-- 2: tied-into F4 natural without <accidental> (differs from G major F#) -->
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type><notations><tied type="stop"/></notations></note>
      <!-- 3: tied-into F#4 without <accidental> (in G major key) -->
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type><notations><tied type="stop"/></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const gMajor = new Map([['F', 1]]);
		const signs = (
			note: Note,
			opensSystem = false,
			keyAlters?: ReadonlyMap<string, number>,
		) =>
			chords
				.staveNote({ lead: note, notes: [note], measureBeat: null }, 'treble', {
					opensSystem,
					keyAlters,
				})
				.getModifiers()
				.filter((m): m is Accidental => m instanceof Accidental)
				.map((a) => a.type);

		const [explicitSharp, implicitSharp, implicitNatural, inKey] =
			measure.notes;
		if (!explicitSharp || !implicitSharp || !implicitNatural || !inKey) {
			throw new Error('missing notes');
		}
		// Inside a system: all tied-into accidentals are suppressed.
		expect(signs(explicitSharp)).toEqual([]);
		expect(signs(implicitSharp, false, gMajor)).toEqual([]);
		// Opening a new system: explicit or out-of-key tied-into accidentals repeat; in-key does not.
		expect(signs(explicitSharp, true, gMajor)).toEqual(['#']);
		expect(signs(implicitSharp, true, gMajor)).toEqual(['#']);
		expect(signs(implicitNatural, true, gMajor)).toEqual(['n']);
		expect(signs(inKey, true, gMajor)).toEqual([]);
	});

	it('prints the written accidental on an enharmonic tie while keeping same-spelling ties bare inside a system', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>quarter</type><accidental>sharp</accidental><notations><tied type="start"/></notations></note>
      <note><pitch><step>G</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type><accidental>flat</accidental><notations><tied type="stop"/></notations></note>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>quarter</type><accidental>sharp</accidental><notations><tied type="start"/></notations></note>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>quarter</type><accidental>sharp</accidental><notations><tied type="stop"/></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const signs = (note: Note, opensSystem = false) =>
			chords
				.staveNote({ lead: note, notes: [note], measureBeat: null }, 'treble', {
					opensSystem,
				})
				.getModifiers()
				.filter((m): m is Accidental => m instanceof Accidental)
				.map((a) => a.type);

		const [fSharp, gFlat, sameStart, sameStop] = measure.notes;
		if (!fSharp || !gFlat || !sameStart || !sameStop) {
			throw new Error('missing notes');
		}
		expect(signs(fSharp)).toEqual(['#']);
		expect(signs(gFlat)).toEqual(['b']);
		expect(signs(sameStop)).toEqual([]);
		expect(signs(sameStop, true)).toEqual(['#']);

		const chordMeasure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>8</duration><tie type="start"/><voice>1</voice><type>half</type><accidental>sharp</accidental><notations><tied type="start"/></notations></note>
      <note><chord/><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>8</duration><tie type="start"/><voice>1</voice><type>half</type><accidental>sharp</accidental><notations><tied type="start"/></notations></note>
      <note><pitch><step>G</step><alter>-1</alter><octave>4</octave></pitch><duration>8</duration><tie type="stop"/><voice>1</voice><type>half</type><accidental>flat</accidental><notations><tied type="stop"/></notations></note>
      <note><chord/><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>8</duration><tie type="stop"/><voice>1</voice><type>half</type><accidental>sharp</accidental><notations><tied type="stop"/></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const [, tiedChord] = chordMeasure.chords;
		if (!tiedChord) {
			throw new Error('missing chord');
		}
		const chordSigns = chords
			.staveNote(tiedChord, 'treble', {})
			.getModifiers()
			.filter((m): m is Accidental => m instanceof Accidental)
			.map((a) => a.type);
		expect(chordSigns).toEqual(['b']);
	});

	it('places a mordent accidental-mark below and upper-neighbour ornament marks above, honoring explicit placement', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><trill-mark/><accidental-mark>flat</accidental-mark></ornaments></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><mordent/><accidental-mark>sharp</accidental-mark></ornaments></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><inverted-mordent/><accidental-mark>sharp</accidental-mark></ornaments></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><mordent/><accidental-mark placement="above">sharp</accidental-mark></ornaments></notations></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><trill-mark/><accidental-mark placement="below">flat</accidental-mark></ornaments></notations></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><turn/><accidental-mark>sharp</accidental-mark><accidental-mark>flat</accidental-mark></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const slots = measure.notes.map((n) => {
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{},
			);
			const ornament = sn
				.getModifiers()
				.find((m): m is Ornament => m instanceof Ornament);
			const raw = ornament as unknown as {
				accidentalUpper?: { getText(): string };
				accidentalLower?: { getText(): string };
			};
			return {
				upper: raw.accidentalUpper?.getText() ?? null,
				lower: raw.accidentalLower?.getText() ?? null,
			};
		});
		expect(slots).toEqual([
			{ upper: '\uE260', lower: null }, // trill default -> above
			{ upper: null, lower: '\uE262' }, // mordent default -> below
			{ upper: '\uE262', lower: null }, // inverted-mordent default -> above
			{ upper: '\uE262', lower: null }, // mordent explicit above
			{ upper: null, lower: '\uE260' }, // trill explicit below
			{ upper: '\uE262', lower: '\uE260' }, // turn with two unplaced marks splits across both slots
		]);
	});

	it('stacks repeated explicit placement accidental-marks on the declared side and wraps brackets/parentheses', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><turn/><accidental-mark placement="above">sharp</accidental-mark><accidental-mark placement="above" bracket="yes">double-sharp</accidental-mark></ornaments></notations></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><ornaments><turn/><accidental-mark placement="below">flat</accidental-mark><accidental-mark placement="below" parentheses="yes">natural</accidental-mark></ornaments></notations></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><accidental-mark bracket="yes">sharp</accidental-mark></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const [aboveNote, belowNote, standaloneNote] = measure.notes.map((n) =>
			chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'treble',
				{},
			),
		);
		const aboveOrn = aboveNote
			?.getModifiers()
			.find((m): m is StaveOrnament => m instanceof StaveOrnament);
		const belowOrn = belowNote
			?.getModifiers()
			.find((m): m is StaveOrnament => m instanceof StaveOrnament);
		const standaloneOrn = standaloneNote
			?.getModifiers()
			.find((m): m is Ornament => m instanceof Ornament);
		expect(aboveOrn?.upperAccidentalTexts).toEqual([
			'\uE262',
			'\uE26C\uE263\uE26D',
		]);
		expect(aboveOrn?.lowerAccidentalTexts).toEqual([]);
		expect(belowOrn?.upperAccidentalTexts).toEqual([]);
		expect(belowOrn?.lowerAccidentalTexts).toEqual([
			'\uE260',
			'\uE26A\uE261\uE26B',
		]);
		expect(standaloneOrn?.getText()).toBe('\uE26C\uE262\uE26D');
	});

	it('stems single-voice grace notes up and lower-voice grace notes down on a two-voice stave', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const singleMeasure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><grace slash="yes"/><pitch><step>E</step><octave>4</octave></pitch><type>eighth</type></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>
      <note><grace slash="yes"/><pitch><step>A</step><octave>5</octave></pitch><type>eighth</type></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type></note>
      <note><grace slash="yes"/><pitch><step>F</step><octave>5</octave></pitch><type>eighth</type><stem>down</stem></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const single = makeBuilder();
		single.builder.buildNotes(
			new Stave(0, 0, 400),
			0,
			reader.staffVoices(singleMeasure, '1'),
			'treble',
			{},
		);
		const singleGraces = singleMeasure.notes
			.filter((n) => n.isGrace)
			.map((n) => single.byLead.get(n)?.getStemDirection());
		expect(singleGraces).toEqual([Stem.UP, Stem.UP, Stem.DOWN]);

		const twoVoiceMeasure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><grace slash="yes"/><pitch><step>E</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      <backup><duration>16</duration></backup>
      <note><grace slash="yes"/><pitch><step>G</step><octave>4</octave></pitch><voice>2</voice><type>eighth</type></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);
		const twoVoice = makeBuilder();
		twoVoice.builder.buildNotes(
			new Stave(0, 0, 400),
			0,
			reader.staffVoices(twoVoiceMeasure, '1'),
			'treble',
			{},
		);
		const twoVoiceGraces = twoVoiceMeasure.notes
			.filter((n) => n.isGrace)
			.map((n) => twoVoice.byLead.get(n)?.getStemDirection());
		expect(twoVoiceGraces).toEqual([Stem.UP, Stem.DOWN]);
	});

	it('marks <notehead>none</notehead> members hidden while keeping stems and beams', () => {
		const measure = parse(`<?xml version="1.0"?>
			<score-partwise version="4.0">
				<part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
				<part id="P1">
					<measure number="1">
						<attributes>
							<divisions>2</divisions>
							<time><beats>4</beats><beat-type>4</beat-type></time>
							<clef><sign>G</sign><line>2</line></clef>
						</attributes>
						${note('B', 4, 1, 1, 'begin', '<notehead>none</notehead>')}
						${note('B', 4, 1, 1, 'end', '<notehead>none</notehead>')}
						<note>
							<pitch><step>G</step><octave>4</octave></pitch>
							<duration>2</duration><voice>1</voice><type>quarter</type>
						</note>
						<note>
							<chord/>
							<pitch><step>B</step><octave>4</octave></pitch>
							<duration>2</duration><voice>1</voice><type>quarter</type>
							<notehead>none</notehead>
						</note>
					</measure>
				</part>
			</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const built = makeBuilder();
		built.builder.buildNotes(
			new Stave(0, 0, 400),
			0,
			reader.staffVoices(measure, '1'),
			'treble',
			{},
		);
		const notes = measure.notes
			.map((n) => built.byLead.get(n))
			.filter((n): n is StaveNote => n !== undefined);
		expect(notes.map((n) => n?.hasStem())).toEqual([true, true, true]);
		expect(
			notes.map((n) =>
				n instanceof VexmlStaveNote ? [...n.hiddenNoteHeads] : null,
			),
		).toEqual([[0], [0], [1]]);
	});

	it('keeps touched-pitch harmonic diamond noteheads hollow across all durations while leaving plain natural harmonics duration-filled', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Violin</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notehead>diamond</notehead><notations><technical><harmonic><natural/><touching-pitch/></harmonic></technical></notations></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><notations><technical><harmonic><natural/><touching-pitch/></harmonic></technical></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><notations><technical><harmonic><natural/><touching-pitch/></harmonic></technical></notations></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><harmonic><natural/><touching-pitch/></harmonic></technical></notations></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><notations><technical><harmonic><natural/><touching-pitch/></harmonic></technical></notations></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><harmonic><artificial/><base-pitch/></harmonic></technical></notations></note>
      <note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><harmonic><artificial/><touching-pitch/></harmonic></technical></notations></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><harmonic><natural/></harmonic></technical></notations></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><harmonic><natural/></harmonic></technical></notations></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notehead>diamond</notehead></note>
    </measure>
  </part>
</score-partwise>`);
		const built = measure.chords.map((c) => chords.staveNote(c, 'treble', {}));
		const glyphs = built.map((sn) => sn.noteHeads.map((nh) => nh.getText()));
		const {
			noteheadBlack,
			noteheadDiamondBlack,
			noteheadDiamondHalf,
			noteheadDiamondWhole,
		} = VexFlow.Glyphs;
		expect(glyphs).toEqual([
			[noteheadDiamondHalf], // quarter natural touching-pitch
			[noteheadDiamondHalf], // eighth natural touching-pitch
			[noteheadDiamondHalf], // 16th natural touching-pitch
			[noteheadDiamondHalf], // half natural touching-pitch
			[noteheadDiamondWhole], // whole natural touching-pitch
			[noteheadBlack, noteheadDiamondHalf], // quarter artificial chord
			[noteheadDiamondBlack], // quarter plain <natural/>
			[noteheadDiamondHalf], // half plain <natural/>
			[noteheadDiamondBlack], // quarter non-harmonic <notehead>diamond</notehead>
		]);
		expect(built.every((sn) => sn.getModifiers().length === 0)).toBe(true);
	});

	it('maps <notehead>circled</notehead> to duration-appropriate circled notehead glyphs', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Snare</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
      <note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>2</duration><voice>1</voice><type>quarter</type><notehead>circled</notehead></note>
      <note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><voice>1</voice><type>half</type><notehead>circled</notehead></note>
      <note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>8</duration><voice>1</voice><type>whole</type><notehead>circled</notehead></note>
      <note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>16</duration><voice>1</voice><type>breve</type><notehead>circled</notehead></note>
    </measure>
  </part>
</score-partwise>`);
		const glyphs = measure.notes.map((n) => {
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'percussion',
				{},
			);
			return sn.noteHeads[0]?.getText();
		});
		expect(glyphs).toEqual([
			'\uE0E4', // quarter -> noteheadCircledBlack
			'\uE0E5', // half -> noteheadCircledHalf
			'\uE0E6', // whole -> noteheadCircledWhole
			'\uE0E7', // breve -> noteheadCircledDoubleWhole
		]);
	});

	it('aligns bottom-line unpitched display positions on a single-line stave while preserving middle-line positions', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Narrator</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>percussion</sign></clef>
        <staff-details><staff-lines>1</staff-lines></staff-details>
      </attributes>
      <note><unpitched><display-step>D</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><unpitched><display-step>A</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><voice>1</voice><type>eighth</type></note>
    </measure>
  </part>
</score-partwise>`);
		const singleLineKeys = measure.notes.map((n) => {
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'percussion',
				{ staffLines: 1 },
			);
			return sn.keys[0];
		});
		expect(singleLineKeys).toEqual(['a/4', 'b/4', 'c/5', 'a/4', 'b/4', 'c/5']);

		const fiveLineKeys = measure.notes.map((n) => {
			const sn = chords.staveNote(
				{ lead: n, notes: [n], measureBeat: null },
				'percussion',
				{ staffLines: 5 },
			);
			return sn.keys[0];
		});
		expect(fiveLineKeys).toEqual(['d/4', 'e/4', 'f/4', 'a/4', 'b/4', 'c/5']);
	});

	it('scales cue-sized chord members and their modifiers while keeping full-sized heads and stem', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
      <!-- Down-stem mixed chord: main C4 + cue parenthesized E3 with accidental -->
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>half</type></note>
      <note><cue/><chord/><pitch><step>E</step><alter>-1</alter><octave>3</octave></pitch><duration>4</duration><type size="cue">half</type><accidental>flat</accidental><notehead parentheses="yes">normal</notehead></note>
      <!-- Up-stem mixed chord: main A2 + cue parenthesized F2 -->
      <note><pitch><step>A</step><octave>2</octave></pitch><duration>4</duration><type>half</type></note>
      <note><cue/><chord/><pitch><step>F</step><octave>2</octave></pitch><duration>4</duration><type size="cue">half</type><notehead parentheses="yes">normal</notehead></note>
      <!-- Cue-first mixed chord: cue E3 lead + full C4 member -->
      <note><cue/><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><type size="cue">half</type></note>
      <note><chord/><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>half</type></note>
      <!-- All-cue chord stays a GraceNote -->
      <note><cue/><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><type size="cue">half</type></note>
      <note><cue/><chord/><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><type size="cue">half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const [downMixed, upMixed, cueFirst, allCue] = measure.chords.map((c) =>
			chords.staveNote(c, 'bass', {}),
		);
		if (!downMixed || !upMixed || !cueFirst || !allCue) {
			throw new Error('expected four chords');
		}

		// Down-stem mixed chord
		expect(downMixed).toBeInstanceOf(VexmlStaveNote);
		expect(downMixed.getStemDirection()).toBe(Stem.DOWN);
		const downMain = downMixed.noteHeads[0];
		const downCue = downMixed.noteHeads[1];
		expect(downCue?.fontSizeInPoints).toBeCloseTo(
			(downMain?.fontSizeInPoints ?? 0) * CUE_HEAD_SCALE,
			5,
		);
		expect(downCue?.getXShift()).toBe(0);
		const downParens = downMixed
			.getModifiers()
			.filter((m): m is Parenthesis => m instanceof Parenthesis);
		const expectedCuePts = downMixed.fontSizeInPoints * CUE_HEAD_SCALE;
		expect(downParens.map((p) => p.fontSizeInPoints)).toEqual([
			expectedCuePts,
			expectedCuePts,
		]);
		const downAcc = downMixed
			.getModifiers()
			.find((m): m is Accidental => m instanceof Accidental);
		expect(downAcc?.fontSizeInPoints).toBeCloseTo(expectedCuePts, 5);

		// Up-stem mixed chord
		expect(upMixed).toBeInstanceOf(VexmlStaveNote);
		expect(upMixed.getStemDirection()).toBe(Stem.UP);
		expect(upMixed.noteHeads[1]?.fontSizeInPoints).toBeCloseTo(
			(upMixed.noteHeads[0]?.fontSizeInPoints ?? 0) * CUE_HEAD_SCALE,
			5,
		);
		// With non-zero head widths, up-stem shifts the cue head right to meet the stem
		// and down-stem tucks the right parenthesis inward to hug the cue head.
		downMain?.setWidth(12);
		downCue?.setWidth(8);
		expect(downMixed.getRightParenthesisPx(1)).toBe(-4);
		upMixed.noteHeads[0]?.setWidth(12);
		upMixed.noteHeads[1]?.setWidth(8);
		expect(upMixed.getLeftParenthesisPx(1)).toBe(-4);
		expect(upMixed.getRightParenthesisPx(1)).toBe(0);

		// Cue-first mixed chord still builds a full-sized VexmlStaveNote
		expect(cueFirst).toBeInstanceOf(VexmlStaveNote);
		expect(cueFirst.noteHeads[0]?.fontSizeInPoints).toBeLessThan(
			cueFirst.noteHeads[1]?.fontSizeInPoints ?? 0,
		);
		cueFirst.noteHeads[0]?.setWidth(8);
		cueFirst.noteHeads[1]?.setWidth(12);
		expect(cueFirst.getGlyphWidth()).toBe(12);

		// All-cue chord keeps the GraceNote path (not VexmlStaveNote)
		expect(allCue).not.toBeInstanceOf(VexmlStaveNote);
	});

	it('centers an explicit <rest measure="yes"/> as an undotted whole rest even with <type> and <dot/>', () => {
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
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><rest measure="yes"/><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
</score-partwise>`);
		const tickables = translator.tickables(measure.chords, 'treble', {});
		const rest = tickables[0];
		expect(rest).toBeInstanceOf(StaveNote);
		const sn = rest as StaveNote;
		expect(sn.getDuration()).toBe('w');
		expect(sn.isRest()).toBe(true);
		expect(sn.shouldIgnoreTicks()).toBe(false);
		expect(sn.isCenterAligned()).toBe(true);
		expect(sn.getModifiersByType('Dot')).toHaveLength(0);
	});

	it('scales <type size="large"> noteheads, stems, default accidentals, and rests', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><type size="large">quarter</type><accidental>sharp</accidental></note>
      <note><rest/><duration>1</duration><type size="large">quarter</type></note>
    </measure>
  </part>
</score-partwise>`);
		const [largeChord, restChord] = measure.chords;
		if (!largeChord || !restChord) {
			throw new Error('missing chords');
		}
		const largeNote = chords.staveNote(largeChord, 'treble', {});
		const largeRest = chords.staveNote(restChord, 'treble', {});
		const expectedPt = largeNote.fontSizeInPoints * LARGE_HEAD_SCALE;
		expect(largeNote.noteHeads[0]?.fontSizeInPoints).toBeCloseTo(expectedPt, 3);
		const acc = largeNote.getModifiersByType('Accidental')[0];
		expect(acc?.fontSizeInPoints).toBeCloseTo(expectedPt, 3);
		expect(largeNote.getStemLength()).toBeCloseTo(
			Stem.HEIGHT * LARGE_HEAD_SCALE,
			3,
		);
		expect(largeRest.noteHeads[0]?.fontSizeInPoints).toBeCloseTo(
			largeRest.fontSizeInPoints * LARGE_HEAD_SCALE,
			3,
		);
	});

	it('honors <accidental size> and <appearance><note-size> overrides', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental size="cue">sharp</accidental></note>
      <note><pitch><step>G</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental size="grace-cue">sharp</accidental></note>
      <note><pitch><step>A</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental size="large">sharp</accidental></note>
      <note><cue/><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental size="full">flat</accidental></note>
    </measure>
  </part>
</score-partwise>`);
		const [cueChord, graceCueChord, largeChord, fullOnCueChord] =
			measure.chords;
		if (!cueChord || !graceCueChord || !largeChord || !fullOnCueChord) {
			throw new Error('missing chords');
		}
		const cueAccNote = chords.staveNote(cueChord, 'treble', {});
		const graceCueAccNote = chords.staveNote(graceCueChord, 'treble', {});
		const largeAccNote = chords.staveNote(largeChord, 'treble', {});
		const fullOnCueNote = chords.staveNote(fullOnCueChord, 'treble', {});
		const basePt = cueAccNote.fontSizeInPoints;
		expect(
			cueAccNote.getModifiersByType('Accidental')[0]?.fontSizeInPoints,
		).toBeCloseTo(basePt * CUE_HEAD_SCALE, 3);
		expect(
			graceCueAccNote.getModifiersByType('Accidental')[0]?.fontSizeInPoints,
		).toBeCloseTo(basePt * GRACE_CUE_HEAD_SCALE, 3);
		expect(
			largeAccNote.getModifiersByType('Accidental')[0]?.fontSizeInPoints,
		).toBeCloseTo(basePt * LARGE_HEAD_SCALE, 3);
		expect(
			fullOnCueNote.getModifiersByType('Accidental')[0]?.fontSizeInPoints,
		).toBeCloseTo(basePt, 3);

		// With document <appearance><note-size> percentages:
		chords.useAppearance(
			new Appearance(
				new Map(),
				new Map(),
				new Map(),
				new Map([
					['cue', 55],
					['grace-cue', 40],
					['large', 135],
				]),
			),
		);
		const customCue = chords.staveNote(fullOnCueChord, 'treble', {});
		expect(customCue.noteHeads[0]?.fontSizeInPoints).toBeCloseTo(
			basePt * 0.55,
			3,
		);
		expect(customCue.getStemLength()).toBeCloseTo(Stem.HEIGHT * 0.55, 3);
		const customLargeAcc = chords.staveNote(largeChord, 'treble', {});
		expect(
			customLargeAcc.getModifiersByType('Accidental')[0]?.fontSizeInPoints,
		).toBeCloseTo(basePt * 1.35, 3);
	});

	it('attaches parentheses to normal and pitched rests carrying notehead parentheses="yes"', () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>3</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <rest/>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
        <notehead parentheses="yes">normal</notehead>
      </note>
      <note>
        <rest>
          <display-step>E</display-step>
          <display-octave>4</display-octave>
        </rest>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
        <notehead parentheses="yes">normal</notehead>
      </note>
      <note>
        <rest/>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>
    </measure>
  </part>
</score-partwise>`;
		const measure = parse(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const notes = measure.chords.map((chord) =>
			chords.staveNote(chord, 'treble', {}),
		);
		const [normalRest, pitchedRest, plainRest] = notes;
		if (!normalRest || !pitchedRest || !plainRest) {
			throw new Error('expected three rests');
		}
		const parensOf = (note: StaveNote) =>
			note
				.getModifiers()
				.filter((m): m is Parenthesis => m instanceof Parenthesis)
				.map((m) => m.getPosition());
		expect(parensOf(normalRest)).toEqual([
			Modifier.Position.LEFT,
			Modifier.Position.RIGHT,
		]);
		expect(parensOf(pitchedRest)).toEqual([
			Modifier.Position.LEFT,
			Modifier.Position.RIGHT,
		]);
		expect(parensOf(plainRest)).toEqual([]);
	});

	it('attaches parentheses to grace notes carrying notehead parentheses="yes"', () => {
		const grace = (step: string, extra: string) =>
			`<note><grace/><pitch><step>${step}</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type>${extra}</note>`;
		const measure = parse(
			`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>${grace('E', '<notehead parentheses="yes">normal</notehead>')}${grace('D', '')}<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note></measure></part></score-partwise>`,
		);
		const reader = new ScoreReader(new DynamicGlyphs());
		const chords = new ChordTranslator(
			new DurationTranslator(reader),
			new NotationTranslator(reader),
			reader,
		);
		const parentheses = measure.chords.map((chord) =>
			chords
				.staveNote(chord, 'treble', {})
				.getModifiers()
				.filter((m) => m instanceof Parenthesis)
				.map((m) => m.getPosition()),
		);
		expect(parentheses).toEqual([
			[Modifier.Position.LEFT, Modifier.Position.RIGHT],
			[],
			[],
		]);
	});

	it('encloses stacked parenthesized chord noteheads in one tall ChordParenthesis pair while keeping lone members per-notehead', () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notehead parentheses="yes">normal</notehead></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notehead parentheses="yes">normal</notehead></note>
      <note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notehead parentheses="yes">normal</notehead></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notehead parentheses="yes">normal</notehead></note>
      <note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notehead parentheses="yes">normal</notehead></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
      <note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notehead parentheses="yes">normal</notehead></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><stem>up</stem><notehead parentheses="yes">normal</notehead></note>
      <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><stem>up</stem><notehead parentheses="yes">normal</notehead></note>
    </measure>
  </part>
</score-partwise>`;
		const measure = parse(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const [fullChord, loneMember, splitMembers, displacedSecond] =
			measure.chords.map((chord) => chords.staveNote(chord, 'treble', {}));
		if (!fullChord || !loneMember || !splitMembers || !displacedSecond) {
			throw new Error('expected four chords');
		}
		const parensOf = (note: StaveNote) =>
			note
				.getModifiers()
				.filter((m): m is Parenthesis => m instanceof Parenthesis);

		// Full stacked triad: one tall ChordParenthesis pair spanning [0, 1, 2].
		const fullParens = parensOf(fullChord);
		expect(fullParens.map((p) => p instanceof ChordParenthesis)).toEqual([
			true,
			true,
		]);
		expect(
			fullParens.map((p) => (p instanceof ChordParenthesis ? p.indices : [])),
		).toEqual([
			[0, 1, 2],
			[0, 1, 2],
		]);

		// Lone parenthesized member in a chord: standard single-notehead Parenthesis at index 1.
		const loneParens = parensOf(loneMember);
		expect(loneParens.map((p) => p instanceof ChordParenthesis)).toEqual([
			false,
			false,
		]);
		expect(loneParens.map((p) => p.getIndex())).toEqual([1, 1]);

		// Non-contiguous parenthesized members (G4 and D5, plain B4 in between): two single pairs.
		const splitParens = parensOf(splitMembers);
		expect(splitParens).toHaveLength(4);
		expect(splitParens.every((p) => !(p instanceof ChordParenthesis))).toBe(
			true,
		);
		expect(splitParens.map((p) => p.getIndex())).toEqual([0, 0, 2, 2]);

		// Displaced second (stem up): right parenthesis clearance on anchor index 0 includes displaced index 1.
		displacedSecond.setStave(new Stave(0, 0, 200));
		displacedSecond.setRightDisplacedHeadPx(11);
		const displacedKey = displacedSecond.getKeyProps()[1];
		if (!displacedKey) {
			throw new Error('expected second key prop');
		}
		displacedKey.displaced = true;
		expect(displacedSecond.getRightParenthesisPx(0)).toBe(11);
	});

	it('omits individual dots for chord members with print-dot="no"', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const measure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>8</divisions><time><beats>9</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <!-- Middle chord member omits its dot -->
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><dot/></note>
      <note print-dot="no"><chord/><pitch><step>F</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><dot/></note>
      <note><chord/><pitch><step>A</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><dot/></note>
      <!-- Lead chord member omits its dot; upper member keeps its dot -->
      <note print-dot="no"><pitch><step>C</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><dot/></note>
      <note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><dot/></note>
      <!-- Adjacent second where one member omits its dot -->
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><dot/></note>
      <note print-dot="no"><chord/><pitch><step>F</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>quarter</type><dot/></note>
    </measure>
  </part>
</score-partwise>`);
		const dotIndices = (chord: (typeof measure.chords)[number]) =>
			Dot.getDots(chords.staveNote(chord, 'treble', {})).map((dot) =>
				dot.getIndex(),
			);
		expect(measure.chords.map(dotIndices)).toEqual([[0, 2], [1], [0]]);
	});

	it('applies alpha-preserving colors to notes, noteheads, and stems for MuseScore and standard MusicXML', () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const durations = new DurationTranslator(reader);
		const chords = new ChordTranslator(
			durations,
			new NotationTranslator(reader),
			reader,
		);
		const museMeasure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <identification><encoding><software>MuseScore 4.2.0</software></encoding></identification>
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note color="#FF000080"><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem color="#00FF0080">down</stem><notehead color="#0000FF80">normal</notehead></note>
    </measure>
  </part>
</score-partwise>`);
		const museChord = museMeasure.chords[0];
		if (!museChord) {
			throw new Error('missing chord');
		}
		const museNote = chords.staveNote(museChord, 'treble', {});
		chords.applyNoteColors(museNote, museChord);
		expect(museNote.getStyle()?.fillStyle).toBe('#FF000080');
		expect(museNote.noteHeads[0]?.getStyle()?.fillStyle).toBe('#0000FF80');
		expect(museNote.getStem()?.getStyle()?.strokeStyle).toBe('#00FF0080');

		const stdMeasure = parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <identification><encoding><software>Dorico 5.1</software></encoding></identification>
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note color="#80FF0000"><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`);
		const stdChord = stdMeasure.chords[0];
		if (!stdChord) {
			throw new Error('missing chord');
		}
		const stdNote = chords.staveNote(stdChord, 'treble', {});
		chords.applyNoteColors(stdNote, stdChord);
		expect(stdNote.getStyle()?.fillStyle).toBe('#FF000080');
		expect(stdNote.noteHeads[0]?.getStyle()?.fillStyle).toBe('#FF000080');
		expect(stdNote.getStem()?.getStyle()?.strokeStyle).toBe('#FF000080');
	});
});

// One measure of a two-stave part, no dots (vexflow builds a dot off a DOM font parser), every way a stem gets its direction: an auto-stemmed beam
// group (with a slash head and a rest in it), a group with written stems, two voices sharing
// the bottom stave, and a group crossing from the top stave down to the bottom one.
const XML = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      ${note('A', 5, 1, 1, 'begin')}
      ${note('F', 5, 1, 1, 'continue', '<notehead>slash</notehead>')}
      <note><rest/><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
      ${note('G', 5, 1, 1, 'end')}
      ${note('C', 5, 1, 1, 'begin', '', 'up')}
      ${note('D', 5, 1, 1, 'end', '', 'up')}
      ${note('E', 4, 1, 1, 'begin')}
      ${note('C', 3, 1, 2, 'end')}
      <backup><duration>8</duration></backup>
      ${note('G', 3, 2, 2, 'begin')}
      ${note('A', 3, 2, 2, 'end')}
      <note><rest/><duration>2</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
      <note><rest/><duration>4</duration><voice>2</voice><type>half</type><staff>2</staff></note>
      <backup><duration>8</duration></backup>
      ${note('C', 2, 3, 2, 'begin')}
      ${note('D', 2, 3, 2, 'end')}
      <note><rest/><duration>2</duration><voice>3</voice><type>quarter</type><staff>2</staff></note>
      <note><rest/><duration>4</duration><voice>3</voice><type>half</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

function note(
	step: string,
	octave: number,
	voice: number,
	staff: number,
	beam: string,
	extra = '',
	stem = '',
): string {
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice><type>eighth</type>${stem ? `<stem>${stem}</stem>` : ''}${extra}<staff>${staff}</staff><beam number="1">${beam}</beam></note>`;
}

function parse(xml: string): Measure {
	const measure = new MDOMParser().parseFromString(xml).score.parts[0]
		?.measures[0];
	if (!measure) {
		throw new Error('missing measure');
	}
	return measure;
}

function makeBuilder() {
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const translator = new VoiceTranslator(
		new ChordTranslator(durations, new NotationTranslator(reader), reader),
		durations,
		new BarlineTranslator(),
		reader,
	);
	const byLead = new Map<Note, StaveNote>();
	const builder = new VoiceBuilder(
		translator,
		new TabVoiceTranslator(durations, reader, 'none'),
		reader,
		new SpannerBuilder(reader),
		{
			softmaxFactor: 100,
			octaveShiftByNote: new Map(),
			byLead,
			byTabLead: new Map(),
			byTabGhost: new Map(),
		},
	);
	return { builder, byLead };
}

/* A vexflow registry that keeps the order its elements were created in. */
class CreationOrder extends Registry {
	private readonly created: Element[] = [];

	override register(elem: Element, id?: string): this {
		this.created.push(elem);
		return super.register(elem, id);
	}

	/* How many note heads were built for each StaveNote, crediting each head to the
	 * last StaveNote created before it. */
	headsByNote(): Map<StaveNote, number> {
		const counts = new Map<StaveNote, number>();
		let note: StaveNote | undefined;
		for (const elem of this.created) {
			if (elem instanceof StaveNote) {
				note = elem;
				counts.set(note, 0);
			} else if (elem instanceof NoteHead && note) {
				counts.set(note, (counts.get(note) ?? 0) + 1);
			}
		}
		return counts;
	}
}
