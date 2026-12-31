import { describe, expect, it } from 'bun:test';
import type { Rect } from 'core/geometry';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('courtesy signatures after closing barline on multi-stave systems', () => {
	it('draws a plain barline before courtesy key and time signatures across two staves', async () => {
		const result = await measureOneCourtesy('');
		expect(result.courtesyKeys).toBe(2);
		expect(result.courtesyTimes).toBe(2);
		expect(result.barCount).toBeGreaterThan(0);
		expect(result.keyLeft).toBeLessThan(result.timeLeft);
		expect(result.rightmostBar).toBeLessThan(result.keyLeft);
		expect(result.rightmostBar).toBeLessThan(result.measureRight - 20);
	});

	it('draws a double barline before courtesy key and time signatures across two staves', async () => {
		const result = await measureOneCourtesy(
			'<barline location="right"><bar-style>light-light</bar-style></barline>',
		);
		expect(result.courtesyKeys).toBe(2);
		expect(result.courtesyTimes).toBe(2);
		expect(result.barCount).toBeGreaterThan(0);
		expect(result.keyLeft).toBeLessThan(result.timeLeft);
		expect(result.rightmostBar).toBeLessThan(result.keyLeft);
		expect(result.rightmostBar).toBeLessThan(result.measureRight - 20);
	});

	it('draws a repeat-end barline before courtesy key and time signatures across two staves', async () => {
		const result = await measureOneCourtesy(
			'<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>',
		);
		expect(result.courtesyKeys).toBe(2);
		expect(result.courtesyTimes).toBe(2);
		expect(result.barCount).toBeGreaterThan(0);
		expect(result.keyLeft).toBeLessThan(result.timeLeft);
		expect(result.rightmostBar).toBeLessThan(result.keyLeft);
		expect(result.rightmostBar).toBeLessThan(result.measureRight - 20);
	});

	it('aligns the closing barline across a part without a key change and stops its spanners at the barline', async () => {
		const doc = await new DefaultScoreParser().parse(
			twoPartSystemBreakXml({
				barline:
					'<barline location="right"><bar-style>light-light</bar-style></barline>',
				p2KeyChange: false,
				p2TimeChange: false,
				p2Spanners: true,
			}),
		);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const p0m1 = score.getParts()[0]?.getMeasures()[0];
		const p1m1 = score.getParts()[1]?.getMeasures()[0];
		expect(engraving).toBeDefined();
		expect(p0m1).toBeDefined();
		expect(p1m1).toBeDefined();
		if (!engraving || !p0m1 || !p1m1) {
			return;
		}

		const marks = score
			.getElements()
			.markings()
			.filter((mark) => mark.getMeasure()?.getIndex() === 0);
		const courtesyKey = marks.find(
			(mark) =>
				mark.getKind() === 'key-signature' &&
				mark.rect.x > p0m1.rect.x + p0m1.rect.w * 0.5,
		);
		expect(courtesyKey).toBeDefined();
		if (!courtesyKey) {
			return;
		}

		const topBars = closingBarsIn(
			engraving,
			p0m1.rect.x + p0m1.rect.w * 0.5,
			p0m1.rect.right + 5,
			p0m1.rect.y - 5,
			p0m1.rect.bottom + 5,
		);
		const bottomBars = closingBarsIn(
			engraving,
			p1m1.rect.x + p1m1.rect.w * 0.5,
			p1m1.rect.right + 5,
			p1m1.rect.y - 5,
			p1m1.rect.bottom + 5,
		);
		expect(topBars.length).toBeGreaterThan(0);
		expect(bottomBars.length).toBeGreaterThan(0);
		const barRight = Math.max(...topBars.map((b) => b.x + b.w));
		const bottomBarRight = Math.max(...bottomBars.map((b) => b.x + b.w));
		expect(barRight).toBeLessThan(courtesyKey.rect.x);
		expect(Math.abs(barRight - bottomBarRight)).toBeLessThan(1);

		const p1Spanners = score
			.getElements()
			.markings()
			.filter(
				(mark) =>
					mark.getMeasure() === p1m1 &&
					(mark.getKind() === 'slur' || mark.getKind() === 'hairpin'),
			);
		expect(p1Spanners.map((s) => s.getKind()).sort()).toEqual([
			'hairpin',
			'slur',
		]);
		expect(
			Math.max(...p1Spanners.map((s) => s.rect.right)),
		).toBeLessThanOrEqual(barRight + 2);

		const extenderRights = engraving.ops.flatMap((op) => {
			if (op.element?.kind !== 'path' || !op.bounds) {
				return [];
			}
			const b = op.bounds.translate(engraving.origin.x, engraving.origin.y);
			return b.y > p1m1.rect.bottom &&
				b.y < p1m1.rect.bottom + 80 &&
				b.w >= 100 &&
				b.x >= p1m1.rect.x
				? [b.right]
				: [];
		});
		expect(extenderRights.length).toBeGreaterThan(0);
		expect(Math.max(...extenderRights)).toBeLessThanOrEqual(barRight + 8);
		expect(Math.max(...extenderRights)).toBeLessThan(p1m1.rect.right - 20);
	});

	it('keeps a courtesy clef before the closing barline on a multi-stave system', async () => {
		const doc = await new DefaultScoreParser().parse(
			twoPartSystemBreakXml({ p1ClefChange: true }),
		);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const p0m1 = score.getParts()[0]?.getMeasures()[0];
		expect(engraving).toBeDefined();
		expect(p0m1).toBeDefined();
		if (!engraving || !p0m1) {
			return;
		}

		const marks = score
			.getElements()
			.markings()
			.filter(
				(mark) =>
					mark.getMeasure()?.getIndex() === 0 &&
					mark.rect.x > p0m1.rect.x + p0m1.rect.w * 0.5,
			);
		const courtesyClef = marks.find((mark) => mark.getKind() === 'clef');
		const courtesyKey = marks.find(
			(mark) => mark.getKind() === 'key-signature',
		);
		expect(courtesyClef).toBeDefined();
		expect(courtesyKey).toBeDefined();
		if (!courtesyClef || !courtesyKey) {
			return;
		}

		const bars = closingBarsIn(
			engraving,
			p0m1.rect.x + p0m1.rect.w * 0.5,
			p0m1.rect.right + 5,
			p0m1.rect.y - 5,
			p0m1.rect.bottom + 5,
		);
		expect(bars.length).toBeGreaterThan(0);
		const barLeft = Math.min(...bars.map((b) => b.x));
		const barRight = Math.max(...bars.map((b) => b.x + b.w));
		expect(courtesyClef.rect.right).toBeLessThan(barLeft + 1);
		expect(barRight).toBeLessThan(courtesyKey.rect.x);
	});

	it('keeps single-stave courtesy order unchanged', async () => {
		const singleXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P0"><part-name>P0</part-name></score-part></part-list>
  <part id="P0">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      <barline location="right"><bar-style>light-light</bar-style></barline>
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      <attributes>
        <key><fifths>2</fifths></key>
        <time><beats>3</beats><beat-type>4</beat-type></time>
      </attributes>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
</score-partwise>`;
		const doc = await new DefaultScoreParser().parse(singleXml);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const m1 = score.getParts()[0]?.getMeasures()[0];
		expect(engraving).toBeDefined();
		expect(m1).toBeDefined();
		if (!engraving || !m1) {
			return;
		}
		const marks = score
			.getElements()
			.markings()
			.filter(
				(mark) =>
					mark.getMeasure()?.getIndex() === 0 &&
					mark.rect.x > m1.rect.x + m1.rect.w * 0.5,
			);
		const key = marks.find((mark) => mark.getKind() === 'key-signature');
		const time = marks.find((mark) => mark.getKind() === 'time-signature');
		expect(key).toBeDefined();
		expect(time).toBeDefined();
		if (!key || !time) {
			return;
		}
		const bars = closingBarsIn(
			engraving,
			m1.rect.x + m1.rect.w * 0.5,
			m1.rect.right + 5,
			m1.rect.y - 5,
			m1.rect.bottom + 5,
		);
		expect(bars.length).toBe(2);
		expect(Math.max(...bars.map((b) => b.x + b.w))).toBeLessThan(key.rect.x);
		expect(key.rect.right).toBeLessThan(time.rect.x);
	});

	it('keeps a before-barline cancel before the closing barline on a mid-system two-stave key change', async () => {
		const midSystemXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P0"><part-name>P0</part-name></score-part>
    <score-part id="P1"><part-name>P1</part-name></score-part>
  </part-list>
  <part id="P0">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>2</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="2">
      <attributes>
        <key><cancel location="before-barline">2</cancel><fifths>0</fifths></key>
        <time><beats>3</beats><beat-type>4</beat-type></time>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>2</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="2">
      <attributes>
        <key><cancel location="before-barline">2</cancel><fifths>0</fifths></key>
        <time><beats>3</beats><beat-type>4</beat-type></time>
      </attributes>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
</score-partwise>`;
		const doc = await new DefaultScoreParser().parse(midSystemXml);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const m1 = score.getParts()[0]?.getMeasures()[0];
		const m2 = score.getParts()[0]?.getMeasures()[1];
		expect(engraving).toBeDefined();
		expect(m1).toBeDefined();
		expect(m2).toBeDefined();
		if (!engraving || !m1 || !m2) {
			return;
		}
		const bars = closingBarsIn(
			engraving,
			m1.rect.right - 5,
			m1.rect.right + 5,
			m1.rect.y - 5,
			m1.rect.bottom + 5,
		);
		expect(bars.length).toBeGreaterThan(0);
		const barLeft = Math.min(...bars.map((b) => b.x));
		const barRight = Math.max(...bars.map((b) => b.x + b.w));
		const m2Time = score
			.getElements()
			.markings()
			.find(
				(mark) =>
					mark.getMeasure() === m2 && mark.getKind() === 'time-signature',
			);
		expect(m2Time?.rect.x).toBeGreaterThan(barRight);
		const m1Cancel = score
			.getElements()
			.markings()
			.find(
				(mark) =>
					mark.getMeasure() === m1 &&
					mark.getKind() === 'key-signature' &&
					mark.rect.x > m1.rect.x + m1.rect.w * 0.5,
			);
		expect(m1Cancel?.rect.right ?? 0).toBeLessThan(barLeft + 1);
	});
});

