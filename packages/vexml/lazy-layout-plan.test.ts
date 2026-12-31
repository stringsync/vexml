import { describe, expect, it } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BarlineTranslator } from './barline-translator';
import { ChordTranslator } from './chord-translator';
import {
	type Config,
	DEFAULT_CONFIG,
	DEFAULT_PANORAMIC_LAYOUT,
	DEFAULT_STANDARD_LAYOUT,
} from './config';
import { DefaultScoreParser } from './default-score-parser';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FakePaintProbe } from './fake-paint-probe';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { LayoutPlanner } from './layout-planner';
import { NotationTranslator } from './notation-translator';
import { ProbeTextCanvas } from './probe-text-canvas';
import { ScoreReader } from './score-reader';
import { SignatureTranslator } from './signature-translator';
import { StavePlan } from './stave-plan';
import { TabVoiceTranslator } from './tab-voice-translator';
import { VoiceTranslator } from './voice-translator';

const DATA_DIR = path.resolve(import.meta.dir, '../integration/__data__');
const FIXTURES = fs
	.readdirSync(DATA_DIR)
	.filter((f) => f.endsWith('.musicxml'))
	.sort();
const LONG = 'score_schubert_gute_nacht.musicxml';

describe('LazyLayoutPlan', () => {
	it('ignores the document page without losing bar layout or mutating the document', async () => {
		const xml = await Bun.file(
			path.join(DATA_DIR, 'document_layout.musicxml'),
		).text();
		const document = await new DefaultScoreParser().parse(xml);
		const page = document.score.pageLayout;
		const copy = await new DefaultScoreParser().parse(xml);
		copy.score.pageLayout?.remove();
		const layout = {
			...DEFAULT_STANDARD_LAYOUT,
			documentLayout: 'follow' as const,
		};
		const expected = planner().plan(copy.score, { ...DEFAULT_CONFIG, layout });
		const actual = planner().plan(document.score, {
			...DEFAULT_CONFIG,
			layout: { ...layout, honorPageLayout: false },
		});
		expect(actual).toEqual(expected);
		expect(document.score.pageLayout).toBe(page);
		expect(page).not.toBeNull();
		expect(
			planner().plan(document.score, { ...DEFAULT_CONFIG, layout }),
		).not.toEqual(actual);
		expect(
			planner().plan(document.score, {
				...DEFAULT_CONFIG,
				layout: { ...layout, documentLayout: 'ignore' },
			}),
		).not.toEqual(actual);
	});

	// The incremental plan's boxes are the whole plan's, placed a system at a time: every
	// fixture, since the systems' breaking, evening and placement are the same code in another
	// order.
	it('places every fixture as the whole plan does', async () => {
		const differing = await Promise.all(FIXTURES.map(lazyPlanDiffers));

		expect(differing.filter((fixture) => fixture !== null)).toEqual([]);
	});

	it('places a system once the two after it have begun, measuring only that far', async () => {
		const { score, whole } = await longWhole();
		const plan = planner().begin(score, DEFAULT_CONFIG);
		const systemsOf = (boxes: readonly { systemIndex: number }[]) =>
			new Set(boxes.map((b) => b.systemIndex)).size;

		plan.placeThrough(1);

		expect(plan.placedSystems()).toBe(2);
		expect(plan.isComplete()).toBe(false);
		expect(plan.layout.boxes.filter(Boolean)).toEqual(
			whole.boxes.filter((b) => b && b.systemIndex < 2),
		);
		expect(systemsOf(whole.boxes.filter(Boolean))).toBeGreaterThan(10);
	});

	it('forecasts a system for every measure, exact where placed, moving as the plan advances', async () => {
		const { score, whole } = await longWhole();
		const plan = planner().begin(score, DEFAULT_CONFIG);
		const wholeCount = new Set(whole.boxes.map((b) => b?.systemIndex)).size;

		plan.placeThrough(1);
		const early = plan.forecast();
		plan.placeThrough(10);
		const later = plan.forecast();

		expect(early.boxes.map((box) => box !== undefined)).toEqual(
			whole.boxes.map((box) => box !== undefined),
		);
		expect(early.boxes.slice(0, 4)).toEqual(whole.boxes.slice(0, 4));
		expect(later.version).toBeGreaterThan(early.version);
		// Calibrated on the measured systems, the forecast lands within a few systems of the
		// whole plan, and closer as more are measured.
		expect(Math.abs(early.systemCount - wholeCount)).toBeLessThan(6);
		expect(Math.abs(later.systemCount - wholeCount)).toBeLessThanOrEqual(
			Math.max(1, Math.abs(early.systemCount - wholeCount)),
		);
		expect(plan.systemOfMeasure(whole.boxes.length - 1)).toBe(
			later.systemCount - 1,
		);
		plan.complete();
		expect(plan.forecast().boxes).toEqual(whole.boxes);
	});

	it('comes complete for a panoramic layout, widen, and a layout following the document', async () => {
		const { score } = await longWhole();
		const configs: Config[] = [
			{ ...DEFAULT_CONFIG, layout: DEFAULT_PANORAMIC_LAYOUT },
			{
				...DEFAULT_CONFIG,
				layout: { ...DEFAULT_STANDARD_LAYOUT, overflow: 'widen' },
			},
			{
				...DEFAULT_CONFIG,
				layout: { ...DEFAULT_STANDARD_LAYOUT, documentLayout: 'follow' },
			},
		];
		const plans = configs.map((config) => planner().begin(score, config));

		expect(plans.map((plan) => plan.isComplete())).toEqual([true, true, true]);
		expect(plans.map((plan) => plan.layout)).toEqual(
			configs.map((config) => planner().plan(score, config)),
		);
	});

	it('proportions multiple-rest bar widths by bar count when space allows and compresses when tight', async () => {
		const score = await parse('engraving/part-multirest.musicxml');
		const spacious = planner().plan(score, DEFAULT_CONFIG);
		// System 1: m4 (2 bars), m6 (4 bars), m10 (6 bars), m16 (10 bars) all share the same
		// mid-system barline lead, so box widths directly reflect their note areas.
		const m4 = spacious.boxes[4]?.width ?? 0;
		const m6 = spacious.boxes[6]?.width ?? 0;
		const m10 = spacious.boxes[10]?.width ?? 0;
		const m16 = spacious.boxes[16]?.width ?? 0;
		expect(m6).toBeGreaterThan(m4);
		expect(m10).toBeGreaterThan(m6);
		expect(m16).toBeGreaterThan(m10);

		// Tight layout (still one system): squeezes toward equal minimum width rather than
		// keeping the full spacious gap.
		const tight = planner().plan(score, {
			...DEFAULT_CONFIG,
			showPartLabels: false,
			maxSystemFill: 1,
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 760 },
		});
		expect(tight.boxes[16]?.systemIndex).toBe(tight.boxes[4]?.systemIndex);
		const tight4 = tight.boxes[4]?.width ?? 0;
		const tight16 = tight.boxes[16]?.width ?? 0;
		expect(tight16 - tight4).toBeLessThan(m16 - m4);
	});

	it('reserves width for a system-end cautionary key signature', async () => {
		const buildXml = (
			nextKeyXml: string,
		) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>-7</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><alter>-1</alter><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><alter>-1</alter><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="3">
      <print new-system="yes"/>
      ${nextKeyXml}
      <note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
		const parser = new DefaultScoreParser();
		const changed = (
			await parser.parse(
				buildXml('<attributes><key><fifths>7</fifths></key></attributes>'),
			)
		).score;
		const unchanged = (await parser.parse(buildXml(''))).score;
		const hidden = (
			await parser.parse(
				buildXml(
					'<attributes><key print-object="no"><fifths>7</fifths></key></attributes>',
				),
			)
		).score;

		const config = {
			...DEFAULT_CONFIG,
			showPartLabels: false,
			layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: 500 },
		};
		const changedLayout = planner().plan(changed, config);
		const unchangedLayout = planner().plan(unchanged, config);
		const hiddenLayout = planner().plan(hidden, config);

		expect(changedLayout.boxes[1]?.isSystemEnd).toBe(true);
		// M2 (index 1) ends system 1 before a 7-flat -> 7-sharp key change, so it reserves
		// room for 7 naturals + 7 sharps and takes significantly more width than without one.
		const delta =
			(changedLayout.boxes[1]?.width ?? 0) -
			(unchangedLayout.boxes[1]?.width ?? 0);
		expect(delta).toBeGreaterThan(80);
		// A hidden key change draws no cautionary key and reserves no extra width.
		expect(hiddenLayout.boxes[1]?.width).toBe(unchangedLayout.boxes[1]?.width);
	});
});

