import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { LYRIC_PADDING } from './constants';
import type { LyricJustify } from './lyric-mark';
import { renderedScore } from './render-harness';

describe('lyric spacing', () => {
	it('keeps a left-justified syllable a word gap before a left-justified one', async () => {
		const gaps = await smallestGaps(half(LONG, 'left') + half(OTHER, 'left'));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a left-justified syllable a word gap before a left-justified one across a barline', async () => {
		const gaps = await smallestGaps(half(OTHER, 'left') + half(LONG, 'left'));
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a left-justified syllable a word gap before a center-justified one', async () => {
		const gaps = await smallestGaps(half(LONG, 'left') + half(OTHER, 'center'));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a left-justified syllable a word gap before a center-justified one across a barline', async () => {
		const gaps = await smallestGaps(half(OTHER, 'center') + half(LONG, 'left'));
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a left-justified syllable a word gap before a right-justified one', async () => {
		const gaps = await smallestGaps(half(LONG, 'left') + half(OTHER, 'right'));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a left-justified syllable a word gap before a right-justified one across a barline', async () => {
		const gaps = await smallestGaps(half(OTHER, 'right') + half(LONG, 'left'));
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a center-justified syllable a word gap before a left-justified one', async () => {
		const gaps = await smallestGaps(half(LONG, 'center') + half(OTHER, 'left'));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a center-justified syllable a word gap before a left-justified one across a barline', async () => {
		const gaps = await smallestGaps(half(OTHER, 'left') + half(LONG, 'center'));
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a center-justified syllable a word gap before a center-justified one', async () => {
		const gaps = await smallestGaps(
			half(LONG, 'center') + half(OTHER, 'center'),
		);
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a center-justified syllable a word gap before a center-justified one across a barline', async () => {
		const gaps = await smallestGaps(
			half(OTHER, 'center') + half(LONG, 'center'),
		);
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a center-justified syllable a word gap before a right-justified one', async () => {
		const gaps = await smallestGaps(
			half(LONG, 'center') + half(OTHER, 'right'),
		);
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a center-justified syllable a word gap before a right-justified one across a barline', async () => {
		const gaps = await smallestGaps(
			half(OTHER, 'right') + half(LONG, 'center'),
		);
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a right-justified syllable a word gap before a left-justified one', async () => {
		const gaps = await smallestGaps(half(LONG, 'right') + half(OTHER, 'left'));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a right-justified syllable a word gap before a left-justified one across a barline', async () => {
		const gaps = await smallestGaps(half(OTHER, 'left') + half(LONG, 'right'));
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a right-justified syllable a word gap before a center-justified one', async () => {
		const gaps = await smallestGaps(
			half(LONG, 'right') + half(OTHER, 'center'),
		);
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a right-justified syllable a word gap before a center-justified one across a barline', async () => {
		const gaps = await smallestGaps(
			half(OTHER, 'center') + half(LONG, 'right'),
		);
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a right-justified syllable a word gap before a right-justified one', async () => {
		const gaps = await smallestGaps(half(LONG, 'right') + half(OTHER, 'right'));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a right-justified syllable a word gap before a right-justified one across a barline', async () => {
		const gaps = await smallestGaps(half(OTHER, 'right') + half(LONG, 'right'));
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a melisma syllable clear of the syllables either side of it', async () => {
		const melisma = half(OTHER, null, '', '<extend/>');
		const gaps = await smallestGaps(half(LONG) + melisma + half(LONG) + REST);
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a slurred syllable clear of the syllables either side of it', async () => {
		const slurred = half(OTHER, null, SLUR_START) + half('', null, SLUR_STOP);
		const gaps = await smallestGaps(half(LONG) + slurred + half(LONG));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('keeps a tied syllable clear of the syllables either side of it', async () => {
		const tied = half(OTHER, null, TIE_START) + half('', null, TIE_STOP);
		const gaps = await smallestGaps(half(LONG) + tied + half(LONG));
		expect(gaps.within).toBeGreaterThanOrEqual(WORD_GAP);
		expect(gaps.across).toBeGreaterThanOrEqual(WORD_GAP);
	});

	it('leaves a centered syllable straddling its note', async () => {
		const { lyrics, heads } = await render(
			bars(1, half(LONG) + half(OTHER)),
			900,
		);
		expect(centerX(lyrics[0]?.rect)).toBeCloseTo(centerX(heads[0]), 3);
	});
});

const LONG = 'Extraordinary';
const OTHER = 'straightforward';
const WORD_GAP = 2 * LYRIC_PADDING - 0.001;
const WIDTHS = [500, 700, 900, 1100, 1400];

const REST =
	'<note><rest/><duration>2</duration><voice>1</voice><type>half</type></note>';
const SLUR_START = '<notations><slur type="start" number="1"/></notations>';
const SLUR_STOP = '<notations><slur type="stop" number="1"/></notations>';
const TIE_START = '<notations><tied type="start"/></notations>';
const TIE_STOP = '<notations><tied type="stop"/></notations>';

function half(
	text: string,
	justify: LyricJustify | null = null,
	notations = '',
	extend = '',
): string {
	const attribute = justify ? ` justify="${justify}"` : '';
	const lyric = text
		? `<lyric number="1"${attribute}><syllabic>single</syllabic><text>${text}</text>${extend}</lyric>`
		: '';
	return `<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>half</type>${notations}${lyric}</note>`;
}

function bars(count: number, notes: string): string {
	const beats = 2 * (notes.match(/<note>/g)?.length ?? 0);
	const measures = Array.from({ length: count }, (_, i) => {
		const attributes =
			i === 0
				? `<attributes><divisions>1</divisions><time><beats>${beats}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
				: '';
		return `<measure number="${i + 1}">${attributes}${notes}</measure>`;
	});
	return `<score-partwise version="4.0"><part-list><score-part id="P"><part-name>P</part-name></score-part></part-list><part id="P">${measures.join('')}</part></score-partwise>`;
}

async function render(xml: string, width: number) {
	const { score } = await renderedScore(new MDOMParser().parseFromString(xml), {
		layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: width },
	});
	const elements = score.getElements();
	return {
		lyrics: elements.markings().filter((m) => m.getKind() === 'lyric'),
		heads: elements.notes().map((n) => n.rect),
	};
}

function centerX(rect: Rect | undefined): number {
	if (!rect) {
		throw new Error('nothing drawn');
	}
	return (rect.x + rect.right) / 2;
}

async function smallestGaps(notes: string) {
	const within: number[] = [];
	const across: number[] = [];
	for (const width of WIDTHS) {
		const { lyrics } = await render(bars(6, notes), width);
		for (const [i, after] of lyrics.entries()) {
			const before = lyrics[i - 1];
			if (!before || before.rect.y !== after.rect.y) {
				continue;
			}
			const gap = after.rect.x - before.rect.right + 2 * LYRIC_PADDING;
			const sameBar =
				before.getMeasure().getIndex() === after.getMeasure().getIndex();
			(sameBar ? within : across).push(gap);
		}
	}
	if (within.length === 0 || across.length === 0) {
		throw new Error('no neighbouring syllables');
	}
	return { within: Math.min(...within), across: Math.min(...across) };
}
