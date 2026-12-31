import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { WORDS_FONT_SIZE } from './constants';
import { renderedScore } from './render-harness';

describe('below-staff text clearance under low notes', () => {
	it('keeps a visible gap under every ledger-line note for chord symbols, words, and figured bass', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${belowHarmony('G', '7')}${note('C', 4)}
				${belowHarmony('G', '7')}${note('B', 3)}
				${belowHarmony('G', '7')}${note('A', 3)}
				${belowHarmony('G', '7')}${note('G', 3)}
			</measure>
			<measure number="2">
				${belowWords('dolce')}${note('C', 4)}
				${belowWords('dolce')}${note('B', 3)}
				${belowWords('dolce')}${note('A', 3)}
				${belowWords('dolce')}${note('G', 3)}
			</measure>
			<measure number="3">
				${figuredBass('flat', '6')}${note('C', 4)}
				${figuredBass('flat', '6')}${note('B', 3)}
				${figuredBass('flat', '6')}${note('A', 3)}
				${figuredBass('flat', '6')}${note('G', 3)}
			</measure>
		`);
		const { notes, chords, texts, fillTexts } = await render(xml);
		expect(notes).toHaveLength(12);
		expect(chords).toHaveLength(4);
		expect(texts).toHaveLength(4);

		const figures = fillTexts
			.filter((t) => t.text.includes('6'))
			.sort((a, b) => a.x - b.x);
		expect(figures).toHaveLength(4);

		expect(
			chords.map((chord, i) => chord.y - must(notes[i]).bottom >= 4),
		).toEqual([true, true, true, true]);
		expect(
			texts.map((text, i) => text.y - must(notes[4 + i]).bottom >= 4),
		).toEqual([true, true, true, true]);
		expect(
			figures.map(
				(figure, i) =>
					figure.y - WORDS_FONT_SIZE - must(notes[8 + i]).bottom >= 4,
			),
		).toEqual([true, true, true, true]);

		expect(must(chords[2]).y - must(notes[2]).bottom).toBeGreaterThanOrEqual(8);
		expect(must(texts[2]).y - must(notes[6]).bottom).toBeGreaterThanOrEqual(8);
		expect(
			must(figures[2]).y - WORDS_FONT_SIZE - must(notes[10]).bottom,
		).toBeGreaterThanOrEqual(8);
		expect(must(texts[3]).y - must(notes[7]).bottom).toBeGreaterThanOrEqual(8);
		expect(
			must(figures[3]).y - WORDS_FONT_SIZE - must(notes[11]).bottom,
		).toBeGreaterThanOrEqual(8);
	});

	it('keeps below-staff chord symbols clear of A3 even without a lower note in the system', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${belowHarmony('G', '7')}${note('C', 4)}
				${belowHarmony('G', '7')}${note('B', 3)}
				${belowHarmony('G', '7')}${note('A', 3)}
			</measure>
		`);
		const { notes, chords } = await render(xml);
		expect(notes).toHaveLength(3);
		expect(chords).toHaveLength(3);

		expect(
			chords.map((chord, i) => chord.y - must(notes[i]).bottom >= 8),
		).toEqual([true, true, true]);
	});

	it('leaves text under mid-staff notes, C4, and B3 at the default row while stepping down under A3 and G3', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${belowWords('dolce')}${note('G', 4)}
				${belowWords('dolce')}${note('E', 4)}
				${belowWords('dolce')}${note('C', 4)}
				${belowWords('dolce')}${note('B', 3)}
			</measure>
			<measure number="2">
				${belowWords('dolce')}${note('A', 3)}
				${belowWords('dolce')}${note('G', 3)}
				${figuredBass('flat', '6')}${note('E', 4)}
				${figuredBass('flat', '6')}${note('B', 3)}
			</measure>
		`);
		const { texts, fillTexts } = await render(xml);
		expect(texts).toHaveLength(6);

		const midG4 = must(texts[0]).y;
		const midE4 = must(texts[1]).y;
		const c4 = must(texts[2]).y;
		const b3 = must(texts[3]).y;
		const a3 = must(texts[4]).y;
		const g3 = must(texts[5]).y;

		expect(midE4).toBe(midG4);
		expect(c4).toBe(midG4);
		expect(b3).toBe(midG4);
		expect(a3).toBeGreaterThan(b3);
		expect(g3).toBeGreaterThan(a3);

		const figures = fillTexts
			.filter((t) => t.text.includes('6'))
			.sort((a, b) => a.x - b.x);
		expect(figures).toHaveLength(2);
		expect(must(figures[1]).y).toBe(must(figures[0]).y);
	});

	it('keeps above-staff figured bass clear of high ledger-line notes without moving mid-staff figures', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${figuredBass('flat', '6', 'above')}${note('G', 4)}
				${figuredBass('flat', '6', 'above')}${note('A', 5)}
				${figuredBass('flat', '6', 'above')}${note('B', 5)}
				${figuredBass('flat', '6', 'above')}${note('C', 6)}
			</measure>
		`);
		const { notes, fillTexts } = await render(xml);
		expect(notes).toHaveLength(4);
		const figures = fillTexts
			.filter((t) => t.text.includes('6'))
			.sort((a, b) => a.x - b.x);
		expect(figures).toHaveLength(4);

		expect(
			figures.slice(1).map((figure, i) => must(notes[i + 1]).y - figure.y >= 8),
		).toEqual([true, true, true]);
		expect(must(figures[3]).y).toBeLessThan(must(figures[0]).y);
	});
});

