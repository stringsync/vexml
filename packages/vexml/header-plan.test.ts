import { describe, expect, it } from 'bun:test';
import { type Config, DEFAULT_CONFIG } from './config';
import {
	HEADER_CREDIT_SIZE,
	HEADER_TITLE_SIZE,
	PAGE_MARGIN_X,
} from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { HeaderPlan, headerEnclosurePadding } from './header-plan';
import { renderedScore } from './render-harness';
import type {
	CreditStyle,
	ScoreHeader,
	ScoreHeaderStyles,
	TextFormat,
} from './score-reader';

describe('HeaderPlan', () => {
	const header: ScoreHeader = {
		title: 'Air',
		subtitles: ['BWV 1068'],
		left: ['Anon.'],
		right: ['J. S. Bach', 'arr. A. Arranger'],
		symbols: [],
		footer: [],
	};
	const on: Config = { ...DEFAULT_CONFIG, showHeader: true };

	it('plans nothing while the header is off, empty, or panoramic', () => {
		expect(HeaderPlan.of(DEFAULT_CONFIG, header)).toBeNull();
		expect(HeaderPlan.of(on, null)).toBeNull();
		expect(
			HeaderPlan.of(
				{
					...on,
					layout: {
						type: 'panoramic',
						scale: 1,
						stickySignatures: false,
						fitHeight: null,
					},
				},
				header,
			),
		).toBeNull();
	});

	it('centers the title and subtitles, then hangs the side columns under them', () => {
		const lines = HeaderPlan.of(on, header)?.lines(800) ?? [];
		expect(lines.map(({ text, align, x }) => ({ text, align, x }))).toEqual([
			{ text: 'Air', align: 'center', x: 400 },
			{ text: 'BWV 1068', align: 'center', x: 400 },
			{ text: 'Anon.', align: 'left', x: PAGE_MARGIN_X },
			{ text: 'J. S. Bach', align: 'right', x: 800 - PAGE_MARGIN_X },
			{ text: 'arr. A. Arranger', align: 'right', x: 800 - PAGE_MARGIN_X },
		]);
		expect(lines[0]).toMatchObject({
			baseline: HEADER_TITLE_SIZE,
			weight: 'bold',
		});
		// The left and right columns share their rows.
		expect(lines[2]?.baseline).toBe(lines[3]?.baseline);
		expect(
			(lines[4]?.baseline ?? 0) - (lines[3]?.baseline ?? 0),
		).toBeGreaterThan(HEADER_CREDIT_SIZE);
	});

	it('reaches below its lowest baseline, by the line descent', () => {
		const plan = HeaderPlan.of(on, header);
		const last = plan?.lines(800).at(-1)?.baseline ?? 0;
		expect(plan?.height(800)).toBeGreaterThan(last);
	});

	it('drops the right credit under the left when the page is too narrow for both', () => {
		const plan = HeaderPlan.of(on, {
			...header,
			left: ['Words by Anonymous Poet'],
			right: ['Johann Sebastian Bach'],
		});
		const wide = plan?.lines(800) ?? [];
		const narrow = plan?.lines(300) ?? [];
		expect(wide[2]?.baseline).toBe(wide[3]?.baseline);
		expect(narrow[3]?.baseline).toBeGreaterThan(narrow[2]?.baseline ?? 0);
	});

	it('anchors docY baselines relative to the highest credit under documentLayout', () => {
		const follow: Config = {
			...on,
			layout: {
				type: 'standard',
				referenceWidth: 860,
				honorSystemBreaks: true,
				documentLayout: 'follow',
				overflow: 'wrap',
			},
		};
		const plan = HeaderPlan.of(
			follow,
			{
				title: 'The Title',
				subtitles: ['A subtitle without a type'],
				left: [],
				right: [],
				symbols: [],
				footer: [],
			},
			{
				pageHeight: 660,
				title: { fontSize: 24, defaultX: 430, defaultY: 440 },
				subtitles: [{ fontSize: 14, defaultX: 430, defaultY: 360 }],
				left: [],
				right: [],
				footer: [],
			},
		);
		const lines = plan?.lines(860) ?? [];
		expect(lines).toHaveLength(2);
		expect(lines[0]?.baseline).toBe(24);
		expect(lines[1]?.baseline).toBe(104);
		expect(plan?.height(860)).toBeCloseTo(104 + 14 * 0.35, 5);
	});

	const DOC_HEADER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <defaults>
    <page-layout>
      <page-height>660</page-height>
      <page-width>860</page-width>
    </page-layout>
  </defaults>
  <credit>
    <credit-type>title</credit-type>
    <credit-words default-x="430" default-y="440" font-size="24" justify="center">The Title</credit-words>
  </credit>
  <credit>
    <credit-words default-x="430" default-y="360" font-size="14" halign="center">A subtitle without a type</credit-words>
  </credit>
  <part-list>
    <score-part id="P1">
      <part-name print-object="no">Part</part-name>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <rest/>
        <duration>4</duration>
        <voice>1</voice>
        <type>whole</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

	const textOpsInScoreSpace = (
		ops: readonly { call: { kind: string; text?: string; y?: number } }[],
		originY: number,
	) =>
		ops
			.filter(
				(op): op is { call: { kind: 'fillText'; text: string; y: number } } =>
					op.call.kind === 'fillText',
			)
			.map((op) => ({ text: op.call.text, scoreY: op.call.y + originY }));

	it.each([
		['standard', 'follow'],
		['standard', 'strict'],
		['paged', 'follow'],
		['paged', 'strict'],
	] as const)(
		'keeps docY credit-words inside the cropped canvas (%s %s)',
		async (layoutType, documentLayout) => {
			const doc = await new DefaultScoreParser().parse(DOC_HEADER_XML);
			const layout: Config['layout'] =
				layoutType === 'paged'
					? {
							type: 'paged',
							pageWidth: 860,
							pageHeight: 660,
							margin: 40,
							honorSystemBreaks: true,
							documentLayout,
							overflow: 'wrap',
						}
					: {
							type: 'standard',
							referenceWidth: 860,
							honorSystemBreaks: true,
							documentLayout,
							overflow: 'wrap',
						};
			const { score, stage } = await renderedScore(doc, {
				showHeader: true,
				layout,
			});
			const engraving = stage.engravings.at(-1);
			expect(engraving).toBeDefined();
			const texts = textOpsInScoreSpace(
				engraving?.ops ?? [],
				engraving?.origin.y ?? 0,
			);
			const title = texts.find((t) => t.text === 'The Title');
			const subtitle = texts.find(
				(t) => t.text === 'A subtitle without a type',
			);
			const firstStaveTop = score.getSystems()[0]?.rect.y ?? Infinity;
			expect(title).toBeDefined();
			expect(subtitle).toBeDefined();
			// Both baselines stay well inside the canvas top and above the first system.
			expect((title?.scoreY ?? 0) - 24).toBeGreaterThanOrEqual(0);
			expect((subtitle?.scoreY ?? 0) - 14).toBeGreaterThanOrEqual(0);
			expect(subtitle?.scoreY ?? Infinity).toBeLessThan(firstStaveTop);
			// Preserves the authored 80px vertical separation (440 - 360).
			expect((subtitle?.scoreY ?? 0) - (title?.scoreY ?? 0)).toBeCloseTo(80, 1);
		},
	);

	it('places docY credit-words at exact page coordinates in paged layout with top-system-distance', async () => {
		const xml = DOC_HEADER_XML.replace(
			'</page-layout>',
			`</page-layout>
    <system-layout>
      <top-system-distance>310</top-system-distance>
    </system-layout>`,
		);
		const doc = await new DefaultScoreParser().parse(xml);
		const { score, stage } = await renderedScore(doc, {
			showHeader: true,
			layout: {
				type: 'paged',
				pageWidth: 860,
				pageHeight: 660,
				margin: 40,
				honorSystemBreaks: true,
				documentLayout: 'follow',
				overflow: 'wrap',
			},
		});
		const engraving = stage.engravings.at(-1);
		const texts = textOpsInScoreSpace(
			engraving?.ops ?? [],
			engraving?.origin.y ?? 0,
		);
		const title = texts.find((t) => t.text === 'The Title');
		const subtitle = texts.find((t) => t.text === 'A subtitle without a type');
		const firstStaveTop = score.getSystems()[0]?.rect.y ?? Infinity;
		// Exact page-top coordinates: 660 - 440 = 220 and 660 - 360 = 300.
		expect(title?.scoreY).toBeCloseTo(220, 1);
		expect(subtitle?.scoreY).toBeCloseTo(300, 1);
		expect(subtitle?.scoreY ?? Infinity).toBeLessThan(firstStaveTop);
	});

	it('reserves extra vertical room for enclosed header and footer lines', () => {
		const enclosedFormat: TextFormat = {
			valign: null,
			family: null,
			italic: null,
			bold: null,
			scale: 1,
			enclosure: 'rectangle',
			underline: 0,
			rotation: 0,
			align: null,
		};
		const enclosed: CreditStyle = { format: enclosedFormat };
		const none: CreditStyle = {
			format: { ...enclosedFormat, enclosure: 'none' },
		};
		const withFooter: ScoreHeader = { ...header, footer: ['Copyright'] };
		const base = HeaderPlan.of(on, withFooter);
		const withNone = HeaderPlan.of(on, withFooter, {
			title: none,
			subtitles: [],
			left: [],
			right: [],
			footer: [none],
		});
		const styles: ScoreHeaderStyles = {
			title: enclosed,
			subtitles: [],
			left: [],
			right: [],
			footer: [enclosed],
		};
		const withBox = HeaderPlan.of(on, withFooter, styles);
		const titlePad = headerEnclosurePadding(HEADER_TITLE_SIZE);
		expect(withNone?.height(800)).toBe(base?.height(800));
		expect(withBox?.height(800)).toBe((base?.height(800) ?? 0) + 2 * titlePad);
		expect(withBox?.lines(800)[0]?.baseline).toBe(HEADER_TITLE_SIZE + titlePad);
		expect(withBox?.footer(800).height).toBeGreaterThan(
			base?.footer(800).height ?? 0,
		);
	});

	it('draws an enclosure stroke around an enclosed credit-words header line', async () => {
		const scoreWith = (enclosureAttr: string) => `<?xml version="1.0"?>
<score-partwise version="4.0">
  <credit>
    <credit-type>title</credit-type>
    <credit-words font-size="24" justify="center"${enclosureAttr}>The </credit-words>
    <credit-words>Title</credit-words>
  </credit>
  <part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><rest/><duration>4</duration><voice>1</voice><type>whole</type></note>
  </measure></part>
</score-partwise>`;
		const strokeCount = (
			ops: readonly { call: { kind: string } }[] | undefined,
		): number => (ops ?? []).filter((op) => op.call.kind === 'stroke').length;

		const parser = new DefaultScoreParser();
		const plain = await renderedScore(await parser.parse(scoreWith('')), {
			showHeader: true,
		});
		const boxed = await renderedScore(
			await parser.parse(scoreWith(' enclosure="rectangle"')),
			{ showHeader: true },
		);
		const explicitNone = await renderedScore(
			await parser.parse(scoreWith(' enclosure="none"')),
			{ showHeader: true },
		);

		const plainStrokes = strokeCount(plain.stage.engravings[0]?.ops);
		expect(strokeCount(boxed.stage.engravings[0]?.ops)).toBe(plainStrokes + 1);
		expect(strokeCount(explicitNone.stage.engravings[0]?.ops)).toBe(
			plainStrokes,
		);
	});
});
