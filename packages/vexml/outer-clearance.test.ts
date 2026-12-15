import { expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import {
	curveBounds,
	distanceToCubicCurve,
	type MarkingCurve,
} from './marking';
import { renderedScore } from './render-harness';

it('clears slurs and dynamics with convex cross-staff arcs at 680px', async () => {
	const {
		melody,
		firstArp,
		arp,
		wedge,
		falling,
		dynamic,
		gap,
		trebleBottom,
		bassTop,
	} = await measurePhrases(680);
	expect(curveBounds(melody).bottom + 4).toBeLessThan(curveBounds(arp).top);
	expect(wedge.top).toBeGreaterThan(curveBounds(falling).bottom + 4);
	expect(melody.cp1.y).toBeLessThan(melody.p0.y);
	expect(gap).toBeGreaterThan(6);
	expect(dynamic.top).toBeGreaterThan(trebleBottom + 10);
	expect(dynamic.bottom).toBeLessThan(bassTop - 10);
	assertConvexArch(firstArp, true);
	assertConvexArch(arp, true);
	assertConvexArch(falling, false);
});

it('clears slurs and dynamics with convex cross-staff arcs at 1100px', async () => {
	const {
		melody,
		firstArp,
		arp,
		wedge,
		falling,
		dynamic,
		gap,
		trebleBottom,
		bassTop,
	} = await measurePhrases(1100);
	expect(curveBounds(melody).bottom + 4).toBeLessThan(curveBounds(arp).top);
	expect(wedge.top).toBeGreaterThan(curveBounds(falling).bottom + 4);
	expect(melody.cp1.y).toBeLessThan(melody.p0.y);
	expect(gap).toBeGreaterThan(6);
	expect(dynamic.top).toBeGreaterThan(trebleBottom + 10);
	expect(dynamic.bottom).toBeLessThan(bassTop - 10);
	assertConvexArch(firstArp, true);
	assertConvexArch(arp, true);
	assertConvexArch(falling, false);
});

it('lifts an above-bass wedge over the treble when stems span the gap', async () => {
	const withWedge = xml
		.replace(
			'<pedal type="start" line="yes" sign="yes"/>',
			'<wedge type="diminuendo"/>',
		)
		.replace(
			'<pedal type="stop" line="yes" sign="yes"/>',
			'<wedge type="stop"/>',
		)
		.replaceAll(
			'<direction placement="below"><direction-type><wedge type="diminuendo"/>',
			'<direction placement="above"><direction-type><wedge type="diminuendo"/>',
		);
	const { score } = await renderedScore(
		new MDOMParser().parseFromString(withWedge),
		{ crossStaffBeaming: 'outer' },
	);
	const marks = score
		.getElements()
		.markings()
		.filter((m) => m.getMeasure().getIndex() === 0);
	const wedge = marks.find((m) => m.getKind() === 'hairpin');
	const curves = marks.flatMap((m) => m.getCurve() ?? []);
	if (!wedge || !curves.length) {
		throw new Error('Missing first-bar wedge or slurs');
	}
	expect(wedge.getStaff()).toBe(2);
	expect(wedge.rect.bottom).toBeLessThan(
		Math.min(...curves.map((c) => curveBounds(c).top)),
	);
});

it('clears a dynamic placed below a descending cross-staff slur', async () => {
	const withBar2Dynamic = xml.replace(
		'<measure number="2">',
		'<measure number="2"><direction placement="below"><direction-type><dynamics><mf/></dynamics></direction-type><voice>1</voice><staff>1</staff></direction>',
	);
	const { score } = await renderedScore(
		new MDOMParser().parseFromString(withBar2Dynamic),
		{
			crossStaffBeaming: 'outer',
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 680 },
		},
	);
	const bar2Marks = score
		.getElements()
		.markings()
		.filter((m) => m.getMeasure().getIndex() === 1);
	const dynamic = bar2Marks.find((m) => m.getKind() === 'dynamic')?.rect;
	const falling = bar2Marks.flatMap((m) => m.getCurve() ?? [])[0];
	if (!dynamic || !falling) {
		throw new Error('Missing second-bar dynamic or slur');
	}
	expect(rectToCurveGap(dynamic, falling)).toBeGreaterThan(4);
});

