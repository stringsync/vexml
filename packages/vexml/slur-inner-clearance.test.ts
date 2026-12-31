import { describe, expect, it } from 'bun:test';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('slur inner clearance', () => {
	it('clears number-only tuplet numerals above and below while leaving opposite-side tuplets alone', async () => {
		const aboveXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>3</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start" bracket="no"/><slur type="start" number="1" placement="above"/></notations></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="stop" bracket="no"/></notations></note>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start" bracket="no"/></notations></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="stop" bracket="no"/><slur type="stop" number="1"/></notations></note>
</measure>
<measure number="2">
<note><pitch><step>E</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type></note>
<note><pitch><step>A</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">begin</beam><notations><tuplet type="start" bracket="no"/><slur type="start" number="1" placement="above"/></notations></note>
<note><pitch><step>B</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">continue</beam></note>
<note><pitch><step>A</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">end</beam><notations><tuplet type="stop" bracket="no"/></notations></note>
<note><pitch><step>F</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type></note>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type><notations><slur type="stop" number="1"/></notations></note>
</measure>
</part></score-partwise>`;

		const doc = await new DefaultScoreParser().parse(aboveXml);
		const { score, stage } = await renderedScore(doc, { width: 900 });
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const numerals = findGlyphOps(ops, '\uE883').sort((a, b) => a.x - b.x);
		expect(numerals).toHaveLength(3);

		const slurOps = findSlurOpBounds(ops).sort((a, b) => a.x - b.x);
		const slurs = score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'slur')
			.sort((a, b) => a.getMeasure().getIndex() - b.getMeasure().getIndex());
		expect(slurs).toHaveLength(2);
		expect(slurOps).toHaveLength(2);

		const m1Curve = shiftCurveToOp(
			must(slurs[0]?.getCurve()),
			must(slurOps[0]),
		);
		const m2Curve = shiftCurveToOp(
			must(slurs[1]?.getCurve()),
			must(slurOps[1]),
		);
		expect(
			numerals
				.slice(0, 2)
				.map((num) => cubicYAtX(m1Curve, num.x + num.w / 2) < num.y),
		).toEqual([true, true]);
		const m2Num = must(numerals[2]);
		expect(cubicYAtX(m2Curve, m2Num.x + m2Num.w / 2)).toBeLessThan(m2Num.y);

		const belowXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>3</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>down</stem><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start" bracket="no" placement="below"/><slur type="start" number="1" placement="below"/></notations></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>down</stem><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>down</stem><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="stop" bracket="no"/></notations></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>down</stem><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start" bracket="no" placement="below"/></notations></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>down</stem><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>down</stem><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="stop" bracket="no"/><slur type="stop" number="1"/></notations></note>
</measure>
</part></score-partwise>`;

		const belowDoc = await new DefaultScoreParser().parse(belowXml);
		const belowRendered = await renderedScore(belowDoc, { width: 600 });
		const belowOps = belowRendered.stage.engravings.at(-1)?.ops ?? [];
		const belowNumerals = findGlyphOps(belowOps, '\uE883');
		expect(belowNumerals).toHaveLength(2);
		const belowSlurOp = must(findSlurOpBounds(belowOps)[0]);
		const belowSlur = must(
			belowRendered.score
				.getElements()
				.markings()
				.find((m) => m.getKind() === 'slur'),
		);
		const belowCurve = shiftCurveToOp(must(belowSlur.getCurve()), belowSlurOp);
		expect(
			belowNumerals.map(
				(num) => cubicYAtX(belowCurve, num.x + num.w / 2) > num.y + num.h,
			),
		).toEqual([true, true]);
	});

	it('clears fingerings pinned under a multi-measure slur in both orientations while leaving plain slurs alone', async () => {
		const buildXml = (placement: 'above' | 'below', withFingerings: boolean) =>
			`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>E</step><octave>6</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>down</stem><beam number="1">begin</beam><beam number="2">begin</beam><notations><slur type="start" placement="${placement}"/>${withFingerings ? `<technical><fingering placement="${placement}">3</fingering></technical>` : ''}</notations></note>
<note><pitch><step>G</step><octave>6</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>down</stem><beam number="1">continue</beam><beam number="2">continue</beam>${withFingerings ? `<notations><technical><fingering placement="${placement}">5</fingering></technical></notations>` : ''}</note>
<note><pitch><step>F</step><octave>6</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>down</stem><beam number="1">continue</beam><beam number="2">continue</beam></note>
<note><pitch><step>E</step><octave>6</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>down</stem><beam number="1">end</beam><beam number="2">end</beam></note>
<note><pitch><step>D</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>down</stem></note>
</measure>
<measure number="2">
<note><pitch><step>C</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>down</stem><notations><slur type="stop"/></notations></note>
<note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>
</measure>
</part></score-partwise>`;

		const aboveDoc = await new DefaultScoreParser().parse(
			buildXml('above', true),
		);
		const above = await renderedScore(aboveDoc, { width: 600 });
		const aboveCurve = must(
			above.score
				.getElements()
				.markings()
				.find((m) => m.getKind() === 'slur')
				?.getCurve(),
		);
		const aboveFingerings = above.score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'fingering')
			.sort((a, b) => a.hitRect().x - b.hitRect().x);
		expect(aboveFingerings).toHaveLength(2);
		expect(
			aboveFingerings.map((f) => {
				const rect = f.hitRect();
				return cubicYAtX(aboveCurve, rect.x + rect.w / 2) < rect.y;
			}),
		).toEqual([true, true]);

		const plainDoc = await new DefaultScoreParser().parse(
			buildXml('above', false),
		);
		const plain = await renderedScore(plainDoc, { width: 600 });
		const plainCurve = must(
			plain.score
				.getElements()
				.markings()
				.find((m) => m.getKind() === 'slur')
				?.getCurve(),
		);
		expect(plainCurve.p0.y).toBeGreaterThan(aboveCurve.p0.y);

		const belowXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>up</stem><beam number="1">begin</beam><beam number="2">begin</beam><notations><slur type="start" placement="below"/><technical><fingering placement="below">3</fingering></technical></notations></note>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>up</stem><beam number="1">continue</beam><beam number="2">continue</beam><notations><technical><fingering placement="below">5</fingering></technical></notations></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>up</stem><beam number="1">continue</beam><beam number="2">continue</beam></note>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>16th</type><stem>up</stem><beam number="1">end</beam><beam number="2">end</beam></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem></note>
</measure>
<measure number="2">
<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><stem>up</stem><notations><slur type="stop"/></notations></note>
<note><rest/><duration>4</duration><voice>1</voice><type>quarter</type></note>
</measure>
</part></score-partwise>`;

		const belowDoc = await new DefaultScoreParser().parse(belowXml);
		const below = await renderedScore(belowDoc, { width: 600 });
		const belowCurve = must(
			below.score
				.getElements()
				.markings()
				.find((m) => m.getKind() === 'slur')
				?.getCurve(),
		);
		const belowFingerings = below.score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'fingering')
			.sort((a, b) => a.hitRect().x - b.hitRect().x);
		expect(belowFingerings).toHaveLength(2);
		expect(
			belowFingerings.map((f) => {
				const rect = f.hitRect();
				const slurY = cubicYAtX(belowCurve, rect.x + rect.w / 2);
				return slurY > rect.y + rect.h || rect.y > slurY;
			}),
		).toEqual([true, true]);
	});

	it('clears a peaked interior notehead in a narrow bar in both orientations while leaving a level bar alone', async () => {
		const narrowAboveXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>-1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
</measure>
<measure number="2">
<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">begin</beam><notations><slur type="start" placement="above"/></notations></note>
<note><pitch><step>B</step><alter>-1</alter><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">continue</beam></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">continue</beam></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">end</beam></note>
<note><pitch><step>A</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">begin</beam></note>
<note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">end</beam><notations><slur type="stop"/></notations></note>
</measure>
<measure number="3">
<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">begin</beam><notations><slur type="start" placement="above"/></notations></note>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">continue</beam></note>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">continue</beam></note>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">end</beam></note>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">begin</beam></note>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">end</beam><notations><slur type="stop"/></notations></note>
</measure>
<measure number="4"><note><pitch><step>G</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note></measure>
<measure number="5"><note><pitch><step>G</step><octave>3</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note></measure>
</part></score-partwise>`;

		const doc = await new DefaultScoreParser().parse(narrowAboveXml);
		const { score } = await renderedScore(doc, {
			width: 560,
			noteSpacing: 20,
		});
		const slurs = score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'slur')
			.sort((a, b) => a.getMeasure().getIndex() - b.getMeasure().getIndex());
		expect(slurs).toHaveLength(2);
		const m2Curve = must(slurs[0]?.getCurve());
		const m3Curve = must(slurs[1]?.getCurve());
		const m2Notes = score
			.getElements()
			.notes()
			.filter((n) => n.getMeasure().getIndex() === 1);
		const peakNote = must(m2Notes[3]);
		const peakRect = peakNote.hitRect();
		expect(cubicYAtX(m2Curve, peakRect.x + peakRect.w / 2)).toBeLessThan(
			peakRect.y,
		);
		expect(m3Curve.cp1.y).toBeGreaterThan(m2Curve.cp1.y);

		const narrowBelowXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">begin</beam><notations><slur type="start" placement="below"/></notations></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">continue</beam></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">continue</beam></note>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">end</beam></note>
<note><pitch><step>G</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">begin</beam></note>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">end</beam><notations><slur type="stop"/></notations></note>
</measure>
</part></score-partwise>`;

		const belowDoc = await new DefaultScoreParser().parse(narrowBelowXml);
		const belowRendered = await renderedScore(belowDoc, { width: 220 });
		const belowCurve = must(
			belowRendered.score
				.getElements()
				.markings()
				.find((m) => m.getKind() === 'slur')
				?.getCurve(),
		);
		const troughNote = must(belowRendered.score.getElements().notes()[3]);
		const troughRect = troughNote.hitRect();
		expect(
			cubicYAtX(belowCurve, troughRect.x + troughRect.w / 2),
		).toBeGreaterThan(troughRect.y + troughRect.h);
	});
});

type Cubic = {
	p0: { x: number; y: number };
	cp1: { x: number; y: number };
	cp2: { x: number; y: number };
	p1: { x: number; y: number };
};

function must<T>(value: T | undefined | null): T {
	if (value === undefined || value === null) {
		throw new Error('Expected value to be defined');
	}
	return value;
}

function findGlyphOps(
	ops: readonly {
		call: { kind: string; text?: string };
		bounds: { x: number; y: number; w: number; h: number } | null;
	}[],
	text: string,
) {
	return ops
		.filter(
			(
				op,
			): op is typeof op & {
				bounds: NonNullable<typeof op.bounds>;
			} =>
				op.call.kind === 'fillText' &&
				op.call.text === text &&
				op.bounds !== null,
		)
		.map((op) => op.bounds);
}

function findSlurOpBounds(
	ops: readonly {
		element?: { kind?: string } | null;
		bounds: { x: number; y: number; w: number; h: number } | null;
	}[],
) {
	return ops
		.filter(
			(
				op,
			): op is typeof op & {
				bounds: NonNullable<typeof op.bounds>;
			} => op.element?.kind === 'slur' && op.bounds !== null,
		)
		.map((op) => op.bounds);
}

function shiftCurveToOp(
	c: Cubic,
	opBounds: { x: number; y: number; w: number; h: number },
): Cubic {
	let minY = Infinity;
	for (let i = 0; i <= 40; i++) {
		minY = Math.min(minY, cubicAt(c, i / 40).y);
	}
	const dy = opBounds.y - minY;
	return {
		p0: { x: c.p0.x, y: c.p0.y + dy },
		cp1: { x: c.cp1.x, y: c.cp1.y + dy },
		cp2: { x: c.cp2.x, y: c.cp2.y + dy },
		p1: { x: c.p1.x, y: c.p1.y + dy },
	};
}

function cubicAt(c: Cubic, t: number): { x: number; y: number } {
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

function cubicYAtX(c: Cubic, targetX: number): number {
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
