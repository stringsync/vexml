import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { Config } from './config';
import { renderedScore } from './render-harness';

describe('crowded chord symbols and system baselines', () => {
	it('widens a crowded bar so consecutive chord symbols sit on one row without overlapping', async () => {
		const crowdedBar = measure(
			1,
			[
				chord('F', 'minor-major', 'm(maj7)'),
				note('C', 5, 2, '16th'),
				chord('E', 'major-seventh', 'maj7#11'),
				note('C', 5, 2, '16th'),
				chord('F', 'minor-major', 'm(maj7)'),
				note('C', 5, 2, '16th'),
				chord('E', 'major-seventh', 'maj7#11'),
				note('C', 5, 2, '16th'),
				chord('C', 'major', ''),
				note('C', 5, 8, 'quarter'),
				chord('G', 'dominant', '7'),
				note('C', 5, 8, 'quarter'),
				chord('A', 'minor', 'm'),
				note('C', 5, 8, 'quarter'),
			].join(''),
			true,
		);
		const plainBar = measure(
			1,
			[
				note('C', 5, 2, '16th'),
				note('C', 5, 2, '16th'),
				note('C', 5, 2, '16th'),
				note('C', 5, 2, '16th'),
				note('C', 5, 8, 'quarter'),
				note('C', 5, 8, 'quarter'),
				note('C', 5, 8, 'quarter'),
			].join(''),
			true,
		);
		const pad = measure(2, note('C', 5, 32, 'whole'));
		const crowded = await draw(score(crowdedBar + pad), {
			stretchSingleSystem: false,
		});
		const plain = await draw(score(plainBar + pad), {
			stretchSingleSystem: false,
		});

		expect(crowded.symbols).toHaveLength(7);
		const rowY = crowded.symbols[0]?.y ?? 0;
		expect(crowded.symbols.filter((s) => Math.abs(s.y - rowY) > 1)).toEqual([]);
		expect(overlappingPairs(crowded.symbols)).toEqual([]);
		expect(crowded.measureWidths[0] ?? 0).toBeGreaterThan(
			(plain.measureWidths[0] ?? 0) + 80,
		);
	});

	it('leaves a sparse bar at its original width', async () => {
		const sparseBar = measure(
			1,
			[
				chord('C', 'major', ''),
				note('G', 4, 8, 'quarter'),
				note('G', 4, 8, 'quarter'),
				chord('A', 'minor', 'm'),
				note('G', 4, 8, 'quarter'),
				note('G', 4, 8, 'quarter'),
			].join(''),
			true,
		);
		const plainBar = measure(
			1,
			[
				note('G', 4, 8, 'quarter'),
				note('G', 4, 8, 'quarter'),
				note('G', 4, 8, 'quarter'),
				note('G', 4, 8, 'quarter'),
			].join(''),
			true,
		);
		const pad = measure(2, note('G', 4, 32, 'whole'));
		const sparse = await draw(score(sparseBar + pad), {
			stretchSingleSystem: false,
		});
		const plain = await draw(score(plainBar + pad), {
			stretchSingleSystem: false,
		});

		expect(sparse.symbols).toHaveLength(2);
		expect(
			Math.abs((sparse.measureWidths[0] ?? 0) - (plain.measureWidths[0] ?? 0)),
		).toBeLessThanOrEqual(1);
	});

	it('widens a crowded bar of below-staff Roman numerals onto one row', async () => {
		const crowdedBar = measure(
			1,
			[
				numeral('V7/vi'),
				note('C', 5, 2, '16th'),
				numeral('iiø7'),
				note('C', 5, 2, '16th'),
				numeral('V7/ii'),
				note('C', 5, 2, '16th'),
				numeral('ii7'),
				note('C', 5, 2, '16th'),
				note('C', 5, 24, 'half'),
			].join(''),
			true,
		);
		const pad = measure(2, note('C', 5, 32, 'whole'));
		const rendered = await draw(score(crowdedBar + pad), {
			stretchSingleSystem: false,
		});

		expect(rendered.symbols).toHaveLength(4);
		const rowY = rendered.symbols[0]?.y ?? 0;
		expect(rendered.symbols.filter((s) => Math.abs(s.y - rowY) > 1)).toEqual(
			[],
		);
		expect(overlappingPairs(rendered.symbols)).toEqual([]);
	});

	it('aligns chord symbols on one baseline per system and keeps separate systems independent', async () => {
		const m1 = measure(
			1,
			chord('C', 'major', '') +
				note('G', 4, 16, 'half') +
				chord('G', 'dominant', '7') +
				note('E', 6, 16, 'half'),
			true,
		);
		const m2 = measure(
			2,
			chord('A', 'minor', 'm') +
				note('A', 4, 16, 'half') +
				chord('F', 'major', '') +
				note('G', 4, 16, 'half'),
		);
		const m3 = measure(
			3,
			`<print new-system="yes"/>` +
				chord('C', 'major', '') +
				note('G', 4, 16, 'half') +
				chord('G', 'dominant', '7') +
				note('G', 4, 16, 'half'),
		);
		const rendered = await draw(score(m1 + m2 + m3), {});

		expect(rendered.symbols).toHaveLength(6);
		const sys1 = rendered.symbols.slice(0, 4);
		const sys2 = rendered.symbols.slice(4, 6);
		const sys1Y = sys1[0]?.y ?? 0;
		expect(sys1.filter((s) => Math.abs(s.y - sys1Y) > 1)).toEqual([]);
		const sys2Y = sys2[0]?.y ?? 0;
		expect(sys2.filter((s) => Math.abs(s.y - sys2Y) > 1)).toEqual([]);
		const sys1Lift = (rendered.staveTops[0] ?? 0) - sys1Y;
		const sys2Lift = (rendered.staveTops[2] ?? 0) - sys2Y;
		expect(sys1Lift).toBeGreaterThan(sys2Lift + 15);
	});

	it('aligns below-staff Roman numerals on one shared baseline across a system', async () => {
		const grandStaff = `<score-partwise version="4.0">
			<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
			<part id="P1">
				<measure number="1">
					<attributes>
						<divisions>2</divisions>
						<key><fifths>0</fifths></key>
						<time><beats>4</beats><beat-type>4</beat-type></time>
						<staves>2</staves>
						<clef number="1"><sign>G</sign><line>2</line></clef>
						<clef number="2"><sign>F</sign><line>4</line></clef>
					</attributes>
					<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
					<backup><duration>8</duration></backup>
					<harmony placement="below"><numeral><numeral-root text="I">1</numeral-root></numeral><kind>major</kind><staff>2</staff></harmony>
					<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>5</voice><type>half</type><stem>down</stem><staff>2</staff></note>
					<harmony placement="below"><numeral><numeral-root text="II">2</numeral-root></numeral><kind>major</kind><staff>2</staff></harmony>
					<note><pitch><step>D</step><octave>2</octave></pitch><duration>4</duration><voice>5</voice><type>half</type><stem>down</stem><staff>2</staff></note>
				</measure>
			</part>
		</score-partwise>`;
		const rendered = await draw(grandStaff, {});

		expect(rendered.symbols).toHaveLength(2);
		expect(
			Math.abs((rendered.symbols[0]?.y ?? 0) - (rendered.symbols[1]?.y ?? 0)),
		).toBeLessThanOrEqual(1);
	});

	it('keeps alternate chord symbols stacked above their primary without lifting other primaries', async () => {
		const m1 = measure(
			1,
			chord('C', 'major', '') +
				chord('E', 'minor', 'm', 'type="alternate"') +
				note('G', 4, 16, 'half') +
				chord('F', 'major', '') +
				note('G', 4, 16, 'half'),
			true,
		);
		const rendered = await draw(score(m1), {});

		expect(rendered.symbols).toHaveLength(3);
		const [primary1, alternate, primary2] = rendered.symbols;
		expect(
			Math.abs((primary1?.y ?? 0) - (primary2?.y ?? 0)),
		).toBeLessThanOrEqual(1);
		expect(alternate?.bottom ?? 0).toBeLessThanOrEqual(primary1?.y ?? 0);
	});

	it('aligns multiple chords over a whole-measure rest on one row', async () => {
		const m1 = measure(
			1,
			chord('C', 'major', '') +
				'<forward><duration>16</duration></forward>' +
				chord('A', 'minor', 'm') +
				'<forward><duration>16</duration></forward>' +
				'<backup><duration>32</duration></backup>' +
				'<note><rest measure="yes"/><duration>32</duration><voice>1</voice><type>whole</type><staff>1</staff></note>',
			true,
		);
		const rendered = await draw(score(m1), {});

		expect(rendered.symbols).toHaveLength(2);
		expect(
			Math.abs((rendered.symbols[0]?.y ?? 0) - (rendered.symbols[1]?.y ?? 0)),
		).toBeLessThanOrEqual(1);
		expect(rendered.symbols[1]?.x ?? 0).toBeGreaterThan(
			(rendered.symbols[0]?.right ?? 0) + 1,
		);
	});
});

