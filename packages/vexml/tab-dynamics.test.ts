import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('dynamics on a notation staff paired with tab', () => {
	it('draws a dynamic both staves carry once, on the notation staff', async () => {
		expect(await dynamicsDrawn('mf', 'mf')).toBe(1);
	});

	it('still draws a dynamic only the tab staff carries', async () => {
		expect(await dynamicsDrawn('-', 'mf')).toBe(1);
	});

	it('draws a tab dynamic the notation staff does not say', async () => {
		expect(await dynamicsDrawn('mf', 'p')).toBe(2);
	});
});

// A notation staff over a tab staff in one part, as GuitarPro exports a guitar: each note
// written twice, once per staff, each carrying the dynamic.
function guitarScore(notation: string, tab: string) {
	const note = (staff: number, dynamic: string | null, fret: number) => `
        <note>
          <pitch><step>E</step><octave>4</octave></pitch>
          <duration>1</duration><voice>${staff}</voice><type>quarter</type>
          <staff>${staff}</staff>
          <notations>
            ${dynamic ? `<dynamics><${dynamic}/></dynamics>` : ''}
            ${staff === 2 ? `<technical><string>1</string><fret>${fret}</fret></technical>` : ''}
          </notations>
        </note>`;
	const notes = (staff: number, dynamic: string) =>
		[0, 1, 2, 3]
			.map((i) => note(staff, dynamic === '-' ? null : dynamic, i))
			.join('');
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Guitar</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>TAB</sign><line>5</line></clef>
        <staff-details number="2"><staff-lines>6</staff-lines></staff-details>
      </attributes>
      ${notes(1, notation)}
      <backup><duration>4</duration></backup>
      ${notes(2, tab)}
    </measure>
  </part>
</score-partwise>`;
	return new MDOMParser().parseFromString(xml);
}

async function dynamicsDrawn(notation: string, tab: string) {
	const { score } = await renderedScore(guitarScore(notation, tab));
	return score
		.getElements()
		.markings()
		.filter((m) => m.getKind() === 'dynamic').length;
}
