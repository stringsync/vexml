import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('tuplet numbers clear fingerings, plucks, and string numbers', () => {
	it('keeps beamed and bracketed tuplet numbers clear of below fingerings and above/below string numbers', async () => {
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(REPRO_XML),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const tuplets = tupletSpans(ops);
		expect(tuplets).toHaveLength(5);

		const fingerings = textSpans(ops, ['1', '2', '3']).filter((f) => f.x > 50);
		expect(fingerings).toHaveLength(9);

		const strings = stringRingSpans(ops);
		expect(strings).toHaveLength(2);

		expect(collidingPairs(tuplets, [...fingerings, ...strings])).toEqual([]);

		const [b1Beamed, b1Bracketed, b2StringAbove, b2StringBelow, b2FingerAbove] =
			tuplets;
		const [strAbove, strBelow] = strings;
		if (
			!b1Beamed ||
			!b1Bracketed ||
			!b2StringAbove ||
			!b2StringBelow ||
			!b2FingerAbove ||
			!strAbove ||
			!strBelow
		) {
			throw new Error('Expected 5 tuplets and 2 string numbers');
		}
		expect(b1Beamed.top).toBeGreaterThan(
			Math.max(...fingerings.slice(0, 3).map((f) => f.bottom)),
		);
		expect(b1Bracketed.top).toBeGreaterThan(
			Math.max(...fingerings.slice(3, 6).map((f) => f.bottom)),
		);
		expect(b2StringAbove.bottom).toBeLessThan(strAbove.top);
		expect(b2StringBelow.top).toBeGreaterThan(strBelow.bottom);
		expect(b2FingerAbove.bottom).toBeLessThan(
			Math.min(...fingerings.slice(6, 9).map((f) => f.top)),
		);
	});

	it('clears right-hand <pluck> letters (including descenders) above and below tuplets', async () => {
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(PLUCK_XML),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const tuplets = tupletSpans(ops);
		expect(tuplets).toHaveLength(2);
		const plucks = textSpans(ops, ['p', 'i', 'm']);
		expect(plucks).toHaveLength(6);

		const [aboveTuplet, belowTuplet] = tuplets;
		if (!aboveTuplet || !belowTuplet) {
			throw new Error('Expected 2 tuplets');
		}
		const abovePlucks = plucks.slice(0, 3);
		const belowPlucks = plucks.slice(3, 6);
		expect(collidingPairs(tuplets, plucks)).toEqual([]);
		expect(aboveTuplet.bottom).toBeLessThan(
			Math.min(...abovePlucks.map((p) => p.top)),
		);
		expect(belowTuplet.top).toBeGreaterThan(
			Math.max(...belowPlucks.map((p) => p.bottom)),
		);
	});

	it('stacks same-side nested tuplets outward past fingerings without colliding', async () => {
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(NESTED_TUPLET_XML),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const tuplets = tupletSpans(ops);
		expect(tuplets).toHaveLength(2);
		const fingerings = textSpans(ops, ['1', '2', '3']).filter((f) => f.x > 50);
		expect(fingerings).toHaveLength(3);

		const leftLegs = ops
			.filter(
				(op) =>
					op.element?.kind === 'tuplet' &&
					op.call.kind === 'fillRect' &&
					op.call.w <= 2 &&
					Math.abs(op.call.x - 72) < 5,
			)
			.map((op) => (op.call.kind === 'fillRect' ? op.call.y : 0))
			.sort((a, b) => a - b);
		expect(leftLegs).toHaveLength(2);
		const [innerLeftY, outerLeftY] = leftLegs;
		if (innerLeftY === undefined || outerLeftY === undefined) {
			throw new Error('Expected inner and outer left legs');
		}
		const maxFingerBottom = Math.max(...fingerings.map((f) => f.bottom));
		expect(innerLeftY - 10).toBeGreaterThan(maxFingerBottom);
		expect(outerLeftY - innerLeftY).toBeGreaterThanOrEqual(20);
	});

	it('clears another voice’s same-side fingerings in two-voice writing', async () => {
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(TWO_VOICE_XML),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const tuplets = tupletSpans(ops);
		expect(tuplets).toHaveLength(2);
		const fingerings = textSpans(ops, ['1', '2', '3', '4']).filter(
			(f) => f.x > 50,
		);
		expect(fingerings).toHaveLength(4);

		const [aboveTuplet, belowTuplet] = tuplets;
		const [v2AboveFingering, ...v2BelowFingerings] = fingerings;
		if (!aboveTuplet || !belowTuplet || !v2AboveFingering) {
			throw new Error('Expected two tuplets and fingerings');
		}
		expect(overlaps(aboveTuplet, v2AboveFingering)).toBe(false);
		expect(aboveTuplet.bottom).toBeLessThan(v2AboveFingering.top);
		const belowLegs = ops
			.filter(
				(op) =>
					op.element?.kind === 'tuplet' &&
					op.call.kind === 'fillRect' &&
					op.call.w <= 2 &&
					op.call.h < 0,
			)
			.map((op) => {
				if (op.call.kind !== 'fillRect') {
					throw new Error('unreachable');
				}
				return { x: op.call.x, y: op.call.y };
			})
			.sort((a, b) => a.x - b.x);
		expect(belowLegs).toHaveLength(2);
		const [bLeft, bRight] = belowLegs;
		if (!bLeft || !bRight) {
			throw new Error('Expected below bracket legs');
		}
		const slope = (bRight.y - bLeft.y) / (bRight.x - bLeft.x);
		const belowClearances = v2BelowFingerings.map(
			(f) => bLeft.y + slope * (f.x - bLeft.x) - 10 > f.bottom,
		);
		expect(belowClearances).toEqual([true, true, true]);
	});

	it('clears stacked chord fingerings on the tuplet’s side', async () => {
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(CHORD_FINGERINGS_XML),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const tuplets = tupletSpans(ops);
		expect(tuplets).toHaveLength(1);
		const tuplet = tuplets[0];
		const fingerings = textSpans(ops, ['1', '3', '5']).filter((f) => f.x > 50);
		expect(fingerings).toHaveLength(3);
		if (!tuplet) {
			throw new Error('Expected 1 tuplet');
		}
		expect(collidingPairs([tuplet], fingerings)).toEqual([]);
		expect(tuplet.top).toBeGreaterThan(
			Math.max(...fingerings.map((f) => f.bottom)),
		);
	});

	it('clears TAB above-stave text annotations on TAB tuplets', async () => {
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(TAB_TUPLET_XML),
			{ showTabTuplets: true },
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const tuplets = tupletSpans(ops);
		expect(tuplets).toHaveLength(1);
		const pmSpans = textSpans(ops, ['P.M.']);
		expect(pmSpans).toHaveLength(1);
		const [tuplet] = tuplets;
		const [pm] = pmSpans;
		if (!tuplet || !pm) {
			throw new Error('Expected TAB tuplet and P.M. label');
		}
		expect(overlaps(tuplet, pm)).toBe(false);
		expect(tuplet.bottom).toBeLessThan(pm.top);
	});

	it('leaves unmarked and opposite-side-marked tuplets in place and keeps articulations/ornaments clear', async () => {
		const { stage: bareStage } = await renderedScore(
			new MDOMParser().parseFromString(controlXml(false)),
		);
		const { stage: oppStage } = await renderedScore(
			new MDOMParser().parseFromString(controlXml(true)),
		);
		const bareTuplet = tupletSpans(bareStage.engravings.at(-1)?.ops ?? [])[0];
		const oppTuplet = tupletSpans(oppStage.engravings.at(-1)?.ops ?? [])[0];
		if (!bareTuplet || !oppTuplet) {
			throw new Error('Expected control tuplets');
		}
		expect(Math.abs(bareTuplet.top - oppTuplet.top)).toBeLessThan(0.5);
		expect(Math.abs(bareTuplet.bottom - oppTuplet.bottom)).toBeLessThan(0.5);

		const { stage: artStage } = await renderedScore(
			new MDOMParser().parseFromString(ARTICULATION_CONTROL_XML),
		);
		const artOps = artStage.engravings.at(-1)?.ops ?? [];
		const artTuplets = tupletSpans(artOps);
		expect(artTuplets).toHaveLength(2);
		const artGlyphs = artOps
			.filter(
				(op) =>
					op.call.kind === 'fillText' &&
					op.element?.kind !== 'tuplet' &&
					op.call.x > 50,
			)
			.map((op) => {
				if (op.call.kind !== 'fillText') {
					throw new Error('unreachable');
				}
				return {
					x: op.call.x,
					right: op.call.x + 8,
					top: op.call.y - 10,
					bottom: op.call.y,
				};
			});
		expect(collidingPairs(artTuplets, artGlyphs)).toEqual([]);
	});
});

