import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';

describe('whole-rest-span-start', () => {
	it('starts a pedal at beat 1 of a whole-bar rest and resumes at system start across a break', async () => {
		const xml = grandStaffXml([
			`${GRAND_ATTRS}${FOUR_QUARTERS_TREBLE}${BACKUP}
			<direction placement="below"><direction-type><pedal type="start" line="yes" sign="no"/></direction-type><staff>2</staff></direction>
			${WHOLE_REST_BASS}`,
			`<print new-system="yes"/>${FOUR_QUARTERS_TREBLE}${BACKUP}
			${WHOLE_REST_BASS}
			<direction placement="below"><direction-type><pedal type="stop" line="yes" sign="no"/></direction-type><staff>2</staff></direction>`,
			`${FOUR_QUARTERS_TREBLE}${BACKUP}${FOUR_QUARTERS_BASS}`,
		]);
		const { score, stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const elements = score.getElements();
		const measures = elements.measures();
		const m1Treble = required(required(measures[0]).getStaves()[0]).getRect();
		const m1Bass = required(required(measures[0]).getStaves()[1]).getRect();
		const m2Treble = required(required(measures[1]).getStaves()[0]).getRect();
		const m2Bass = required(required(measures[1]).getStaves()[1]).getRect();

		const notes = elements.notes();
		const inRect = (rect: {
			x: number;
			right: number;
			y: number;
			bottom: number;
		}) =>
			notes.filter(
				(n) =>
					n.rect.x >= rect.x - 5 &&
					n.rect.x <= rect.right + 5 &&
					n.rect.y >= rect.y - 30 &&
					n.rect.y <= rect.bottom + 30,
			);

		const m1Beat1X = required(inRect(m1Treble)[0]).rect.x;
		const m1RestX = required(inRect(m1Bass)[0]).rect.x;
		const m2Beat1X = required(inRect(m2Treble)[0]).rect.x;
		const m2RestX = required(inRect(m2Bass)[0]).rect.x;

		expect(m1RestX).toBeGreaterThan(m1Beat1X + 40);
		expect(m2RestX).toBeGreaterThan(m2Beat1X + 20);

		const cropped =
			Math.min(
				...ops
					.filter((op) => op.element?.kind === 'stave')
					.flatMap(pointsOf)
					.map(({ y }) => y),
			) - m1Treble.y;
		const segs = pedalHorizontalSegments(ops)
			.map((s) => ({ ...s, y: s.y - cropped }))
			.filter((s) => s.y > m1Bass.bottom);
		const sys1Pedal = required(segs.find((s) => s.y < m2Treble.y));
		const sys2Pedal = required(segs.find((s) => s.y > m2Bass.bottom));

		expect(Math.abs(sys1Pedal.left - m1Beat1X)).toBeLessThan(15);
		expect(sys1Pedal.left).toBeLessThan(m1RestX - 30);
		expect(Math.abs(sys2Pedal.left - m2Beat1X)).toBeLessThan(15);
		expect(sys2Pedal.left).toBeLessThan(m2RestX - 15);
	});

	it('anchors hairpins, dynamics, and dashes at beat 1 of whole-bar rests on both staves', async () => {
		const xml = grandStaffXml([
			`${GRAND_ATTRS}${FOUR_QUARTERS_TREBLE}${BACKUP}
			<direction placement="below"><direction-type><wedge type="crescendo"/></direction-type><staff>2</staff></direction>
			${WHOLE_REST_BASS}`,
			`${FOUR_QUARTERS_TREBLE}${BACKUP}
			<direction placement="below"><direction-type><wedge type="stop"/></direction-type><staff>2</staff></direction>
			<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type><staff>2</staff></direction>
			${WHOLE_REST_BASS}`,
			`${FOUR_QUARTERS_TREBLE}${BACKUP}
			<direction placement="below"><direction-type><words>cresc.</words></direction-type><staff>2</staff></direction>
			<direction placement="below"><direction-type><dashes type="start" number="1"/></direction-type><staff>2</staff></direction>
			${WHOLE_REST_BASS}`,
			`<direction placement="above"><direction-type><dynamics><p/></dynamics></direction-type><staff>1</staff></direction>
			${WHOLE_REST_TREBLE}
			${BACKUP}
			<direction placement="below"><direction-type><dashes type="stop" number="1"/></direction-type><staff>2</staff></direction>
			${FOUR_QUARTERS_BASS}`,
		]);
		const { score, stage } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const elements = score.getElements();
		const measures = elements.measures();
		const m1Treble = required(required(measures[0]).getStaves()[0]).getRect();
		const m1Bass = required(required(measures[0]).getStaves()[1]).getRect();
		const m2Treble = required(required(measures[1]).getStaves()[0]).getRect();
		const m2Bass = required(required(measures[1]).getStaves()[1]).getRect();
		const m3Treble = required(required(measures[2]).getStaves()[0]).getRect();
		const m3Bass = required(required(measures[2]).getStaves()[1]).getRect();
		const m4Treble = required(required(measures[3]).getStaves()[0]).getRect();
		const m4Bass = required(required(measures[3]).getStaves()[1]).getRect();

		const notes = elements.notes();
		const firstNoteX = (rect: {
			x: number;
			right: number;
			y: number;
			bottom: number;
		}) =>
			required(
				notes.find(
					(n) =>
						n.rect.x >= rect.x - 5 &&
						n.rect.x <= rect.right + 5 &&
						n.rect.y >= rect.y - 30 &&
						n.rect.y <= rect.bottom + 30,
				),
			).rect.x;

		const markings = elements.markings();
		const wedge = required(markings.find((m) => m.getKind() === 'hairpin'));
		expect(Math.abs(wedge.rect.x - firstNoteX(m1Treble))).toBeLessThan(15);
		expect(wedge.rect.x).toBeLessThan(firstNoteX(m1Bass) - 20);

		const dynamics = markings.filter((m) => m.getKind() === 'dynamic');
		const forte = required(
			dynamics.find(
				(d) => d.rect.x >= m2Treble.x - 15 && d.rect.x <= m2Treble.right,
			),
		);
		expect(Math.abs(forte.rect.x - firstNoteX(m2Treble))).toBeLessThan(20);
		expect(forte.rect.x).toBeLessThan(firstNoteX(m2Bass) - 20);

		const piano = required(
			dynamics.find(
				(d) => d.rect.x >= m4Treble.x - 15 && d.rect.x <= m4Treble.right,
			),
		);
		expect(Math.abs(piano.rect.x - firstNoteX(m4Bass))).toBeLessThan(20);
		expect(piano.rect.x).toBeLessThan(firstNoteX(m4Treble) - 20);

		const dashOps = ops.filter((op) => op.element?.kind === 'dashes');
		expect(dashOps.length).toBeGreaterThan(0);
		const dashPoints = pointsOf(required(dashOps[0]));
		const dashStartX = Math.min(...dashPoints.map((p) => p.x));
		expect(dashStartX).toBeGreaterThan(firstNoteX(m3Treble));
		expect(dashStartX).toBeLessThan(firstNoteX(m3Bass));
	});

	it('leaves marks anchored to real notes at their note positions (control)', async () => {
		const xml = grandStaffXml([
			`${GRAND_ATTRS}${FOUR_QUARTERS_TREBLE}${BACKUP}
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
			<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type><staff>2</staff></direction>
			<direction placement="below"><direction-type><wedge type="crescendo"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
			<direction placement="below"><direction-type><wedge type="stop"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>F</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>`,
		]);
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(xml),
		);
		const elements = score.getElements();
		const m1Bass = required(
			required(elements.measures()[0]).getStaves()[1],
		).getRect();
		const bassNotes = elements
			.notes()
			.filter(
				(n) =>
					n.rect.x >= m1Bass.x - 5 &&
					n.rect.x <= m1Bass.right + 5 &&
					n.rect.y >= m1Bass.y - 30 &&
					n.rect.y <= m1Bass.bottom + 30,
			);
		const beat2X = required(bassNotes[1]).rect.x;
		const markings = elements.markings();
		const forte = required(markings.find((m) => m.getKind() === 'dynamic'));
		const wedge = required(markings.find((m) => m.getKind() === 'hairpin'));
		expect(Math.abs(forte.rect.x - beat2X)).toBeLessThan(20);
		expect(wedge.rect.x).toBeGreaterThan(beat2X - 5);
	});
});

