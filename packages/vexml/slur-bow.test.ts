import { describe, expect, it } from 'bun:test';
import {
	Articulation,
	CanvasContext,
	Curve,
	Formatter,
	GraceNote,
	Modifier,
	Stave,
	StaveNote,
	Voice,
} from 'vexflow/core';
import { SLUR_NESTED_END_GAP, SLUR_TIE_GAP } from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { FakePaintProbe } from './fake-paint-probe';
import { PaintContext } from './paint-context';
import { PaintList } from './paint-list';
import { ProbeTextCanvas } from './probe-text-canvas';
import { renderedScore } from './render-harness';
import { SlurBow } from './slur-bow';
import { SlurObstacles } from './slur-obstacles';

describe('SlurBow tieLift', () => {
	it('lifts a tied end whose tie bows on the slur side, the notehead side of a stem-up note', () => {
		const from = note(1);
		const to = note(1);
		const bow = bowOf({ from, to, bulgeUp: false, tiedFrom: true });
		expect(bow.tieLift(from)).toBe(SLUR_TIE_GAP);
	});

	it('leaves an end with no tie alone', () => {
		const from = note(1);
		const to = note(1);
		const bow = bowOf({ from, to, bulgeUp: false, tiedFrom: true });
		expect(bow.tieLift(to)).toBe(0);
	});

	it('leaves a tied end alone when the slur bows on the other side of the tie', () => {
		const from = note(1);
		const to = note(1);
		const bow = bowOf({ from, to, bulgeUp: true, tiedFrom: true });
		expect(bow.tieLift(from)).toBe(0);
	});
});

describe('SlurBow markLift', () => {
	const drawnWithDot = (stemDirection: number, y: number, above: boolean) => {
		const ctx = new CanvasContext(
			new PaintContext(
				new PaintList(),
				new FakePaintProbe(),
				null,
			) as unknown as CanvasRenderingContext2D,
		);
		const stave = new Stave(0, y, 200).setContext(ctx);
		const dot = new Articulation('a.').setPosition(
			above ? Modifier.Position.ABOVE : Modifier.Position.BELOW,
		);
		const drawn = note(stemDirection).addModifier(dot);
		const voice = new Voice({ numBeats: 1, beatValue: 4 }).addTickables([
			drawn,
		]);
		new Formatter().joinVoices([voice]).format([voice], 100);
		voice.draw(ctx, stave);
		return { drawn, box: dot.getBoundingBox() };
	};

	it.each([
		['above', true],
		['below', false],
	])(
		'starts and stops a cross-staff slur outside dots %s its end notes',
		(_, bulgeUp) => {
			new ProbeTextCanvas(new FakePaintProbe()).install();
			const from = drawnWithDot(1, 100, bulgeUp);
			const to = drawnWithDot(-1, 0, bulgeUp);
			const bow = bowOf({
				from: from.drawn,
				to: to.drawn,
				bulgeUp,
				crossStave: true,
			});
			const air = [from, to].map(({ drawn, box }) => {
				const end = bow.endpointY(drawn) + bow.dir * bow.baseYShift;
				const edge = bulgeUp ? box.getY() : box.getY() + box.getH();
				return bow.dir * (end - edge);
			});
			expect(Math.min(...air)).toBeGreaterThan(0);
		},
	);
});

describe('SlurBow nestedLift', () => {
	it('returns each end lift for its matching note and zero otherwise', () => {
		const from = note(-1);
		const to = note(-1);
		const other = note(-1);
		const bow = bowOf({
			from,
			to,
			bulgeUp: true,
			nestedLiftFrom: SLUR_NESTED_END_GAP,
		});
		expect(bow.nestedLift(from)).toBe(SLUR_NESTED_END_GAP);
		expect(bow.nestedLift(to)).toBe(0);
		expect(bow.nestedLift(other)).toBe(0);
	});
});

