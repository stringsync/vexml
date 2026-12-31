import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { Config } from './config';
import { renderedScore } from './render-harness';

describe('measure width overflow and gaps', () => {
	it('keeps multi-staff displaced-second and multi-voice chords inside the closing barline', async () => {
		const rendered = await draw(sq33Xml());
		expect(barlineOverflows(rendered)).toEqual([]);
	});

	it('keeps grand-staff (single-part two-stave) measures inside the closing barline', async () => {
		const rendered = await draw(grandStaffSq33Xml());
		expect(barlineOverflows(rendered)).toEqual([]);
	});

	it('leaves single-staff controls unchanged in measure width', async () => {
		const trebleOnly = await draw(sq33TrebleOnlyXml());
		const bassOnly = await draw(sq33BassOnlyXml());
		expect(barlineOverflows(trebleOnly)).toEqual([]);
		expect(barlineOverflows(bassOnly)).toEqual([]);
		expect(trebleOnly.measures[3]?.rect.w ?? 0).toBeLessThan(120);
		expect(bassOnly.measures[3]?.rect.w ?? 0).toBeLessThan(120);
	});

	it('leaves clear inter-note gaps after a dense stacked-accidental chord on a ragged system', async () => {
		const rendered = await draw(ac0Xml());
		const bar2Gaps = interNoteGaps(rendered, 1);
		const bar3Gaps = interNoteGaps(rendered, 2);
		expect(bar2Gaps).toHaveLength(2);
		expect(bar3Gaps).toHaveLength(2);
		expect(Math.min(...bar2Gaps, ...bar3Gaps)).toBeGreaterThanOrEqual(14);
	});

	it('leaves clear inter-note gaps when a stacked-accidental chord lands mid-measure', async () => {
		const rendered = await draw(ac0MidMeasureXml());
		const [gap1, gap2] = interNoteGaps(rendered, 1);
		expect(gap1 ?? 0).toBeGreaterThanOrEqual(45);
		expect(gap2 ?? 0).toBeGreaterThanOrEqual(14);
	});

	it('does not widen a normal single-accidental control bar', async () => {
		const plain = await draw(singleAccidentalControlXml(false));
		const withOneAcc = await draw(singleAccidentalControlXml(true));
		expect(withOneAcc.measures[1]?.rect.w ?? 0).toBeCloseTo(
			plain.measures[1]?.rect.w ?? 0,
			1,
		);
	});

	it('fills a 64-note beamed 64th-note bar without a blank trailing gap', async () => {
		const rendered = await draw(t64bXml());
		const stats = rendered.measures.map((measure) =>
			measureFill(rendered, measure),
		);
		expect(barlineOverflows(rendered)).toEqual([]);
		expect(Math.max(...stats.map((s) => s.tailRatio))).toBeLessThan(0.08);
		expect(Math.min(...stats.map((s) => s.fillRatio))).toBeGreaterThan(0.85);
	});

	it('fills a dense 32nd-note bar across a normal system width without collapsing', async () => {
		const rendered = await draw(dense32ndXml());
		const stats = rendered.measures.map((measure) =>
			measureFill(rendered, measure),
		);
		expect(barlineOverflows(rendered)).toEqual([]);
		expect(Math.max(...stats.map((s) => s.tailRatio))).toBeLessThan(0.1);
	});

	it('preserves natural trailing space after a half note on a normal-density control bar', async () => {
		const rendered = await draw(halfNoteEndControlXml(), {
			stretchSingleSystem: true,
		});
		const measure = rendered.measures[0];
		expect(measure).toBeDefined();
		if (!measure) {
			return;
		}
		expect(measureFill(rendered, measure).tailRatio).toBeGreaterThan(0.25);
	});
});

interface Box {
	x: number;
	right: number;
}

function barlineOverflows(rendered: Awaited<ReturnType<typeof draw>>) {
	return rendered.measures
		.map((measure, measureIndex) => {
			const maxRight = Math.max(
				...rendered.notesIn(measure).map((n) => n.rect.right),
			);
			return {
				measure: measureIndex + 1,
				overflow: maxRight - (measure.rect.right - 2),
			};
		})
		.filter((entry) => entry.overflow > 0);
}

