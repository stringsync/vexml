import { beforeEach, describe, expect, it } from 'bun:test';
import { groupBeamRuns, type Measure as MMeasure } from '@stringsync/mdom';
import {
	PAGE_MARGIN_BOTTOM,
	PAGE_MARGIN_TOP,
	PAGE_MARGIN_X,
} from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FakeHistory } from './fake-history';
import { FakeReadCounter } from './fake-read-counter';
import { colorOf, partGroupInnerDepth, ScoreReader } from './score-reader';

describe('ScoreReader', () => {
	let reader: ScoreReader;

	beforeEach(() => {
		reader = new ScoreReader(new DynamicGlyphs());
	});

	it("closes a hairpin stop trailing its staff on that staff, not the next staff's note", async () => {
		const measure = await measureOf(
			'<direction><direction-type><wedge type="crescendo" number="1"/></direction-type><staff>1</staff></direction>',
			'<direction><direction-type><wedge type="stop" number="1"/></direction-type><staff>1</staff></direction><note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type><staff>2</staff></note>',
		);
		const [start, stop] = reader.wedgesOf(measure);
		expect(start?.type).toBe('start');
		expect(stop?.type).toBe('stop');
		expect(stop?.lead.staff).toBe('1');
		expect(stop?.lead).toBe(measure.notes[3]);
		expect(stop?.trailing).toBe(true);
	});

	it('marks a hairpin stop after the final note of a measure as trailing, not a downbeat', async () => {
		const doc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
			<score-partwise version="4.0">
				<part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
				<part id="P1">
					<measure number="1">
						<attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
						<direction placement="below">
							<direction-type><wedge type="diminuendo"/></direction-type>
							<offset>8.1</offset>
						</direction>
						<note><pitch><step>C</step><octave>4</octave></pitch><duration>32</duration><voice>1</voice><type>whole</type></note>
						<direction>
							<direction-type><wedge type="stop"/></direction-type>
						</direction>
					</measure>
				</part>
			</score-partwise>`);
		const measure = required(doc.score.parts[0]?.measures[0], 'measure 1');
		const [start, stop] = reader.wedgesOf(measure);
		expect(start?.type).toBe('start');
		expect(start?.subBeat?.fraction).toBeCloseTo(8.1 / 32, 5);
		expect(stop?.type).toBe('stop');
		expect(stop?.lead).toBe(measure.notes[0]);
		expect(stop?.trailing).toBe(true);
		expect(stop?.downbeat).toBe(false);
	});

	it('closes a hairpin stop before a backup as trailing instead of anchoring to the next voice on beat 1', async () => {
		const doc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
			<score-partwise version="4.0">
				<part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
				<part id="P1">
					<measure number="1">
						<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
						<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
						<direction placement="below"><direction-type><wedge type="crescendo" number="1"/></direction-type><staff>1</staff></direction>
						<note print-object="no"><rest/><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
						<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type><staff>1</staff></direction>
						<backup><duration>8</duration></backup>
						<note><pitch><step>A</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>whole</type><staff>1</staff></note>
					</measure>
				</part>
			</score-partwise>`);
		const measure = required(doc.score.parts[0]?.measures[0], 'measure 1');
		const [start, stop] = reader.wedgesOf(measure);
		expect(start?.type).toBe('start');
		expect(stop?.type).toBe('stop');
		expect(stop?.lead).toBe(measure.notes[1]);
		expect(stop?.trailing).toBe(true);
		expect(stop?.downbeat).toBe(false);
	});

	it('anchors a mid-bar hairpin stop before a backup at the preceding note end instead of trailing to the barline', async () => {
		const doc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
			<score-partwise version="4.0">
				<part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
				<part id="P1">
					<measure number="1">
						<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
						<direction placement="below"><direction-type><wedge type="crescendo" number="1"/></direction-type><staff>1</staff></direction>
						<note><pitch><step>F</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><staff>1</staff></note>
						<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type><staff>1</staff></direction>
						<backup><duration>6</duration></backup>
						<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
						<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>1</staff></note>
						<backup><duration>2</duration></backup>
						<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
						<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
						<backup><duration>8</duration></backup>
						<note><pitch><step>B</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
					</measure>
					<measure number="2">
						<direction placement="above"><direction-type><wedge type="diminuendo" number="1"/></direction-type><staff>1</staff></direction>
						<note><pitch><step>F</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><dot/><staff>1</staff></note>
						<direction placement="above"><direction-type><wedge type="stop" number="1"/></direction-type><staff>1</staff></direction>
						<backup><duration>6</duration></backup>
						<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
						<note><pitch><step>B</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
					</measure>
				</part>
			</score-partwise>`);
		const bar1 = required(doc.score.parts[0]?.measures[0], 'measure 1');
		const [start1, stop1] = reader.wedgesOf(bar1);
		expect(start1?.type).toBe('start');
		expect(stop1?.type).toBe('stop');
		expect(stop1?.lead).toBe(bar1.notes[3]);
		expect(stop1?.trailing).toBe(false);
		expect(stop1?.subBeat).toBeUndefined();
		expect(stop1?.downbeat).toBe(false);

		const bar2 = required(doc.score.parts[0]?.measures[1], 'measure 2');
		const [start2, stop2] = reader.wedgesOf(bar2);
		expect(start2?.type).toBe('start');
		expect(stop2?.type).toBe('stop');
		expect(stop2?.crescendo).toBe(false);
		expect(stop2?.placement).toBe('above');
		expect(stop2?.trailing).toBe(false);
		expect(stop2?.subBeat?.fraction).toBeCloseTo(0.75, 5);
		expect(stop2?.subBeat?.nextLead).toBe(bar2.notes[2]);
		expect(stop2?.downbeat).toBe(false);
	});

	it('reads harmony and frame positions separately, preserving zero default-x', async () => {
		const measure = await measureOf(
			'<harmony default-x="90"><root><root-step>C</root-step></root><kind>major</kind><frame default-x="0" default-y="130"><frame-strings>6</frame-strings><frame-frets>4</frame-frets><frame-note><string>2</string><fret>1</fret></frame-note></frame></harmony>',
		);
		expect(reader.harmoniesOf(measure)).toMatchObject([
			{
				position: { x: 90, y: null },
				framePosition: { x: 0, y: 130 },
			},
		]);
	});

	it('reads hot note children once per render reader', async () => {
		const measure = await measureOf(QUARTER);
		const counter = new FakeReadCounter(
			required(measure.notes[0], 'fixture note'),
			{ dots: 2, accidental: null, isChordMember: false },
		);
		const note = counter.view;

		expect(reader.notesOf(measure)).toBe(reader.notesOf(measure));
		expect(reader.beamsOf(note)).toBe(reader.beamsOf(note));
		expect(reader.technicalsOf(note)).toBe(reader.technicalsOf(note));
		expect(reader.lyricsOf(note)).toBe(reader.lyricsOf(note));
		expect(reader.ornamentsOf(note)).toBe(reader.ornamentsOf(note));
		expect(reader.accidentalMarksOf(note)).toBe(reader.accidentalMarksOf(note));
		expect(reader.tiesOf(note)).toBe(reader.tiesOf(note));
		expect(reader.dotsOf(note)).toBe(2);
		expect(reader.dotsOf(note)).toBe(2);
		expect(reader.accidentalOf(note)).toBeNull();
		expect(reader.accidentalOf(note)).toBeNull();
		expect(reader.isChordMember(note)).toBe(false);
		expect(reader.isChordMember(note)).toBe(false);
		expect(counter.readsOf('dots')).toBe(1);
		expect(counter.readsOf('accidental')).toBe(1);
		expect(counter.readsOf('isChordMember')).toBe(1);

		const nextRender = new ScoreReader(new DynamicGlyphs());
		expect(nextRender.dotsOf(note)).toBe(2);
		expect(counter.readsOf('dots')).toBe(2);
	});

	it('keeps cached beam grouping equivalent to mdom', async () => {
		const note = (inner: string) =>
			`<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type>${inner}</note>`;
		const measure = await measureOf(
			note('<beam number="1">begin</beam><beam number="2">begin</beam>') +
				note('<chord/><beam number="1">continue</beam>') +
				note('<beam number="1">continue</beam><beam number="2">end</beam>') +
				'<note><rest/><duration>1</duration><type>quarter</type></note>' +
				note('<beam number="1">end</beam>'),
		);
		const notes = reader.notesOf(measure);
		const actual = reader.beamRuns(notes);
		const expected = groupBeamRuns(notes);
		const shape = (runs: typeof expected) =>
			runs.map((run) => ({
				notes: run.notes.map((note) => notes.indexOf(note)),
				breaksAfter: run.breaksAfter,
			}));
		expect(shape(actual)).toEqual(shape(expected));
	});

	/*
	 * A <metronome>'s printed shape, which the barline_styles/tempo_beat_unit_dot screenshots
	 * pin visually but cannot pull apart: an augmentation dot is a SIBLING of the <beat-unit>
	 * it modifies, not a child, so "dotted quarter = half" and "quarter = dotted half" differ
	 * only in where the <beat-unit-dot/> sits in document order.
	 */
	const metronome = (inner: string, attrs = '') =>
		`<direction><direction-type><metronome ${attrs}>${inner}</metronome></direction-type></direction>`;
	const markOf = async (inner: string, attrs = '') =>
		reader.tempoOf(await measureOf(metronome(inner, attrs)));

	it('counts the <beat-unit-dot/> markers trailing a beat unit', async () => {
		const mark = await markOf(
			'<beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>100</per-minute>',
		);
		expect(mark).toMatchObject({ duration: 'quarter', dots: 1, bpm: 100 });
	});

	it('binds each dot to the unit it follows, not to the mark', async () => {
		const mark = await markOf(
			'<beat-unit>quarter</beat-unit><beat-unit-dot/><beat-unit>half</beat-unit>',
		);
		expect(mark).toMatchObject({
			duration: 'quarter',
			dots: 1,
			duration2: 'half',
			dots2: 0,
		});
	});

	it('reads a second <beat-unit> as the metric-modulation right-hand side', async () => {
		const mark = await markOf(
			'<beat-unit>quarter</beat-unit><beat-unit>half</beat-unit><beat-unit-dot/>',
		);
		expect(mark).toMatchObject({ duration2: 'half', dots2: 1 });
	});

	it('leaves duration2 null for the ordinary unit-equals-bpm form', async () => {
		const mark = await markOf(
			'<beat-unit>half</beat-unit><per-minute>60</per-minute>',
		);
		expect(mark).toMatchObject({ duration2: null, dots: 0, bpm: 60 });
	});

	it('reads the parentheses attribute', async () => {
		const plain = await markOf('<beat-unit>quarter</beat-unit>');
		const wrapped = await markOf(
			'<beat-unit>quarter</beat-unit>',
			'parentheses="yes"',
		);
		expect(plain?.parenthesis).toBe(false);
		expect(wrapped?.parenthesis).toBe(true);
	});

	it('links tempo words preceding a metronome in the same direction, and skips words following it', async () => {
		const m = await measureOf(
			'<direction>' +
				'<direction-type><words>Tempo I</words></direction-type>' +
				'<direction-type><metronome parentheses="yes"><beat-unit>quarter</beat-unit><per-minute>72</per-minute></metronome></direction-type>' +
				'</direction>' +
				'<direction>' +
				'<direction-type><metronome parentheses="no"><beat-unit>quarter</beat-unit><per-minute>76</per-minute></metronome></direction-type>' +
				'<direction-type><words>Feierlich</words></direction-type>' +
				'</direction>',
		);
		const words = reader.wordsOf(m);
		const tempo = reader.tempoOf(m);
		expect(words[0]?.tempoDirection).toBe(tempo?.direction);
		expect(words[0]?.tempoDirection).toBeDefined();
		expect(words[1]?.tempoDirection).toBeUndefined();
	});

	/*
	 * Swing. The distinction this pins down is the one the notation hides: a <metronome> "two
	 * eighths = quarter-eighth triplet" figure tells a HUMAN to swing and carries no timing at
	 * all, so only a <sound><swing> makes playback actually swing.
	 */
	const swingOf = async (inner: string) =>
		reader.swingOf(await measureOf(`<sound><swing>${inner}</swing></sound>`));

	it('reads the ratio, defaulting the swung unit to eighths', async () => {
		expect(await swingOf('<first>2</first><second>1</second>')).toEqual({
			first: 2,
			second: 1,
			unit: 0.5,
		});
	});

	it('reads a 16th <swing-type> as the finer unit', async () => {
		expect(
			await swingOf(
				'<first>2</first><second>1</second><swing-type>16th</swing-type>',
			),
		).toEqual({ first: 2, second: 1, unit: 0.25 });
	});

	it('reads <straight/> as an even ratio, so it cancels a carried swing', async () => {
		expect(await swingOf('<straight/>')).toMatchObject({
			first: 1,
			second: 1,
		});
	});

	it('is null with no <swing>, so the swing in force carries forward', async () => {
		const m = await measureOf('<sound tempo="60"/>');
		expect(reader.swingOf(m)).toBeNull();
	});

	it('finds a <swing> nested in a <direction>, not just a bare measure child', async () => {
		const m = await measureOf(
			'<direction><direction-type><words>Swing</words></direction-type>' +
				'<sound><swing><first>2</first><second>1</second></swing></sound></direction>',
		);
		expect(reader.swingOf(m)).toMatchObject({ first: 2, second: 1 });
	});

	it('does not swing off the <metronome> figure alone: that is notation, not timing', async () => {
		const m = await measureOf(
			'<direction><direction-type><metronome>' +
				'<metronome-note><metronome-type>eighth</metronome-type></metronome-note>' +
				'<metronome-relation>equals</metronome-relation>' +
				'<metronome-note><metronome-type>quarter</metronome-type></metronome-note>' +
				'</metronome></direction-type></direction>',
		);
		expect(reader.swingOf(m)).toBeNull();
	});

	/*
	 * The <metronome-note> form: note GROUPS either side of a <metronome-relation>, which the
	 * <beat-unit> form cannot state. The tempo_beat_unit_dot screenshot pins how it draws; this
	 * pins what is read out of the markup, which the picture cannot show.
	 */
	const SWING =
		'<metronome-note><metronome-type>eighth</metronome-type>' +
		'<metronome-beam number="1">begin</metronome-beam></metronome-note>' +
		'<metronome-note><metronome-type>eighth</metronome-type>' +
		'<metronome-beam number="1">end</metronome-beam></metronome-note>' +
		'<metronome-relation>equals</metronome-relation>' +
		'<metronome-note><metronome-type>quarter</metronome-type>' +
		'<metronome-tuplet bracket="yes" type="start"><actual-notes>3</actual-notes>' +
		'<normal-notes>2</normal-notes></metronome-tuplet></metronome-note>' +
		'<metronome-note><metronome-type>eighth</metronome-type>' +
		'<metronome-tuplet bracket="yes" type="stop"><actual-notes>3</actual-notes>' +
		'<normal-notes>2</normal-notes></metronome-tuplet></metronome-note>';
	const modulationOf = async (inner: string, attrs = '') =>
		reader.modulationOf(
			await measureOf(
				`<direction><direction-type><metronome ${attrs}>${inner}</metronome></direction-type></direction>`,
			),
		);

	it('splits the notes at the <metronome-relation>', async () => {
		const mark = await modulationOf(SWING);
		expect(mark?.left.map((note) => note.type)).toEqual(['eighth', 'eighth']);
		expect(mark?.right.map((note) => note.type)).toEqual(['quarter', 'eighth']);
	});

	it('counts only the beams that carry on to the next note', async () => {
		// 'begin' continues the beam into the gap after it; 'end' closes it, so the second note
		// draws beamed but stretches no beam rightward.
		const mark = await modulationOf(SWING);
		expect(mark?.left.map((note) => note.beamsToNext)).toEqual([1, 0]);
		expect(mark?.left.every((note) => note.beamed)).toBe(true);
		// The right-hand notes carry no <metronome-beam>, so they keep their own flags.
		expect(mark?.right.some((note) => note.beamed)).toBe(false);
	});

	it('reads the tuplet span and its actual-notes', async () => {
		const mark = await modulationOf(SWING);
		expect(mark?.right.map((note) => note.tuplet)).toEqual([
			{ actual: 3, type: 'start' },
			{ actual: 3, type: 'stop' },
		]);
	});

	it('is null for the beat-unit form, which tempoOf reads instead', async () => {
		expect(
			await modulationOf(
				'<beat-unit>quarter</beat-unit><per-minute>60</per-minute>',
			),
		).toBeNull();
	});

	it('is null without a relation: one group equates to nothing', async () => {
		expect(
			await modulationOf(
				'<metronome-note><metronome-type>eighth</metronome-type></metronome-note>',
			),
		).toBeNull();
	});

	it('reads both marks of one <direction>, each through its own accessor', async () => {
		const m = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit>' +
				`<per-minute>60</per-minute></metronome></direction-type><direction-type><metronome>${SWING}</metronome></direction-type></direction>`,
		);
		// The rate is no longer shadowed by the note-form metronome sitting next to it, and the
		// note form is no longer lost behind the rate: the two print side by side.
		expect(reader.tempoOf(m)).toMatchObject({ duration: 'quarter', bpm: 60 });
		expect(reader.modulationOf(m)?.left).toHaveLength(2);
	});

	it('reads the parentheses attribute', async () => {
		expect((await modulationOf(SWING, 'parentheses="yes"'))?.parenthesis).toBe(
			true,
		);
	});

	it('reads <metronome-tied> and <metronome-arrows> and justify', async () => {
		const mark = await modulationOf(
			'<metronome-arrows/>' +
				'<metronome-note><metronome-type>quarter</metronome-type><metronome-tied type="start"/></metronome-note>' +
				'<metronome-note><metronome-type>eighth</metronome-type><metronome-tied type="stop"/></metronome-note>' +
				'<metronome-relation>equals</metronome-relation>' +
				'<metronome-note><metronome-type>half</metronome-type></metronome-note>',
			'justify="right"',
		);
		expect(mark?.arrows).toBe(true);
		expect(mark?.justify).toBe('right');
		expect(mark?.left.map((note) => note.tiesToNext)).toEqual([true, false]);
	});

	it('draws a <beat-unit-tied> mark as glyphs, tied in a row', async () => {
		const m = await measureOf(
			'<direction><direction-type><metronome><beat-unit>half</beat-unit><beat-unit-dot/>' +
				'<beat-unit-tied><beat-unit>quarter</beat-unit></beat-unit-tied>' +
				'<per-minute>40</per-minute></metronome></direction-type></direction>',
		);
		const mark = reader.rateModulationOf(m);
		expect(mark?.rate).toBe('40');
		expect(mark?.left).toMatchObject([
			{ type: 'half', dots: 1, tiesToNext: true },
			{ type: 'quarter', dots: 0, tiesToNext: false },
		]);
	});

	it('routes <beat-unit>long</beat-unit> to MetronomeGlyph instead of StaveTempo', async () => {
		const m = await measureOf(
			'<direction><direction-type><metronome><beat-unit>long</beat-unit>' +
				'<per-minute>100</per-minute></metronome></direction-type></direction>',
		);
		const mark = reader.rateModulationOf(m);
		expect(mark?.rate).toBe('100');
		expect(mark?.left).toMatchObject([{ type: 'long', dots: 0 }]);
		const groups = reader.temposOf(m);
		expect(groups).toHaveLength(1);
		expect(groups[0]?.tempo).toBeNull();
		expect(groups[0]?.modulations).toHaveLength(1);
		expect(groups[0]?.modulations[0]?.left).toMatchObject([
			{ type: 'long', dots: 0 },
		]);
	});

	it('leaves an untied <beat-unit> mark to StaveTempo', async () => {
		const m = await measureOf(
			'<direction><direction-type><metronome><beat-unit>quarter</beat-unit>' +
				'<per-minute>60</per-minute></metronome></direction-type></direction>',
		);
		expect(reader.rateModulationOf(m)).toBeNull();
	});
	it('reads forward and backward repeats off the measure edges', async () => {
		const result = await repeatsOf(scoreOf(FORWARD, BACKWARD));
		expect(result.map((r) => [r.repeatBegin, r.repeatEnd])).toEqual([
			[true, false],
			[false, true],
		]);
	});

	it('reads a backward repeat count', async () => {
		const result = await repeatsOf(
			scoreOf(
				'<barline location="right"><repeat direction="backward" times="3"/></barline>',
			),
		);
		expect(result[0]?.repeatTimes).toBe(3);
	});

	it('reports no ending on a measure outside a volta', async () => {
		const result = await repeatsOf(scoreOf(FORWARD, BACKWARD));
		expect(result.map((r) => r.ending)).toEqual([null, null]);
	});

	it('marks a one-measure ending as both first and last', async () => {
		const result = await repeatsOf(
			scoreOf(start('1') + stop('1', 'stop') + BACKWARD, ''),
		);
		expect(result[0]?.ending).toEqual({
			number: '1',
			text: null,
			system: null,
			first: true,
			last: true,
			open: false,
			hidden: false,
		});
		expect(result[1]?.ending).toBeNull();
	});

	it('spans a multi-measure ending marked only at its edges', async () => {
		// The standard encoding: `start` on the run's first measure, `stop` on its last.
		const result = await repeatsOf(
			scoreOf(start('1'), '', stop('1', 'stop') + BACKWARD, ''),
		);
		expect(result.map((r) => r.ending)).toEqual([
			{
				number: '1',
				text: null,
				system: null,
				first: true,
				last: false,
				open: false,
				hidden: false,
			},
			{
				number: '1',
				text: null,
				system: null,
				first: false,
				last: false,
				open: false,
				hidden: false,
			},
			{
				number: '1',
				text: null,
				system: null,
				first: false,
				last: true,
				open: false,
				hidden: false,
			},
			null,
		]);
	});

	it('spans a multi-measure ending whose bounds are restated every measure', async () => {
		// Some exporters repeat `start`/`stop` on every measure of the run; a `stop` the next
		// measure reopens with the same number is that restatement, not a second ending.
		const result = await repeatsOf(
			scoreOf(
				start('1') + stop('1', 'stop'),
				start('1') + stop('1', 'stop') + BACKWARD,
				'',
			),
		);
		expect(result.map((r) => r.ending)).toEqual([
			{
				number: '1',
				text: null,
				system: null,
				first: true,
				last: false,
				open: false,
				hidden: false,
			},
			{
				number: '1',
				text: null,
				system: null,
				first: false,
				last: true,
				open: false,
				hidden: false,
			},
			null,
		]);
	});

	it('leaves an ending with no backward repeat open on the right', async () => {
		// A final ending has nothing jumping back from it, so its bracket runs on into the
		// music with no down hook, even though exporters still write `type="stop"` on it.
		const result = await repeatsOf(
			scoreOf(
				start('1') + stop('1', 'stop') + BACKWARD,
				start('2') + stop('2', 'stop'),
				'',
			),
		);
		expect(result.map((r) => r.ending?.open)).toEqual([false, true, undefined]);
	});

	it('closes an ending that runs to the end of the score', async () => {
		// Nothing follows it, so there is no music for the bracket to run on into.
		const result = await repeatsOf(
			scoreOf(
				start('1') + stop('1', 'stop') + BACKWARD,
				start('2') + stop('2', 'stop'),
			),
		);
		expect(result.map((r) => r.ending?.open)).toEqual([false, false]);
	});

	it('starts a new ending when the next run has a different number', async () => {
		const result = await repeatsOf(
			scoreOf(start('1') + stop('1', 'stop'), start('2') + stop('2', 'stop')),
		);
		expect(result.map((r) => [r.ending?.number, r.ending?.first])).toEqual([
			['1', true],
			['2', true],
		]);
	});

	it('leaves a discontinue ending open on the right', async () => {
		const result = await repeatsOf(
			scoreOf(start('2') + stop('2', 'discontinue')),
		);
		expect(result[0]?.ending).toEqual({
			number: '2',
			text: null,
			system: null,
			first: true,
			last: true,
			open: true,
			hidden: false,
		});
	});

	it('keeps consecutive empty-number endings separate', async () => {
		const result = await repeatsOf(
			scoreOf(
				start('') + stop('', 'stop') + BACKWARD,
				start('') + stop('', 'discontinue'),
			),
		);
		expect(result.map((r) => r.ending)).toEqual([
			{
				number: '',
				text: null,
				system: null,
				first: true,
				last: true,
				open: false,
				hidden: false,
			},
			{
				number: '',
				text: null,
				system: null,
				first: true,
				last: true,
				open: true,
				hidden: false,
			},
		]);
	});

	it('reads repeat wings and each ending edge its own jog and label offset', async () => {
		const result = await repeatsOf(
			scoreOf(
				'<barline location="left"><repeat direction="forward" winged="curved"/><ending number="1" type="start" end-length="30" text-x="12"/></barline>',
				'<barline location="right"><ending number="1" type="stop" end-length="8"/><repeat direction="backward" winged="bogus"/></barline>',
			),
		);
		expect(result.map((r) => r.geometry)).toEqual([
			{
				beginWinged: 'curved',
				endWinged: 'none',
				startJog: 30,
				endJog: null,
				textX: 12,
			},
			{
				beginWinged: 'none',
				endWinged: 'none',
				startJog: null,
				endJog: 8,
				textX: null,
			},
		]);
	});

	it('closes the bar with words written after its last note, binding them to no note', async () => {
		const words = (text: string) =>
			`<direction><direction-type><words>${text}</words></direction-type></direction>`;
		const measure = await measureOf(words('Andante'), words('D.S. al Coda'));
		const [opening, closing] = reader.wordsOf(measure);
		expect(opening).toMatchObject({
			text: 'Andante',
			opensBar: true,
			closesBar: false,
		});
		expect(opening?.lead).not.toBeNull();
		expect(closing).toMatchObject({
			text: 'D.S. al Coda',
			lead: null,
			opensBar: false,
			closesBar: true,
		});
	});

	it.each(['', '<offset>0</offset>'])(
		'does not scan part history for absent or zero offset %j',
		async (offset) => {
			const measure = await measureOf(
				`<direction><direction-type><words>Andante</words></direction-type>${offset}</direction>`,
			);
			const history = new FakeHistory(measure);

			expect(reader.wordsOf(history.measure)[0]).toMatchObject({
				text: 'Andante',
				lead: measure.notes[0],
			});
			expect(history.reads).toBe(0);
		},
	);

	it('resolves local divisions without scanning part history for word and harmony offsets', async () => {
		const measure = await measureOf(
			'<direction><direction-type><words>later</words></direction-type><offset>1</offset></direction>' +
				'<harmony><root><root-step>C</root-step></root><kind>major</kind><offset>1</offset></harmony>',
		);
		const history = new FakeHistory(measure);

		expect(reader.wordsOf(history.measure)[0]?.lead).toBe(measure.notes[1]);
		expect(reader.harmoniesOf(history.measure)[0]?.lead).toBe(measure.notes[1]);
		expect(reader.wordsOf(history.measure)[0]?.lead).toBe(measure.notes[1]);
		expect(history.reads).toBe(0);
	});

	it('uses position-accurate divisions when divisions change mid-measure', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<direction><direction-type><dynamics><f/></dynamics></direction-type><offset>1</offset></direction>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
			<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
			<attributes><divisions>4</divisions></attributes>
			<direction><direction-type><words>mid</words></direction-type><offset>4</offset></direction>
			<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>
			<note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>
		</measure>
	</part>
</score-partwise>`);
		const measure = mdoc.score.parts[0]?.measures[0] as MMeasure;
		// First direction uses divisions=1, so offset=1 shifts by 1 beat to D4 (notes[1]).
		expect(reader.dynamicsOf(measure)[0]?.lead).toBe(measure.notes[1]);
		// Second direction sits after divisions=4, so offset=4 shifts by 1 beat to F4 (notes[3]).
		expect(reader.wordsOf(measure)[0]?.lead).toBe(measure.notes[3]);
	});

	it('uses the divisions in effect at each measure', async () => {
		const direction = (offset: number) =>
			`<direction><direction-type><words>later</words></direction-type><offset>${offset}</offset></direction>`;
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${direction(1)}${HALF.repeat(3)}</measure>
		<measure number="2"><attributes><divisions>2</divisions></attributes>${direction(2)}${HALF.repeat(3)}</measure>
	</part>
</score-partwise>`);
		const measures = mdoc.score.parts[0]?.measures ?? [];

		expect(reader.wordsOf(measures[0] as MMeasure)[0]?.lead).toBe(
			measures[0]?.notes[0],
		);
		expect(reader.wordsOf(measures[1] as MMeasure)[0]?.lead).toBe(
			measures[1]?.notes[1],
		);
	});

	it('reads edited divisions afresh in a new render', async () => {
		const measure = await measureOf(
			'<direction><direction-type><words>later</words></direction-type><offset>1</offset></direction>',
		);
		expect(reader.wordsOf(measure)[0]?.lead).toBe(measure.notes[1]);
		measure.setDivisions(2);

		const history = new FakeHistory(measure);
		const nextRender = new ScoreReader(new DynamicGlyphs());
		expect(nextRender.wordsOf(history.measure)[0]?.lead).toBe(measure.notes[1]);
		expect(history.reads).toBe(0);
	});

	it('applies offsets with staff-aware anchoring and sub-beat interpolation across all direction types', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>2</divisions>
				<time><beats>4</beats><beat-type>4</beat-type></time>
				<staves>2</staves>
				<clef number="1"><sign>G</sign><line>2</line></clef>
				<clef number="2"><sign>F</sign><line>4</line></clef>
			</attributes>
			<direction><direction-type><dynamics><f/></dynamics></direction-type><offset>1</offset><staff>1</staff></direction>
			<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>120</per-minute></metronome></direction-type><offset>4</offset><staff>1</staff></direction>
			<direction><direction-type><rehearsal>B</rehearsal></direction-type><offset>4</offset><staff>1</staff></direction>
			<direction><direction-type><segno/></direction-type><offset>4</offset><staff>1</staff></direction>
			<direction><direction-type><damp/></direction-type><offset>4</offset><staff>1</staff></direction>
			<direction><direction-type><harp-pedals><pedal-tuning><pedal-step>D</pedal-step><pedal-alter>0</pedal-alter></pedal-tuning></harp-pedals></direction-type><offset>4</offset><staff>1</staff></direction>
			<direction><direction-type><percussion><beater>finger</beater></percussion></direction-type><offset>4</offset><staff>1</staff></direction>
			<direction><direction-type><wedge type="crescendo"/></direction-type><offset>2</offset><staff>1</staff></direction>
			<direction><direction-type><wedge type="stop"/></direction-type><offset>6</offset><staff>1</staff></direction>
			<direction><direction-type><pedal type="start" line="yes"/></direction-type><offset>4</offset><staff>2</staff></direction>
			<direction><direction-type><pedal type="stop" line="yes"/></direction-type><offset>6</offset><staff>2</staff></direction>
			<direction><direction-type><bracket type="start" number="1" line-end="down"/></direction-type><offset>2</offset><staff>1</staff></direction>
			<direction><direction-type><bracket type="stop" number="1" line-end="down"/></direction-type><offset>6</offset><staff>1</staff></direction>
			<direction><direction-type><octave-shift type="down" size="8"/></direction-type><offset sound="yes">4</offset><staff>1</staff></direction>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<direction><direction-type><octave-shift type="stop" size="8"/></direction-type><staff>1</staff></direction>
			<backup><duration>8</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>half</type><staff>2</staff></note>
			<note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>2</voice><type>half</type><staff>2</staff></note>
		</measure>
	</part>
</score-partwise>`);
		const part = mdoc.score.parts[0];
		const measure = part?.measures[0];
		if (!part || !measure) {
			throw new Error('expected part and measure');
		}
		const [s1n0, s1n1, s2n0, s2n1] = measure.notes;
		if (!s1n0 || !s1n1 || !s2n0 || !s2n1) {
			throw new Error('expected four notes');
		}

		// Dynamics at beat 0.5 (1/4 of the way between s1n0@0 and s1n1@2).
		expect(reader.dynamicsOf(measure)[0]).toMatchObject({
			lead: s1n0,
			subBeat: { nextLead: s1n1, fraction: 0.25 },
		});
		// Tempo, rehearsal, segno, symbol, harp-pedals, pictogram at beat 2 -> s1n1.
		expect(reader.tempoOf(measure)?.lead).toBe(s1n1);
		expect(reader.rehearsalsOf(measure)[0]?.lead).toBe(s1n1);
		expect(reader.navigationsOf(measure)[0]?.lead).toBe(s1n1);
		expect(reader.symbolsOf(measure)[0]?.lead).toBe(s1n1);
		expect(reader.harpPedalsOf(measure)[0]?.lead).toBe(s1n1);
		expect(reader.pictogramsOf(measure)[0]?.lead).toBe(s1n1);
		// Wedge start at beat 1 (halfway between s1n0 and s1n1), stop at beat 3 (halfway between s1n1 and bar end).
		const [wStart, wStop] = reader.wedgesOf(measure);
		expect(wStart).toMatchObject({
			lead: s1n0,
			subBeat: { nextLead: s1n1, fraction: 0.5 },
		});
		expect(wStop).toMatchObject({
			lead: s1n1,
			subBeat: { nextLead: null, fraction: 0.5 },
		});
		// Pedal on staff 2 anchors to staff 2's note (s2n1), not staff 1's note!
		const [pStart, pStop] = reader.pedalsOf(measure);
		expect(pStart?.lead).toBe(s2n1);
		expect(pStop).toMatchObject({
			lead: s2n1,
			subBeat: { nextLead: null, fraction: 0.5 },
		});
		// Bracket spans from s1n0 (beat 1) to s1n1 (beat 3).
		expect(reader.directionLinesOf(part)[0]).toMatchObject({
			from: s1n0,
			to: s1n1,
		});
		// Octave shift with sound="yes" offset=4 starts on s1n1 only.
		expect(reader.octaveShiftsOf(part)[0]?.notes).toEqual([s1n1]);
		expect(s2n0).toBeDefined();
	});

	it('anchors pedal start, change, and stop in staff 1 stream to the staff named by <staff>', async () => {
		const mdoc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>1</divisions>
				<time><beats>4</beats><beat-type>4</beat-type></time>
				<staves>2</staves>
			</attributes>
			<direction placement="below"><direction-type><pedal type="start" line="yes"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<direction placement="below"><direction-type><pedal type="change" line="yes"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<direction placement="below"><direction-type><pedal type="stop" line="yes"/></direction-type><staff>2</staff></direction>
			<backup><duration>4</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>F</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
		</measure>
		<measure number="2">
			<direction placement="below"><direction-type><pedal type="start" line="no" sign="yes"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<direction placement="below"><direction-type><pedal type="stop" line="no" sign="yes"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<direction placement="below"><direction-type><pedal type="start" line="yes"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<backup><duration>4</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>F</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
		</measure>
		<measure number="3">
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<direction placement="below"><direction-type><pedal type="stop" line="yes"/></direction-type><staff>2</staff></direction>
			<direction placement="below"><direction-type><pedal type="start" line="yes"/></direction-type></direction>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<direction placement="below"><direction-type><pedal type="stop" line="yes"/></direction-type></direction>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<backup><duration>4</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>E</step><octave>3</octave></pitch><duration>2</duration><voice>5</voice><type>half</type><staff>2</staff></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const [m1, m2, m3] = mdoc.score.parts[0]?.measures ?? [];
		if (!m1 || !m2 || !m3) {
			throw new Error('expected 3 measures');
		}
		const m1Staff2 = m1.notes.filter((n) => n.staff === '2');
		const m2Staff2 = m2.notes.filter((n) => n.staff === '2');
		const m3Staff1 = m3.notes.filter((n) => n.staff === '1');
		const m3Staff2 = m3.notes.filter((n) => n.staff === '2');

		const [p1Start, p1Change, p1Stop] = reader.pedalsOf(m1);
		expect(p1Start?.lead).toBe(m1Staff2[0]);
		expect(p1Change?.lead).toBe(m1Staff2[2]);
		expect(p1Stop?.lead).toBe(m1Staff2[3]);
		expect(p1Stop?.subBeat).toBeUndefined();

		const [p2SignStart, p2SignStop, p2BarlineStart] = reader.pedalsOf(m2);
		expect(p2SignStart).toMatchObject({
			lead: m2Staff2[0],
			sign: true,
			line: false,
		});
		expect(p2SignStop).toMatchObject({
			lead: m2Staff2[1],
			sign: true,
			line: false,
		});
		expect(p2SignStop?.subBeat).toBeUndefined();
		expect(p2BarlineStart?.lead).toBe(m2Staff2[3]);

		const [p3BarlineStop, p3NoStaffStart, p3NoStaffStop] = reader.pedalsOf(m3);
		expect(p3BarlineStop?.lead).toBe(m3Staff2[0]);
		expect(p3NoStaffStart?.lead).toBe(m3Staff1[1]);
		expect(p3NoStaffStop?.lead).toBe(m3Staff1[1]);
	});

	it('anchors a post-note octave-shift stop with a positive print-only offset to the preceding note', async () => {
		const mdoc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<identification><encoding><software>MuseScore</software></encoding></identification>
	<part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<direction><direction-type><octave-shift size="15" type="down"/></direction-type><offset>-1</offset></direction>
			<note><pitch><step>A</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
			<direction><direction-type><octave-shift size="15" type="stop"/></direction-type><offset>1</offset></direction>
			<direction><direction-type><octave-shift size="15" type="up"/></direction-type><offset>-1</offset></direction>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
			<note><pitch><step>B</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
			<direction><direction-type><octave-shift size="15" type="stop"/></direction-type><offset>1</offset></direction>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
		</measure>
	</part>
</score-partwise>`);
		const part = mdoc.score.parts[0];
		const [n0, n1, n2, n3] = part?.measures[0]?.notes ?? [];
		if (!part || !n0 || !n1 || !n2 || !n3) {
			throw new Error('expected part with four notes');
		}
		const spans = reader.octaveShiftsOf(part);
		expect(spans.map((span) => span.notes)).toEqual([[n0], [n1, n2]]);
	});

	it('keeps Finale stop-before-note octave-shift anchoring when software is Finale', async () => {
		const mdoc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<identification><encoding><software>Finale</software></encoding></identification>
	<part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>8</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<direction><direction-type><octave-shift size="15" type="down"/></direction-type><offset>-1</offset></direction>
			<direction><direction-type><octave-shift size="15" type="stop"/></direction-type><offset>1</offset></direction>
			<note><pitch><step>A</step><octave>6</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
			<direction><direction-type><octave-shift size="15" type="up"/></direction-type><offset>-1</offset></direction>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
			<direction><direction-type><octave-shift size="15" type="stop"/></direction-type><offset>1</offset></direction>
			<note><pitch><step>B</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type></note>
		</measure>
	</part>
</score-partwise>`);
		const part = mdoc.score.parts[0];
		const [n0, n1, n2] = part?.measures[0]?.notes ?? [];
		if (!part || !n0 || !n1 || !n2) {
			throw new Error('expected part with three notes');
		}
		const spans = reader.octaveShiftsOf(part);
		expect(spans.map((span) => span.notes)).toEqual([[n0], [n1, n2]]);
	});

	it('pairs octave-shift marks by musical time when backup puts stop before start, keeping normal order intact', async () => {
		const mdoc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>1</staves></attributes>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<direction placement="above"><direction-type><octave-shift type="stop" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<backup><duration>16</duration></backup>
			<direction placement="above"><direction-type><octave-shift type="down" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>E</step><octave>6</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
		</measure>
		<measure number="2">
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<direction placement="below"><direction-type><octave-shift type="stop" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<backup><duration>16</duration></backup>
			<direction placement="below"><direction-type><octave-shift type="up" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>C</step><octave>2</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
		</measure>
		<measure number="3">
			<direction placement="above"><direction-type><octave-shift type="down" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>E</step><octave>6</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<direction placement="above"><direction-type><octave-shift type="stop" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
		</measure>
	</part>
</score-partwise>`);
		const part = mdoc.score.parts[0];
		const [m1, m2, m3] = part?.measures ?? [];
		if (!part || !m1 || !m2 || !m3) {
			throw new Error('expected three measures');
		}
		const [m1v1n0, , m1v2n0] = m1.notes;
		const [m2v1n0, , m2v2n0] = m2.notes;
		const [m3n0] = m3.notes;
		if (!m1v1n0 || !m1v2n0 || !m2v1n0 || !m2v2n0 || !m3n0) {
			throw new Error('expected notes');
		}
		const spans = reader.octaveShiftsOf(part);
		expect(
			spans.map((span) => ({
				notes: span.notes,
				octaves: span.octaves,
				suffix: span.suffix,
				above: span.above,
			})),
		).toEqual([
			{ notes: [m1v1n0, m1v2n0], octaves: 1, suffix: 'va', above: true },
			{ notes: [m2v1n0, m2v2n0], octaves: -1, suffix: 'vb', above: false },
			{ notes: [m3n0], octaves: 1, suffix: 'va', above: true },
		]);
	});

	it('pairs stop-before-start octave shifts per staff on a grand staff without cross-staff clobbering', async () => {
		const mdoc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>4</divisions>
				<time><beats>4</beats><beat-type>4</beat-type></time>
				<staves>2</staves>
				<clef number="1"><sign>G</sign><line>2</line></clef>
				<clef number="2"><sign>F</sign><line>4</line></clef>
			</attributes>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<direction placement="above"><direction-type><octave-shift type="stop" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<backup><duration>16</duration></backup>
			<direction placement="above"><direction-type><octave-shift type="down" size="8" number="1"/></direction-type><staff>1</staff></direction>
			<note><pitch><step>E</step><octave>6</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>
			<backup><duration>16</duration></backup>
			<direction placement="below"><direction-type><octave-shift type="up" size="8" number="1"/></direction-type><staff>2</staff></direction>
			<note><pitch><step>C</step><octave>2</octave></pitch><duration>8</duration><voice>3</voice><type>half</type><staff>2</staff></note>
			<note><pitch><step>G</step><octave>1</octave></pitch><duration>8</duration><voice>3</voice><type>half</type><staff>2</staff></note>
			<direction placement="below"><direction-type><octave-shift type="stop" size="8" number="1"/></direction-type><staff>2</staff></direction>
		</measure>
	</part>
</score-partwise>`);
		const part = mdoc.score.parts[0];
		const measure = part?.measures[0];
		if (!part || !measure) {
			throw new Error('expected part and measure');
		}
		const [s1v1n0, , s1v2n0, , s2n0, s2n1] = measure.notes;
		if (!s1v1n0 || !s1v2n0 || !s2n0 || !s2n1) {
			throw new Error('expected six notes');
		}
		const spans = reader.octaveShiftsOf(part);
		expect(
			spans.map((span) => ({
				notes: span.notes,
				octaves: span.octaves,
				above: span.above,
			})),
		).toEqual([
			{ notes: [s1v1n0, s1v2n0], octaves: 1, above: true },
			{ notes: [s2n0, s2n1], octaves: -1, above: false },
		]);
	});

	it('reads an other-direction as its smufl glyph, else its text', async () => {
		const other = (attrs: string, text: string) =>
			`<direction><direction-type><other-direction${attrs}>${text}</other-direction></direction-type></direction>`;
		const measure = await measureOf(
			other(' smufl="keyboardPedalPed"', 'Ped.'),
			other(' smufl="noSuchGlyph"', 'con sord.'),
		);
		expect(
			reader.wordsOf(measure).map(({ text, glyph }) => ({ text, glyph })),
		).toEqual([
			{ text: '\uE650', glyph: true },
			{ text: 'con sord.', glyph: false },
		]);
	});

	it('reads the formatting a words direction asks for', async () => {
		const measure = await measureOf(
			'<direction><direction-type>' +
				'<words>plain</words>' +
				'<words font-family="Times New Roman,serif" font-style="italic" font-weight="bold" font-size="15" underline="2" ' +
				'enclosure="hexagon" justify="right" valign="middle">formatted</words>' +
				'<words font-size="x-large" enclosure="star" halign="center" justify="right" rotation="-45" valign="unknown">named</words>' +
				'</direction-type></direction>',
		);
		expect(reader.wordsOf(measure).map((w) => w.format)).toEqual([
			{
				family: null,
				italic: null,
				bold: null,
				scale: 1,
				enclosure: null,
				underline: 0,
				rotation: 0,
				align: null,
				valign: null,
			},
			// 15pt against the 10pt default text size.
			{
				family: 'Times New Roman,serif',
				italic: true,
				bold: true,
				scale: 1.5,
				enclosure: 'hexagon',
				underline: 2,
				rotation: 0,
				align: 'right',
				valign: 'middle',
			},
			// An unknown shape draws none, and halign wins over justify.
			{
				family: null,
				italic: null,
				bold: null,
				scale: 1.5,
				enclosure: null,
				underline: 0,
				rotation: -45,
				align: 'center',
				valign: null,
			},
		]);
	});

	it('marks words paired with sound tempo or metronome as tempo indications without inheriting word-font weight', async () => {
		const doc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <defaults><word-font font-size="10" font-weight="normal" font-style="italic"/></defaults>
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions></attributes>
    <direction>
      <direction-type><words>Allegro</words></direction-type>
      <sound tempo="120"/>
    </direction>
    <direction>
      <direction-type><words font-weight="normal" font-size="11">Lento</words></direction-type>
      <direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>60</per-minute></metronome></direction-type>
    </direction>
    <direction>
      <direction-type><words>dolce</words></direction-type>
    </direction>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
  </measure></part>
</score-partwise>`);
		const measure = doc.score.parts[0]?.measures[0] as MMeasure;
		expect(
			reader.wordsOf(measure).map((w) => ({
				text: w.text,
				tempo: w.tempo,
				explicitSize: w.explicitSize,
				bold: w.format.bold,
				italic: w.format.italic,
				scale: w.format.scale,
			})),
		).toEqual([
			{
				text: 'Allegro',
				tempo: true,
				explicitSize: false,
				bold: null,
				italic: null,
				scale: 1,
			},
			{
				text: 'Lento',
				tempo: true,
				explicitSize: true,
				bold: false,
				italic: null,
				scale: 1.1,
			},
			{
				text: 'dolce',
				tempo: false,
				explicitSize: false,
				bold: false,
				italic: true,
				scale: 1,
			},
		]);
	});

	it('reads a rehearsal mark with no enclosure as asking for none', async () => {
		const measure = await measureOf(
			'<direction><direction-type><rehearsal enclosure="none">A</rehearsal>' +
				'<rehearsal>B</rehearsal></direction-type></direction>',
		);
		const rehearsals = reader.rehearsalsOf(measure);
		expect(rehearsals.map((r) => [r.text, r.format.enclosure])).toEqual([
			['A', 'none'],
			['B', null],
		]);
		expect(rehearsals[0]?.direction).toBeDefined();
		expect(rehearsals[0]?.direction).toBe(rehearsals[1]?.direction);
	});

	it('records inline document order across compound words and dynamics in one direction', async () => {
		const measure = await measureOf(
			'<direction placement="above"><direction-type><words xml:space="preserve">molto </words></direction-type>' +
				'<direction-type><dynamics><f/></dynamics></direction-type></direction>' +
				'<direction><direction-type><words>sub.</words></direction-type>' +
				'<direction-type><dynamics><p/></dynamics></direction-type></direction>',
		);
		const words = reader.wordsOf(measure);
		const dynamics = reader.dynamicsOf(measure);
		expect(words[0]?.directionOrder).toBe(0);
		expect(dynamics[0]?.directionOrder).toBe(1);
		expect(words[0]?.dynamicDirection).toBe(dynamics[0]?.direction);
		expect(words[0]?.subitoAfterDynamic).toBeUndefined();
		expect(words[1]?.directionOrder).toBe(0);
		expect(dynamics[1]?.directionOrder).toBe(1);
		expect(words[1]?.subitoAfterDynamic).toBe(true);
	});

	it('reads percussion pictograms as their glyphs, else as their words', async () => {
		const measure = await measureOf(
			'<direction placement="below"><direction-type>' +
				'<percussion><membrane>snare drum</membrane></percussion>' +
				'<percussion><timpani/></percussion>' +
				'<percussion><beater tip="down">snare stick</beater></percussion>' +
				'<percussion><stick tip="left"><stick-type>yarn</stick-type>' +
				'<stick-material>hard</stick-material></stick></percussion>' +
				'<percussion><stick><stick-type>wound</stick-type>' +
				'<stick-material>x</stick-material></stick></percussion>' +
				'<percussion><other-percussion>washboard</other-percussion></percussion>' +
				'<percussion><metal>spoons</metal></percussion>' +
				'</direction-type></direction>',
		);
		const read = reader.pictogramsOf(measure);
		expect(read.map((s) => s.symbol)).toEqual([
			{ kind: 'glyph', glyph: '\uE6D1' },
			{ kind: 'glyph', glyph: '\uE6D0' },
			{ kind: 'glyph', glyph: '\uE7D2' },
			{ kind: 'glyph', glyph: '\uE7AD' },
			{ kind: 'text', text: 'x wound' },
			{ kind: 'text', text: 'washboard' },
			{ kind: 'text', text: 'spoons' },
		]);
		expect(read.every((s) => s.placement === 'below')).toBe(true);
	});

	it('honors percussion SMuFL names and falls back for unknown names', async () => {
		const children = [
			'<glass smufl="pictGlassHarp">wind chimes</glass>',
			'<metal smufl="pictCowBell">bell</metal>',
			'<wood smufl="pictClaves">wood block</wood>',
			'<pitched smufl="pictMar">xylophone</pitched>',
			'<membrane smufl="pictTabla">snare drum</membrane>',
			'<effect smufl="pictPistolShot">siren</effect>',
			'<timpani smufl="pictTimpani"/>',
			'<other-percussion smufl="pictAnvil">anvil</other-percussion>',
			'<metal smufl="pictUnknown">bell</metal>',
			'<other-percussion smufl="pictUnknown">washboard</other-percussion>',
		];
		const measure = await measureOf(
			`<direction><direction-type>${children.map((child) => `<percussion>${child}</percussion>`).join('')}</direction-type></direction>`,
		);
		expect(reader.pictogramsOf(measure).map((s) => s.symbol)).toEqual([
			{ kind: 'glyph', glyph: '\uE764' },
			{ kind: 'glyph', glyph: '\uE711' },
			{ kind: 'glyph', glyph: '\uE6F2' },
			{ kind: 'glyph', glyph: '\uE6A6' },
			{ kind: 'glyph', glyph: '\uE6E3' },
			{ kind: 'glyph', glyph: '\uE760' },
			{ kind: 'glyph', glyph: '\uE6D0' },
			{ kind: 'glyph', glyph: '\uE701' },
			{ kind: 'glyph', glyph: '\uE714' },
			{ kind: 'text', text: 'washboard' },
		]);
	});

	it('reads both stick enclosures and leaves explicit no undecorated', async () => {
		const measure = await measureOf(
			'<direction><direction-type>' +
				'<percussion><stick tip="down" parentheses="yes" dashed-circle="yes"><stick-type>yarn</stick-type><stick-material>soft</stick-material></stick></percussion>' +
				'<percussion><stick parentheses="no" dashed-circle="no"><stick-type>yarn</stick-type><stick-material>soft</stick-material></stick></percussion>' +
				'</direction-type></direction>',
		);
		expect(reader.pictogramsOf(measure).map((s) => s.symbol)).toEqual([
			{
				kind: 'glyph',
				glyph: '\uE7A3',
				enclosure: { glyphs: ['\uE7E9', '\uE7EA'], head: '\uE7A2', tip: 1 },
			},
			{ kind: 'glyph', glyph: '\uE7A2' },
		]);
	});

	it('reads an accordion registration as the dots in each rank', async () => {
		const measure = await measureOf(
			'<direction><direction-type><accordion-registration>' +
				'<accordion-high/><accordion-middle>2</accordion-middle>' +
				'</accordion-registration></direction-type></direction>',
		);
		expect(reader.pictogramsOf(measure)).toMatchObject([
			{
				symbol: { kind: 'accordion', high: true, middle: 2, low: false },
				placement: 'above',
			},
		]);
	});

	it("reads a scordatura as each string's retuned pitch", async () => {
		const measure = await measureOf(
			'<direction><direction-type><scordatura>' +
				'<accord string="4"><tuning-step>G</tuning-step>' +
				'<tuning-alter>1</tuning-alter><tuning-octave>3</tuning-octave></accord>' +
				'<accord string="1"><tuning-step>E</tuning-step>' +
				'<tuning-alter>-1</tuning-alter><tuning-octave>5</tuning-octave></accord>' +
				'</scordatura></direction-type></direction>',
		);
		expect(reader.pictogramsOf(measure).map((s) => s.symbol)).toEqual([
			{ kind: 'text', text: 'Scordatura: 4 = G♯, 1 = E♭' },
		]);
	});

	it('reads each barline fermata with its edge, shape and side', async () => {
		const mdoc = await new DefaultScoreParser().parse(
			scoreOf(
				'<barline location="left"><fermata/></barline>' +
					'<barline location="right"><bar-style>light-heavy</bar-style>' +
					'<fermata type="upright">square</fermata>' +
					'<fermata type="inverted">angled</fermata></barline>',
			),
		);
		const measure = mdoc.score.parts[0]?.measures[0] as MMeasure;
		expect(measure).toBeDefined();
		const fermatas = new ScoreReader(new DynamicGlyphs()).barlineFermatasOf(
			measure,
		);
		expect(
			fermatas.map(({ location, shape, inverted }) => ({
				location,
				shape,
				inverted,
			})),
		).toEqual([
			{ location: 'left', shape: 'normal', inverted: false },
			{ location: 'right', shape: 'square', inverted: false },
			{ location: 'right', shape: 'angled', inverted: true },
		]);
		expect(fermatas.every((f) => Boolean(f.fermata))).toBe(true);
	});

	it('reads middle-barline fermatas, barline navigations, and barline wavy-lines', async () => {
		const mdoc = await new DefaultScoreParser().parse(
			scoreOf(
				'<barline location="left"><wavy-line type="continue" placement="below"/><segno/></barline>' +
					'<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>' +
					'<barline location="middle"><bar-style>dashed</bar-style><fermata/><coda/></barline>' +
					'<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>' +
					'<barline location="right"><wavy-line type="continue"/></barline>',
			),
		);
		const measure = mdoc.score.parts[0]?.measures[0] as MMeasure;
		const reader = new ScoreReader(new DynamicGlyphs());
		const fermatas = reader.barlineFermatasOf(measure);
		expect(fermatas).toHaveLength(1);
		expect(fermatas[0]?.location).toBe('middle');
		expect(fermatas[0]?.source).toBeDefined();

		const navs = reader.navigationsOf(measure);
		expect(navs.map((n) => [n.kind, n.location, Boolean(n.source)])).toEqual([
			['segno', 'left', false],
			['coda', 'middle', true],
		]);

		const wavies = reader.barlineWavyLinesOf(measure);
		expect(wavies.map((w) => [w.location, w.placement])).toEqual([
			['left', 'below'],
			['right', 'above'],
		]);
	});

	it('reads custom ending text and ending system scope across a run', async () => {
		const result = await repeatsOf(
			scoreOf(
				'<barline location="left"><ending number="1,2" type="start" system="also-top">1st &amp; 2nd</ending></barline>',
				'<barline location="right"><ending number="1,2" type="discontinue"/></barline>',
			),
		);
		expect(result.map((r) => [r.ending?.text, r.ending?.system])).toEqual([
			['1st & 2nd', 'also-top'],
			['1st & 2nd', 'also-top'],
		]);
	});

	/*
	 * The chord symbol a <harmony> prints, past the root and kind the harmony.png screenshot
	 * pins: degrees, inversions and bass separators each change only the string.
	 */
	const harmonyOf = async (inner: string, attrs = '') =>
		reader.harmoniesOf(
			await measureOf(
				`<harmony ${attrs}><root><root-step>C</root-step></root>${inner}</harmony>`,
			),
		)[0];
	const textOf = async (inner: string) => (await harmonyOf(inner))?.text;
	const degree = (value: number, alter: number, type: string, attrs = '') =>
		`<degree ${attrs}><degree-value>${value}</degree-value><degree-alter>${alter}</degree-alter><degree-type>${type}</degree-type></degree>`;

	it.each([
		[
			'<root><root-step>A</root-step><root-alter >0</root-alter></root><kind>major</kind>',
			'A',
		],
		[
			'<root><root-step>A</root-step><root-alter print-object="yes">0</root-alter></root><kind>major</kind>',
			'A♮',
		],
		[
			'<root><root-step>A</root-step><root-alter print-object="no">0</root-alter></root><kind>major</kind>',
			'A',
		],
		[
			'<root><root-step>A</root-step><root-alter >1</root-alter></root><kind>major</kind>',
			'A♯',
		],
		[
			'<root><root-step>A</root-step><root-alter >-1</root-alter></root><kind>major</kind>',
			'A♭',
		],
		[
			'<root><root-step>F</root-step><root-alter>-2</root-alter></root><kind>major</kind>',
			'F𝄫',
		],
		[
			'<root><root-step>G</root-step><root-alter>2</root-alter></root><kind>major</kind>',
			'G𝄪',
		],
		[
			'<root><root-step>G</root-step><root-alter>+2</root-alter></root><kind>major</kind>',
			'G𝄪',
		],
		[
			'<root><root-step>A</root-step><root-alter print-object="no">1</root-alter></root><kind>major</kind>',
			'A',
		],
		[
			'<root><root-step>F</root-step><root-alter print-object="no">-2</root-alter></root><kind>major</kind>',
			'F',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>A</bass-step><bass-alter >0</bass-alter></bass>',
			'C/A',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>A</bass-step><bass-alter print-object="yes">0</bass-alter></bass>',
			'C/A♮',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>A</bass-step><bass-alter print-object="no">0</bass-alter></bass>',
			'C/A',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>A</bass-step><bass-alter >1</bass-alter></bass>',
			'C/A♯',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>A</bass-step><bass-alter >-1</bass-alter></bass>',
			'C/A♭',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>D</bass-step><bass-alter>-2</bass-alter></bass>',
			'C/D𝄫',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>F</bass-step><bass-alter>2</bass-alter></bass>',
			'C/F𝄪',
		],
		[
			'<root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>A</bass-step><bass-alter print-object="no">1</bass-alter></bass>',
			'C/A',
		],
	])('prints chord accidentals for %s', async (inner, expected) => {
		const result = reader.harmoniesOf(
			await measureOf(`<harmony>${inner}</harmony>`),
		)[0];
		expect(result?.text).toBe(expected);
	});

	it('preserves root and bass display text', async () => {
		const result = reader.harmoniesOf(
			await measureOf(
				'<harmony><root><root-step text="Do♯">C</root-step><root-alter print-object="no">1</root-alter></root><kind>major</kind><bass><bass-step text="Sol">G</bass-step><bass-alter>0</bass-alter></bass></harmony>',
			),
		)[0];
		expect(result?.text).toBe('Do♯/Sol');
	});

	it('prints an added and an altered degree after the kind', async () => {
		expect(await textOf(`<kind>major</kind>${degree(9, 0, 'add')}`)).toBe(
			'Cadd9',
		);
		expect(await textOf(`<kind>dominant</kind>${degree(5, -1, 'alter')}`)).toBe(
			'C7♭5',
		);
	});

	it('prints subtracted degrees with no unless a chord diagram shows them', async () => {
		expect(
			await textOf(`<kind>dominant</kind>${degree(3, 0, 'subtract')}`),
		).toBe('C7no3');
		expect(
			await textOf(
				`<kind>major</kind>${degree(3, 0, 'subtract')}${degree(5, -1, 'alter')}`,
			),
		).toBe('Cno3♭5');
		expect(
			await textOf(
				`<kind>major</kind>${degree(1, 0, 'subtract')}${degree(6, -1, 'add')}`,
			),
		).toBe('Cno1add♭6');
		// With a visible <frame> diagram, an unspelled subtraction stays hidden.
		expect(
			await textOf(
				`<kind>minor</kind>${degree(5, 0, 'subtract')}<frame><frame-strings>6</frame-strings><frame-frets>4</frame-frets></frame>`,
			),
		).toBe('Cm');
		// An explicit degree-type text still prints even with a chord diagram.
		expect(
			await textOf(
				'<kind>dominant</kind><degree><degree-value>3</degree-value><degree-alter>0</degree-alter><degree-type text="omit">subtract</degree-type></degree><frame><frame-strings>6</frame-strings><frame-frets>4</frame-frets></frame>',
			),
		).toBe('C7omit3');
	});

	it('skips a degree the kind text already spells', async () => {
		expect(
			await textOf(
				`<kind text="7(♭9)">dominant</kind>${degree(9, -1, 'add', 'print-object="no"')}`,
			),
		).toBe('C7(♭9)');
	});

	it('wraps the degrees in parentheses when the kind asks', async () => {
		expect(
			await textOf(
				`<kind parentheses-degrees="yes">dominant</kind>${degree(9, -1, 'alter')}${degree(11, 1, 'add')}`,
			),
		).toBe('C7(♭9,add♯11)');
	});

	it('reads a degree-type text and plus-minus signs', async () => {
		expect(
			await textOf(
				'<kind>dominant</kind><degree><degree-value>5</degree-value><degree-alter plus-minus="yes">1</degree-alter><degree-type text="">alter</degree-type></degree>',
			),
		).toBe('C7+5');
	});

	it('spells an inversion bass from the kind', async () => {
		expect(await textOf('<kind>major</kind><inversion>1</inversion>')).toBe(
			'C/E',
		);
		expect(await textOf('<kind>minor</kind><inversion>1</inversion>')).toBe(
			'Cm/E♭',
		);
		expect(await textOf('<kind>dominant</kind><inversion>3</inversion>')).toBe(
			'C7/B♭',
		);
		expect(await textOf('<kind>major</kind><inversion>0</inversion>')).toBe(
			'C',
		);
	});

	it('prints an inversion text as given', async () => {
		expect(
			await textOf('<kind>major</kind><inversion text="E">1</inversion>'),
		).toBe('C/E');
	});

	it('puts the bass-separator between the chord and the bass', async () => {
		const bass = (separator: string) =>
			`<kind>major</kind><bass>${separator}<bass-step>G</bass-step></bass>`;
		expect(await textOf(bass(''))).toBe('C/G');
		expect(await textOf(bass('<bass-separator> over </bass-separator>'))).toBe(
			'C over G',
		);
		expect(await textOf(bass('<bass-separator/>'))).toBe('CG');
	});

	it('stacks the degrees between the kind and the bass', async () => {
		const harmony = await harmonyOf(
			`<kind stack-degrees="yes" parentheses-degrees="yes">dominant</kind>${degree(9, -1, 'alter')}${degree(13, -1, 'alter')}<bass><bass-step>E</bass-step></bass>`,
		);
		expect(harmony?.symbol).toEqual({
			text: 'C7(♭9,♭13)/E',
			head: 'C7(',
			stack: ['♭9', '♭13'],
			tail: ')/E',
			hang: false,
		});
	});

	it('prints N.C. (or kind text override) for kind=none, ignoring root', async () => {
		expect(await textOf('<kind>none</kind>')).toBe('N.C.');
		expect(await textOf('<kind text="no chord">none</kind>')).toBe('no chord');
		expect(await textOf('<kind text="">none</kind>')).toBeUndefined();
	});

	it('keeps inline degrees in the head', async () => {
		const harmony = await harmonyOf(
			`<kind>dominant</kind>${degree(9, -1, 'alter')}<bass><bass-step>E</bass-step></bass>`,
		);
		expect(harmony?.symbol).toEqual({
			text: 'C7♭9/E',
			head: 'C7♭9/E',
			stack: [],
			tail: '',
			hang: false,
		});
	});

	/*
	 * The Roman numeral analysis a <harmony> with a <numeral> or <function> prints, below the
	 * stave unless its placement says otherwise. harmony_analysis.png pins the layout.
	 */
	const analysisOf = async (inner: string, attrs = '') =>
		reader.harmoniesOf(
			await measureOf(`<harmony ${attrs}>${inner}</harmony>`),
		)[0];
	const numeral = (root: number, kind: string, extra = '') =>
		`<numeral><numeral-root>${root}</numeral-root>${extra}</numeral>${kind}`;

	it('cases a numeral by its kind and adds the quality sign', async () => {
		const textOf = async (root: number, kind: string) =>
			(await analysisOf(numeral(root, `<kind>${kind}</kind>`)))?.text;
		expect(await textOf(1, 'major')).toBe('I');
		expect(await textOf(2, 'minor')).toBe('ii');
		expect(await textOf(7, 'diminished')).toBe('vii°');
		expect(await textOf(3, 'augmented')).toBe('III+');
		expect(await textOf(7, 'half-diminished')).toBe('viiø7');
		expect(await textOf(4, 'major-seventh')).toBe('IVM7');
	});

	it('stacks the inversion figures after the numeral, hung from its top', async () => {
		const symbolOf = async (kind: string, inversion: number) =>
			(
				await analysisOf(
					numeral(5, `<kind>${kind}</kind><inversion>${inversion}</inversion>`),
				)
			)?.symbol;
		expect(await symbolOf('major', 1)).toEqual({
			text: 'V6',
			head: 'V',
			stack: ['6'],
			tail: '',
			hang: true,
		});
		expect((await symbolOf('major', 2))?.stack).toEqual(['4', '6']);
		expect((await symbolOf('dominant', 0))?.stack).toEqual(['7']);
		expect((await symbolOf('dominant', 1))?.stack).toEqual(['5', '6']);
		expect((await symbolOf('dominant', 2))?.stack).toEqual(['3', '4']);
		expect((await symbolOf('dominant', 3))?.stack).toEqual(['2', '4']);
	});

	it('prints the numeral-root and inversion text as given', async () => {
		const harmony = await analysisOf(
			'<numeral><numeral-root text="IV">4</numeral-root></numeral><kind text="">major</kind><inversion text="6">1</inversion>',
		);
		expect(harmony?.text).toBe('IV6');
	});

	it('lets a kind text spell a root-position seventh', async () => {
		const harmony = await analysisOf(
			numeral(5, '<kind text="7">dominant</kind>'),
		);
		expect(harmony?.text).toBe('V7');
		expect(harmony?.symbol.stack).toEqual([]);
	});

	it('puts the numeral-alter on the side its location names', async () => {
		const textOf = async (alter: string) =>
			(await analysisOf(numeral(6, '<kind>major</kind>', alter)))?.text;
		expect(await textOf('<numeral-alter>-1</numeral-alter>')).toBe('♭VI');
		expect(
			await textOf('<numeral-alter location="right">1</numeral-alter>'),
		).toBe('VI♯');
		expect(
			await textOf('<numeral-alter print-object="no">1</numeral-alter>'),
		).toBe('VI');
	});

	it('names the numeral-key ahead of the numeral', async () => {
		const key = (fifths: number, mode: string, attrs = '') =>
			`<numeral-key ${attrs}><numeral-fifths>${fifths}</numeral-fifths><numeral-mode>${mode}</numeral-mode></numeral-key>`;
		const textOf = async (extra: string) =>
			(await analysisOf(numeral(1, '<kind>major</kind>', extra)))?.text;
		expect(await textOf(key(1, 'major'))).toBe('G: I');
		expect(await textOf(key(-3, 'harmonic minor'))).toBe('c: I');
		expect(await textOf(key(2, 'major', 'print-object="no"'))).toBe('I');
	});

	it('prints a function as written', async () => {
		const harmony = await analysisOf(
			'<function>D</function><kind>dominant</kind>',
		);
		expect(harmony?.text).toBe('D7');
	});

	it('places analysis below and chord symbols above, unless placement says', async () => {
		const below = numeral(1, '<kind>major</kind>');
		expect((await analysisOf(below))?.placement).toBe('below');
		expect((await analysisOf(below, 'placement="above"'))?.placement).toBe(
			'above',
		);
		expect((await harmonyOf('<kind>major</kind>'))?.placement).toBe('above');
		expect(
			(await harmonyOf('<kind>major</kind>', 'placement="below"'))?.placement,
		).toBe('below');
	});

	it('draws the kind as its symbol under use-symbols', async () => {
		const kind = (value: string) =>
			`<kind use-symbols="yes" text="maj7">${value}</kind>`;
		expect(await textOf(kind('major-seventh'))).toBe('C△7');
		expect(await textOf(kind('minor-seventh'))).toBe('C-7');
		expect(await textOf(kind('half-diminished'))).toBe('Cø7');
		expect(await textOf(kind('diminished'))).toBe('C°');
		expect(await textOf(kind('augmented'))).toBe('C+');
		expect(await textOf('<kind use-symbols="yes">dominant</kind>')).toBe('C7');
	});

	it('puts a degree-value symbol before its value', async () => {
		expect(
			await textOf(
				`<kind use-symbols="yes">major-minor</kind>${degree(7, 0, 'alter').replace('<degree-value>', '<degree-value symbol="major">')}`,
			),
		).toBe('C-△7');
		expect(
			await textOf(
				'<kind>major</kind><degree><degree-value symbol="diminished" text="">5</degree-value><degree-alter>0</degree-alter><degree-type>alter</degree-type></degree>',
			),
		).toBe('C°');
	});

	const frame =
		'<frame unplayed=""><frame-strings>6</frame-strings><frame-frets>5</frame-frets><frame-note><string>1</string><fret>0</fret></frame-note></frame>';

	it('reads the frame-frets rows and unplayed text', async () => {
		const harmony = await harmonyOf(`<kind>major</kind>${frame}`);
		expect(harmony?.frame).toMatchObject({ fretCount: 5, unplayed: '' });
	});

	it('hides the frame when print-frame is no', async () => {
		const harmony = await harmonyOf(
			`<kind>major</kind>${frame}`,
			'print-frame="no"',
		);
		expect(harmony?.frame).toBeNull();
		expect(harmony?.text).toBe('C');
	});

	it('reads frame-note fingering labels into the chord tuple', async () => {
		const harmony = await harmonyOf(
			'<kind>major</kind><frame><frame-strings>4</frame-strings><frame-frets>3</frame-frets>' +
				'<frame-note><string>4</string><fret>1</fret><fingering> 2 </fingering></frame-note>' +
				'<frame-note><string>3</string><fret>3</fret></frame-note>' +
				'<frame-note><string>1</string><fret>0</fret><fingering>  </fingering></frame-note>' +
				'</frame>',
		);
		expect(harmony?.frame?.chord).toEqual([
			[1, 0],
			[2, 'x'],
			[3, 3],
			[4, 1, '2'],
		]);
	});

	it('reads the header from the page-one credits, dropping the footers', async () => {
		const header = await headerOf(
			'<defaults><page-layout><page-height>1000</page-height><page-width>900</page-width></page-layout></defaults>' +
				'<credit page="1"><credit-words default-x="450" default-y="900" justify="center">Air</credit-words>' +
				'<credit-words> \n</credit-words><credit-words>from Suite No. 3</credit-words></credit>' +
				'<credit page="1"><credit-words default-x="850" default-y="850" halign="right" justify="center">J. S. Bach</credit-words></credit>' +
				'<credit page="1"><credit-words default-x="50" default-y="850">Anon.</credit-words></credit>' +
				'<credit page="1"><credit-words default-x="50" default-y="950">2</credit-words></credit>' +
				'<credit page="1"><credit-words default-x="450" default-y="40" justify="center">Copyright</credit-words></credit>' +
				'<credit page="2"><credit-words default-x="450" default-y="900" justify="center">Page two</credit-words></credit>',
			'<work><work-title>Catalog title</work-title></work>',
		);
		expect(header).toEqual({
			title: 'Air',
			subtitles: ['from Suite No. 3'],
			left: ['Anon.'],
			right: ['J. S. Bach'],
			symbols: [],
			footer: [],
		});
	});

	it('places a credit by its credit-type over its alignment, including part name', async () => {
		const header = await headerOf(
			'<credit><credit-type>part name</credit-type><credit-words justify="center">Violin I</credit-words></credit>' +
				'<credit><credit-type>composer</credit-type><credit-words justify="left">Brahms</credit-words></credit>' +
				'<credit><credit-type>rights</credit-type><credit-words>Public domain</credit-words></credit>' +
				'<credit><credit-type>subtitle</credit-type><credit-words>Op. 77</credit-words></credit>' +
				'<credit><credit-type>title</credit-type><credit-words>Concerto</credit-words></credit>',
		);
		expect(header).toEqual({
			title: 'Concerto',
			subtitles: ['Op. 77'],
			left: ['Violin I'],
			right: ['Brahms'],
			symbols: [],
			footer: ['Public domain'],
		});
	});

	it('keeps explicitly typed header credits even when default-y sits below page mid-height', async () => {
		const header = await headerOf(
			'<defaults><page-layout><page-height>660</page-height><page-width>860</page-width></page-layout></defaults>' +
				'<credit><credit-type>title</credit-type><credit-words default-x="430" default-y="440" justify="center">The Title</credit-words></credit>' +
				'<credit><credit-type>composer</credit-type><credit-words default-x="780" default-y="280" justify="right">The Composer</credit-words></credit>' +
				'<credit><credit-type>lyricist</credit-type><credit-words default-x="80" default-y="280">The Lyricist</credit-words></credit>' +
				'<credit><credit-words default-x="430" default-y="60" justify="center">Untyped footer</credit-words></credit>',
		);
		expect(header).toEqual({
			title: 'The Title',
			subtitles: [],
			left: ['The Lyricist'],
			right: ['The Composer'],
			symbols: [],
			footer: [],
		});
	});

	it('falls back to the work and movement titles and the creators when there are no credits', async () => {
		const header = await headerOf(
			'<work><work-title>Suite No. 3</work-title></work>' +
				'<movement-title>Air</movement-title>' +
				'<identification><creator type="composer">J. S. Bach</creator>' +
				'<creator>Traditional</creator><creator type="editor">Ed. Smith</creator>' +
				'<creator type="lyricist"/><creator type="poet">Anon.</creator></identification>',
		);
		expect(header).toEqual({
			title: 'Suite No. 3',
			subtitles: ['Air'],
			left: ['Anon.'],
			right: ['J. S. Bach', 'Traditional', 'Ed. Smith'],
			symbols: [],
			footer: [],
		});
	});

	it('splits multiline identification creators into separate header lines', async () => {
		const header = await headerOf(
			'<work><work-title>Multiline Creator Check</work-title></work>' +
				'<identification>' +
				'<creator type="composer">Composer Line 1\n  Composer Line 2  \n\nComposer Line 3</creator>' +
				'<creator type="arranger">Arranger Line 1\r\nArranger Line 2</creator>' +
				'<creator type="lyricist">Lyricist Line 1\nLyricist Line 2</creator>' +
				'</identification>',
		);
		expect(header).toEqual({
			title: 'Multiline Creator Check',
			subtitles: [],
			left: ['Lyricist Line 1', 'Lyricist Line 2'],
			right: [
				'Composer Line 1',
				'Composer Line 2',
				'Composer Line 3',
				'Arranger Line 1',
				'Arranger Line 2',
			],
			symbols: [],
			footer: [],
		});
	});

	it('numbers the catalog fallback and reads identification rights and credit symbols', async () => {
		const catalog = await headerOf(
			'<work><work-number>BWV 1068</work-number><work-title>Suite No. 3</work-title></work>' +
				'<movement-number>2</movement-number><movement-title>Air</movement-title>' +
				'<identification><rights>(c) 2026\nAll rights reserved</rights></identification>',
		);
		expect(catalog).toEqual({
			title: 'Suite No. 3',
			subtitles: ['BWV 1068', '2. Air'],
			left: [],
			right: [],
			symbols: [],
			footer: ['(c) 2026', 'All rights reserved'],
		});
		const credit = await headerOf(
			'<credit><credit-type>title</credit-type><credit-words>Song</credit-words></credit>' +
				'<credit><credit-symbol>segno</credit-symbol></credit>',
		);
		expect(credit?.symbols).toEqual(['\uE047']);
	});

	it('reads no header from a score that names nothing', async () => {
		expect(await headerOf('')).toBeNull();
	});

	it('counts each measure of a two-bar repeat pattern until the stop', async () => {
		const measures = await styledMeasures([
			STYLE('<measure-repeat type="start">2</measure-repeat>'),
			'',
			'',
			'',
			STYLE('<measure-repeat type="stop"/>'),
		]);
		expect(measures.map((m) => reader.measureStyleOf(m, '1'))).toEqual([
			{ kind: 'measure-repeat', count: 2, slashes: 1, bar: 0 },
			{ kind: 'measure-repeat', count: 2, slashes: 1, bar: 1 },
			{ kind: 'measure-repeat', count: 2, slashes: 1, bar: 0 },
			{ kind: 'measure-repeat', count: 2, slashes: 1, bar: 1 },
			null,
		]);
	});

	it('draws the notes of a measure a beat repeat only partly covers', async () => {
		const measures = await styledMeasures([
			`${QUARTER.repeat(2)}${STYLE('<beat-repeat type="start"/>')}`,
			'',
		]);
		expect(reader.measureStyleOf(measures[0] as never, '1')).toBeNull();
		expect(reader.measureStyleOf(measures[1] as never, '1')).toMatchObject({
			kind: 'beat-repeat',
			beats: [0, 1, 2, 3],
		});
	});

	it('defaults unplaced dynamics and hairpins above lyric-carrying staves while keeping explicit overrides', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Voice and Piano</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>1</divisions>
				<staves>2</staves>
			</attributes>
			<direction><direction-type><dynamics><f/></dynamics></direction-type><staff>1</staff></direction>
			<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type><staff>1</staff></direction>
			<direction><direction-type><dynamics default-y="-80"><mf/></dynamics></direction-type><staff>1</staff></direction>
			<direction><direction-type><wedge type="crescendo"/></direction-type><staff>1</staff></direction>
			<direction placement="below"><direction-type><wedge type="diminuendo" number="2"/></direction-type><staff>1</staff></direction>
			<direction><direction-type><wedge type="crescendo" number="3" default-y="-70"/></direction-type><staff>1</staff></direction>
			<note>
				<pitch><step>G</step><octave>4</octave></pitch>
				<duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff>
				<lyric number="1"><text>Sing</text></lyric>
			</note>
			<direction><direction-type><wedge type="stop"/></direction-type><staff>1</staff></direction>
			<direction><direction-type><wedge type="stop" number="2"/></direction-type><staff>1</staff></direction>
			<direction><direction-type><wedge type="stop" number="3"/></direction-type><staff>1</staff></direction>
			<note>
				<pitch><step>A</step><octave>4</octave></pitch>
				<duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff>
			</note>
			<backup><duration>2</duration></backup>
			<direction><direction-type><dynamics><pp/></dynamics></direction-type><staff>2</staff></direction>
			<direction><direction-type><wedge type="crescendo" number="4"/></direction-type><staff>2</staff></direction>
			<note>
				<pitch><step>C</step><octave>3</octave></pitch>
				<duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff>
			</note>
			<direction><direction-type><wedge type="stop" number="4"/></direction-type><staff>2</staff></direction>
			<note>
				<pitch><step>D</step><octave>3</octave></pitch>
				<duration>1</duration><voice>2</voice><type>quarter</type><staff>2</staff>
			</note>
		</measure>
	</part>
</score-partwise>`);
		const measure = mdoc.score.parts[0]?.measures[0];
		if (!measure) {
			throw new Error('missing measure');
		}
		const localReader = new ScoreReader(new DynamicGlyphs());
		expect(
			localReader
				.dynamicsOf(measure)
				.map(({ text, staffNumber, placement }) => ({
					text,
					staffNumber,
					placement,
				})),
		).toEqual([
			{ text: 'f', staffNumber: '1', placement: 'above' },
			{ text: 'p', staffNumber: '1', placement: 'below' },
			{ text: 'mf', staffNumber: '1', placement: 'below' },
			{ text: 'pp', staffNumber: '2', placement: 'below' },
		]);
		expect(
			localReader
				.wedgesOf(measure)
				.filter((w) => w.type === 'start')
				.map(({ number, placement }) => ({ number, placement })),
		).toEqual([
			{ number: '1', placement: 'above' },
			{ number: '2', placement: 'below' },
			{ number: '3', placement: 'below' },
			{ number: '4', placement: 'below' },
		]);
	});

	it('reads note-attached <notations><dynamics> in document order with placement, print-object, and chord anchoring', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<direction><direction-type><dynamics><p/></dynamics></direction-type></direction>
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>1</duration><voice>1</voice><type>quarter</type>
				<notations>
					<dynamics><f/></dynamics>
					<dynamics print-object="no"><pp/></dynamics>
				</notations>
				<notations print-object="no"><dynamics><ff/></dynamics></notations>
			</note>
			<note>
				<chord/>
				<pitch><step>E</step><octave>5</octave></pitch>
				<duration>1</duration><voice>1</voice><type>quarter</type>
				<notations><dynamics placement="above"><sfp/></dynamics></notations>
			</note>
			<note>
				<pitch><step>G</step><octave>5</octave></pitch>
				<duration>1</duration><voice>1</voice><type>quarter</type>
				<notations><dynamics><other-dynamics>sfffz</other-dynamics></dynamics></notations>
			</note>
			<note>
				<pitch><step>A</step><octave>5</octave></pitch>
				<duration>1</duration><voice>1</voice><type>quarter</type>
				<notations><dynamics><other-dynamics>dolce</other-dynamics></dynamics></notations>
			</note>
		</measure>
	</part>
</score-partwise>`);
		const measure = mdoc.score.parts[0]?.measures[0];
		if (!measure) {
			throw new Error('missing measure');
		}
		const [n0, , n2, n3] = measure.notes;
		if (!n0 || !n2 || !n3) {
			throw new Error('missing notes');
		}
		const localReader = new ScoreReader(new DynamicGlyphs());
		expect(
			localReader
				.dynamicsOf(measure)
				.map(({ text, glyph, placement, lead }) => ({
					text,
					glyph,
					placement,
					lead,
				})),
		).toEqual([
			{ text: 'p', glyph: true, placement: 'below', lead: n0 },
			{ text: 'f', glyph: true, placement: 'below', lead: n0 },
			{ text: 'sfp', glyph: true, placement: 'above', lead: n0 },
			{ text: 'sfffz', glyph: true, placement: 'below', lead: n2 },
			{ text: 'dolce', glyph: false, placement: 'below', lead: n3 },
		]);
	});

	it('slashes a compound meter on its dotted-quarter beats', async () => {
		const measures = await styledMeasures(
			[STYLE('<slash type="start"/>')],
			'<beats>6</beats><beat-type>8</beat-type>',
			'<note><pitch><step>C</step><octave>4</octave></pitch><duration>6</duration><type>half</type><dot/></note>',
		);
		expect(reader.measureStyleOf(measures[0] as never, '1')).toMatchObject({
			kind: 'beat-slash',
			unit: 1.5,
			beats: [0, 1.5],
		});
	});

	it('hides the notes a beat repeat starting mid-measure covers, one sign per beat', async () => {
		const [measure] = await styledMeasures([
			`${QUARTER.repeat(2)}${STYLE('<beat-repeat type="start"/>')}`,
		]);
		expect(
			measure?.notes.map((note) => {
				const { hidden, sign } = reader.noteStyleOf(note);
				return [hidden, sign?.kind ?? null];
			}),
		).toEqual([
			[false, null],
			[false, null],
			[true, 'beat-repeat'],
			[true, 'beat-repeat'],
		]);
	});

	it('leaves a voice named by <except-voice> drawn', async () => {
		const [measure] = await styledMeasures([
			STYLE('<slash type="start"><except-voice>2</except-voice></slash>'),
		]);
		const [first] = measure?.notes ?? [];
		expect(reader.measureStyleOf(measure as never, '1')).toBeNull();
		expect(reader.noteStyleOf(first as never).hidden).toBe(true);
		expect(first?.voice).toBe('1');
	});

	it('falls back to per-note signs when a stemless slash measure carries printed lyrics', async () => {
		const [measure] = await styledMeasures(
			[
				STYLE(
					'<slash type="start" use-stems="no"><slash-type>quarter</slash-type></slash>',
				),
			],
			'<beats>2</beats><beat-type>4</beat-type>',
			`<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><text>slashes,</text></lyric></note>${QUARTER}`,
		);
		expect(reader.measureStyleOf(measure as never, '1')).toBeNull();
		expect(
			measure?.notes.map((note) => {
				const { hidden, sign } = reader.noteStyleOf(note);
				return [hidden, sign?.kind ?? null];
			}),
		).toEqual([
			[true, 'beat-slash'],
			[true, 'beat-slash'],
		]);
	});

	it('keeps whole-measure slashes when lyrics are hidden via print-lyric="no" or print-object="no"', async () => {
		const [measure] = await styledMeasures(
			[
				STYLE(
					'<slash type="start" use-stems="no"><slash-type>quarter</slash-type></slash>',
				),
			],
			'<beats>2</beats><beat-type>4</beat-type>',
			`<note print-lyric="no"><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1"><text>hidden</text></lyric></note><note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type><lyric number="1" print-object="no"><text>also hidden</text></lyric></note>`,
		);
		expect(reader.measureStyleOf(measure as never, '1')).toMatchObject({
			kind: 'beat-slash',
			beats: [0, 1],
		});
	});

	const bendOf = async (bend: string) => {
		const measure = await measureOf(
			`<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><notations><technical><string>3</string><fret>7</fret>${bend}</technical></notations></note>`,
		);
		const [note] = measure.notes;
		return new ScoreReader(new DynamicGlyphs()).bendOf(note as never);
	};

	it('reads a plain bend as curved, with no pre-bend or bar', async () => {
		expect(await bendOf('<bend><bend-alter>2</bend-alter></bend>')).toEqual({
			semitones: 2,
			release: false,
			preBend: false,
			shape: 'curved',
			bar: null,
			stages: [
				{
					semitones: 2,
					release: false,
					preBend: false,
					shape: 'curved',
					bar: null,
				},
			],
		});
	});

	it('reads every stage of a multi-stage bend in document order', async () => {
		const progressive = await bendOf(
			'<bend><bend-alter>1</bend-alter></bend><bend><bend-alter>2</bend-alter></bend>',
		);
		expect(progressive?.stages.map((s) => s.semitones)).toEqual([1, 2]);

		const bendReleaseBend = await bendOf(
			'<bend><bend-alter>2</bend-alter></bend><bend><bend-alter>-2</bend-alter><release/></bend><bend><bend-alter>2</bend-alter></bend>',
		);
		expect(
			bendReleaseBend?.stages.map((s) => ({
				semitones: s.semitones,
				release: s.release,
			})),
		).toEqual([
			{ semitones: 2, release: false },
			{ semitones: -2, release: true },
			{ semitones: 2, release: false },
		]);

		const preBendRelease = await bendOf(
			'<bend><bend-alter>2</bend-alter><pre-bend/></bend><bend><bend-alter>-2</bend-alter><release/></bend>',
		);
		expect(
			preBendRelease?.stages.map((s) => ({
				semitones: s.semitones,
				preBend: s.preBend,
				release: s.release,
			})),
		).toEqual([
			{ semitones: 2, preBend: true, release: false },
			{ semitones: -2, preBend: false, release: true },
		]);
	});

	it('reads the pre-bend, the angled shape and the bar text', async () => {
		expect(
			await bendOf(
				'<bend shape="angled"><bend-alter>-1</bend-alter><pre-bend/><with-bar> dip </with-bar></bend>',
			),
		).toMatchObject({
			semitones: -1,
			preBend: true,
			shape: 'angled',
			bar: 'dip',
		});
	});

	it('reads an empty <with-bar/> as an empty bar, not a missing one', async () => {
		expect(
			await bendOf('<bend><bend-alter>-2</bend-alter><with-bar/></bend>'),
		).toMatchObject({ bar: '' });
	});

	it('is null for a note with no bend', async () => {
		expect(await bendOf('')).toBeNull();
	});

	it('rhythm-slashes the notes from where a <slash use-stems="yes"> starts', async () => {
		const [measure] = await styledMeasures([
			`${QUARTER.repeat(2)}${STYLE('<slash type="start" use-stems="yes"/>')}`,
		]);
		expect(measure?.notes.map((note) => reader.isRhythmSlashed(note))).toEqual([
			false,
			false,
			true,
			true,
		]);
	});

	const appearanceOf = async (appearance: string) => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
