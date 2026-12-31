import { describe, expect, it } from 'bun:test';
import { type Config, resolveConfig } from './config';
import { DefaultScoreParser } from './default-score-parser';
import { readTimeline } from './read-timeline';
import { renderedScore } from './render-harness';
import { snapshotConfig } from './snapshot-config';
import { SnapshotMismatchError } from './snapshot-mismatch-error';
import { SnapshotReader } from './snapshot-reader';
import { normalizeStaffFilter, StavePlan } from './stave-plan';

describe('StavePlan staffFilter', () => {
	it('filters parts and 1-based staves via include and exclude', async () => {
		const doc = await parse(MULTI_PART_XML);
		const [p1, p2, p3, p4] = doc.score.parts;
		if (!p1 || !p2 || !p3 || !p4) {
			throw new Error('missing parts');
		}

		const rhOnly = new StavePlan({
			showTabs: true,
			showNotation: true,
			staffFilter: { include: [{ partId: 'P4', staves: [1] }] },
		});
		expect(rhOnly.visibleNumbers(p1)).toEqual([]);
		expect(rhOnly.visibleNumbers(p2)).toEqual([]);
		expect(rhOnly.visibleNumbers(p3)).toEqual([]);
		expect(rhOnly.visibleNumbers(p4)).toEqual(['1']);
		expect(rhOnly.partSymbolOf(p4)).toBeNull();

		const excludeOneHand = new StavePlan({
			showTabs: true,
			showNotation: true,
			staffFilter: { exclude: ['P1', { partId: 'P4', staves: [2] }] },
		});
		expect(excludeOneHand.visibleNumbers(p1)).toEqual([]);
		expect(excludeOneHand.visibleNumbers(p2)).toEqual(['1']);
		expect(excludeOneHand.visibleNumbers(p3)).toEqual(['1']);
		expect(excludeOneHand.visibleNumbers(p4)).toEqual(['1']);

		const combined = new StavePlan({
			showTabs: true,
			showNotation: true,
			staffFilter: {
				include: ['P2', 'P4'],
				exclude: [{ partId: 'P4', staves: [1] }],
			},
		});
		expect(combined.visibleNumbers(p2)).toEqual(['1']);
		expect(combined.visibleNumbers(p4)).toEqual(['2']);
	});

	it('composes staffFilter with showTabs and showNotation', async () => {
		const doc = await parse(GUITAR_NOTATION_TAB_XML);
		const [guitar, bass] = doc.score.parts;
		if (!guitar || !bass) {
			throw new Error('missing parts');
		}

		const guitarNoTab = new StavePlan({
			showTabs: false,
			showNotation: true,
			staffFilter: { include: ['P1'] },
		});
		expect(guitarNoTab.visibleNumbers(guitar)).toEqual(['1']);
		expect(guitarNoTab.visibleNumbers(bass)).toEqual([]);

		const guitarTabStaffOnly = new StavePlan({
			showTabs: false,
			showNotation: true,
			staffFilter: { include: [{ partId: 'P1', staves: [2] }] },
		});
		expect(guitarTabStaffOnly.visibleNumbers(guitar)).toEqual([]);

		const notationOffKeepGuitar = new StavePlan({
			showTabs: true,
			showNotation: false,
			staffFilter: { include: ['P1'] },
		});
		expect(notationOffKeepGuitar.visibleNumbers(guitar)).toEqual(['2']);
		expect(notationOffKeepGuitar.visibleNumbers(bass)).toEqual([]);
	});

	it('drops collapsed part-group connectors and adjusts remaining spans', async () => {
		const doc = await parse(MULTI_PART_XML);
		const parts = doc.score.parts;
		const woodwinds = {
			fromPart: 0,
			toPart: 2,
			symbol: 'bracket' as const,
			depth: 0,
			name: 'Woodwinds',
			abbreviation: null,
		};

		const hideFirst = new StavePlan({
			showTabs: true,
			showNotation: true,
			staffFilter: { exclude: ['P1'] },
		});
		expect(hideFirst.activeGroupSpan(parts, woodwinds)).toEqual({
			fromPart: 1,
			toPart: 2,
		});

		const loneMember = new StavePlan({
			showTabs: true,
			showNotation: true,
			staffFilter: { include: ['P2'] },
		});
		expect(loneMember.activeGroupSpan(parts, woodwinds)).toBeNull();
		expect(loneMember.systemSymbol(parts, [woodwinds])).toBeNull();
		expect(loneMember.systemOverhang(parts, [woodwinds])).toBe(0);
	});
});