function grandStaffXml(measures: string[]): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    ${measures.map((body, i) => `<measure number="${i + 1}">${body}</measure>`).join('\n')}
  </part>
</score-partwise>`;
}

const GRAND_ATTRS = `<attributes>
  <divisions>1</divisions>
  <key><fifths>0</fifths></key>
  <time><beats>4</beats><beat-type>4</beat-type></time>
  <staves>2</staves>
  <clef number="1"><sign>G</sign><line>2</line></clef>
  <clef number="2"><sign>F</sign><line>4</line></clef>
</attributes>`;

const FOUR_QUARTERS_TREBLE = `
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`;

const FOUR_QUARTERS_BASS = `
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
  <note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
  <note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
  <note><pitch><step>F</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>`;

const WHOLE_REST_TREBLE = `<note><rest measure="yes"/><duration>4</duration><voice>1</voice><staff>1</staff></note>`;
const WHOLE_REST_BASS = `<note><rest measure="yes"/><duration>4</duration><voice>2</voice><staff>2</staff></note>`;
const BACKUP = `<backup><duration>4</duration></backup>`;

function required<T>(value: T | undefined): T {
	if (value === undefined) {
		throw new Error('expected value');
	}
	return value;
}

function pointsOf(op: PaintOp): Array<{ x: number; y: number }> {
	const { a, d, e, f } = op.state.matrix;
	return (op.path ?? [])
		.filter((segment) => segment.args.length === 2)
		.map(({ args }) => ({
			x: a * Number(args[0]) + e,
			y: d * Number(args[1]) + f,
		}));
}

function pedalHorizontalSegments(
	ops: readonly PaintOp[],
): Array<{ left: number; right: number; y: number }> {
	const segments: Array<{ left: number; right: number; y: number }> = [];
	for (const op of ops) {
		if (op.call.kind !== 'stroke') {
			continue;
		}
		const pts = pointsOf(op);
		for (let i = 1; i < pts.length; i++) {
			const prev = pts[i - 1];
			const cur = pts[i];
			if (
				prev &&
				cur &&
				Math.abs(prev.y - cur.y) < 0.5 &&
				cur.x - prev.x > 40
			) {
				segments.push({ left: prev.x, right: cur.x, y: prev.y });
			}
		}
	}
	return segments;
}