<defaults><appearance>${appearance}</appearance></defaults>
<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
<part id="P1"><measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure></part>
</score-partwise>`);
		return reader.appearanceOf(mdoc.score);
	};

	it('reads line widths and distances in tenths, as px', async () => {
		const appearance = await appearanceOf(`
			<line-width type="stem">0.8333</line-width>
			<line-width type="slur middle">2.1</line-width>
			<distance type="hyphen">60</distance>`);
		expect(appearance.lineWidth('stem')).toBe(0.8333);
		expect(appearance.lineWidth('slur middle')).toBe(2.1);
		expect(appearance.lineWidth('beam')).toBeNull();
		expect(appearance.distance('hyphen')).toBe(60);
	});

	it('reads glyphs by SMuFL name, null for one the font lacks', async () => {
		const appearance = await appearanceOf(`
			<glyph type="quarter-rest">restQuarterZ</glyph>
			<glyph type="c-clef">noSuchGlyph</glyph>`);
		expect(appearance.glyph('quarter-rest')).toBe('\uE4F6');
		expect(appearance.glyph('c-clef')).toBeNull();
		expect(appearance.glyph('f-clef')).toBeNull();
	});

	it('leaves out a width that is no positive number', async () => {
		const appearance = await appearanceOf(`
			<line-width type="stem">0</line-width>
			<line-width type="beam">wide</line-width>`);
		expect(appearance.lineWidth('stem')).toBeNull();
		expect(appearance.lineWidth('beam')).toBeNull();
	});

	it('reads note-size percentages as scale factors', async () => {
		const appearance = await appearanceOf(`
			<note-size type="cue">60</note-size>
			<note-size type="grace">55</note-size>
			<note-size type="grace-cue">45</note-size>
			<note-size type="large">125</note-size>`);
		expect(appearance.noteSize('cue')).toBeCloseTo(0.6);
		expect(appearance.noteSize('grace')).toBeCloseTo(0.55);
		expect(appearance.noteSize('grace-cue')).toBeCloseTo(0.45);
		expect(appearance.noteSize('large')).toBeCloseTo(1.25);
	});

	const DEFAULTS = `<defaults>
		<scaling><millimeters>7</millimeters><tenths>40</tenths></scaling>
		<page-layout>
			<page-height>1600</page-height><page-width>1200</page-width>
			<page-margins type="even"><left-margin>1</left-margin><right-margin>1</right-margin><top-margin>1</top-margin><bottom-margin>1</bottom-margin></page-margins>
			<page-margins type="odd"><left-margin>70</left-margin><right-margin>50</right-margin><top-margin>80</top-margin><bottom-margin>90</bottom-margin></page-margins>
		</page-layout>
		<system-layout>
			<system-margins><left-margin>10</left-margin><right-margin>20</right-margin></system-margins>
			<system-distance>120</system-distance>
			<top-system-distance>60</top-system-distance>
		</system-layout>
		<staff-layout><staff-distance>65</staff-distance></staff-layout>
		<staff-layout number="2"><staff-distance>75</staff-distance></staff-layout>
	</defaults>`;

	it('reads the page in tenths, as px, with the odd-page margins', async () => {
		const layout = await documentLayoutOf(DEFAULTS, ['', '']);
		expect(layout.page()).toEqual({
			width: 1200,
			height: 1600,
			margins: { left: 70, right: 50, top: 80, bottom: 90 },
			evenShift: -69,
			evenNarrowing: 0,
		});
	});

	it('keeps default margins when the document supplies only page dimensions', async () => {
		const layout = await documentLayoutOf(
			'<defaults><page-layout><page-width>400</page-width><page-height>600</page-height></page-layout></defaults>',
			['', ''],
		);
		expect(layout.page()).toMatchObject({
			width: 400,
			height: 600,
			margins: {
				left: PAGE_MARGIN_X,
				right: PAGE_MARGIN_X,
				top: PAGE_MARGIN_TOP,
				bottom: PAGE_MARGIN_BOTTOM,
			},
		});
	});

	it('preserves explicitly zero page margins', async () => {
		const layout = await documentLayoutOf(
			'<defaults><page-layout><page-width>400</page-width><page-margins type="both"><left-margin>0</left-margin><right-margin>0</right-margin><top-margin>0</top-margin><bottom-margin>0</bottom-margin></page-margins></page-layout></defaults>',
			['', ''],
		);
		expect(layout.page()?.margins).toEqual({
			left: 0,
			right: 0,
			top: 0,
			bottom: 0,
		});
	});

	it('shifts even pages to their own margins and flows to the narrower page', async () => {
		const layout = await documentLayoutOf(
			DEFAULTS.replace(
				'<left-margin>1</left-margin><right-margin>1</right-margin>',
				'<left-margin>20</left-margin><right-margin>300</right-margin>',
			),
			['', ''],
		);
		expect(layout.page()).toMatchObject({
			evenShift: -50,
			evenNarrowing: 200,
		});
	});

	it('has no page without a page width, or with margins wider than it', async () => {
		expect((await documentLayoutOf('', ['', ''])).page()).toBeNull();
		const cramped = DEFAULTS.replace(
			'<page-width>1200</page-width>',
			'<page-width>100</page-width>',
		);
		expect((await documentLayoutOf(cramped, ['', ''])).page()).toBeNull();
	});

	it('lets a print override the defaults for its own system only', async () => {
		const layout = await documentLayoutOf(DEFAULTS, [
			'',
			`<print new-system="yes"><system-layout>
				<system-margins><left-margin>0</left-margin><right-margin>5</right-margin></system-margins>
				<system-distance>200</system-distance>
			</system-layout></print>`,
			'',
		]);
		expect(layout.systemMargins(0)).toEqual({ left: 10, right: 20 });
		expect(layout.systemDistance(0)).toBe(120);
		expect(layout.systemMargins(1)).toEqual({ left: 0, right: 5 });
		expect(layout.systemDistance(1)).toBe(200);
		expect(layout.topSystemDistance(1)).toBe(60);
		expect(layout.systemDistance(2)).toBe(120);
	});

	it("picks a staff distance by staff number, then the part's print over the defaults", async () => {
		const layout = await documentLayoutOf(DEFAULTS, [
			'',
			'<print><staff-layout number="1"><staff-distance>90</staff-distance></staff-layout></print>',
		]);
		expect(layout.staffDistance(0, 0, '1')).toBe(65);
		expect(layout.staffDistance(0, 0, '2')).toBe(75);
		expect(layout.staffDistance(1, 0, '1')).toBe(90);
		expect(layout.staffDistance(1, 0, '2')).toBe(75);
	});

	it('leaves what the document never sets to vexml', async () => {
		const layout = await documentLayoutOf('', ['']);
		expect(layout.systemMargins(0)).toEqual({ left: 0, right: 0 });
		expect(layout.systemDistance(0)).toBeNull();
		expect(layout.topSystemDistance(0)).toBeNull();
		expect(layout.staffDistance(0, 0, '1')).toBeNull();
	});

	it('notes where the document starts a page', async () => {
		const layout = await documentLayoutOf('', ['', '<print new-page="yes"/>']);
		expect(layout.startsPage(0)).toBe(false);
		expect(layout.startsPage(1)).toBe(true);
	});

	it('counts blank pages only where a page is started', async () => {
		const layout = await documentLayoutOf('', [
			'<print blank-page="3"/>',
			'<print new-page="yes" blank-page="2"/>',
			'<print new-page="yes"/>',
		]);
		expect(layout.blankPages(0)).toBe(0);
		expect(layout.blankPages(1)).toBe(2);
		expect(layout.blankPages(2)).toBe(0);
	});

	it('scales meterFloor by a bar-wide unbracketed time-modification ratio', async () => {
		const tm =
			'<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
		const scaledNote = `<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type>${tm}</note>`;
		const plainNote =
			'<note><pitch><step>C</step><octave>5</octave></pitch><duration>3</duration><voice>1</voice><type>quarter</type></note>';
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>3</divisions><time><beats>6</beats><beat-type>4</beat-type></time></attributes>
			${scaledNote.repeat(6)}
		</measure>
		<measure number="2">
			${scaledNote}${plainNote}
		</measure>
	</part>
</score-partwise>`);
		const [scaled, mixed] = mdoc.score.parts[0]?.measures ?? [];
		expect(reader.meterFloor(required(scaled, 'scaled measure'))).toBe(4);
		expect(reader.meterFloor(required(mixed, 'mixed measure'))).toBe(6);
	});

	it('reads <system-dividers> from <defaults> and per-measure <print> overrides', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<defaults>
		<system-layout>
			<system-dividers>
				<left-divider print-object="yes"/>
				<right-divider print-object="no"/>
			</system-dividers>
		</system-layout>
	</defaults>
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<note><rest measure="yes"/><duration>4</duration></note>
		</measure>
		<measure number="2">
			<print new-system="yes">
				<system-layout>
					<system-dividers>
						<left-divider print-object="no"/>
						<right-divider print-object="yes"/>
					</system-dividers>
				</system-layout>
			</print>
			<note><rest measure="yes"/><duration>4</duration></note>
		</measure>
		<measure number="3">
			<print new-system="yes">
				<system-layout>
					<system-dividers>
						<right-divider/>
					</system-dividers>
				</system-layout>
			</print>
			<note><rest measure="yes"/><duration>4</duration></note>
		</measure>
	</part>
</score-partwise>`);
		const plan = reader.systemDividersOf(mdoc.score);
		expect(plan.forMeasure(0)).toEqual({ left: true, right: false });
		expect(plan.forMeasure(1)).toEqual({ left: false, right: true });
		expect(plan.forMeasure(2)).toEqual({ left: true, right: true });

		const empty = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1"><measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure></part>
</score-partwise>`);
		expect(reader.systemDividersOf(empty.score).forMeasure(0)).toEqual({
			left: false,
			right: false,
		});
	});

	it('resolves principal-voice glyphs, end-of-phrase stop anchoring, and below-stave inversion', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions></attributes>
			<direction placement="above"><direction-type><principal-voice type="start" symbol="Hauptstimme"/></direction-type></direction>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
			<direction placement="above"><direction-type><principal-voice type="stop" symbol="Hauptstimme"/></direction-type></direction>
		</measure>
		<measure number="2">
			<direction placement="above"><direction-type><principal-voice type="start" symbol="Nebenstimme"/></direction-type></direction>
			<direction placement="above"><direction-type><principal-voice type="start" symbol="plain"/></direction-type></direction>
			<direction placement="above"><direction-type><principal-voice type="start" symbol="none"/></direction-type></direction>
			<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
		</measure>
		<measure number="3">
			<direction placement="above"><direction-type><principal-voice type="stop" symbol="Hauptstimme"/></direction-type></direction>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
		</measure>
		<measure number="4">
			<direction placement="above"><direction-type><principal-voice type="start" symbol="Hauptstimme"/></direction-type></direction>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
			<direction placement="above"><direction-type><principal-voice type="stop" symbol="plain"/></direction-type></direction>
			<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const [m1, m2, m3, m4] = mdoc.score.parts[0]?.measures ?? [];
		if (!m1 || !m2 || !m3 || !m4) {
			throw new Error('expected 4 measures');
		}
		const s1 = reader.symbolsOf(m1);
		expect(s1).toHaveLength(2);
		expect(s1[0]).toMatchObject({
			glyph: '\uE860', // analyticsHauptstimme (already includes hook)
			lead: m1.notes[0],
			anchorEnd: false,
			flipBelow: true,
		});
		expect(s1[1]).toMatchObject({
			glyph: '\uE863', // analyticsEndStimme
			lead: m1.notes[1],
			anchorEnd: true,
			flipBelow: true,
		});

		const s2 = reader.symbolsOf(m2);
		expect(s2).toHaveLength(2);
		expect(s2[0]).toMatchObject({
			glyph: '\uE861', // analyticsNebenstimme
			anchorEnd: false,
			flipBelow: false,
		});
		expect(s2[1]).toMatchObject({
			glyph: '\uE862', // analyticsStartStimme
			anchorEnd: false,
			flipBelow: true,
		});

		const s3 = reader.symbolsOf(m3);
		expect(s3).toHaveLength(1);
		expect(s3[0]).toMatchObject({
			glyph: '\uE863',
			lead: m3.notes[0],
			anchorEnd: false,
			flipBelow: true,
		});

		const s4 = reader.symbolsOf(m4);
		expect(s4).toHaveLength(2);
		expect(s4[0]).toMatchObject({
			glyph: '\uE860',
			lead: m4.notes[0],
			anchorEnd: false,
			flipBelow: true,
		});
		expect(s4[1]).toMatchObject({
			glyph: '\uE863',
			lead: m4.notes[1],
			anchorEnd: false,
			flipBelow: true,
		});
	});

	it('reads mid-measure key and time changes and carries them to keyAtEndOf/timeAtEndOf', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>1</divisions>
				<key><fifths>0</fifths></key>
				<time><beats>4</beats><beat-type>4</beat-type></time>
			</attributes>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
			<attributes>
				<key><fifths>2</fifths></key>
				<time><beats>3</beats><beat-type>4</beat-type></time>
			</attributes>
			<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const m1 = mdoc.score.parts[0]?.measures[0];
		if (!m1) {
			throw new Error('expected measure 1');
		}
		expect(
			reader.midKeysOf(m1, '1').map((c) => [c.beat, c.key.fifths]),
		).toEqual([[2, 2]]);
		expect(
			reader
				.midTimesOf(m1, '1')
				.map((c) => [c.beat, c.time.beats, c.time.beatType]),
		).toEqual([[2, '3', '4']]);
		expect(reader.keyAtEndOf(m1, '1')?.fifths).toBe(2);
		expect(reader.timeAtEndOf(m1, '1')?.beats).toBe('3');
	});

	it('routes harmony elements by staff and deduplicates per staff', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>1</divisions>
				<staves>2</staves>
			</attributes>
			<harmony><root><root-step>C</root-step></root><kind>major</kind><staff>1</staff></harmony>
			<harmony><root><root-step>C</root-step></root><kind>major</kind><staff>2</staff></harmony>
			<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type><staff>1</staff></note>
			<harmony><root><root-step>G</root-step></root><kind>dominant</kind><staff>2</staff></harmony>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type><staff>1</staff></note>
			<backup><duration>4</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const m1 = mdoc.score.parts[0]?.measures[0];
		if (!m1) {
			throw new Error('expected measure 1');
		}
		const harmonies = reader.harmoniesOf(m1);
		expect(harmonies.map((h) => [h.staff, h.text, h.lead.staff])).toEqual([
			['1', 'C', '1'],
			['2', 'C', '2'],
			['2', 'G7', '1'],
		]);
	});

	it('spreads consecutive offsetless harmonies evenly across the note duration without mixing staves, placements, or offsets', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>1</divisions>
				<time><beats>4</beats><beat-type>4</beat-type></time>
			</attributes>
			<harmony><root><root-step>C</root-step></root><kind text="">major</kind></harmony>
			<harmony><root><root-step>F</root-step><root-alter>1</root-alter></root><kind text="m6">minor-sixth</kind></harmony>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
			<harmony><root><root-step>D</root-step></root><kind text="m7">minor-seventh</kind></harmony>
			<harmony><root><root-step>G</root-step></root><kind text="7">dominant</kind></harmony>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
		</measure>
		<measure number="2">
			<harmony><root><root-step>C</root-step></root><kind text="">major</kind></harmony>
			<harmony><numeral><numeral-root>1</numeral-root></numeral><kind>major</kind></harmony>
			<harmony><root><root-step>G</root-step></root><kind text="">major</kind><offset>3</offset></harmony>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const m1 = mdoc.score.parts[0]?.measures[0];
		const m2 = mdoc.score.parts[0]?.measures[1];
		const [firstNote, secondNote] = m1?.notes ?? [];
		if (!m1 || !m2 || !firstNote || !secondNote) {
			throw new Error('expected measures 1 and 2 with two notes');
		}
		const h1 = reader.harmoniesOf(m1);
		expect(
			h1.map((h) => ({
				text: h.text,
				lead: h.lead,
				fraction: h.subBeat?.fraction,
				nextLead: h.subBeat?.nextLead,
				spread: h.spread,
			})),
		).toEqual([
			{
				text: 'C',
				lead: firstNote,
				fraction: undefined,
				nextLead: undefined,
				spread: true,
			},
			{
				text: 'F♯m6',
				lead: firstNote,
				fraction: 0.5,
				nextLead: secondNote,
				spread: true,
			},
			{
				text: 'Dm7',
				lead: secondNote,
				fraction: undefined,
				nextLead: undefined,
				spread: true,
			},
			{
				text: 'G7',
				lead: secondNote,
				fraction: 0.5,
				nextLead: null,
				spread: true,
			},
		]);

		const h2 = reader.harmoniesOf(m2);
		expect(
			h2.map((h) => ({
				text: h.text,
				placement: h.placement,
				fraction: h.subBeat?.fraction,
				spread: h.spread,
			})),
		).toEqual([
			{ text: 'C', placement: 'above', fraction: undefined, spread: undefined },
			{ text: 'I', placement: 'below', fraction: undefined, spread: undefined },
			{ text: 'G', placement: 'above', fraction: 0.75, spread: undefined },
		]);
	});

	describe('alternate harmonies', () => {
		const chord = (root: string, attributes = '', extra = '') =>
			`<harmony ${attributes}><root><root-step>${root}</root-step></root><kind text="">major</kind>${extra}</harmony>`;
		const frame =
			'<frame><frame-strings>6</frame-strings><frame-frets>4</frame-frets><frame-note><string>1</string><fret>1</fret></frame-note></frame>';
		const alternate = 'type="alternate"';
		const read = async (harmonies: string) => {
			const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>1</divisions>
				<time><beats>4</beats><beat-type>4</beat-type></time>
			</attributes>
			${harmonies}
			<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
		</measure>
	</part>
</score-partwise>`);
			const measure = mdoc.score.parts[0]?.measures[0];
			if (!measure) {
				throw new Error('expected a measure');
			}
			return new ScoreReader(new DynamicGlyphs())
				.harmoniesOf(measure)
				.map((h) => [
					h.text,
					h.beat,
					h.subBeat?.fraction,
					h.spread ?? false,
					h.alternate ?? false,
				]);
		};

		it('shares the onset of its primary chord', async () => {
			expect(await read(chord('D') + chord('B', alternate))).toEqual([
				['D', 0, undefined, false, false],
				['B', 0, undefined, false, true],
			]);
		});

		it('shares the onset of its primary chord when either has a frame', async () => {
			const stacked = [
				['D', 0, undefined, false, false],
				['B', 0, undefined, false, true],
			];
			expect(await read(chord('D', '', frame) + chord('B', alternate))).toEqual(
				stacked,
			);
			expect(await read(chord('D') + chord('B', alternate, frame))).toEqual(
				stacked,
			);
		});

		it('follows a primary chord that is spread, repeats included', async () => {
			expect(
				await read(
					chord('D') +
						chord('B', alternate) +
						chord('G') +
						chord('B', alternate),
				),
			).toEqual([
				['D', 0, undefined, true, false],
				['B', 0, undefined, true, true],
				['G', 2, 0.5, true, false],
				['B', 2, 0.5, true, true],
			]);
		});

		it('follows an offset primary chord unless it has its own offset', async () => {
			const offset = (beats: number) => `<offset>${beats}</offset>`;
			expect(
				await read(
					chord('D', '', offset(1)) +
						chord('B', alternate) +
						chord('G', alternate, offset(3)),
				),
			).toEqual([
				['D', 1, 0.25, false, false],
				['B', 1, 0.25, false, true],
				['G', 3, 0.75, false, true],
			]);
		});

		it('leaves consecutive primary chords spread', async () => {
			expect(await read(chord('D') + chord('G', 'type="explicit"'))).toEqual([
				['D', 0, undefined, true, false],
				['G', 2, 0.5, true, false],
			]);
		});
	});

	it('reads figured-bass extenders, duration-spaced stacks, placement, staff routing, and print-object', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Continuo</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>
				<divisions>2</divisions>
				<staves>2</staves>
				<time><beats>4</beats><beat-type>4</beat-type></time>
			</attributes>
			<figured-bass placement="above">
				<figure><figure-number>6</figure-number><extend type="start"/></figure>
				<figure><figure-number>4</figure-number></figure>
				<duration>4</duration>
			</figured-bass>
			<figured-bass print-object="no">
				<figure><figure-number>9</figure-number></figure>
				<duration>2</duration>
			</figured-bass>
			<figured-bass placement="above">
				<figure><extend type="stop"/></figure>
				<figure><figure-number>3</figure-number></figure>
				<duration>2</duration>
			</figured-bass>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><type>whole</type><staff>1</staff></note>
			<backup><duration>8</duration></backup>
			<figured-bass>
				<figure><figure-number>5</figure-number><extend/></figure>
				<duration>4</duration>
			</figured-bass>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><type>whole</type><staff>2</staff></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const m1 = required(mdoc.score.parts[0]?.measures[0], 'measure 1');
		const stacks = reader.figuredBassesOf(m1);

		// Hidden print-object="no" stack is omitted, leaving 3 visible stacks.
		expect(stacks).toHaveLength(3);

		// Stack 0: beat 0 on staff 1, placement="above", 6(start) over 4.
		expect(stacks[0]?.staffNumber).toBe('1');
		expect(stacks[0]?.placement).toBe('above');
		expect(stacks[0]?.subBeat).toBeUndefined();
		expect(stacks[0]?.figures).toEqual([
			{ text: '6', extend: 'start' },
			{ text: '4', extend: null },
		]);

		// Stack 1: advanced by 4 + 2 = 6 divisions (3 beats of a 4-beat whole note -> fraction 0.75).
		expect(stacks[1]?.staffNumber).toBe('1');
		expect(stacks[1]?.placement).toBe('above');
		expect(stacks[1]?.subBeat?.fraction).toBeCloseTo(0.75, 5);
		expect(stacks[1]?.figures).toEqual([
			{ text: '', extend: 'stop' },
			{ text: '3', extend: null },
		]);

		// Stack 2: routed to staff 2 via lead.staff, bare <extend/> with extendEnd at beat 2 (0.5).
		expect(stacks[2]?.staffNumber).toBe('2');
		expect(stacks[2]?.placement).toBeNull();
		expect(stacks[2]?.figures).toEqual([{ text: '5', extend: 'bare' }]);
		expect(stacks[2]?.extendEnd?.subBeat?.fraction).toBeCloseTo(0.5, 5);
	});

	it('preserves figured-bass lead and numeral core for prefixed, suffixed, and parenthesized figures', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<figured-bass>
				<figure><prefix>flat</prefix><figure-number>6</figure-number></figure>
				<figure><figure-number>4</figure-number></figure>
			</figured-bass>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
			<figured-bass parentheses="yes">
				<figure><prefix>sharp</prefix><figure-number>6</figure-number><suffix>slash</suffix></figure>
			</figured-bass>
			<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
			<figured-bass>
				<figure><prefix>natural</prefix></figure>
			</figured-bass>
			<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const m1 = required(mdoc.score.parts[0]?.measures[0], 'measure 1');
		const stacks = reader.figuredBassesOf(m1);

		expect(stacks[0]?.figures).toEqual([
			{ text: '♭6', lead: '♭', core: '6', extend: null },
			{ text: '4', extend: null },
		]);
		expect(stacks[1]?.figures).toEqual([
			{ text: '(♯6/)', lead: '(♯', core: '6', extend: null },
		]);
		expect(stacks[2]?.figures).toEqual([{ text: '♮', extend: null }]);
	});

	it('reads custom dashes lengths, bracket end-length and both/arrow ends', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<direction placement="above"><direction-type><bracket type="start" number="1" line-end="both" end-length="12"/></direction-type></direction>
			<direction placement="below"><direction-type><dashes type="start" number="1" dash-length="9" space-length="4"/></direction-type></direction>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
			<direction placement="above"><direction-type><bracket type="stop" number="1" line-end="arrow" end-length="15"/></direction-type></direction>
			<direction placement="below"><direction-type><dashes type="stop" number="1"/></direction-type></direction>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const spans = reader.directionLinesOf(
			required(mdoc.score.parts[0], 'part'),
		);
		expect(spans).toHaveLength(2);
		const bracket = spans.find((s) => s.kind === 'bracket');
		const dashes = spans.find((s) => s.kind === 'dashes');
		expect(bracket?.startEnd).toBe('both');
		expect(bracket?.stopEnd).toBe('arrow');
		expect(bracket?.startEndLength).toBe(12);
		expect(bracket?.stopEndLength).toBe(15);
		expect(dashes?.dash).toEqual([9, 4]);
	});

	it('reads mid-score print part labels, measure-distance, page-number, and Mensurstrich groups', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list>
		<part-group type="start" number="1"><group-barline>Mensurstrich</group-barline></part-group>
		<score-part id="P1"><part-name>Flute</part-name><part-abbreviation>Fl.</part-abbreviation></score-part>
		<score-part id="P2"><part-name>Oboe</part-name><part-abbreviation>Ob.</part-abbreviation></score-part>
		<part-group type="stop" number="1"/>
	</part-list>
	<part id="P1">
		<measure number="1"><print page-number="1"/><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="2"><print><measure-layout><measure-distance>45</measure-distance></measure-layout></print><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="3"><print new-page="yes" page-number="5"><part-name-display><display-text>Piccolo</display-text></part-name-display><part-abbreviation-display><display-text>Picc.</display-text></part-abbreviation-display></print><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="4"><note><rest measure="yes"/><duration>4</duration></note></measure>
	</part>
	<part id="P2">
		<measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="2"><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="3"><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="4"><note><rest measure="yes"/><duration>4</duration></note></measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const part1 = required(mdoc.score.parts[0], 'part1');
		expect(reader.measureDistanceOf(mdoc.score, 0)).toBe(0);
		expect(reader.measureDistanceOf(mdoc.score, 1)).toBe(45);
		expect(reader.partLabelsAt(part1, 0)).toEqual({
			name: 'Flute',
			abbreviation: 'Fl.',
			nameHere: false,
		});
		expect(reader.partLabelsAt(part1, 2)).toEqual({
			name: 'Piccolo',
			abbreviation: 'Picc.',
			nameHere: true,
		});
		expect(reader.partLabelsAt(part1, 3)).toEqual({
			name: 'Piccolo',
			abbreviation: 'Picc.',
			nameHere: false,
		});
		const docLayout = reader.documentLayoutOf(mdoc.score);
		expect(docLayout.pageNumber(0)).toBe('1');
		expect(docLayout.pageNumber(1)).toBeNull();
		expect(docLayout.pageNumber(2)).toBe('5');
		expect(reader.mensurstrichSpans(mdoc.score)).toEqual([
			{ fromPart: 0, toPart: 1 },
		]);
		expect(reader.barlineBreaks(mdoc.score).has(0)).toBe(true);
	});

	it('preserves explicit newlines and empty lines in xml:space="preserve" display-text labels', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list>
		<part-group type="start" number="1">
			<group-name>Group Name</group-name>
			<group-name-display><display-text xml:space="preserve">Group Name
Override</display-text></group-name-display>
			<group-abbreviation-display><display-text xml:space="preserve">Grp.
Abbr.</display-text></group-abbreviation-display>
			<group-symbol>bracket</group-symbol>
		</part-group>
		<score-part id="P1">
			<part-name>Part name</part-name>
			<part-name-display><display-text xml:space="preserve">Part Name
Override</display-text></part-name-display>
			<part-abbreviation-display><display-text xml:space="preserve">Pt. 1

Abbr.</display-text></part-abbreviation-display>
		</score-part>
		<score-part id="P2">
			<part-name xml:space="preserve">1
2</part-name>
		</score-part>
		<part-group type="stop" number="1"/>
	</part-list>
	<part id="P1">
		<measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="2">
			<print new-system="yes">
				<part-name-display><display-text xml:space="preserve">Print
Override</display-text></part-name-display>
			</print>
			<note><rest measure="yes"/><duration>4</duration></note>
		</measure>
	</part>
	<part id="P2">
		<measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure>
		<measure number="2"><note><rest measure="yes"/><duration>4</duration></note></measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const groups = reader.partGroups(mdoc.score);
		expect(groups[0]?.name).toBe('Group Name\nOverride');
		expect(groups[0]?.abbreviation).toBe('Grp.\nAbbr.');
		const part1 = required(mdoc.score.parts[0], 'part1');
		const part2 = required(mdoc.score.parts[1], 'part2');
		expect(reader.partLabelsAt(part1, 0)).toEqual({
			name: 'Part Name\nOverride',
			abbreviation: 'Pt. 1\n\nAbbr.',
			nameHere: false,
		});
		expect(reader.partLabelsAt(part1, 1)).toEqual({
			name: 'Print\nOverride',
			abbreviation: 'Pt. 1\n\nAbbr.',
			nameHere: true,
		});
		expect(reader.partLabels(part2).name).toBe('1\n2');
	});

	it('reads colors, print-object, text decorations, polychords, multi-metronomes, and non-note editorial marks', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<defaults>
		<word-font font-size="10"/>
	</defaults>
	<credit page="1">
		<credit-type>title</credit-type>
		<credit-words font-family="Georgia" font-size="15" font-style="italic" font-weight="bold" color="#80FF0000" default-x="100" default-y="900">Title</credit-words>
	</credit>
	<part-list>
		<score-part id="P1">
			<part-name font-style="italic" color="#1D4ED8">Solo</part-name>
		</score-part>
	</part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<footnote>m-fn</footnote>
			<direction placement="above">
				<direction-type>
					<metronome color="#15803D" font-size="12">
						<beat-unit>quarter</beat-unit>
						<per-minute>80</per-minute>
						<metronome-arrows/>
					</metronome>
				</direction-type>
			</direction>
			<direction placement="above">
				<direction-type>
					<words overline="2" line-through="1" letter-spacing="0.2" line-height="150" dir="rlo" color="#FF112233">Hi</words>
				</direction-type>
				<direction-type>
					<other-direction print-object="no">skip</other-direction>
				</direction-type>
				<footnote>dir-fn</footnote>
				<level bracket="yes"/>
			</direction>
			<harmony color="#0369A1" font-style="italic">
				<root><root-step>D</root-step></root>
				<kind valign="top" halign="center">major</kind>
				<root><root-step>C</root-step></root>
				<kind>major</kind>
			</harmony>
			<harmony print-object="no">
				<root><root-step>G</root-step></root>
				<kind>major</kind>
			</harmony>
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>2</duration>
				<type>half</type>
				<lyric number="1" print-object="no"><text>Hidden</text></lyric>
				<lyric number="2" color="#7E22CE"><text>Shown</text></lyric>
			</note>
			<direction placement="above">
				<direction-type>
					<metronome>
						<metronome-note><metronome-type>quarter</metronome-type></metronome-note>
						<metronome-relation>≈</metronome-relation>
						<metronome-note><metronome-type>half</metronome-type></metronome-note>
					</metronome>
				</direction-type>
			</direction>
			<note>
				<pitch><step>D</step><octave>5</octave></pitch>
				<duration>2</duration>
				<type>half</type>
			</note>
			<barline location="right">
				<bar-style color="#B91C1C">light-light</bar-style>
				<footnote>bar-fn</footnote>
			</barline>
		</measure>
	</part>
</score-partwise>`);
		const reader = new ScoreReader(new DynamicGlyphs());
		const part = mdoc.score.parts[0];
		const measure = part?.measures[0];
		if (!part || !measure) {
			throw new Error('expected part and measure');
		}
		const words = reader.wordsOf(measure);
		expect(words).toHaveLength(1);
		expect(words[0]?.text).toBe('[Hi]');
		expect(words[0]?.format.overline).toBe(2);
		expect(words[0]?.format.lineThrough).toBe(1);
		expect(words[0]?.format.letterSpacing).toBe(0.2);
		expect(words[0]?.format.lineHeight).toBe(1.5);
		expect(words[0]?.format.dir).toBe('rlo');
		expect(words[0]?.format.color).toBe('#112233');

		const headerStyles = reader.headerStylesOf(mdoc.score);
		expect(headerStyles?.title?.format?.family).toBe('Georgia');
		expect(headerStyles?.title?.format?.color).toBe('#FF000080');
		expect(headerStyles?.title?.defaultX).toBe(100);
		expect(headerStyles?.title?.defaultY).toBe(900);

		const labelFmt = reader.partLabelFormat(part, 'name');
		expect(labelFmt?.italic).toBe(true);
		expect(labelFmt?.color).toBe('#1D4ED8');

		const harmonies = reader.harmoniesOf(measure);
		expect(harmonies).toHaveLength(1);
		expect(harmonies[0]?.color).toBe('#0369A1');
		expect(harmonies[0]?.format.italic).toBe(true);
		expect(harmonies[0]?.symbol.polychord).toHaveLength(2);
		expect(harmonies[0]?.symbol.text).toBe('D/C');

		const tempos = reader.temposOf(measure);
		expect(tempos).toHaveLength(2);
		expect(tempos[0]?.modulations[0]?.arrows).toBe(true);
		expect(tempos[0]?.format?.color).toBe('#15803D');
		expect(tempos[1]?.modulations[0]?.relation).toBe('≈');

		const firstLead = measure.chords[0]?.lead;
		if (!firstLead) {
			throw new Error('expected lead note');
		}
		const lyrics = reader.lyricsOf(firstLead);
		expect(lyrics).toHaveLength(1);
		expect(lyrics[0]?.verse).toBe('2');

		const editorials = reader.editorialMarksOf(measure);
		expect(editorials.map((e) => e.text)).toEqual(['m-fn', 'dir-fn', 'bar-fn']);
	});

	it('keeps symbolless part-groups that carry a group-name or group-abbreviation without shifting outer brackets', async () => {
		const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list>
		<part-group number="1" type="start">
			<group-symbol>bracket</group-symbol>
			<group-barline>yes</group-barline>
		</part-group>
		<score-part id="P1"><part-name>Piccolo</part-name></score-part>
		<part-group number="2" type="start">
			<group-name>Flute</group-name>
			<group-abbreviation>Fl.</group-abbreviation>
		</part-group>
		<score-part id="P2"><part-name>1, 2</part-name></score-part>
		<part-group number="2" type="stop"/>
		<part-group number="3" type="start">
			<group-barline>yes</group-barline>
		</part-group>
		<score-part id="P3"><part-name>Oboe</part-name></score-part>
		<part-group number="3" type="stop"/>
		<part-group number="1" type="stop"/>
	</part-list>
	<part id="P1"><measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure></part>
	<part id="P2"><measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure></part>
	<part id="P3"><measure number="1"><note><rest measure="yes"/><duration>4</duration></note></measure></part>
</score-partwise>`);
		const groups = reader.partGroups(mdoc.score);
		expect(groups).toEqual([
			{
				fromPart: 0,
				toPart: 2,
				symbol: 'bracket',
				depth: 0,
				name: null,
				abbreviation: null,
				nameSpans: null,
				abbreviationSpans: null,
			},
			{
				fromPart: 1,
				toPart: 1,
				symbol: null,
				depth: 1,
				name: 'Flute',
				abbreviation: 'Fl.',
				nameSpans: [{ text: 'Flute', format: null }],
				abbreviationSpans: [{ text: 'Fl.', format: null }],
			},
		]);
		const [outer] = groups;
		expect(outer && partGroupInnerDepth(outer, groups)).toBe(0);
	});

	it('identifies traditional keys by fifths so modal keys sharing fifths match', () => {
		const mockKey = (
			fifths: number | null,
			mode: string | null,
			rootNote: string | null,
		) =>
			({
				fifths,
				mode,
				rootNote,
				alterations: [],
			}) as unknown as Parameters<ScoreReader['keyIdentity']>[0];

		const dorianTwoSharps = mockKey(2, 'dorian', 'E');
		const phrygianTwoSharps = mockKey(2, 'phrygian', 'F#');
		const majorTwoSharps = mockKey(2, 'major', 'D');
		const dorianThreeSharps = mockKey(3, 'dorian', 'B');

		expect(reader.keyIdentity(dorianTwoSharps)).toBe('D');
		expect(reader.keyIdentity(phrygianTwoSharps)).toBe(
			reader.keyIdentity(dorianTwoSharps),
		);
		expect(reader.keyIdentity(majorTwoSharps)).toBe(
			reader.keyIdentity(dorianTwoSharps),
		);
		expect(reader.keyIdentity(dorianThreeSharps)).not.toBe(
			reader.keyIdentity(dorianTwoSharps),
		);
		expect(reader.keyIdentity(mockKey(7, 'dorian', 'D#'))).toBe('C#');
		expect(reader.keyIdentity(mockKey(-8, null, null))).toBe('flats_8');
		expect(reader.keyIdentity(mockKey(15, null, null))).toBeNull();
	});

	it('reads 8-digit colors as alpha-last (#RRGGBBAA) when <software> starts with MuseScore', async () => {
		const mdoc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<identification><encoding><software>MuseScore Studio 4.7.4</software></encoding></identification>
	<part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<note color="#FF000080"><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
			<note color="#00AA00FF"><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
			<note color="#112233"><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
		</measure>
	</part>
</score-partwise>`);
		const notes = mdoc.score.parts[0]?.measures[0]?.notes ?? [];
		expect(notes.map((n) => colorOf(n))).toEqual([
			'#FF000080',
			'#00AA00',
			'#112233',
		]);
	});

	it('reads 8-digit colors as alpha-first (#AARRGGBB) for non-MuseScore software', async () => {
		const mdoc =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<identification><encoding><software>Finale v27.0 for Mac</software></encoding></identification>
	<part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
			<note color="#FF000080"><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
			<note color="#80FF0000"><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
			<note color="#112233"><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
		</measure>
	</part>
</score-partwise>`);
		const notes = mdoc.score.parts[0]?.measures[0]?.notes ?? [];
		expect(notes.map((n) => colorOf(n))).toEqual([
			'#000080',
			'#FF000080',
			'#112233',
		]);
	});
});

/* The DocumentLayout of a one-part score: `defaults` is its <defaults>, and each entry of
 * `prints` the <print> (or nothing) leading one measure. */
async function documentLayoutOf(defaults: string, prints: string[]) {
	const measures = prints
		.map(
			(print, i) => `<measure number="${i + 1}">${print}
				<note><rest measure="yes"/><duration>4</duration></note></measure>`,
		)
		.join('');
	const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	${defaults}
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">${measures}</part>
</score-partwise>`);
	return new ScoreReader(new DynamicGlyphs()).documentLayoutOf(mdoc.score);
}