describe('grand-staff RH/LH isolation', () => {
	it('isolates right hand or left hand cleanly with cross-staff beams, slurs, ties, and arpeggios', async () => {
		const doc = await parse(GRAND_STAFF_XML);

		const full = await renderedScore(doc);
		const rh = await renderedScore(doc, {
			staffFilter: { include: [{ partId: 'P1', staves: [1] }] },
		});
		const lh = await renderedScore(doc, {
			staffFilter: { include: [{ partId: 'P1', staves: [2] }] },
		});

		expect(full.score.getParts()[0]?.getMeasures()[0]?.getStaves().length).toBe(
			2,
		);
		expect(rh.score.getParts()[0]?.getMeasures()[0]?.getStaves().length).toBe(
			1,
		);
		expect(lh.score.getParts()[0]?.getMeasures()[0]?.getStaves().length).toBe(
			1,
		);

		const fullPitches = full.score
			.getElements()
			.notes()
			.map((n) => n.getPitch())
			.sort();
		const rhPitches = rh.score
			.getElements()
			.notes()
			.map((n) => n.getPitch())
			.sort();
		const lhPitches = lh.score
			.getElements()
			.notes()
			.map((n) => n.getPitch())
			.sort();

		expect(rhPitches).toEqual(['C/3', 'C/5', 'E/5']);
		expect(lhPitches).toEqual(['C/3', 'C/3', 'G/2', 'G/3']);
		expect([...rhPitches, ...lhPitches].sort()).toEqual(fullPitches);

		const fullOps = full.stage.engravings.at(-1)?.ops ?? [];
		const rhOps = rh.stage.engravings.at(-1)?.ops ?? [];
		const lhOps = lh.stage.engravings.at(-1)?.ops ?? [];
		const hasElement = (ops: typeof rhOps, kind: string) =>
			ops.some((op) => op.element?.kind === kind);
		expect(hasElement(fullOps, 'staveconnector')).toBe(true);
		expect(hasElement(rhOps, 'staveconnector')).toBe(false);
		expect(hasElement(lhOps, 'staveconnector')).toBe(false);

		expect(hasElement(rhOps, 'beam')).toBe(true);
		expect(hasElement(lhOps, 'beam')).toBe(true);
	});
});