type DrawnOp = Awaited<
	ReturnType<typeof renderedScore>
>['stage']['engravings'][number]['ops'][number];

type SpanY = { top: number; bottom: number; x: number; right: number };

function tupletSpans(ops: readonly DrawnOp[]): SpanY[] {
	const groups = new Map<string, SpanY[]>();
	let anon = 0;
	for (const op of ops) {
		if (op.element?.kind !== 'tuplet') {
			continue;
		}
		const key =
			op.element.id !== undefined ? String(op.element.id) : `anon:${anon++}`;
		let list = groups.get(key);
		if (!list) {
			list = [];
			groups.set(key, list);
		}
		if (op.call.kind === 'fillText') {
			list.push({
				x: op.call.x,
				right: op.call.x + Math.max(8, op.call.text.length * 7),
				top: op.call.y - 12,
				bottom: op.call.y,
			});
		} else if (op.call.kind === 'fillRect') {
			const top = Math.min(op.call.y, op.call.y + op.call.h);
			const bottom = Math.max(op.call.y, op.call.y + op.call.h);
			list.push({
				x: op.call.x,
				right: op.call.x + op.call.w,
				top,
				bottom,
			});
		}
	}
	return [...groups.values()]
		.filter((items) => items.length > 0)
		.map((items) => ({
			x: Math.min(...items.map((i) => i.x)),
			right: Math.max(...items.map((i) => i.right)),
			top: Math.min(...items.map((i) => i.top)),
			bottom: Math.max(...items.map((i) => i.bottom)),
		}))
		.sort((a, b) => a.x - b.x);
}

