import { describe, expect, it } from 'bun:test';
import { DEFAULT_CONFIG, DEFAULT_STANDARD_LAYOUT } from './config';
import { FINGERING_FONT_SIZE, STRING_NUMBER_RADIUS } from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { DetachedViewport } from './detached-viewport';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ElementFactory } from './element-factory';
import { FakePaintProbe } from './fake-paint-probe';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { InertDecoration } from './inert-decoration';
import type { PaintOp } from './paint-op';
import { ScoreEngraver } from './score-engraver';
import { ScoreReader } from './score-reader';
import { SequenceFactory } from './sequence-factory';

describe('grace note fingerings, plucks, and string numbers', () => {
	it('prints scaled fingering, italic pluck, and string number in outward order on a slashed grace', async () => {
		const drawn = await engrave(
			scoreXml(`
				<note>
					<grace slash="yes"/>
					<pitch><step>G</step><octave>4</octave></pitch>
					<voice>1</voice><type>eighth</type><stem>up</stem>
					<notations><technical><fingering>1</fingering><pluck>i</pluck><string>3</string></technical></notations>
				</note>
				<note>
					<pitch><step>A</step><octave>4</octave></pitch>
					<duration>192</duration><voice>1</voice><type>whole</type>
					<notations><technical><fingering>2</fingering></technical></notations>
				</note>
			`),
		);
		const ops = drawn.engraving?.ops ?? [];
		const grace = drawn.geometry.notes.find((n) => n.mnote.isGrace);
		const main = drawn.geometry.notes.find((n) => !n.mnote.isGrace);
		expect(grace).toBeDefined();
		expect(main).toBeDefined();

		const f1 = fillTexts(ops, '1').find(
			(t) => Math.abs(t.x - (grace?.rect.x ?? 0)) < 15,
		);
		const pluck = fillTexts(ops, 'i')[0];
		const str = fillTexts(ops, '3')[0];
		const mainF2 = fillTexts(ops, '2').find(
			(t) => Math.abs(t.x - (main?.rect.x ?? 0)) < 15,
		);

		expect(f1).toBeDefined();
		expect(pluck).toBeDefined();
		expect(str).toBeDefined();
		expect(mainF2).toBeDefined();

		const staff = staveLineRange(ops);
		expect(pluck?.font).toContain('italic');
		expect(f1?.y ?? 0).toBeLessThan(staff.top);
		expect(pluck?.y ?? 0).toBeLessThan(f1?.y ?? 0);
		expect(str?.y ?? 0).toBeLessThan(pluck?.y ?? 0);

		const graceFontPt = Number(f1?.font.match(/([\d.]+)pt/)?.[1]);
		const mainFontPt = Number(mainF2?.font.match(/([\d.]+)pt/)?.[1]);
		expect(graceFontPt).toBeLessThan(FINGERING_FONT_SIZE);
		expect(graceFontPt).toBeLessThan(mainFontPt);

		const smallCircles = ops.filter(
			(op) =>
				op.call.kind === 'stroke' &&
				op.path?.some(
					(seg) =>
						seg.kind === 'arc' && Number(seg.args[2]) < STRING_NUMBER_RADIUS,
				),
		);
		expect(smallCircles.length).toBeGreaterThanOrEqual(1);
	});

	it('prints fingerings on beamed graces, chord graces, explicit below placement, and after-graces', async () => {
		const drawn = await engrave(
			scoreXml(`
				<note>
					<grace/>
					<pitch><step>E</step><octave>5</octave></pitch>
					<voice>1</voice><type>16th</type><stem>up</stem>
					<beam number="1">begin</beam><beam number="2">begin</beam>
					<notations><technical><fingering>3</fingering></technical></notations>
				</note>
				<note>
					<grace/>
					<pitch><step>F</step><octave>5</octave></pitch>
					<voice>1</voice><type>16th</type><stem>up</stem>
					<beam number="1">end</beam><beam number="2">end</beam>
					<notations><technical><fingering>4</fingering></technical></notations>
				</note>
				<note>
					<pitch><step>G</step><octave>5</octave></pitch>
					<duration>48</duration><voice>1</voice><type>quarter</type>
					<notations><technical><fingering>5</fingering></technical></notations>
				</note>
				<note>
					<grace/>
					<pitch><step>G</step><octave>4</octave></pitch>
					<voice>1</voice><type>eighth</type><stem>up</stem>
					<notations><technical><fingering>1</fingering></technical></notations>
				</note>
				<note>
					<grace/>
					<chord/>
					<pitch><step>B</step><octave>4</octave></pitch>
					<voice>1</voice><type>eighth</type><stem>up</stem>
					<notations><technical><fingering>2</fingering></technical></notations>
				</note>
				<note>
					<pitch><step>C</step><octave>5</octave></pitch>
					<duration>48</duration><voice>1</voice><type>quarter</type>
				</note>
				<note>
					<grace slash="yes"/>
					<pitch><step>A</step><octave>4</octave></pitch>
					<voice>1</voice><type>eighth</type><stem>down</stem>
					<notations><technical><fingering placement="below">6</fingering></technical></notations>
				</note>
				<note>
					<pitch><step>B</step><octave>4</octave></pitch>
					<duration>96</duration><voice>1</voice><type>half</type>
				</note>
				<note>
					<grace/>
					<pitch><step>C</step><octave>5</octave></pitch>
					<voice>1</voice><type>eighth</type><stem>up</stem>
					<notations><technical><fingering>7</fingering></technical></notations>
				</note>
			`),
		);
		const ops = drawn.engraving?.ops ?? [];
		const f3 = fillTexts(ops, '3')[0];
		const f4 = fillTexts(ops, '4')[0];
		const f1 = fillTexts(ops, '1').find((t) => t.x > 100);
		const f2 = fillTexts(ops, '2')[0];
		const f6 = fillTexts(ops, '6')[0];
		const f7 = fillTexts(ops, '7')[0];
		const staff = staveLineRange(ops);

		expect(f3).toBeDefined();
		expect(f4).toBeDefined();
		expect(f3?.x ?? 0).toBeLessThan(f4?.x ?? 0);

		expect(f1).toBeDefined();
		expect(f2).toBeDefined();
		expect(f2?.y ?? 0).toBeLessThan(f1?.y ?? 0);

		expect(f6).toBeDefined();
		expect(f6?.y ?? 0).toBeGreaterThan(staff.bottom);

		expect(f7).toBeDefined();
		expect(f7?.x ?? 0).toBeGreaterThan(f6?.x ?? 0);
		expect(f7?.y ?? 0).toBeLessThan(staff.top);
	});

	it('routes unplaced lower-voice grace fingerings and string numbers below on a two-voice staff', async () => {
		const drawn = await engrave(
			scoreXml(`
				<note>
					<grace/>
					<pitch><step>F</step><octave>5</octave></pitch>
					<voice>1</voice><type>eighth</type>
					<notations><technical><fingering>4</fingering></technical></notations>
				</note>
				<note>
					<pitch><step>E</step><octave>5</octave></pitch>
					<duration>192</duration><voice>1</voice><type>whole</type>
				</note>
				<backup><duration>192</duration></backup>
				<note>
					<grace/>
					<pitch><step>F</step><octave>4</octave></pitch>
					<voice>2</voice><type>eighth</type>
					<notations><technical><fingering>2</fingering><string>3</string></technical></notations>
				</note>
				<note>
					<pitch><step>G</step><octave>4</octave></pitch>
					<duration>192</duration><voice>2</voice><type>whole</type>
				</note>
			`),
		);
		const ops = drawn.engraving?.ops ?? [];
		const staff = staveLineRange(ops);
		const upper4 = fillTexts(ops, '4')[0];
		const lower2 = fillTexts(ops, '2')[0];
		const lowerStr3 = fillTexts(ops, '3')[0];

		expect(upper4).toBeDefined();
		expect(lower2).toBeDefined();
		expect(lowerStr3).toBeDefined();

		expect(upper4?.y ?? 0).toBeLessThan(staff.top);
		expect(lower2?.y ?? 0).toBeGreaterThan(staff.bottom);
		expect(lowerStr3?.y ?? 0).toBeGreaterThan(lower2?.y ?? 0);
	});

	it('lifts grace fingerings clear of a grace-to-main slur on the same side', async () => {
		const withoutSlur = await engrave(
			scoreXml(`
				<note>
					<grace/>
					<pitch><step>E</step><octave>5</octave></pitch>
					<voice>1</voice><type>eighth</type><stem>down</stem>
					<notations><technical><fingering>1</fingering></technical></notations>
				</note>
				<note>
					<pitch><step>F</step><octave>5</octave></pitch>
					<duration>192</duration><voice>1</voice><type>whole</type>
				</note>
			`),
		);
		const withSlur = await engrave(
			scoreXml(`
				<note>
					<grace/>
					<pitch><step>E</step><octave>5</octave></pitch>
					<voice>1</voice><type>eighth</type><stem>down</stem>
					<notations>
						<slur type="start" number="1" orientation="over"/>
						<technical><fingering>1</fingering></technical>
					</notations>
				</note>
				<note>
					<pitch><step>F</step><octave>5</octave></pitch>
					<duration>192</duration><voice>1</voice><type>whole</type>
					<notations><slur type="stop" number="1"/></notations>
				</note>
			`),
		);
		const plain1 = fillTexts(withoutSlur.engraving?.ops ?? [], '1').find(
			(t) => t.x > 60,
		);
		const slurred1 = fillTexts(withSlur.engraving?.ops ?? [], '1').find(
			(t) => t.x > 60,
		);
		expect(plain1).toBeDefined();
		expect(slurred1).toBeDefined();
		expect(slurred1?.y ?? Infinity).toBeLessThanOrEqual(plain1?.y ?? 0);
	});

	it('controls: keeps unmarked graces unchanged and prints TAB graces as frets only', async () => {
		const drawn = await engrave(
			scoreXml(
				`
					<note>
						<grace slash="yes"/>
						<pitch><step>G</step><octave>4</octave></pitch>
						<voice>1</voice><type>eighth</type><stem>up</stem>
					</note>
					<note>
						<pitch><step>A</step><octave>4</octave></pitch>
						<duration>192</duration><voice>1</voice><type>whole</type>
					</note>
				`,
				`<part id="P2">
					<measure number="1">
						<attributes>
							<divisions>48</divisions>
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
						</attributes>
						<note>
							<grace slash="yes"/>
							<pitch><step>G</step><octave>3</octave></pitch>
							<voice>1</voice><type>eighth</type>
							<notations><technical><string>3</string><fret>0</fret><fingering>9</fingering></technical></notations>
						</note>
						<note>
							<pitch><step>A</step><octave>3</octave></pitch>
							<duration>192</duration><voice>1</voice><type>whole</type>
							<notations><technical><string>3</string><fret>2</fret></technical></notations>
						</note>
					</measure>
				</part>`,
			),
		);
		const ops = drawn.engraving?.ops ?? [];
		expect(fillTexts(ops, '9')).toHaveLength(0);
		expect(fillTexts(ops, '0').length).toBeGreaterThanOrEqual(1);
		expect(fillTexts(ops, '2').length).toBeGreaterThanOrEqual(1);
	});
});