describe('multi-part filtering, labels, and cursor steps', () => {
	it('shrinks label indent when a wide-named part is hidden and keeps remaining labels aligned', async () => {
		const doc = await parse(MULTI_PART_XML);

		const full = await renderedScore(doc, { showPartLabels: true });
		const filtered = await renderedScore(doc, {
			showPartLabels: true,
			staffFilter: { exclude: ['P1'] },
		});

		const fullMeasureX = full.score
			.getParts()[1]
			?.getMeasures()[0]
			?.getStaves()[0]
			?.getRect().x;
		const filteredMeasureX = filtered.score
			.getParts()[1]
			?.getMeasures()[0]
			?.getStaves()[0]
			?.getRect().x;

		expect(fullMeasureX).toBeDefined();
		expect(filteredMeasureX).toBeDefined();
		expect(filteredMeasureX as number).toBeLessThan(fullMeasureX as number);

		const drawnTexts = (filtered.stage.engravings.at(-1)?.ops ?? [])
			.filter((op) => op.call.kind === 'fillText')
			.map((op) => (op.call.kind === 'fillText' ? op.call.text : ''));
		expect(drawnTexts).not.toContain('Contrabassoon Soloist');
		expect(drawnTexts).toContain('Flute');
		expect(drawnTexts).toContain('Oboe');
		expect(drawnTexts).toContain('Piano');
		expect(drawnTexts).toContain('Woodwinds');
	});

	it('omits hidden parts and staves from cursor steps and pedals', async () => {
		const doc = await parse(MULTI_PART_XML);

		const filtered = await renderedScore(doc, {
			staffFilter: { include: ['P2', { partId: 'P4', staves: [1] }] },
		});

		const activePitchesByStep = filtered.score
			.getSequence()
			.getSteps()
			.map((step) =>
				step.active
					.map((n) => `${n.getMeasure().getPart().getId()}:${n.getPitch()}`)
					.sort(),
			);
		expect(activePitchesByStep).toEqual([
			['P2:C/5', 'P4:G/4'],
			['P2:D/5', 'P4:G/4'],
		]);

		const fluteOnly = await renderedScore(doc, {
			staffFilter: { include: ['P2'] },
		});
		expect(fluteOnly.score.getSequence().getPedalEvents()).toEqual([]);

		const pianoOnly = await renderedScore(doc, {
			staffFilter: { include: [{ partId: 'P4', staves: [1] }] },
		});
		expect(
			pianoOnly.score
				.getSequence()
				.getPedalEvents()
				.map((p) => p.partId),
		).toEqual(['P4', 'P4']);
	});

	it('handles an empty visibility filter cleanly without throwing', async () => {
		const doc = await parse(MULTI_PART_XML);
		const empty = await renderedScore(doc, {
			staffFilter: { include: [] },
		});
		expect(empty.score.getElements().notes()).toEqual([]);
		expect(empty.score.getSequence().getPedalEvents()).toEqual([]);

		const timeline = await readTimeline(doc, {
			staffFilter: { include: [] },
		});
		expect(timeline.getSteps().every((s) => s.started.length === 0)).toBe(true);
		expect(timeline.getPedalEvents()).toEqual([]);
	});
});

