import { describe, expect, it } from 'bun:test';
import {
	MDOMParser,
	type Measure as MMeasure,
	type Note as MNote,
	type Part as MPart,
} from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { isHighlightable, isPlayable } from './element';
import { FakeDecorations } from './fake-decorations';
import { FakeViewport } from './fake-viewport';
import { Measure } from './measure';
import { MeasureBox } from './measure-box';
import { MNoteFacts } from './mnote-facts';
import { Note } from './note';
import { Part } from './part';
import { System } from './system';
import type { TabPosition } from './tab-position';
import type { Viewport } from './viewport';

describe('Note', () => {
	it('reports its sounding pitch as a vexflow key, or null for a rest', () => {
		const { noteC, noteE, noteRest, noteBb } = fixture();
		expect(noteC.getPitch()).toBe('C/4');
		expect(noteE.getPitch()).toBe('E/4');
		expect(noteRest.getPitch()).toBeNull();
		expect(noteBb.getPitch()).toBe('Bb/3');
	});

	it('reads its duration and grace flag off the underlying note', () => {
		const { noteC } = fixture();
		expect(noteC.getDurationBeats()).toBe(1);
		expect(noteC.isGrace()).toBe(false);
	});

	it('lists the articulation markings on its notation', () => {
		const { noteC, noteE } = fixture();
		expect(noteC.getArticulations()).toEqual(['staccato']);
		expect(noteE.getArticulations()).toEqual([]);
		expect(noteC.getExpression().gate).toBe(0.5);
		expect(noteC.getExpression().techniques).toContain('staccato');
		expect(noteE.getExpression().gate).toBe(0.9);
	});

	it('traces back to the mdom note it was built from', () => {
		const { noteC, mC } = fixture();
		expect(noteC.getSources()).toEqual([mC]);
	});

	it('is highlightable and playable', () => {
		const { noteC } = fixture();
		expect(isHighlightable(noteC)).toBe(true);
		expect(isPlayable(noteC)).toBe(true);
	});

	it('chord membership and siblings', () => {
		const { noteC, noteE, noteBb } = fixture();
		expect(noteC.isChordMember()).toBe(true);
		expect(noteBb.isChordMember()).toBe(false);
		expect(noteC.getChordSiblings({ includeSelf: false })).toEqual([noteE]);
		expect(noteC.getChordSiblings({ includeSelf: true })).toEqual([
			noteC,
			noteE,
		]);
	});

	it('links across to its measure and its tab position', () => {
		const { noteC, measure } = fixture();
		expect(noteC.getMeasure()).toBe(measure);
		expect(noteC.getTabPosition()).toBeNull();
	});

	it('color toggle delegates to its decoration and reflects active state', () => {
		const { noteC, decorations } = fixture();
		expect(noteC.color.active).toBe(false);
		noteC.color.on('#2962ff');
		expect(decorations.color.active.get(noteC)).toBe('#2962ff');
		expect(noteC.color.active).toBe(true);
		noteC.color.off();
		expect(decorations.color.active.has(noteC)).toBe(false);
		expect(noteC.color.active).toBe(false);
	});

	it('halo toggle delegates to its decoration and carries its color', () => {
		const { noteC, decorations } = fixture();
		noteC.halo.on('#2962ff');
		expect(decorations.halo.active.get(noteC)).toBe('#2962ff');
		expect(noteC.halo.active).toBe(true);
		noteC.halo.off();
		expect(decorations.halo.active.has(noteC)).toBe(false);
		expect(noteC.halo.active).toBe(false);
	});

	it('maps its score-space box to the page through the viewport', () => {
		const { noteC } = fixture();
		const r = noteC.getBoundingClientRect();
		expect([r.x, r.y, r.width, r.height]).toEqual([10, 10, 8, 8]);
	});

	it('collects the grace run immediately preceding it', () => {
		const { graceF, graceG, noteA, noteB } = graceFixture();

		// A's graces are the two grace notes before it, in play order; B (a plain note) has none.
		expect(noteA.getGraceNotes()).toEqual([graceF, graceG]);
		expect(noteB.getGraceNotes()).toEqual([]);
	});

	it('reaches its ink back over its grace notes', () => {
		const { noteA, noteB } = graceFixture();

		expect(noteA.getInkRect()).toMatchObject({ x: 10, w: 28 });
		expect(noteB.getInkRect()).toMatchObject({ x: 50, w: 8 });
	});
	// Swing exemption. A written-out triplet already carries the swing feel; swinging it again
	// would put it on neither an even third of the beat nor a swung pair, which is the case that
	// shows up in real arrangements where a swung vocal line sits over a triplet accompaniment.
	const PITCH = '<pitch><step>C</step><octave>5</octave></pitch>';

	it('swings an ordinary eighth', () => {
		expect(
			noteOf(
				`<note>${PITCH}<duration>1</duration><type>eighth</type></note>`,
			).isSwingExempt(),
		).toBe(false);
	});

	it('exempts a note under a <time-modification>', () => {
		expect(
			noteOf(
				`<note>${PITCH}<duration>1</duration><type>eighth</type>` +
					'<time-modification><actual-notes>3</actual-notes>' +
					'<normal-notes>2</normal-notes></time-modification></note>',
			).isSwingExempt(),
		).toBe(true);
	});

	it('exempts a grace note, which has no written duration to stretch', () => {
		expect(
			noteOf(
				`<note><grace/>${PITCH}<type>eighth</type></note>`,
			).isSwingExempt(),
		).toBe(true);
	});

	it('exempts a note with no <type>, whose nominal duration is unknown', () => {
		expect(
			noteOf(`<note>${PITCH}<duration>1</duration></note>`).isSwingExempt(),
		).toBe(true);
	});
});

