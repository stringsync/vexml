import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { LYRIC_PADDING } from './constants';
import { PaintDecoder } from './paint-decoder';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';

describe('lyric extender start and system breaks', () => {
	it.each(['below', 'above'] as const)(
		'starts the extender strictly to the right of the syllable on a braced system-start measure (%s)',
		async (placement) => {
			const { elements, texts, strokes } = await renderOps(
				bracedScore(placement),
			);
			const meLyric = elements
				.markings()
				.find((m) => m.getKind() === 'lyric' && m.rect.x > 250);
			const meText = texts.find((t) => t.text === 'me');
			expect(meLyric).toBeDefined();
			expect(meText).toBeDefined();
			if (!meLyric || !meText) {
				return;
			}
			const extender = strokes.find(
				(s) => Math.abs(s.y - meText.y) <= 1.5 && s.x2 - s.x1 > 40,
			);
			expect(extender).toBeDefined();
			const syllableRight = meLyric.rect.right - LYRIC_PADDING;
			expect(extender?.x1).toBeGreaterThanOrEqual(syllableRight - 0.5);
		},
	);

	it.each(['below', 'above'] as const)(
		'carries a bare <extend/> across a system break (%s) and stops before cautionary signatures',
		async (placement) => {
			const { elements, texts, strokes } = await renderOps(
				bareBreakScore({ placement, cautionary: true }),
				700,
			);
			const starsText = texts.find((t) => t.text === 'stars,');
			const measures = elements.measures();
			const m1 = measures[0];
			const m2 = measures[1];
			const m2Note = elements.notes().at(-1);
			expect(starsText).toBeDefined();
			expect(m1).toBeDefined();
			expect(m2).toBeDefined();
			expect(m2Note).toBeDefined();
			if (!starsText || !m1 || !m2 || !m2Note) {
				return;
			}

			const outgoing = strokes.find(
				(s) =>
					Math.abs(s.y - starsText.y) <= 1.5 &&
					s.x1 >= starsText.x &&
					s.x2 <= m1.rect.right + 1,
			);
			expect(outgoing).toBeDefined();
			expect(outgoing?.x1).toBeGreaterThan(starsText.x);
			expect(outgoing?.x2).toBeLessThan(m1.rect.right - 20);

			const m2StaveLines = strokes.filter(
				(s) =>
					s.x1 === m2.rect.x &&
					Math.abs(s.x2 - m2.rect.right) <= 1 &&
					s.y > starsText.y + 40,
			);
			const m2Top = Math.min(...m2StaveLines.map((s) => s.y));
			const m2Bottom = Math.max(...m2StaveLines.map((s) => s.y));

			const resumed = strokes.find(
				(s) =>
					s.y !== outgoing?.y &&
					s.x1 >= m2.rect.x &&
					s.x1 < m2Note.rect.x &&
					s.x2 >= m2Note.rect.x &&
					s.x2 <= m2Note.rect.right + 8 &&
					(placement === 'below' ? s.y > m2Bottom : s.y < m2Top),
			);
			expect(resumed).toBeDefined();
		},
	);

	it.each([
		[
			'a new syllable',
			`<note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>16</duration><voice>1</voice><type>whole</type>
        <lyric number="1"><syllabic>single</syllabic><text>next</text></lyric>
      </note>`,
		],
		[
			'a rest',
			`<note><rest/><duration>16</duration><voice>1</voice><type>whole</type></note>`,
		],
	] as const)(
		'does not carry a bare <extend/> across a system break when the next system opens with %s',
		async (_label, bar2Content) => {
			const { elements, texts, strokes } = await renderOps(
				bareBreakScore({ bar2Content }),
				700,
			);
			const starsText = texts.find((t) => t.text === 'stars,');
			const m1 = elements.measures()[0];
			expect(starsText).toBeDefined();
			expect(m1).toBeDefined();
			if (!starsText || !m1) {
				return;
			}
			const outgoing = strokes.find(
				(s) =>
					Math.abs(s.y - starsText.y) <= 1.5 &&
					s.x1 >= starsText.x &&
					s.x2 <= m1.rect.right + 1,
			);
			expect(outgoing).toBeUndefined();
		},
	);
});

