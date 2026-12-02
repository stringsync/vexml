import { describe, expect, it } from 'bun:test';
import { type MArchive, MDOMParser, type MDocument } from '@stringsync/mdom';
import { BarlineTranslator } from './barline-translator';
import { ChordTranslator } from './chord-translator';
import { type Config, DEFAULT_CONFIG, DEFAULT_STANDARD_LAYOUT } from './config';
import { DefaultScoreParser } from './default-score-parser';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ElementFactory } from './element-factory';
import { FakeIdleScheduler } from './fake-idle-scheduler';
import { FakeStage } from './fake-stage';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { LayoutPlanner } from './layout-planner';
import {
	type ImageLoader,
	type ImageSourceRef,
	type LoadedImage,
	LoadedImages,
} from './loaded-images';
import { NotationTranslator } from './notation-translator';
import type { PaintOp } from './paint-op';
import { RecordingFontLoader } from './recording-font-loader';
import { ScoreDrawer } from './score-drawer';
import { ScoreEngraver } from './score-engraver';
import { ScoreReader } from './score-reader';
import { ScoreRenderer } from './score-renderer';
import { type ScoreSnapshot, SNAPSHOT_VERSION } from './score-snapshot';
import { SequenceFactory } from './sequence-factory';
import { SignatureTranslator } from './signature-translator';
import { SnapshotMismatchError } from './snapshot-mismatch-error';
import { SnapshotReader } from './snapshot-reader';
import { SpannerBuilder } from './spanner-builder';
import { SpillResolver } from './spill-resolver';
import { StavePlan } from './stave-plan';
import { TabVoiceTranslator } from './tab-voice-translator';
import { VoiceTranslator } from './voice-translator';

const IMG_A = 'data:image/png;base64,AAAA';
const IMG_B = 'data:image/png;base64,BBBB';

describe('ScoreReader direction images', () => {
	it('reads <image> attributes, skips unprinted and empty sources, and collects score sources', () => {
		const xml = scoreXml(`
      <measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <direction placement="below">
          <direction-type>
            <image source="${IMG_A}" type="image/png" width="32" height="16" halign="center" valign="middle" default-x="12" default-y="-50"/>
          </direction-type>
        </direction>
        <direction print-object="no">
          <direction-type><image source="${IMG_B}" type="image/png"/></direction-type>
        </direction>
        <direction>
          <direction-type><image source="" type="image/png"/></direction-type>
        </direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure>
    `);
		const doc = new MDOMParser().parseFromString(xml);
		const reader = new ScoreReader(new DynamicGlyphs());
		const measure = doc.score.parts[0]?.measures[0];
		expect(measure).toBeDefined();
		if (!measure) {
			return;
		}
		const images = reader.imagesOf(measure);
		expect(images).toHaveLength(1);
		expect(images[0]).toMatchObject({
			source: IMG_A,
			type: 'image/png',
			width: 32,
			height: 16,
			placement: 'below',
			halign: 'center',
			valign: 'middle',
			position: { x: 12, y: -50, dx: 0, dy: 0, side: null },
		});
		expect(reader.imageSourcesOf(doc.score)).toEqual([
			{ source: IMG_A, type: 'image/png' },
		]);
	});
});