async function engrave(xml: string) {
	const config = {
		...DEFAULT_CONFIG,
		layout: { ...DEFAULT_STANDARD_LAYOUT },
	};
	const reader = new ScoreReader(new DynamicGlyphs());
	const gaps = new Gaps([], new GapInserter(reader));
	const engraver = ScoreEngraver.create(
		config,
		reader,
		gaps,
		new ElementFactory(),
		new SequenceFactory(reader, gaps),
	);
	const document = await new DefaultScoreParser().parse(xml);
	return engraver.engrave(
		document,
		new FakePaintProbe(),
		new DetachedViewport(),
		{ color: new InertDecoration(), halo: new InertDecoration() },
	).drawn;
}

function fillTexts(ops: readonly PaintOp[], text?: string) {
	return ops
		.filter(
			(
				op,
			): op is PaintOp & {
				call: { kind: 'fillText'; text: string; x: number; y: number };
			} =>
				op.call.kind === 'fillText' &&
				(text === undefined || op.call.text === text),
		)
		.map((op) => ({
			text: op.call.text,
			x: op.call.x,
			y: op.call.y,
			font: String(op.state.props.font ?? ''),
		}));
}

function staveLineRange(ops: readonly PaintOp[]): {
	top: number;
	bottom: number;
} {
	const ys: number[] = [];
	for (const op of ops) {
		if (op.call.kind === 'fillRect' && op.call.w > 100 && op.call.h <= 2) {
			ys.push(op.call.y);
		}
	}
	return { top: Math.min(...ys), bottom: Math.max(...ys) };
}

function scoreXml(body: string, extraPart = ''): string {
	const partListExtra = extraPart
		? '<score-part id="P2"><part-name>TAB</part-name></score-part>'
		: '';
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name></part-name></score-part>
    ${partListExtra}
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>48</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${body}
    </measure>
  </part>
  ${extraPart}
</score-partwise>`;
}