interface TwoPartOptions {
	barline?: string;
	p2KeyChange?: boolean;
	p2TimeChange?: boolean;
	p1ClefChange?: boolean;
	p2Spanners?: boolean;
}

async function measureOneCourtesy(barline: string) {
	const doc = await new DefaultScoreParser().parse(
		twoPartSystemBreakXml({ barline }),
	);
	const { score, stage } = await renderedScore(doc);
	const engraving = stage.engravings.at(-1);
	const m1 = score.getParts()[0]?.getMeasures()[0];
	const p1m1 = score.getParts()[1]?.getMeasures()[0];
	if (!engraving || !m1 || !p1m1) {
		throw new Error('Expected rendered two-part score');
	}
	const marks = score
		.getElements()
		.markings()
		.filter((mark) => mark.getMeasure()?.getIndex() === 0);
	const courtesyKeys = marks.filter(
		(mark) =>
			mark.getKind() === 'key-signature' &&
			mark.rect.x > m1.rect.x + m1.rect.w * 0.5,
	);
	const courtesyTimes = marks.filter(
		(mark) =>
			mark.getKind() === 'time-signature' &&
			mark.rect.x > m1.rect.x + m1.rect.w * 0.5,
	);
	const bars = closingBarsIn(
		engraving,
		m1.rect.x + m1.rect.w * 0.5,
		m1.rect.right + 5,
		m1.rect.y - 5,
		p1m1.rect.bottom + 5,
	);
	return {
		courtesyKeys: courtesyKeys.length,
		courtesyTimes: courtesyTimes.length,
		keyLeft: Math.min(...courtesyKeys.map((k) => k.rect.x)),
		timeLeft: Math.min(...courtesyTimes.map((t) => t.rect.x)),
		barCount: bars.length,
		rightmostBar: Math.max(...bars.map((b) => b.x + b.w)),
		measureRight: m1.rect.right,
	};
}