/* A one-part score whose measures carry exactly the given <barline>s (and a note, so the
 * measure is well-formed). Each entry is the raw inner XML of that measure's barlines. */
function scoreOf(...barlines: string[]): string {
	const measures = barlines
		.map(
			(b, i) => `<measure number="${i + 1}">
			${b}
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
		</measure>`,
		)
		.join('');
	return `<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">${measures}</part>
</score-partwise>`;
}

function required<T>(value: T | undefined, what: string): T {
	if (value === undefined) {
		throw new Error(`missing ${what}`);
	}
	return value;
}

/* A one-part 4/4 measure of quarter notes, prefixed with the directions under test: what the
 * tempo, swing and modulation readers are asked about. */
async function measureOf(prefix: string, suffix = '') {
	const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1"><measure number="1">
		<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
		${prefix}
		${'<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>'.repeat(4)}
		${suffix}
	</measure></part>
</score-partwise>`);
	const [measure] = mdoc.score.parts[0]?.measures ?? [];
	if (!measure) {
		throw new Error('fixture parsed no measures');
	}
	return measure;
}

/* The header of a one-part score: `work` holds its <work> and <identification>, and `credits`
 * its <defaults> and <credit>s, in the schema order ahead of the part-list. */
async function headerOf(credits: string, work = '') {
	const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	${work}
	${credits}
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1"><measure number="1"/></part>
</score-partwise>`);
	return new ScoreReader(new DynamicGlyphs()).headerOf(mdoc.score);
}

