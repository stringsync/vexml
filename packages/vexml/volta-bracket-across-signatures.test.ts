import { describe, expect, it } from 'bun:test';
import type { Rect } from 'core/geometry';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('volta bracket across mid-ending signatures', () => {
	it('spans a mid-ending time signature change without a gap', async () => {
		const segments = await horizontalVoltaSegments(
			twoBarVoltaXml({
				bar3Attributes: '<time><beats>2</beats><beat-type>4</beat-type></time>',
				bar3Notes: quarterNotes('E', 4, 2),
			}),
		);
		expect(segments).toHaveLength(2);
		const [begin, end] = segments;
		expect(begin).toBeDefined();
		expect(end).toBeDefined();
		if (!begin || !end) {
			return;
		}
		expect(end.x - begin.right).toBeLessThanOrEqual(0);
		expect(end.x - begin.right).toBeGreaterThanOrEqual(-4);
		expect(Math.abs(end.y - begin.y)).toBeLessThanOrEqual(0.5);
	});

	it('spans a mid-ending key signature change without a gap', async () => {
		const segments = await horizontalVoltaSegments(
			twoBarVoltaXml({
				bar3Attributes: '<key><fifths>3</fifths></key>',
				bar3Notes: quarterNotes('E', 4, 4),
			}),
		);
		expect(segments).toHaveLength(2);
		const [begin, end] = segments;
		expect(begin).toBeDefined();
		expect(end).toBeDefined();
		if (!begin || !end) {
			return;
		}
		expect(end.x - begin.right).toBeLessThanOrEqual(0);
		expect(end.x - begin.right).toBeGreaterThanOrEqual(-4);
		expect(Math.abs(end.y - begin.y)).toBeLessThanOrEqual(0.5);
	});

	it('spans mid-ending key and time changes across MID and END bars', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${quarterNotes('C', 4, 4)}
    </measure>
    <measure number="2">
      <barline location="left"><ending number="1" type="start"/></barline>
      ${quarterNotes('D', 4, 4)}
    </measure>
    <measure number="3">
      <attributes><key><fifths>3</fifths></key></attributes>
      ${quarterNotes('E', 4, 4)}
    </measure>
    <measure number="4">
      <attributes><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
      ${quarterNotes('F', 4, 2)}
      <barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>
    </measure>
  </part>
</score-partwise>`;
		const segments = await horizontalVoltaSegments(xml);
		expect(segments).toHaveLength(3);
		const [begin, mid, end] = segments;
		expect(begin).toBeDefined();
		expect(mid).toBeDefined();
		expect(end).toBeDefined();
		if (!begin || !mid || !end) {
			return;
		}
		expect(mid.x - begin.right).toBeLessThanOrEqual(0);
		expect(mid.x - begin.right).toBeGreaterThanOrEqual(-4);
		expect(end.x - mid.right).toBeLessThanOrEqual(0);
		expect(end.x - mid.right).toBeGreaterThanOrEqual(-4);
	});

	it('keeps a plain multi-measure volta continuous as a control', async () => {
		const segments = await horizontalVoltaSegments(
			twoBarVoltaXml({
				bar3Attributes: '',
				bar3Notes: quarterNotes('E', 4, 4),
			}),
		);
		expect(segments).toHaveLength(2);
		const [begin, end] = segments;
		expect(begin).toBeDefined();
		expect(end).toBeDefined();
		if (!begin || !end) {
			return;
		}
		expect(end.x - begin.right).toBeLessThanOrEqual(0);
		expect(end.x - begin.right).toBeGreaterThanOrEqual(-4);
	});

	it('keeps a system-break continuation aligned after the new system clef and key signature', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <attributes>
        <divisions>1</divisions>
        <key><fifths>2</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${quarterNotes('C', 4, 4)}
    </measure>
    <measure number="2">
      <barline location="left"><ending number="1" type="start"/></barline>
      ${quarterNotes('D', 4, 4)}
    </measure>
    <measure number="3">
      <print new-system="yes"/>
      <attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      ${quarterNotes('E', 4, 3)}
      <barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>
    </measure>
  </part>
</score-partwise>`;
		const doc = await new DefaultScoreParser().parse(xml);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const m3 = score.getParts()[0]?.getMeasures()[2];
		expect(engraving).toBeDefined();
		expect(m3).toBeDefined();
		if (!engraving || !m3) {
			return;
		}
		const segments = horizontalVoltaSegmentsFrom(engraving);
		expect(segments).toHaveLength(2);
		const end = segments[1];
		expect(end).toBeDefined();
		if (!end) {
			return;
		}
		const openingKey = score
			.getElements()
			.markings()
			.find(
				(mark) =>
					mark.getMeasure() === m3 && mark.getKind() === 'key-signature',
			);
		expect(openingKey).toBeDefined();
		if (!openingKey) {
			return;
		}
		expect(end.x).toBeGreaterThan(openingKey.rect.right);
	});

	it('keeps a BEGIN_END volta on a system-start measure aligned after opening modifiers', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <barline location="left"><ending number="1" type="start"/></barline>
      <attributes>
        <divisions>1</divisions>
        <key><fifths>2</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${quarterNotes('C', 4, 4)}
      <barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>
    </measure>
  </part>
</score-partwise>`;
		const doc = await new DefaultScoreParser().parse(xml);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const m1 = score.getParts()[0]?.getMeasures()[0];
		expect(engraving).toBeDefined();
		expect(m1).toBeDefined();
		if (!engraving || !m1) {
			return;
		}
		const segments = horizontalVoltaSegmentsFrom(engraving);
		expect(segments).toHaveLength(1);
		const seg = segments[0];
		expect(seg).toBeDefined();
		if (!seg) {
			return;
		}
		const openingTime = score
			.getElements()
			.markings()
			.find(
				(mark) =>
					mark.getMeasure() === m1 && mark.getKind() === 'time-signature',
			);
		expect(openingTime).toBeDefined();
		if (!openingTime) {
			return;
		}
		expect(seg.x).toBeGreaterThanOrEqual(openingTime.rect.right - 2);
		expect(seg.right).toBeLessThan(m1.rect.right);
	});
});

async function horizontalVoltaSegments(xml: string): Promise<Rect[]> {
	const doc = await new DefaultScoreParser().parse(xml);
	const { stage } = await renderedScore(doc);
	const engraving = stage.engravings.at(-1);
	if (!engraving) {
		throw new Error('Expected rendered engraving');
	}
	return horizontalVoltaSegmentsFrom(engraving);
}

function horizontalVoltaSegmentsFrom(engraving: {
	origin: { x: number; y: number };
	ops: ReadonlyArray<{
		element?: { kind: string };
		bounds: Rect | null;
	}>;
}): Rect[] {
	return engraving.ops
		.flatMap((op) => {
			if (op.element?.kind !== 'volta' || !op.bounds) {
				return [];
			}
			const b = op.bounds.translate(engraving.origin.x, engraving.origin.y);
			return b.h <= 4 && b.w >= 20 ? [b] : [];
		})
		.sort((a, b) => a.y - b.y || a.x - b.x);
}

function quarterNotes(step: string, octave: number, count: number): string {
	return Array.from(
		{ length: count },
		() =>
			`<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>`,
	).join('');
}

interface TwoBarVoltaOptions {
	bar3Attributes: string;
	bar3Notes: string;
}

function twoBarVoltaXml(opts: TwoBarVoltaOptions): string {
	const attrs = opts.bar3Attributes
		? `<attributes>${opts.bar3Attributes}</attributes>`
		: '';
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${quarterNotes('C', 4, 4)}
    </measure>
    <measure number="2">
      <barline location="left"><ending number="1" type="start"/></barline>
      ${quarterNotes('D', 4, 4)}
    </measure>
    <measure number="3">
      ${attrs}
      ${opts.bar3Notes}
      <barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>
    </measure>
    <measure number="4">
      ${quarterNotes('E', 4, 2)}
    </measure>
  </part>
</score-partwise>`;
}
