import { describe, expect, it } from 'bun:test';
import { MDOMParser, type Note } from '@stringsync/mdom';
import {
	GraceNoteGroup,
	Stave,
	type StaveNote,
	type TabNote,
	TabStave,
} from 'vexflow/core';
import { BarlineTranslator } from './barline-translator';
import { ChordTranslator } from './chord-translator';
import type { TabStemPlacement } from './config';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { NotationTranslator } from './notation-translator';
import { ScoreReader } from './score-reader';
import { SpannerBuilder } from './spanner-builder';
import { TabVoiceTranslator } from './tab-voice-translator';
import { VoiceBuilder } from './voice-builder';
import { VoiceTranslator } from './voice-translator';

const BEAMED = ['begin', 'continue', 'continue', 'continue', 'end'];

describe('<stem>none</stem>', () => {
	it('draws a beamed notation group with no stems, flags or beam', () => {
		const { notes, beams } = notation(
			BEAMED.map((beam) => note({ beam, stem: 'none' })),
		);
		expect(beams).toEqual([]);
		expect(notes.map((n) => n.hasStem() || n.hasFlag())).toEqual(
			BEAMED.map(() => false),
		);
	});

	it('splits a notation beam around a stemless note', () => {
		const { notes, beams } = notation(
			BEAMED.map((beam, i) => note({ beam, stem: i === 2 ? 'none' : '' })),
		);
		expect(beams.map((beam) => beam.getNotes())).toEqual([
			notes.slice(0, 2),
			notes.slice(3),
		]);
		expect(notes[2]?.hasStem()).toBe(false);
	});

	it('flags a note the split leaves alone', () => {
		const { notes, beams } = notation(
			BEAMED.slice(2).map((beam, i) =>
				note({ beam, stem: i === 1 ? 'none' : 'up' }),
			),
		);
		expect(beams).toEqual([]);
		expect(notes.map((n) => n.hasFlag())).toEqual([true, false, true]);
	});

	it('keeps a beam of stemmed notes whole', () => {
		const { beams } = notation([
			note({ beam: 'begin' }),
			note({ beam: 'continue' }),
			note({ beam: 'end' }),
		]);
		expect(beams).toHaveLength(1);
	});

	it('keeps a beam whole across a stemless rest', () => {
		const { beams } = notation([
			note({ beam: 'begin' }),
			note({ beam: 'continue', stem: 'none', rest: true }),
			note({ beam: 'end' }),
		]);
		expect(beams).toHaveLength(1);
	});

	it('keeps a beam whole across a hidden stemless note', () => {
		const { beams } = notation([
			note({ beam: 'begin' }),
			note({ beam: 'continue', stem: 'none', hidden: true }),
			note({ beam: 'end' }),
		]);
		expect(beams).toHaveLength(1);
	});

	it('splits a grace beam around a stemless grace note', () => {
		const { notes } = notation([
			...['', 'none', '', ''].map((stem) => note({ stem, grace: true })),
			note({}),
		]);
		const group = notes
			.at(-1)
			?.getModifiers()
			.find((mod): mod is GraceNoteGroup => mod instanceof GraceNoteGroup);
		const graces = group?.getGraceNotes() ?? [];
		expect(graces.map((grace) => (grace as StaveNote).hasStem())).toEqual([
			true,
			false,
			true,
			true,
		]);
		expect(graces.map((grace) => grace.getBeam() !== undefined)).toEqual([
			false,
			false,
			true,
			true,
		]);
	});

	it('draws stemless TAB notes bare with stems above', () => {
		const { notes, beams } = tab(
			[
				...BEAMED.map((beam) => note({ beam, stem: 'none' })),
				note({ stem: 'none' }),
				note({}),
			],
			'above',
		);
		expect(beams).toEqual([]);
		expect(notes.map((n) => n.hasStem())).toEqual([
			...BEAMED.map(() => false),
			false,
			true,
		]);
	});

	it('splits a TAB beam around a stemless note with stems above', () => {
		const { notes, beams } = tab(
			BEAMED.map((beam, i) => note({ beam, stem: i === 2 ? 'none' : '' })),
			'above',
		);
		expect(beams.map((beam) => beam.getNotes())).toEqual([
			notes.slice(0, 2),
			notes.slice(3),
		]);
		expect(notes[2]?.hasStem()).toBe(false);
	});

	it('draws stemless TAB notes bare with stems below', () => {
		const { notes, beams } = tab(
			[
				...BEAMED.map((beam) => note({ beam, stem: 'none' })),
				note({ stem: 'none' }),
				note({}),
			],
			'below',
		);
		expect(beams).toEqual([]);
		expect(notes.map((n) => n.hasStem())).toEqual([
			...BEAMED.map(() => false),
			false,
			true,
		]);
	});

	it('splits a TAB beam around a stemless note with stems below', () => {
		const { notes, beams } = tab(
			BEAMED.map((beam, i) => note({ beam, stem: i === 2 ? 'none' : '' })),
			'below',
		);
		expect(beams.map((beam) => beam.getNotes())).toEqual([
			notes.slice(0, 2),
			notes.slice(3),
		]);
		expect(notes[2]?.hasStem()).toBe(false);
	});
});

