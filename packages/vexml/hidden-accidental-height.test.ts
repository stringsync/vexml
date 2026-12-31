import { describe, expect, it } from 'bun:test';
import { Accidental } from 'vexflow/core';
import { ChordTranslator } from './chord-translator';
import { DEFAULT_CONFIG } from './config';
import { DefaultScoreParser } from './default-score-parser';
import { DetachedViewport } from './detached-viewport';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ElementFactory } from './element-factory';
import { FakePaintProbe } from './fake-paint-probe';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { InertDecoration } from './inert-decoration';
import { InvisibleStaveNote } from './invisible-stave-note';
import { NotationTranslator } from './notation-translator';
import { ScoreEngraver } from './score-engraver';
import { ScoreReader } from './score-reader';
import { SequenceFactory } from './sequence-factory';

describe('hidden note accidentals', () => {
	it('keeps page height identical whether a hidden note carries an accidental or not', async () => {
		const withAccidental = await engrave(
			threeSystemScore(
				`<note print-object="no"><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental><staff>1</staff></note>`,
			),
		);
		const withoutAccidental = await engrave(
			threeSystemScore(
				`<note print-object="no"><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`,
			),
		);

		expect(withAccidental.geometry.bounds.h).toBe(
			withoutAccidental.geometry.bounds.h,
		);
		expect(withAccidental.geometry.bounds.h).toBeLessThan(800);
	});

	it('leaves unison visible notes and page height untouched when a hidden voice carries an accidental', async () => {
		const makeUnison = (hiddenAccidental: string, visibleAccidental: string) =>
			threeSystemScore(
				`<note print-object="no"><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>${hiddenAccidental}<staff>1</staff></note>
<backup><duration>4</duration></backup>
<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type>${visibleAccidental}<staff>1</staff></note>`,
			);

		const hiddenAndVisibleSharp = await engrave(
			makeUnison(
				'<accidental>sharp</accidental>',
				'<accidental>sharp</accidental>',
			),
		);
		const visibleSharpOnly = await engrave(
			makeUnison('', '<accidental>sharp</accidental>'),
		);
		expect(hiddenAndVisibleSharp.geometry.bounds.h).toBe(
			visibleSharpOnly.geometry.bounds.h,
		);
		expect(hiddenAndVisibleSharp.geometry.bounds.h).toBeLessThan(800);
		expect(
			hiddenAndVisibleSharp.geometry.notes.find(
				(n) => n.mnote.printObject && n.mnote.pitch?.step === 'F',
			)?.rect.x,
		).toBe(
			visibleSharpOnly.geometry.notes.find(
				(n) => n.mnote.printObject && n.mnote.pitch?.step === 'F',
			)?.rect.x,
		);

		const hiddenSharpVisiblePlain = await engrave(
			makeUnison('<accidental>sharp</accidental>', ''),
		);
		const plainOnly = await engrave(makeUnison('', ''));
		expect(hiddenSharpVisiblePlain.geometry.bounds.h).toBe(
			plainOnly.geometry.bounds.h,
		);
		expect(hiddenSharpVisiblePlain.geometry.bounds.h).toBeLessThan(800);
	});

	it('keeps visible accidentals drawing and reserving headroom as control', async () => {
		const visibleSharp = await engrave(
			threeSystemScore(
				`<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental><staff>1</staff></note>`,
			),
		);
		const visiblePlain = await engrave(
			threeSystemScore(
				`<note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`,
			),
		);
		expect(visibleSharp.geometry.bounds.h).toBe(visiblePlain.geometry.bounds.h);
		expect(visibleSharp.geometry.bounds.h).toBeLessThan(800);
		const sharpNote = visibleSharp.geometry.notes[0];
		const plainNote = visiblePlain.geometry.notes[0];
		expect(sharpNote?.rect.x).toBeGreaterThan(plainNote?.rect.x ?? 0);
	});

	it('attaches no accidental to hidden notes or hidden grace notes while keeping visible accidentals', async () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		const chords = new ChordTranslator(
			new DurationTranslator(reader),
			new NotationTranslator(reader),
			reader,
		);
		const doc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
      <note print-object="no"><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental></note>
      <note print-object="no"><grace/><pitch><step>G</step><alter>1</alter><octave>4</octave></pitch><voice>1</voice><type>eighth</type><accidental>sharp</accidental></note>
      <note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental></note>
    </measure>
  </part>
</score-partwise>`);
		const measure = doc.score.parts[0]?.measures[0];
		if (!measure) {
			throw new Error('missing measure');
		}
		const [hiddenChord, hiddenGraceChord, visibleChord] = measure.chords;
		if (!hiddenChord || !hiddenGraceChord || !visibleChord) {
			throw new Error('missing chords');
		}

		const hiddenNote = chords.staveNote(hiddenChord, 'treble', {});
		expect(hiddenNote).toBeInstanceOf(InvisibleStaveNote);
		expect(
			hiddenNote.getModifiers().filter((m) => m instanceof Accidental),
		).toHaveLength(0);

		const styledHiddenNote = chords.staveNote(visibleChord, 'treble', {
			styled: { hidden: true, sign: null },
		});
		expect(styledHiddenNote).toBeInstanceOf(InvisibleStaveNote);
		expect(
			styledHiddenNote.getModifiers().filter((m) => m instanceof Accidental),
		).toHaveLength(0);

		const hiddenGraceNote = chords.staveNote(hiddenGraceChord, 'treble', {});
		expect(
			hiddenGraceNote.getModifiers().filter((m) => m instanceof Accidental),
		).toHaveLength(0);

		const visibleNote = chords.staveNote(visibleChord, 'treble', {});
		expect(
			visibleNote.getModifiers().filter((m) => m instanceof Accidental),
		).toHaveLength(1);
	});
});

async function engrave(xml: string) {
	const reader = new ScoreReader(new DynamicGlyphs());
	const gaps = new Gaps([], new GapInserter(reader));
	const engraver = ScoreEngraver.create(
		DEFAULT_CONFIG,
		reader,
		gaps,
		new ElementFactory(),
		new SequenceFactory(reader, gaps),
	);
	const document = await new DefaultScoreParser().parse(xml);
	return engraver.engrave(
		document,
		new FakePaintProbe(),
		new DetachedViewport(),
		{ color: new InertDecoration(), halo: new InertDecoration() },
	).drawn;
}

function threeSystemScore(firstNote: string): string {
	const restOfBar = `<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`;
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
<part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
<part id="P1">
<measure number="1">
<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
${firstNote}
${restOfBar}
</measure>
<measure number="2"><print new-system="yes"/>
${firstNote}
${restOfBar}
</measure>
<measure number="3"><print new-system="yes"/>
${firstNote}
${restOfBar}
</measure>
</part></score-partwise>`;
}
