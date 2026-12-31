import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import type { Config } from './config';
import { renderedScore } from './render-harness';

const TAB_ONLY: Partial<Config> = { showNotation: false };

describe('chord symbols of a hidden notation stave', () => {
	it('print over the matching beats of the tab stave', async () => {
		const xml = guitar({
			notation: `${chord('G')}${notes(1, 2)}${chord('D')}${notes(1, 2)}`,
			tab: notes(2, 4),
		});
		const { symbols, frets } = await draw(xml, TAB_ONLY);
		expect(symbols).toHaveLength(2);
		expectOver(symbols[0], frets[0]);
		expectOver(symbols[1], frets[2]);
	});

	it('print fret diagrams above the tab stave, inside the page', async () => {
		const xml = guitar({
			notation: `${chord('G', FRAME)}${notes(1, 2)}${chord('D', FRAME)}${notes(1, 2)}`,
			tab: notes(2, 4),
		});
		const { diagrams, staveTop } = await draw(xml, TAB_ONLY);
		expect(diagrams).toHaveLength(2);
		expect(diagrams.filter((d) => d.y < 0 || d.bottom >= staveTop)).toEqual([]);
	});

	it('fall between tab notes when the notation is busier', async () => {
		const xml = guitar({
			notation: `${notes(1, 1)}${chord('D')}${notes(1, 3)}`,
			tab: note(2, 2) + note(2, 2),
		});
		const { symbols, frets } = await draw(xml, TAB_ONLY);
		const [first = 0, second = 0] = frets;
		expect(symbols).toHaveLength(1);
		expectOver(symbols[0], (first + second) / 2);
	});

	it.each([
		['a tab rest', `${note(2, 2, REST)}${notes(2, 2)}`],
		['a held tab note', `${note(2, 2, TIED)}${notes(2, 2)}`],
		['a tab stave with nothing written', ''],
	])('print over %s', async (_, tab) => {
		const xml = guitar({
			notation: `${chord('G')}${notes(1, 4)}`,
			tab,
		});
		const { symbols, frets, staveX } = await draw(xml, TAB_ONLY);
		expect(symbols).toHaveLength(1);
		expect(symbols[0]?.x).toBeGreaterThan(staveX);
		expect(symbols[0]?.x).toBeLessThan(frets[0] ?? 200);
	});

	it('print once when both staves write them', async () => {
		const xml = guitar({
			notation: `${chord('G')}${notes(1, 4)}`,
			tab: `${chord('G', '<staff>2</staff>')}${notes(2, 4)}`,
		});
		expect((await draw(xml, TAB_ONLY)).symbols).toHaveLength(1);
	});

	it('keep alternates stacked over their primary', async () => {
		const xml = guitar({
			notation: `${chord('G')}${chord('B', '', 'type="alternate"')}${notes(1, 4)}`,
			tab: notes(2, 4),
		});
		const { symbols } = await draw(xml, TAB_ONLY);
		expect(symbols).toHaveLength(2);
		expect(symbols[1]?.x).toBeCloseTo(symbols[0]?.x ?? 0, 3);
		expect(symbols[1]?.bottom).toBeLessThanOrEqual(symbols[0]?.y ?? 0);
	});

	it('move to the tab part when notation and tab are split across two parts', async () => {
		const { symbols, frets } = await draw(SPLIT, TAB_ONLY);
		expect(symbols).toHaveLength(1);
		expectOver(symbols[0], frets[2]);
	});
});

