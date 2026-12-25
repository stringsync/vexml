import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('cross-staff beam clearance', () => {
	it('keeps a below-treble dynamic in the open gap above a between-staves cross-staff beam', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(TREBLE_BELOW_XML),
		);
		const bar = score.getElements().measures()[1];
		const trebleBottom = bar?.getStaves()[0]?.getLineYs()[4];
		const bassTop = bar?.getStaves()[1]?.getLineYs()[0];
		const dynamic = score
			.getElements()
			.markings()
			.find(
				(m) => m.getKind() === 'dynamic' && m.getMeasure().getIndex() === 1,
			)?.rect;
		if (trebleBottom === undefined || bassTop === undefined || !dynamic) {
			throw new Error('Missing second-bar staves or dynamic');
		}
		expect(dynamic.top).toBeGreaterThan(trebleBottom);
		expect(dynamic.bottom).toBeLessThan(bassTop - 15);
	});

	it('keeps an above-bass dynamic in the open gap below a between-staves cross-staff beam', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(BASS_ABOVE_XML),
		);
		const bar = score.getElements().measures()[0];
		const trebleBottom = bar?.getStaves()[0]?.getLineYs()[4];
		const bassTop = bar?.getStaves()[1]?.getLineYs()[0];
		const dynamic = score
			.getElements()
			.markings()
			.find((m) => m.getKind() === 'dynamic')?.rect;
		if (trebleBottom === undefined || bassTop === undefined || !dynamic) {
			throw new Error('Missing staves or above-bass dynamic');
		}
		expect(dynamic.bottom).toBeLessThan(bassTop);
		expect(dynamic.top).toBeGreaterThan(trebleBottom + 15);
	});

	it('nudges a below-treble dynamic clear when a high cross-staff beam crowds its natural position', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(CROWDED_BEAM_XML),
		);
		const bar = score.getElements().measures()[0];
		const trebleBottom = bar?.getStaves()[0]?.getLineYs()[4];
		const bassTop = bar?.getStaves()[1]?.getLineYs()[0];
		const dynamic = score
			.getElements()
			.markings()
			.find((m) => m.getKind() === 'dynamic')?.rect;
		if (trebleBottom === undefined || bassTop === undefined || !dynamic) {
			throw new Error('Missing staves or crowded dynamic');
		}
		expect(dynamic.top).toBeGreaterThan(trebleBottom);
		expect(dynamic.bottom).toBeLessThan(bassTop);
	});

	it('keeps a below-treble words direction in the open gap above a between-staves cross-staff beam', async () => {
		const wordsXml = TREBLE_BELOW_XML.replace(
			'<dynamics><f/></dynamics>',
			'<words>dolce</words>',
		);
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(wordsXml),
		);
		const bar = score.getElements().measures()[1];
		const trebleBottom = bar?.getStaves()[0]?.getLineYs()[4];
		const bassTop = bar?.getStaves()[1]?.getLineYs()[0];
		const words = score
			.getElements()
			.markings()
			.find(
				(m) => m.getKind() === 'text' && m.getMeasure().getIndex() === 1,
			)?.rect;
		if (trebleBottom === undefined || bassTop === undefined || !words) {
			throw new Error('Missing second-bar staves or words direction');
		}
		expect(words.top).toBeGreaterThan(trebleBottom);
		expect(words.bottom).toBeLessThan(bassTop - 15);
	});

	it('still drops a below-treble dynamic past a stemless low ledger whole note', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(LOW_WHOLE_NOTE_XML),
		);
		const trebleNote = score.getElements().notes()[0];
		const dynamic = score
			.getElements()
			.markings()
			.find((m) => m.getKind() === 'dynamic')?.rect;
		if (!trebleNote || !dynamic) {
			throw new Error('Missing low whole note or dynamic');
		}
		expect(dynamic.top).toBeGreaterThan(trebleNote.rect.bottom);
	});

	it('still lifts an above-treble direction past a stemless high ledger whole note', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(HIGH_WHOLE_NOTE_XML),
		);
		const trebleNote = score.getElements().notes()[0];
		const dynamic = score
			.getElements()
			.markings()
			.find((m) => m.getKind() === 'dynamic')?.rect;
		if (!trebleNote || !dynamic) {
			throw new Error('Missing high whole note or dynamic');
		}
		expect(dynamic.bottom).toBeLessThan(trebleNote.rect.top);
	});
});

const TREBLE_BELOW_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type><voice>1</voice><staff>1</staff></direction>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type><voice>1</voice><staff>1</staff></direction>
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem><staff>1</staff></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/><stem>up</stem><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam></note>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam></note>
      <note><pitch><step>C</step><octave>2</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam></note>
    </measure>
  </part>
</score-partwise>`;

const BASS_ABOVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">begin</beam></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
      <note><pitch><step>A</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><staff>2</staff><beam number="1">end</beam></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <direction placement="above"><direction-type><dynamics><p/></dynamics></direction-type><voice>2</voice><staff>2</staff></direction>
      <note><pitch><step>C</step><octave>2</octave></pitch><duration>2</duration><voice>2</voice><type>quarter</type><stem>down</stem><staff>2</staff></note>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>6</duration><voice>2</voice><type>half</type><dot/><stem>down</stem><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

const CROWDED_BEAM_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type><voice>1</voice><staff>1</staff></direction>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff><beam number="1">continue</beam></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>half</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

const LOW_WHOLE_NOTE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type><voice>1</voice><staff>1</staff></direction>
      <note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>C</step><octave>2</octave></pitch><duration>8</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

const HIGH_WHOLE_NOTE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="above"><direction-type><dynamics><f/></dynamics></direction-type><voice>1</voice><staff>1</staff></direction>
      <note><pitch><step>G</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