function interNoteGaps(
	rendered: Awaited<ReturnType<typeof draw>>,
	measureIndex: number,
): number[] {
	const measure = rendered.measures[measureIndex];
	if (!measure) {
		return [];
	}
	const cols = beatColumns(rendered.notesIn(measure));
	const gaps: number[] = [];
	for (let i = 1; i < cols.length; i++) {
		const prev = cols[i - 1];
		const cur = cols[i];
		if (prev && cur) {
			gaps.push(cur.x - prev.right);
		}
	}
	return gaps;
}

function measureFill(
	rendered: Awaited<ReturnType<typeof draw>>,
	measure: Awaited<ReturnType<typeof draw>>['measures'][number],
) {
	const notes = rendered.notesIn(measure);
	const minX = Math.min(...notes.map((n) => n.rect.x));
	const maxRight = Math.max(...notes.map((n) => n.rect.right));
	return {
		tailRatio: (measure.rect.right - maxRight) / measure.rect.w,
		fillRatio: (maxRight - minX) / measure.rect.w,
	};
}

function beatColumns(notes: readonly { rect: Box }[]): Box[] {
	const sorted = [...notes].sort((a, b) => a.rect.x - b.rect.x);
	const cols: Box[] = [];
	for (const note of sorted) {
		const last = cols.at(-1);
		if (last && Math.abs(note.rect.x - last.x) < 1) {
			last.right = Math.max(last.right, note.rect.right);
		} else {
			cols.push({ x: note.rect.x, right: note.rect.right });
		}
	}
	return cols;
}

async function draw(xml: string, config: Partial<Config> = {}) {
	const { score } = await renderedScore(
		new MDOMParser().parseFromString(xml),
		config,
	);
	const elements = score.getElements();
	const allNotes = elements.notes();
	return {
		measures: elements.measures(),
		notesIn: (measure: ReturnType<typeof elements.measures>[number]) =>
			allNotes.filter((n) => n.getMeasure() === measure),
	};
}

function sq33TrebleMeasures(): string {
	const eighthBar = (num: number, attrs = '') =>
		`<measure number="${num}">${attrs}<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note></measure>`;
	const denseBar = (num: number) =>
		`<measure number="${num}"><note><pitch><step>B</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>natural</accidental><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note></measure>`;
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';
	return [
		eighthBar(1, attrs),
		eighthBar(2),
		eighthBar(3),
		denseBar(4),
		denseBar(5),
		denseBar(6),
	].join('');
}

function sq33BassMeasures(): string {
	const quarterBar = (num: number, attrs = '') =>
		`<measure number="${num}">${attrs}<note><pitch><step>F</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><chord/><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><pitch><step>F</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><chord/><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><pitch><step>F</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><chord/><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note></measure>`;
	const denseBar = (num: number) =>
		`<measure number="${num}"><note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><accidental>natural</accidental><stem>up</stem><staff>1</staff></note><forward><duration>4</duration></forward><backup><duration>12</duration></backup><note><pitch><step>G</step><octave>1</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><accidental>natural</accidental><stem>down</stem><staff>1</staff></note><note><chord/><pitch><step>G</step><octave>2</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><accidental>natural</accidental><stem>down</stem><staff>1</staff></note><note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><accidental>natural</accidental><stem>down</stem><staff>1</staff></note><note><chord/><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><accidental>natural</accidental><stem>down</stem><staff>1</staff></note></measure>`;
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef number="1"><sign>F</sign><line>4</line></clef></attributes>';
	return [
		quarterBar(1, attrs),
		quarterBar(2),
		quarterBar(3),
		denseBar(4),
		denseBar(5),
		denseBar(6),
	].join('');
}

function sq33Xml(): string {
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part><score-part id="P2"><part-name>Part</part-name></score-part></part-list><part id="P1">${sq33TrebleMeasures()}</part><part id="P2">${sq33BassMeasures()}</part></score-partwise>`;
}

function sq33TrebleOnlyXml(): string {
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1">${sq33TrebleMeasures()}</part></score-partwise>`;
}

function sq33BassOnlyXml(): string {
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1">${sq33BassMeasures()}</part></score-partwise>`;
}