describe('chord symbols of a visible notation stave', () => {
	it('stay above the notation', async () => {
		const xml = guitar({
			notation: `${chord('G', FRAME)}${notes(1, 2)}${chord('D')}${notes(1, 2)}`,
			tab: notes(2, 4),
		});
		const { symbols, diagrams, staveTop } = await draw(xml, {});
		expect(diagrams).toHaveLength(1);
		expect(symbols).toHaveLength(1);
		expect(symbols[0]?.bottom).toBeLessThan(staveTop);
	});

	it('stay with the notation part of a split pair', async () => {
		const { symbols, staveTop } = await draw(SPLIT, {});
		expect(symbols).toHaveLength(1);
		expect(symbols[0]?.bottom).toBeLessThan(staveTop);
	});

	it('print once above notation when both parts of a split pair repeat the same harmony', async () => {
		const duplicated = score(
			`<measure number="1"><attributes>${TIME}<clef><sign>G</sign><line>2</line></clef></attributes>${chord('D')}${notes(1, 4)}</measure>`,
			`<measure number="1"><attributes>${TIME}${TAB_CLEF()}</attributes>${notes(1, 4, '<technical><string>1</string><fret>3</fret></technical>')}<backup><duration>4</duration></backup>${chord('D')}</measure>`,
		);
		const { symbols, staveTop } = await draw(duplicated, {});
		expect(symbols).toHaveLength(1);
		expect(symbols[0]?.bottom).toBeLessThan(staveTop);
	});
});

const FRAME =
	'<frame><frame-strings>6</frame-strings><frame-frets>4</frame-frets><frame-note><string>6</string><fret>3</fret></frame-note><frame-note><string>5</string><fret>2</fret></frame-note></frame>';
const REST = '<rest/>';
const TIED = `${pitch()}<tie type="stop"/>`;
const TAB_CLEF = (number = '') =>
	`<clef ${number}><sign>TAB</sign><line>5</line></clef>`;
const TIME =
	'<divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>';

const SPLIT = score(
	`<measure number="1"><attributes>${TIME}<clef><sign>G</sign><line>2</line></clef></attributes>${notes(1, 2)}${chord('D')}${notes(1, 2)}</measure>`,
	`<measure number="1"><attributes>${TIME}${TAB_CLEF()}</attributes>${notes(1, 4, '<technical><string>1</string><fret>3</fret></technical>')}</measure>`,
);

function pitch(): string {
	return '<pitch><step>G</step><octave>4</octave></pitch>';
}

function chord(root: string, extra = '', attributes = ''): string {
	return `<harmony ${attributes}><root><root-step>${root}</root-step></root><kind text="">major</kind>${extra}</harmony>`;
}

function note(
	staff: number,
	beats: 1 | 2,
	content = pitch(),
	technical = staff === 2
		? '<technical><string>1</string><fret>3</fret></technical>'
		: '',
): string {
	const tied = content.includes('<tie ') ? '<tied type="stop"/>' : '';
	const [sound, tie = ''] = content.split(/(?=<tie )/);
	return `<note>${sound}<duration>${beats}</duration>${tie}<voice>${staff}</voice><type>${beats === 1 ? 'quarter' : 'half'}</type><staff>${staff}</staff><notations>${tied}${technical}</notations></note>`;
}

function notes(staff: number, count: number, technical?: string): string {
	return note(staff, 1, pitch(), technical).repeat(count);
}

function guitar({ notation, tab }: { notation: string; tab: string }): string {
	return score(
		`<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>${TAB_CLEF('number="2"')}</attributes>${notation}<backup><duration>4</duration></backup>${tab}</measure>`,
	);
}

function score(...parts: string[]): string {
	const list = parts
		.map(
			(_, i) =>
				`<score-part id="P${i}"><part-name>Guitar</part-name></score-part>`,
		)
		.join('');
	return `<score-partwise version="4.0"><part-list>${list}</part-list>${parts.map((part, i) => `<part id="P${i}">${part}</part>`).join('')}</score-partwise>`;
}

function expectOver(symbol: Rect | undefined, fretX: number | undefined) {
	expect(Math.abs((symbol?.x ?? 0) - (fretX ?? 1000))).toBeLessThan(10);
}

async function draw(xml: string, config: Partial<Config>) {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(xml),
		config,
	);
	const elements = rendered.getElements();
	const stave = elements
		.measures()
		.flatMap((m) => m.getStaves())[0]
		?.getRect();
	if (!stave) {
		throw new Error('no stave');
	}
	return {
		symbols: elements
			.markings()
			.filter((m) => m.getKind() === 'chord')
			.map((m) => m.rect),
		diagrams: elements.chordDiagrams().map((d) => d.rect),
		frets: elements.tabPositions().map((n) => n.rect.x),
		staveTop: stave.y,
		staveX: stave.x,
	};
}
