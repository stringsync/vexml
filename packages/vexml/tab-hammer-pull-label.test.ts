import { describe, expect, it } from 'bun:test';
import type { Chord, Note } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Beam,
	type RenderContext,
	type StaveNote,
	TabNote,
	TabStave,
	TickContext,
} from 'vexflow/core';
import { Appearance } from './appearance';
import { resolveConfig } from './config';
import {
	TAB_HAMMER_PULL_CURVE_GAP,
	TAB_HAMMER_PULL_LINE_GAP,
	TAB_HAMMER_PULL_STACK_GAP,
} from './constants';
import { DefaultScoreParser } from './default-score-parser';
import type { DirectionPlacer } from './direction-placer';
import { DynamicGlyphs } from './dynamic-glyphs';
import type { MarkingCurve } from './marking';
import { ScoreReader } from './score-reader';
import { snapshotConfig } from './snapshot-config';
import { SpannerBuilder } from './spanner-builder';
import { SpannerResolver } from './spanner-resolver';
import { SpillTracker } from './spill-tracker';
import {
	curveTopInRange,
	drawTabHammerPullLabel,
} from './tab-hammer-pull-label';
import type { VoiceTranslator } from './voice-translator';

const parser = new DefaultScoreParser();

describe('showTabHammerPullText config', () => {
	it('defaults to false and omits the flag from snapshotConfig until enabled', () => {
		const def = resolveConfig();
		expect(def.showTabHammerPullText).toBe(false);
		expect('showTabHammerPullText' in snapshotConfig(def)).toBe(false);

		const enabled = resolveConfig({ showTabHammerPullText: true });
		expect(enabled.showTabHammerPullText).toBe(true);
		expect(snapshotConfig(enabled).showTabHammerPullText).toBe(true);
	});
});

