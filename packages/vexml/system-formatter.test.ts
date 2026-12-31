import { beforeEach, describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import {
	Barline,
	type BarlineType,
	Modifier,
	type RenderContext,
	type Stave,
	type StaveNote,
	TimeSignature,
	VexFlow,
} from 'vexflow/core';
import type { ChordTranslator } from './chord-translator';
import { CollisionResolver } from './collision-resolver';
import { DEFAULT_CONFIG, DEFAULT_STANDARD_LAYOUT } from './config';
import type { ConnectorDrawer } from './connector-drawer';
import { DefaultScoreParser } from './default-score-parser';
import { DetachedViewport } from './detached-viewport';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ElementFactory } from './element-factory';
import { FakePaintProbe } from './fake-paint-probe';
import { FakeTechnicalMark } from './fake-technical-mark';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { InertDecoration } from './inert-decoration';
import type { LyricPlacer } from './lyric-placer';
import { ScoreEngraver } from './score-engraver';
import { ScoreReader } from './score-reader';
import { SequenceFactory } from './sequence-factory';
import type { SpannerBuilder } from './spanner-builder';
import { SpillTracker } from './spill-tracker';
import { SystemFormatter } from './system-formatter';
import type { VoiceTranslator } from './voice-translator';

describe('SystemFormatter', () => {
	const makeFormatter = () =>
		new SystemFormatter({
			context: {} as unknown as RenderContext,
			translator: { noteheadHalfWidth: () => 5 } as unknown as VoiceTranslator,
			chords: {} as unknown as ChordTranslator,
			spanners: {} as unknown as SpannerBuilder,
			connectorDrawer: {} as unknown as ConnectorDrawer,
			lyricPlacer: {} as unknown as LyricPlacer,
			collisionResolver: new CollisionResolver(new Rect(0, 0, 2000, 2000), {}),
			spill: new SpillTracker(),
			reporter: { systemOf: () => 0 },
			reader: new ScoreReader(new DynamicGlyphs()),
			documentPositions: undefined,
			softmaxFactor: 100,
			notationColor: '#000000',
			byLead: new Map(),
			crossStaveNotes: new Set(),
		});

	// The note surface noteRect reads: notehead bounds, stem extents, and modifiers.
	const note = (opts: NoteOptions = {}) =>
		({
			getAbsoluteX: () => opts.x ?? 100,
			getNoteHeadBounds: () => ({ yTop: 50, yBottom: 70 }),
			getStem: () => opts.stem ?? null,
			getStemExtents: () => opts.stem,
			getModifiers: () => opts.modifiers ?? [],
		}) as unknown as StaveNote;

	interface NoteOptions {
		x?: number;
		stem?: { topY: number; baseY: number };
		modifiers?: unknown[];
	}

	const articulation = (position: number, y: number) => ({
		getCategory: () => 'Articulation',
		getPosition: () => position,
		getBoundingBox: () => ({ getY: () => y }),
	});

	it('boxes a stemless note one notehead wide from head top to head bottom', () => {
		expect(makeFormatter().noteRect(note())).toMatchObject({
			x: 95,
			y: 50,
			w: 10,
			h: 20,
		});
	});

	it('reaches the stem tip past the noteheads on both sides', () => {
		const rect = makeFormatter().noteRect(
			note({ stem: { topY: 30, baseY: 80 } }),
		);
		expect(rect).toMatchObject({ y: 30, h: 50 });
	});

	it('lifts the top to above-side articulations and technical marks', () => {
		const rect = makeFormatter().noteRect(
			note({
				modifiers: [
					articulation(Modifier.Position.ABOVE, 25),
					new FakeTechnicalMark({ top: 15 }),
				],
			}),
		);
		expect(rect).toMatchObject({ y: 15, h: 55 });
	});

	it('ignores below-side marks and non-above articulations', () => {
		const rect = makeFormatter().noteRect(
			note({
				modifiers: [
					articulation(Modifier.Position.BELOW, 10),
					new FakeTechnicalMark({ below: true, top: 90 }),
				],
			}),
		);
		expect(rect).toMatchObject({ y: 50, h: 20 });
	});

	it('reports no extent for a column with no pending staves', () => {
		const extent = makeFormatter().formatAndDraw([], {
			systemIndex: 0,
			isSystemStart: false,
			measureLeadingPad: 0,
			measureTrailingPad: 0,
		});
		expect(extent).toEqual({ top: Infinity, bottom: 0 });
	});

	let formatter: SystemFormatter;

	beforeEach(() => {
		formatter = makeFormatter();
	});

	// A real begin modifier: alignBegModifiers groups repeats by instanceof, and the time
	// signature beside them by category alone (so that one stays a plain object).
	const _repeat = (x: number, type: BarlineType) => {
		const barline = new Barline(type);
		barline.setX(x);
		return barline;
	};

	const timeSig = (x: number) => {
		const sig = {
			x,
			moved: false,
			getCategory: () => TimeSignature.CATEGORY,
			getX: () => sig.x,
			setX: (next: number) => {
				sig.x = next;
				sig.moved = true;
			},
		};
		return sig;
	};

	const fakeStave = (modifiers: unknown[]) =>
		({
			format: () => {},
			getModifiers: () => modifiers,
		}) as unknown as Stave;

	it('squares repeats and time signatures to their own widest x and returns the repeat x', () => {
		const repeats = [
			_repeat(10, Barline.type.REPEAT_BEGIN),
			_repeat(25, Barline.type.REPEAT_BEGIN),
		];
		const sigs = [timeSig(30), timeSig(22)];
		const x = formatter.alignBegModifiers([
			fakeStave([repeats[0], sigs[0]]),
			fakeStave([repeats[1], sigs[1]]),
		]);
		expect(x).toBe(25);
		expect(repeats.map((r) => r.getX())).toEqual([25, 25]);
		expect(sigs.map((s) => s.x)).toEqual([30, 30]);
	});

	it('returns null and leaves a lone time signature alone without an opening repeat', () => {
		const sig = timeSig(30);
		// A plain barline is not an opening repeat, so it grouped nothing.
		const x = formatter.alignBegModifiers([
			fakeStave([_repeat(10, Barline.type.SINGLE), sig]),
		]);
		expect(x).toBeNull();
		expect(sig.moved).toBe(false);
	});

	// Exercise the real parse/layout/draw pipeline: these positions must reach the hit
	// geometry too.
	it.each(['follow', 'strict'] as const)(
		'keeps supplied measure widths and note x in %s',
		async (mode) => {
			const geometry = await horizontalGeometry(mode, 320);
			const box = geometry.measures[0]?.rect;
			expect(box?.w).toBe(320);
			expect(geometry.notes.map((n) => n.rect.x)).toEqual([
				expect.closeTo((box?.x ?? 0) + 110),
				expect.closeTo((box?.x ?? 0) + 240),
			]);
		},
	);

	it.each(['up', 'down'])(
		'respaces the whole bar when a notehead straddles the barline (stem %s)',
		async (stem) => {
			const body = [110, 315]
				.map(
					(x) =>
						`<note default-x="${x}"><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type><stem>${stem}</stem></note>`,
				)
				.join('');
			const automatic = await horizontalGeometry('follow', 320, {
				body: body.replaceAll(/ default-x="\d+"/g, ''),
			});
			const follow = await horizontalGeometry('follow', 320, { body });
			const strict = await horizontalGeometry('strict', 320, { body });
			expect(follow.notes.map((n) => n.rect.x)).toEqual(
				automatic.notes.map((n) => n.rect.x),
			);
			expect(follow.notes[1]?.rect.right).toBeLessThan(
				follow.measures[0]?.rect.right ?? 0,
			);
			expect(strict.notes[1]?.rect.x).toBeCloseTo(
				(strict.measures[0]?.rect.x ?? 0) + 315,
			);
		},
	);

	it('checks the final position after moving notes clear of a system opening', async () => {
		const following = `<measure number="2" width="320"><print new-system="yes"/>
		<note default-x="10"><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
		<note default-x="300"><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note></measure>`;
		const follow = await horizontalGeometry('follow', 320, { following });
		expect(follow.measures[1]?.systemIndex).toBe(1);
		expect(follow.notes[3]?.rect.right).toBeLessThan(
			follow.measures[1]?.rect.right ?? 0,
		);
		expect(follow.notes[1]?.rect.x).toBeCloseTo(
			(follow.measures[0]?.rect.x ?? 0) + 240,
		);
	});

	it('ignores supplied measure widths and note x by default', async () => {
		const geometry = await horizontalGeometry('ignore', 320);
		const box = geometry.measures[0]?.rect;
		expect(box?.w).not.toBe(320);
		expect(geometry.notes[0]?.rect.x).not.toBeCloseTo((box?.x ?? 0) + 110);
	});

	it('does not move an unpositioned note sharing a tick with a positioned note', async () => {
		const body = `<note default-x="160"><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
		<backup><duration>4</duration></backup>
		<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type></note>`;
		const followed = await horizontalGeometry('follow', 320, { body });
		const unpositioned = await horizontalGeometry('follow', 320, {
			body: body.replace(' default-x="160"', ''),
		});
		expect(followed.notes[0]?.rect.x).toBeCloseTo(
			(followed.measures[0]?.rect.x ?? 0) + 160,
		);
		expect(followed.notes[1]?.rect.x).toBeCloseTo(
			unpositioned.notes[1]?.rect.x ?? 0,
		);
	});

	it('keeps a supplied opening rest on the beat of its positioned notes', async () => {
		const rest = `<backup><duration>4</duration></backup>
			<note><rest/><duration>1</duration><voice>2</voice><type>quarter</type></note>
			<forward><duration>3</duration></forward>`;
		// A lone rest takes the close opening; a supplied note on its beat must not move it.
		const alone = await horizontalGeometry('strict', 320, {
			body: `<forward><duration>4</duration><voice>1</voice></forward>${rest}`,
		});
		const geometry = await horizontalGeometry('strict', 320, {
			body: `<note default-x="40"><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>${rest}`,
		});
		expect(geometry.notes[1]?.rect.x).toBeCloseTo(alone.notes[0]?.rect.x ?? 0);
	});

	it('keeps the close opening when a system starts on an arpeggiated chord', async () => {
		const chord = (arpeggio: string) =>
			`<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type>${arpeggio}</note>
			<note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type>${arpeggio}</note>`;
		const plain = await horizontalGeometry('ignore', 320, { body: chord('') });
		const rolled = await horizontalGeometry('ignore', 320, {
			body: chord('<notations><arpeggiate/></notations>'),
		});
		// The wavy line takes under a space left of the heads; the wide opening adds more.
		expect(
			(rolled.notes[0]?.rect.x ?? 0) - (plain.notes[0]?.rect.x ?? 0),
		).toBeLessThan(10);
	});

	it('keeps a lower voice rest below every head of a low chord', async () => {
		const geometry = await horizontalGeometry('ignore', 320, {
			body: `<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
			<note><chord/><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
			<note><chord/><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>
			<backup><duration>4</duration></backup>
			<note><rest/><duration>1</duration><voice>2</voice><type>quarter</type></note>`,
		});
		expect(geometry.notes).toHaveLength(4);
		expect(geometry.notes[3]?.ink.y).toBeGreaterThanOrEqual(
			geometry.notes[0]?.ink.bottom ?? Infinity,
		);
	});

	it('keeps an upper voice rest above a high chord', async () => {
		const geometry = await horizontalGeometry('ignore', 320, {
			body: `<note><rest/><duration>1</duration><voice>1</voice><type>quarter</type></note>
			<forward><duration>3</duration></forward>
			<backup><duration>4</duration></backup>
			<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type></note>
			<note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type></note>
			<note><chord/><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type></note>`,
		});
		expect(geometry.notes).toHaveLength(4);
		expect(geometry.notes[0]?.ink.bottom).toBeLessThanOrEqual(
			geometry.notes[3]?.ink.y ?? -Infinity,
		);
	});

	it('keeps a strict document line unbroken when its exact widths overrun the page', async () => {
		const following = `<measure number="2" width="400"><print new-system="no"/>
		<note default-x="100"><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>`;
		const strict = await horizontalGeometry('strict', 600, { following });
		const follow = await horizontalGeometry('follow', 600, { following });
		expect(
			strict.measures.map((m) => ({ width: m.rect.w, system: m.systemIndex })),
		).toEqual([
			{ width: 600, system: 0 },
			{ width: 400, system: 0 },
		]);
		expect(follow.measures.map((m) => m.systemIndex)).toEqual([0, 1]);
	});

	it('floors a followed width at the music minimum but keeps a strict width exact', async () => {
		const follow = await horizontalGeometry('follow', 90);
		const strict = await horizontalGeometry('strict', 90);
		expect(follow.measures[0]?.rect.w).toBeGreaterThan(90);
		expect(strict.measures[0]?.rect.w).toBe(90);
	});

	it('closes plain separate-stave grace notes up to their following main note', async () => {
		const config = {
			...DEFAULT_CONFIG,
			layout: { ...DEFAULT_STANDARD_LAYOUT },
		};
		const reader = new ScoreReader(new DynamicGlyphs());
		const gaps = new Gaps([], new GapInserter(reader));
		const engraver = ScoreEngraver.create(
			config,
			reader,
			gaps,
			new ElementFactory(),
			new SequenceFactory(reader, gaps),
		);
		const document = await new DefaultScoreParser().parse(`
			<score-partwise version="4.0">
				<part-list>
					<score-part id="P1"><part-name/></score-part>
					<score-part id="P2"><part-name/></score-part>
				</part-list>
				<part id="P1"><measure number="1">
					<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
					<note><grace/><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><type>16th</type><accidental>sharp</accidental></note>
					<note><grace/><pitch><step>G</step><alter>1</alter><octave>4</octave></pitch><type>16th</type><accidental>sharp</accidental></note>
					<note><pitch><step>A</step><octave>4</octave></pitch><duration>16</duration><type>whole</type></note>
				</measure></part>
				<part id="P2"><measure number="1">
					<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
					<note><grace/><pitch><step>D</step><octave>4</octave></pitch><type>16th</type></note>
					<note><grace/><pitch><step>E</step><octave>4</octave></pitch><type>16th</type></note>
					<note><pitch><step>F</step><octave>4</octave></pitch><duration>16</duration><type>whole</type></note>
				</measure></part>
			</score-partwise>
		`);
		const geometry = engraver.engrave(
			document,
			new FakePaintProbe(),
			new DetachedViewport(),
			{ color: new InertDecoration(), halo: new InertDecoration() },
		).drawn.geometry;
		const graces = geometry.notes.filter((n) => n.mnote.isGrace);
		const mains = geometry.notes.filter((n) => !n.mnote.isGrace);
		const p1First = graces[0];
		const p1Last = graces[1];
		const p2First = graces[2];
		const p2Last = graces[3];
		const p1Main = mains[0];
		const p2Main = mains[1];
		expect(p2First?.rect.x).toBeGreaterThan(p1First?.rect.x ?? Infinity);
		const p1Gap = (p1Main?.rect.x ?? 0) - (p1Last?.rect.right ?? 0);
		const p2Gap = (p2Main?.rect.x ?? 0) - (p2Last?.rect.right ?? 0);
		expect(Math.abs(p2Gap - p1Gap)).toBeLessThan(5);
	});

	it('drops lyrics cleanly below a below-stave down-stem tuplet without pushing the tuplet into the text', async () => {
		const config = { ...DEFAULT_CONFIG, layout: DEFAULT_STANDARD_LAYOUT };
		const reader = new ScoreReader(new DynamicGlyphs());
		const gaps = new Gaps([], new GapInserter(reader));
		const engraver = ScoreEngraver.create(
			config,
			reader,
			gaps,
			new ElementFactory(),
			new SequenceFactory(reader, gaps),
		);
		const document =
			await new DefaultScoreParser().parse(`<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name/></score-part></part-list>
	<part id="P1"><measure number="1">
	<attributes><divisions>12</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
	<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><beam number="1">begin</beam><notations><tuplet type="start"/></notations><lyric number="1"><syllabic>single</syllabic><text>Ring</text></lyric></note>
	<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><beam number="1">continue</beam><lyric number="1"><syllabic>single</syllabic><text>ing</text></lyric></note>
	<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><beam number="1">end</beam><notations><tuplet type="stop"/></notations><lyric number="1"><syllabic>single</syllabic><text>clear</text></lyric></note>
	<note><pitch><step>D</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="start" bracket="yes"/></notations><lyric number="1"><syllabic>single</syllabic><text>through</text></lyric></note>
	<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><lyric number="1"><syllabic>single</syllabic><text>the</text></lyric></note>
	<note><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><notations><tuplet type="stop"/></notations><lyric number="1"><syllabic>single</syllabic><text>hills.</text></lyric></note>
	</measure></part></score-partwise>`);
		const { drawn } = engraver.engrave(
			document,
			new FakePaintProbe(),
			new DetachedViewport(),
			{ color: new InertDecoration(), halo: new InertDecoration() },
		);
		const ops = drawn.engraving?.ops ?? [];
		const tupletOps = ops.filter(
			(op) => op.element?.kind === 'tuplet' && op.bounds !== null,
		);
		const lyricOps = ops.filter(
			(op) => op.element?.kind === 'lyric' && op.bounds !== null,
		);
		expect(tupletOps.length).toBeGreaterThan(0);
		expect(lyricOps.length).toBeGreaterThan(0);
		const lowestTupletBottom = Math.max(
			...tupletOps.map((op) => op.bounds?.bottom ?? -Infinity),
		);
		const highestLyricTop = Math.min(
			...lyricOps.map((op) => op.bounds?.top ?? Infinity),
		);
		expect(highestLyricTop).toBeGreaterThan(lowestTupletBottom);
	});

	it('draws both simultaneous same-duration rests when two voices specify distinct display pitches', async () => {
		const config = { ...DEFAULT_CONFIG, layout: DEFAULT_STANDARD_LAYOUT };
		const reader = new ScoreReader(new DynamicGlyphs());
		const gaps = new Gaps([], new GapInserter(reader));
		const engraver = ScoreEngraver.create(
			config,
			reader,
			gaps,
			new ElementFactory(),
			new SequenceFactory(reader, gaps),
		);
		const document =
			await new DefaultScoreParser().parse(`<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list>
	<part id="P1"><measure number="1">
	<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
	<note><rest><display-step>A</display-step><display-octave>5</display-octave></rest><duration>1</duration><voice>1</voice><type>quarter</type></note>
	<note><pitch><step>D</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>half</type><dot/><stem>up</stem></note>
	<backup><duration>4</duration></backup>
	<note><rest><display-step>C</display-step><display-octave>4</display-octave></rest><duration>1</duration><voice>2</voice><type>quarter</type></note>
	<note><pitch><step>B</step><octave>4</octave></pitch><duration>3</duration><voice>2</voice><type>half</type><dot/><stem>down</stem></note>
	</measure></part></score-partwise>`);
		const { drawn } = engraver.engrave(
			document,
			new FakePaintProbe(),
			new DetachedViewport(),
			{ color: new InertDecoration(), halo: new InertDecoration() },
		);
		const restOps = (drawn.engraving?.ops ?? []).filter(
			(op) =>
				op.call.kind === 'fillText' &&
				op.call.text === VexFlow.Glyphs.restQuarter &&
				op.bounds !== null,
		);
		expect(restOps).toHaveLength(2);
		const [upper, lower] = restOps;
		expect(upper?.bounds?.y).toBeLessThan(lower?.bounds?.y ?? -Infinity);
		expect(
			Math.abs((upper?.bounds?.x ?? 0) - (lower?.bounds?.x ?? 0)),
		).toBeLessThan(1);
	});

	it('stops a bare lyric extender at the last melisma main note before a following grace note', async () => {
		const config = { ...DEFAULT_CONFIG, layout: DEFAULT_STANDARD_LAYOUT };
		const reader = new ScoreReader(new DynamicGlyphs());
		const gaps = new Gaps([], new GapInserter(reader));
		const engraver = ScoreEngraver.create(
			config,
			reader,
			gaps,
			new ElementFactory(),
			new SequenceFactory(reader, gaps),
		);
		const document =
			await new DefaultScoreParser().parse(`<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name/></score-part></part-list>
	<part id="P1"><measure number="1">
	<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
	<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>notes</text><extend/></lyric></note>
	<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
	<note><grace/><pitch><step>D</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type></note>
	<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>with</text></lyric></note>
	</measure></part></score-partwise>`);
		const { drawn } = engraver.engrave(
			document,
			new FakePaintProbe(),
			new DetachedViewport(),
			{ color: new InertDecoration(), halo: new InertDecoration() },
		);
		const notes = drawn.geometry.notes;
		const mainNotes = notes.filter((n) => !n.mnote.isGrace);
		const graceNote = notes.find((n) => n.mnote.isGrace);
		expect(mainNotes).toHaveLength(3);
		expect(graceNote).toBeDefined();
		const heldNote = mainNotes[1];
		expect(heldNote).toBeDefined();

		const ops = drawn.engraving?.ops ?? [];
		const notesOp = ops.find(
			(op) => op.call.kind === 'fillText' && op.call.text === 'notes',
		);
		expect(notesOp?.call.kind).toBe('fillText');
		const lyricBaselineY =
			notesOp?.call.kind === 'fillText' ? notesOp.call.y : 0;
		// The bare extender is a horizontal moveTo/lineTo stroke at the lyric baseline.
		const extenderSegments = ops
			.filter((op) => op.call.kind === 'stroke' && op.path?.length === 2)
			.map((op) => {
				const [move, line] = op.path ?? [];
				if (move?.kind !== 'moveTo' || line?.kind !== 'lineTo') {
					return null;
				}
				return {
					x1: Number(move.args[0]),
					y1: Number(move.args[1]),
					x2: Number(line.args[0]),
					y2: Number(line.args[1]),
				};
			})
			.filter(
				(seg): seg is NonNullable<typeof seg> =>
					seg !== null &&
					seg.y1 === seg.y2 &&
					Math.abs(seg.y1 - lyricBaselineY) <= 2,
			);
		expect(extenderSegments).toHaveLength(1);
		const extenderRight = extenderSegments[0]?.x2 ?? 0;
		expect(extenderRight).toBeLessThanOrEqual((heldNote?.rect.right ?? 0) + 2);
		expect(extenderRight).toBeLessThan((graceNote?.rect.x ?? 0) - 5);
	});

	it.each([
		{ label: 'without a key signature', fifths: 0 },
		{ label: 'with a key signature', fifths: 2 },
	])(
		'keeps opening grace notes clear of the clef and key signature at a system start $label',
		async ({ fifths }) => {
			const plain = await systemStartOpening(
				fifths,
				`<note><grace slash="yes"/><pitch><step>G</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
				<note><grace slash="yes"/><chord/><pitch><step>B</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
				<note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><lyric number="1"><syllabic>single</syllabic><text>Hvem</text></lyric></note>
				<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>`,
			);
			const marked = await systemStartOpening(
				fifths,
				`<note><grace slash="yes"/><pitch><step>G</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
				<note><grace slash="yes"/><chord/><pitch><step>B</step><octave>4</octave></pitch><voice>1</voice><type>16th</type></note>
				<note><pitch><step>F</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><notehead parentheses="yes">normal</notehead></note>
				<note><pitch><step>E</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/></note>`,
			);
			const control = await systemStartOpening(
				fifths,
				`<note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
				<note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type></note>`,
			);

			expect(plain.graceX).toBeGreaterThan(plain.headerX + 15);
			expect(plain.graceX).toBeLessThan(plain.mainX);
			expect(marked.graceX).toBeGreaterThanOrEqual(plain.graceX);
			expect(marked.graceX).toBeLessThan(marked.mainX);
			expect(control.mainX).toBeGreaterThan(control.headerX + 20);
		},
	);

	it('ignores padding ghost notes when placing breath marks and caesuras on underfull bars', async () => {
		const engravePause = async (markXml: string, glyph: string) => {
			const reader = new ScoreReader(new DynamicGlyphs());
			const gaps = new Gaps([], new GapInserter(reader));
			const engraver = ScoreEngraver.create(
				DEFAULT_CONFIG,
				reader,
				gaps,
				new ElementFactory(),
				new SequenceFactory(reader, gaps),
			);
			const document =
				await new DefaultScoreParser().parse(`<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Part</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations>${markXml}</articulations></notations></note>
		</measure>
		<measure number="2">
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations>${markXml}</articulations></notations></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
			<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><articulations>${markXml}</articulations></notations></note>
		</measure>
	</part></score-partwise>`);
			const { drawn } = engraver.engrave(
				document,
				new FakePaintProbe(),
				new DetachedViewport(),
				{ color: new InertDecoration(), halo: new InertDecoration() },
			);
			const marks = (drawn.engraving?.ops ?? [])
				.filter((op) => op.call.kind === 'fillText' && op.call.text === glyph)
				.map((op) => (op.call.kind === 'fillText' ? op.call.x : 0))
				.sort((a, b) => a - b);
			const [bar1, bar2] = drawn.geometry.measures;
			const bar2Note2 = drawn.geometry.notes.filter(
				(n) => n.measureIndex === 1,
			)[1];
			if (!bar1 || !bar2 || !bar2Note2) {
				throw new Error('missing measure or note geometry');
			}
			const bar1Right = bar1.rect.x + bar1.rect.w;
			const bar2Right = bar2.rect.x + bar2.rect.w;
			const bar2Note2X = bar2Note2.rect.x;
			return { marks, bar1Right, bar2Right, bar2Note2X };
		};

		const breath = await engravePause('<breath-mark/>', '\uE4CE');
		const [b0, b1, b2] = breath.marks;
		expect(breath.marks).toHaveLength(3);
		expect(breath.bar1Right - (b0 ?? 0)).toBeLessThan(25);
		expect(b1 ?? 0).toBeLessThan(breath.bar2Note2X);
		expect(breath.bar2Note2X - (b1 ?? 0)).toBeLessThan(25);
		expect(breath.bar2Right - (b2 ?? 0)).toBeLessThan(35);

		const caesura = await engravePause('<caesura/>', '\uE4D1');
		const [c0, c1, c2] = caesura.marks;
		expect(caesura.marks).toHaveLength(3);
		expect(caesura.bar1Right - (c0 ?? 0)).toBeLessThan(35);
		expect(c1 ?? 0).toBeLessThan(caesura.bar2Note2X);
		expect(caesura.bar2Right - (c2 ?? 0)).toBeLessThan(45);
	});
});