interface HorizontalStroke {
	readonly x1: number;
	readonly x2: number;
	readonly y: number;
}

interface TextDraw {
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly right: number;
}

async function renderOps(xml: string, width = 900) {
	const { score } = await renderedScore(new MDOMParser().parseFromString(xml), {
		layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: width },
	});
	const snapshot = score.snapshot();
	if (!snapshot.engraving) {
		throw new Error('expected snapshot engraving');
	}
	const ops: PaintOp[] = new PaintDecoder(snapshot.paint).decode(
		snapshot.engraving.ops,
	);
	const texts: TextDraw[] = [];
	const strokes: HorizontalStroke[] = [];
	for (const op of ops) {
		if (op.call.kind === 'fillText' && op.bounds) {
			texts.push({
				text: op.call.text,
				x: op.call.x,
				y: op.call.y,
				right: op.bounds.right,
			});
		} else if (
			op.call.kind === 'stroke' &&
			op.path &&
			op.path.length === 2 &&
			op.path[0]?.kind === 'moveTo' &&
			op.path[1]?.kind === 'lineTo'
		) {
			const [x1, y1] = op.path[0].args;
			const [x2, y2] = op.path[1].args;
			if (
				typeof x1 === 'number' &&
				typeof y1 === 'number' &&
				typeof x2 === 'number' &&
				typeof y2 === 'number' &&
				Math.abs(y1 - y2) < 0.1 &&
				x2 > x1
			) {
				strokes.push({ x1, x2, y: y1 });
			}
		}
	}
	const elements = score.getElements();
	return { score, elements, texts, strokes };
}

function bracedScore(placement: 'below' | 'above' = 'below'): string {
	return `
<score-partwise version="4.0">
  <part-list>
    <part-group type="start" number="1"><group-symbol>brace</group-symbol></part-group>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
    <part-group type="stop" number="1"/>
  </part-list>
  <part id="P1">
    <measure number="11">
      <attributes>
        <divisions>256</divisions>
        <key><fifths>-4</fifths><mode>major</mode></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>512</duration><voice>1</voice><type>half</type>
        <lyric number="1" placement="${placement}"><syllabic>end</syllabic><text>stound</text></lyric>
      </note>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>512</duration><tie type="start"/><voice>1</voice><type>half</type>
        <notations><tied type="start"/></notations>
        <lyric number="1" placement="${placement}"><syllabic>single</syllabic><text>me</text><extend/></lyric>
      </note>
    </measure>
    <measure number="12">
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1024</duration><tie type="stop"/><voice>1</voice><type>whole</type>
        <notations><tied type="stop"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`;
}

function bareBreakScore(opts: BareBreakScoreOptions): string {
	const placement = opts.placement ?? 'below';
	const cautionary = opts.cautionary
		? '<attributes><key><fifths>-2</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>'
		: '';
	const bar2Notes =
		opts.bar2Content ??
		`<note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>16</duration><voice>1</voice><type>whole</type>
        <notations><tied type="stop"/></notations>
      </note>`;
	return `
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>8</duration><voice>1</voice><type>half</type>
        <lyric number="1" placement="${placement}"><syllabic>single</syllabic><text>oh</text></lyric>
      </note>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>8</duration><voice>1</voice><type>half</type>
        <notations><tied type="start"/></notations>
        <lyric number="1" placement="${placement}"><syllabic>single</syllabic><text>stars,</text><extend/></lyric>
      </note>
    </measure>
    <measure number="2">
      <print new-system="yes"/>
      ${cautionary}
      ${bar2Notes}
    </measure>
  </part>
</score-partwise>`;
}

interface BareBreakScoreOptions {
	readonly placement?: 'below' | 'above';
	readonly cautionary?: boolean;
	readonly bar2Content?: string;
}
