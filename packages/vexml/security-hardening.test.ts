import { describe, expect, test } from 'bun:test';
import { type MArchive, MDOMParser, type Score } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import { Affine } from './affine';
import { smuflGlyph as chordSmuflGlyph } from './chord-translator';
import { CollisionResolver } from './collision-resolver';
import { DEFAULT_CONFIG } from './config';
import {
	type DecodableImage,
	DefaultImageLoader,
} from './default-image-loader';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { fontScaleOf } from './font-scale';
import { harmonyColumnSpacing } from './harmony-spacing';
import { HeaderPlan } from './header-plan';
import { MeasureSequenceIterator } from './measure-sequence-iterator';
import { OpenLines } from './open-lines';
import { PageWalk } from './page-walk';
import { PaintDecoder } from './paint-decoder';
import { CALL_FLAGS, type EncodedPaint, SEGMENT_COUNT } from './paint-encoder';
import { PaintReplayer } from './paint-replayer';
import { PaintState } from './paint-state';
import { colorOf, lineDashOf, ScoreReader } from './score-reader';
import { smuflGlyph } from './smufl';
import { StaveFactory } from './stave-factory';
import { StavePlan } from './stave-plan';
import { TextWrapper } from './text-wrapper';
import { TileGrid } from './tile-grid';
import { pairWedges } from './wedge-pairs';

