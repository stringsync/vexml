import { describe, expect, it } from 'bun:test';
import type { Note } from '@stringsync/mdom';
import { Stave, StaveNote, TickContext } from 'vexflow/core';
import { Appearance } from './appearance';
import { CurveConnectors } from './curve-connectors';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';
import { SlurBuilder } from './slur-builder';

describe('SlurBuilder paired slurs on both sides', () => {
	it.each([
		['placement="below"', 'placement="above"'],
		['placement="above"', 'placement="below"'],
		['orientation="under"', 'orientation="over"'],
		['placement="below"', 'orientation="over"'],
	])(
		'draws both slurs when two join the same chords with %s and %s',
		async (first, second) => {
			const sides = await buildSides(
				`<notations><slur type="start" number="1" ${first}/><slur type="start" number="2" ${second}/></notations>`,
				'',
			);
			expect(sides.sort()).toEqual([false, true]);
		},
	);

	it('draws both slurs when opposite written sides sit on different notes of a chord', async () => {
		const sides = await buildSides(
			'<notations><slur type="start" number="1" placement="below"/></notations>',
			'<notations><slur type="start" number="2" placement="above"/></notations>',
		);
		expect(sides.sort()).toEqual([false, true]);
	});

	it('keeps both sides across a system break', async () => {
		const sides = await buildSides(
			'<notations><slur type="start" number="1" placement="below"/><slur type="start" number="2" placement="above"/></notations>',
			'',
			{ wrapped: true },
		);
		expect(sides.sort()).toEqual([false, false, true, true]);
	});

	it('collapses note-for-note unplaced chord slurs to one bow', async () => {
		const sides = await buildSides(
			'<notations><slur type="start" number="1"/></notations>',
			'<notations><slur type="start" number="2"/></notations>',
		);
		expect(sides).toHaveLength(1);
	});

	it.each([
		['placement="above"', 'placement="above"'],
		['placement="below"', 'placement="below"'],
		['placement="above"', 'orientation="over"'],
		['placement="below"', 'orientation="under"'],
		['placement="above"', ''],
	])(
		'collapses same-side duplicates (%s and %s) to one bow',
		async (first, second) => {
			const sides = await buildSides(
				`<notations><slur type="start" number="1" ${first}/></notations>`,
				`<notations><slur type="start" number="2" ${second}/></notations>`,
			);
			expect(sides).toHaveLength(1);
		},
	);
});

async function buildSides(
	leadStart: string,
	upperStart: string,
	{ wrapped = false } = {},
): Promise<boolean[]> {
	const doc =
		await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff>${leadStart}</note>
    <note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff>${upperStart}</note>
    <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="stop" number="1"/><slur type="stop" number="2"/></notations></note>
    <note><chord/><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  </measure></part>
</score-partwise>`);
	const chords = doc.score.parts[0]?.measures[0]?.chords ?? [];
	const firstNote = new StaveNote({
		keys: ['B/4', 'E/5'],
		clef: 'treble',
		duration: 'q',
		stemDirection: -1,
	}).setStave(new Stave(0, 0, 400));
	const secondNote = new StaveNote({
		keys: ['E/5', 'A/5'],
		clef: 'treble',
		duration: 'q',
		stemDirection: -1,
	}).setStave(new Stave(0, wrapped ? 200 : 0, 400));
	new TickContext().addTickable(firstNote).preFormat().setX(40);
	new TickContext()
		.addTickable(secondNote)
		.preFormat()
		.setX(wrapped ? 40 : 140);
	const byLead = new Map<Note, StaveNote>();
	if (chords[0]) {
		byLead.set(chords[0].lead, firstNote);
	}
	if (chords[1]) {
		byLead.set(chords[1].lead, secondNote);
	}
	const slurs = new SlurBuilder(
		new CurveConnectors(new ScoreReader(new DynamicGlyphs())),
		Appearance.NONE,
	).build(chords, byLead, {
		wraps: (from, to) =>
			(to.getStave()?.getY() ?? 0) > (from.getStave()?.getY() ?? 0),
	});
	return slurs.map((slur) => slur.bulgeUp);
}