describe('SlurBow atStemTip', () => {
	it('is true when the stem points toward the bulge and tips are level', () => {
		const from = note(1);
		const to = note(1);
		const bow = bowOf({ from, to, bulgeUp: true });
		expect(bow.atStemTip(from)).toBe(true);
		expect(bow.atStemTip(to)).toBe(true);
	});

	it('is false when the slur bows on the notehead side', () => {
		const from = note(1);
		const to = note(1);
		const bow = bowOf({ from, to, bulgeUp: false });
		expect(bow.atStemTip(from)).toBe(false);
	});

	it('is false on a stemless note', () => {
		const from = new StaveNote({ keys: ['a/4'], duration: 'w' });
		const to = new StaveNote({ keys: ['a/4'], duration: 'w' });
		const bow = bowOf({ from, to, bulgeUp: true });
		expect(bow.atStemTip(from)).toBe(false);
	});

	it('anchors a wrapped slur at the stem tip even when start and stop stem heights differ', () => {
		const stave1 = new Stave(0, 0, 200);
		const stave2 = new Stave(0, 120, 200);
		const from = new StaveNote({
			keys: ['d/4', 'f/4', 'a/4'],
			duration: 'h',
			stemDirection: 1,
		}).setStave(stave1);
		const to = new StaveNote({
			keys: ['a/3'],
			duration: 'q',
			stemDirection: 1,
		}).setStave(stave2);
		const bow = bowOf({ from, to, bulgeUp: true, wraps: true });
		expect(bow.atStemTip(from)).toBe(true);
		expect(bow.atStemTip(to)).toBe(true);
	});
});