it('keeps a dropped pedal clear of the following system', async () => {
	const wrappedXml = xml.replace(
		'</measure></part>',
		'</measure><measure number="3"><note><pitch><step>B</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note><backup><duration>16</duration></backup><note><pitch><step>D</step><octave>3</octave></pitch><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note></measure><measure number="4"><print new-system="yes"/><note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note><backup><duration>16</duration></backup><note><pitch><step>D</step><octave>3</octave></pitch><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note></measure></part>',
	);
	const { score } = await renderedScore(
		new MDOMParser().parseFromString(wrappedXml),
		{
			crossStaffBeaming: 'outer',
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 680 },
		},
	);
	const bar2Marks = score
		.getElements()
		.markings()
		.filter((m) => m.getMeasure().getIndex() === 1);
	const wedge = bar2Marks.find((m) => m.getKind() === 'hairpin')?.rect;
	const bar4TopLine = score
		.getElements()
		.measures()[3]
		?.getStaves()[0]
		?.getLineYs()[0];
	if (!wedge || bar4TopLine === undefined) {
		throw new Error('Missing second-bar wedge or second-system stave');
	}
	expect(bar4TopLine).toBeGreaterThan(wedge.bottom + 55);
});

it('keeps the crescendo between staves under default between-staves beaming', async () => {
	const { score } = await renderedScore(new MDOMParser().parseFromString(xml), {
		layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 1100 },
	});
	const bar2 = score.getElements().measures()[1];
	const trebleBottom = bar2?.getStaves()[0]?.getLineYs()[4];
	const bassTop = bar2?.getStaves()[1]?.getLineYs()[0];
	const wedge = score
		.getElements()
		.markings()
		.find((m) => m.getKind() === 'hairpin')?.rect;
	if (trebleBottom === undefined || bassTop === undefined || !wedge) {
		throw new Error('Missing second-bar staves or wedge');
	}
	expect(wedge.top).toBeGreaterThan(trebleBottom);
	expect(wedge.bottom).toBeLessThan(bassTop);
});

function assertConvexArch(curve: MarkingCurve, bulgeUp: boolean): void {
	const { p0, cp1, cp2, p1 } = curve;
	const dx = p1.x - p0.x;
	const dy = p1.y - p0.y;
	const chordLen = Math.hypot(dx, dy);
	expect(cp1.x).toBeGreaterThan(p0.x);
	expect(cp2.x).toBeLessThan(p1.x);
	const dir = bulgeUp ? -1 : 1;
	const perpDistance = (pt: { x: number; y: number }) =>
		((pt.x - p0.x) * (-dir * dy) + (pt.y - p0.y) * (dir * dx)) / chordLen;
	expect(perpDistance(cp1)).toBeGreaterThan(8);
	expect(perpDistance(cp2)).toBeGreaterThan(8);
	const mid = evalCubic(curve, 0.5);
	expect(perpDistance(mid)).toBeGreaterThan(8);
	for (let i = 1; i < 20; i++) {
		const t = i / 20;
		const d1 = evalCubicDeriv1(curve, t);
		const d2 = evalCubicDeriv2(curve, t);
		const cross = d1.x * d2.y - d1.y * d2.x;
		expect(cross * -dir).toBeGreaterThan(0);
	}
}

function evalCubic(curve: MarkingCurve, t: number) {
	const u = 1 - t;
	const { p0, cp1, cp2, p1 } = curve;
	return {
		x:
			u * u * u * p0.x +
			3 * u * u * t * cp1.x +
			3 * u * t * t * cp2.x +
			t * t * t * p1.x,
		y:
			u * u * u * p0.y +
			3 * u * u * t * cp1.y +
			3 * u * t * t * cp2.y +
			t * t * t * p1.y,
	};
}

function evalCubicDeriv1(curve: MarkingCurve, t: number) {
	const u = 1 - t;
	const { p0, cp1, cp2, p1 } = curve;
	return {
		x:
			3 * u * u * (cp1.x - p0.x) +
			6 * u * t * (cp2.x - cp1.x) +
			3 * t * t * (p1.x - cp2.x),
		y:
			3 * u * u * (cp1.y - p0.y) +
			6 * u * t * (cp2.y - cp1.y) +
			3 * t * t * (p1.y - cp2.y),
	};
}

function evalCubicDeriv2(curve: MarkingCurve, t: number) {
	const u = 1 - t;
	const { p0, cp1, cp2, p1 } = curve;
	return {
		x: 6 * u * (cp2.x - 2 * cp1.x + p0.x) + 6 * t * (p1.x - 2 * cp2.x + cp1.x),
		y: 6 * u * (cp2.y - 2 * cp1.y + p0.y) + 6 * t * (p1.y - 2 * cp2.y + cp1.y),
	};
}

function rectToCurveGap(
	rect: { left: number; right: number; top: number; bottom: number },
	curve: MarkingCurve,
): number {
	let gap = Infinity;
	for (let x = rect.left; x <= rect.right; x++) {
		for (let y = rect.top; y <= rect.bottom; y++) {
			gap = Math.min(gap, distanceToCubicCurve({ x, y }, curve));
		}
	}
	return gap;
}