function closingBarsIn(
	engraving: {
		origin: { x: number; y: number };
		ops: ReadonlyArray<{
			element?: { kind: string };
			bounds: Rect | null;
		}>;
	},
	minX: number,
	maxX: number,
	minY: number,
	maxY: number,
): Rect[] {
	const bars: Rect[] = [];
	for (const op of engraving.ops) {
		const kind = op.element?.kind;
		if ((kind !== 'stavebarline' && kind !== 'staveconnector') || !op.bounds) {
			continue;
		}
		const b = op.bounds.translate(engraving.origin.x, engraving.origin.y);
		if (
			b.h >= 20 &&
			b.w > 0 &&
			b.w <= 12 &&
			b.right >= minX &&
			b.x <= maxX &&
			b.bottom >= minY &&
			b.y <= maxY
		) {
			bars.push(b);
		}
	}
	return bars;
}

function twoPartSystemBreakXml(opts: TwoPartOptions): string {
	const barline = opts.barline ?? '';
	const p2Key =
		opts.p2KeyChange !== false ? '<key><fifths>2</fifths></key>' : '';
	const p2Time =
		opts.p2TimeChange !== false
			? '<time><beats>3</beats><beat-type>4</beat-type></time>'
			: '';
	const p1Clef = opts.p1ClefChange
		? '<clef><sign>F</sign><line>4</line></clef>'
		: '';
	const p2M1Content = opts.p2Spanners
		? `
      <direction placement="below"><direction-type><wedge type="crescendo"/></direction-type></direction>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>16</duration><voice>1</voice><type>whole</type>
        <tie type="start"/>
        <notations>
          <tied type="start"/>
          <slur type="start" number="1"/>
        </notations>
        <lyric number="1"><syllabic>single</syllabic><text>ah</text><extend type="start"/></lyric>
      </note>`
		: `
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>`;
	const p2M2Content = opts.p2Spanners
		? `
      <direction placement="below"><direction-type><wedge type="stop"/></direction-type></direction>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>12</duration><voice>1</voice><type>half</type><dot/>
        <tie type="stop"/>
        <notations>
          <tied type="stop"/>
          <slur type="stop" number="1"/>
        </notations>
        <lyric number="1"><extend type="stop"/></lyric>
      </note>`
		: `
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>`;

	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P0"><part-name>P0</part-name></score-part>
    <score-part id="P1"><part-name>P1</part-name></score-part>
  </part-list>
  <part id="P0">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      ${barline}
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      <attributes>
        <key><fifths>2</fifths></key>
        <time><beats>3</beats><beat-type>4</beat-type></time>
        ${p1Clef}
      </attributes>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      ${p2M1Content}
      ${barline}
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      <attributes>
        ${p2Key}
        ${p2Time}
      </attributes>
      ${p2M2Content}
    </measure>
  </part>
</score-partwise>`;
}
