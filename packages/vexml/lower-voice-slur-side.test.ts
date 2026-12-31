import { describe, expect, it } from 'bun:test';
import type { Note } from '@stringsync/mdom';
import { Stave, StaveNote, TickContext } from 'vexflow/core';
import { Appearance } from './appearance';
import { CurveConnectors } from './curve-connectors';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';
import { SlurBuilder } from './slur-builder';

describe('SlurBuilder mixed-stem multi-voice side', () => {
	it('bows a lower-voice mixed-stem slur down away from the upper voice in both stem orders', async () => {
		const downThenUp = await slurSides([
			{ key: 'F/4', x: 20, stem: 1, voice: 1 },
			{ key: 'A/4', x: 100, stem: 1, voice: 1 },
			{ key: 'C/4', x: 20, stem: -1, voice: 2, slur: 'start' },
			{ key: 'B/3', x: 100, stem: 1, voice: 2, slur: 'stop' },
		]);
		const upThenDown = await slurSides([
			{ key: 'F/4', x: 20, stem: 1, voice: 1 },
			{ key: 'A/4', x: 100, stem: 1, voice: 1 },
			{ key: 'C/4', x: 20, stem: 1, voice: 2, slur: 'start' },
			{ key: 'B/3', x: 100, stem: -1, voice: 2, slur: 'stop' },
		]);
		expect({ downThenUp, upThenDown }).toEqual({
			downThenUp: [false],
			upThenDown: [false],
		});
	});

	it('bows an upper-voice mixed-stem slur up away from the lower voice in both stem orders', async () => {
		const downThenUp = await slurSides([
			{ key: 'F/5', x: 20, stem: -1, voice: 1, slur: 'start' },
			{ key: 'A/4', x: 100, stem: 1, voice: 1, slur: 'stop' },
			{ key: 'C/4', x: 20, stem: -1, voice: 2 },
			{ key: 'B/3', x: 100, stem: -1, voice: 2 },
		]);
		const upThenDown = await slurSides([
			{ key: 'A/4', x: 20, stem: 1, voice: 1, slur: 'start' },
			{ key: 'F/5', x: 100, stem: -1, voice: 1, slur: 'stop' },
			{ key: 'C/4', x: 20, stem: -1, voice: 2 },
			{ key: 'B/3', x: 100, stem: -1, voice: 2 },
		]);
		expect({ downThenUp, upThenDown }).toEqual({
			downThenUp: [true],
			upThenDown: [true],
		});
	});

	it('keeps a lower-voice mixed-stem slur below across a system break', async () => {
		const sides = await slurSides(
			[
				{ key: 'F/4', x: 20, stem: 1, voice: 1, row: 0 },
				{ key: 'C/4', x: 20, stem: -1, voice: 2, row: 0, slur: 'start' },
				{ key: 'A/4', x: 20, stem: 1, voice: 1, row: 200 },
				{ key: 'B/3', x: 20, stem: 1, voice: 2, row: 200, slur: 'stop' },
			],
			{ wrapped: true },
		);
		expect(sides).toEqual([false, false]);
	});

	it('lets a written placement override the voice side', async () => {
		const forcedAbove = await slurSides([
			{ key: 'F/4', x: 20, stem: 1, voice: 1 },
			{ key: 'A/4', x: 100, stem: 1, voice: 1 },
			{
				key: 'C/4',
				x: 20,
				stem: -1,
				voice: 2,
				slur: 'start',
				attrs: 'placement="above"',
			},
			{ key: 'B/3', x: 100, stem: 1, voice: 2, slur: 'stop' },
		]);
		const forcedBelow = await slurSides([
			{
				key: 'F/5',
				x: 20,
				stem: -1,
				voice: 1,
				slur: 'start',
				attrs: 'placement="below"',
			},
			{ key: 'A/4', x: 100, stem: 1, voice: 1, slur: 'stop' },
			{ key: 'C/4', x: 20, stem: -1, voice: 2 },
			{ key: 'B/3', x: 100, stem: -1, voice: 2 },
		]);
		expect({ forcedAbove, forcedBelow }).toEqual({
			forcedAbove: [true],
			forcedBelow: [false],
		});
	});

	it('breaks an exact-unison tie using the other voice stem direction', async () => {
		const lowerUnderUp = await slurSides([
			{ key: 'E/4', x: 20, stem: 1, voice: 1 },
			{ key: 'E/4', x: 100, stem: 1, voice: 1 },
			{ key: 'E/4', x: 20, stem: -1, voice: 2, slur: 'start' },
			{ key: 'E/4', x: 100, stem: 1, voice: 2, slur: 'stop' },
		]);
		const upperOverDown = await slurSides([
			{ key: 'E/4', x: 20, stem: -1, voice: 1, slur: 'start' },
			{ key: 'E/4', x: 100, stem: 1, voice: 1, slur: 'stop' },
			{ key: 'E/4', x: 20, stem: -1, voice: 2 },
			{ key: 'E/4', x: 100, stem: -1, voice: 2 },
		]);
		expect({ lowerUnderUp, upperOverDown }).toEqual({
			lowerUnderUp: [false],
			upperOverDown: [true],
		});
	});

	it('controls: keeps single-voice mixed stems above and matching-stem two-voice slurs unchanged', async () => {
		const singleVoiceMixed = await slurSides([
			{ key: 'C/4', x: 20, stem: -1, voice: 1, slur: 'start' },
			{ key: 'B/3', x: 100, stem: 1, voice: 1, slur: 'stop' },
		]);
		const matchingLower = await slurSides([
			{ key: 'F/4', x: 20, stem: 1, voice: 1 },
			{ key: 'A/4', x: 100, stem: 1, voice: 1 },
			{ key: 'C/4', x: 20, stem: -1, voice: 2, slur: 'start' },
			{ key: 'E/4', x: 100, stem: -1, voice: 2, slur: 'stop' },
		]);
		const matchingUpper = await slurSides([
			{ key: 'F/4', x: 20, stem: 1, voice: 1, slur: 'start' },
			{ key: 'A/4', x: 100, stem: 1, voice: 1, slur: 'stop' },
			{ key: 'C/4', x: 20, stem: -1, voice: 2 },
			{ key: 'E/4', x: 100, stem: -1, voice: 2 },
		]);
		expect({ singleVoiceMixed, matchingLower, matchingUpper }).toEqual({
			singleVoiceMixed: [true],
			matchingLower: [false],
			matchingUpper: [true],
		});
	});
});

