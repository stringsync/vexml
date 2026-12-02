import { describe, expect, it } from 'bun:test';
import { type MArchive, MDOMParser } from '@stringsync/mdom';
import { BarlineTranslator } from './barline-translator';
import { ChordTranslator } from './chord-translator';
import { type Config, DEFAULT_CONFIG, DEFAULT_STANDARD_LAYOUT } from './config';
import { PAGE_MARGIN_X } from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ElementFactory } from './element-factory';
import { FakeIdleScheduler } from './fake-idle-scheduler';
import { FakeStage } from './fake-stage';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { HeaderPlan } from './header-plan';
import { LayoutPlanner } from './layout-planner';
import {
	type ImageLoader,
	type ImageSourceRef,
	type LoadedImage,
	LoadedImages,
} from './loaded-images';
import { NotationTranslator } from './notation-translator';
import { RecordingFontLoader } from './recording-font-loader';
import { ScoreDrawer } from './score-drawer';
import { ScoreEngraver } from './score-engraver';
import { ScoreReader } from './score-reader';
import { ScoreRenderer } from './score-renderer';
import type { ScoreSnapshot } from './score-snapshot';
import { SequenceFactory } from './sequence-factory';
import { SignatureTranslator } from './signature-translator';
import { SpannerBuilder } from './spanner-builder';
import { SpillResolver } from './spill-resolver';
import { StavePlan } from './stave-plan';
import { TabVoiceTranslator } from './tab-voice-translator';
import { VoiceTranslator } from './voice-translator';

const LOGO_A = 'data:image/png;base64,AAAA';
const LOGO_B = 'data:image/png;base64,BBBB';

