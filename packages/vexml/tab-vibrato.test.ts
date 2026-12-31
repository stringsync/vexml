import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MDOMParser } from '@stringsync/mdom';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';

describe('TAB vibrato spans', () => {
	it('spans across multiple notes, upper chord members, and tied cross-barline notes', async () => {
		const xml = wrapTabScore(`
			<measure number="1">
				${TAB_ATTRS}
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
			</measure>
			<measure number="2">
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1"/></ornaments><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>2</string><fret>8</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
			</measure>
			<measure number="3">
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><tie type="start"/><voice>1</voice><type>whole</type><notations><tied type="start"/><ornaments><wavy-line type="start" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
			</measure>
			<measure number="4">
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><tie type="stop"/><voice>1</voice><type>whole</type><notations><tied type="stop"/><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
			</measure>
		`);
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const wiggles = findWiggles(ops).sort((a, b) => a.x - b.x);
		const frets7 = findFrets(ops, '7').sort((a, b) => a.x - b.x);
		const frets8 = findFrets(ops, '8');
		const frets5 = findFrets(ops, '5').sort((a, b) => a.x - b.x);

		expect(wiggles).toHaveLength(3);
		const m1Wiggle = must(wiggles[0]);
		const m2Wiggle = must(wiggles[1]);
		const m3Wiggle = must(wiggles[2]);

		const m1Note1X = must(frets7[0]).x;
		const m1Note4X = must(frets7[3]).x;
		const m2ChordX = must(frets8[0]).x;
		const m2NextX = must(frets5[0]).x;

		expect(m1Wiggle.x).toBeGreaterThan(m1Note1X);
		expect(m1Wiggle.text.length).toBeGreaterThan(m2Wiggle.text.length * 2);
		expect(m1Note4X).toBeGreaterThan(m1Note1X);

		expect(m2Wiggle.x).toBeGreaterThan(m2ChordX);
		expect(m2Wiggle.x).toBeLessThan(m2NextX);
		expect(m2Wiggle.text.length).toBeGreaterThan(0);

		expect(m3Wiggle.text.length).toBeGreaterThan(m1Wiggle.text.length);
	});

	it('continues a TAB vibrato across a system break to its stop note', async () => {
		const xml = wrapTabScore(`
			<measure number="1">
				${TAB_ATTRS}
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
			</measure>
			<measure number="2">
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
			</measure>
			<measure number="3">
				<print new-system="yes"/>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>5</fret></technical></notations></note>
			</measure>
		`);
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const wiggles = findWiggles(ops).sort((a, b) => a.y - b.y);

		expect(wiggles).toHaveLength(2);
		const first = must(wiggles[0]);
		const second = must(wiggles[1]);
		expect(second.y).toBeGreaterThan(first.y + 40);
		expect(first.text.length).toBeGreaterThan(0);
		expect(second.text.length).toBeGreaterThan(0);
	});

	it('continues a tied TAB vibrato across a system break to the tied measure end', async () => {
		const xml = wrapTabScore(`
			<measure number="1">
				${TAB_ATTRS}
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><tie type="start"/><voice>1</voice><type>whole</type><notations><tied type="start"/><ornaments><wavy-line type="start" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
			</measure>
			<measure number="2">
				<print new-system="yes"/>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><tie type="stop"/><voice>1</voice><type>whole</type><notations><tied type="stop"/><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>3</string><fret>7</fret></technical></notations></note>
			</measure>
		`);
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const wiggles = findWiggles(ops).sort((a, b) => a.y - b.y);

		expect(wiggles).toHaveLength(2);
		const first = must(wiggles[0]);
		const second = must(wiggles[1]);
		expect(second.y).toBeGreaterThan(first.y + 40);
		expect(second.text.length).toBeGreaterThan(5);
	});

	it('keeps tab_vibrato.musicxml unpaired starts spanning to the next note and bar end', async () => {
		const xml = readFileSync(
			resolve(import.meta.dir, '../integration/__data__/tab_vibrato.musicxml'),
			'utf8',
		);
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const wiggles = findWiggles(ops).sort((a, b) => a.x - b.x);
		const fret7 = must(findFrets(ops, '7')[0]);
		const fret5 = must(findFrets(ops, '5')[0]);
		const lastBarline = must(findBarlineXs(ops).at(-1));

		expect(wiggles).toHaveLength(2);
		expect(wiggles[0]?.x).toBeGreaterThan(fret7.x);
		expect(wiggles[0]?.x).toBeLessThan(fret5.x);
		expect(wiggles[1]?.x).toBeGreaterThan(fret5.x);
		expect(wiggles[1]?.x).toBeLessThan(lastBarline);
		expect(wiggles[0]?.y).toBe(wiggles[1]?.y);
	});

	it('reads multi-note wavy-line spans from non-lead chord members', async () => {
		const xml = wrapTabScore(`
			<measure number="1">
				${TAB_ATTRS}
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="start" number="1"/></ornaments><technical><string>2</string><fret>8</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>7</fret></technical></notations></note>
				<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><ornaments><wavy-line type="stop" number="1"/></ornaments><technical><string>2</string><fret>8</fret></technical></notations></note>
			</measure>
		`);
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const wiggles = findWiggles(ops);
		const frets8 = findFrets(ops, '8').sort((a, b) => a.x - b.x);

		expect(wiggles).toHaveLength(1);
		expect(frets8).toHaveLength(2);
		expect(wiggles[0]?.text.length).toBeGreaterThan(20);
	});
});

const WIGGLE = '\uEAB0';

const TAB_ATTRS = `<attributes>
	<divisions>4</divisions>
	<key><fifths>0</fifths></key>
	<time><beats>4</beats><beat-type>4</beat-type></time>
	<clef><sign>TAB</sign><line>5</line></clef>
	<staff-details>
		<staff-lines>6</staff-lines>
		<staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
		<staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
		<staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
		<staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
		<staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
		<staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
	</staff-details>
</attributes>`;

function wrapTabScore(measures: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
	<part id="P1">${measures}</part>
</score-partwise>`;
}

interface TextSpan {
	text: string;
	x: number;
	y: number;
}

function must<T>(value: T | undefined): T {
	if (value === undefined) {
		throw new Error('expected value');
	}
	return value;
}

function findWiggles(ops: readonly PaintOp[]): TextSpan[] {
	const result: TextSpan[] = [];
	for (const op of ops) {
		if (op.call.kind === 'fillText' && op.call.text.includes(WIGGLE)) {
			result.push({ text: op.call.text, x: op.call.x, y: op.call.y });
		}
	}
	return result;
}

function findFrets(ops: readonly PaintOp[], label: string): TextSpan[] {
	const result: TextSpan[] = [];
	for (const op of ops) {
		if (op.call.kind === 'fillText' && op.call.text === label) {
			result.push({ text: op.call.text, x: op.call.x, y: op.call.y });
		}
	}
	return result;
}

function findBarlineXs(ops: readonly PaintOp[]): number[] {
	const xs: number[] = [];
	for (const op of ops) {
		if (
			op.call.kind === 'fillRect' &&
			op.call.w > 0 &&
			op.call.w <= 4 &&
			op.call.h >= 30
		) {
			xs.push(op.call.x);
		}
	}
	return [...new Set(xs)].sort((a, b) => a - b);
}
