import { beforeEach, describe, expect, it } from 'bun:test';
import type { Chord, Note } from '@stringsync/mdom';
import {
	Accidental,
	ModifierContext,
	type RenderContext,
	Stave,
	StaveNote,
	TickContext,
} from 'vexflow/core';
import { CurveConnectors } from './curve-connectors';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FakePaintProbe } from './fake-paint-probe';
import { ProbeTextCanvas } from './probe-text-canvas';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';
import { StaveOrnament } from './stave-ornament';
import { TrillLine } from './trill-line';
import { WavyLineBuilder } from './wavy-line-builder';

describe('WavyLineBuilder and TrillLine', () => {
	beforeEach(() => {
		new ProbeTextCanvas(new FakePaintProbe()).install();
	});
	it('runs a tied trill line across the tied note to the barline when it finishes the measure', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><tie type="start"/><type>half</type><notations><tied type="start"/><ornaments><trill-mark/><wavy-line type="start"/></ornaments></notations></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><tie type="stop"/><type>half</type><notations><tied type="stop"/><ornaments><wavy-line type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const stave = new Stave(0, 40, 220);
		const first = makeStaveNote(stave, 40, { trill: true });
		const second = makeStaveNote(stave, 130);
		const [line] = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [first, second]),
		);
		expect(line).toBeInstanceOf(TrillLine);
		expect((line as TrillLine).end).toEqual({ kind: 'barline', stave });
	});

	it('runs a tied trill line to the following note when another note follows in the same measure', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><tie type="start"/><type>quarter</type><notations><tied type="start"/><ornaments><trill-mark/><wavy-line type="start"/></ornaments></notations></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><tie type="stop"/><type>quarter</type><notations><tied type="stop"/><ornaments><wavy-line type="stop"/></ornaments></notations></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const stave = new Stave(0, 40, 220);
		const first = makeStaveNote(stave, 30, { trill: true });
		const second = makeStaveNote(stave, 90);
		const third = makeStaveNote(stave, 150, { key: 'f/5' });
		const [line] = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [first, second, third]),
		);
		expect(line).toBeInstanceOf(TrillLine);
		expect((line as TrillLine).end).toEqual({
			kind: 'before-note',
			note: third,
		});
	});

	it('stops an untied cross-barline trill at the preceding barline when stop is beat 1 of the next bar', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><type>whole</type><notations><ornaments><trill-mark/><wavy-line type="start"/></ornaments></notations></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><type>whole</type><notations><ornaments><wavy-line type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const stave1 = new Stave(0, 40, 140);
		const stave2 = new Stave(140, 40, 140);
		const first = makeStaveNote(stave1, 40, { key: 'd/5', trill: true });
		const second = makeStaveNote(stave2, 40, { key: 'c/5' });
		const [line] = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [first, second]),
		);
		expect(line).toBeInstanceOf(TrillLine);
		expect((line as TrillLine).end).toEqual({
			kind: 'barline',
			stave: stave1,
		});
	});

	it('starts after the tr sign and stops before a following accidental without overlapping either', () => {
		const stave = new Stave(0, 40, 220);
		const start = makeStaveNote(stave, 40, { trill: true });
		const stop = makeStaveNote(stave, 140, { key: 'f#/5', accidental: '#' });
		const trill = start
			.getModifiers()
			.find((m): m is StaveOrnament => m instanceof StaveOrnament && m.isTrill);
		const sharp = stop
			.getModifiers()
			.find((m): m is Accidental => m instanceof Accidental);
		if (!trill || !sharp) {
			throw new Error('expected trill and accidental modifiers');
		}
		const line = new TrillLine(start, stop, {
			kind: 'before-note',
			note: stop,
		});
		const { calls } = recordDrawnText(line);
		const drawn = calls[0];
		expect(calls).toHaveLength(1);
		if (!drawn) {
			throw new Error('expected drawn trill line text');
		}
		const trBox = trill.getBoundingBox();
		const sharpLeft = sharp.getInkBounds().getX();
		expect(drawn.x).toBeGreaterThan(trBox.getX() + trBox.getW());
		expect(drawn.x + drawn.text.length * 6).toBeLessThan(sharpLeft);
	});

	it('raises the drawn wavy line and its inkRect by setLift', () => {
		const stave = new Stave(0, 40, 220);
		const start = makeStaveNote(stave, 40, { trill: true });
		const stop = makeStaveNote(stave, 140, { key: 'f/5' });
		const line = new TrillLine(start, stop, {
			kind: 'before-note',
			note: stop,
		});
		const baseRect = line.inkRect();
		const baseCalls = recordDrawnText(line).calls;
		expect(baseRect).not.toBeNull();
		line.setLift(14);
		const liftedRect = line.inkRect();
		const liftedCalls = recordDrawnText(line).calls;
		expect(liftedRect).not.toBeNull();
		if (!baseRect || !liftedRect || !baseCalls[0] || !liftedCalls[0]) {
			throw new Error('expected baseline and lifted trill line geometry');
		}
		expect(liftedRect.y).toBeCloseTo(baseRect.y - 14, 5);
		expect(liftedCalls[0].y).toBeCloseTo(baseCalls[0].y - 14, 5);
	});

	it('lifts both the tr sign and wavy line clear of a spanned grace note', async () => {
		const document =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><ornaments><trill-mark/><wavy-line number="1" type="start"/></ornaments></notations></note>
      <note><grace/><pitch><step>B</step><octave>5</octave></pitch><type>16th</type></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>12</duration><type>half</type><dot/></note>
      <note><grace/><pitch><step>G</step><octave>5</octave></pitch><type>16th</type><beam number="1">begin</beam><beam number="2">begin</beam></note>
      <note><grace/><pitch><step>A</step><octave>5</octave></pitch><type>16th</type><beam number="1">end</beam><beam number="2">end</beam><notations><ornaments><wavy-line number="1" type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const { score, stage } = await renderedScore(document);
		const engraving = stage.engravings.at(-1);
		const ops = engraving?.ops ?? [];
		const originY = engraving?.origin.y ?? 0;
		const trillLineBounds = ops
			.filter(
				(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
					op.element?.kind === 'trill-line' && op.bounds !== null,
			)
			.map((op) => op.bounds);
		const ornamentBounds = ops
			.filter(
				(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
					op.element?.kind === 'ornament' && op.bounds !== null,
			)
			.map((op) => op.bounds);
		expect(trillLineBounds.length).toBeGreaterThan(0);
		expect(ornamentBounds.length).toBeGreaterThan(0);

		const trillBottom =
			Math.max(...trillLineBounds.map((b) => b.bottom)) + originY;
		const ornamentBottom =
			Math.max(...ornamentBounds.map((b) => b.bottom)) + originY;
		const graceNotes = score
			.getParts()[0]
			?.getMeasures()[0]
			?.getVoices()[0]
			?.getNotes()
			.filter((n) => n.isGrace());
		expect(graceNotes?.length).toBe(3);
		const graceTop = Math.min(
			...(graceNotes ?? []).map((n) => n.getInkRect().top),
		);
		expect(trillBottom).toBeLessThan(graceTop);
		expect(ornamentBottom).toBeLessThan(graceTop);
	});

	it('collects mid-trill wavy-line accidental-marks and draws them clear above the wavy line', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="6">
      <attributes><divisions>3</divisions><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><notations><ornaments><trill-mark/><accidental-mark placement="above">sharp</accidental-mark><wavy-line number="1" type="start"/></ornaments></notations></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><notations><ornaments><wavy-line number="1" type="continue"/><accidental-mark placement="above">natural</accidental-mark></ornaments></notations></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><notations><ornaments><wavy-line number="1" type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const stave = new Stave(0, 40, 260);
		const first = makeStaveNote(stave, 40, { key: 'b/4', trill: true });
		const second = makeStaveNote(stave, 120, { key: 'b/4' });
		const third = makeStaveNote(stave, 200, { key: 'b/4' });
		const [line] = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [first, second, third]),
		);
		expect(line).toBeInstanceOf(TrillLine);
		const trillLine = line as TrillLine;
		expect(trillLine.accidentals).toHaveLength(1);
		expect(trillLine.accidentals[0]?.code).toBe('n');
		expect(trillLine.accidentals[0]?.note).toBe(second);

		const { calls } = recordDrawnText(trillLine);
		expect(calls).toHaveLength(2);
		const wavyCall = calls[0];
		const accCall = calls[1];
		if (!wavyCall || !accCall) {
			throw new Error('expected wavy line and accidental draw calls');
		}
		// Accidental baseline sits strictly above the wavy line's top ink.
		expect(accCall.y).toBeLessThan(wavyCall.y - 3);
		expect(trillLine.getTopY()).toBeLessThan(wavyCall.y - 3);
	});

	it('honors placement="below" on standalone wavy-line spanners and lowers them with setDrop', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type><notations><ornaments><wavy-line placement="below" type="start"/></ornaments></notations></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type><notations><ornaments><wavy-line placement="below" type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const stave = new Stave(0, 40, 220);
		const first = makeStaveNote(stave, 40, { key: 'c/5' });
		const second = makeStaveNote(stave, 140, { key: 'c/5' });
		const [line] = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [first, second]),
		);
		expect(line).toBeInstanceOf(TrillLine);
		const trillLine = line as TrillLine;
		expect(trillLine.below).toBe(true);

		const baseRect = trillLine.inkRect();
		const baseCalls = recordDrawnText(trillLine).calls;
		expect(baseRect).not.toBeNull();
		expect(baseCalls).toHaveLength(1);
		if (!baseRect || !baseCalls[0]) {
			throw new Error('expected baseline below wavy-line geometry');
		}
		expect(baseRect.y).toBeGreaterThan(stave.getBottomLineY());

		trillLine.setDrop(16);
		const droppedRect = trillLine.inkRect();
		const droppedCalls = recordDrawnText(trillLine).calls;
		expect(droppedRect).not.toBeNull();
		if (!droppedRect || !droppedCalls[0]) {
			throw new Error('expected dropped below wavy-line geometry');
		}
		expect(droppedRect.y).toBeCloseTo(baseRect.y + 16, 5);
		expect(droppedCalls[0].y).toBeCloseTo(baseCalls[0].y + 16, 5);
		expect(trillLine.getBottomY()).toBeCloseTo(droppedRect.bottom, 5);
	});

	it('draws standalone placement="below" wavy-line below the staff and clear of stems and lyrics', async () => {
		const document =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line placement="below" type="start"/></ornaments></notations><lyric number="1"><text>wavy</text></lyric></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line placement="below" type="stop"/></ornaments></notations><lyric number="1"><text>line</text></lyric></note>
    </measure>
  </part>
</score-partwise>`);
		const { score, stage } = await renderedScore(document);
		const engraving = stage.engravings.at(-1);
		const ops = engraving?.ops ?? [];
		const originY = engraving?.origin.y ?? 0;
		const trillLineBounds = ops
			.filter(
				(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
					op.element?.kind === 'trill-line' && op.bounds !== null,
			)
			.map((op) => op.bounds);
		const lyricBounds = ops
			.filter(
				(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
					op.element?.kind === 'lyric' && op.bounds !== null,
			)
			.map((op) => op.bounds);
		expect(trillLineBounds.length).toBeGreaterThan(0);
		expect(lyricBounds.length).toBeGreaterThan(0);

		const stave = score.getParts()[0]?.getMeasures()[0]?.getStaves()[0];
		if (!stave) {
			throw new Error('expected stave');
		}
		const staveBottom = stave.getRect().bottom;
		const wavyTop = Math.min(...trillLineBounds.map((b) => b.top)) + originY;
		const wavyBottom =
			Math.max(...trillLineBounds.map((b) => b.bottom)) + originY;
		expect(wavyTop).toBeGreaterThan(staveBottom);

		// Does not collide with any lyric ink box.
		const overlappingLyrics = lyricBounds.filter(
			(lyric) =>
				wavyTop < lyric.bottom + originY && wavyBottom > lyric.top + originY,
		);
		expect(overlappingLyrics).toEqual([]);
	});

	it('clears a below-staff wavy-line from tall above-staff ornaments on the next system', async () => {
		const document =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line placement="below" type="start"/></ornaments></notations><lyric number="1"><text>wavy</text></lyric></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line placement="below" type="stop"/></ornaments></notations><lyric number="1"><text>line</text></lyric></note>
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>half</type>
        <notations><ornaments><turn/><accidental-mark placement="above">sharp</accidental-mark><accidental-mark placement="below">three-quarters-flat</accidental-mark></ornaments></notations>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>half</type>
        <notations><ornaments><turn/><accidental-mark placement="above">sharp</accidental-mark><accidental-mark placement="above" bracket="yes">double-sharp</accidental-mark></ornaments></notations>
      </note>
    </measure>
  </part>
</score-partwise>`);
		const { stage } = await renderedScore(document);
		const engraving = stage.engravings.at(-1);
		const ops = engraving?.ops ?? [];
		const originY = engraving?.origin.y ?? 0;
		const trillLineBounds = ops
			.filter(
				(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
					op.element?.kind === 'trill-line' && op.bounds !== null,
			)
			.map((op) => op.bounds);
		const ornamentBounds = ops
			.filter(
				(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
					op.element?.kind === 'ornament' && op.bounds !== null,
			)
			.map((op) => op.bounds);
		expect(trillLineBounds.length).toBeGreaterThan(0);
		expect(ornamentBounds.length).toBeGreaterThan(0);

		const wavyBottom =
			Math.max(...trillLineBounds.map((b) => b.bottom)) + originY;
		const nextOrnamentTop =
			Math.min(...ornamentBounds.map((b) => b.top)) + originY;
		expect(nextOrnamentTop).toBeGreaterThan(wavyBottom + 4);
	});

	it('wraps mid-trill wavy-line accidental-marks in brackets or parentheses when requested', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>3</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><notations><ornaments><trill-mark/><wavy-line number="1" type="start"/></ornaments></notations></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><notations><ornaments><wavy-line number="1" type="continue"/><accidental-mark placement="above" bracket="yes">natural</accidental-mark></ornaments></notations></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><notations><ornaments><wavy-line number="1" type="continue"/><accidental-mark placement="above" parentheses="yes">sharp</accidental-mark></ornaments></notations></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><notations><ornaments><wavy-line number="1" type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const stave = new Stave(0, 40, 320);
		const first = makeStaveNote(stave, 40, { key: 'b/4', trill: true });
		const second = makeStaveNote(stave, 110, { key: 'b/4' });
		const third = makeStaveNote(stave, 180, { key: 'b/4' });
		const fourth = makeStaveNote(stave, 250, { key: 'b/4' });
		const [c0, c1, c2, c3] = chords;
		if (!c0 || !c1 || !c2 || !c3) {
			throw new Error('expected 4 chords');
		}
		const [line] = new WavyLineBuilder(connectors).build(
			chords,
			new Map([
				[c0.lead, first],
				[c1.lead, second],
				[c2.lead, third],
				[c3.lead, fourth],
			]),
		);
		expect(line).toBeInstanceOf(TrillLine);
		const trillLine = line as TrillLine;
		expect(trillLine.accidentals.map((a) => a.text)).toEqual([
			'\uE26C\uE261\uE26D',
			'\uE26A\uE262\uE26B',
		]);
		const { calls } = recordDrawnText(trillLine);
		expect(calls.some((c) => c.text === '\uE26C\uE261\uE26D')).toBe(true);
		expect(calls.some((c) => c.text === '\uE26A\uE262\uE26B')).toBe(true);
	});

	it('continues a 3-system trill line on every system when stop lands after beat 1 of system 3', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/><wavy-line type="start"/></ornaments></notations></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><type>whole</type></note>
    </measure>
    <measure number="3">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><wavy-line type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const stave1 = new Stave(0, 40, 220);
		const stave2 = new Stave(0, 160, 220);
		const stave3 = new Stave(0, 280, 220);
		const n1 = makeStaveNote(stave1, 40, { key: 'c/5' });
		const n2 = makeStaveNote(stave1, 130, { key: 'e/5', trill: true });
		const n3 = makeStaveNote(stave2, 40, { key: 'e/5' });
		const n4 = makeStaveNote(stave3, 40, { key: 'e/5' });
		const n5 = makeStaveNote(stave3, 130, { key: 'c/5' });
		const lines = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [n1, n2, n3, n4, n5]),
		) as TrillLine[];
		expect(lines).toHaveLength(3);
		expect(lines[0]?.continued).toBe(false);
		expect(lines[0]?.end).toEqual({ kind: 'barline', stave: stave1 });
		expect(lines[1]?.continued).toBe(true);
		expect(lines[1]?.end).toEqual({ kind: 'barline', stave: stave2 });
		expect(lines[1]?.inkRect()?.x).toBe(stave2.getNoteStartX());
		expect(lines[2]?.continued).toBe(true);
		expect(lines[2]?.end).toEqual({ kind: 'before-note', note: n5 });
		expect(lines[2]?.inkRect()?.x).toBe(stave3.getNoteStartX());
	});

	it('resumes a 3-system trill on system 2 and stops at system 2 barline when untied stop is beat 1 of system 3', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/><wavy-line type="start"/></ornaments></notations></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><type>whole</type></note>
    </measure>
    <measure number="3">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><wavy-line type="stop"/></ornaments></notations></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const stave1 = new Stave(0, 40, 220);
		const stave2 = new Stave(0, 160, 220);
		const stave3 = new Stave(0, 280, 220);
		const n1 = makeStaveNote(stave1, 40, { key: 'c/5' });
		const n2 = makeStaveNote(stave1, 130, { key: 'e/5', trill: true });
		const n3 = makeStaveNote(stave2, 40, { key: 'e/5' });
		const n4 = makeStaveNote(stave3, 40, { key: 'e/5' });
		const n5 = makeStaveNote(stave3, 130, { key: 'c/5' });
		const lines = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [n1, n2, n3, n4, n5]),
		) as TrillLine[];
		expect(lines).toHaveLength(2);
		expect(lines[0]?.end).toEqual({ kind: 'barline', stave: stave1 });
		expect(lines[1]?.continued).toBe(true);
		expect(lines[1]?.end).toEqual({ kind: 'barline', stave: stave2 });
	});

	it('continues a tied 3-system trill across the tied stop note on system 3 and preserves below placement', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><tie type="start"/><type>whole</type><notations><tied type="start"/><ornaments><wavy-line placement="below" type="start"/></ornaments></notations></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><tie type="stop"/><tie type="start"/><type>whole</type><notations><tied type="stop"/><tied type="start"/></notations></note>
    </measure>
    <measure number="3">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><tie type="stop"/><type>half</type><notations><tied type="stop"/><ornaments><wavy-line placement="below" type="stop"/></ornaments></notations></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const stave1 = new Stave(0, 40, 220);
		const stave2 = new Stave(0, 160, 220);
		const stave3 = new Stave(0, 280, 220);
		const n1 = makeStaveNote(stave1, 40, { key: 'e/5' });
		const n2 = makeStaveNote(stave2, 40, { key: 'e/5' });
		const n3 = makeStaveNote(stave3, 40, { key: 'e/5' });
		const n4 = makeStaveNote(stave3, 130, { key: 'c/5' });
		const lines = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [n1, n2, n3, n4]),
		) as TrillLine[];
		expect(lines).toHaveLength(3);
		expect(lines.every((l) => l.below)).toBe(true);
		expect(lines[2]?.end).toEqual({ kind: 'before-note', note: n4 });
	});

	it('renders a 3-system hairpin and 3-system trill line on every system they span', async () => {
		const document =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <direction placement="below"><direction-type><wedge type="crescendo"/></direction-type></direction>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><trill-mark/><wavy-line type="start"/></ornaments></notations></note>
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
    </measure>
    <measure number="3">
      <print new-system="yes"/>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>
      <direction placement="below"><direction-type><wedge type="stop"/></direction-type></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><notations><ornaments><wavy-line type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const { score, stage } = await renderedScore(document);
		const hairpins = score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'hairpin');
		expect(hairpins).toHaveLength(3);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const trillOps = ops.filter(
			(op) => op.element?.kind === 'trill-line' && op.bounds !== null,
		);
		expect(trillOps).toHaveLength(3);
	});

	it('runs a same-note start/stop trill wavy line from tr to the barline when it ends the measure', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff><notations><ornaments><trill-mark/><wavy-line type="start"/></ornaments><ornaments><wavy-line type="stop"/></ornaments></notations></note>
</measure>
<measure number="2"><note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
</measure>
<measure number="3"><note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
</measure>
</part></score-partwise>`;
		const { chords, connectors } = await buildFixture(xml);
		const stave1 = new Stave(0, 40, 220);
		const stave2 = new Stave(220, 40, 140);
		const stave3 = new Stave(360, 40, 140);
		const n1 = makeStaveNote(stave1, 40, { key: 'e/5', trill: true });
		const n2 = makeStaveNote(stave2, 40, { key: 'c/5' });
		const n3 = makeStaveNote(stave3, 40, { key: 'c/5' });
		const [line] = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [n1, n2, n3]),
		);
		expect(line).toBeInstanceOf(TrillLine);
		const trillLine = line as TrillLine;
		expect(trillLine.end).toEqual({ kind: 'barline', stave: stave1 });

		const trill = n1
			.getModifiers()
			.find((m): m is StaveOrnament => m instanceof StaveOrnament && m.isTrill);
		const { calls } = recordDrawnText(trillLine);
		expect(calls).toHaveLength(1);
		const drawn = calls[0];
		if (!trill || !drawn) {
			throw new Error('expected trill modifier and drawn wavy line');
		}
		const trBox = trill.getBoundingBox();
		expect(drawn.x).toBeGreaterThan(trBox.getX() + trBox.getW());
		expect(drawn.x + drawn.text.length * 6).toBeLessThan(
			stave1.getX() + stave1.getWidth(),
		);

		const document = await new DefaultScoreParser().parse(xml);
		const { score, stage } = await renderedScore(document);
		const engraving = stage.engravings.at(-1);
		const ops = engraving?.ops ?? [];
		const trillOps = ops.filter(
			(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
				op.element?.kind === 'trill-line' && op.bounds !== null,
		);
		const ornamentOps = ops.filter(
			(op): op is typeof op & { bounds: NonNullable<typeof op.bounds> } =>
				op.element?.kind === 'ornament' && op.bounds !== null,
		);
		expect(trillOps).toHaveLength(1);
		expect(ornamentOps.length).toBeGreaterThan(0);
		const m1Stave = score.getParts()[0]?.getMeasures()[0]?.getStaves()[0];
		const trillOp = trillOps[0];
		const ornamentOp = ornamentOps[0];
		if (!m1Stave || !trillOp || !ornamentOp) {
			throw new Error('expected rendered measure 1 stave and trill bounds');
		}
		const originX = engraving?.origin.x ?? 0;
		expect(trillOp.bounds.left + originX).toBeGreaterThan(
			ornamentOp.bounds.left + originX,
		);
		expect(trillOp.bounds.right + originX).toBeLessThanOrEqual(
			m1Stave.getRect().right,
		);
		expect(trillOp.bounds.right + originX).toBeGreaterThan(
			m1Stave.getRect().right - 20,
		);
	});

	it('stops a same-note start/stop trill wavy line before a following note or rest in the same bar', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/><wavy-line type="start"/><wavy-line type="stop"/></ornaments></notations></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>8</duration><type>half</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/><wavy-line type="start"/><wavy-line type="stop"/></ornaments></notations></note>
      <note><rest/><duration>8</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`);
		const stave1 = new Stave(0, 40, 220);
		const stave2 = new Stave(220, 40, 220);
		const n1 = makeStaveNote(stave1, 40, { key: 'e/5', trill: true });
		const n2 = makeStaveNote(stave1, 140, { key: 'f/5' });
		const n3 = makeStaveNote(stave2, 40, { key: 'e/5', trill: true });
		const rest = new StaveNote({ keys: ['b/4'], duration: 'hr' }).setStave(
			stave2,
		);
		new TickContext().addTickable(rest).preFormat().setX(140);

		const lines = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [n1, n2, n3, rest]),
		) as TrillLine[];
		expect(lines).toHaveLength(2);
		expect(lines[0]?.end).toEqual({ kind: 'before-note', note: n2 });
		expect(lines[1]?.end).toEqual({ kind: 'before-note', note: rest });
	});

	it('honors placement="below", accidental-marks, hidden-note suppression, and plain trill-mark control on single notes', async () => {
		const { chords, connectors } =
			await buildFixture(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name/></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><wavy-line placement="below" type="start"/><wavy-line placement="below" type="stop"/></ornaments></notations></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/></ornaments></notations></note>
    </measure>
    <measure number="2">
      <note print-object="no"><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/><wavy-line type="start"/><wavy-line type="stop"/></ornaments></notations></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><wavy-line type="start"/><accidental-mark placement="above">sharp</accidental-mark><wavy-line type="stop"/></ornaments></notations></note>
    </measure>
  </part>
</score-partwise>`);
		const stave1 = new Stave(0, 40, 220);
		const stave2 = new Stave(220, 40, 220);
		const n1 = makeStaveNote(stave1, 40, { key: 'c/5' });
		const n2 = makeStaveNote(stave1, 140, { key: 'd/5', trill: true });
		const n3 = makeStaveNote(stave2, 40, { key: 'e/5', trill: true });
		const n4 = makeStaveNote(stave2, 140, { key: 'f/5' });

		const lines = new WavyLineBuilder(connectors).build(
			chords,
			mapByLead(chords, [n1, n2, n3, n4]),
		) as TrillLine[];
		expect(lines).toHaveLength(2);
		expect(lines[0]?.below).toBe(true);
		expect(lines[0]?.end).toEqual({ kind: 'before-note', note: n2 });
		expect(lines[1]?.below).toBe(false);
		expect(lines[1]?.end).toEqual({ kind: 'barline', stave: stave2 });
		expect(lines[1]?.accidentals).toHaveLength(1);
		expect(lines[1]?.accidentals[0]?.code).toBe('#');
	});
});

interface StaveNoteOptions {
	key?: string;
	trill?: boolean;
	accidental?: string;
}

async function buildFixture(xml: string) {
	const document = await new DefaultScoreParser().parse(xml);
	const reader = new ScoreReader(new DynamicGlyphs());
	const connectors = new CurveConnectors(reader);
	const part = document.score.parts[0];
	if (!part) {
		throw new Error('missing part');
	}
	const chords = part.measures.flatMap((measure) => measure.chords);
	return { chords, connectors };
}

function mapByLead(chords: Chord[], notes: StaveNote[]): Map<Note, StaveNote> {
	const byLead = new Map<Note, StaveNote>();
	for (let i = 0; i < chords.length; i++) {
		const chord = chords[i];
		const note = notes[i];
		if (chord && note) {
			byLead.set(chord.lead, note);
		}
	}
	return byLead;
}

function makeStaveNote(
	stave: Stave,
	x: number,
	opts: StaveNoteOptions = {},
): StaveNote {
	const note = new StaveNote({
		keys: [opts.key ?? 'e/5'],
		duration: 'h',
	}).setStave(stave);
	if (opts.trill) {
		note.addModifier(new StaveOrnament('tr'));
	}
	if (opts.accidental) {
		note.addModifier(new Accidental(opts.accidental));
	}
	const mc = new ModifierContext();
	note.addToModifierContext(mc);
	mc.preFormat();
	new TickContext().addTickable(note).preFormat().setX(x);
	return note;
}

function recordDrawnText(line: TrillLine): {
	calls: Array<{ text: string; x: number; y: number }>;
} {
	const calls: Array<{ text: string; x: number; y: number }> = [];
	const ctx = {
		save() {},
		restore() {},
		setFont() {},
		measureText(text: string) {
			return {
				width: text.length * 6,
				actualBoundingBoxAscent: 3,
				actualBoundingBoxDescent: 3,
				actualBoundingBoxLeft: 0,
				actualBoundingBoxRight: text.length * 6,
			};
		},
		fillText(text: string, x: number, y: number) {
			calls.push({ text, x, y });
		},
	} as unknown as RenderContext;
	line.setContext(ctx).draw();
	return { calls };
}