describe('HammerPullBuilder.buildLabels', () => {
	async function parseChords(measuresXml: string): Promise<Chord[]> {
		const doc = await parser.parse(wrapScore(measuresXml));
		const part = doc.score.parts[0];
		if (!part) {
			throw new Error('missing part');
		}
		return part.measures.flatMap((m) => m.chords);
	}

	it('labels explicit hammer-ons and pull-offs while leaving plain slurs unlabeled', async () => {
		const chords = await parseChords(`
      <measure number="1">
        <attributes><divisions>1</divisions><clef><sign>TAB</sign><line>5</line></clef></attributes>
        <note>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <slur number="1" type="start"/>
            <technical><string>2</string><fret>5</fret></technical>
          </notations>
        </note>
        <note>
          <pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <slur number="1" type="stop"/>
            <technical><string>2</string><fret>7</fret></technical>
          </notations>
        </note>
        <note>
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>5</fret>
              <hammer-on number="1" type="start"/>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>B</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>7</fret>
              <hammer-on number="1" type="stop"/>
              <pull-off number="2" type="start">P.O.</pull-off>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>5</fret>
              <pull-off number="2" type="stop"/>
            </technical>
          </notations>
        </note>
      </measure>
    `);
		const stave = new TabStave(0, 40, 400);
		const byTabLead = new Map<Note, TabNote>(
			chords.map((chord, i) => [
				chord.lead,
				placedTabNote(
					stave,
					[{ str: chord.lead.string ?? 1, fret: 5 }],
					40 + i * 60,
				),
			]),
		);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const labels = builder.buildHammerPullLabels(chords, byTabLead);
		expect(labels.map((l) => l.text)).toEqual(['H', 'P']);
		expect(labels[0]?.firstNote).toBe(byTabLead.get(must(chords[2]).lead));
		expect(labels[0]?.lastNote).toBe(byTabLead.get(must(chords[3]).lead));
		expect(labels[1]?.firstNote).toBe(byTabLead.get(must(chords[3]).lead));
		expect(labels[1]?.lastNote).toBe(byTabLead.get(must(chords[4]).lead));
	});

	it('gives each explicit technique under one long slur its own label', async () => {
		const chords = await parseChords(`
      <measure number="1">
        <attributes><divisions>1</divisions><clef><sign>TAB</sign><line>5</line></clef></attributes>
        <note>
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <slur number="1" type="start"/>
            <technical>
              <string>1</string><fret>5</fret>
              <hammer-on number="1" type="start">H</hammer-on>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>B</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <slur number="1" type="continue"/>
            <technical>
              <string>1</string><fret>7</fret>
              <hammer-on number="1" type="stop"/>
              <pull-off number="1" type="start">P</pull-off>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <slur number="1" type="stop"/>
            <technical>
              <string>1</string><fret>5</fret>
              <pull-off number="1" type="stop"/>
            </technical>
          </notations>
        </note>
      </measure>
    `);
		const stave = new TabStave(0, 40, 300);
		const byTabLead = new Map<Note, TabNote>(
			chords.map((chord, i) => [
				chord.lead,
				placedTabNote(stave, [{ str: 1, fret: 5 }], 40 + i * 70),
			]),
		);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		expect(builder.buildHammerPulls(chords, byTabLead)).toHaveLength(1);
		expect(
			builder.buildHammerPullLabels(chords, byTabLead).map((l) => l.text),
		).toEqual(['H', 'P']);
	});

	it('emits stacked bottom-string-first H/P specs for mixed chords and same-beat voices while deduplicating identical kinds', async () => {
		const chords = await parseChords(`
      <measure number="1">
        <attributes><divisions>1</divisions><clef><sign>TAB</sign><line>5</line></clef></attributes>
        <note>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>2</string><fret>7</fret>
              <pull-off number="1" type="start">P</pull-off>
            </technical>
          </notations>
        </note>
        <note>
          <chord/>
          <pitch><step>C</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>3</string><fret>5</fret>
              <hammer-on number="2" type="start">H</hammer-on>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>D</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>2</string><fret>5</fret>
              <pull-off number="1" type="stop"/>
              <hammer-on number="3" type="start">H</hammer-on>
            </technical>
          </notations>
        </note>
        <note>
          <chord/>
          <pitch><step>D</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>3</string><fret>7</fret>
              <hammer-on number="2" type="stop"/>
              <hammer-on number="4" type="start">H</hammer-on>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>2</string><fret>7</fret>
              <hammer-on number="3" type="stop"/>
            </technical>
          </notations>
        </note>
        <note>
          <chord/>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>3</string><fret>9</fret>
              <hammer-on number="4" type="stop"/>
            </technical>
          </notations>
        </note>
        <backup><duration>3</duration></backup>
        <note>
          <pitch><step>G</step><octave>3</octave></pitch>
          <duration>1</duration><voice>2</voice><type>quarter</type>
          <notations><technical><string>4</string><fret>5</fret></technical></notations>
        </note>
        <note>
          <pitch><step>A</step><octave>3</octave></pitch>
          <duration>1</duration><voice>2</voice><type>quarter</type>
          <notations>
            <technical>
              <string>4</string><fret>7</fret>
              <pull-off number="5" type="start">P</pull-off>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>G</step><octave>3</octave></pitch>
          <duration>1</duration><voice>2</voice><type>quarter</type>
          <notations>
            <technical>
              <string>4</string><fret>5</fret>
              <pull-off number="5" type="stop"/>
            </technical>
          </notations>
        </note>
      </measure>
    `);
		const stave = new TabStave(0, 40, 400);
		const beatX = [40, 140, 240];
		const byTabLead = new Map<Note, TabNote>();
		chords.forEach((chord, idx) => {
			const slot = idx % 3;
			byTabLead.set(
				chord.lead,
				placedTabNote(
					stave,
					chord.notes.map((n) => ({ str: n.string ?? 1, fret: n.fret ?? 5 })),
					must(beatX[slot]),
				),
			);
		});
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const labels = builder.buildHammerPullLabels(chords, byTabLead);
		expect(labels.map((l) => l.text)).toEqual(['H', 'P', 'P', 'H']);

		const voice1Only = chords.slice(0, 3);
		expect(
			builder.buildHammerPullLabels(voice1Only, byTabLead).map((l) => l.text),
		).toEqual(['H', 'P', 'H']);
	});

	it('produces a single opening-stub label when wrapping across systems and skips print-object="no"', async () => {
		const chords = await parseChords(`
      <measure number="1">
        <attributes><divisions>1</divisions><clef><sign>TAB</sign><line>5</line></clef></attributes>
        <note>
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>5</fret>
              <hammer-on number="1" type="start">H</hammer-on>
            </technical>
          </notations>
        </note>
      </measure>
      <measure number="2">
        <note>
          <pitch><step>B</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>7</fret>
              <hammer-on number="1" type="stop"/>
            </technical>
          </notations>
        </note>
        <note print-object="no">
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>5</fret>
              <pull-off number="2" type="start">P</pull-off>
            </technical>
          </notations>
        </note>
        <note>
          <pitch><step>G</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>3</fret>
              <pull-off number="2" type="stop"/>
            </technical>
          </notations>
        </note>
      </measure>
    `);
		const sys0 = new TabStave(0, 40, 200);
		const sys1 = new TabStave(0, 220, 200);
		const byTabLead = new Map<Note, TabNote>([
			[must(chords[0]).lead, placedTabNote(sys0, [{ str: 1, fret: 5 }], 150)],
			[must(chords[1]).lead, placedTabNote(sys1, [{ str: 1, fret: 7 }], 40)],
			[must(chords[2]).lead, placedTabNote(sys1, [{ str: 1, fret: 5 }], 90)],
			[must(chords[3]).lead, placedTabNote(sys1, [{ str: 1, fret: 3 }], 140)],
		]);
		const builder = new SpannerBuilder(new ScoreReader(new DynamicGlyphs()));
		const labels = builder.buildHammerPullLabels(chords, byTabLead, {
			wraps: (from, to) => from.getStave() !== to.getStave(),
		});
		expect(labels).toHaveLength(1);
		expect(labels[0]?.text).toBe('H');
		expect(labels[0]?.firstNote).toBe(byTabLead.get(must(chords[0]).lead));
		expect(labels[0]?.lastNote).toBeNull();
	});
});

