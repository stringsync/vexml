import { describe, expect, it } from 'bun:test';
import { Direction, MDOMParser } from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import { Appearance } from './appearance';
import {
	finalBarlineInset,
	repeatEndInset,
	thinDoubleInset,
} from './barline-widths';
import { renderedScore } from './render-harness';

describe('words closing a bar', () => {
	it('clear a double barline below a grand staff at a system end', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({ barline: bar('light-light'), placement: 'below' }),
		);
		const inkLeft = barlineX - thinDoubleInset(SPACING, Appearance.NONE);
		expect(dsAlCoda.right).toBeCloseTo(inkLeft - GAP, 3);
	});

	it('clear a double barline above the lower stave of a grand staff', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({ barline: bar('light-light'), placement: 'above', staff: 2 }),
		);
		const inkLeft = barlineX - thinDoubleInset(SPACING, Appearance.NONE);
		expect(dsAlCoda.right).toBeCloseTo(inkLeft - GAP, 3);
	});

	it('end on the barline above the top stave, where no barline runs', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({ barline: bar('light-light'), placement: 'above' }),
		);
		expect(dsAlCoda.right).toBeCloseTo(barlineX, 3);
	});

	it('end on the barline below the bottom stave, where no barline runs', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({ barline: bar('light-heavy'), placement: 'below', staff: 2 }),
		);
		expect(dsAlCoda.right).toBeCloseTo(barlineX, 3);
	});

	it('clear a double barline between notation and its TAB', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({
				barline: bar('light-light'),
				placement: 'below',
				staves: TAB_STAVES,
				low: TAB_LOW,
			}),
		);
		const inkLeft = barlineX - thinDoubleInset(SPACING, Appearance.NONE);
		expect(dsAlCoda.right).toBeCloseTo(inkLeft - GAP, 3);
	});

	it('clear the wider final barline', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({ barline: bar('light-heavy'), placement: 'below' }),
		);
		const inkLeft = barlineX - finalBarlineInset(SPACING, Appearance.NONE);
		expect(dsAlCoda.right).toBeCloseTo(inkLeft - GAP, 3);
	});

	it('clear the dots of a closing repeat', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({
				barline: bar('light-heavy', '<repeat direction="backward"/>'),
				placement: 'below',
			}),
		);
		const inkLeft = barlineX - repeatEndInset(SPACING, Appearance.NONE);
		expect(dsAlCoda.right).toBeCloseTo(inkLeft - GAP, 3);
	});

	it('end just the gap before a plain barline', async () => {
		const { dsAlCoda, barlineX } = await measure(
			score({ barline: '', placement: 'below' }),
		);
		expect(dsAlCoda.right).toBeCloseTo(barlineX - GAP, 3);
	});

	it('leave mid-bar words where they were', async () => {
		const plain = await measure(score({ barline: '', placement: 'below' }));
		const double = await measure(
			score({ barline: bar('light-light'), placement: 'below' }),
		);
		expect(double.toCoda.x).toBeCloseTo(plain.toCoda.x, 3);
	});
});

const SPACING = 10;
const GAP = SPACING * 0.6;

const PIANO_STAVES =
	'<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>';
const TAB_STAVES =
	'<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>TAB</sign><line>5</line></clef><staff-details number="2"><staff-lines>6</staff-lines></staff-details>';
const PIANO_LOW =
	'<note><pitch><step>F</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type><staff>2</staff></note>';
const TAB_LOW =
	'<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type><staff>2</staff><notations><technical><string>1</string><fret>0</fret></technical></notations></note>';

function bar(style: string, repeat = ''): string {
	return `<barline location="right"><bar-style>${style}</bar-style>${repeat}</barline>`;
}

function notes(staff2: string): string {
	return `<note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><staff>1</staff></note><note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><staff>1</staff></note><backup><duration>4</duration></backup>${staff2}`;
}

/* The second bar ends the system, so its closing barline is the last ink on the line. */
function score(opts: ScoreOptions): string {
	const body = notes(opts.low ?? PIANO_LOW);
	return `<score-partwise version="4.0"><part-list><score-part id="P"><part-name>P</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${opts.staves ?? PIANO_STAVES}</attributes>${body}</measure><measure number="2"><direction placement="above"><direction-type><words>To Coda</words></direction-type><offset>2</offset></direction>${body}<direction placement="${opts.placement}"><direction-type><words>D.S. al Coda</words></direction-type><staff>${opts.staff ?? 1}</staff></direction>${opts.barline}</measure><measure number="3"><print new-system="yes"/>${body}</measure></part></score-partwise>`;
}

interface ScoreOptions {
	barline: string;
	placement: 'above' | 'below';
	staves?: string;
	low?: string;
	staff?: number;
}

async function measure(xml: string) {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(xml),
	);
	const texts = rendered
		.getElements()
		.markings()
		.filter((m) => m.getKind() === 'text' && m.getMeasure().getIndex() === 1);
	const text = (word: string): Rect => {
		const found = texts.find((m) =>
			m
				.getSources()
				.some((s) => s instanceof Direction && s.words.includes(word)),
		);
		if (!found) {
			throw new Error(`no ${word}`);
		}
		return found.rect;
	};
	const stave = texts[0]?.getMeasure().getStaves()[0]?.getRect();
	if (!stave) {
		throw new Error('no stave');
	}
	return {
		dsAlCoda: text('D.S. al Coda'),
		toCoda: text('To Coda'),
		barlineX: stave.right,
	};
}
