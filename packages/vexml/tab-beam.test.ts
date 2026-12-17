import { describe, expect, it } from 'bun:test';
import { groupBeamRuns, MDOMParser } from '@stringsync/mdom';
import { Formatter, Stem, TabNote, TabStave, Voice } from 'vexflow/core';
import { Appearance } from './appearance';
import { BeamBuilder } from './beam-builder';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';
import type { SpacedBeam } from './spaced-beam';

describe('TAB rhythm beams', () => {
	it('builds flat below-staff beams for beamed TAB notes and keeps unbeamed notes flagged', () => {
		const { stave, tabNotes, beams } = parseAndFormatTab(
			[
				{
					str: 1,
					fret: 0,
					type: 'eighth',
					duration: 2,
					beams: [{ number: 1, text: 'begin' }],
				},
				{
					str: 4,
					fret: 5,
					type: 'eighth',
					duration: 2,
					beams: [{ number: 1, text: 'continue' }],
				},
				{
					str: 6,
					fret: 3,
					type: 'eighth',
					duration: 2,
					beams: [{ number: 1, text: 'end' }],
				},
				{ str: 2, fret: 1, type: 'eighth', duration: 2 },
			],
			'below',
		);

		expect(beams).toHaveLength(1);
		const beam = beams[0] as SpacedBeam;
		expect(beam.slope).toBe(0);
		expect(beam.renderOptions.flatBeams).toBe(true);
		expect(beam.getStemDirection()).toBe(Stem.DOWN);
		expect(beam.getBeamYToDraw()).toBeGreaterThan(stave.getBottomLineY());

		expect(tabNotes[0]?.getBeam()).toBe(beam);
		expect(tabNotes[1]?.getBeam()).toBe(beam);
		expect(tabNotes[2]?.getBeam()).toBe(beam);
		expect(tabNotes[3]?.getBeam()).toBeUndefined();
	});

	it('builds flat above-staff beams above the top TAB line even when string numbers vary', () => {
		const { stave, tabNotes, beams } = parseAndFormatTab(
			[
				{
					str: 6,
					fret: 0,
					type: 'eighth',
					duration: 2,
					beams: [{ number: 1, text: 'begin' }],
				},
				{
					str: 3,
					fret: 2,
					type: 'eighth',
					duration: 2,
					beams: [{ number: 1, text: 'continue' }],
				},
				{
					str: 1,
					fret: 5,
					type: 'eighth',
					duration: 2,
					beams: [{ number: 1, text: 'end' }],
				},
			],
			'above',
		);

		expect(beams).toHaveLength(1);
		const beam = beams[0] as SpacedBeam;
		expect(beam.slope).toBe(0);
		expect(beam.getStemDirection()).toBe(Stem.UP);
		expect(beam.getBeamYToDraw()).toBeLessThan(stave.getYForLine(0));
		expect(tabNotes.every((n) => n.getBeam() === beam)).toBe(true);
	});

	it('supports 16th beams, backward hooks, and secondary beam breaks on TAB staves', () => {
		const { beams } = parseAndFormatTab(
			[
				{
					str: 2,
					fret: 3,
					type: 'eighth',
					duration: 3,
					dot: true,
					beams: [{ number: 1, text: 'begin' }],
				},
				{
					str: 2,
					fret: 5,
					type: '16th',
					duration: 1,
					beams: [
						{ number: 1, text: 'end' },
						{ number: 2, text: 'backward hook' },
					],
				},
				{
					str: 1,
					fret: 0,
					type: '16th',
					duration: 1,
					beams: [
						{ number: 1, text: 'begin' },
						{ number: 2, text: 'begin' },
					],
				},
				{
					str: 1,
					fret: 2,
					type: '16th',
					duration: 1,
					beams: [
						{ number: 1, text: 'continue' },
						{ number: 2, text: 'end' },
					],
				},
				{
					str: 1,
					fret: 3,
					type: '16th',
					duration: 1,
					beams: [
						{ number: 1, text: 'continue' },
						{ number: 2, text: 'begin' },
					],
				},
				{
					str: 1,
					fret: 5,
					type: '16th',
					duration: 1,
					beams: [
						{ number: 1, text: 'end' },
						{ number: 2, text: 'end' },
					],
				},
			],
			'below',
		);

		expect(beams).toHaveLength(2);
		const hookBeam = beams[0] as SpacedBeam;
		expect(hookBeam.getBeamCount()).toBe(2);
		const hookLines = hookBeam.getBeamLines('8');
		expect(hookLines).toHaveLength(1);
		expect((hookLines[0]?.end ?? 0) < (hookLines[0]?.start ?? 0)).toBe(true);

		const brokenBeam = beams[1] as SpacedBeam;
		expect(brokenBeam.getBeamCount()).toBe(2);
		expect(brokenBeam.getBeamLines('8')).toHaveLength(2);
	});
});

type TabNoteSpec = {
	str: number;
	fret: number;
	type: 'eighth' | '16th' | 'quarter';
	duration: number;
	dot?: boolean;
	beams?: Array<{ number: number; text: string; color?: string }>;
};

function parseAndFormatTab(specs: TabNoteSpec[], placement: 'above' | 'below') {
	const notesXml = specs
		.map((spec) => {
			const beamsXml = (spec.beams ?? [])
				.map(
					(b) =>
						`<beam number="${b.number}"${b.color ? ` color="${b.color}"` : ''}>${b.text}</beam>`,
				)
				.join('');
			return `
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>${spec.duration}</duration>
        <voice>1</voice>
        <type>${spec.type}</type>
        ${spec.dot ? '<dot />' : ''}
        ${beamsXml}
        <notations><technical><string>${spec.str}</string><fret>${spec.fret}</fret></technical></notations>
      </note>`;
		})
		.join('');
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <clef><sign>TAB</sign><line>5</line></clef>
        <staff-details><staff-lines>6</staff-lines></staff-details>
      </attributes>${notesXml}
    </measure>
  </part>
</score-partwise>`;
	const doc = new MDOMParser().parseFromString(xml);
	const reader = new ScoreReader(new DynamicGlyphs());
	const mdomNotes = doc.score.parts[0]?.measures[0]?.notes ?? [];
	const groups = groupBeamRuns(mdomNotes);
	const stave = new TabStave(10, 80, 420);
	const stemDirection = placement === 'above' ? Stem.UP : Stem.DOWN;
	const durationCodes: Record<TabNoteSpec['type'], string> = {
		eighth: '8',
		'16th': '16',
		quarter: 'q',
	};
	const byTabLead = new Map<(typeof mdomNotes)[number], TabNote>();
	const tabNotes = mdomNotes.map((mdomNote, i) => {
		const spec = specs[i];
		if (!spec) {
			throw new Error(`missing spec at index ${i}`);
		}
		const note = new TabNote(
			{
				positions: [{ str: spec.str, fret: spec.fret }],
				duration: durationCodes[spec.type],
				dots: spec.dot ? 1 : 0,
				stemDirection,
			},
			true,
		);
		note.setStave(stave);
		byTabLead.set(mdomNote, note);
		return note;
	});
	const builder = new BeamBuilder(reader, Appearance.NONE);
	const beams = builder.buildTab(groups, byTabLead);
	const voice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
	voice.addTickables(tabNotes);
	new Formatter().joinVoices([voice]).format([voice], 340);
	for (const beam of beams) {
		beam.postFormat();
	}
	return { stave, tabNotes, beams };
}