describe('ScoreReader credit images', () => {
	it('reads page-one <credit-image> attributes, ignores page 2 and lower-half footers, and collects sources', () => {
		const xml = scoreXml(
			`
      <defaults>
        <page-layout>
          <page-height>1600</page-height>
          <page-width>1200</page-width>
        </page-layout>
      </defaults>
      <credit page="1">
        <credit-image source="${LOGO_A}" type="image/png" width="48" height="48" default-x="80" default-y="1520" relative-x="4" relative-y="-2" halign="left" valign="top"/>
      </credit>
      <credit page="1">
        <credit-image source="${LOGO_B}" type="image/png" default-x="1100" default-y="1520"/>
      </credit>
      <credit page="1">
        <credit-image source="data:image/png;base64,LOWER" type="image/png" default-x="600" default-y="100"/>
      </credit>
      <credit page="2">
        <credit-image source="data:image/png;base64,PAGE2" type="image/png" default-x="80" default-y="1520"/>
      </credit>
      <credit page="1">
        <credit-image source="" type="image/png"/>
      </credit>
    `,
		);
		const doc = new MDOMParser().parseFromString(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const header = reader.headerOf(doc.score);
		expect(header).not.toBeNull();
		expect(header?.images).toEqual([
			{
				source: LOGO_A,
				type: 'image/png',
				width: 48,
				height: 48,
				side: 'left',
				halign: 'left',
				valign: 'top',
				defaultX: 84,
				defaultY: 1518,
			},
			{
				source: LOGO_B,
				type: 'image/png',
				width: null,
				height: null,
				side: 'right',
				halign: null,
				valign: null,
				defaultX: 1100,
				defaultY: 1520,
			},
		]);
		expect(reader.imageSourcesOf(doc.score)).toEqual([
			{ source: LOGO_A, type: 'image/png' },
			{ source: LOGO_B, type: 'image/png' },
			{ source: 'data:image/png;base64,LOWER', type: 'image/png' },
		]);
		expect(reader.headerStylesOf(doc.score)?.pageHeight).toBe(1600);
	});
});

describe('HeaderPlan credit images', () => {
	const on: Config = { ...DEFAULT_CONFIG, showHeader: true };

	it('places left and right logos beside the title block and centered images above it', () => {
		const imgA = fakeLoaded(LOGO_A, 80, 40);
		const imgB = fakeLoaded(LOGO_B, 40, 40);
		const images = new LoadedImages(
			new Map([
				[LOGO_A, imgA],
				[LOGO_B, imgB],
			]),
		);
		const plan = HeaderPlan.of(
			on,
			{
				title: 'Air',
				subtitles: ['BWV 1068'],
				left: ['Words by Anon.'],
				right: ['J. S. Bach'],
				symbols: [],
				images: [
					{
						source: LOGO_A,
						type: 'image/png',
						width: 60,
						height: null,
						side: 'center',
						halign: 'center',
						valign: null,
					},
					{
						source: LOGO_B,
						type: 'image/png',
						width: 44,
						height: 44,
						side: 'left',
						halign: 'left',
						valign: 'top',
					},
					{
						source: LOGO_B,
						type: 'image/png',
						width: null,
						height: 36,
						side: 'right',
						halign: 'right',
						valign: 'bottom',
					},
				],
				footer: [],
			},
			null,
			images,
		);
		expect(plan).not.toBeNull();
		const placedImages = plan?.images(800) ?? [];
		const lines = plan?.lines(800) ?? [];
		expect(placedImages).toHaveLength(3);

		// Centered image sits above the title, scaled proportionally (60x30).
		const center = placedImages[0];
		const title = lines[0];
		expect(center).toMatchObject({ x: 370, y: 0, w: 60, h: 30 });
		expect((title?.baseline ?? 0) - (title?.size ?? 0)).toBeGreaterThan(
			(center?.y ?? 0) + (center?.h ?? 0),
		);

		// Left logo sits at the left margin beside the title block.
		const left = placedImages[1];
		expect(left).toMatchObject({ x: PAGE_MARGIN_X, w: 44, h: 44 });
		expect(left?.y).toBe((center?.y ?? 0) + (center?.h ?? 0) + 6);

		// Right logo sits at the right margin, aligned to the bottom of the title block.
		const right = placedImages[2];
		expect(right).toMatchObject({
			x: 800 - PAGE_MARGIN_X - 36,
			w: 36,
			h: 36,
		});
		expect((right?.y ?? 0) + (right?.h ?? 0)).toBeGreaterThan(
			(left?.y ?? 0) + (left?.h ?? 0),
		);

		// Side text credits sit below both the title block and the flanking logos.
		const leftCredit = lines.find((line) => line.text === 'Words by Anon.');
		expect(
			(leftCredit?.baseline ?? 0) - (leftCredit?.size ?? 0),
		).toBeGreaterThan((left?.y ?? 0) + (left?.h ?? 0));
	});

	it('honors authored default-x and default-y page coordinates under documentLayout', () => {
		const follow: Config = {
			...on,
			layout: { ...DEFAULT_STANDARD_LAYOUT, documentLayout: 'follow' },
		};
		const imgA = fakeLoaded(LOGO_A, 50, 50);
		const images = new LoadedImages(new Map([[LOGO_A, imgA]]));
		const plan = HeaderPlan.of(
			follow,
			{
				title: 'Air',
				subtitles: [],
				left: [],
				right: [],
				symbols: [],
				images: [
					{
						source: LOGO_A,
						type: 'image/png',
						width: 50,
						height: 50,
						side: 'left',
						halign: 'center',
						valign: 'top',
						defaultX: 200,
						defaultY: 1550,
					},
				],
				footer: [],
			},
			{
				title: { defaultX: 600, defaultY: 1500, fontSize: 24 },
				subtitles: [],
				left: [],
				right: [],
				footer: [],
				pageHeight: 1600,
			},
			images,
		);
		const placedImages = plan?.images(1200) ?? [];
		expect(placedImages).toHaveLength(1);
		// halign="center" offsets docX by half the width (200 - 25 = 175).
		expect(placedImages[0]?.docX).toBe(175);
		// valign="top" puts docTop at pageHeight - defaultY = 50, which is the highest credit.
		expect(placedImages[0]?.docTop).toBe(50);
		expect(placedImages[0]?.y).toBe(0);
	});
});

describe('Credit <credit-image> engraving and snapshots', () => {
	it('draws credit images when showHeader is on, skips when off, and round-trips through snapshots', async () => {
		const xml = scoreXml(`
      <defaults>
        <page-layout>
          <page-height>1600</page-height>
          <page-width>1200</page-width>
        </page-layout>
      </defaults>
      <credit page="1">
        <credit-image source="${LOGO_A}" type="image/png" width="48" height="48" default-x="80" default-y="1520" halign="left" valign="top"/>
      </credit>
      <credit page="1">
        <credit-words default-x="600" default-y="1500" justify="center" font-size="24">Air</credit-words>
      </credit>
    `);
		const loader = new FakeImageLoader({ [LOGO_A]: { width: 48, height: 48 } });

		const offRun = buildRenderer(loader, { showHeader: false });
		await offRun.renderer.render(xml);
		expect(drawImageOpsOf(offRun.stage)).toHaveLength(0);

		const onRun = buildRenderer(loader, { showHeader: true });
		const score = await onRun.renderer.render(xml);
		const originalOps = drawImageOpsOf(onRun.stage);
		expect(originalOps).toHaveLength(1);
		expect(originalOps[0]).toMatchObject({ x: PAGE_MARGIN_X, w: 48, h: 48 });

		const snapshot = score.snapshot();
		expect(snapshot.paint.images).toEqual([LOGO_A]);
		const roundTripped = JSON.parse(JSON.stringify(snapshot)) as ScoreSnapshot;
		const restored = buildRenderer(loader, { showHeader: true });
		await restored.renderer.render(roundTripped);
		expect(drawImageOpsOf(restored.stage)).toEqual(originalOps);
	});

	it('uses authored page coordinates when documentLayout is enabled', async () => {
		const xml = scoreXml(`
      <defaults>
        <page-layout>
          <page-height>1600</page-height>
          <page-width>1200</page-width>
        </page-layout>
      </defaults>
      <credit page="1">
        <credit-image source="${LOGO_A}" type="image/png" width="50" height="50" default-x="150" default-y="1520" halign="left" valign="top"/>
      </credit>
      <credit page="1">
        <credit-words default-x="600" default-y="1500" justify="center" font-size="24">Air</credit-words>
      </credit>
    `);
		const loader = new FakeImageLoader({ [LOGO_A]: { width: 50, height: 50 } });
		const { renderer, stage } = buildRenderer(loader, {
			showHeader: true,
			layout: { ...DEFAULT_STANDARD_LAYOUT, documentLayout: 'follow' },
		});
		await renderer.render(xml);
		const drawn = drawImageOpsOf(stage);
		expect(drawn).toHaveLength(1);
		expect(drawn[0]?.x).toBe(150);
		expect(drawn[0]?.w).toBe(50);
		expect(drawn[0]?.h).toBe(50);
	});
});

function fakeLoaded(
	source: string,
	width: number,
	height: number,
): LoadedImage {
	return {
		image: { width, height } as unknown as CanvasImageSource,
		width,
		height,
		dataUri: source,
	};
}

class FakeImageLoader implements ImageLoader {
	private readonly bitmaps = new Map<string, CanvasImageSource>();

	constructor(
		private readonly catalog: Record<string, { width: number; height: number }>,
	) {
		for (const [source, dims] of Object.entries(catalog)) {
			this.bitmaps.set(source, {
				width: dims.width,
				height: dims.height,
			} as unknown as CanvasImageSource);
		}
	}

	async load(
		sources: readonly ImageSourceRef[],
		_archive: MArchive | null,
	): Promise<LoadedImages> {
		const map = new Map<string, LoadedImage>();
		for (const ref of sources) {
			const dims = this.catalog[ref.source];
			const image = this.bitmaps.get(ref.source);
			if (dims && image) {
				map.set(ref.source, {
					image,
					width: dims.width,
					height: dims.height,
					dataUri: ref.source,
				});
			}
		}
		return new LoadedImages(map);
	}

	async loadDataUris(
		uris: readonly string[],
	): Promise<Array<CanvasImageSource | null>> {
		return uris.map((uri) => this.bitmaps.get(uri) ?? null);
	}
}

function buildRenderer(
	imageLoader: ImageLoader,
	overrides: Partial<Config> = {},
): { renderer: ScoreRenderer; stage: FakeStage } {
	const config: Config = { ...DEFAULT_CONFIG, ...overrides };
	const stage = new FakeStage(1000);
	const reader = new ScoreReader(new DynamicGlyphs());
	const gaps = new Gaps(config.gaps, new GapInserter(reader));
	const durations = new DurationTranslator(reader);
	const barlines = new BarlineTranslator();
	const signatures = new SignatureTranslator();
	const staves = new StavePlan({
		showTabs: config.showTabs,
		showNotation: config.showNotation,
	});
	const tab = new TabVoiceTranslator(
		durations,
		reader,
		config.tabStemPlacement,
	);
	const chords = new ChordTranslator(
		durations,
		new NotationTranslator(reader),
		reader,
	);
	const translator = new VoiceTranslator(chords, durations, barlines, reader);
	const elements = new ElementFactory();
	const sequences = new SequenceFactory(reader, gaps);
	const engraver = new ScoreEngraver(
		config,
		new LayoutPlanner(translator, tab, signatures, staves, reader, gaps),
		new ScoreDrawer(
			config,
			translator,
			chords,
			tab,
			signatures,
			staves,
			barlines,
			reader,
			new SpannerBuilder(reader),
			gaps,
			new SpillResolver(),
		),
		elements,
		sequences,
		gaps,
		reader,
		staves,
	);
	const renderer = new ScoreRenderer(
		config,
		stage,
		new RecordingFontLoader(),
		new DefaultScoreParser(),
		engraver,
		elements,
		sequences,
		new FakeIdleScheduler(),
		imageLoader,
	);
	return { renderer, stage };
}

function drawImageOpsOf(stage: FakeStage): Array<{
	x: number;
	y: number;
	w: number;
	h: number;
}> {
	const ops = stage.engravings.at(-1)?.ops ?? [];
	const result: Array<{ x: number; y: number; w: number; h: number }> = [];
	for (const op of ops) {
		if (op.call.kind === 'drawImage') {
			const [x, y, w, h] = op.call.args;
			result.push({ x: x ?? 0, y: y ?? 0, w: w ?? 0, h: h ?? 0 });
		}
	}
	return result;
}

function scoreXml(credits: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  ${credits}
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
}