const HEADER = `<attributes>
	<divisions>2</divisions>
	<key><fifths>0</fifths></key>
	<time><beats>4</beats><beat-type>4</beat-type></time>
	<clef><sign>G</sign><line>2</line></clef>
</attributes>`;

function note(step: string, octave: number): string {
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>`;
}

function belowHarmony(root: string, text: string): string {
	return `<harmony placement="below"><root><root-step>${root}</root-step></root><kind text="${text}">dominant</kind></harmony>`;
}

function belowWords(text: string): string {
	return `<direction placement="below"><direction-type><words>${text}</words></direction-type></direction>`;
}

function figuredBass(
	prefix: string,
	num: string,
	placement?: 'above' | 'below',
): string {
	const attr = placement ? ` placement="${placement}"` : '';
	return `<figured-bass${attr}><figure><prefix>${prefix}</prefix><figure-number>${num}</figure-number></figure></figured-bass>`;
}

function score(measures: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
	<part id="P1">${measures}</part>
</score-partwise>`;
}

function must<T>(value: T | undefined, label = 'value'): T {
	if (value === undefined) {
		throw new Error(`expected ${label}`);
	}
	return value;
}

async function render(xml: string, width = 900) {
	const mdoc = new MDOMParser().parseFromString(xml);
	const { score: rendered, stage } = await renderedScore(mdoc, { width });
	const elements = rendered.getElements();
	const markings = elements.markings();
	const byKind = (kind: string) =>
		markings
			.filter((m) => m.getKind() === kind)
			.map((m) => m.rect)
			.sort((a, b) => a.x - b.x);
	const engraving = stage.engravings.at(-1);
	const originY = engraving?.origin.y ?? 0;
	const originX = engraving?.origin.x ?? 0;
	const fillTexts = (engraving?.ops ?? []).flatMap((op) =>
		op.call.kind === 'fillText'
			? [
					{
						text: op.call.text,
						x: op.call.x + originX,
						y: op.call.y + originY,
					},
				]
			: [],
	);
	return {
		notes: elements
			.notes()
			.map((n) => n.rect)
			.sort((a, b) => a.x - b.x),
		chords: byKind('chord'),
		texts: byKind('text'),
		fillTexts,
	};
}