function textSpans(ops: readonly DrawnOp[], texts: readonly string[]): SpanY[] {
	const set = new Set(texts);
	const out: SpanY[] = [];
	for (const op of ops) {
		if (
			op.call.kind === 'fillText' &&
			op.element?.kind !== 'tuplet' &&
			op.element?.kind !== 'string-number' &&
			set.has(op.call.text)
		) {
			out.push({
				x: op.call.x,
				right: op.call.x + Math.max(6, op.call.text.length * 6),
				top: op.call.y - 11,
				bottom: op.call.y,
			});
		}
	}
	return out.sort((a, b) => a.x - b.x);
}

function stringRingSpans(ops: readonly DrawnOp[]): SpanY[] {
	const out: SpanY[] = [];
	for (const op of ops) {
		if (op.element?.kind === 'string-number' && op.call.kind === 'fillText') {
			const centerY = op.call.y - 4;
			out.push({
				x: op.call.x - 4,
				right: op.call.x + 10,
				top: centerY - 7,
				bottom: centerY + 7,
			});
		}
	}
	return out.sort((a, b) => a.x - b.x);
}

function overlaps(a: SpanY, b: SpanY): boolean {
	return a.x < b.right && a.right > b.x && a.top < b.bottom && a.bottom > b.top;
}