const XML = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions></attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><articulations><staccato/></articulations></notations>
      </note>
      <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><rest/><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>B</step><alter>-1</alter><octave>3</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;

/* Any Measure at all: Note stores one and hands it back, and nothing here reads it. Its
 * back-reference arrays stay empty; measure.test.ts is what covers the linking. */
function bareMeasure(
	mpart: MPart,
	mmeasure: MMeasure,
	viewport: Viewport,
): Measure {
	const rect = new Rect(0, 0, 100, 50);
	const box = new MeasureBox(
		rect,
		viewport,
		mmeasure.number,
		mmeasure.index,
		[mmeasure],
		new System(rect, viewport, 0, []),
		[],
	);
	return new Measure(
		rect,
		viewport,
		mmeasure,
		mmeasure.number,
		mmeasure.index,
		new Part(mpart, mpart.id, mpart.label, []),
		box,
		[],
		[],
	);
}

function must<T>(value: T | undefined, what: string): T {
	if (value === undefined) {
		throw new Error(`fixture: missing ${what}`);
	}
	return value;
}

function fixture() {
	const mdoc = new MDOMParser().parseFromString(XML);
	const mpart = must(mdoc.score.parts[0], 'part');
	const mmeasure = must(mpart.measures[0], 'measure');
	const voice = must(mmeasure.voices[0], 'voice');
	const chords = voice.chords;
	const mC = must(chords[0]?.notes[0], 'C');
	const mE = must(chords[0]?.notes[1], 'E');
	const mRest = must(chords[1]?.notes[0], 'rest');
	const mBb = must(chords[2]?.notes[0], 'Bb');

	const viewport = new FakeViewport();
	const decorations = new FakeDecorations();
	const measure = bareMeasure(mpart, mmeasure, viewport);

	// The shared registries the wrappers resolve their cross-links through (a Map fulfills the
	// NoteLookup / TabLookup interfaces). Populated as each note is built.
	const notesByMnote = new Map<MNote, Note>();
	const tabsByMnote = new Map<MNote, TabPosition>();
	const base = (mnote: MNote, rect: Rect, chord: MNote[]): Note => {
		const note = new Note({
			key: mnote,
			source: mnote,
			facts: new MNoteFacts(mnote, chord),
			rect,
			ink: rect,
			viewport,
			decorations,
			measure,
			chord,
			notes: notesByMnote,
			tabs: tabsByMnote,
			glyph: null,
		});
		notesByMnote.set(mnote, note);
		return note;
	};

	// Chord [C4, E4], then a rest, then Bb3 (each its own solo chord).
	const noteC = base(mC, new Rect(10, 10, 8, 8), [mC, mE]);
	const noteE = base(mE, new Rect(10, 18, 8, 8), [mC, mE]);
	const noteRest = base(mRest, new Rect(20, 10, 8, 8), [mRest]);
	const noteBb = base(mBb, new Rect(30, 10, 8, 8), [mBb]);

	return { viewport, decorations, measure, mC, noteC, noteE, noteRest, noteBb };
}

/* One Note built straight from the given <note> markup, for the predicates that read nothing but
 * the note itself. */
function noteOf(inner: string): Note {
	const mdoc = new MDOMParser().parseFromString(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>M</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    ${inner}
  </measure></part>
</score-partwise>`);
	const mpart = must(mdoc.score.parts[0], 'part');
	const mmeasure = must(mpart.measures[0], 'measure');
	const mnote = must(mmeasure.notes[0], 'note');
	const viewport = new FakeViewport();
	return new Note({
		key: mnote,
		source: mnote,
		facts: new MNoteFacts(mnote, [mnote]),
		rect: new Rect(0, 0, 8, 8),
		ink: new Rect(0, 0, 8, 8),
		viewport,
		decorations: new FakeDecorations(),
		measure: bareMeasure(mpart, mmeasure, viewport),
		chord: [mnote],
		notes: new Map(),
		tabs: new Map(),
		glyph: null,
	});
}

/* A measure of two grace notes, F4 and G4, before a quarter A4, then a plain quarter B4. Each
 * note's ink sits further right, so a union over graces shows in its x. */
function graceFixture() {
	const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions></attributes>
      <note><grace/><pitch><step>F</step><octave>4</octave></pitch><type>eighth</type></note>
      <note><grace/><pitch><step>G</step><octave>4</octave></pitch><type>eighth</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;
	const mdoc = new MDOMParser().parseFromString(xml);
	const mpart = must(mdoc.score.parts[0], 'part');
	const mmeasure = must(mpart.measures[0], 'measure');
	const [mF, mG, mA, mB] = mmeasure.notes;

	const viewport = new FakeViewport();
	const decorations = new FakeDecorations();
	const measure = bareMeasure(mpart, mmeasure, viewport);
	const notesByMnote = new Map<MNote, Note>();
	const build = (mnote: MNote, ink: Rect) => {
		const note = new Note({
			key: mnote,
			source: mnote,
			facts: new MNoteFacts(mnote, [mnote]),
			rect: new Rect(0, 0, 8, 8),
			ink,
			viewport,
			decorations,
			measure,
			chord: [mnote],
			notes: notesByMnote,
			tabs: new Map(),
			glyph: null,
		});
		notesByMnote.set(mnote, note);
		return note;
	};
	const graceF = build(must(mF, 'F'), new Rect(10, 0, 6, 8));
	const graceG = build(must(mG, 'G'), new Rect(20, 0, 6, 8));
	const noteA = build(must(mA, 'A'), new Rect(30, 0, 8, 8));
	const noteB = build(must(mB, 'B'), new Rect(50, 0, 8, 8));

	return { graceF, graceG, noteA, noteB };
}
