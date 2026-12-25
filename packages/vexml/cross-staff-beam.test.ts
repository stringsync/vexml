import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { Stave, StaveNote, Stem, TickContext } from 'vexflow/core';
import { Appearance } from './appearance';
import { BeamBuilder } from './beam-builder';
import { resolveConfig } from './config';
import {
	isCrossStaffDoubleStemmed,
	outerCrossStaffStem,
	staffTopLine,
} from './cross-staff-beam';
import { DynamicGlyphs } from './dynamic-glyphs';
import { staffMiddleLine } from './middle-line-stem';
import { ScoreReader } from './score-reader';
import { snapshotConfig } from './snapshot-config';
import { SpacedBeam } from './spaced-beam';
import { crossStaffStems } from './voice-builder';

describe('outerCrossStaffStem', () => {
	const mid = staffMiddleLine(5);
	const top = staffTopLine(5);
	const note = (line: number, isLowerStaff: boolean) => ({
		line,
		middleLine: mid,
		topLine: top,
		isLowerStaff,
	});

	it('decides by own-staff middle-line majority with ties going down, independent of staff count', () => {
		// Staff count must not override notehead height: 3 high treble + 1 high bass still stems down.
		expect(
			outerCrossStaffStem([
				note(5.5, false),
				note(5, false),
				note(4.5, false),
				note(4.5, true),
			]),
		).toBe('down');
		expect(
			outerCrossStaffStem([
				note(1, false),
				note(2.5, true),
				note(1.5, true),
				note(1, true),
			]),
		).toBe('up');
		expect(
			outerCrossStaffStem([
				note(4, false),
				note(2, false),
				note(4, true),
				note(2, true),
			]),
		).toBe('down');
	});

	it('turns downward when a lower-staff note rises above its top visible line into the inter-staff gap', () => {
		// B3 on bass (line 5.5 > 5) intrudes into the inter-staff space, overriding a below-middle majority.
		expect(
			outerCrossStaffStem([
				note(1, false),
				note(2.5, false),
				note(2.5, true),
				note(5.5, true),
			]),
		).toBe('down');
		// A3 sits on the bass top line itself (line 5), so the boundary stays strict (> topLine).
		expect(
			outerCrossStaffStem([
				note(2.5, false),
				note(2.5, false),
				note(2.5, true),
				note(5, true),
			]),
		).toBe('up');
	});
});

describe('crossStaffStems crossStaffBeaming config', () => {
	const reader = new ScoreReader(new DynamicGlyphs());

	it('keeps default between-staves inward stems and unifies ascending and descending runs in outer mode', () => {
		const measure = parseMeasure(
			[
				eighth('G', 2, 2, 'begin'),
				eighth('C', 3, 2, 'continue'),
				eighth('E', 4, 1, 'continue'),
				eighth('G', 4, 1, 'end'),
				eighth('A', 5, 1, 'begin'),
				eighth('F', 5, 1, 'continue'),
				eighth('G', 3, 2, 'continue'),
				eighth('B', 3, 2, 'end'),
			].join(''),
		);
		const notes = measure.notes;

		const between = crossStaffStems(reader, measure, ['1', '2'], 'between');
		expect(notes.map((n) => between.get(n))).toEqual([
			'up',
			'up',
			'down',
			'down',
			'down',
			'down',
			'up',
			'up',
		]);

		const outer = crossStaffStems(reader, measure, ['1', '2'], 'outer');
		expect(notes.map((n) => outer.get(n))).toEqual([
			'up',
			'up',
			'up',
			'up',
			'down',
			'down',
			'down',
			'down',
		]);
	});

	it('unifies written inward-opposing kneebeam stems in outer mode while honoring explicit unified stems', () => {
		const measure = parseMeasure(
			[
				// Imported exporters often write inward down/up stems; outer mode collapses them while keeping explicit all-down.
				eighth('F', 4, 1, 'begin', { stem: 'down' }),
				eighth('D', 4, 1, 'continue', { stem: 'down' }),
				eighth('B', 2, 2, 'continue', { stem: 'up' }),
				eighth('G', 2, 2, 'end', { stem: 'up' }),
				eighth('G', 2, 2, 'begin', { stem: 'down' }),
				eighth('C', 3, 2, 'continue', { stem: 'down' }),
				eighth('E', 4, 1, 'continue', { stem: 'down' }),
				eighth('G', 4, 1, 'end', { stem: 'down' }),
			].join(''),
		);
		const notes = measure.notes;

		const between = crossStaffStems(reader, measure, ['1', '2'], 'between');
		expect(notes.slice(0, 4).map((n) => between.get(n))).toEqual([
			'down',
			'down',
			'up',
			'up',
		]);

		const outer = crossStaffStems(reader, measure, ['1', '2'], 'outer');
		expect(notes.map((n) => outer.get(n))).toEqual([
			'up',
			'up',
			'up',
			'up',
			'down',
			'down',
			'down',
			'down',
		]);
	});

	it('flips outer cross-staff beams away from a competing voice on the crossed staff', () => {
		const measure = parseMeasure(
			[
				eighth('A', 4, 1, 'begin', { voice: 1 }),
				eighth('F', 4, 1, 'continue', { voice: 1 }),
				eighth('D', 4, 2, 'continue', { voice: 1 }),
				eighth('A', 3, 2, 'end', { voice: 1 }),
				'<note><pitch><step>C</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>',
				'<backup><duration>16</duration></backup>',
				'<note><pitch><step>D</step><octave>2</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>',
				eighth('C', 3, 2, 'begin', { voice: 2 }),
				eighth('E', 4, 1, 'continue', { voice: 2 }),
				eighth('G', 4, 1, 'continue', { voice: 2 }),
				eighth('E', 4, 1, 'end', { voice: 2 }),
			].join(''),
		);

		const outer = crossStaffStems(reader, measure, ['1', '2'], 'outer');
		const voice1Beam = measure.notes.slice(0, 4);
		const voice2Beam = measure.notes.slice(6, 10);
		expect(voice1Beam.map((n) => outer.get(n))).toEqual([
			'up',
			'up',
			'up',
			'up',
		]);
		expect(voice2Beam.map((n) => outer.get(n))).toEqual([
			'down',
			'down',
			'down',
			'down',
		]);
	});
});

