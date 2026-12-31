import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DynamicGlyphs } from './dynamic-glyphs';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';

describe('chord symbols over whole-bar rests', () => {
	it('starts a chord symbol over a whole-bar rest at the first note position on the same row as notes', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${chord('C')}${note(8, 'quarter')}${note(8, 'quarter')}
				${chord('G', '7', 'dominant')}${note(8, 'quarter')}${note(8, 'quarter')}
			</measure>
			<measure number="2">
				${chord('C')}${note(32, 'whole', '<rest measure="yes"/>')}
			</measure>
			<measure number="3">
				${chord('C')}${note(32, 'whole', '<rest/>')}
			</measure>
		`);
		const { measures, symbols } = await render(xml);
		expect(symbols).toHaveLength(4);
		const m1C = must(symbols[0]);
		const m2C = must(symbols[2]);
		const m3C = must(symbols[3]);
		const m2Stave = must(measures[1]?.getStaves()[0]);
		const m3Stave = must(measures[2]?.getStaves()[0]);

		expect(m2C.x).toBeCloseTo(m2Stave.getRect().x + 5, 1);
		expect(m3C.x).toBeCloseTo(m3Stave.getRect().x + 5, 1);

		expect(m2C.y).toBeCloseTo(m1C.y, 1);
		expect(m3C.y).toBeCloseTo(m1C.y, 1);
		expect(m2Stave.getRect().y - m2C.bottom).toBeLessThan(20);
	});

	it('places two symbols over one whole-bar rest at their written beats across the bar', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${chord('C')}${note(32, 'whole', '<rest measure="yes"/>')}
				<backup><duration>16</duration></backup>
				${chord('G', '7', 'dominant')}<forward><duration>16</duration></forward>
			</measure>
			<measure number="2">
				${chord('C')}<forward><duration>24</duration></forward>
				${chord('G', '7', 'dominant')}<forward><duration>8</duration></forward>
				<backup><duration>32</duration></backup>
				${note(32, 'whole', '<rest measure="yes"/>')}
			</measure>
		`);
		const { mdoc, measures, symbols } = await render(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const m1Harmonies = reader.harmoniesOf(
			must(mdoc.score.parts[0]?.measures[0]),
		);
		const m2Harmonies = reader.harmoniesOf(
			must(mdoc.score.parts[0]?.measures[1]),
		);

		expect(m1Harmonies.map((h) => [h.text, h.beat])).toEqual([
			['C', 0],
			['G7', 2],
		]);
		expect(m2Harmonies.map((h) => [h.text, h.beat])).toEqual([
			['C', 0],
			['G7', 3],
		]);

		expect(symbols).toHaveLength(4);
		const m1 = must(measures[0]?.getStaves()[0]).getRect();
		const m2 = must(measures[1]?.getStaves()[0]).getRect();
		const m1C = must(symbols[0]);
		const m1G7 = must(symbols[1]);
		expect(m1G7.x - m1C.x).toBeGreaterThan(m1.w * 0.3);
		expect(m1G7.x).toBeLessThan(m1.right - m1.w * 0.2);

		const m2C = must(symbols[2]);
		const m2G7 = must(symbols[3]);
		const m1Ratio = (m1G7.x - m1C.x) / (m1.right - m1C.x);
		const m2Ratio = (m2G7.x - m2C.x) / (m2.right - m2C.x);
		expect(m1Ratio).toBeCloseTo(0.5, 1);
		expect(m2Ratio).toBeCloseTo(0.75, 1);
	});
});

