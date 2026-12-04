import { describe, expect, it } from 'bun:test';
import { groupBeamRuns, MDOMParser } from '@stringsync/mdom';
import { StaveNote, Stem } from 'vexflow/core';
import { Appearance } from './appearance';
import { BeamBuilder } from './beam-builder';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';

describe('BeamBuilder', () => {
	it('collapses a cramped same-staff opposite-stem beam to the majority stem direction', () => {
		const { builder, groups, byLead, staveNotes } = buildGroup(
			[
				{ step: 'F', octave: 2, stem: 'up' },
				{ step: 'G', octave: 3, stem: 'down' },
				{ step: 'F', octave: 3, stem: 'down' },
				{ step: 'E', octave: 3, stem: 'down' },
			],
			'bass',
		);
		builder.build(groups, byLead, { defaultStem: 'down' });
		expect(staveNotes.map((n) => n.getStemDirection())).toEqual([
			Stem.DOWN,
			Stem.DOWN,
			Stem.DOWN,
			Stem.DOWN,
		]);
	});

	it('breaks a cramped opposite-stem tie using defaultStem', () => {
		const { builder, groups, byLead, staveNotes } = buildGroup(
			[
				{ step: 'F', octave: 2, stem: 'up' },
				{ step: 'E', octave: 3, stem: 'down' },
			],
			'bass',
		);
		builder.build(groups, byLead, { defaultStem: 'down' });
		expect(staveNotes.map((n) => n.getStemDirection())).toEqual([
			Stem.DOWN,
			Stem.DOWN,
		]);
	});

	it('preserves a wide same-staff kneed beam', () => {
		const { builder, groups, byLead, staveNotes } = buildGroup(
			[
				{ step: 'A', octave: 5, stem: 'down' },
				{ step: 'C', octave: 4, stem: 'up' },
			],
			'treble',
		);
		builder.build(groups, byLead);
		expect(staveNotes.map((n) => n.getStemDirection())).toEqual([
			Stem.DOWN,
			Stem.UP,
		]);
	});

	it('preserves a cross-staff opposite-stem beam even across close staff lines', () => {
		const { builder, groups, byLead, staveNotes } = buildGroup(
			[
				{ step: 'F', octave: 2, stem: 'up' },
				{ step: 'E', octave: 3, stem: 'down' },
			],
			'bass',
		);
		const [first, second] = staveNotes;
		if (!first || !second) {
			throw new Error('expected two notes');
		}
		const rowOf = new Map([
			[first, 1],
			[second, 0],
		]);
		builder.build(groups, byLead, { rowOf });
		expect(staveNotes.map((n) => n.getStemDirection())).toEqual([
			Stem.UP,
			Stem.DOWN,
		]);
	});
});

function buildGroup(
	specs: { step: string; octave: number; stem: 'up' | 'down' }[],
	clef: 'treble' | 'bass',
) {
	const notesXml = specs
		.map(({ step, octave, stem }, i) => {
			let beamState = 'continue';
			if (i === 0) {
				beamState = 'begin';
			} else if (i === specs.length - 1) {
				beamState = 'end';
			}
			return `
      <note>
        <pitch><step>${step}</step><octave>${octave}</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>eighth</type>
        <stem>${stem}</stem>
        <beam number="1">${beamState}</beam>
      </note>`;
		})
		.join('');
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <clef><sign>${clef === 'bass' ? 'F' : 'G'}</sign><line>${clef === 'bass' ? '4' : '2'}</line></clef>
      </attributes>${notesXml}
    </measure>
  </part>
</score-partwise>`;
	const doc = new MDOMParser().parseFromString(xml);
	const reader = new ScoreReader(new DynamicGlyphs());
	const mdomNotes = doc.score.parts[0]?.measures[0]?.notes ?? [];
	const byLead = new Map<(typeof mdomNotes)[number], StaveNote>();
	for (let i = 0; i < mdomNotes.length; i++) {
		const note = mdomNotes[i];
		const spec = specs[i];
		if (!note || !spec) {
			continue;
		}
		byLead.set(
			note,
			new StaveNote({
				keys: [`${spec.step.toLowerCase()}/${spec.octave}`],
				clef,
				duration: '8',
				stemDirection: spec.stem === 'up' ? Stem.UP : Stem.DOWN,
			}),
		);
	}
	const groups = groupBeamRuns(mdomNotes);
	const builder = new BeamBuilder(reader, Appearance.NONE);
	return { builder, groups, byLead, staveNotes: [...byLead.values()] };
}