describe('vexml security hardening', () => {
	test('clamps staff-size, staff-scaling, and staff-lines to safe bounds', () => {
		const score = parseScore(`
      <measure number="1">
        <attributes>
          <divisions>1</divisions>
          <staff-details>
            <staff-lines>9999</staff-lines>
            <staff-size scaling="5000">0</staff-size>
          </staff-details>
        </attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure>
      <measure number="2">
        <attributes>
          <staff-details>
            <staff-lines>-5</staff-lines>
            <staff-size scaling="1">9999</staff-size>
          </staff-details>
        </attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure>`);
		const measures = requireVal(score.parts[0]).measures;
		const m1 = requireVal(measures[0]);
		const m2 = requireVal(measures[1]);
		expect(StaveFactory.effectiveStaveLines(m1, '1')).toBe(16);
		expect(StaveFactory.staffSizing(m1, '1')).toEqual({
			staffType: undefined,
			size: 100,
			scaling: 400,
		});
		expect(StaveFactory.effectiveStaveLines(m2, '1')).toBe(0);
		expect(StaveFactory.staffSizing(m2, '1')).toEqual({
			staffType: undefined,
			size: 400,
			scaling: 10,
		});
	});

	test('caps harmony spreadFloor for tiny beat deltas and enforces TileGrid ceiling', () => {
		const score = parseScore(`
      <measure number="1">
        <attributes><divisions>10000</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <harmony><root><root-step>C</root-step></root><kind text="maj9#11">major</kind></harmony>
        <harmony><root><root-step>G</root-step></root><kind text="13b9">dominant</kind><offset>1</offset></harmony>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>40000</duration><type>whole</type></note>
      </measure>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const spacing = harmonyColumnSpacing(
			[requireVal(score.parts[0]?.measures[0])],
			reader,
			{
				labelFont: 'sans-serif',
				documentFonts: false,
			},
		);
		expect(spacing.spreadFloor).toBeLessThanOrEqual(4000);
		expect(() => new TileGrid(1_000_000, 1_000_000, 256)).toThrow(RangeError);
		expect(() => new TileGrid(100, 100, 0)).toThrow(RangeError);
	});

	test('clamps credit-words font-size, bounds HeaderPlan.fit, and avoids quadratic TextWrapper.breakWord', () => {
		const score = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <credit page="1">
    <credit-type>title</credit-type>
    <credit-words font-size="9999" enclosure="circle">Huge Title</credit-words>
  </credit>
  <credit page="1">
    <credit-type>subtitle</credit-type>
    <credit-words font-size="0.5">Tiny Subtitle</credit-words>
  </credit>
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const styles = reader.headerStylesOf(score);
		expect(styles?.title?.fontSize).toBe(144);
		expect(styles?.subtitles?.[0]?.fontSize).toBe(4);

		const plan = HeaderPlan.of(
			{ ...DEFAULT_CONFIG, showHeader: true },
			reader.headerOf(score),
			styles,
		);
		expect(plan?.height(50)).toBeGreaterThan(0);

		let calls = 0;
		const wrapper = new TextWrapper((s) => {
			calls++;
			return s.length * 10;
		});
		const pieces = wrapper.wrap('a'.repeat(5000), 25000);
		expect(pieces).toHaveLength(2);
		expect(calls).toBeLessThan(64);
	});

	test('exits CollisionResolver.pushRightOf cleanly on NaN geometry', () => {
		const resolver = new CollisionResolver(new Rect(0, 0, 500, 500), {
			maxDepth: 4,
		});
		resolver.add({ kind: 'note', rect: new Rect(10, 10, 20, 20) });
		const nanRect = new Rect(Number.NaN, 10, 20, 20);
		expect(Number.isNaN(resolver.pushRightOf(nanRect, 'note', 4).x)).toBe(true);
		const normal = new Rect(10, 10, 20, 20);
		expect(resolver.pushRightOf(normal, 'note', Number.NaN)).toEqual(normal);
	});

	test('rejects malformed PaintDecoder counts and strips external url() filters', () => {
		const decoder = new PaintDecoder(
			emptyTables([{ filter: 'url(https://evil.example/f.svg#x)' }]),
		);
		const fillCode = 0 * CALL_FLAGS;
		expect(() => decoder.decode([fillCode, 0, 1, SEGMENT_COUNT, -4])).toThrow();
		expect(() => decoder.decode([fillCode, 0, 9999])).toThrow();
		const drawImageCode = 6 * CALL_FLAGS;
		expect(() => decoder.decode([drawImageCode, 0, -1, 0, 9999])).toThrow();

		const ops = decoder.decode([fillCode, 0, -1, 0]);
		expect(ops[0]?.state.props.filter).toBe('none');

		const applied: Record<string, unknown> = {};
		const ctx = {
			save() {},
			restore() {},
			setTransform() {},
			setLineDash() {},
			beginPath() {},
			fill() {},
		} as unknown as CanvasRenderingContext2D;
		const proxy = new Proxy(ctx, {
			set(target, prop, value) {
				applied[String(prop)] = value;
				(target as unknown as Record<PropertyKey, unknown>)[prop] = value;
				return true;
			},
		});
		const maliciousState = PaintState.of(
			{ ...PaintState.INITIAL.props, filter: 'url(https://evil.example/x)' },
			PaintState.INITIAL.matrix,
			PaintState.INITIAL.clips,
			PaintState.INITIAL.lineDash,
		);
		const replayer = new PaintReplayer(proxy, Affine.IDENTITY, {
			scale: 1,
			device: null,
		});
		replayer.replay({
			state: maliciousState,
			path: null,
			call: { kind: 'fill' },
			bounds: null,
		});
		expect(applied.filter).toBe('none');
	});

	test('blocks prototype-chain collisions on XML lookup tables', () => {
		expect(fontScaleOf('toString', null)).toBe(1);
		expect(fontScaleOf('constructor', null)).toBe(1);
		expect(smuflGlyph('toString')).toBeUndefined();
		expect(chordSmuflGlyph('constructor')).toBeUndefined();
		expect(
			lineDashOf({
				getAttribute: () => 'toString',
			}),
		).toBeNull();

		const score = parseScore(`
      <measure number="1">
        <attributes><divisions>1</divisions></attributes>
        <harmony>
          <root><root-step>C</root-step></root>
          <kind use-symbols="yes">toString</kind>
          <degree>
            <degree-value symbol="constructor">5</degree-value>
            <degree-alter>999999</degree-alter>
            <degree-type>valueOf</degree-type>
          </degree>
        </harmony>
        <note>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>4</duration>
          <type>constructor</type>
        </note>
      </measure>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const measure = requireVal(score.parts[0]?.measures[0]);
		const durations = new DurationTranslator(reader);
		expect(durations.code(requireVal(measure.notes[0]))).toBe('q');
		const harmonies = reader.harmoniesOf(measure);
		expect(harmonies[0]?.symbol?.text).not.toContain('function');
		expect(harmonies[0]?.symbol?.text.length).toBeLessThan(32);
	});

	test('restricts colorOf to valid hex strings', () => {
		const el = (color: string) =>
			requireVal(
				parseScore(
					`<measure number="1"><note color="${color}"><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>`,
				).parts[0]?.measures[0]?.notes[0],
			);
		expect(colorOf(el('#ff00aa'))).toBe('#ff00aa');
		expect(colorOf(el('#80ff00aa'))).toBe('#ff00aa80');
		expect(colorOf(el('#f0a'))).toBe('#f0a');
		expect(colorOf(el('url(https://evil.example)'))).toBeNull();
		expect(colorOf(el('red'))).toBeNull();
		expect(colorOf(el('rgb(1, 2, 3)'))).toBeNull();
	});

	test('allowlists safe raster image MIME types in DefaultImageLoader', async () => {
		const createImage = (): DecodableImage => {
			const listeners = new Map<string, () => void>();
			return {
				naturalWidth: 16,
				naturalHeight: 16,
				addEventListener(type, fn) {
					listeners.set(type, fn);
				},
				removeEventListener(type) {
					listeners.delete(type);
				},
				set src(_value: string) {
					queueMicrotask(() => listeners.get('load')?.());
				},
				get src() {
					return '';
				},
			};
		};
		const loader = new DefaultImageLoader({ createImage });
		const archive = {
			get(path: string) {
				if (path === 'evil.svg') {
					return { bytes: new Uint8Array([60]), mimeType: 'image/svg+xml' };
				}
				if (path === 'raw.bin') {
					return { bytes: new Uint8Array([1, 2]), mimeType: null };
				}
				return undefined;
			},
		} as unknown as MArchive;
		const loaded = await loader.load(
			[
				{ source: 'data:image/png;base64,AAAA', type: 'image/png' },
				{ source: 'data:image/svg+xml;base64,PHN2Zz4=', type: 'image/svg+xml' },
				{ source: 'data:text/html;base64,PGgxPg==', type: 'text/html' },
				{ source: 'evil.svg', type: 'image/svg+xml' },
				{ source: 'raw.bin', type: 'text/html' },
			],
			archive,
		);
		expect(loaded.get('data:image/png;base64,AAAA')).not.toBeNull();
		expect(loaded.get('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
		expect(loaded.get('data:text/html;base64,PGgxPg==')).toBeNull();
		expect(loaded.get('evil.svg')).toBeNull();
		expect(loaded.get('raw.bin')).toBeNull();

		const snapshotImages = await loader.loadDataUris([
			'data:image/webp;base64,AAAA',
			'data:image/svg+xml;base64,PHN2Zz4=',
		]);
		expect(snapshotImages[0]).not.toBeNull();
		expect(snapshotImages[1]).toBeNull();
	});

	test('bounds wedge spread, ghostNotes, staves, blank pages, and repeat times', () => {
		const score = parseScore(`
      <measure number="1">
        <attributes><divisions>1</divisions><staves>9999</staves></attributes>
        <direction><direction-type><wedge type="crescendo" spread="999999"/></direction-type></direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
        <direction><direction-type><wedge type="stop"/></direction-type></direction>
      </measure>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const part = requireVal(score.parts[0]);
		const wedges = reader.wedgesOf(requireVal(part.measures[0]));
		expect(wedges[0]?.spread).toBe(200);

		const durations = new DurationTranslator(reader);
		expect(durations.ghostNotes(1e9).length).toBeLessThanOrEqual(256);
		expect(durations.ghostNotes(Number.NaN)).toEqual([]);

		const stavePlan = new StavePlan({ showTabs: true, showNotation: true });
		expect(stavePlan.visibleNumbers(part)).toHaveLength(16);

		const walk = new PageWalk(1000, 50, 50);
		walk.place({ top: 0, bottom: 100 });
		walk.place(
			{ top: 120, bottom: 220 },
			{
				lines: { top: 120, bottom: 220 },
				system: {
					startsPage: true,
					blankPages: 999999,
					page: null,
					pageNumber: null,
					systemDistance: null,
					topSystemDistance: null,
					lineTop: 0,
					strict: false,
					fixedGaps: [],
				},
			},
		);
		expect(walk.result().pageCount).toBeLessThanOrEqual(20);

		const iter = new MeasureSequenceIterator([
			{ index: 0, jumps: [{ type: 'repeatstart' }] },
			{ index: 1, jumps: [{ type: 'repeatend', times: 999999 }] },
		]);
		expect(iter.passes().length).toBeLessThanOrEqual(130);
	});

	test('indexes wedge pairing and open-lines cleanly across many markers', () => {
		const score = parseScore(`
      <measure number="1">
        <attributes><divisions>1</divisions></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure>`);
		const lead = requireVal(score.parts[0]?.measures[0]?.notes[0]);
		const marks = Array.from({ length: 500 }, (_, i) => [
			{
				type: 'start' as const,
				crescendo: true,
				number: String(i),
				lead,
				placement: 'below' as const,
				dash: null,
				niente: false,
				spread: null,
				trailing: false,
				downbeat: false,
				positioned: false,
				color: null,
			},
			{
				type: 'stop' as const,
				crescendo: true,
				number: String(i),
				lead,
				placement: 'below' as const,
				dash: null,
				niente: false,
				spread: null,
				trailing: true,
				downbeat: false,
				positioned: false,
				color: null,
			},
		]).flat();
		expect(pairWedges(marks).pairs).toHaveLength(500);

		const openLines = new OpenLines();
		for (let i = 0; i < 500; i++) {
			openLines.open({
				number: String(i),
				staff: '1',
				voiceId: '1',
				label: null,
				span: {
					kind: 'dashes',
					from: lead,
					above: true,
					dash: null,
					startEnd: 'none',
					color: null,
				},
			});
		}
		const closed = Array.from({ length: 500 }, (_, i) =>
			openLines.close({
				kind: 'dashes',
				number: String(i),
				staff: '1',
				voiceId: '1',
			}),
		);
		expect(closed.filter(Boolean)).toHaveLength(500);
	});
});

function parseXml(xml: string): Score {
	return new MDOMParser().parseFromString(xml).score;
}

function parseScore(body: string): Score {
	return parseXml(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    ${body}
  </part>
</score-partwise>`);
}

function requireVal<T>(value: T | undefined): T {
	if (value === undefined) {
		throw new Error('expected value');
	}
	return value;
}

function emptyTables(props: EncodedPaint['props'] = [{}]): EncodedPaint {
	return {
		matrices: [1, 0, 0, 1, 0, 0],
		props,
		clips: [[]],
		dashes: [[]],
		states: [0, 0, 0, 0],
		strings: [],
	};
}