async function measurePhrases(referenceWidth: number) {
	const { score } = await renderedScore(new MDOMParser().parseFromString(xml), {
		crossStaffBeaming: 'outer',
		layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth },
	});
	const marks = score.getElements().markings();
	const curves = marks.flatMap((m) => m.getCurve() ?? []);
	const bar1Staves = score.getElements().measures()[0]?.getStaves() ?? [];
	const trebleBottom = bar1Staves[0]?.getLineYs()[4];
	const bassTop = bar1Staves[1]?.getLineYs()[0];

	const rising = curves
		.filter((c) => c.p0.y > c.p1.y + 30)
		.sort((a, b) => a.p0.x - b.p0.x);
	const falling = curves.find((c) => c.p1.y > c.p0.y + 30);
	const melody = curves.find((c) => Math.abs(c.p0.y - c.p1.y) < 20);
	const dynamic = marks.find((m) => m.getKind() === 'dynamic')?.rect;
	const wedge = marks.find((m) => m.getKind() === 'hairpin')?.rect;
	if (
		!wedge ||
		!dynamic ||
		!falling ||
		!melody ||
		!rising[0] ||
		!rising[1] ||
		trebleBottom === undefined ||
		bassTop === undefined
	) {
		throw new Error('Missing piano markings');
	}
	const gap = rectToCurveGap(dynamic, rising[0]);
	return {
		melody,
		firstArp: rising[0],
		arp: rising[1],
		wedge,
		falling,
		dynamic,
		gap,
		trebleBottom,
		bassTop,
	};
}

const xml = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise version="4.0"><work><work-title>Cross-Staff Prelude</work-title></work><identification><creator type="composer">sound2score Usability Audit Benchmark</creator><rights>CC0 1.0 Public Domain Benchmark Fixture</rights></identification><part-list><score-part id="P1"><part-name>Piano</part-name><part-abbreviation>Pno.</part-abbreviation></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>4</divisions><key><fifths>2</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>88</per-minute></metronome></direction-type><staff>1</staff><sound tempo="88"/></direction>
<direction placement="below"><direction-type><dynamics><mp/></dynamics></direction-type><voice>1</voice><staff>1</staff></direction>
<note><rest/><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="start" number="1"/></notations></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><slur type="stop" number="1"/></notations></note>
<backup><duration>16</duration></backup>
<direction placement="below"><direction-type><pedal type="start" line="yes" sign="yes"/></direction-type><voice>5</voice><staff>2</staff></direction>
<note><pitch><step>D</step><octave>3</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam><notations><slur type="start" number="2"/></notations></note>
<note><pitch><step>A</step><octave>3</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam><notations><slur type="stop" number="2"/></notations></note>
<note><pitch><step>G</step><octave>2</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam><notations><slur type="start" number="2"/></notations></note>
<note><pitch><step>D</step><octave>3</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>5</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam><notations><slur type="stop" number="2"/></notations></note>
<direction placement="below"><direction-type><pedal type="stop" line="yes" sign="yes"/></direction-type><voice>5</voice><staff>2</staff></direction></measure>
<measure number="2">
<direction placement="below"><direction-type><wedge type="crescendo" number="1"/></direction-type><voice>1</voice><staff>1</staff></direction>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">begin</beam><notations><slur type="start" number="1"/></notations></note>
<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
<note><pitch><step>A</step><octave>3</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>2</staff><beam number="1">end</beam><notations><slur type="stop" number="1"/></notations></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">begin</beam><notations><articulations><staccato/></articulations></notations></note>
<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam><notations><articulations><staccato/></articulations></notations></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam><notations><articulations><staccato/></articulations></notations></note>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam><notations><articulations><staccato/></articulations></notations></note>
<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type><voice>1</voice><staff>1</staff></direction>
<backup><duration>16</duration></backup>
<direction placement="below"><direction-type><pedal type="start" line="yes" sign="yes"/></direction-type><voice>5</voice><staff>2</staff></direction>
<note><pitch><step>D</step><octave>2</octave></pitch><duration>8</duration><voice>5</voice><type>half</type><staff>2</staff></note>
<direction placement="below"><direction-type><pedal type="stop" line="yes" sign="yes"/></direction-type><voice>5</voice><staff>2</staff></direction>
<note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><voice>5</voice><type>quarter</type><staff>2</staff><notations><articulations><staccato/></articulations></notations></note>
<note><pitch><step>A</step><octave>3</octave></pitch><duration>4</duration><voice>5</voice><type>quarter</type><staff>2</staff><notations><articulations><staccato/></articulations></notations></note></measure></part></score-partwise>
`;
