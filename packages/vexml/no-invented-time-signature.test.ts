import { describe, expect, it } from 'bun:test';
import { LEAD_TIME } from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { readTimeline } from './read-timeline';
import { renderedScore } from './render-harness';

function wrapMeasures(measures: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>P1</part-name></score-part>
  </part-list>
  <part id="P1">${measures}</part>
</score-partwise>`;
}

describe('absent <time> element', () => {
	it('omits the time signature glyph and reserves no opening time width', async () => {
		const parser = new DefaultScoreParser();
		const withoutTime = await parser.parse(
			wrapMeasures(`
      <measure number="1">
        <attributes>
          <divisions>4</divisions>
          <key><fifths>0</fifths></key>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>
      <measure number="2">
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>`),
		);
		const withTime = await parser.parse(
			wrapMeasures(`
      <measure number="1">
        <attributes>
          <divisions>4</divisions>
          <key><fifths>0</fifths></key>
          <time><beats>4</beats><beat-type>4</beat-type></time>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>
      <measure number="2">
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>`),
		);

		const { score: noTimeScore } = await renderedScore(withoutTime);
		const { score: timedScore } = await renderedScore(withTime);

		const noTimeMarkings = noTimeScore
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'time-signature');
		expect(noTimeMarkings).toHaveLength(0);

		const timedMarkings = timedScore
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'time-signature');
		expect(timedMarkings).toHaveLength(1);

		const noTimeM1 = noTimeScore.getParts()[0]?.getMeasures()[0];
		const timedM1 = timedScore.getParts()[0]?.getMeasures()[0];
		expect(noTimeM1).toBeDefined();
		expect(timedM1).toBeDefined();
		expect((timedM1?.rect.w ?? 0) - (noTimeM1?.rect.w ?? 0)).toBeCloseTo(
			LEAD_TIME / 2,
			1,
		);
		const noTimeFirstNote = noTimeScore.getElements().notes()[0];
		const timedFirstNote = timedScore.getElements().notes()[0];
		expect(noTimeFirstNote).toBeDefined();
		expect(timedFirstNote).toBeDefined();
		expect(noTimeFirstNote?.rect.x ?? Infinity).toBeLessThan(
			timedFirstNote?.rect.x ?? -Infinity,
		);
	});

	it('still prints a later 4/4 time signature mid-system and as a system-end courtesy', async () => {
		const parser = new DefaultScoreParser();
		const midSystemDoc = await parser.parse(
			wrapMeasures(`
      <measure number="1">
        <attributes>
          <divisions>4</divisions>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>
      <measure number="2">
        <attributes>
          <time><beats>4</beats><beat-type>4</beat-type></time>
        </attributes>
        <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>`),
		);

		const { score: midScore } = await renderedScore(midSystemDoc);
		const midSigs = midScore
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'time-signature');
		expect(midSigs).toHaveLength(1);
		expect(midSigs[0]?.getMeasure().getIndex()).toBe(1);

		const systemBreakDoc = await parser.parse(
			wrapMeasures(`
      <measure number="1">
        <attributes>
          <divisions>4</divisions>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>
      <measure number="2">
        <print new-system="yes"/>
        <attributes>
          <time><beats>4</beats><beat-type>4</beat-type></time>
        </attributes>
        <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>`),
		);

		const { score: breakScore } = await renderedScore(systemBreakDoc);
		const breakSigs = breakScore
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'time-signature');
		expect(breakSigs).toHaveLength(2);
		expect(breakSigs.map((s) => s.getMeasure().getIndex())).toEqual([0, 1]);
	});

	it('does not repeat an unchanged 4/4 time signature on a later measure', async () => {
		const doc = await new DefaultScoreParser().parse(
			wrapMeasures(`
      <measure number="1">
        <attributes>
          <divisions>4</divisions>
          <time><beats>4</beats><beat-type>4</beat-type></time>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>
      <measure number="2">
        <attributes>
          <time><beats>4</beats><beat-type>4</beat-type></time>
        </attributes>
        <note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>
      </measure>`),
		);

		const { score } = await renderedScore(doc);
		const sigs = score
			.getElements()
			.markings()
			.filter((m) => m.getKind() === 'time-signature');
		expect(sigs).toHaveLength(1);
		expect(sigs[0]?.getMeasure().getIndex()).toBe(0);
	});

	it('keeps beaming, whole-measure rests, and playback timeline working when <time> is absent', async () => {
		const doc = await new DefaultScoreParser().parse(
			wrapMeasures(`
      <measure number="1">
        <attributes>
          <divisions>2</divisions>
          <clef><sign>G</sign><line>2</line></clef>
        </attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">begin</beam></note>
        <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">continue</beam></note>
        <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">continue</beam></note>
        <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><beam number="1">end</beam></note>
        <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
      </measure>
      <measure number="2">
        <note><rest measure="yes"/><duration>8</duration><voice>1</voice></note>
      </measure>`),
		);

		const { score } = await renderedScore(doc);
		expect(
			score
				.getElements()
				.markings()
				.filter((m) => m.getKind() === 'time-signature'),
		).toHaveLength(0);
		expect(score.getElements().notes()).toHaveLength(6);

		const timeline = await readTimeline(doc);
		expect(timeline.getBars()).toHaveLength(2);
		expect(timeline.getDurationBeats()).toBe(8);
		expect(timeline.getDurationMs()).toBeGreaterThan(0);
	});
});
