import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('technical annotation collision clearance', () => {
	it('lifts above-stave Slap/Pop labels clear of upward beams on a standard bass staff', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">begin</beam><notations><technical><other-technical>Slap</other-technical></technical></notations></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">continue</beam><notations><technical><other-technical>Pop</other-technical></technical></notations></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">continue</beam></note>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">end</beam></note>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem><notations><technical><other-technical>Ctrl</other-technical></technical></notations></note>
      <note><rest/><duration>2</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const beams = findBeamBounds(ops);
		expect(beams.length).toBeGreaterThan(0);
		const beamTop = Math.min(...beams.map((b) => b.y));

		const slap = must(findTextOps(ops, 'Slap')[0]);
		const pop = must(findTextOps(ops, 'Pop')[0]);
		const ctrl = must(findTextOps(ops, 'Ctrl')[0]);

		expect(slap.bottom).toBeLessThan(beamTop);
		expect(pop.bottom).toBeLessThan(beamTop);
		// Control: the unbeamed low E2 stays closer to the stave than the beam-lifted Slap.
		expect(ctrl.top).toBeGreaterThan(slap.top);
	});

	it('pushes below-stave technical annotations clear of downward beams', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">begin</beam><notations><technical><other-technical placement="below">Slap</other-technical></technical></notations></note>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>down</stem><beam number="1">end</beam><notations><technical><other-technical placement="below">Pop</other-technical></technical></notations></note>
      <note><rest/><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
</score-partwise>`;
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const beams = findBeamBounds(ops);
		expect(beams.length).toBeGreaterThan(0);
		const beamBottom = Math.max(...beams.map((b) => b.y + b.h));

		const slap = must(findTextOps(ops, 'Slap')[0]);
		const pop = must(findTextOps(ops, 'Pop')[0]);

		expect(slap.top).toBeGreaterThan(beamBottom);
		expect(pop.top).toBeGreaterThan(beamBottom);
	});

	it('separates a below-staff dynamic on a notation staff from above-staff P.M. on the TAB staff below', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>
        <clef number="2"><sign>TAB</sign><line>5</line></clef>
        <staff-details number="2">
          <staff-lines>6</staff-lines>
          <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
          <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
          <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
          <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
          <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
          <staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
        </staff-details>
      </attributes>
      <direction placement="below">
        <direction-type><dynamics><f/></dynamics></direction-type>
        <staff>1</staff>
      </direction>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>half</type><staff>2</staff><notations><technical><string>6</string><fret>0</fret><other-technical>P.M.</other-technical></technical></notations></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>half</type><staff>2</staff><notations><technical><string>6</string><fret>3</fret><other-technical>P.M.</other-technical></technical></notations></note>
    </measure>
  </part>
</score-partwise>`;
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc, { width: 620 });
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const pm = must(findTextOps(ops, 'P.M.')[0]);
		const dyn = must(
			ops.flatMap((op) =>
				op.call.kind === 'fillText' &&
				op.call.text === '\uE522' &&
				op.bounds !== null
					? [
							{
								top: op.bounds.y,
								bottom: op.bounds.y + op.bounds.h,
							},
						]
					: [],
			)[0],
		);
		expect(dyn.bottom).toBeLessThan(pm.top);
	});

	it('pins TAB Slap/Pop annotations onto one uniform baseline clearly above the top TAB line and string-1 frets', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>TAB</sign><line>5</line></clef>
        <staff-details>
          <staff-lines>4</staff-lines>
          <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>1</tuning-octave></staff-tuning>
          <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>1</tuning-octave></staff-tuning>
          <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
          <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
        </staff-details>
      </attributes>
      <note><pitch><step>E</step><octave>1</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notations><technical><string>4</string><fret>0</fret><other-technical>Slap</other-technical></technical></notations></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notations><technical><string>1</string><fret>0</fret><other-technical>Pop</other-technical></technical></notations></note>
      <note><pitch><step>A</step><octave>1</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><notations><technical><string>3</string><fret>0</fret><other-technical>Vib</other-technical></technical><ornaments><wavy-line type="start"/></ornaments></notations></note>
      <note><rest/><duration>1</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const slap = must(findTextOps(ops, 'Slap')[0]);
		const pop = must(findTextOps(ops, 'Pop')[0]);
		const vib = must(findTextOps(ops, 'Vib')[0]);

		expect(slap.bottom).toBe(pop.bottom);
		// Clearance keeps labels off top-string fret digits that extend above line 0.
		const topTabLine = Math.min(...findStaffLineYs(ops));
		expect(slap.bottom).toBeLessThan(topTabLine - 10);
		expect(vib.bottom).toBeLessThan(slap.bottom);
	});

	it('lifts fingering numbers cleanly above an authoritative slur spanning a beam', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">begin</beam><notations><slur type="start" placement="above"/><technical><fingering>2</fingering></technical></notations></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">continue</beam><notations><technical><fingering>3</fingering></technical></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">continue</beam><notations><technical><fingering>5</fingering></technical></notations></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><stem>up</stem><beam number="1">end</beam><notations><slur type="stop"/><technical><fingering>2</fingering></technical></notations></note>
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;
		const doc = new MDOMParser().parseFromString(xml);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		const digits = [
			...findTextOps(ops, '2'),
			...findTextOps(ops, '3'),
			...findTextOps(ops, '5'),
		];
		expect(digits).toHaveLength(4);
		const slurBounds = ops
			.filter(
				(
					op,
				): op is typeof op & {
					bounds: NonNullable<typeof op.bounds>;
				} => op.element?.kind === 'slur' && op.bounds !== null,
			)
			.map((op) => op.bounds);
		expect(slurBounds.length).toBeGreaterThan(0);
		const slurTop = Math.min(...slurBounds.map((b) => b.y));
		const f2s = findTextOps(ops, '2');
		const f3 = must(findTextOps(ops, '3')[0]);
		const f5 = must(findTextOps(ops, '5')[0]);
		// Interior digits sit above the slur apex; endpoint digits hug the lower slur ends.
		expect(f3.top).toBeLessThan(slurTop);
		expect(f5.top).toBeLessThan(slurTop);
		expect(Math.max(f3.top, f5.top)).toBeLessThan(
			Math.min(...f2s.map((d) => d.top)),
		);
	});
});

