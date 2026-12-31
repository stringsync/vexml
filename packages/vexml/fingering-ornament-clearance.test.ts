import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { Element } from 'vexflow/core';
import { FINGERING_FONT_SIZE, TECHNICAL_ROW_GAP } from './constants';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';

describe('Fingering and ornament clearance', () => {
	it('keeps trill, mordent, and turn clear above fingerings, plucks, and staccato', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><fingering>5</fingering></technical><ornaments><trill-mark/></ornaments></notations></note>
				<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><mordent/></ornaments><technical><fingering>3</fingering></technical></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><fingering>3</fingering></technical><ornaments><turn/></ornaments></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><pluck>i</pluck></technical><ornaments><trill-mark/></ornaments></notations></note>
			</measure>
			<measure number="2">
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark/></ornaments><articulations><staccato/></articulations><technical><fingering>2</fingering></technical></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const ornaments = sortByLeft(textBoxesOfKind(ops, 'ornament'));
		const fingerings = sortByLeft(fingeringBoxes(ops));
		expect(ornaments).toHaveLength(5);
		expect(fingerings).toHaveLength(5);

		expect(
			ornaments.map((orn, i) => orn.bottom < (fingerings[i]?.top ?? -Infinity)),
		).toEqual([true, true, true, true, true]);
	});

	it('keeps below-stave ornaments clear of below-stave fingerings and pluck descenders', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark placement="below"/></ornaments><technical><fingering placement="below">1</fingering></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark placement="below"/></ornaments><technical><pluck placement="below">p</pluck></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const ornaments = sortByLeft(textBoxesOfKind(ops, 'ornament'));
		const fingerings = sortByLeft(fingeringBoxes(ops));
		expect(ornaments).toHaveLength(2);
		expect(fingerings).toHaveLength(2);

		expect(
			ornaments.map(
				(orn, i) =>
					orn.top >=
					(fingerings[i]?.bottom ?? Infinity) + TECHNICAL_ROW_GAP - 0.5,
			),
		).toEqual([true, true]);
	});

	it('clears a chord stack of fingerings on both sides of the staff', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><trill-mark/></ornaments><technical><fingering>1</fingering></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><fingering>3</fingering></technical></notations></note>
				<note><chord/><pitch><step>C</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><fingering>5</fingering></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><trill-mark placement="below"/></ornaments><technical><fingering placement="below">1</fingering></technical></notations></note>
				<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><fingering placement="below">3</fingering></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><fingering placement="below">5</fingering></technical></notations></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const ornaments = sortByLeft(textBoxesOfKind(ops, 'ornament'));
		const fingerings = fingeringBoxes(ops);
		expect(ornaments).toHaveLength(2);
		expect(fingerings).toHaveLength(6);

		const aboveOrn = ornaments[0] as Box;
		const aboveStack = fingerings.filter(
			(f) => f.right >= aboveOrn.left - 6 && f.left <= aboveOrn.right + 6,
		);
		expect(aboveStack).toHaveLength(3);
		expect(aboveOrn.bottom).toBeLessThan(unionBoxes(aboveStack).top);

		const belowOrn = ornaments[1] as Box;
		const belowStack = fingerings.filter(
			(f) => f.right >= belowOrn.left - 6 && f.left <= belowOrn.right + 6,
		);
		expect(belowStack).toHaveLength(3);
		expect(belowOrn.top).toBeGreaterThan(unionBoxes(belowStack).bottom);
	});

	it('lifts trill and wavy line together above mid-span fingerings and drops below-stave wavy lines below fingerings', async () => {
		const xml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><trill-mark/><wavy-line type="start" number="1"/></ornaments></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><fingering>3</fingering></technical></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments></notations></note>
			</measure>
			<measure number="2">
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1" placement="below"/></ornaments><technical><fingering placement="below">1</fingering></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><fingering placement="below">2</fingering></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line type="stop" number="1" placement="below"/></ornaments></notations></note>
			</measure>
		`);
		const { stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const wavyLines = sortByLeft(textBoxesOfKind(ops, 'trill-line'));
		const trills = textBoxesOfKind(ops, 'ornament');
		const fingerings = sortByLeft(fingeringBoxes(ops));
		expect(wavyLines).toHaveLength(2);
		expect(trills).toHaveLength(1);
		expect(fingerings).toHaveLength(3);

		const aboveWavy = wavyLines[0] as Box;
		const aboveFin = fingerings[0] as Box;
		const aboveTrill = trills[0] as Box;
		expect(aboveWavy.bottom).toBeLessThan(aboveFin.top);
		expect(
			Math.abs(
				(aboveTrill.top + aboveTrill.bottom) / 2 -
					(aboveWavy.top + aboveWavy.bottom) / 2,
			),
		).toBeLessThan(6);

		const belowWavy = wavyLines[1] as Box;
		const belowFins = fingerings.slice(1);
		expect(belowWavy.top).toBeGreaterThan(unionBoxes(belowFins).bottom);
	});

	it('leaves a note with only a fingering or only an ornament at its control position', async () => {
		const combinedXml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><technical><fingering>2</fingering></technical></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><trill-mark/></ornaments></notations></note>
			</measure>
		`);
		const withPairXml = wrapScore(`
			<measure number="1">
				${ATTRS}
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><fingering>2</fingering></technical><ornaments><trill-mark/></ornaments></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><fingering>2</fingering></technical></notations></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><trill-mark/></ornaments></notations></note>
			</measure>
		`);
		const ctrl = await renderedScore(
			new MDOMParser().parseFromString(combinedXml),
		);
		const pair = await renderedScore(
			new MDOMParser().parseFromString(withPairXml),
		);
		const ctrlOps = ctrl.stage.engravings.at(-1)?.ops ?? [];
		const pairOps = pair.stage.engravings.at(-1)?.ops ?? [];

		const ctrlFin = fingeringBoxes(ctrlOps)[0] as Box;
		const ctrlOrn = textBoxesOfKind(ctrlOps, 'ornament')[0] as Box;
		const pairFins = sortByLeft(fingeringBoxes(pairOps));
		const pairOrns = sortByLeft(textBoxesOfKind(pairOps, 'ornament'));

		expect(pairOrns[0]?.bottom).toBeLessThan(pairFins[0]?.top ?? -Infinity);
		expect(Math.abs((pairFins[1]?.top ?? 0) - ctrlFin.top)).toBeLessThanOrEqual(
			0.5,
		);
		expect(Math.abs((pairOrns[1]?.top ?? 0) - ctrlOrn.top)).toBeLessThanOrEqual(
			0.5,
		);
	});
});

