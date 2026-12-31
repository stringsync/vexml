import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { Element } from 'vexflow/core';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';

describe('String number clearance on notation staves', () => {
	it('keeps trill, wavy line, and pre-bend arrow clear of a single circled string number', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark/></ornaments><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1"/></ornaments><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>3</string><fret>5</fret></technical></notations></note>
			</measure>
			<measure number="2">
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><string>3</string><fret>7</fret><bend><bend-alter>2</bend-alter><pre-bend/></bend></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const rings = stringRingBoxes(ops);
		const trillBoxes = textBoxesOfKind(ops, 'ornament');
		const wavyBoxes = textBoxesOfKind(ops, 'trill-line');

		expect(rings).toHaveLength(6);
		expect(trillBoxes.length).toBeGreaterThan(0);
		expect(wavyBoxes.length).toBeGreaterThan(0);

		const trillBox = unionBoxes(trillBoxes);
		const wavyBox = unionBoxes(wavyBoxes);

		const beat1Rings = rings.filter(
			(r) => r.right >= trillBox.left - 4 && r.left <= trillBox.right + 4,
		);
		expect(beat1Rings).toHaveLength(1);
		expect(trillBox.bottom).toBeLessThan(unionBoxes(beat1Rings).top);

		const wavyRings = rings.filter(
			(r) => r.right >= wavyBox.left && r.left <= wavyBox.right,
		);
		expect(wavyRings.length).toBeGreaterThanOrEqual(2);
		expect(wavyBox.bottom).toBeLessThan(unionBoxes(wavyRings).top);

		const sortedRings = [...rings].sort((a, b) => a.left - b.left);
		const preBendRing = sortedRings[4] as Box;
		const preBendX = (preBendRing.left + preBendRing.right) / 2;
		const bendBoxes = findPreBendBoxes(ops, preBendX, preBendRing.bottom + 40);
		expect(bendBoxes.length).toBeGreaterThanOrEqual(2);
		expect(unionBoxes(bendBoxes).bottom).toBeLessThan(preBendRing.top);
	});

	it('clears a chord stack of circled string numbers for trill, trill+wavy-line, and pre-bend', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark/><wavy-line type="start" number="1"/></ornaments><technical><string>4</string><fret>10</fret></technical></notations></note>
				<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>9</fret></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>2</string><fret>8</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>4</string><fret>10</fret></technical></notations></note>
				<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>9</fret></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>2</string><fret>8</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>4</string><fret>10</fret></technical></notations></note>
			</measure>
			<measure number="2">
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><string>4</string><fret>12</fret><bend><bend-alter>2</bend-alter><pre-bend/></bend></technical></notations></note>
				<note><chord/><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><string>3</string><fret>10</fret></technical></notations></note>
				<note><chord/><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><string>2</string><fret>10</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const rings = stringRingBoxes(ops);
		const trillBox = unionBoxes(textBoxesOfKind(ops, 'ornament'));
		const wavyBox = unionBoxes(textBoxesOfKind(ops, 'trill-line'));

		const beat1Rings = rings.filter(
			(r) => r.right >= trillBox.left - 6 && r.left <= trillBox.right + 6,
		);
		expect(beat1Rings).toHaveLength(3);
		expect(trillBox.bottom).toBeLessThan(unionBoxes(beat1Rings).top);

		const wavyRings = rings.filter(
			(r) => r.right >= wavyBox.left && r.left <= wavyBox.right,
		);
		expect(wavyRings.length).toBeGreaterThanOrEqual(3);
		expect(wavyBox.bottom).toBeLessThan(unionBoxes(wavyRings).top);

		const maxRingX = Math.max(...rings.map((r) => (r.left + r.right) / 2));
		const preBendStack = rings.filter(
			(r) => Math.abs((r.left + r.right) / 2 - maxRingX) < 4,
		);
		expect(preBendStack).toHaveLength(3);
		const preBendStackBox = unionBoxes(preBendStack);
		const bendBoxes = findPreBendBoxes(
			ops,
			maxRingX,
			preBendStackBox.bottom + 40,
		);
		expect(bendBoxes.length).toBeGreaterThanOrEqual(2);
		expect(unionBoxes(bendBoxes).bottom).toBeLessThan(preBendStackBox.top);
	});

	it('clears below-stave circled string numbers for below-stave trill and wavy line', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark placement="below"/></ornaments><technical><string placement="below">3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1" placement="below"/></ornaments><technical><string placement="below">3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string placement="below">3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="stop" number="1" placement="below"/></ornaments><technical><string placement="below">3</string><fret>5</fret></technical></notations></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const rings = stringRingBoxes(ops);
		const trillBox = unionBoxes(textBoxesOfKind(ops, 'ornament'));
		const wavyBox = unionBoxes(textBoxesOfKind(ops, 'trill-line'));

		const beat1Rings = rings.filter(
			(r) => r.right >= trillBox.left - 4 && r.left <= trillBox.right + 4,
		);
		expect(beat1Rings).toHaveLength(1);
		expect(trillBox.top).toBeGreaterThan(unionBoxes(beat1Rings).bottom);

		const wavyRings = rings.filter(
			(r) => r.right >= wavyBox.left && r.left <= wavyBox.right,
		);
		expect(wavyRings.length).toBeGreaterThanOrEqual(2);
		expect(wavyBox.top).toBeGreaterThan(unionBoxes(wavyRings).bottom);
	});

	it('keeps stacking order string number < trill < fermata < bowing', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><notations><fermata type="upright"/><ornaments><trill-mark/></ornaments><technical><string>3</string><up-bow/></technical></notations></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const stringBox = unionBoxes(stringRingBoxes(ops));
		const trillBox = unionBoxes(textBoxesOfKind(ops, 'ornament'));
		const fermataOp = ops.find(
			(o) => o.call.kind === 'fillText' && o.call.text === GLYPHS.fermataAbove,
		);
		const upBowOp = ops.find(
			(o) => o.call.kind === 'fillText' && o.call.text === GLYPHS.upBow,
		);
		expect(fermataOp).toBeDefined();
		expect(upBowOp).toBeDefined();
		if (!fermataOp || !upBowOp) {
			throw new Error('expected fermata and up-bow ops');
		}
		const fermataBox = textInkBox(fermataOp);
		const bowingBox = textInkBox(upBowOp);

		expect(trillBox.bottom).toBeLessThan(stringBox.top);
		expect(fermataBox.bottom).toBeLessThan(trillBox.top);
		expect(bowingBox.bottom).toBeLessThan(fermataBox.top);
	});

	it('lifts trill and wavy line together when a mid-span chord has a taller string-number stack', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark/><wavy-line type="start" number="1"/></ornaments><technical><string>3</string></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>4</string></technical></notations></note>
				<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>2</string></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>3</string></technical></notations></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const rings = stringRingBoxes(ops);
		const trillBox = unionBoxes(textBoxesOfKind(ops, 'ornament'));
		const wavyBox = unionBoxes(textBoxesOfKind(ops, 'trill-line'));
		const highestRingTop = Math.min(...rings.map((r) => r.top));

		expect(wavyBox.bottom).toBeLessThan(highestRingTop);
		expect(trillBox.bottom).toBeLessThan(highestRingTop + 6);
	});

	it('leaves notes without string numbers unchanged as control', async () => {
		const withStrings = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark/></ornaments><technical><string>3</string></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1"/></ornaments><technical><string>3</string></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>3</string></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><bend><bend-alter>2</bend-alter><pre-bend/></bend></technical></notations></note>
			</measure>
		`);
		const withoutStrings = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark/></ornaments></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1"/></ornaments></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><bend><bend-alter>2</bend-alter><pre-bend/></bend></technical></notations></note>
			</measure>
		`);

		const a = await renderedScore(
			new MDOMParser().parseFromString(withStrings),
		);
		const b = await renderedScore(
			new MDOMParser().parseFromString(withoutStrings),
		);
		const opsA = a.stage.engravings.at(-1)?.ops ?? [];
		const opsB = b.stage.engravings.at(-1)?.ops ?? [];

		const trillA = unionBoxes(textBoxesOfKind(opsA, 'ornament'));
		const trillB = unionBoxes(textBoxesOfKind(opsB, 'ornament'));
		const wavyA = unionBoxes(textBoxesOfKind(opsA, 'trill-line'));
		const wavyB = unionBoxes(textBoxesOfKind(opsB, 'trill-line'));

		expect(trillA.bottom).toBeLessThan(trillB.bottom - 5);
		expect(wavyA.bottom).toBeLessThan(wavyB.bottom - 5);
	});
});