function collidingPairs(
	tuplets: readonly SpanY[],
	marks: readonly SpanY[],
): Array<{ tuplet: SpanY; mark: SpanY }> {
	const hits: Array<{ tuplet: SpanY; mark: SpanY }> = [];
	for (const tuplet of tuplets) {
		for (const mark of marks) {
			if (overlaps(tuplet, mark)) {
				hits.push({ tuplet, mark });
			}
		}
	}
	return hits;
}

const REPRO_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes><divisions>48</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/><technical><fingering placement="below">1</fingering></technical></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><beam number="1">continue</beam><notations><technical><fingering placement="below">2</fingering></technical></notations></note>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/><technical><fingering placement="below">3</fingering></technical></notations></note>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><notations><tuplet type="start"/><technical><fingering placement="below">1</fingering></technical></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><notations><technical><fingering placement="below">2</fingering></technical></notations></note>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><notations><tuplet type="stop"/><technical><fingering placement="below">3</fingering></technical></notations></note>
  <note><pitch><step>C</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note></measure>
<measure number="2">
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/></notations></note>
  <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><staff>1</staff><beam number="1">continue</beam><notations><technical><string placement="above">2</string></technical></notations></note>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/></notations></note>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><beam number="1">continue</beam><notations><technical><string placement="below">2</string></technical></notations></note>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/></notations></note>
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/><technical><fingering placement="above">1</fingering></technical></notations></note>
  <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><staff>1</staff><beam number="1">continue</beam><notations><technical><fingering placement="above">2</fingering></technical></notations></note>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/><technical><fingering placement="above">3</fingering></technical></notations></note>
  <note><pitch><step>C</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note></measure></part></score-partwise>`;

const PLUCK_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes><divisions>48</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">begin</beam><notations><tuplet type="start"/><technical><pluck placement="above">p</pluck></technical></notations></note>
  <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">continue</beam><notations><technical><pluck placement="above">i</pluck></technical></notations></note>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">end</beam><notations><tuplet type="stop"/><technical><pluck placement="above">m</pluck></technical></notations></note>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">begin</beam><notations><tuplet type="start"/><technical><pluck placement="below">p</pluck></technical></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">continue</beam><notations><technical><pluck placement="below">p</pluck></technical></notations></note>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">end</beam><notations><tuplet type="stop"/><technical><pluck placement="below">m</pluck></technical></notations></note>
  <note><rest/><duration>96</duration><voice>1</voice><type>half</type></note>
</measure></part></score-partwise>`;

const NESTED_TUPLET_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes><divisions>60</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>15</actual-notes><normal-notes>8</normal-notes></time-modification><stem>down</stem><beam number="1">begin</beam><notations><tuplet type="start" number="1" placement="below" bracket="yes"><tuplet-actual><tuplet-number>5</tuplet-number></tuplet-actual><tuplet-normal><tuplet-number>4</tuplet-number></tuplet-normal></tuplet><tuplet type="start" number="2" placement="below" bracket="yes"><tuplet-actual><tuplet-number>3</tuplet-number></tuplet-actual><tuplet-normal><tuplet-number>2</tuplet-number></tuplet-normal></tuplet><technical><fingering placement="below">1</fingering></technical></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>15</actual-notes><normal-notes>8</normal-notes></time-modification><stem>down</stem><beam number="1">continue</beam><notations><technical><fingering placement="below">2</fingering></technical></notations></note>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>15</actual-notes><normal-notes>8</normal-notes></time-modification><stem>down</stem><beam number="1">end</beam><notations><tuplet type="stop" number="2"/><technical><fingering placement="below">3</fingering></technical></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><stem>down</stem></note>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><stem>down</stem></note>
  <note><pitch><step>C</step><octave>5</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><stem>down</stem><notations><tuplet type="stop" number="1"/></notations></note>
  <note><rest/><duration>120</duration><voice>1</voice><type>half</type></note>
