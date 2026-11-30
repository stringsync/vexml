import { describe, expect, it } from 'bun:test';
import type { Note } from '@stringsync/mdom';
import { StaveNote } from 'vexflow/core';
import { Appearance } from './appearance';
import { BeamBuilder } from './beam-builder';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader } from './score-reader';
import { TremoloBuilder } from './tremolo-builder';

describe('two-note tremolos with <beam> elements', () => {
	it('skips VexFlow Beam for half notes and folds beam levels into tremolo marks', async () => {
		const { beams, tremolos } = await buildMeasure(`
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>12</duration><voice>1</voice><type>half</type>
        <beam number="1">begin</beam>
        <notations><ornaments><tremolo type="start">2</tremolo></ornaments></notations>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>12</duration><voice>1</voice><type>half</type>
        <beam number="1">end</beam>
        <notations><ornaments><tremolo type="stop">2</tremolo></ornaments></notations>
      </note>`);
		expect(beams).toHaveLength(0);
		expect(tremolos).toHaveLength(1);
		expect(tremolos[0]?.marks).toBe(3);
	});

	it('skips VexFlow Beam for quarter notes with tremolo=0 and uses beam levels as marks', async () => {
		const { beams, tremolos } = await buildMeasure(`
      <note>
        <pitch><step>F</step><octave>4</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type>
        <beam number="1">begin</beam><beam number="2">begin</beam><beam number="3">begin</beam>
        <notations><ornaments><tremolo type="start">0</tremolo></ornaments></notations>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>6</duration><voice>1</voice><type>quarter</type>
        <beam number="1">end</beam><beam number="2">end</beam><beam number="3">end</beam>
        <notations><ornaments><tremolo type="stop">0</tremolo></ornaments></notations>
      </note>`);
		expect(beams).toHaveLength(0);
		expect(tremolos).toHaveLength(1);
		expect(tremolos[0]?.marks).toBe(3);
	});

	it('keeps VexFlow Beam and tremolo marks separate on eighth-note tremolos', async () => {
		const { beams, tremolos } = await buildMeasure(`
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>6</duration><voice>1</voice><type>eighth</type>
        <beam number="1">begin</beam>
        <notations><ornaments><tremolo type="start">2</tremolo></ornaments></notations>
      </note>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>6</duration><voice>1</voice><type>eighth</type>
        <beam number="1">end</beam>
        <notations><ornaments><tremolo type="stop">2</tremolo></ornaments></notations>
      </note>`);
		expect(beams).toHaveLength(1);
		expect(tremolos).toHaveLength(1);
		expect(tremolos[0]?.marks).toBe(2);
	});
});

async function buildMeasure(measureXml: string) {
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>12</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${measureXml}
    </measure>
  </part>
</score-partwise>`;
	const doc = await new DefaultScoreParser().parse(xml);
	const reader = new ScoreReader(new DynamicGlyphs());
	const measure = doc.score.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('missing measure');
	}
	const voice = reader.staffVoices(measure, '1')[0];
	if (!voice) {
		throw new Error('missing voice');
	}
	const durationByType: Record<string, string> = {
		half: 'h',
		quarter: 'q',
		eighth: '8',
	};
	const byLead = new Map<Note, StaveNote>();
	for (const { lead } of voice.chords) {
		const duration = (lead.type && durationByType[lead.type]) || 'w';
		byLead.set(lead, new StaveNote({ keys: ['c/5'], duration }));
	}
	const beamRuns = reader.beamRuns(voice.chords.map((c) => c.lead));
	const beams = new BeamBuilder(reader, Appearance.NONE).build(
		beamRuns,
		byLead,
	);
	const tremolos = new TremoloBuilder(reader, Appearance.NONE).build(
		voice.chords,
		byLead,
	);
	return { beams, tremolos };
}