describe('readTimeline staffFilter parity', () => {
	it('returns full score when omitted and filters notes and pedals when passed', async () => {
		const fullTimeline = await readTimeline(MULTI_PART_XML);
		const fullParts = new Set(
			fullTimeline.getSteps().flatMap((s) => s.started.map((n) => n.partId)),
		);
		expect([...fullParts].sort()).toEqual(['P1', 'P2', 'P3', 'P4']);
		expect(new Set(fullTimeline.getPedalEvents().map((p) => p.partId))).toEqual(
			new Set(['P1', 'P4']),
		);

		const filter: Partial<Config> = {
			staffFilter: { include: ['P2', { partId: 'P4', staves: [1] }] },
		};
		const filteredTimeline = await readTimeline(MULTI_PART_XML, filter);
		const rendered = await renderedScore(await parse(MULTI_PART_XML), filter);

		expect(filteredTimeline.getDurationMs()).toBe(fullTimeline.getDurationMs());
		expect(
			filteredTimeline.getSteps().map((s) => ({
				startMs: s.startMs,
				endMs: s.endMs,
				notes: [...s.started, ...s.sustained]
					.map((n) => `${n.partId}:${n.pitch}`)
					.sort(),
			})),
		).toEqual(
			rendered.score
				.getSequence()
				.getSteps()
				.map((s) => ({
					startMs: s.startMs,
					endMs: s.endMs,
					notes: s.active
						.map((n) => `${n.getMeasure().getPart().getId()}:${n.getPitch()}`)
						.sort(),
				})),
		);
		expect(filteredTimeline.getPedalEvents().map((p) => p.partId)).toEqual([
			'P4',
			'P4',
		]);

		const fluteTimeline = await readTimeline(MULTI_PART_XML, {
			staffFilter: { include: ['P2'] },
		});
		expect(fluteTimeline.getPedalEvents()).toEqual([]);
		expect(
			fluteTimeline.getSteps().flatMap((s) => s.started.map((n) => n.pitch)),
		).toEqual(['C/5', 'D/5']);
	});

	it('isolates piano RH and LH identically in readTimeline and rendered Score', async () => {
		const rhConfig: Partial<Config> = {
			staffFilter: { include: [{ partId: 'P1', staves: [1] }] },
		};
		const lhConfig: Partial<Config> = {
			staffFilter: { include: [{ partId: 'P1', staves: [2] }] },
		};

		const [rhTimeline, lhTimeline, rhRendered, lhRendered] = await Promise.all([
			readTimeline(GRAND_STAFF_XML, rhConfig),
			readTimeline(GRAND_STAFF_XML, lhConfig),
			renderedScore(await parse(GRAND_STAFF_XML), rhConfig),
			renderedScore(await parse(GRAND_STAFF_XML), lhConfig),
		]);

		const timelinePitches = (t: typeof rhTimeline) =>
			t
				.getSteps()
				.flatMap((s) => s.started.map((n) => n.pitch))
				.sort();
		const renderedPitches = (r: typeof rhRendered) =>
			r.score
				.getElements()
				.notes()
				.map((n) => n.getPitch())
				.filter((p): p is string => p !== null)
				.sort();

		expect(timelinePitches(rhTimeline)).toEqual(renderedPitches(rhRendered));
		expect(timelinePitches(lhTimeline)).toEqual(renderedPitches(lhRendered));
	});

	it('composes showTabs/showNotation with staffFilter in readTimeline', async () => {
		const tabOnlyGuitar = await readTimeline(GUITAR_NOTATION_TAB_XML, {
			showNotation: false,
			staffFilter: { include: ['P1'] },
		});
		expect(
			tabOnlyGuitar
				.getSteps()
				.flatMap((s) => s.started.map((n) => `${n.partId}:${n.pitch}`)),
		).toEqual(['P1:E/4']);

		const hiddenTabStaff = await readTimeline(GUITAR_NOTATION_TAB_XML, {
			showTabs: false,
			staffFilter: { include: [{ partId: 'P1', staves: [2] }] },
		});
		expect(hiddenTabStaff.getSteps().flatMap((s) => s.started)).toEqual([]);
	});
});

describe('SnapshotConfig staffFilter', () => {
	it('omits staffFilter when null or no-op and canonicalizes equivalent filters identically', () => {
		const base = snapshotConfig(resolveConfig());
		expect('staffFilter' in base).toBe(false);
		expect(snapshotConfig(resolveConfig({ staffFilter: {} }))).toEqual(base);
		expect(
			snapshotConfig(resolveConfig({ staffFilter: { exclude: [] } })),
		).toEqual(base);

		const a = snapshotConfig(
			resolveConfig({
				staffFilter: {
					include: ['P2', { partId: 'P1', staves: [2, 1, 2] }],
					exclude: [{ partId: 'P3', staves: [2] }],
				},
			}),
		);
		const b = snapshotConfig(
			resolveConfig({
				staffFilter: {
					include: [{ partId: 'P1', staves: [1, 2] }, { partId: 'P2' }],
					exclude: [{ partId: 'P3', staves: [2] }],
				},
			}),
		);
		expect(JSON.stringify(a)).toBe(JSON.stringify(b));
		expect(a.staffFilter).toEqual({
			include: [{ partId: 'P1', staves: [1, 2] }, { partId: 'P2' }],
			exclude: [{ partId: 'P3', staves: [2] }],
		});
		expect(normalizeStaffFilter({ include: [] })).toEqual({ include: [] });
	});

	it('rejects a snapshot whose staffFilter differs from render config', async () => {
		const doc = await parse(GRAND_STAFF_XML);
		const rh = await renderedScore(doc, {
			staffFilter: { include: [{ partId: 'P1', staves: [1] }] },
		});
		const snapshot = rh.score.snapshot();

		expect(() =>
			new SnapshotReader(
				resolveConfig({
					staffFilter: { include: [{ partId: 'P1', staves: [1] }] },
				}),
			).check(snapshot),
		).not.toThrow();

		expect(() =>
			new SnapshotReader(
				resolveConfig({
					staffFilter: { include: [{ partId: 'P1', staves: [2] }] },
				}),
			).check(snapshot),
		).toThrow(SnapshotMismatchError);

		expect(() => new SnapshotReader(resolveConfig()).check(snapshot)).toThrow(
			SnapshotMismatchError,
		);
	});
});