describe('drawTabHammerPullLabel placement and collision avoidance', () => {
	it('evaluates cubic curve top accurately within horizontal bounds', () => {
		const curve: MarkingCurve = {
			p0: { x: 100, y: 100 },
			cp1: { x: 125, y: 76 },
			cp2: { x: 175, y: 76 },
			p1: { x: 200, y: 100 },
			thickness: 2,
			dash: null,
		};
		expect(curveTopInRange(curve, 145, 155)).toBeCloseTo(81, 0);
		expect(curveTopInRange(curve, 220, 240)).toBeNull();
	});

	it('lifts labels clear of top-string curves, upward beams, and overlapping staggered voices', () => {
		const stave = new TabStave(0, 100, 300);
		const lineTop = stave.getYForLine(0);
		const n1 = placedTabNote(stave, [{ str: 3, fret: 5 }], 40);
		const n2 = placedTabNote(stave, [{ str: 3, fret: 7 }], 140);
		const { context, drawn, fonts } = fakeTextContext();
		const placed: Rect[] = [];

		const inner = must(
			drawTabHammerPullLabel(
				{ firstNote: n1, lastNote: n2, text: 'H' },
				{
					context,
					labelFont: 'sans-serif',
					curves: [],
					rowNotes: [n1, n2],
					placed,
				},
			),
		);
		expect(drawn[0]?.y).toBe(lineTop - TAB_HAMMER_PULL_LINE_GAP);
		expect(fonts[0]).toMatchObject({ weight: 'bold', style: 'italic' });

		const staggered = must(
			drawTabHammerPullLabel(
				{ firstNote: n1, lastNote: n2, text: 'P' },
				{
					context,
					labelFont: 'sans-serif',
					curves: [],
					rowNotes: [n1, n2],
					placed,
				},
			),
		);
		expect(staggered.rect.bottom).toBeLessThanOrEqual(
			inner.rect.top - TAB_HAMMER_PULL_STACK_GAP,
		);

		const topCurve: MarkingCurve = {
			p0: { x: 150, y: lineTop - 12 },
			cp1: { x: 175, y: lineTop - 24 },
			cp2: { x: 225, y: lineTop - 24 },
			p1: { x: 250, y: lineTop - 12 },
			thickness: 2,
			dash: null,
		};
		const t1 = placedTabNote(stave, [{ str: 1, fret: 5 }], 150);
		const t2 = placedTabNote(stave, [{ str: 1, fret: 7 }], 250);
		const overArc = drawTabHammerPullLabel(
			{ firstNote: t1, lastNote: t2, text: 'H' },
			{
				context,
				labelFont: 'sans-serif',
				curves: [topCurve],
				rowNotes: [t1, t2],
				placed: [],
			},
		);
		expect(overArc).not.toBeNull();
		expect(overArc?.rect.bottom).toBeLessThanOrEqual(
			lineTop - 22 - TAB_HAMMER_PULL_CURVE_GAP + 0.5,
		);

		const b1 = placedTabNote(stave, [{ str: 3, fret: 5 }], 40, {
			stemDirection: 1,
			duration: '8',
		});
		const b2 = placedTabNote(stave, [{ str: 3, fret: 7 }], 120, {
			stemDirection: 1,
			duration: '8',
		});
		new Beam([b1, b2]);
		const overBeam = drawTabHammerPullLabel(
			{ firstNote: b1, lastNote: b2, text: 'H' },
			{
				context,
				labelFont: 'sans-serif',
				curves: [],
				rowNotes: [b1, b2],
				placed: [],
			},
		);
		expect(overBeam).not.toBeNull();
		expect(overBeam?.rect.bottom).toBeLessThan(b1.getStemExtents().topY);
	});
});

