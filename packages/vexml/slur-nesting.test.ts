import { describe, expect, it } from 'bun:test';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('cross-system slur nesting', () => {
	it('lifts a wrapped outer slur cleanly above a shorter inner slur sharing its start note', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <clef><sign>F</sign><line>4</line></clef>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <note><rest/><duration>1</duration><voice>1</voice><type>eighth</type></note>
      <note>
        <pitch><step>D</step><octave>2</octave></pitch>
        <duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem>
        <beam number="1">begin</beam>
        <notations>
          <slur type="start" number="1"/>
          <slur type="start" number="2"/>
        </notations>
      </note>
      <note>
        <pitch><step>A</step><octave>2</octave></pitch>
        <duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem>
        <beam number="1">continue</beam>
      </note>
      <note>
        <pitch><step>F</step><octave>3</octave></pitch>
        <duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem>
        <beam number="1">end</beam>
      </note>
      <note>
        <pitch><step>E</step><octave>3</octave></pitch>
        <duration>4</duration><voice>1</voice><type>half</type><stem>down</stem>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      <note>
        <pitch><step>D</step><octave>3</octave></pitch>
        <duration>8</duration><voice>1</voice><type>whole</type>
        <notations><slur type="stop" number="2"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`;
		const doc = await new DefaultScoreParser().parse(xml);
		const { score } = await renderedScore(doc);
		const m1Slurs = score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'slur' && m.getMeasure().getIndex() === 0);
		expect(m1Slurs).toHaveLength(2);
		const [shorter, wrapped] = [...m1Slurs].sort(
			(a, b) => a.hitRect().w - b.hitRect().w,
		);
		const shortCurve = shorter?.getCurve();
		const wrapCurve = wrapped?.getCurve();
		expect(shortCurve).toBeDefined();
		expect(wrapCurve).toBeDefined();
		expect(wrapCurve?.p0.y).toBeLessThan(shortCurve?.p0.y ?? -Infinity);
		expect(wrapped?.hitRect().y).toBeLessThan(
			shorter?.hitRect().y ?? -Infinity,
		);
		const clearsInner =
			shortCurve && wrapCurve
				? [0, 0.25, 0.5, 0.75, 1].map((t) => {
						const shortPt = cubicAt(shortCurve, t);
						return cubicYAtX(wrapCurve, shortPt.x) < shortPt.y;
					})
				: [];
		expect(clearsInner).toEqual([true, true, true, true, true]);
	});
});

function cubicAt(
	c: {
		p0: { x: number; y: number };
		cp1: { x: number; y: number };
		cp2: { x: number; y: number };
		p1: { x: number; y: number };
	},
	t: number,
): { x: number; y: number } {
	const u = 1 - t;
	return {
		x:
			u * u * u * c.p0.x +
			3 * u * u * t * c.cp1.x +
			3 * u * t * t * c.cp2.x +
			t * t * t * c.p1.x,
		y:
			u * u * u * c.p0.y +
			3 * u * u * t * c.cp1.y +
			3 * u * t * t * c.cp2.y +
			t * t * t * c.p1.y,
	};
}

function cubicYAtX(c: Parameters<typeof cubicAt>[0], targetX: number): number {
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 30; i++) {
		const mid = (lo + hi) / 2;
		if (cubicAt(c, mid).x < targetX) {
			lo = mid;
		} else {
			hi = mid;
		}
	}
	return cubicAt(c, (lo + hi) / 2).y;
}
