import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { VexFlow } from 'vexflow/core';
import { ChordTranslator } from './chord-translator';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { NotationTranslator } from './notation-translator';
import { resolveCustomNoteheadGlyph } from './notehead-glyphs';
import { NoteheadText } from './notehead-text';
import { ScoreReader } from './score-reader';

const G = VexFlow.Glyphs;

function buildChords(xml: string) {
	const doc = new MDOMParser().parseFromString(xml);
	const measure = doc.score.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('no measure');
	}
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const chords = new ChordTranslator(
		durations,
		new NotationTranslator(reader),
		reader,
	);
	return measure.notes.map((n) =>
		chords.staveNote({ lead: n, notes: [n], measureBeat: null }, 'treble', {}),
	);
}

describe('resolveCustomNoteheadGlyph', () => {
	it('maps the seven previously missing MusicXML notehead shapes', () => {
		expect(resolveCustomNoteheadGlyph('arrow down', 'q', null, null)).toBe(
			G.noteheadLargeArrowDownBlack,
		);
		expect(resolveCustomNoteheadGlyph('arrow down', 'h', null, null)).toBe(
			G.noteheadLargeArrowDownHalf,
		);
		expect(resolveCustomNoteheadGlyph('arrow down', 'w', null, null)).toBe(
			G.noteheadLargeArrowDownWhole,
		);
		expect(resolveCustomNoteheadGlyph('arrow up', 'q', null, null)).toBe(
			G.noteheadLargeArrowUpBlack,
		);
		expect(resolveCustomNoteheadGlyph('arrow up', 'h', null, null)).toBe(
			G.noteheadLargeArrowUpHalf,
		);
		expect(resolveCustomNoteheadGlyph('circle dot', 'q', null, null)).toBe(
			G.noteheadRoundWhiteWithDot,
		);
		expect(resolveCustomNoteheadGlyph('cluster', 'q', null, null)).toBe(
			G.noteheadClusterQuarter3rd,
		);
		expect(resolveCustomNoteheadGlyph('cluster', 'h', null, null)).toBe(
			G.noteheadClusterHalf3rd,
		);
		expect(resolveCustomNoteheadGlyph('cluster', 'w', null, null)).toBe(
			G.noteheadClusterWhole3rd,
		);
		expect(resolveCustomNoteheadGlyph('cross', 'q', null, null)).toBe(
			G.noteheadPlusBlack,
		);
		expect(resolveCustomNoteheadGlyph('cross', 'h', null, null)).toBe(
			G.noteheadPlusHalf,
		);
		expect(resolveCustomNoteheadGlyph('cross', 'w', null, null)).toBe(
			G.noteheadPlusWhole,
		);
		expect(resolveCustomNoteheadGlyph('left triangle', 'q', null, null)).toBe(
			G.noteheadTriangleRightBlack,
		);
		expect(resolveCustomNoteheadGlyph('left triangle', 'h', null, null)).toBe(
			G.noteheadTriangleRightWhite,
		);
	});

	it('gives rectangle a distinct glyph from square', () => {
		const rectBlack = resolveCustomNoteheadGlyph('rectangle', 'q', null, null);
		const rectWhite = resolveCustomNoteheadGlyph('rectangle', 'h', null, null);
		expect(rectBlack).toBe(G.noteShapeSquareBlack);
		expect(rectWhite).toBe(G.noteShapeSquareWhite);
		expect(rectBlack).not.toBe(G.noteheadSquareBlack);
		expect(rectWhite).not.toBe(G.noteheadSquareWhite);
	});

	it('honors @filled overrides on every shape with open/filled SMuFL variants', () => {
		const shapes = [
			['circled', G.noteheadCircledHalf, G.noteheadCircledBlack],
			['circle-x', G.noteheadCircleXHalf, G.noteheadCircleX],
			['circle dot', G.noteheadRoundWhiteWithDot, G.noteheadRoundBlack],
			['arrow up', G.noteheadLargeArrowUpHalf, G.noteheadLargeArrowUpBlack],
			[
				'arrow down',
				G.noteheadLargeArrowDownHalf,
				G.noteheadLargeArrowDownBlack,
			],
			[
				'inverted triangle',
				G.noteheadTriangleDownHalf,
				G.noteheadTriangleDownBlack,
			],
			[
				'left triangle',
				G.noteheadTriangleRightWhite,
				G.noteheadTriangleRightBlack,
			],
			['slashed', G.noteheadSlashedHalf1, G.noteheadSlashedBlack1],
			['back slashed', G.noteheadSlashedHalf2, G.noteheadSlashedBlack2],
			['slash', G.noteheadSlashWhiteHalf, G.noteheadSlashVerticalEnds],
			['cluster', G.noteheadClusterHalf3rd, G.noteheadClusterQuarter3rd],
			['cross', G.noteheadPlusHalf, G.noteheadPlusBlack],
			['rectangle', G.noteShapeSquareWhite, G.noteShapeSquareBlack],
			['normal', G.noteheadHalf, G.noteheadBlack],
			['do', G.noteheadTriangleUpWhite, G.noteheadTriangleUpBlack],
			['re', G.noteheadMoonWhite, G.noteheadMoonBlack],
			['mi', G.noteheadDiamondWhite, G.noteheadDiamondBlack],
			['fa', G.noteheadTriangleLeftWhite, G.noteheadTriangleLeftBlack],
			['fa up', G.noteheadTriangleRightWhite, G.noteheadTriangleRightBlack],
			['so', G.noteheadHalf, G.noteheadBlack],
			['la', G.noteheadSquareWhite, G.noteheadSquareBlack],
			[
				'ti',
				G.noteheadTriangleRoundDownWhite,
				G.noteheadTriangleRoundDownBlack,
			],
		] as const;

		const actual = shapes.map(([shape]) => [
			shape,
			resolveCustomNoteheadGlyph(shape, 'q', false, null),
			resolveCustomNoteheadGlyph(shape, 'h', true, null),
		]);
		expect(actual).toEqual(
			shapes.map(([shape, open, filled]) => [shape, open, filled]),
		);
	});

	it('resolves @smufl on other and on any specific shape, ignoring unknown names', () => {
		expect(
			resolveCustomNoteheadGlyph('other', 'q', null, 'noteheadHeavyX'),
		).toBe(G.noteheadHeavyX);
		expect(
			resolveCustomNoteheadGlyph(
				'cluster',
				'q',
				null,
				'noteheadClusterRoundBlack',
			),
		).toBe(G.noteheadClusterRoundBlack);
		expect(
			resolveCustomNoteheadGlyph('other', 'q', null, 'notARealGlyph'),
		).toBeUndefined();
		expect(
			resolveCustomNoteheadGlyph('other', 'q', null, null),
		).toBeUndefined();
		expect(
			resolveCustomNoteheadGlyph('normal', 'q', null, null),
		).toBeUndefined();
		expect(resolveCustomNoteheadGlyph('none', 'q', null, null)).toBeUndefined();
	});

	it('applies custom notehead glyphs through ChordTranslator and preserves them across buildNoteHeads()', () => {
		const notes = buildChords(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notehead>cross</notehead></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notehead filled="no">circled</notehead></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notehead smufl="noteheadHeavyX">other</notehead></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notehead>rectangle</notehead></note>
    </measure>
  </part>
</score-partwise>`);
		const expected = [
			G.noteheadPlusBlack,
			G.noteheadCircledHalf,
			G.noteheadHeavyX,
			G.noteShapeSquareBlack,
		];
		notes.forEach((sn, idx) => {
			expect(sn.noteHeads[0]?.getText()).toBe(expected[idx]);
			sn.buildNoteHeads();
			expect(sn.noteHeads[0]?.getText()).toBe(expected[idx]);
		});
	});

	it('maps non-trivial <accidental-text> runs in <notehead-text> to SMuFL glyphs', () => {
		const notes = buildChords(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notehead-text><display-text>F</display-text><accidental-text>double-sharp</accidental-text></notehead-text></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notehead-text><display-text>B</display-text><accidental-text>flat-flat</accidental-text></notehead-text></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notehead-text><display-text>A</display-text><accidental-text>quarter-sharp</accidental-text></notehead-text></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notehead-text><accidental-text smufl="accidentalWilsonPlus">other</accidental-text></notehead-text></note>
    </measure>
  </part>
</score-partwise>`);
		const labels = notes.map((sn) =>
			sn
				.getModifiers()
				.find((m): m is NoteheadText => m instanceof NoteheadText),
		);
		expect(labels.every((l) => l !== undefined)).toBe(true);
	});
});