type NoteSpec = {
	beam?: string;
	stem?: string;
	rest?: boolean;
	hidden?: boolean;
	grace?: boolean;
};

function note({ beam, stem, rest, hidden, grace }: NoteSpec): string {
	return `<note${hidden ? ' print-object="no"' : ''}>
		${grace ? '<grace/>' : ''}
		${rest ? '<rest/>' : '<pitch><step>G</step><octave>4</octave></pitch>'}
		${grace ? '' : '<duration>1</duration>'}<voice>1</voice><type>eighth</type>
		${stem ? `<stem>${stem}</stem>` : ''}
		${beam ? `<beam number="1">${beam}</beam>` : ''}
		${rest ? '' : '<notations><technical><string>1</string><fret>3</fret></technical></notations>'}
	</note>`;
}

function notation(notes: string[]) {
	const { measure, reader, builder, byLead } = build(notes, 'none');
	const pending = builder.buildNotes(
		new Stave(0, 0, 400),
		0,
		reader.staffVoices(measure, '1'),
		'treble',
		{},
	);
	builder.buildPartBeams([pending]);
	return { notes: drawn(measure.notes, byLead), beams: pending.beams };
}

function tab(notes: string[], placement: TabStemPlacement) {
	const { measure, reader, builder, byTabLead } = build(notes, placement);
	const pending = builder.buildTabNotes(
		new TabStave(0, 0, 400),
		0,
		reader.staffVoices(measure, '1'),
		null,
	);
	return { notes: drawn(measure.notes, byTabLead), beams: pending.beams };
}

function drawn<T>(notes: Note[], byLead: Map<Note, T>): T[] {
	return notes
		.map((lead) => byLead.get(lead))
		.filter((tickable): tickable is T => tickable !== undefined);
}

function build(notes: string[], placement: TabStemPlacement) {
	const measure = new MDOMParser().parseFromString(`<?xml version="1.0"?>
		<score-partwise version="4.0">
			<part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
			<part id="P1"><measure number="1">
				<attributes>
					<divisions>2</divisions>
					<time><beats>4</beats><beat-type>4</beat-type></time>
					<clef><sign>G</sign><line>2</line></clef>
				</attributes>
				${notes.join('')}
			</measure></part>
		</score-partwise>`).score.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('missing measure');
	}
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const byLead = new Map<Note, StaveNote>();
	const byTabLead = new Map<Note, TabNote>();
	const builder = new VoiceBuilder(
		new VoiceTranslator(
			new ChordTranslator(durations, new NotationTranslator(reader), reader),
			durations,
			new BarlineTranslator(),
			reader,
		),
		new TabVoiceTranslator(durations, reader, placement),
		reader,
		new SpannerBuilder(reader),
		{
			softmaxFactor: 100,
			octaveShiftByNote: new Map(),
			byLead,
			byTabLead,
			byTabGhost: new Map(),
		},
	);
	return { measure, reader, builder, byLead, byTabLead };
}