// The fixture's name when its lazy plan, placed a system at a time, differs from its whole
// plan, or places a system twice or out of order; null when they agree, or it has no score.
// Each system is placed once the two after it have begun; the end of the score places the
// last ones together.
async function lazyPlanDiffers(fixture: string): Promise<string | null> {
	const score = await parseAny(fixture);
	if (!score) {
		return null;
	}
	const whole = planner().plan(score, DEFAULT_CONFIG);
	const plan = planner().begin(score, DEFAULT_CONFIG);
	const placedAt: number[] = [];
	while (!plan.isComplete()) {
		plan.placeThrough(plan.placedSystems());
		placedAt.push(plan.placedSystems());
	}
	const ascending = placedAt.every(
		(n, i) => i === 0 || n > (placedAt[i - 1] ?? 0),
	);
	return Bun.deepEquals(plan.layout, whole) && ascending ? null : fixture;
}

function planner(): LayoutPlanner {
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const staves = new StavePlan({ showTabs: true, showNotation: true });
	const tab = new TabVoiceTranslator(durations, reader, 'none');
	const translator = new VoiceTranslator(
		new ChordTranslator(durations, new NotationTranslator(reader), reader),
		durations,
		new BarlineTranslator(),
		reader,
	);
	return new LayoutPlanner(
		translator,
		tab,
		new SignatureTranslator(),
		staves,
		reader,
		new Gaps([], new GapInserter(reader)),
	);
}

// The layout builds vexflow elements, which measure text through the probe.
new ProbeTextCanvas(new FakePaintProbe()).install();

// Null for a fixture with no parts, which has no layout.
async function parseAny(fixture: string) {
	const document = await new DefaultScoreParser().parse(
		await Bun.file(path.join(DATA_DIR, fixture)).text(),
	);
	return document.score.parts.length > 0 ? document.score : null;
}

async function parse(fixture: string) {
	const score = await parseAny(fixture);
	if (!score) {
		throw new Error(`${fixture} has no parts`);
	}
	return score;
}

let cachedLongWhole: Promise<{
	score: Awaited<ReturnType<typeof parse>>;
	whole: ReturnType<LayoutPlanner['plan']>;
}> | null = null;

function longWhole() {
	cachedLongWhole ??= (async () => {
		const score = await parse(LONG);
		const whole = planner().plan(score, DEFAULT_CONFIG);
		return { score, whole };
	})();
	return cachedLongWhole;
}