describe('Direction <image> engraving and snapshots', () => {
	it('sizes images from width+height, width-only, height-only, and natural pixels', async () => {
		const xml = scoreXml(`
      <measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="50" height="15"/></direction-type>
        </direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="20"/></direction-type>
        </direction>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" height="30"/></direction-type>
        </direction>
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png"/></direction-type>
        </direction>
        <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      </measure>
    `);
		const loader = new FakeImageLoader({ [IMG_A]: { width: 40, height: 20 } });
		const { renderer, stage } = buildRenderer(loader);

		await renderer.render(xml);

		const drawn = drawImageOpsOf(stage);
		expect(drawn).toHaveLength(4);
		expect([drawn[0]?.w, drawn[0]?.h]).toEqual([50, 15]);
		expect([drawn[1]?.w, drawn[1]?.h]).toEqual([20, 10]);
		expect([drawn[2]?.w, drawn[2]?.h]).toEqual([60, 30]);
		expect([drawn[3]?.w, drawn[3]?.h]).toEqual([40, 20]);
	});

	it('places above and below the staff and aligns horizontally by halign', async () => {
		const xml = scoreXml(`
      <measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="24" height="16" halign="left"/></direction-type>
        </direction>
        <direction placement="below">
          <direction-type><image source="${IMG_B}" type="image/png" width="24" height="16" halign="right"/></direction-type>
        </direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="24" height="16" halign="center"/></direction-type>
        </direction>
        <note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
      </measure>
    `);
		const loader = new FakeImageLoader({
			[IMG_A]: { width: 24, height: 16 },
			[IMG_B]: { width: 24, height: 16 },
		});
		const { renderer, stage } = buildRenderer(loader);

		const score = await renderer.render(xml);
		const drawn = drawImageOpsOf(stage);
		expect(drawn).toHaveLength(3);
		const stave = score.getParts()[0]?.getMeasures()[0]?.getStaves()[0];
		expect(stave).toBeDefined();
		if (!stave) {
			return;
		}
		const originY = stage.engravings.at(-1)?.origin.y ?? 0;
		const lines = stave.getLineYs();
		const topLine = lines[0] ?? 0;
		const bottomLine = lines[lines.length - 1] ?? 0;
		const firstBottom = (drawn[0]?.y ?? 0) + (drawn[0]?.h ?? 0) + originY;
		const secondTop = (drawn[1]?.y ?? 0) + originY;
		expect(firstBottom).toBeLessThanOrEqual(topLine);
		expect(secondTop).toBeGreaterThanOrEqual(bottomLine);
	});

	it('honors documentLayout default-y and valign="top"|"middle"|"bottom" under strict mode', async () => {
		const xml = scoreXml(`
      <measure number="1">
        <attributes><divisions>1</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="20" height="20" default-x="40" default-y="30" valign="top"/></direction-type>
        </direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="20" height="20" default-x="80" default-y="30" valign="middle"/></direction-type>
        </direction>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="20" height="20" default-x="120" default-y="30" valign="bottom"/></direction-type>
        </direction>
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      </measure>
    `);
		const loader = new FakeImageLoader({ [IMG_A]: { width: 20, height: 20 } });
		const { renderer, stage } = buildRenderer(loader, {
			layout: {
				...DEFAULT_STANDARD_LAYOUT,
				documentLayout: 'strict',
			},
		});

		await renderer.render(xml);
		const drawn = drawImageOpsOf(stage);
		expect(drawn).toHaveLength(3);
		const [topImg, midImg, botImg] = drawn;
		expect((topImg?.y ?? 0) - (midImg?.y ?? 0)).toBeCloseTo(10, 5);
		expect((midImg?.y ?? 0) - (botImg?.y ?? 0)).toBeCloseTo(10, 5);
	});

	it('embeds image data URIs in ScoreSnapshot and restores them through JSON round-trip', async () => {
		const xml = scoreXml(`
      <measure number="1">
        <attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="30" height="18"/></direction-type>
        </direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="15" height="9"/></direction-type>
        </direction>
        <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      </measure>
    `);
		const loader = new FakeImageLoader({ [IMG_A]: { width: 30, height: 18 } });
		const { renderer, stage, config } = buildRenderer(loader);
		const score = await renderer.render(xml);
		const originalOps = drawImageOpsOf(stage);
		expect(originalOps).toHaveLength(2);

		const snapshot = JSON.parse(
			JSON.stringify(score.snapshot()),
		) as ScoreSnapshot;
		expect(snapshot.version).toBe(SNAPSHOT_VERSION);
		expect(snapshot.paint.images).toEqual([IMG_A]);

		expect(() =>
			new SnapshotReader({ ...config, showHeader: !config.showHeader }).check(
				snapshot,
			),
		).toThrow(SnapshotMismatchError);

		const restoreLoader = new FakeImageLoader({});
		const restored = buildRenderer(restoreLoader);
		await restored.renderer.render(snapshot);
		expect(restoreLoader.dataUriCalls).toEqual([[IMG_A]]);
		const restoredOps = drawImageOpsOf(restored.stage);
		expect(restoredOps).toHaveLength(2);
		expect([
			restoredOps[0]?.x,
			restoredOps[0]?.y,
			restoredOps[0]?.w,
			restoredOps[0]?.h,
		]).toEqual([
			originalOps[0]?.x,
			originalOps[0]?.y,
			originalOps[0]?.w,
			originalOps[0]?.h,
		]);
		expect([
			restoredOps[1]?.x,
			restoredOps[1]?.y,
			restoredOps[1]?.w,
			restoredOps[1]?.h,
		]).toEqual([
			originalOps[1]?.x,
			originalOps[1]?.y,
			originalOps[1]?.w,
			originalOps[1]?.h,
		]);

		const failingRestore = buildRenderer(new FakeImageLoader({}, true));
		await failingRestore.renderer.render(snapshot);
		expect(drawImageOpsOf(failingRestore.stage)).toHaveLength(0);
	});

	it('skips missing images and still renders the score cleanly', async () => {
		const xml = scoreXml(`
      <measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <direction placement="above">
          <direction-type><image source="https://example.com/blocked.png" type="image/png" width="30" height="20"/></direction-type>
        </direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure>
    `);
		const loader = new FakeImageLoader({});
		const { renderer, stage } = buildRenderer(loader);
		const score = await renderer.render(xml);
		expect(score.getMeasureCount()).toBe(1);
		expect(drawImageOpsOf(stage)).toHaveLength(0);
		expect(score.snapshot().paint.images).toBeUndefined();
	});

	it('loads direction images in renderLive before initial engraving', async () => {
		const xml = scoreXml(`
      <measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <direction placement="above">
          <direction-type><image source="${IMG_A}" type="image/png" width="24" height="16"/></direction-type>
        </direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure>
    `);
		const doc: MDocument = new MDOMParser().parseFromString(xml);
		const loader = new FakeImageLoader({ [IMG_A]: { width: 24, height: 16 } });
		const { renderer, stage } = buildRenderer(loader);
		await renderer.renderLive(doc, () => {
			const reader = new ScoreReader(new DynamicGlyphs());
			const gaps = new Gaps([], new GapInserter(reader));
			return ScoreEngraver.create(
				DEFAULT_CONFIG,
				reader,
				gaps,
				new ElementFactory(),
				new SequenceFactory(reader, gaps),
			);
		});
		expect(drawImageOpsOf(stage)).toHaveLength(1);
	});
});

