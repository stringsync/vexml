import { describe, expect, it } from 'bun:test';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('SystemDraw redraw spill re-weighing', () => {
	it('widens the inter-staff gap when lyrics dropped on redraw push hairpins into a slur below', async () => {
		const doc = await new DefaultScoreParser().parse(
			twoPartXml({ withDynamic: true, withHairpin: true, withSlur: true }),
		);
		const { score } = await renderedScore(doc);
		const markings = score.getElements().markings();
		const hairpins = markings.filter((m) => m.getKind() === 'hairpin');
		const slurs = markings.filter((m) => m.getKind() === 'slur');
		expect(hairpins.length).toBe(2);
		expect(slurs.length).toBe(1);
		const slur = slurs[0];
		expect(slur).toBeDefined();
		if (!slur) {
			return;
		}
		const deepestHairpinBottom = Math.max(
			...hairpins.map((hairpin) => hairpin.rect.bottom),
		);
		expect(deepestHairpinBottom).toBeLessThan(slur.rect.top);
	});

	it('keeps planned inter-staff gap when no redraw spill occurs', async () => {
		const doc = await new DefaultScoreParser().parse(
			twoPartXml({ withDynamic: false, withHairpin: false, withSlur: false }),
		);
		const { score } = await renderedScore(doc);
		const parts = score.getParts();
		const p1Bot = parts[0]
			?.getMeasures()[0]
			?.getStaves()[0]
			?.getLineYs()
			.at(-1);
		const p2Top = parts[1]?.getMeasures()[0]?.getStaves()[0]?.getLineYs()[0];
		expect(p1Bot).toBeDefined();
		expect(p2Top).toBeDefined();
		if (p1Bot === undefined || p2Top === undefined) {
			return;
		}
		expect(p2Top - p1Bot).toBeGreaterThan(0);
		expect(p2Top - p1Bot).toBeLessThan(120);
	});
});

function twoPartXml({
	withDynamic,
	withHairpin,
	withSlur,
}: {
	withDynamic: boolean;
	withHairpin: boolean;
	withSlur: boolean;
}): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${
				withDynamic
					? `<direction placement="below"><direction-type><dynamics><mf/></dynamics></direction-type></direction>`
					: ''
			}
      ${
				withHairpin
					? `<direction placement="below"><direction-type><wedge type="crescendo" number="1"/></direction-type></direction>`
					: ''
			}
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>4</duration><voice>1</voice><type>half</type><stem>up</stem>
        <lyric number="1"><syllabic>single</syllabic><text>Liebst</text></lyric>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem>
        <lyric number="1"><syllabic>single</syllabic><text>du</text></lyric>
      </note>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem>
        <lyric number="1"><syllabic>single</syllabic><text>um</text></lyric>
      </note>
      ${
				withHairpin
					? `<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type></direction>`
					: ''
			}
    </measure>
    <measure number="2">
      ${
				withHairpin
					? `<direction placement="below"><direction-type><wedge type="diminuendo" number="1"/></direction-type></direction>`
					: ''
			}
      <note>
        <pitch><step>D</step><octave>5</octave></pitch>
        <duration>4</duration><voice>1</voice><type>half</type><stem>down</stem>
        <lyric number="1"><syllabic>begin</syllabic><text>Schä</text></lyric>
      </note>
      ${
				withHairpin
					? `<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type></direction>`
					: ''
			}
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>4</duration><voice>1</voice><type>half</type><stem>up</stem>
        <lyric number="1"><syllabic>end</syllabic><text>tze</text></lyric>
      </note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>F</step><octave>5</octave></pitch>
        <duration>6</duration><voice>1</voice><type>half</type><dot/><stem>up</stem>
        ${withSlur ? `<notations><slur type="start" number="1" placement="above"/></notations>` : ''}
      </note>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>F</step><octave>5</octave></pitch>
        <duration>6</duration><voice>1</voice><type>half</type><dot/><stem>up</stem>
      </note>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>2</duration><voice>1</voice><type>quarter</type><stem>up</stem>
        ${withSlur ? `<notations><slur type="stop" number="1" placement="above"/></notations>` : ''}
      </note>
    </measure>
  </part>
</score-partwise>`;
}

describe('SystemDraw second-pass stave-gap convergence', () => {
	it('widens the inter-staff gap when pinned lyrics push a below-stave tempo word into a wrapped slur below', async () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <clef><sign>G</sign><line>2</line></clef>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <direction placement="below">
        <direction-type><dynamics><f/></dynamics></direction-type>
      </direction>
      <note>
        <pitch><step>D</step><octave>5</octave></pitch>
        <duration>8</duration><voice>1</voice><type>whole</type>
        <lyric number="1"><syllabic>single</syllabic><text>dich</text></lyric>
      </note>
    </measure>
    <measure number="2">
      <direction placement="below" system="only-top">
        <direction-type><words font-weight="bold" font-size="12">a tempo</words></direction-type>
        <sound tempo="80"/>
      </direction>
      <note>
        <pitch><step>D</step><octave>5</octave></pitch>
        <duration>8</duration><voice>1</voice><type>whole</type>
        <lyric number="1"><syllabic>single</syllabic><text>dar!</text></lyric>
      </note>
    </measure>
    <measure number="3">
      <print new-system="yes"/>
      <note><rest measure="yes"/><duration>8</duration><voice>1</voice></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <clef><sign>G</sign><line>2</line></clef>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>8</duration><voice>1</voice><type>whole</type>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>4</duration><voice>1</voice><type>half</type><stem>up</stem>
        <notations><slur type="start" number="1" placement="above"/></notations>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>4</duration><voice>1</voice><type>half</type><stem>up</stem>
      </note>
    </measure>
    <measure number="3">
      <print new-system="yes"/>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>8</duration><voice>1</voice><type>whole</type>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`;
		const doc = await new DefaultScoreParser().parse(xml);
		const { score } = await renderedScore(doc);
		const m1 = score
			.getElements()
			.markings()
			.filter((m) => m.getMeasure().getIndex() === 0);
		const dynamic = m1.find((m) => m.getKind() === 'dynamic');
		const lyric = m1.find((m) => m.getKind() === 'lyric');
		expect(dynamic).toBeDefined();
		expect(lyric).toBeDefined();
		expect(dynamic?.hitRect().bottom).toBeLessThan(
			lyric?.hitRect().y ?? -Infinity,
		);
		const m2 = score
			.getElements()
			.markings()
			.filter((m) => m.getMeasure().getIndex() === 1);
		const tempo = m2.find((m) => m.getKind() === 'tempo');
		const slur = m2.find((m) => m.getKind() === 'slur');
		expect(tempo).toBeDefined();
		expect(slur).toBeDefined();
		expect(tempo?.hitRect().bottom).toBeLessThan(
			slur?.hitRect().y ?? -Infinity,
		);
	});
});