function grandStaffSq33Xml(): string {
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
	const lightBar = (num: number, withAttrs = false) =>
		`<measure number="${num}">${withAttrs ? attrs : ''}<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note><backup><duration>12</duration></backup><note><pitch><step>F</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>2</staff></note><note><pitch><step>F</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>2</staff></note><note><pitch><step>F</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>2</staff></note></measure>`;
	const denseBar = (num: number) =>
		`<measure number="${num}"><note><pitch><step>B</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>natural</accidental><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note><note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note><backup><duration>12</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><stem>up</stem><staff>2</staff></note><note><chord/><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><accidental>natural</accidental><stem>up</stem><staff>2</staff></note><forward><duration>4</duration></forward><backup><duration>12</duration></backup><note><pitch><step>G</step><octave>1</octave></pitch><duration>8</duration><voice>3</voice><type>half</type><accidental>natural</accidental><stem>down</stem><staff>2</staff></note><note><chord/><pitch><step>G</step><octave>2</octave></pitch><duration>8</duration><voice>3</voice><type>half</type><accidental>natural</accidental><stem>down</stem><staff>2</staff></note><note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>3</voice><type>quarter</type><accidental>natural</accidental><stem>down</stem><staff>2</staff></note><note><chord/><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><voice>3</voice><type>quarter</type><accidental>natural</accidental><stem>down</stem><staff>2</staff></note></measure>`;
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${lightBar(1, true)}${lightBar(2)}${lightBar(3)}${denseBar(4)}${denseBar(5)}${denseBar(6)}</part></score-partwise>`;
}

function fiveAccidentalChord(): string {
	return '<note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental><staff>1</staff></note><note><chord/><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>flat</accidental><staff>1</staff></note><note><chord/><pitch><step>G</step><alter>1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental><staff>1</staff></note><note><chord/><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>flat</accidental><staff>1</staff></note><note><chord/><pitch><step>D</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental><staff>1</staff></note>';
}

function ac0Xml(): string {
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>3</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';
	const body = `${fiveAccidentalChord()}<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>`;
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1"><measure number="1">${attrs}${body}</measure><measure number="2"><print new-system="yes"/>${body}</measure><measure number="3">${body}</measure></part></score-partwise>`;
}

function ac0MidMeasureXml(): string {
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';
	const body = `<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>${fiveAccidentalChord()}<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>`;
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1"><measure number="1">${attrs}${body}</measure><measure number="2"><print new-system="yes"/>${body}</measure><measure number="3">${body}</measure></part></score-partwise>`;
}

function singleAccidentalControlXml(withAccidental: boolean): string {
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';
	const acc = withAccidental ? '<accidental>sharp</accidental>' : '';
	const alter = withAccidental ? '<alter>1</alter>' : '';
	const body = `<note><pitch><step>C</step>${alter}<octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>${acc}<staff>1</staff></note><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>`;
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1"><measure number="1">${attrs}${body}</measure><measure number="2"><print new-system="yes"/>${body}</measure><measure number="3">${body}</measure></part></score-partwise>`;
}

function beamedRunBar(
	num: number,
	count: number,
	divisions: number,
	type: string,
	beamLevels: number,
	groupSize: number,
	withAttrs: boolean,
): string {
	const attrs = withAttrs
		? `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>`
		: '';
	const steps = ['C', 'D', 'E', 'F'];
	const notes: string[] = [];
	for (let i = 0; i < count; i++) {
		const step = steps[i % 4];
		const isSharp = i % 4 === 0;
		const posInGroup = i % groupSize;
		let beamState = 'continue';
		if (posInGroup === 0) {
			beamState = 'begin';
		} else if (posInGroup === groupSize - 1) {
			beamState = 'end';
		}
		const beams = Array.from(
			{ length: beamLevels },
			(_, level) => `<beam number="${level + 1}">${beamState}</beam>`,
		).join('');
		notes.push(
			`<note><pitch><step>${step}</step>${isSharp ? '<alter>1</alter>' : ''}<octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>${type}</type>${isSharp ? '<accidental>sharp</accidental>' : ''}${beams}<staff>1</staff></note>`,
		);
	}
	return `<measure number="${num}">${attrs}${notes.join('')}</measure>`;
}

function t64bXml(): string {
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1">${beamedRunBar(1, 64, 16, '64th', 4, 16, true)}${beamedRunBar(2, 64, 16, '64th', 4, 16, false)}</part></score-partwise>`;
}

function dense32ndXml(): string {
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1">${beamedRunBar(1, 32, 8, '32nd', 3, 8, true)}${beamedRunBar(2, 32, 8, '32nd', 3, 8, false)}</part></score-partwise>`;
}

function halfNoteEndControlXml(): string {
	const attrs =
		'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';
	const body =
		'<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff></note><note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>';
	return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list><part id="P1"><measure number="1">${attrs}${body}</measure></part></score-partwise>`;
}