function score(measures: string): string {
	return `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`;
}

function measure(num: number, body: string, withAttrs = false): string {
	const attrs = withAttrs
		? '<attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>'
		: '';
	return `<measure number="${num}">${attrs}${body}</measure>`;
}

function note(
	step: string,
	octave: number,
	duration: number,
	type: string,
): string {
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type><staff>1</staff></note>`;
}

function chord(root: string, kind: string, text: string, attrs = ''): string {
	return `<harmony ${attrs}><root><root-step>${root}</root-step></root><kind text="${text}">${kind}</kind></harmony>`;
}

function numeral(text: string): string {
	return `<harmony placement="below"><numeral><numeral-root text="${text}">1</numeral-root></numeral><kind>major</kind></harmony>`;
}

function overlappingPairs(rects: readonly { x: number; right: number }[]) {
	const pairs: [number, number][] = [];
	for (let i = 1; i < rects.length; i++) {
		const prev = rects[i - 1];
		const cur = rects[i];
		if (prev && cur && cur.x <= prev.right + 1) {
			pairs.push([i - 1, i]);
		}
	}
	return pairs;
}

async function draw(xml: string, config: Partial<Config>) {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(xml),
		config,
	);
	const elements = rendered.getElements();
	const measures = elements.measures();
	return {
		symbols: elements
			.markings()
			.filter((m) => m.getKind() === 'chord')
			.map((m) => m.rect),
		measureWidths: measures.map((m) => m.rect.w),
		staveTops: measures.map((m) => m.getStaves()[0]?.getRect().y ?? 0),
	};
}