function parse(xml: string) {
	return new DefaultScoreParser().parse(xml);
}

const GRAND_STAFF_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <part-group type="start" number="1">
      <group-symbol>brace</group-symbol>
    </part-group>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
    <part-group type="stop" number="1"/>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="below">
        <direction-type><pedal type="start" line="yes"/></direction-type>
        <staff>2</staff>
      </direction>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>eighth</type>
        <staff>1</staff>
        <beam number="1">begin</beam>
        <notations>
          <slur type="start" number="1"/>
          <arpeggiate number="1" unbroken="yes"/>
        </notations>
      </note>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>eighth</type>
        <staff>1</staff>
        <beam number="1">continue</beam>
      </note>
      <note>
        <pitch><step>G</step><octave>3</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>eighth</type>
        <staff>2</staff>
        <beam number="1">continue</beam>
      </note>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>eighth</type>
        <staff>2</staff>
        <beam number="1">end</beam>
        <notations>
          <slur type="stop" number="1"/>
          <tied type="start"/>
        </notations>
      </note>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>4</duration>
        <voice>1</voice>
        <type>half</type>
        <staff>1</staff>
        <notations>
          <tied type="stop"/>
          <non-arpeggiate type="top" number="1"/>
        </notations>
      </note>
      <backup><duration>8</duration></backup>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>4</duration>
        <voice>2</voice>
        <type>half</type>
        <staff>2</staff>
        <notations>
          <arpeggiate number="1" unbroken="yes"/>
        </notations>
      </note>
      <note>
        <pitch><step>G</step><octave>2</octave></pitch>
        <duration>4</duration>
        <voice>2</voice>
        <type>half</type>
        <staff>2</staff>
        <notations>
          <non-arpeggiate type="bottom" number="1"/>
        </notations>
      </note>
      <direction placement="below">
        <direction-type><pedal type="stop" line="yes"/></direction-type>
        <staff>2</staff>
      </direction>
    </measure>
  </part>
</score-partwise>`;

const MULTI_PART_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <part-group type="start" number="1">
      <group-name>Woodwinds</group-name>
      <group-symbol>bracket</group-symbol>
    </part-group>
    <score-part id="P1"><part-name>Contrabassoon Soloist</part-name></score-part>
    <score-part id="P2"><part-name>Flute</part-name></score-part>
    <score-part id="P3"><part-name>Oboe</part-name></score-part>
    <part-group type="stop" number="1"/>
    <score-part id="P4"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="below">
        <direction-type><pedal type="start" line="yes"/></direction-type>
      </direction>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
      <direction placement="below">
        <direction-type><pedal type="stop" line="yes"/></direction-type>
      </direction>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
    </measure>
  </part>
  <part id="P3">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
  <part id="P4">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="below">
        <direction-type><pedal type="start" line="yes"/></direction-type>
        <staff>2</staff>
      </direction>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
      <direction placement="below">
        <direction-type><pedal type="stop" line="yes"/></direction-type>
        <staff>2</staff>
      </direction>
    </measure>
  </part>
</score-partwise>`;

const GUITAR_NOTATION_TAB_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Guitar</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>TAB</sign><line>5</line></clef>
        <staff-details number="2"><staff-lines>6</staff-lines></staff-details>
      </attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>4</duration>
        <voice>2</voice>
        <type>whole</type>
        <staff>2</staff>
        <notations><technical><string>1</string><fret>0</fret></technical></notations>
      </note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