async function repeatsOf(xml: string) {
	const mdoc = await new DefaultScoreParser().parse(xml);
	return new ScoreReader(new DynamicGlyphs()).measureRepeats(
		mdoc.score.parts[0]?.measures ?? [],
	);
}

const FORWARD =
	'<barline location="left"><repeat direction="forward"/></barline>';
const BACKWARD =
	'<barline location="right"><repeat direction="backward"/></barline>';
const start = (n: string) =>
	`<barline location="left"><ending number="${n}" type="start"/></barline>`;
const stop = (n: string, type: string) =>
	`<barline location="right"><ending number="${n}" type="${type}"/></barline>`;

const QUARTER =
	'<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>';
const HALF =
	'<note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>';
const STYLE = (inner: string) =>
	`<attributes><measure-style>${inner}</measure-style></attributes>`;

/* One-part measures, each its own `<measure-style>` markup placed among quarter notes: the
 * prefix's notes first, then whatever of the bar they leave filled with quarters. */
async function styledMeasures(
	prefixes: string[],
	time = '<beats>4</beats><beat-type>4</beat-type>',
	fill?: string,
) {
	const body = prefixes
		.map((prefix, i) => {
			const attrs =
				i === 0
					? `<attributes><divisions>${fill ? 2 : 1}</divisions><time>${time}</time></attributes>`
					: '';
			const written = (prefix.match(/<note>/g) ?? []).length;
			const notes = fill ?? QUARTER.repeat(4 - written);
			return `<measure number="${i + 1}">${attrs}${prefix}${notes}</measure>`;
		})
		.join('');
	const mdoc = await new DefaultScoreParser().parse(`<?xml version="1.0"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
	<part id="P1">${body}</part>
</score-partwise>`);
	return mdoc.score.parts[0]?.measures ?? [];
}
