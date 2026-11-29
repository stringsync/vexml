import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { isHighlightable } from './element';
import {
	curveBounds,
	distanceToCubicCurve,
	Marking,
	type MarkingCurve,
} from './marking';
import { renderedScore } from './render-harness';

describe('Marking hit targets', () => {
	it('indexes and hit-tests all Milestone 1 marking kinds with mdom provenance and snapshot parity', async () => {
		const doc = parseDoc(`
      <measure number="1">
        <attributes>
          <divisions>1</divisions>
          <key><fifths>2</fifths></key>
          <time><beats>4</beats><beat-type>4</beat-type></time>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <direction placement="above">
          <direction-type>
            <metronome><beat-unit>quarter</beat-unit><per-minute>120</per-minute></metronome>
          </direction-type>
          <sound tempo="120"/>
        </direction>
        <direction placement="below">
          <direction-type><dynamics><mf/></dynamics></direction-type>
        </direction>
        <direction placement="above">
          <direction-type><words font-style="italic">dolce</words></direction-type>
        </direction>
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><slur type="start" number="1" placement="above"/></notations>
        </note>
        <note>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
        </note>
        <note>
          <pitch><step>G</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><slur type="stop" number="1"/></notations>
        </note>
        <note>
          <pitch><step>C</step><octave>5</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><fermata type="upright"/></notations>
        </note>
        <barline location="right">
          <bar-style>light-heavy</bar-style>
          <fermata type="upright"/>
        </barline>
      </measure>
    `);

		const { score } = await renderedScore(doc);
		const elements = score.getElements();
		const markings = elements.markings();

		expect([...new Set(markings.map((m) => m.getKind()))].sort()).toEqual([
			'clef',
			'dynamic',
			'fermata',
			'key-signature',
			'slur',
			'tempo',
			'text',
			'time-signature',
		]);

		// Both note fermata and barline fermata are indexed.
		expect(markings.filter((m) => m.getKind() === 'fermata')).toHaveLength(2);

		// Every marking is Highlightable, has mdom provenance, and can be hit-tested.
		expect(markings.every((m) => isHighlightable(m))).toBe(true);
		expect(markings.every((m) => m.getSources().length > 0)).toBe(true);
		expect(
			markings.map((marking) => {
				const curve = marking.getCurve();
				const hitPoint = curve ? midpointOf(curve) : center(marking.rect);
				return elements.allAt(hitPoint).includes(marking);
			}),
		).toEqual(markings.map(() => true));

		const sample = markings[0];
		expect(sample).toBeInstanceOf(Marking);
		sample?.halo.on('#155dfc');
		expect(sample?.halo.active).toBe(true);
		sample?.halo.off();
		expect(sample?.halo.active).toBe(false);

		// Snapshot round-trip preserves all markings and their curves.
		const snapshot = score.snapshot();
		const replayed = await renderedScore(snapshot);
		const replayedMarkings = replayed.score.getElements().markings();
		expect(replayedMarkings.map((m) => m.getKind())).toEqual(
			markings.map((m) => m.getKind()),
		);
		const replayedSlur = replayedMarkings.find((m) => m.getKind() === 'slur');
		expect(replayedSlur?.getCurve()).not.toBeNull();
	});

	it('uses curve proximity for slurs so clicks underneath hit the note or measure, not the slur', async () => {
		const doc = parseDoc(`
      <measure number="1">
        <attributes>
          <divisions>1</divisions>
          <time><beats>4</beats><beat-type>4</beat-type></time>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><slur type="start" number="1" placement="above"/></notations>
        </note>
        <note>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
        </note>
        <note>
          <pitch><step>D</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
        </note>
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><slur type="stop" number="1"/></notations>
        </note>
      </measure>
    `);

		const { score } = await renderedScore(doc);
		const elements = score.getElements();
		const slur = elements.markings().find((m) => m.getKind() === 'slur');
		expect(slur).toBeInstanceOf(Marking);
		const curve = slur?.getCurve();
		expect(curve).not.toBeNull();
		if (!slur || !curve) {
			return;
		}

		// Point on the slur arc hits the slur.
		const mid = midpointOf(curve);
		expect(elements.at(mid)).toBe(slur);

		// Notes underneath the slur still hit their Note elements directly.
		const notes = elements.notes();
		expect(notes.map((note) => elements.at(center(note.rect)))).toEqual(notes);

		// Point well below the slur apex inside its horizontal span misses the slur.
		const underArch = { x: mid.x, y: mid.y + 20 };
		expect(distanceToCubicCurve(underArch, curve)).toBeGreaterThan(8);
		expect(slur.containsPoint(underArch)).toBe(false);
		expect(elements.allAt(underArch)).not.toContain(slur);
	});

	it('indexes mid-measure clef, key, and time signature changes with provenance', async () => {
		const doc = parseDoc(`
      <measure number="1">
        <attributes>
          <divisions>1</divisions>
          <key><fifths>0</fifths></key>
          <time><beats>4</beats><beat-type>4</beat-type></time>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>2</duration><voice>1</voice><type>half</type>
        </note>
        <attributes>
          <key><fifths>1</fifths></key>
          <time><beats>3</beats><beat-type>4</beat-type></time>
          <clef><sign>F</sign><line>4</line></clef>
        </attributes>
        <note>
          <pitch><step>C</step><octave>3</octave></pitch>
          <duration>2</duration><voice>1</voice><type>half</type>
        </note>
      </measure>
    `);

		const { score } = await renderedScore(doc);
		const markings = score.getElements().markings();
		expect(markings.filter((m) => m.getKind() === 'clef')).toHaveLength(2);
		expect(
			markings.filter((m) => m.getKind() === 'key-signature'),
		).toHaveLength(1);
		expect(
			markings.filter((m) => m.getKind() === 'time-signature'),
		).toHaveLength(2);
	});

	it('widens multi-digit tab fret boxes and reports shape-aware halo shapes for rests, noteheads, and frets', async () => {
		const doc = parseDoc(`
      <measure number="1">
        <attributes>
          <divisions>1</divisions>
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
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><technical><string>1</string><fret>5</fret></technical></notations>
        </note>
        <note>
          <pitch><step>E</step><octave>5</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><technical><string>1</string><fret>12</fret></technical></notations>
        </note>
        <note>
          <pitch><step>G</step><octave>5</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations><technical><string>1</string><fret>15</fret><harmonic/></technical></notations>
        </note>
      </measure>
    `);

		const { score } = await renderedScore(doc);
		const tabs = score.getElements().tabPositions();
		const fret5 = tabs.find((t) => t.getFret() === 5);
		const fret12 = tabs.find((t) => t.getFret() === 12);
		const fret15 = tabs.find((t) => t.getFret() === 15);
		expect(fret5?.getHaloShape().kind).toBe('circle');
		expect(fret12?.rect.w).toBeGreaterThan(fret5?.rect.w ?? 0);
		expect(fret12?.getHaloShape().kind).toBe('pill');
		expect(fret15?.getHaloShape().kind).toBe('pill');

		const restDoc = parseDoc(`
      <measure number="1">
        <attributes>
          <divisions>1</divisions>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
        </note>
        <note>
          <rest/>
          <duration>1</duration><voice>1</voice><type>quarter</type>
        </note>
      </measure>
    `);
		const restScore = await renderedScore(restDoc);
		const [pitched, rest] = restScore.score.getElements().notes();
		expect(pitched?.isRest()).toBe(false);
		expect(pitched?.getHaloShape().kind).toBe('circle');
		expect(rest?.isRest()).toBe(true);
		expect(rest?.getHaloShape().kind).toBe('pill');
	});

	it('computes accurate cubic curve bounds and distance', () => {
		const curve: MarkingCurve = {
			p0: { x: 0, y: 50 },
			cp1: { x: 30, y: 10 },
			cp2: { x: 70, y: 10 },
			p1: { x: 100, y: 50 },
			thickness: 2,
			dash: null,
		};
		const mid = midpointOf(curve);
		expect(distanceToCubicCurve(mid, curve)).toBeLessThan(0.5);
		expect(distanceToCubicCurve({ x: 50, y: 50 }, curve)).toBeGreaterThan(25);
		const bounds = curveBounds(curve);
		expect(bounds.x).toBeCloseTo(-1, 1);
		expect(bounds.right).toBeCloseTo(101, 1);
		expect(bounds.y).toBeCloseTo(mid.y - 1, 1);
		expect(bounds.bottom).toBeCloseTo(51, 1);
	});
});

function parseDoc(body: string) {
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Part 1</part-name></score-part>
  </part-list>
  <part id="P1">
    ${body}
  </part>
</score-partwise>`;
	return new MDOMParser().parseFromString(xml);
}

function center(r: { x: number; y: number; w: number; h: number }) {
	return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function midpointOf(curve: MarkingCurve) {
	// Cubic Bezier evaluated at t = 0.5
	return {
		x: 0.125 * (curve.p0.x + 3 * curve.cp1.x + 3 * curve.cp2.x + curve.p1.x),
		y: 0.125 * (curve.p0.y + 3 * curve.cp1.y + 3 * curve.cp2.y + curve.p1.y),
	};
}