class FakeImageLoader implements ImageLoader {
	readonly loadCalls: Array<readonly ImageSourceRef[]> = [];
	readonly dataUriCalls: Array<readonly string[]> = [];

	constructor(
		private readonly sizes: Record<string, { width: number; height: number }>,
		private readonly failDataUris = false,
	) {}

	async load(
		sources: readonly ImageSourceRef[],
		_archive: MArchive | null,
	): Promise<LoadedImages> {
		this.loadCalls.push(sources);
		const map = new Map<string, LoadedImage>();
		for (const ref of sources) {
			const key = ref.source.trim();
			const size = this.sizes[key];
			if (!size) {
				continue;
			}
			map.set(key, {
				image: {
					naturalWidth: size.width,
					naturalHeight: size.height,
					tag: key,
				} as unknown as CanvasImageSource,
				width: size.width,
				height: size.height,
				dataUri: key.startsWith('data:')
					? key
					: `data:image/png;base64,${btoa(key)}`,
			});
		}
		return new LoadedImages(map);
	}

	async loadDataUris(
		uris: readonly string[],
	): Promise<Array<CanvasImageSource | null>> {
		this.dataUriCalls.push(uris);
		if (this.failDataUris) {
			return uris.map(() => null);
		}
		return uris.map(
			(uri) =>
				({
					naturalWidth: 40,
					naturalHeight: 20,
					restoredFrom: uri,
				}) as unknown as CanvasImageSource,
		);
	}
}

function buildRenderer(
	imageLoader: ImageLoader,
	overrides: Partial<Config> = {},
) {
	const config = { ...DEFAULT_CONFIG, ...overrides };
	const stage = new FakeStage(400);
	const reader = new ScoreReader(new DynamicGlyphs());
	const durations = new DurationTranslator(reader);
	const barlines = new BarlineTranslator();
	const signatures = new SignatureTranslator();
	const staves = new StavePlan({ showTabs: true, showNotation: true });
	const tab = new TabVoiceTranslator(durations, reader, 'none');
	const chords = new ChordTranslator(
		durations,
		new NotationTranslator(reader),
		reader,
	);
	const translator = new VoiceTranslator(chords, durations, barlines, reader);
	const gaps = new Gaps([], new GapInserter(reader));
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
	return { renderer, stage, config };
}

function drawImageOpsOf(stage: FakeStage): Array<{
	op: PaintOp;
	x: number;
	y: number;
	w: number;
	h: number;
	image: CanvasImageSource;
}> {
	const ops = stage.engravings.at(-1)?.ops ?? [];
	const out: Array<{
		op: PaintOp;
		x: number;
		y: number;
		w: number;
		h: number;
		image: CanvasImageSource;
	}> = [];
	for (const op of ops) {
		if (op.call.kind === 'drawImage') {
			const [x = 0, y = 0, w = 0, h = 0] = op.call.args;
			out.push({ op, x, y, w, h, image: op.call.image });
		}
	}
	return out;
}

function scoreXml(measuresBody: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">${measuresBody}</part>
</score-partwise>`;
}