describe('SpannerResolver tab hammer-pull label integration', () => {
	it('skips labels when disabled and reports headroom + cross-barline annotation bands when enabled', async () => {
		const doc = await parser.parse(
			wrapScore(`
      <measure number="1">
        <attributes><divisions>1</divisions><clef><sign>TAB</sign><line>5</line></clef></attributes>
        <note>
          <pitch><step>A</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>5</fret>
              <hammer-on number="1" type="start">H</hammer-on>
            </technical>
          </notations>
        </note>
      </measure>
      <measure number="2">
        <note>
          <pitch><step>B</step><octave>4</octave></pitch>
          <duration>1</duration><voice>1</voice><type>quarter</type>
          <notations>
            <technical>
              <string>1</string><fret>7</fret>
              <hammer-on number="1" type="stop"/>
            </technical>
          </notations>
        </note>
      </measure>
    `),
		);
		const chords = must(doc.score.parts[0]).measures.flatMap((m) => m.chords);
		const stave1 = new TabStave(0, 100, 200);
		const stave2 = new TabStave(200, 100, 200);
		const n1 = placedTabNote(stave1, [{ str: 1, fret: 5 }], 150);
		const n2 = placedTabNote(stave2, [{ str: 1, fret: 7 }], 20);
		const byTabLead = new Map<Note, TabNote>([
			[must(chords[0]).lead, n1],
			[must(chords[1]).lead, n2],
		]);

		const run = (showTabHammerPullText: boolean) => {
			const { context, drawn } = fakeTextContext();
			const spill = new SpillTracker();
			const page = { top: Infinity, bottom: 0 };
			const lineTop = stave2.getYForLine(0);
			const crossBarChord = new Rect(180, lineTop - 24, 30, 16);
			const crossBarWords = new Rect(170, lineTop - 20, 45, 14);
			const resolver = new SpannerResolver({
				context,
				spanners: new SpannerBuilder(new ScoreReader(new DynamicGlyphs())),
				translator: {
					noteheadHalfWidth: () => 5,
				} as unknown as VoiceTranslator,
				spill,
				directionPlacer: {
					drawDirectionLines: () => {},
					belowWordsOn: () => [],
					aboveWordsOn: (s: unknown) => (s === stave2 ? [crossBarWords] : []),
					aboveAnnotationsOn: (s: unknown) =>
						s === stave2 ? [crossBarChord] : [],
					dynamicsOn: () => [],
				} as unknown as DirectionPlacer,
				reporter: {
					noteObstacle: (_n: StaveNote) => new Rect(0, 0, 0, 0),
					lyricObstacles: () => [],
					dropLyricsBelow: () => {},
					growPageTop: (top: number) => {
						page.top = Math.min(page.top, top);
					},
					growPageBottom: (bottom: number) => {
						page.bottom = Math.max(page.bottom, bottom);
					},
				},
				octaveShiftSpans: [],
				directionLineSpans: [],
				showTabSlideText: false,
				showTabHammerPullText,
				scratchViewport: new Rect(0, 0, 600, 400),
				systemOfMeasure: () => 0,
				appearance: Appearance.NONE,
				notationFont: 'Bravura',
				labelFont: 'Source Sans 3',
			});
			resolver.registerStave(stave1, 0, 0);
			resolver.registerStave(stave2, 0, 0);
			resolver.addTabChords(chords);
			resolver.resolve({ byLead: new Map(), byTabLead });
			return { drawn, bands: resolver.observedOttavaBands().get(0), page };
		};

		const off = run(false);
		expect(off.drawn).toHaveLength(0);
		expect(off.bands).toBeUndefined();

		const on = run(true);
		expect(on.drawn.map((d) => d.text)).toEqual(['H']);
		expect(on.bands).toBeDefined();
		expect(on.bands?.length).toBeGreaterThan(0);
		expect(on.page.top).toBeLessThan(stave1.getYForLine(0) - 24);
	});
});

