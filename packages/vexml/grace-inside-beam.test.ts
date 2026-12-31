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
import type { DisplayTuplet } from './display-tuplet';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { NotationTranslator } from './notation-translator';
import { ScoreReader } from './score-reader';
import { SpannerBuilder } from './spanner-builder';
import { TabVoiceTranslator } from './tab-voice-translator';
import { VoiceBuilder } from './voice-builder';
import { VoiceTranslator } from './voice-translator';

describe('grace note inside a beam', () => {
	it('keeps four beamed eighths whole across an un-beamed slashed grace note', () => {
		const { notes, beams } = notation([
			note({ beam: 'begin', stem: 'up' }),
			note({ beam: 'continue', stem: 'up' }),
			note({ grace: true, slash: true, stem: 'up' }),
			note({ beam: 'continue', stem: 'up' }),
			note({ beam: 'end', stem: 'up' }),
		]);
		expect(beams).toHaveLength(1);
		expect(beams[0]?.getNotes()).toEqual(notes);
	});

	it('keeps both the main beam and the grace pair beam when a beamed grace pair sits inside', () => {
		const { notes, beams } = notation([
			note({ beam: 'begin', stem: 'up' }),
			note({ grace: true, type: '16th', beam: 'begin', beam2: 'begin' }),
			note({ grace: true, type: '16th', beam: 'end', beam2: 'end' }),
			note({ beam: 'end', stem: 'up' }),
		]);
		expect(beams).toHaveLength(1);
		expect(beams[0]?.getNotes()).toEqual(notes);
		const group = notes[1]
			?.getModifiers()
			.find((mod): mod is GraceNoteGroup => mod instanceof GraceNoteGroup);
		const graces = group?.getGraceNotes() ?? [];
		expect(graces).toHaveLength(2);
		expect(graces.every((grace) => grace.getBeam() !== undefined)).toBe(true);
	});

	it('keeps stems-down 16ths beamed across a slashed grace note', () => {
		const { notes, beams } = notation([
			note({
				type: '16th',
				step: 'D',
				octave: 5,
				stem: 'down',
				beam: 'begin',
				beam2: 'begin',
			}),
			note({
				grace: true,
				slash: true,
				type: '16th',
				step: 'E',
				octave: 5,
				stem: 'up',
			}),
			note({
				type: '16th',
				step: 'D',
				octave: 5,
				stem: 'down',
				beam: 'continue',
				beam2: 'continue',
			}),
			note({
				type: '16th',
				step: 'C',
				octave: 5,
				stem: 'down',
				beam: 'continue',
				beam2: 'continue',
			}),
			note({
				type: '16th',
				step: 'B',
				octave: 4,
				stem: 'down',
				beam: 'end',
				beam2: 'end',
			}),
		]);
		expect(beams).toHaveLength(1);
		expect(beams[0]?.getNotes()).toEqual(notes);
	});

	it('keeps a beamed triplet whole across a grace note and drops its bracket', () => {
		const { notes, beams, tuplets } = notation([
			note({ beam: 'begin', stem: 'up', tuplet: 'start', timeMod: [3, 2] }),
			note({ grace: true, slash: true, stem: 'up' }),
			note({ beam: 'continue', stem: 'up', timeMod: [3, 2] }),
			note({ beam: 'end', stem: 'up', tuplet: 'stop', timeMod: [3, 2] }),
		]);
		expect(beams).toHaveLength(1);
		expect(beams[0]?.getNotes()).toEqual(notes);
		expect(tuplets).toHaveLength(1);
		expect((tuplets[0] as DisplayTuplet).isBracketed()).toBe(false);
	});

	it('keeps a cross-staff beamed group whole across a grace note', () => {
		const { notes, beams } = crossStaff([
			note({ staff: 1, beam: 'begin', stem: 'down' }),
			note({ staff: 1, grace: true, slash: true, stem: 'up' }),
			note({ staff: 2, step: 'C', octave: 3, beam: 'continue', stem: 'up' }),
			note({ staff: 2, step: 'D', octave: 3, beam: 'end', stem: 'up' }),
		]);
		expect(beams).toHaveLength(1);
		expect(beams[0]?.getNotes()).toEqual(notes);
	});

	it('keeps a TAB rhythm beam whole across a grace note with stems above and below', () => {
		const specs = [
			note({ beam: 'begin' }),
			note({ beam: 'continue' }),
			note({ grace: true, slash: true }),
			note({ beam: 'continue' }),
			note({ beam: 'end' }),
		];
		const above = tab(specs, 'above');
		expect(above.beams).toHaveLength(1);
		expect(above.beams[0]?.getNotes()).toEqual(above.notes);

		const below = tab(specs, 'below');
		expect(below.beams).toHaveLength(1);
		expect(below.beams[0]?.getNotes()).toEqual(below.notes);
	});

	it('preserves secondary beam breaks next to a grace note', () => {
		const { measure, reader } = build(
			[
				note({ type: '16th', beam: 'begin', beam2: 'begin' }),
				note({ type: '16th', beam: 'continue', beam2: 'end' }),
				note({ grace: true, slash: true, type: '16th' }),
				note({ type: '16th', beam: 'continue', beam2: 'begin' }),
				note({ type: '16th', beam: 'end', beam2: 'end' }),
			],
			'none',
		);
		const runs = reader.beamRuns(measure.notes);
		expect(runs).toHaveLength(1);
		expect(runs[0]?.notes).toHaveLength(4);
		expect(runs[0]?.breaksAfter).toEqual([1]);
	});

	it('keeps a beam whole across a rest and a grace together', () => {
		const restAndGrace = notation([
			note({ beam: 'begin', stem: 'up' }),
			note({ rest: true }),
			note({ grace: true, slash: true }),
			note({ beam: 'end', stem: 'up' }),
		]);
		expect(restAndGrace.beams).toHaveLength(1);
		expect(restAndGrace.beams[0]?.getNotes()).toEqual(
			restAndGrace.notes.filter((n) => !n.isRest()),
		);
	});

	it('keeps controls intact for leading graces, after-graces, and rests under a beam', () => {
		const leading = notation([
			note({ grace: true, slash: true }),
			note({ beam: 'begin', stem: 'up' }),
			note({ beam: 'end', stem: 'up' }),
		]);
		expect(leading.beams).toHaveLength(1);
		expect(leading.beams[0]?.getNotes()).toEqual(leading.notes);

		const afterGrace = notation([
			note({ beam: 'begin', stem: 'up' }),
			note({ beam: 'end', stem: 'up' }),
			note({ grace: true, slash: true }),
		]);
		expect(afterGrace.beams).toHaveLength(1);
		expect(afterGrace.beams[0]?.getNotes()).toEqual(afterGrace.notes);

		const restInBeam = notation([
			note({ beam: 'begin', stem: 'up' }),
			note({ rest: true }),
			note({ beam: 'end', stem: 'up' }),
		]);
		expect(restInBeam.beams).toHaveLength(1);
		expect(restInBeam.beams[0]?.getNotes()).toEqual(
			restInBeam.notes.filter((n) => !n.isRest()),
		);
	});
});

