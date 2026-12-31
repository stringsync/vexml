import { describe, expect, it } from 'bun:test';
import { MDOMParser, MXLSerializer } from '@stringsync/mdom';
import { readTimeline } from './read-timeline';

describe('readTimeline', () => {
	it('unrolls D.C. al Fine from <sound dacapo="yes"> and <sound fine="yes">', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{ pitch: 'D', extra: '<sound fine="yes"/>' },
			{ pitch: 'E', extra: '<sound dacapo="yes"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 0, 1,
		]);
		expect(
			timeline.getSteps().map((step) => step.started.map((n) => n.pitch)),
		).toEqual([['C/4'], ['D/4'], ['E/4'], ['C/4'], ['D/4']]);
		expect(timeline.getDurationBeats()).toBe(20);
		expect(timeline.getDurationMs()).toBe(20000);
	});

	it('ignores <sound fine="no"> and plays through after D.C.', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{ pitch: 'D', extra: '<sound fine="no"/>' },
			{ pitch: 'E', extra: '<sound dacapo="yes"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 0, 1, 2,
		]);
		expect(timeline.getDurationMs()).toBe(24000);
	});

	it('unrolls D.C. without re-taking repeats on the return pass', async () => {
		const xml = scoreOf([
			{
				pitch: 'C',
				leftBarline: '<repeat direction="forward"/>',
				extra: '<sound tempo="60"/>',
			},
			{ pitch: 'D', rightBarline: '<repeat direction="backward"/>' },
			{ pitch: 'E', extra: '<sound dacapo="yes"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 0, 1, 2, 0, 1, 2,
		]);
		expect(timeline.getDurationMs()).toBe(32000);
	});

	it('unrolls D.C. al Coda from <sound dacapo>, <sound tocoda>, and <sound coda>', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{ pitch: 'D', extra: '<sound tocoda="coda-1"/>' },
			{ pitch: 'E', extra: '<sound dacapo="yes"/>' },
			{ pitch: 'F', extra: '<sound coda="coda-1"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 0, 1, 3,
		]);
		expect(
			timeline.getSteps().map((step) => step.started.map((n) => n.pitch)),
		).toEqual([['C/4'], ['D/4'], ['E/4'], ['C/4'], ['D/4'], ['F/4']]);
	});

	it('unrolls D.S. al Fine from <sound segno>, <sound dalsegno>, and <sound fine>', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{ pitch: 'D', extra: '<sound segno="segno-1"/>' },
			{ pitch: 'E', extra: '<sound fine="yes"/>' },
			{ pitch: 'F', extra: '<sound dalsegno="segno-1"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 3, 1, 2,
		]);
		expect(timeline.getDurationMs()).toBe(24000);
	});

	it('unrolls D.S. al Coda with repeats inside the coda', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/><sound segno="s"/>' },
			{ pitch: 'D', extra: '<sound tocoda="k"/>' },
			{ pitch: 'E', extra: '<sound dalsegno="s"/>' },
			{
				pitch: 'F',
				leftBarline: '<repeat direction="forward"/>',
				extra: '<sound coda="k"/>',
			},
			{ pitch: 'G', rightBarline: '<repeat direction="backward"/>' },
			{ pitch: 'A' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 0, 1, 3, 4, 3, 4, 5,
		]);
	});

	it('unrolls D.S. al Coda with repeats skipped on the D.S. pass', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{
				pitch: 'D',
				leftBarline: '<repeat direction="forward"/>',
				extra: '<sound segno="s1"/>',
			},
			{
				pitch: 'E',
				rightBarline: '<repeat direction="backward"/>',
				extra: '<sound tocoda="c1"/>',
			},
			{ pitch: 'F', extra: '<sound dalsegno="s1"/>' },
			{ pitch: 'G', extra: '<sound coda="c1"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 1, 2, 3, 1, 2, 4,
		]);
		expect(
			timeline.getSteps().map((step) => step.started.map((n) => n.pitch)),
		).toEqual([
			['C/4'],
			['D/4'],
			['E/4'],
			['D/4'],
			['E/4'],
			['F/4'],
			['D/4'],
			['E/4'],
			['G/4'],
		]);
	});

	it('takes only the final volta ending when returning via D.C. al Fine', async () => {
		const xml = scoreOf([
			{
				pitch: 'C',
				leftBarline: '<repeat direction="forward"/>',
				extra: '<sound tempo="60"/>',
			},
			{
				pitch: 'D',
				leftBarline: '<ending number="1" type="start"/>',
				rightBarline:
					'<ending number="1" type="stop"/><repeat direction="backward"/>',
			},
			{
				pitch: 'E',
				leftBarline: '<ending number="2" type="start"/>',
				rightBarline: '<ending number="2" type="discontinue"/>',
				extra: '<sound fine="yes"/>',
			},
			{ pitch: 'F', extra: '<sound dacapo="yes"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 0, 2, 3, 0, 2,
		]);
	});

	it('times a compressed .mxl Blob and a score-timewise document identically', async () => {
		const partwise = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{ pitch: 'D', extra: '<sound fine="yes"/>' },
			{ pitch: 'E', extra: '<sound dacapo="yes"/>' },
		]);
		const mxl = await new MXLSerializer().serializeToBlob(
			new MDOMParser().parseFromString(partwise),
		);
		const timewise = `<?xml version="1.0"?>
<score-timewise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <measure number="1"><part id="P1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><sound tempo="60"/>${whole('C')}</part></measure>
  <measure number="2"><part id="P1"><sound fine="yes"/>${whole('D')}</part></measure>
  <measure number="3"><part id="P1"><sound dacapo="yes"/>${whole('E')}</part></measure>
</score-timewise>`;

		const fromXml = await readTimeline(partwise);
		const fromMxl = await readTimeline(mxl);
		const fromTimewise = await readTimeline(timewise);

		expect(fromMxl.getBars()).toEqual(fromXml.getBars());
		expect(fromMxl.getDurationMs()).toBe(fromXml.getDurationMs());
		expect(fromTimewise.getBars()).toEqual(fromXml.getBars());
		expect(fromTimewise.getDurationMs()).toBe(fromXml.getDurationMs());
	});

	it('anchors an implied forward repeat via <sound forward-repeat="yes"> without a printed barline', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{ pitch: 'D', rightBarline: '<repeat direction="backward"/>' },
			{ pitch: 'E', extra: '<sound forward-repeat="yes"/>' },
			{ pitch: 'F', rightBarline: '<repeat direction="backward"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 0, 1, 2, 3, 2, 3,
		]);
		expect(timeline.getDurationMs()).toBe(32000);
	});

	it('replays a backward repeat after D.C. when <repeat after-jump="yes"> is set', async () => {
		const xml = scoreOf([
			{
				pitch: 'C',
				leftBarline: '<repeat direction="forward"/>',
				extra: '<sound tempo="60"/>',
			},
			{
				pitch: 'D',
				rightBarline: '<repeat direction="backward" after-jump="yes"/>',
			},
			{ pitch: 'E', extra: '<sound dacapo="yes"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 0, 1, 2, 0, 1, 0, 1, 2,
		]);
		expect(timeline.getDurationMs()).toBe(40000);
	});

	it('filters jumps and tempo changes by <sound time-only="...">', async () => {
		const xml = scoreOf([
			{
				pitch: 'C',
				leftBarline: '<repeat direction="forward"/>',
				extra:
					'<sound tempo="60"/><sound tempo="120" time-only="2"/><sound segno="s1"/>',
			},
			{
				pitch: 'D',
				rightBarline: '<repeat direction="backward"/>',
				extra: '<sound tocoda="c1" time-only="3"/>',
			},
			{ pitch: 'E', extra: '<sound dalsegno="s1"/>' },
			{ pitch: 'F', extra: '<sound coda="c1"/>' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 0, 1, 2, 0, 1, 3,
		]);
		expect(timeline.getDurationMs()).toBeCloseTo(26000);
	});

	it('applies numeric <sound fine="..."> divisions on the stopping pass only', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>half</type></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>half</type></note>
      <sound fine="2"/>
    </measure>
    <measure number="3">
      <sound dacapo="yes"/>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);

		// Pass 1: M0 (4b) + M1 (4b) + M2 (4b) = 12b
		// Pass 2: M0 (4b) + M1 (half at beat 0 + 1-beat final note at beat 2 = 3b) = 7b
		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 0, 1,
		]);
		expect(timeline.getDurationBeats()).toBeCloseTo(19);
		expect(timeline.getDurationMs()).toBeCloseTo(19000);
		expect(timeline.getBars().at(-1)?.endMs).toBeCloseTo(19000);
		expect(timeline.getSteps().at(-1)?.endMs).toBeCloseTo(19000);
	});

	it('honors mid-measure <sound tempo>, <sound><offset>, and <direction><offset sound="yes">', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <sound tempo="120"/>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
    <measure number="2">
      <direction>
        <direction-type><words>slower</words></direction-type>
        <offset sound="yes">2</offset>
        <sound tempo="60"/>
      </direction>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="3">
      <direction>
        <direction-type><words>override</words></direction-type>
        <offset sound="yes">3</offset>
        <sound tempo="120"><offset>1</offset></sound>
      </direction>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);
		const bars = timeline.getBars();

		// M0: 2b @ 60bpm (2000ms) + 2b @ 120bpm (1000ms) = 3000ms
		expect(bars[0]?.startMs).toBeCloseTo(0);
		expect(bars[0]?.endMs).toBeCloseTo(3000);
		// M1: 2b @ 120bpm (1000ms) + 2b @ 60bpm (2000ms) = 3000ms -> ends at 6000ms
		expect(bars[1]?.startMs).toBeCloseTo(3000);
		expect(bars[1]?.endMs).toBeCloseTo(6000);
		// M2: <sound><offset>1</offset> overrides <direction><offset sound="yes">3</offset>
		// -> 1b @ 60bpm (1000ms) + 3b @ 120bpm (1500ms) = 2500ms -> ends at 8500ms
		expect(bars[2]?.startMs).toBeCloseTo(6000);
		expect(bars[2]?.endMs).toBeCloseTo(8500);
	});

	it('reads <sound tempo> changes placed on secondary parts', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Lead</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      ${whole('C')}
    </measure>
    <measure number="2">${whole('D')}</measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      ${whole('C')}
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
      <sound tempo="120"/>
      <note><pitch><step>A</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);
		const bars = timeline.getBars();

		expect(bars[0]?.endMs).toBeCloseTo(4000);
		expect(bars[1]?.endMs).toBeCloseTo(7000);
	});

	it('honors exact grace@make-time divisions in beats and ms across voices', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
      <note><grace make-time="1"/><pitch><step>D</step><octave>5</octave></pitch><voice>1</voice><type>16th</type></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>half</type></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);
		const steps = timeline.getSteps();

		// make-time="1" with divisions=2 adds 0.5 beats (500ms at 60 BPM) at beat 1.
		expect(timeline.getDurationBeats()).toBeCloseTo(4.5);
		expect(timeline.getDurationMs()).toBeCloseTo(4500);
		expect(
			steps.map((s) => ({
				startMs: s.startMs,
				endMs: s.endMs,
				started: s.started.map((n) => n.pitch).sort(),
				sustained: s.sustained.map((n) => n.pitch).sort(),
			})),
		).toEqual([
			{ startMs: 0, endMs: 1000, started: ['C/5', 'E/4'], sustained: [] },
			{ startMs: 1000, endMs: 1500, started: ['D/5'], sustained: ['E/4'] },
			{ startMs: 1500, endMs: 2500, started: ['C/5'], sustained: ['E/4'] },
			{ startMs: 2500, endMs: 4500, started: ['E/4'], sustained: [] },
		]);
	});

	it('honors exact grace@steal-time-following and grace@steal-time-previous percentages', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      <note><grace steal-time-following="25"/><pitch><step>D</step><octave>5</octave></pitch><type>16th</type></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type></note>
      <note><grace steal-time-previous="50"/><pitch><step>E</step><octave>5</octave></pitch><type>16th</type></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type></note>
      <note><grace steal-time-following="50"/><pitch><step>G</step><octave>5</octave></pitch><type>eighth</type></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);
		const steps = timeline.getSteps();

		// D5 steals 25% of C5 (0..250ms); E5 steals 50% of C5's end (500..1000ms); C5 plays 250..500ms;
		// F5 plays 1000..2000ms; G5 steals 50% of A5 half (2000..3000ms); A5 plays 3000..4000ms.
		expect(timeline.getDurationBeats()).toBeCloseTo(4);
		expect(timeline.getDurationMs()).toBeCloseTo(4000);
		expect(
			steps.map((s) => ({
				startMs: s.startMs,
				endMs: s.endMs,
				started: s.started.map((n) => n.pitch),
			})),
		).toEqual([
			{ startMs: 0, endMs: 250, started: ['D/5'] },
			{ startMs: 250, endMs: 500, started: ['C/5'] },
			{ startMs: 500, endMs: 1000, started: ['E/5'] },
			{ startMs: 1000, endMs: 2000, started: ['F/5'] },
			{ startMs: 2000, endMs: 3000, started: ['G/5'] },
			{ startMs: 3000, endMs: 4000, started: ['A/5'] },
		]);
	});

	it('falls back to 65ms flick when grace timing attributes are absent and handles mixed runs and grace chords', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="120"/>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>half</type></note>
      <note><grace steal-time-previous="20"/><pitch><step>G</step><octave>5</octave></pitch><type>16th</type></note>
      <note><grace steal-time-following="20"/><pitch><step>A</step><octave>5</octave></pitch><type>16th</type></note>
      <note><grace/><chord/><pitch><step>C</step><octave>6</octave></pitch><type>16th</type></note>
      <note><grace/><pitch><step>B</step><octave>5</octave></pitch><type>16th</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);
		const steps = timeline.getSteps();

		// At 120 BPM (500ms/beat), 65ms = 0.13 beats.
		// First E5 (0..1000ms) loses 20% (200ms) to G5 -> 0..800ms, G5 at 800..1000ms.
		// A5+C6 grace chord steals 20% of second E5 (200ms) -> 1000..1200ms.
		// Unannotated B5 takes 65ms fallback -> 1200..1265ms.
		// Second E5 plays 1265..2000ms.
		expect(
			steps.map((s) => ({
				startMs: Math.round(s.startMs),
				endMs: Math.round(s.endMs),
				started: s.started.map((n) => n.pitch).sort(),
			})),
		).toEqual([
			{ startMs: 0, endMs: 800, started: ['E/5'] },
			{ startMs: 800, endMs: 1000, started: ['G/5'] },
			{ startMs: 1000, endMs: 1200, started: ['A/5', 'C/6'] },
			{ startMs: 1200, endMs: 1265, started: ['B/5'] },
			{ startMs: 1265, endMs: 2000, started: ['E/5'] },
		]);
	});

	it('clamps and scales over-100% steal-time percentages without exceeding the host note', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      <note><grace steal-time-following="60"/><pitch><step>D</step><octave>5</octave></pitch><type>16th</type></note>
      <note><grace steal-time-following="60"/><pitch><step>E</step><octave>5</octave></pitch><type>16th</type></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);
		const steps = timeline.getSteps();

		// Two 60% graces sum to 120% -> scaled proportionally to 50% each of the 2-beat half note.
		expect(timeline.getDurationBeats()).toBeCloseTo(2);
		expect(
			steps.map((s) => ({
				startMs: s.startMs,
				endMs: s.endMs,
				started: s.started.map((n) => n.pitch),
			})),
		).toEqual([
			{ startMs: 0, endMs: 1000, started: ['D/5'] },
			{ startMs: 1000, endMs: 2000, started: ['E/5'] },
		]);
	});

	it('honors per-staff <time number="..."> polymeters for empty measure lengths and swing pickup phase', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time number="1"><beats>3</beats><beat-type>8</beat-type></time>
        <time number="2"><beats>2</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <sound tempo="60"><swing><first>2</first><second>1</second><swing-type>eighth</swing-type></swing></sound>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
    </measure>
    <measure number="2"/>
  </part>
</score-partwise>`;
		const timeline = await readTimeline(xml);
		const bars = timeline.getBars();
		const steps = timeline.getSteps();

		// M1 has 1.5 played beats against the longest per-staff meter (staff 2's 2/4 = 2 beats),
		// so eighth-note 2:1 swing sees a 0.5-beat pickup phase: beat 0..0.5 is the off-beat (1/3 beat),
		// beat 0.5..1 is on-beat (2/3 beat), beat 1..1.5 is off-beat (1/3 beat) -> ends at 4/3 beats.
		expect(steps[0]?.endMs).toBeCloseTo((1 / 3) * 1000);
		expect(steps[1]?.endMs).toBeCloseTo(1000);
		expect(steps[2]?.endMs).toBeCloseTo((4 / 3) * 1000);
		// M2 is empty, so its length falls back to staff 2's 2/4 (2 beats, 2000ms at 60 BPM)
		// rather than staff 1's 3/8 (1500ms).
		expect((bars[1]?.endMs ?? 0) - (bars[1]?.startMs ?? 0)).toBeCloseTo(2000);
	});

	it('exposes note playback expressions and unrolls pedal events across repeats', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <barline location="left"><repeat direction="forward"/></barline>
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="60"/>
      <direction><direction-type><dynamics><f/></dynamics></direction-type></direction>
      <direction><direction-type><pedal type="start"/></direction-type></direction>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type><notations><slide type="start" number="1"/></notations></note>
      <direction><direction-type><pedal type="stop"/></direction-type></direction>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type><notations><slide type="stop" number="1"/><technical><bend><bend-alter>2</bend-alter></bend></technical></notations></note>
      <barline location="right"><repeat direction="backward"/></barline>
    </measure>
  </part>
</score-partwise>`;

		const timeline = await readTimeline(xml);
		const steps = timeline.getSteps();
		expect(steps).toHaveLength(4);
		expect(steps[0]?.started[0]?.expression.velocity).toBeCloseTo(0.75, 2);
		expect(steps[0]?.started[0]?.expression.pitchCurve.at(-1)).toEqual({
			offset: 1,
			semitones: 3,
		});
		expect(steps[1]?.started[0]?.expression.techniques).toContain('bend');
		expect(steps[1]?.started[0]?.expression.pitchCurve.at(-1)).toEqual({
			offset: 1,
			semitones: 2,
		});

		expect(timeline.getPedalEvents()).toEqual([
			{ partId: 'P1', beat: 0, timeMs: 0, pedal: 'damper', depth: 1 },
			{ partId: 'P1', beat: 2, timeMs: 2000, pedal: 'damper', depth: 0 },
			{ partId: 'P1', beat: 4, timeMs: 4000, pedal: 'damper', depth: 1 },
			{ partId: 'P1', beat: 6, timeMs: 6000, pedal: 'damper', depth: 0 },
		]);
	});

	it('keeps tied bend holds and releases on tab-only timelines even when tied frets are omitted', async () => {
		const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar Tab</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>3</beats><beat-type>4</beat-type></time>
        <clef><sign>TAB</sign><line>5</line></clef>
        <staff-details><staff-lines>6</staff-lines></staff-details>
      </attributes>
      <sound tempo="60"/>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>1</duration><tie type="start"/><type>quarter</type>
        <notations>
          <tied type="start"/>
          <technical><string>3</string><fret>7</fret><bend><bend-alter>2</bend-alter></bend></technical>
        </notations>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>1</duration><tie type="stop"/><tie type="start"/><type>quarter</type>
        <notations><tied type="stop"/><tied type="start"/></notations>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>1</duration><tie type="stop"/><type>quarter</type>
        <notations>
          <tied type="stop"/>
          <technical><bend><bend-alter>-2</bend-alter><release/></bend></technical>
        </notations>
      </note>
    </measure>
  </part>
</score-partwise>`;

		const timeline = await readTimeline(xml);
		const steps = timeline.getSteps();

		expect(steps).toHaveLength(3);
		expect(steps[0]?.started[0]?.pitch).toBe('D/4');
		expect(steps[0]?.started[0]?.expression.pitchCurve.at(-1)).toEqual({
			offset: 1,
			semitones: 2,
		});
		expect(steps[1]?.started).toEqual([]);
		expect(steps[1]?.sustained[0]?.expression.pitchCurve).toEqual([
			{ offset: 0, semitones: 2 },
			{ offset: 1, semitones: 2 },
		]);
		expect(steps[2]?.started).toEqual([]);
		expect(steps[2]?.sustained[0]?.expression.pitchCurve[0]).toEqual({
			offset: 0,
			semitones: 2,
		});
		expect(steps[2]?.sustained[0]?.expression.pitchCurve.at(-1)).toEqual({
			offset: 1,
			semitones: 0,
		});
		expect(steps[2]?.sustained[0]?.expression.techniques).toContain(
			'bend-release',
		);
	});

	it('holds a fermata by its shape in every part, then goes on at the tempo it left', async () => {
		const timeline = await readTimeline(
			partsOf(
				[
					`${SOUND_60}${note('C', 2)}${note('D', 2, '<fermata/>')}`,
					note('E', 4),
				],
				[`${note('C', 2)}${note('D', 1)}${note('E', 1)}`, note('G', 4)],
			),
		);

		// The half note lasts 1.75 times its two beats, all of it after the other part's last note.
		expect(
			timeline.getSteps().map(({ startMs, endMs }) => [startMs, endMs]),
		).toEqual([
			[0, 2000],
			[2000, 3000],
			[3000, 5500],
			[5500, 9500],
		]);
		expect(timeline.getBars()[1]?.startMs).toBe(5500);
		expect(timeline.beatsToMs(4)).toBe(timeline.getBars()[0]?.endMs ?? 0);
		expect(timeline.getDurationMs()).toBe(9500);
		expect(timeline.getDurationBeats()).toBe(8);
	});

	it('holds longer for a square fermata than an angled one, and holds a rest', async () => {
		const lengthOf = async (body: string) =>
			(await readTimeline(partsOf([`${SOUND_60}${body}`]))).getDurationMs();

		expect(await lengthOf(note('C', 4))).toBe(4000);
		expect(
			await lengthOf(note('C', 4, '<fermata>angled</fermata>')),
		).toBeCloseTo(5400);
		expect(
			await lengthOf(note('C', 4, '<fermata>square</fermata>')),
		).toBeCloseTo(9000);
		expect(
			await lengthOf(
				'<note><rest measure="yes"/><duration>4</duration><notations><fermata/></notations></note>',
			),
		).toBeCloseTo(7000);
	});

	it('holds a fermata on every pass of a repeat', async () => {
		const timeline = await readTimeline(
			partsOf([
				`${SOUND_60}${note('C', 4, '<fermata/>')}<barline location="right"><repeat direction="backward"/></barline>`,
			]),
		);
		expect(timeline.getBars()).toEqual([
			{ measureIndex: 0, startMs: 0, endMs: 7000 },
			{ measureIndex: 0, startMs: 7000, endMs: 14000 },
		]);
	});

	it('slows through a rit. onto the next tempo, the same however many parts print it', async () => {
		const quarters = ['C', 'D', 'E', 'F'].map((step) => note(step, 1)).join('');
		const opening = `${SOUND_60.replace('60', '120')}${words('rit.')}${quarters}`;
		const closing = `${SOUND_60}${note('G', 4)}`;
		const timeline = await readTimeline(
			partsOf(
				[opening, closing],
				[`${words('rit.')}${quarters}`, note('G', 4)],
			),
		);
		const lengths = timeline
			.getSteps()
			.slice(0, 4)
			.map((step) => step.endMs - step.startMs);

		expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
		expect(new Set(lengths).size).toBe(4);
		expect(timeline.getBars()[0]?.endMs).toBeCloseTo(4000 * Math.LN2);
		expect(timeline.getDurationMs()).toBeCloseTo(4000 * Math.LN2 + 4000);
	});

	it('plays an accel. to the end of its dashed line, and back at "a tempo"', async () => {
		const line = (type: string) =>
			`<direction><direction-type>${type === 'start' ? '<words>accel.</words>' : ''}</direction-type><direction-type><dashes type="${type}" number="1"/></direction-type></direction>`;
		const timeline = await readTimeline(
			partsOf([
				`${SOUND_60}${line('start')}${note('C', 4)}${line('stop')}`,
				note('D', 4),
				`${words('a tempo')}${note('E', 4)}`,
			]),
		);
		const [glide, reached, back] = timeline
			.getBars()
			.map((bar) => bar.endMs - bar.startMs);

		expect(glide).toBeCloseTo(12000 * Math.log(4 / 3));
		expect(reached).toBeCloseTo(3000);
		expect(back).toBeCloseTo(4000);
	});

	it('leaves the tempo to a <sound tempo> written with the word', async () => {
		const timeline = await readTimeline(
			partsOf([
				`${SOUND_60}${note('C', 4)}`,
				`<direction><direction-type><words>rit.</words></direction-type><sound tempo="40"/></direction>${note('D', 4)}`,
			]),
		);
		expect(timeline.getDurationMs()).toBe(10000);
	});

	it('keeps the music the same length around a gap inside a rit. with a fermata', async () => {
		const xml = partsOf([
			`${SOUND_60}${words('rit.')}${note('C', 4)}`,
			note('D', 4, '<fermata/>'),
			`${words('a tempo')}${note('E', 4)}`,
		]);
		const plain = await readTimeline(xml);
		const gapped = await readTimeline(xml, {
			gaps: [{ beforeMeasureIndex: 1, durationMs: 2500 }],
		});
		expect(gapped.getDurationMs()).toBeCloseTo(plain.getDurationMs() + 2500, 6);
		expect(gapped.getBars()[2]?.startMs).toBeCloseTo(
			(plain.getBars()[1]?.startMs ?? 0) + 2500,
			6,
		);
	});

	it('emits sounding pitch for a chromatically transposing instrument (Bb clarinet)', async () => {
		const xml = partsOf([
			`<attributes><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>${note('C', 4)}`,
		]);
		const timeline = await readTimeline(xml);
		expect(
			timeline.getSteps().map((step) => step.started.map((n) => n.pitch)),
		).toEqual([['Bb/3']]);
	});

	it('emits sounding pitch for an octave-transposing instrument (guitar)', async () => {
		const xml = partsOf([
			`<attributes><transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose></attributes>${note('C', 4)}`,
		]);
		const timeline = await readTimeline(xml);
		expect(
			timeline.getSteps().map((step) => step.started.map((n) => n.pitch)),
		).toEqual([['C/3']]);
	});

	it('applies a mid-measure <transpose> change to subsequent notes only', async () => {
		const xml = partsOf([
			`${note('C', 2)}<attributes><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>${note('C', 2)}`,
		]);
		const timeline = await readTimeline(xml);
		expect(
			timeline.getSteps().map((step) => step.started.map((n) => n.pitch)),
		).toEqual([['C/4'], ['Bb/3']]);
	});

	it('keeps written pitch for a non-transposing part', async () => {
		const xml = partsOf([note('C', 4)]);
		const timeline = await readTimeline(xml);
		expect(
			timeline.getSteps().map((step) => step.started.map((n) => n.pitch)),
		).toEqual([['C/4']]);
	});

	it('sounds written notes under measure-repeat, beat-repeat, and slash styles while keeping multi-measure rests silent', async () => {
		const quarters = (step: string) =>
			Array.from(
				{ length: 4 },
				() =>
					`<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>`,
			).join('');

		const measureRepeatXml = partsOf([
			quarters('C'),
			`<attributes><measure-style><measure-repeat type="start">1</measure-repeat></measure-style></attributes>${quarters('C')}`,
			quarters('C'),
			`<attributes><measure-style><measure-repeat type="stop"/></measure-style></attributes>${quarters('G')}`,
			quarters('A'),
		]);
		const measureRepeat = await readTimeline(measureRepeatXml);
		const measureRepeatStarted = measureRepeat
			.getSteps()
			.flatMap((step) => step.started.map((n) => n.pitch));
		expect(measureRepeatStarted).toHaveLength(20);
		expect(measureRepeatStarted).toEqual([
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'G/4',
			'G/4',
			'G/4',
			'G/4',
			'A/4',
			'A/4',
			'A/4',
			'A/4',
		]);

		const slashXml = partsOf([
			quarters('C'),
			`<attributes><measure-style><slash type="start"/></measure-style></attributes>${quarters('D')}`,
			`<attributes><measure-style><slash type="stop"/></measure-style></attributes>${quarters('E')}`,
		]);
		const slash = await readTimeline(slashXml);
		const slashStarted = slash
			.getSteps()
			.flatMap((step) => step.started.map((n) => n.pitch));
		expect(slashStarted).toHaveLength(12);
		expect(slashStarted).toEqual([
			'C/4',
			'C/4',
			'C/4',
			'C/4',
			'D/4',
			'D/4',
			'D/4',
			'D/4',
			'E/4',
			'E/4',
			'E/4',
			'E/4',
		]);

		const beatRepeatXml = partsOf([
			`<attributes><measure-style><beat-repeat type="start"/></measure-style></attributes>${quarters('F')}`,
			`<attributes><measure-style><beat-repeat type="stop"/></measure-style></attributes>${quarters('G')}`,
		]);
		const beatRepeat = await readTimeline(beatRepeatXml);
		const beatRepeatStarted = beatRepeat
			.getSteps()
			.flatMap((step) => step.started.map((n) => n.pitch));
		expect(beatRepeatStarted).toEqual([
			'F/4',
			'F/4',
			'F/4',
			'F/4',
			'G/4',
			'G/4',
			'G/4',
			'G/4',
		]);

		const multiRestXml = partsOf([
			'<attributes><measure-style><multiple-rest>2</multiple-rest></measure-style></attributes><note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>',
			'<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>',
			quarters('C'),
		]);
		const multiRest = await readTimeline(multiRestXml);
		const multiRestStarted = multiRest
			.getSteps()
			.flatMap((step) => step.started.map((n) => n.pitch));
		expect(multiRestStarted).toEqual(['C/4', 'C/4', 'C/4', 'C/4']);
	});

	it('does not back-jump on a lone volta ending without a backward repeat', async () => {
		const xml = scoreOf([
			{ pitch: 'C', extra: '<sound tempo="60"/>' },
			{
				pitch: 'D',
				leftBarline: '<ending number="2" type="start"/>',
				rightBarline: '<ending number="2" type="discontinue"/>',
			},
			{ pitch: 'E' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2,
		]);
	});

	it('keeps a volta grouped when the 1st ending stops one measure before its backward repeat', async () => {
		const xml = scoreOf([
			{
				pitch: 'C',
				leftBarline:
					'<bar-style>heavy-light</bar-style><repeat direction="forward"/>',
				extra: '<sound tempo="60"/>',
			},
			{ pitch: 'D' },
			{
				pitch: 'E',
				leftBarline: '<ending number="1" type="start"/>',
				rightBarline: '<ending number="1" type="stop"/>',
			},
			{
				pitch: 'F',
				rightBarline:
					'<bar-style>light-heavy</bar-style><repeat direction="backward"/>',
			},
			{
				pitch: 'G',
				leftBarline: '<ending number="2" type="start"/>',
				rightBarline: '<ending number="2" type="stop"/>',
			},
			{ pitch: 'A' },
		]);
		const timeline = await readTimeline(xml);

		expect(timeline.getBars().map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 3, 0, 1, 4, 5,
		]);
	});

	it('preserves standard single-measure and multi-measure 1st/2nd ending playback', async () => {
		const single = scoreOf([
			{
				pitch: 'C',
				leftBarline: '<repeat direction="forward"/>',
				extra: '<sound tempo="60"/>',
			},
			{
				pitch: 'D',
				leftBarline: '<ending number="1" type="start"/>',
				rightBarline:
					'<ending number="1" type="stop"/><repeat direction="backward"/>',
			},
			{
				pitch: 'E',
				leftBarline: '<ending number="2" type="start"/>',
				rightBarline: '<ending number="2" type="discontinue"/>',
			},
			{ pitch: 'F' },
		]);
		expect(
			(await readTimeline(single)).getBars().map((bar) => bar.measureIndex),
		).toEqual([0, 1, 0, 2, 3]);

		const multi = scoreOf([
			{
				pitch: 'C',
				leftBarline: '<repeat direction="forward"/>',
				extra: '<sound tempo="60"/>',
			},
			{
				pitch: 'D',
				leftBarline: '<ending number="1" type="start"/>',
			},
			{
				pitch: 'E',
				rightBarline:
					'<ending number="1" type="stop"/><repeat direction="backward"/>',
			},
			{
				pitch: 'F',
				leftBarline: '<ending number="2" type="start"/>',
				rightBarline: '<ending number="2" type="stop"/>',
			},
			{ pitch: 'G' },
		]);
		expect(
			(await readTimeline(multi)).getBars().map((bar) => bar.measureIndex),
		).toEqual([0, 1, 2, 0, 3, 4]);
	});

	it('mutes print-object="no" notes while keeping their timeline beat slot', async () => {
		const xml = partsOf([
			`${SOUND_60}<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><lyric number="1"><text>G</text></lyric></note>` +
				`<note print-object="no"><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><lyric number="1"><text>AInvis</text></lyric></note>` +
				`<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><lyric number="1"><text>B</text></lyric></note>` +
				`<note><rest/><duration>1</duration><voice>1</voice><type>quarter</type></note>`,
		]);
		const timeline = await readTimeline(xml);

		expect(
			timeline.getSteps().map((step) => ({
				startMs: step.startMs,
				endMs: step.endMs,
				started: step.started.map((n) => n.pitch),
				sustained: step.sustained.map((n) => n.pitch),
			})),
		).toEqual([
			{ startMs: 0, endMs: 1000, started: ['G/4'], sustained: [] },
			{ startMs: 1000, endMs: 2000, started: [], sustained: [] },
			{ startMs: 2000, endMs: 3000, started: ['B/4'], sustained: [] },
			{ startMs: 3000, endMs: 4000, started: [], sustained: [] },
		]);
	});

	it('keeps visible notes sounding when sharing a beat with a print-object="no" note', async () => {
		const xml = partsOf([
			`${SOUND_60}<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>` +
				`<note print-object="no"><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>` +
				`<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>` +
				`<note print-object="no"><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>` +
				`<note><rest/><duration>1</duration><voice>1</voice><type>quarter</type></note>` +
				`<backup><duration>4</duration></backup>` +
				`<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type></note>` +
				`<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>quarter</type></note>` +
				`<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>2</voice><type>half</type></note>`,
		]);
		const timeline = await readTimeline(xml);

		expect(
			timeline.getSteps().map((step) => ({
				startMs: step.startMs,
				started: step.started.map((n) => n.pitch).sort(),
				sustained: step.sustained.map((n) => n.pitch).sort(),
			})),
		).toEqual([
			{ startMs: 0, started: ['C/4', 'G/4'], sustained: [] },
			{ startMs: 1000, started: ['D/4'], sustained: [] },
			{ startMs: 2000, started: ['B/4', 'E/4'], sustained: [] },
			{ startMs: 3000, started: [], sustained: ['E/4'] },
		]);
	});
});

const SOUND_60 = '<sound tempo="60"/>';

const words = (text: string) =>
	`<direction><direction-type><words>${text}</words></direction-type></direction>`;

const note = (step: string, beats: number, notations = '') =>
	`<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${beats}</duration>${
		notations ? `<notations>${notations}</notations>` : ''
	}</note>`;

function partsOf(...parts: string[][]): string {
	const ids = parts.map((_, i) => `P${i + 1}`);
	const attributes =
		'<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
	return `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list>${ids.map((id) => `<score-part id="${id}"><part-name>${id}</part-name></score-part>`).join('')}</part-list>
  ${parts
		.map(
			(bodies, p) =>
				`<part id="${ids[p]}">${bodies
					.map(
						(body, i) =>
							`<measure number="${i + 1}">${i === 0 ? attributes : ''}${body}</measure>`,
					)
					.join('')}</part>`,
		)
		.join('')}
</score-partwise>`;
}

interface MeasureSpec {
	pitch: string;
	leftBarline?: string;
	rightBarline?: string;
	extra?: string;
}

const whole = (step: string) =>
	`<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`;

function scoreOf(measures: MeasureSpec[]): string {
	const body = measures
		.map((m, i) => {
			const attrs =
				i === 0
					? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
					: '';
			const left = m.leftBarline
				? `<barline location="left">${m.leftBarline}</barline>`
				: '';
			const right = m.rightBarline
				? `<barline location="right">${m.rightBarline}</barline>`
				: '';
			return `<measure number="${i + 1}">${left}${attrs}${m.extra ?? ''}${whole(m.pitch)}${right}</measure>`;
		})
		.join('');
	return `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">${body}</part>
</score-partwise>`;
}