describe('chord symbols after backup with no later note', () => {
	it('draws harmonies after backup at their beat over a whole note, two halves, and a rest', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${chord('C')}${note(32, 'whole')}
				<backup><duration>16</duration></backup>
				${chord('G', '7', 'dominant')}<forward><duration>16</duration></forward>
			</measure>
			<measure number="2">
				${chord('C')}${note(16, 'half')}${note(16, 'half')}
				<backup><duration>8</duration></backup>
				${chord('G', '7', 'dominant')}<forward><duration>8</duration></forward>
			</measure>
			<measure number="3">
				${chord('C')}${note(16, 'half')}${note(16, 'half')}
				<backup><duration>16</duration></backup>
				${chord('G', '7', 'dominant')}<forward><duration>16</duration></forward>
			</measure>
			<measure number="4">
				${chord('C')}${note(32, 'whole', '<rest/>')}
				<backup><duration>16</duration></backup>
				${chord('G', '7', 'dominant')}<forward><duration>16</duration></forward>
			</measure>
		`);
		const { mdoc, symbols } = await render(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const part = must(mdoc.score.parts[0]);
		expect(
			part.measures.map((m) =>
				reader.harmoniesOf(m).map((h) => [h.text, h.beat]),
			),
		).toEqual([
			[
				['C', 0],
				['G7', 2],
			],
			[
				['C', 0],
				['G7', 3],
			],
			[
				['C', 0],
				['G7', 2],
			],
			[
				['C', 0],
				['G7', 2],
			],
		]);
		expect(symbols).toHaveLength(8);
	});
});

describe('chord diagrams and multi-staff harmonies', () => {
	it('anchors chord diagrams over whole-bar rests and after backup', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${chord('C', '', 'major', FRAME)}${note(32, 'whole', '<rest measure="yes"/>')}
				<backup><duration>16</duration></backup>
				${chord('G', '', 'major', FRAME)}<forward><duration>16</duration></forward>
			</measure>
		`);
		const { measures, diagrams } = await render(xml, 600);
		expect(diagrams).toHaveLength(2);
		const stave = must(measures[0]?.getStaves()[0]).getRect();
		const first = must(diagrams[0]);
		const second = must(diagrams[1]);
		expect(first.x).toBeLessThan(stave.x + stave.w * 0.35);
		expect(second.x).toBeGreaterThan(first.x + stave.w * 0.25);
	});

	it('anchors harmonies on staff 2 of a grand staff over a whole-bar rest and after backup', async () => {
		const xml = score(`
			<measure number="1">
				<attributes>
					<divisions>8</divisions>
					<time><beats>4</beats><beat-type>4</beat-type></time>
					<staves>2</staves>
					<clef number="1"><sign>G</sign><line>2</line></clef>
					<clef number="2"><sign>F</sign><line>4</line></clef>
				</attributes>
				${note(8, 'quarter', undefined, 1, 1)}
				${note(8, 'quarter', undefined, 1, 1)}
				${note(8, 'quarter', undefined, 1, 1)}
				${note(8, 'quarter', undefined, 1, 1)}
				<backup><duration>32</duration></backup>
				${chord('C', '', 'major', '<staff>2</staff>')}
				${note(32, 'whole', '<rest measure="yes"/>', 2, 2)}
				<backup><duration>16</duration></backup>
				${chord('G', '7', 'dominant', '<staff>2</staff>')}
				<forward><duration>16</duration></forward>
			</measure>
		`);
		const { measures, symbols } = await render(xml, 600);
		expect(symbols).toHaveLength(2);
		const staff1 = must(measures[0]?.getStaves()[0]).getRect();
		const staff2 = must(measures[0]?.getStaves()[1]).getRect();
		const first = must(symbols[0]);
		const second = must(symbols[1]);
		expect(first.y).toBeGreaterThan(staff1.bottom);
		expect(first.bottom).toBeLessThan(staff2.y + 5);
		expect(first.x).toBeLessThan(staff2.x + staff2.w * 0.35);
		expect(second.x).toBeGreaterThan(first.x + staff2.w * 0.25);
	});
});

describe('controls', () => {
	it('keeps symbols over notes and half rests at their own x', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${chord('C')}${note(16, 'half')}
				${chord('G', '7', 'dominant')}${note(16, 'half')}
			</measure>
			<measure number="2">
				${chord('C')}${note(16, 'half', '<rest/>')}
				${chord('G', '7', 'dominant')}${note(16, 'half', '<rest/>')}
			</measure>
		`);
		const { symbols, notes } = await render(xml);
		expect(symbols).toHaveLength(4);
		expect(notes).toHaveLength(4);
		expect(
			symbols.map((symbol, i) => Math.abs(symbol.x - must(notes[i]).x) < 8),
		).toEqual([true, true, true, true]);
	});

	it('draws Guitar Pro repeated harmonies after backup only once', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${chord('C')}${note(32, 'whole', undefined, 1, 1)}
				<backup><duration>32</duration></backup>
				${chord('C')}${note(32, 'whole', '<pitch><step>E</step><octave>4</octave></pitch>', 1, 2)}
				<backup><duration>16</duration></backup>
				${chord('G', '7', 'dominant')}<forward><duration>16</duration></forward>
				<backup><duration>16</duration></backup>
				${chord('G', '7', 'dominant')}<forward><duration>16</duration></forward>
			</measure>
		`);
		const { mdoc, symbols } = await render(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		expect(
			reader
				.harmoniesOf(must(mdoc.score.parts[0]?.measures[0]))
				.map((h) => [h.text, h.beat]),
		).toEqual([
			['C', 0],
			['G7', 2],
		]);
		expect(symbols).toHaveLength(2);
	});
});

const HEADER =
	'<attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';

const FRAME =
	'<frame><frame-strings>6</frame-strings><frame-frets>4</frame-frets><frame-note><string>6</string><fret>3</fret></frame-note><frame-note><string>5</string><fret>2</fret></frame-note></frame>';

function must<T>(value: T | undefined, label = 'value'): T {
	if (value === undefined) {
		throw new Error(`expected ${label}`);
	}
	return value;
}

function chord(
	root: string,
	kindText = '',
	kind = 'major',
	extra = '',
): string {
	return `<harmony><root><root-step>${root}</root-step></root><kind text="${kindText}">${kind}</kind>${extra}</harmony>`;
}

function note(
	duration: number,
	type: string,
	body = '<pitch><step>C</step><octave>5</octave></pitch>',
	staff = 1,
	voice = 1,
): string {
	return `<note>${body}<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><staff>${staff}</staff></note>`;
}

function score(measures: string, partName = 'P'): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name print-object="no">${partName}</part-name></score-part></part-list>
	<part id="P1">${measures}</part>
</score-partwise>`;
}

async function render(xml: string, width = 960) {
	const mdoc = new MDOMParser().parseFromString(xml);
	const { score: rendered } = await renderedScore(mdoc, { width });
	const elements = rendered.getElements();
	const measures = elements.measures();
	const symbols = elements
		.markings()
		.filter((m) => m.getKind() === 'chord')
		.map((m) => m.rect)
		.sort((a, b) => a.x - b.x);
	const diagrams = elements
		.chordDiagrams()
		.map((d) => d.rect)
		.sort((a, b) => a.x - b.x);
	const notes = elements
		.notes()
		.map((n) => n.rect)
		.sort((a, b) => a.x - b.x);
	return { mdoc, measures, symbols, diagrams, notes };
}