type NoteSpec = {
	key: string;
	x: number;
	stem: 1 | -1;
	voice: number;
	row?: number;
	slur?: 'start' | 'stop';
	attrs?: string;
};

async function slurSides(
	specs: NoteSpec[],
	{ wrapped = false } = {},
): Promise<boolean[]> {
	const xmlNotes = specs
		.map((spec) => {
			const [step, octave] = spec.key.split('/');
			const notations = spec.slur
				? `<notations><slur type="${spec.slur}" number="1"${spec.attrs ? ` ${spec.attrs}` : ''}/></notations>`
				: '';
			return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><voice>${spec.voice}</voice><type>quarter</type><staff>1</staff>${notations}</note>`;
		})
		.join('');
	const doc =
		await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
    ${xmlNotes}
  </measure></part>
</score-partwise>`);
	const chords = doc.score.parts[0]?.measures[0]?.chords ?? [];
	const staves = new Map<number, Stave>();
	const staveAt = (row: number) => {
		let stave = staves.get(row);
		if (!stave) {
			stave = new Stave(0, row, 400);
			staves.set(row, stave);
		}
		return stave;
	};
	const byLead = new Map<Note, StaveNote>();
	specs.forEach((spec, i) => {
		const note = new StaveNote({
			keys: [spec.key],
			clef: 'treble',
			duration: 'q',
			stemDirection: spec.stem,
		}).setStave(staveAt(spec.row ?? 0));
		new TickContext().addTickable(note).preFormat().setX(spec.x);
		const chord = chords[i];
		if (chord) {
			byLead.set(chord.lead, note);
		}
	});
	const slurs = new SlurBuilder(
		new CurveConnectors(new ScoreReader(new DynamicGlyphs())),
		Appearance.NONE,
	).build(chords, byLead, {
		wraps: wrapped
			? (from, to) =>
					(to.getStave()?.getY() ?? 0) > (from.getStave()?.getY() ?? 0)
			: () => false,
	});
	return slurs.map((slur) => slur.bulgeUp);
}
