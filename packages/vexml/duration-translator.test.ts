import { describe, expect, it } from 'bun:test';
import { MDOMParser, type Note } from '@stringsync/mdom';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';

// The first note of a one-measure score in `time`, at 3 divisions per quarter.
function noteOf(time: string, note: string): Note {
	const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>3</divisions>${time}</attributes>
      ${note}
    </measure>
  </part>
</score-partwise>`;
	const mnote = new MDOMParser().parseFromString(xml).score.parts[0]
		?.measures[0]?.notes[0];
	if (!mnote) {
		throw new Error('missing note');
	}
	return mnote;
}

const THREE_FOUR = '<time><beats>3</beats><beat-type>4</beat-type></time>';
const SIX_EIGHT = '<time><beats>6</beats><beat-type>8</beat-type></time>';

describe('DurationTranslator', () => {
	const durations = new DurationTranslator(
		new ScoreReader(new DynamicGlyphs()),
	);

	it('reads a typed note off its type', () => {
		const note = noteOf(
			THREE_FOUR,
			'<note><rest/><duration>9</duration><type>half</type></note>',
		);
		expect(durations.code(note)).toBe('h');
	});

	it('maps a breve note or rest to vexflow’s 1/2 code', () => {
		const note = noteOf(
			'<time><beats>8</beats><beat-type>4</beat-type></time>',
			'<note><rest/><duration>24</duration><type>breve</type></note>',
		);
		expect(durations.code(note)).toBe('1/2');
	});

	it('maps a long and a maxima to vexflow’s 1/4 and 1/8 codes, typed or not', () => {
		const time = '<time><beats>32</beats><beat-type>4</beat-type></time>';
		const pitch = '<pitch><step>C</step><octave>5</octave></pitch>';
		const long = noteOf(
			time,
			`<note>${pitch}<duration>48</duration><type>long</type></note>`,
		);
		const maxima = noteOf(
			time,
			`<note>${pitch}<duration>96</duration><type>maxima</type></note>`,
		);
		const typelessLong = noteOf(
			time,
			`<note>${pitch}<duration>48</duration></note>`,
		);
		expect(durations.code(long)).toBe('1/4');
		expect(durations.code(maxima)).toBe('1/8');
		expect(durations.code(typelessLong)).toBe('1/4');
	});

	it('draws a typeless rest lasting its whole 3/4 bar as a whole rest', () => {
		const note = noteOf(
			THREE_FOUR,
			'<note><rest measure="yes"/><duration>9</duration></note>',
		);
		expect(durations.code(note)).toBe('w');
	});

	it('draws a typeless rest lasting its whole 6/8 bar as a whole rest', () => {
		const note = noteOf(
			SIX_EIGHT,
			'<note><rest/><duration>9</duration></note>',
		);
		expect(durations.code(note)).toBe('w');
	});

	it('draws a typeless whole-bar rest as a whole rest in 3/2 and as a breve rest in 4/2, 8/4 and 5/2', () => {
		const threeTwo = noteOf(
			'<time><beats>3</beats><beat-type>2</beat-type></time>',
			'<note><rest measure="yes"/><duration>18</duration></note>',
		);
		const fourTwo = noteOf(
			'<time><beats>4</beats><beat-type>2</beat-type></time>',
			'<note><rest measure="yes"/><duration>24</duration></note>',
		);
		const eightFour = noteOf(
			'<time><beats>8</beats><beat-type>4</beat-type></time>',
			'<note><rest measure="yes"/><duration>24</duration></note>',
		);
		const fiveTwo = noteOf(
			'<time><beats>5</beats><beat-type>2</beat-type></time>',
			'<note><rest measure="yes"/><duration>30</duration></note>',
		);
		expect(durations.code(threeTwo)).toBe('w');
		expect(durations.code(fourTwo)).toBe('1/2');
		expect(durations.code(eightFour)).toBe('1/2');
		expect(durations.code(fiveTwo)).toBe('1/2');
	});

	it('maps a shorter typeless rest to the note value it equals', () => {
		const note = noteOf(
			THREE_FOUR,
			'<note><rest/><duration>3</duration></note>',
		);
		expect(durations.code(note)).toBe('q');
	});

	it('honors <rest measure="yes"/> regardless of explicit <type> or meter', () => {
		const twoFourHalf = noteOf(
			'<time><beats>2</beats><beat-type>4</beat-type></time>',
			'<note><rest measure="yes"/><duration>6</duration><type>half</type></note>',
		);
		const fourTwoWhole = noteOf(
			'<time><beats>4</beats><beat-type>2</beat-type></time>',
			'<note><rest measure="yes"/><duration>24</duration><type>whole</type></note>',
		);
		const senzaMisura = noteOf(
			'<time><senza-misura/></time>',
			'<note><rest measure="yes"/><duration>6</duration><type>half</type></note>',
		);
		const nonFullBar = noteOf(
			'<time><beats>4</beats><beat-type>4</beat-type></time>',
			'<note><rest measure="yes"/><duration>3</duration><type>quarter</type></note>',
		);
		const senzaMisuraBreve = noteOf(
			'<time><senza-misura/></time>',
			'<note><rest measure="yes"/><duration>24</duration><type>breve</type></note>',
		);
		expect(durations.code(twoFourHalf)).toBe('w');
		expect(durations.code(fourTwoWhole)).toBe('1/2');
		expect(durations.code(senzaMisura)).toBe('w');
		expect(durations.code(nonFullBar)).toBe('w');
		expect(durations.code(senzaMisuraBreve)).toBe('1/2');
	});
});