describe('SlurBow stemless anchoring', () => {
	const stave = new Stave(0, 0, 200);
	const stemless = (keys: string[], duration = 'q'): StaveNote => {
		const n = new StaveNote({ keys, duration, clef: 'bass' }).setStave(stave);
		n.glyphProps = { ...n.glyphProps, stem: false, codeFlagUp: undefined };
		return n;
	};

	it('anchors stemless single notes at the notehead rather than the phantom stem tip', () => {
		const from = stemless(['c/4']);
		const to = stemless(['f/4']);
		const above = bowOf({ from, to, bulgeUp: true });
		const below = bowOf({ from, to, bulgeUp: false });
		const wrapped = bowOf({ from, to, bulgeUp: true, wraps: true });

		expect(
			[above, below, wrapped].map((bow) => ({
				towardFrom: bow.towardBulge(from),
				towardTo: bow.towardBulge(to),
				metricFrom: bow.metric(from),
				metricTo: bow.metric(to),
			})),
		).toEqual([
			{
				towardFrom: false,
				towardTo: false,
				metricFrom: Curve.Position.NEAR_HEAD,
				metricTo: Curve.Position.NEAR_HEAD,
			},
			{
				towardFrom: false,
				towardTo: false,
				metricFrom: Curve.Position.NEAR_HEAD,
				metricTo: Curve.Position.NEAR_HEAD,
			},
			{
				towardFrom: false,
				towardTo: false,
				metricFrom: Curve.Position.NEAR_HEAD,
				metricTo: Curve.Position.NEAR_HEAD,
			},
		]);
		expect(above.noteEndY(from)).toBe(from.getNoteHeadBounds().yTop);
		expect(above.noteEndY(to)).toBe(to.getNoteHeadBounds().yTop);
		expect(below.noteEndY(from)).toBe(from.getNoteHeadBounds().yBottom);
		expect(below.noteEndY(to)).toBe(to.getNoteHeadBounds().yBottom);
	});

	it('anchors stemless chords at the bulge-side outer notehead', () => {
		const from = stemless(['c/3', 'g/3']);
		const to = stemless(['d/3', 'a/3']);
		const above = bowOf({ from, to, bulgeUp: true });
		const below = bowOf({ from, to, bulgeUp: false });

		expect(above.noteEndY(from)).toBe(from.getNoteHeadBounds().yTop);
		expect(above.noteEndY(to)).toBe(to.getNoteHeadBounds().yTop);
		expect(below.noteEndY(from)).toBe(from.getNoteHeadBounds().yBottom);
		expect(below.noteEndY(to)).toBe(to.getNoteHeadBounds().yBottom);
	});

	it('anchors <stem>none</stem> slurs to noteheads above and below while keeping stemmed up-stem slurs at stem tips', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem><notations><slur number="1" type="start" placement="above"/></notations></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem><notations><slur number="1" type="stop"/></notations></note>
<note><pitch><step>D</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem><notations><slur number="1" type="start" placement="below"/></notations></note>
<note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem><notations><slur number="1" type="stop"/></notations></note>
</measure>
<measure number="2">
<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem><notations><slur number="1" type="start" placement="above"/></notations></note>
<note><chord/><pitch><step>G</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem></note>
<note><pitch><step>D</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem><notations><slur number="1" type="stop"/></notations></note>
<note><chord/><pitch><step>A</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>none</stem></note>
<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>up</stem><notations><slur number="1" type="start" placement="above"/></notations></note>
<note><pitch><step>D</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><stem>up</stem><notations><slur number="1" type="stop"/></notations></note>
</measure>
</part></score-partwise>`;

		const doc = await new DefaultScoreParser().parse(xml);
		const { score } = await renderedScore(doc, { width: 900 });
		const slurs = score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'slur')
			.sort((a, b) => a.rect.x - b.rect.x);
		expect(slurs).toHaveLength(4);

		const notes = score
			.getElements()
			.notes()
			.sort((a, b) => a.rect.x - b.rect.x);
		const curveOf = (i: number) => {
			const curve = slurs[i]?.getCurve();
			if (!curve) {
				throw new Error(`missing curve ${i}`);
			}
			return curve;
		};
		const noteOf = (i: number) => {
			const n = notes[i];
			if (!n) {
				throw new Error(`missing note ${i}`);
			}
			return n;
		};

		const stemlessAbove = curveOf(0);
		const c4 = noteOf(0).rect;
		const f4 = noteOf(1).rect;
		expect(c4.y - stemlessAbove.p0.y).toBeGreaterThan(0);
		expect(c4.y - stemlessAbove.p0.y).toBeLessThan(15);
		expect(f4.y - stemlessAbove.p1.y).toBeGreaterThan(0);
		expect(f4.y - stemlessAbove.p1.y).toBeLessThan(15);

		const stemlessBelow = curveOf(1);
		const d3 = noteOf(2).rect;
		const e3 = noteOf(3).rect;
		expect(stemlessBelow.p0.y - (d3.y + d3.h)).toBeGreaterThan(0);
		expect(stemlessBelow.p0.y - (d3.y + d3.h)).toBeLessThan(15);
		expect(stemlessBelow.p1.y - (e3.y + e3.h)).toBeGreaterThan(0);
		expect(stemlessBelow.p1.y - (e3.y + e3.h)).toBeLessThan(15);

		const stemlessChordAbove = curveOf(2);
		const chord1Top = Math.min(noteOf(4).rect.y, noteOf(5).rect.y);
		const chord2Top = Math.min(noteOf(6).rect.y, noteOf(7).rect.y);
		expect(chord1Top - stemlessChordAbove.p0.y).toBeGreaterThan(0);
		expect(chord1Top - stemlessChordAbove.p0.y).toBeLessThan(15);
		expect(chord2Top - stemlessChordAbove.p1.y).toBeGreaterThan(0);
		expect(chord2Top - stemlessChordAbove.p1.y).toBeLessThan(15);

		const stemmedControl = curveOf(3);
		const up1 = noteOf(8).rect;
		const up2 = noteOf(9).rect;
		expect(up1.y - stemmedControl.p0.y).toBeGreaterThan(25);
		expect(up2.y - stemmedControl.p1.y).toBeGreaterThan(25);
	});
});

describe('SlurBow hasTenuto', () => {
	it('is true when a tenuto sits on the bulge side and false for other marks or the opposite side', () => {
		const withTenuto = note(1);
		withTenuto.addModifier(
			new Articulation('a-').setPosition(Modifier.Position.ABOVE),
		);
		const withStaccato = note(1);
		withStaccato.addModifier(
			new Articulation('a.').setPosition(Modifier.Position.ABOVE),
		);
		const bowUp = bowOf({ from: withTenuto, to: withStaccato, bulgeUp: true });
		expect(bowUp.hasTenuto(withTenuto)).toBe(true);
		expect(bowUp.hasTenuto(withStaccato)).toBe(false);

		const bowDown = bowOf({
			from: withTenuto,
			to: withStaccato,
			bulgeUp: false,
		});
		expect(bowDown.hasTenuto(withTenuto)).toBe(false);
	});
});

describe('SlurBow grace anchorY', () => {
	const stave = new Stave(0, 0, 200);
	const onStave = <T extends StaveNote>(n: T): T => n.setStave(stave);

	it('anchors a single-voice below grace slur notehead-to-notehead even on a down-stem main note', () => {
		const grace = onStave(
			new GraceNote({ keys: ['d/5'], duration: '8', stemDirection: 1 }),
		);
		const main = onStave(
			new StaveNote({ keys: ['c/5'], duration: 'h', stemDirection: -1 }),
		);
		const bow = bowOf({ from: grace, to: main, bulgeUp: false, isGrace: true });
		expect(bow.anchorY(grace)).toBe(grace.getNoteHeadBounds().yBottom);
		expect(bow.anchorY(main)).toBe(main.getNoteHeadBounds().yBottom);
	});

	it('anchors a grace note at its stem tip when the stem points toward the bulge, while keeping the main note on its notehead', () => {
		const upGrace = onStave(
			new GraceNote({ keys: ['f/5'], duration: '8', stemDirection: 1 }),
		);
		const chord = onStave(
			new StaveNote({
				keys: ['a/4', 'c/5', 'e/5'],
				duration: 'h',
				stemDirection: -1,
			}),
		);
		const aboveBow = bowOf({
			from: upGrace,
			to: chord,
			bulgeUp: true,
			isGrace: true,
		});
		expect(aboveBow.anchorY(upGrace)).toBe(upGrace.getStemExtents().topY);
		expect(aboveBow.anchorY(chord)).toBe(chord.getNoteHeadBounds().yTop);

		const downGrace = onStave(
			new GraceNote({ keys: ['a/4'], duration: '8', stemDirection: -1 }),
		);
		const whole = onStave(new StaveNote({ keys: ['g/4'], duration: 'w' }));
		const belowBow = bowOf({
			from: downGrace,
			to: whole,
			bulgeUp: false,
			isGrace: true,
		});
		expect(belowBow.anchorY(downGrace)).toBe(downGrace.getStemExtents().topY);
		expect(belowBow.anchorY(whole)).toBe(whole.getNoteHeadBounds().yBottom);
	});
});

interface BowInput {
	from: StaveNote;
	to: StaveNote;
	bulgeUp: boolean;
	isGrace?: boolean;
	crossStave?: boolean;
	wraps?: boolean;
	tiedFrom?: boolean;
	tiedTo?: boolean;
	nestedLiftFrom?: number;
	nestedLiftTo?: number;
}

function note(stemDirection: number): StaveNote {
	return new StaveNote({
		keys: ['a/4'],
		duration: 'q',
		stemDirection,
	});
}

function bowOf(opts: BowInput): SlurBow {
	return new SlurBow(new SlurObstacles(), {
		isGrace: false,
		crossStave: false,
		mayGhost: false,
		ghost: false,
		tiedFrom: false,
		tiedTo: false,
		...opts,
	});
}