async function systemStartOpening(fifths: number, bar2Notes: string) {
	const config = { ...DEFAULT_CONFIG, layout: DEFAULT_STANDARD_LAYOUT };
	const reader = new ScoreReader(new DynamicGlyphs());
	const gaps = new Gaps([], new GapInserter(reader));
	const engraver = ScoreEngraver.create(
		config,
		reader,
		gaps,
		new ElementFactory(),
		new SequenceFactory(reader, gaps),
	);
	const document =
		await new DefaultScoreParser().parse(`<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name/></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>4</divisions><key><fifths>${fifths}</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>
		</measure>
		<measure number="2">
			<print new-system="yes"/>
			${bar2Notes}
		</measure>
	</part></score-partwise>`);
	const { drawn } = engraver.engrave(
		document,
		new FakePaintProbe(),
		new DetachedViewport(),
		{ color: new InertDecoration(), halo: new InertDecoration() },
	);
	const ops = drawn.engraving?.ops ?? [];
	const clefs = ops.filter(
		(op) => op.call.kind === 'fillText' && op.call.text === '\uE050',
	);
	const sys2Clef = clefs.at(-1);
	if (sys2Clef?.call.kind !== 'fillText') {
		throw new Error('missing system-2 treble clef');
	}
	const sys2Y = sys2Clef.call.y;
	const headerOps = ops.filter(
		(op) =>
			op.call.kind === 'fillText' &&
			(op.call.text === '\uE050' || op.call.text === '\uE262') &&
			Math.abs(op.call.y - sys2Y) < 50,
	);
	const headerX = Math.max(
		...headerOps.map((op) => (op.call.kind === 'fillText' ? op.call.x : 0)),
	);
	const bar2NotesGeom = drawn.geometry.notes.filter(
		(n) => n.measureIndex === 1,
	);
	const graceX = Math.min(
		...bar2NotesGeom.filter((n) => n.mnote.isGrace).map((n) => n.rect.x),
	);
	const mainX = Math.min(
		...bar2NotesGeom.filter((n) => !n.mnote.isGrace).map((n) => n.rect.x),
	);
	return { headerX, graceX, mainX };
}

async function horizontalGeometry(
	mode: 'ignore' | 'follow' | 'strict',
	width: number,
	opts: HorizontalGeometryOptions = {},
) {
	const { body, following = '' } = opts;
	const config = {
		...DEFAULT_CONFIG,
		layout: { ...DEFAULT_STANDARD_LAYOUT, documentLayout: mode },
	};
	const reader = new ScoreReader(new DynamicGlyphs());
	const gaps = new Gaps([], new GapInserter(reader));
	const engraver = ScoreEngraver.create(
		config,
		reader,
		gaps,
		new ElementFactory(),
		new SequenceFactory(reader, gaps),
	);
	const document =
		await new DefaultScoreParser().parse(`<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1"><measure number="1" width="${width}">
	<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
	${
		body ??
		`<note default-x="110"><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
	<note default-x="240"><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>`
	}
	</measure>${following}</part></score-partwise>`);
	return engraver.engrave(
		document,
		new FakePaintProbe(),
		new DetachedViewport(),
		{ color: new InertDecoration(), halo: new InertDecoration() },
	).drawn.geometry;
}

interface HorizontalGeometryOptions {
	body?: string;
	following?: string;
}