interface Box {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

const ATTRS = `
	<attributes>
		<divisions>4</divisions>
		<key><fifths>0</fifths></key>
		<time><beats>4</beats><beat-type>4</beat-type></time>
		<clef><sign>G</sign><line>2</line></clef>
	</attributes>
`;

function wrapScore(body: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name></part-name></score-part></part-list>
	<part id="P1">${body}</part>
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

function textInkBox(op: PaintOp, defaultSize = 30): Box {
	if (op.call.kind !== 'fillText') {
		throw new Error(`Expected fillText op, got ${op.call.kind}`);
	}
	const el = new Element().setText(op.call.text);
	const size = fontSizePt(String(op.state.props.font ?? ''));
	el.setFontSize(size ?? defaultSize);
	const ink = el.getTextInk(op.call.x, op.call.y);
	if (ink.w > 0 && ink.h > 0) {
		return {
			left: ink.x,
			right: ink.x + ink.w,
			top: ink.y,
			bottom: ink.y + ink.h,
		};
	}
	const metrics = el.getTextMetrics();
	return {
		left: op.call.x,
		right: op.call.x + metrics.width,
		top: op.call.y - metrics.actualBoundingBoxAscent,
		bottom: op.call.y + Math.max(0, metrics.actualBoundingBoxDescent),
	};
}

function textBoxesOfKind(ops: readonly PaintOp[], kind: string): Box[] {
	return ops
		.filter((op) => op.element?.kind === kind && op.call.kind === 'fillText')
		.map((op) => textInkBox(op));
}

function fingeringBoxes(ops: readonly PaintOp[]): Box[] {
	return ops
		.filter(
			(op) =>
				op.call.kind === 'fillText' &&
				op.element?.kind === 'notehead' &&
				/^[0-5pima]$/.test(op.call.text),
		)
		.map((op) => textInkBox(op, FINGERING_FONT_SIZE));
}

function sortByLeft(boxes: readonly Box[]): Box[] {
	return [...boxes].sort((a, b) => a.left - b.left);
}

function unionBoxes(boxes: readonly Box[]): Box {
	return {
		left: Math.min(...boxes.map((r) => r.left)),
		right: Math.max(...boxes.map((r) => r.right)),
		top: Math.min(...boxes.map((r) => r.top)),
		bottom: Math.max(...boxes.map((r) => r.bottom)),
	};
}