function must<T>(value: T | undefined | null): T {
	if (value === undefined || value === null) {
		throw new Error('Expected value to be defined');
	}
	return value;
}

function findTextOps(
	ops: readonly {
		call: { kind: string; text?: string; x?: number; y?: number };
		bounds: { x: number; y: number; w: number; h: number } | null;
	}[],
	label: string,
) {
	return ops
		.filter(
			(
				op,
			): op is typeof op & {
				call: { kind: 'fillText'; text: string; x: number; y: number };
				bounds: NonNullable<typeof op.bounds>;
			} =>
				op.call.kind === 'fillText' &&
				op.call.text === label &&
				op.bounds !== null,
		)
		.map((op) => ({
			x: op.bounds.x,
			top: op.bounds.y,
			bottom: op.bounds.y + op.bounds.h,
		}));
}

function findBeamBounds(
	ops: readonly {
		call: { kind: string };
		bounds: { x: number; y: number; w: number; h: number } | null;
	}[],
) {
	return ops
		.filter(
			(
				op,
			): op is typeof op & {
				bounds: NonNullable<typeof op.bounds>;
			} =>
				op.call.kind === 'fill' &&
				op.bounds !== null &&
				op.bounds.w > 20 &&
				op.bounds.h >= 3 &&
				op.bounds.h < 30,
		)
		.map((op) => op.bounds);
}

function findStaffLineYs(
	ops: readonly {
		call: { kind: string; x?: number; y?: number; w?: number; h?: number };
		bounds: { x: number; y: number; w: number; h: number } | null;
	}[],
) {
	return ops
		.filter(
			(
				op,
			): op is typeof op & {
				bounds: NonNullable<typeof op.bounds>;
			} =>
				(op.call.kind === 'fillRect' || op.call.kind === 'stroke') &&
				op.bounds !== null &&
				op.bounds.w > 80 &&
				op.bounds.h <= 3,
		)
		.map((op) => op.bounds.y);
}