describe('crossStaffBeaming config, snapshotConfig, and flat outer beam geometry', () => {
	it('defaults to between and only records outer in snapshotConfig so existing snapshots stay compatible', () => {
		const defaultResolved = resolveConfig();
		expect(defaultResolved.crossStaffBeaming).toBe('between');
		expect('crossStaffBeaming' in snapshotConfig(defaultResolved)).toBe(false);

		const outerResolved = resolveConfig({ crossStaffBeaming: 'outer' });
		expect(outerResolved.crossStaffBeaming).toBe('outer');
		expect(snapshotConfig(outerResolved).crossStaffBeaming).toBe('outer');
	});

	it('flattens single-sided outer cross-staff beams and skips centered kneebeam layout', () => {
		const measure = parseMeasure(
			[
				eighth('C', 3, 2, 'begin'),
				eighth('E', 4, 1, 'continue'),
				eighth('G', 4, 1, 'continue'),
				eighth('C', 5, 1, 'end'),
			].join(''),
		);
		const reader = new ScoreReader(new DynamicGlyphs());
		const group = reader.beamRuns(measure.notes)[0];
		if (!group) {
			throw new Error('missing beam run');
		}
		const upper = new Stave(0, 40, 300);
		const lower = new Stave(0, 160, 300);
		const byLead = new Map();
		const rowOf = new Map<StaveNote, number>();
		const built: StaveNote[] = [];
		measure.notes.forEach((lead, idx) => {
			const isUpper = lead.staff === '1';
			const pitch = lead.pitch;
			if (!pitch) {
				return;
			}
			const note = new StaveNote({
				keys: [`${pitch.step.toLowerCase()}/${pitch.octave}`],
				duration: '8',
				clef: isUpper ? 'treble' : 'bass',
				stemDirection: Stem.UP,
			}).setStave(isUpper ? upper : lower);
			new TickContext()
				.addTickable(note)
				.preFormat()
				.setX(40 + idx * 40);
			byLead.set(lead, note);
			rowOf.set(note, isUpper ? 0 : 1);
			built.push(note);
		});

		expect(isCrossStaffDoubleStemmed(built)).toBe(false);
		const [beam] = new BeamBuilder(reader, Appearance.NONE).build(
			[group],
			byLead,
			{ defaultStem: 'up', flatCrossStaff: true, rowOf },
		);
		expect(beam?.renderOptions.flatBeams).toBe(true);
		beam?.postFormat();
		expect(beam?.slope).toBe(0);
	});

	it('slices horizontal, sloped, and multi-level between-staves cross-staff beams with beam thickness', () => {
		const buildBetweenBeam = (
			notesXml: string,
			specs: ReadonlyArray<{ staff: 1 | 2; duration: string; stem: number }>,
		) => {
			const measure = parseMeasure(notesXml);
			const reader = new ScoreReader(new DynamicGlyphs());
			const group = reader.beamRuns(measure.notes)[0];
			if (!group) {
				throw new Error('missing beam run');
			}
			const upper = new Stave(0, 40, 300);
			const lower = new Stave(0, 160, 300);
			const byLead = new Map();
			measure.notes.forEach((lead, idx) => {
				const spec = specs[idx];
				const pitch = lead.pitch;
				if (!spec || !pitch) {
					return;
				}
				const note = new StaveNote({
					keys: [`${pitch.step.toLowerCase()}/${pitch.octave}`],
					duration: spec.duration,
					clef: spec.staff === 1 ? 'treble' : 'bass',
					stemDirection: spec.stem,
				}).setStave(spec.staff === 1 ? upper : lower);
				new TickContext()
					.addTickable(note)
					.preFormat()
					.setX(40 + idx * 45);
				byLead.set(lead, note);
			});
			const [beam] = new BeamBuilder(reader, Appearance.NONE).build(
				[group],
				byLead,
				{ preserveStems: true },
			);
			beam?.postFormat();
			if (!(beam instanceof SpacedBeam)) {
				throw new Error('expected SpacedBeam');
			}
			return beam;
		};

		const flatBeam = buildBetweenBeam(
			[
				eighth('G', 2, 2, 'begin'),
				eighth('G', 4, 1, 'continue'),
				eighth('G', 2, 2, 'continue'),
				eighth('G', 4, 1, 'end'),
			].join(''),
			[
				{ staff: 2, duration: '8', stem: Stem.UP },
				{ staff: 1, duration: '8', stem: Stem.DOWN },
				{ staff: 2, duration: '8', stem: Stem.UP },
				{ staff: 1, duration: '8', stem: Stem.DOWN },
			],
		);
		const flatSlices = flatBeam?.crossStaffBeamSlices() ?? [];
		expect(flatSlices.length).toBe(1);
		expect(flatSlices[0]?.h).toBe(flatBeam?.renderOptions.beamWidth);

		const slopedBeam = buildBetweenBeam(
			[
				eighth('G', 2, 2, 'begin'),
				eighth('D', 3, 2, 'continue'),
				eighth('C', 4, 1, 'continue'),
				eighth('G', 4, 1, 'end'),
			].join(''),
			[
				{ staff: 2, duration: '8', stem: Stem.UP },
				{ staff: 2, duration: '8', stem: Stem.UP },
				{ staff: 1, duration: '8', stem: Stem.DOWN },
				{ staff: 1, duration: '8', stem: Stem.DOWN },
			],
		);
		const slopedSlices = slopedBeam?.crossStaffBeamSlices() ?? [];
		expect(slopedSlices.length).toBeGreaterThan(2);
		const firstSlice = slopedSlices[0];
		const lastSlice = slopedSlices.at(-1);
		if (!firstSlice || !lastSlice) {
			throw new Error('missing sloped slices');
		}
		expect(firstSlice.y).toBeGreaterThan(lastSlice.y);

		const sixteenthBeam = buildBetweenBeam(
			[
				'<note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><staff>2</staff><beam number="1">begin</beam><beam number="2">begin</beam></note>',
				'<note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><staff>2</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>',
				'<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><staff>1</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>',
				'<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><staff>1</staff><beam number="1">end</beam><beam number="2">end</beam></note>',
			].join(''),
			[
				{ staff: 2, duration: '16', stem: Stem.UP },
				{ staff: 2, duration: '16', stem: Stem.UP },
				{ staff: 1, duration: '16', stem: Stem.DOWN },
				{ staff: 1, duration: '16', stem: Stem.DOWN },
			],
		);
		const sixteenthSlices = sixteenthBeam?.crossStaffBeamSlices() ?? [];
		expect(sixteenthSlices.length).toBeGreaterThan(slopedSlices.length);
	});
});

interface EighthOptions {
	voice?: number;
	stem?: 'up' | 'down';
}

function parseMeasure(body: string) {
	const doc = new MDOMParser().parseFromString(`<?xml version="1.0"?>
		<score-partwise version="4.0">
			<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
			<part id="P1">
				<measure number="1">
					<attributes>
						<divisions>4</divisions>
						<key><fifths>0</fifths></key>
						<time><beats>4</beats><beat-type>4</beat-type></time>
						<staves>2</staves>
						<clef number="1"><sign>G</sign><line>2</line></clef>
						<clef number="2"><sign>F</sign><line>4</line></clef>
					</attributes>
					${body}
				</measure>
			</part>
		</score-partwise>`);
	const measure = doc.score.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('missing measure');
	}
	return measure;
}

function eighth(
	step: string,
	octave: number,
	staff: 1 | 2,
	beam: 'begin' | 'continue' | 'end',
	opts: EighthOptions = {},
): string {
	const stemTag = opts.stem ? `<stem>${opts.stem}</stem>` : '';
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration><voice>${opts.voice ?? 1}</voice><type>eighth</type>${stemTag}<staff>${staff}</staff><beam number="1">${beam}</beam></note>`;
}
