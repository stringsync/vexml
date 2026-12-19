import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('multi-voice articulation clearance', () => {
	it('deduplicates shared-beat accents and keeps tuplet brackets clear on 4-voice percussion', async () => {
		const doc = new MDOMParser().parseFromString(
			polyrhythmXml({
				v1Artic: 'accent',
				v2Artic: 'accent',
				v3Artic: 'accent',
				v4Artic: 'accent',
			}),
		);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const aboveAccents = ops.filter(
			(op) => op.call.kind === 'fillText' && op.call.text === ACCENT_ABOVE,
		);
		const belowAccents = ops.filter(
			(op) => op.call.kind === 'fillText' && op.call.text === ACCENT_BELOW,
		);
		expect(aboveAccents).toHaveLength(1);
		expect(belowAccents).toHaveLength(1);

		const above = aboveAccents[0]?.call;
		const below = belowAccents[0]?.call;
		if (above?.kind !== 'fillText' || below?.kind !== 'fillText') {
			throw new Error('expected fillText');
		}
		const bracketArms = ops
			.filter(
				(op) => op.call.kind === 'fillRect' && op.call.h <= 2 && op.call.w > 40,
			)
			.map((op) => {
				if (op.call.kind !== 'fillRect') {
					throw new Error('expected fillRect');
				}
				return op.call;
			});
		const aboveArms = bracketArms.filter((r) => r.y < above.y);
		const belowArms = bracketArms.filter((r) => r.y > below.y);
		expect(aboveArms.length).toBeGreaterThanOrEqual(2);
		expect(belowArms.length).toBeGreaterThanOrEqual(4);

		const aboveBracketY = Math.max(...aboveArms.map((r) => r.y));
		expect(aboveBracketY + 10).toBeLessThan(above.y - 8);

		const belowBracketYs = [
			...new Set(belowArms.map((r) => Math.round(r.y))),
		].sort((a, b) => a - b);
		expect(belowBracketYs.length).toBe(2);
		const [firstBelowY, secondBelowY] = belowBracketYs;
		if (firstBelowY === undefined || secondBelowY === undefined) {
			throw new Error('expected two below brackets');
		}
		expect(firstBelowY - 10).toBeGreaterThan(below.y);
		expect(secondBelowY - firstBelowY).toBeGreaterThanOrEqual(14);
	});

	it('stacks distinct same-side articulations across voices without overlap', async () => {
		const doc = new MDOMParser().parseFromString(
			polyrhythmXml({
				v1Artic: 'staccato',
				v2Artic: 'staccato',
				v3Artic: 'accent',
				v4Artic: 'accent',
			}),
		);
		const { stage } = await renderedScore(doc);
		const ops = stage.engravings.at(-1)?.ops ?? [];

		const textY = (glyph: string): number | undefined => {
			const op = ops.find(
				(entry) => entry.call.kind === 'fillText' && entry.call.text === glyph,
			);
			return op?.call.kind === 'fillText' ? op.call.y : undefined;
		};

		const aboveDotY = textY(STACCATO_ABOVE);
		const aboveAccentY = textY(ACCENT_ABOVE);
		const belowDotY = textY(STACCATO_BELOW);
		const belowAccentY = textY(ACCENT_BELOW);

		if (
			aboveDotY === undefined ||
			aboveAccentY === undefined ||
			belowDotY === undefined ||
			belowAccentY === undefined
		) {
			throw new Error('expected above and below staccato and accent');
		}

		expect(aboveAccentY).toBeLessThan(aboveDotY - 6);
		expect(belowAccentY).toBeGreaterThan(belowDotY + 6);
	});
});

const ACCENT_ABOVE = '\uE4A0';
const ACCENT_BELOW = '\uE4A1';
const STACCATO_ABOVE = '\uE4A2';
const STACCATO_BELOW = '\uE4A3';

function polyrhythmXml(opts: PolyrhythmArticulations): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Polyrhythm</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>420</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>percussion</sign><line>2</line></clef>
      </attributes>
      <note><unpitched><display-step>E</display-step><display-octave>5</display-octave></unpitched><duration>420</duration><voice>1</voice><type>quarter</type><stem>up</stem><notations><articulations><${opts.v1Artic}/></articulations></notations></note>
      <note><unpitched><display-step>E</display-step><display-octave>5</display-octave></unpitched><duration>420</duration><voice>1</voice><type>quarter</type><stem>up</stem></note>
      <note><unpitched><display-step>E</display-step><display-octave>5</display-octave></unpitched><duration>420</duration><voice>1</voice><type>quarter</type><stem>up</stem></note>
      <note><unpitched><display-step>E</display-step><display-octave>5</display-octave></unpitched><duration>420</duration><voice>1</voice><type>quarter</type><stem>up</stem></note>
      <backup><duration>1680</duration></backup>
      <note><unpitched><display-step>A</display-step><display-octave>4</display-octave></unpitched><duration>560</duration><voice>2</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem><notations><tuplet type="start" number="2" bracket="yes" show-number="actual"/><articulations><${opts.v2Artic}/></articulations></notations></note>
      <note><unpitched><display-step>A</display-step><display-octave>4</display-octave></unpitched><duration>560</duration><voice>2</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem></note>
      <note><unpitched><display-step>A</display-step><display-octave>4</display-octave></unpitched><duration>560</duration><voice>2</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem><notations><tuplet type="stop" number="2"/></notations></note>
      <backup><duration>1680</duration></backup>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>336</duration><voice>3</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>up</stem><notations><tuplet type="start" number="3" bracket="yes" show-number="actual"/><articulations><${opts.v3Artic}/></articulations></notations></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>336</duration><voice>3</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>up</stem></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>336</duration><voice>3</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>up</stem></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>336</duration><voice>3</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>up</stem></note>
      <note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>336</duration><voice>3</voice><type>quarter</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>up</stem><notations><tuplet type="stop" number="3"/></notations></note>
      <backup><duration>1680</duration></backup>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>240</duration><voice>4</voice><type>quarter</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem><notations><tuplet type="start" number="4" bracket="yes" show-number="actual"/><articulations><${opts.v4Artic}/></articulations></notations></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>240</duration><voice>4</voice><type>quarter</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>240</duration><voice>4</voice><type>quarter</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>240</duration><voice>4</voice><type>quarter</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>240</duration><voice>4</voice><type>quarter</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>240</duration><voice>4</voice><type>quarter</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem></note>
      <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>240</duration><voice>4</voice><type>quarter</type><time-modification><actual-notes>7</actual-notes><normal-notes>4</normal-notes><normal-type>quarter</normal-type></time-modification><stem>down</stem><notations><tuplet type="stop" number="4"/></notations></note>
    </measure>
  </part>
</score-partwise>`;
}

interface PolyrhythmArticulations {
	v1Artic: string;
	v2Artic: string;
	v3Artic: string;
	v4Artic: string;
}