</measure></part></score-partwise>`;

const TWO_VOICE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes><divisions>48</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">begin</beam><notations><tuplet type="start" placement="above" bracket="yes"/></notations></note>
  <note><pitch><step>A</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">continue</beam></note>
  <note><pitch><step>B</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">end</beam><notations><tuplet type="stop"/></notations></note>
  <note><rest/><duration>144</duration><voice>1</voice><type>half</type><dot/></note>
  <backup><duration>192</duration></backup>
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>48</duration><voice>2</voice><type>quarter</type><stem>down</stem><notations><technical><fingering placement="above">1</fingering></technical></notations></note>
  <note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">begin</beam><notations><tuplet type="start" placement="below" bracket="yes"/><technical><fingering placement="below">2</fingering></technical></notations></note>
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">continue</beam><notations><technical><fingering placement="below">3</fingering></technical></notations></note>
  <note><pitch><step>B</step><octave>3</octave></pitch><duration>16</duration><voice>2</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">end</beam><notations><tuplet type="stop"/><technical><fingering placement="below">4</fingering></technical></notations></note>
  <note><rest/><duration>96</duration><voice>2</voice><type>half</type></note>
</measure></part></score-partwise>`;

const CHORD_FINGERINGS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes><divisions>48</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>C</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><notations><tuplet type="start"/></notations></note>
  <note><pitch><step>A</step><octave>4</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><notations><technical><fingering placement="below">5</fingering></technical></notations></note>
  <note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><notations><technical><fingering placement="below">3</fingering></technical></notations></note>
  <note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><notations><technical><fingering placement="below">1</fingering></technical></notations></note>
  <note><pitch><step>C</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><notations><tuplet type="stop"/></notations></note>
  <note><rest/><duration>96</duration><voice>1</voice><type>half</type></note>
</measure></part></score-partwise>`;

const TAB_TUPLET_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes>
    <divisions>48</divisions>
    <key><fifths>0</fifths></key>
    <time><beats>4</beats><beat-type>4</beat-type></time>
    <clef><sign>TAB</sign><line>5</line></clef>
    <staff-details><staff-lines>6</staff-lines>
      <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
      <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
      <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
      <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
      <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
      <staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
    </staff-details>
  </attributes>
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start" placement="above" bracket="yes"/><technical><string>1</string><fret>0</fret></technical></notations></note>
  <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><technical><string>1</string><fret>1</fret><other-technical>P.M.</other-technical></technical></notations></note>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="stop"/><technical><string>1</string><fret>3</fret></technical></notations></note>
  <note><rest/><duration>144</duration><voice>1</voice><type>half</type><dot/></note>
</measure></part></score-partwise>`;

function controlXml(withOppositeSideFingering: boolean): string {
	const tech = withOppositeSideFingering
		? '<technical><fingering placement="above">2</fingering></technical>'
		: '';
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes><divisions>48</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">begin</beam><notations><tuplet type="start"/></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">continue</beam><notations>${tech}</notations></note>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">end</beam><notations><tuplet type="stop"/></notations></note>
  <note><rest/><duration>144</duration><voice>1</voice><type>half</type><dot/></note>
</measure></part></score-partwise>`;
}

const ARTICULATION_CONTROL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1">
  <attributes><divisions>48</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">begin</beam><notations><tuplet type="start"/><articulations><staccato placement="above"/></articulations></notations></note>
  <note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">continue</beam><notations><articulations><accent placement="above"/></articulations><ornaments><trill-mark/></ornaments></notations></note>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>up</stem><beam number="1">end</beam><notations><tuplet type="stop"/><fermata type="upright"/></notations></note>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">begin</beam><notations><tuplet type="start"/><articulations><staccato placement="below"/></articulations></notations></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">continue</beam><notations><articulations><accent placement="below"/></articulations></notations></note>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><stem>down</stem><beam number="1">end</beam><notations><tuplet type="stop"/><fermata type="inverted"/></notations></note>
  <note><rest/><duration>96</duration><voice>1</voice><type>half</type></note>
</measure></part></score-partwise>`;
