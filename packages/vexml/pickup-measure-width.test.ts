import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import {
	type Config,
	DEFAULT_PANORAMIC_LAYOUT,
	DEFAULT_STANDARD_LAYOUT,
} from './config';
import { DynamicGlyphs } from './dynamic-glyphs';
import { renderedScore } from './render-harness';
import { ScoreReader } from './score-reader';

const reader = new ScoreReader(new DynamicGlyphs());

describe('pickup measure width', () => {
	it('sizes an explicit implicit pickup proportionally to its notes instead of a full bar', async () => {
		const pickup = measure(0, note('G', 4, 8, 'quarter'), {
			withAttrs: true,
			implicit: true,
		});
		const full = measure(1, note('C', 5, 8, 'quarter').repeat(4));
		const rest = Array.from({ length: 6 }, (_, i) =>
			measure(i + 1, note('C', 5, 8, 'quarter').repeat(4)),
		).join('');
		const standardPickup = await draw(score(pickup + rest), {
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 800 },
		});
		const standardFull = await draw(
			score(
				measure(1, note('C', 5, 8, 'quarter').repeat(4), { withAttrs: true }) +
					rest,
			),
			{ layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 800 } },
		);
		expect(standardPickup.measureWidths[0] ?? 0).toBeLessThan(
			(standardFull.measureWidths[0] ?? 0) - 60,
		);

		const panoramicPickup = await draw(score(pickup + full), {
			layout: DEFAULT_PANORAMIC_LAYOUT,
		});
		const panoramicFull = await draw(
			score(
				measure(1, note('C', 5, 8, 'quarter').repeat(4), { withAttrs: true }) +
					full,
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		expect(
			(panoramicFull.measureWidths[0] ?? 0) -
				(panoramicPickup.measureWidths[0] ?? 0),
		).toBeCloseTo(108, 0);
	});

	it('narrows an incomplete opening measure 1 without implicit="yes" proportionally to its beat count', async () => {
		const oneBeat = await draw(
			score(
				measure(1, note('G', 4, 8, 'quarter'), { withAttrs: true }) +
					measure(2, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		const twoBeats = await draw(
			score(
				measure(1, note('G', 4, 8, 'quarter').repeat(2), { withAttrs: true }) +
					measure(2, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		const threeBeats = await draw(
			score(
				measure(1, note('G', 4, 8, 'quarter').repeat(3), { withAttrs: true }) +
					measure(2, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		const full = await draw(
			score(
				measure(1, note('G', 4, 8, 'quarter').repeat(4), { withAttrs: true }) +
					measure(2, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);

		const w1 = oneBeat.measureWidths[0] ?? 0;
		const w2 = twoBeats.measureWidths[0] ?? 0;
		const w3 = threeBeats.measureWidths[0] ?? 0;
		const w4 = full.measureWidths[0] ?? 0;

		expect(w2 - w1).toBeCloseTo(36, 0);
		expect(w3 - w2).toBeCloseTo(36, 0);
		expect(w4 - w3).toBeCloseTo(36, 0);
	});

	it('floors short eighth and sixteenth pickups at one quarter-note noteSpacing', async () => {
		const quarter = await draw(
			score(
				measure(0, note('G', 4, 8, 'quarter'), {
					withAttrs: true,
					implicit: true,
				}) + measure(1, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		const eighth = await draw(
			score(
				measure(0, note('G', 4, 4, 'eighth'), {
					withAttrs: true,
					implicit: true,
				}) + measure(1, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		const sixteenth = await draw(
			score(
				measure(0, note('G', 4, 2, '16th'), {
					withAttrs: true,
					implicit: true,
				}) + measure(1, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		const compact = await draw(
			score(
				measure(0, note('G', 4, 4, 'eighth'), {
					withAttrs: true,
					implicit: true,
				}) + measure(1, note('C', 5, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT, noteSpacing: 28 },
		);

		expect(eighth.measureWidths[0]).toBeCloseTo(
			quarter.measureWidths[0] ?? 0,
			0,
		);
		expect(sixteenth.measureWidths[0]).toBeCloseTo(
			quarter.measureWidths[0] ?? 0,
			0,
		);
		expect(
			(quarter.measureWidths[0] ?? 0) - (compact.measureWidths[0] ?? 0),
		).toBeCloseTo(8, 0);
	});

	it('keeps empty bars, whole-measure rests, and mid-piece underfull bars at full width while narrowing mid-piece implicit bars', async () => {
		const emptyOpening = parse(
			score(
				measure(1, '', { withAttrs: true }) +
					measure(2, note('C', 5, 8, 'quarter').repeat(4)),
			),
		);
		const wholeRestOpening = parse(
			score(
				measure(
					1,
					'<note><rest measure="yes"/><duration>32</duration></note>',
					{
						withAttrs: true,
					},
				) + measure(2, note('C', 5, 8, 'quarter').repeat(4)),
			),
		);
		const loneWholeRestOpening = parse(
			score(
				measure(
					1,
					'<note><rest/><duration>32</duration><voice>1</voice><type>whole</type></note>',
					{ withAttrs: true, beats: 6, beatType: 4 },
				) + measure(2, note('C', 5, 8, 'quarter').repeat(6)),
			),
		);
		const midUnderfull = parse(
			score(
				measure(1, note('C', 5, 8, 'quarter').repeat(4), { withAttrs: true }) +
					measure(2, note('G', 4, 8, 'quarter')),
			),
		);
		const midImplicit = parse(
			score(
				measure(1, note('C', 5, 8, 'quarter').repeat(4), { withAttrs: true }) +
					measure(2, note('G', 4, 8, 'quarter'), { implicit: true }),
			),
		);
		const loneIncompleteBar = parse(
			score(measure(1, note('G', 4, 8, 'quarter'), { withAttrs: true })),
		);
		const midBarDivisionsChange = parse(
			score(
				`<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note('C', 5, 1, 'quarter').repeat(2)}<attributes><divisions>8</divisions></attributes>${note('C', 5, 8, 'quarter').repeat(2)}</measure>` +
					measure(2, note('C', 5, 8, 'quarter').repeat(4)),
			),
		);
		const allIncompleteSequence = parse(
			score(
				measure(1, note('G', 4, 8, 'quarter'), { withAttrs: true }) +
					measure(2, note('A', 4, 8, 'quarter')),
			),
		);

		expect(reader.meterFloor(measureAt(emptyOpening, 0))).toBe(4);
		expect(reader.meterFloor(measureAt(wholeRestOpening, 0))).toBe(4);
		expect(reader.meterFloor(measureAt(loneWholeRestOpening, 0))).toBe(6);
		expect(reader.meterFloor(measureAt(midUnderfull, 1))).toBe(4);
		expect(reader.meterFloor(measureAt(midImplicit, 1))).toBe(0);
		expect(reader.meterFloor(measureAt(loneIncompleteBar, 0))).toBe(4);
		expect(reader.meterFloor(measureAt(midBarDivisionsChange, 0))).toBe(4);
		expect(reader.meterFloor(measureAt(allIncompleteSequence, 0))).toBe(4);

		const midFullRender = await draw(
			score(
				measure(1, note('C', 5, 8, 'quarter').repeat(4), { withAttrs: true }) +
					measure(2, note('G', 4, 8, 'quarter').repeat(4)),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		const midImplicitRender = await draw(
			score(
				measure(1, note('C', 5, 8, 'quarter').repeat(4), { withAttrs: true }) +
					measure(2, note('G', 4, 8, 'quarter'), { implicit: true }),
			),
			{ layout: DEFAULT_PANORAMIC_LAYOUT },
		);
		expect(
			(midFullRender.measureWidths[1] ?? 0) -
				(midImplicitRender.measureWidths[1] ?? 0),
		).toBeCloseTo(108, 0);
	});

	it('narrows a multi-part opening pickup when a sibling part holds a measure rest', async () => {
		const pickupXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Melody</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    ${measure(1, note('G', 4, 8, 'quarter'), { withAttrs: true })}
    ${measure(2, note('C', 5, 8, 'quarter').repeat(4))}
  </part>
  <part id="P2">
    ${measure(1, '<note><rest measure="yes"/><duration>8</duration><voice>1</voice></note>', { withAttrs: true, clefSign: 'F', clefLine: 4 })}
    ${measure(2, note('C', 3, 8, 'quarter').repeat(4))}
  </part>
</score-partwise>`;
		const fullXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Melody</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    ${measure(1, note('G', 4, 8, 'quarter').repeat(4), { withAttrs: true })}
    ${measure(2, note('C', 5, 8, 'quarter').repeat(4))}
  </part>
  <part id="P2">
    ${measure(1, '<note><rest measure="yes"/><duration>32</duration><voice>1</voice></note>', { withAttrs: true, clefSign: 'F', clefLine: 4 })}
    ${measure(2, note('C', 3, 8, 'quarter').repeat(4))}
  </part>
</score-partwise>`;
		const pickupRender = await draw(pickupXml, {
			layout: DEFAULT_PANORAMIC_LAYOUT,
		});
		const fullRender = await draw(fullXml, {
			layout: DEFAULT_PANORAMIC_LAYOUT,
		});
		expect(pickupRender.measureWidths[0] ?? 0).toBeLessThan(
			(fullRender.measureWidths[0] ?? 0) - 80,
		);
	});

	it('narrows a tablature pickup bar proportionally', async () => {
		const tabNote =
			'<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><notations><technical><string>1</string><fret>0</fret></technical></notations></note>';
		const tabScore = (bar1: string) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>8</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>TAB</sign><line>5</line></clef>
        <staff-details><staff-lines>6</staff-lines></staff-details>
      </attributes>
      ${bar1}
    </measure>
    <measure number="2">${tabNote.repeat(4)}</measure>
  </part>
</score-partwise>`;
		const pickupRender = await draw(tabScore(tabNote), {
			layout: DEFAULT_PANORAMIC_LAYOUT,
		});
		const fullRender = await draw(tabScore(tabNote.repeat(4)), {
			layout: DEFAULT_PANORAMIC_LAYOUT,
		});
		expect(
			(fullRender.measureWidths[0] ?? 0) - (pickupRender.measureWidths[0] ?? 0),
		).toBeCloseTo(108, 0);
	});
});

function score(measures: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name></part-name></score-part></part-list>
  <part id="P1">${measures}</part>
</score-partwise>`;
}

function measure(
	num: number,
	body: string,
	opts: {
		withAttrs?: boolean;
		implicit?: boolean;
		beats?: number;
		beatType?: number;
		clefSign?: string;
		clefLine?: number;
	} = {},
): string {
	const attrs = opts.withAttrs
		? `<attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>${opts.beats ?? 4}</beats><beat-type>${opts.beatType ?? 4}</beat-type></time><clef><sign>${opts.clefSign ?? 'G'}</sign><line>${opts.clefLine ?? 2}</line></clef></attributes>`
		: '';
	const implicit = opts.implicit ? ' implicit="yes"' : '';
	return `<measure number="${num}"${implicit}>${attrs}${body}</measure>`;
}

function note(
	step: string,
	octave: number,
	duration: number,
	type: string,
): string {
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;
}

function parse(xml: string) {
	return new MDOMParser().parseFromString(xml).score.parts[0]?.measures ?? [];
}

function measureAt<T>(items: readonly T[], index: number): T {
	const item = items[index];
	if (item === undefined) {
		throw new Error(`expected measure at index ${index}`);
	}
	return item;
}

async function draw(xml: string, config: Partial<Config>) {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(xml),
		config,
	);
	const measures = rendered.getElements().measures();
	return {
		measureWidths: measures.map((m) => m.rect.w),
	};
}