type NoteSpec = {
	beam?: string;
	beam2?: string;
	stem?: string;
	rest?: boolean;
	grace?: boolean;
	slash?: boolean;
	type?: string;
	step?: string;
	octave?: number;
	staff?: number;
	tuplet?: 'start' | 'stop';
	timeMod?: [number, number];
};

function note({
	beam,
	beam2,
	stem,
	rest,
	grace,
	slash,
	type = 'eighth',
	step = 'G',
	octave = 4,
	staff = 1,
	tuplet,
	timeMod,
}: NoteSpec): string {
	const duration = type === '16th' ? 1 : 2;
	return `<note>
		${grace ? `<grace${slash ? ' slash="yes"' : ''}/>` : ''}
		${rest ? '<rest/>' : `<pitch><step>${step}</step><octave>${octave}</octave></pitch>`}
		${grace ? '' : `<duration>${duration}</duration>`}<voice>1</voice><type>${type}</type>
		${
			timeMod
				? `<time-modification><actual-notes>${timeMod[0]}</actual-notes><normal-notes>${timeMod[1]}</normal-notes></time-modification>`
				: ''
		}
		${stem ? `<stem>${stem}</stem>` : ''}
		<staff>${staff}</staff>
		${beam ? `<beam number="1">${beam}</beam>` : ''}
		${beam2 ? `<beam number="2">${beam2}</beam>` : ''}
		<notations>
			${tuplet ? `<tuplet type="${tuplet}"/>` : ''}
			${rest ? '' : '<technical><string>1</string><fret>3</fret></technical>'}
		</notations>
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
	return {
		notes: drawn(
			measure.notes.filter((n) => !n.isGrace),
			byLead,
		),
		beams: pending.beams,
		tuplets: pending.tuplets,
	};
}

function crossStaff(notes: string[]) {
	const { measure, reader, builder, byLead } = build(notes, 'none', 2);
	const treble = builder.buildNotes(
		new Stave(0, 0, 400),
		0,
		reader.staffVoices(measure, '1'),
		'treble',
		{},
	);
	const bass = builder.buildNotes(
		new Stave(0, 100, 400),
		1,
		reader.staffVoices(measure, '2'),
		'bass',
		{},
	);
	builder.buildPartBeams([treble, bass]);
	return {
		notes: drawn(
			measure.notes.filter((n) => !n.isGrace),
			byLead,
		),
		beams: [...treble.beams, ...bass.beams],
	};
}

function tab(notes: string[], placement: TabStemPlacement) {
	const { measure, reader, builder, byTabLead } = build(notes, placement);
	const pending = builder.buildTabNotes(
		new TabStave(0, 0, 400),
		0,
		reader.staffVoices(measure, '1'),
		null,
	);
	return {
		notes: drawn(
			measure.notes.filter((n) => !n.isGrace),
			byTabLead,
		),
		beams: pending.beams,
	};
}

function drawn<T>(notes: Note[], byLead: Map<Note, T>): T[] {
	return notes
		.map((lead) => byLead.get(lead))
		.filter((tickable): tickable is T => tickable !== undefined);
}

function build(notes: string[], placement: TabStemPlacement, staves = 1) {
	const clefs =
		staves === 2
			? '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>'
			: '<clef><sign>G</sign><line>2</line></clef>';
	const measure = new MDOMParser().parseFromString(`<?xml version="1.0"?>
		<score-partwise version="4.0">
			<part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
			<part id="P1"><measure number="1">
				<attributes>
					<divisions>4</divisions>
					<time><beats>4</beats><beat-type>4</beat-type></time>
					${clefs}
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