const ATTRS =
	'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>';

const GLYPHS = {
	fermataAbove: '\uE4C0',
	upBow: '\uE612',
};

type Box = { left: number; right: number; top: number; bottom: number };

function wrapScore(measures: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
  <part id="P1">${measures}</part>
</score-partwise>`;
}

function fontSizePt(font: string): number | null {
	const pt = /(\d+(?:\.\d+)?)pt/.exec(font);
	if (pt?.[1]) {
		return Number(pt[1]);
	}
	const px = /(\d+(?:\.\d+)?)px/.exec(font);
	if (px?.[1]) {
		return Number(px[1]) * 0.75;
	}
	return null;
}

function textInkBox(op: PaintOp): Box {
	if (op.call.kind !== 'fillText' && op.call.kind !== 'strokeText') {
		throw new Error('expected text op');
	}
	const el = new Element().setText(op.call.text);
	const size = fontSizePt(String(op.state.props.font ?? ''));
	if (size !== null) {
		el.setFontSize(size);
	}
	const ink = el.getTextInk(op.call.x, op.call.y);
	if (ink.h > 0 && ink.w > 0) {
		return {
			left: ink.x,
			right: ink.x + ink.w,
			top: ink.y,
			bottom: ink.y + ink.h,
		};
	}
	const height = size ?? 12;
	return {
		left: op.call.x,
		right: op.call.x + op.call.text.length * height * 0.6,
		top: op.call.y - height,
		bottom: op.call.y,
	};
}

function pathInkBox(op: PaintOp): Box | null {
	if (!op.path || op.path.length === 0) {
		return null;
	}
	let left = Infinity;
	let right = -Infinity;
	let top = Infinity;
	let bottom = -Infinity;
	for (const seg of op.path) {
		if (seg.kind === 'arc') {
			const [cx, cy, r] = seg.args as [number, number, number];
			left = Math.min(left, cx - r);
			right = Math.max(right, cx + r);
			top = Math.min(top, cy - r);
			bottom = Math.max(bottom, cy + r);
		} else if (seg.kind === 'moveTo' || seg.kind === 'lineTo') {
			const [x, y] = seg.args as [number, number];
			left = Math.min(left, x);
			right = Math.max(right, x);
			top = Math.min(top, y);
			bottom = Math.max(bottom, y);
		}
	}
	if (!Number.isFinite(left)) {
		return null;
	}
	return { left, right, top, bottom };
}

function unionBoxes(boxes: readonly Box[]): Box {
	return {
		left: Math.min(...boxes.map((r) => r.left)),
		right: Math.max(...boxes.map((r) => r.right)),
		top: Math.min(...boxes.map((r) => r.top)),
		bottom: Math.max(...boxes.map((r) => r.bottom)),
	};
}

function stringRingBoxes(ops: readonly PaintOp[]): Box[] {
	const boxes: Box[] = [];
	for (const op of ops) {
		if (op.element?.kind === 'string-number' && op.call.kind === 'stroke') {
			const box = pathInkBox(op);
			if (box) {
				boxes.push(box);
			}
		}
	}
	return boxes;
}

function textBoxesOfKind(ops: readonly PaintOp[], kind: string): Box[] {
	return ops
		.filter((op) => op.element?.kind === kind && op.call.kind === 'fillText')
		.map(textInkBox);
}

function findPreBendBoxes(
	ops: readonly PaintOp[],
	targetX: number,
	maxBottomY: number,
): Box[] {
	const boxes: Box[] = [];
	for (const op of ops) {
		if (op.call.kind === 'fillText' && op.call.text === '1') {
			if (Math.abs(op.call.x - targetX) < 16) {
				boxes.push(textInkBox(op));
			}
			continue;
		}
		if (
			(op.call.kind === 'stroke' || op.call.kind === 'fill') &&
			op.element?.kind !== 'string-number'
		) {
			const box = pathInkBox(op);
			if (
				box &&
				box.left <= targetX + 10 &&
				box.right >= targetX - 10 &&
				box.right - box.left <= 10 &&
				box.bottom - box.top >= 3 &&
				box.bottom <= maxBottomY
			) {
				boxes.push(box);
			}
		}
	}
	return boxes;
}