interface PlacedTabNoteOptions {
	stemDirection?: number;
	duration?: string;
}

function must<T>(value: T | null | undefined, label = 'value'): T {
	if (value === null || value === undefined) {
		throw new Error(`missing ${label}`);
	}
	return value;
}

function wrapScore(measuresXml: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">
    ${measuresXml}
  </part>
</score-partwise>`;
}

function placedTabNote(
	stave: TabStave,
	positions: { str: number; fret: number }[],
	x: number,
	opts: PlacedTabNoteOptions = {},
): TabNote {
	const note = new TabNote(
		{
			positions,
			duration: opts.duration ?? 'q',
			stemDirection: opts.stemDirection,
		},
		opts.stemDirection !== undefined,
	).setStave(stave);
	new TickContext().addTickable(note).preFormat().setX(x);
	return note;
}

function fakeTextContext() {
	const drawn: { text: string; x: number; y: number }[] = [];
	const fonts: {
		family: unknown;
		size: unknown;
		weight: unknown;
		style: unknown;
	}[] = [];
	const context = {
		save() {},
		restore() {},
		openGroup() {},
		closeGroup() {},
		getDefaultStyle() {
			return {};
		},
		setDefaultStyle() {},
		beginPath() {},
		moveTo() {},
		lineTo() {},
		bezierCurveTo() {},
		closePath() {},
		fill() {},
		stroke() {},
		setFont(family: unknown, size: unknown, weight: unknown, style: unknown) {
			fonts.push({ family, size, weight, style });
		},
		setFillStyle() {},
		setStrokeStyle() {},
		measureText(text: string) {
			return { width: text.length * 8 };
		},
		fillText(text: string, x: number, y: number) {
			drawn.push({ text, x, y });
		},
	} as unknown as RenderContext;
	return { context, drawn, fonts };
}
