import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { WORDS_NOTE_CLEARANCE } from './constants';
import { renderedScore } from './render-harness';

describe('metronome marks over chord diagrams', () => {
	it('stacks metronome marks above chord diagrams regardless of document order or leading tempo word', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				${note(16, 'half')}${note(16, 'half')}
			</measure>
			<measure number="2">
				${metronome(65)}
				${diagramHarmony('C')}
				${note(16, 'half')}${note(16, 'half')}
			</measure>
			<measure number="3">
				${diagramHarmony('C')}
				${metronome(65)}
				${note(16, 'half')}${note(16, 'half')}
			</measure>
			<measure number="4">
				<direction placement="above">
					<direction-type><words>Slow</words></direction-type>
					<direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>65</per-minute></metronome></direction-type>
				</direction>
				${diagramHarmony('C')}
				${note(16, 'half')}${note(16, 'half')}
			</measure>
		`);
		const { tempos, diagrams } = await render(xml);
		expect(tempos).toHaveLength(3);
		expect(diagrams).toHaveLength(3);
		expect(
			tempos.map((tempo, i) => tempo.bottom <= must(diagrams[i]).y),
		).toEqual([true, true, true]);
	});

	it('keeps a system-start metronome clear of a beat-1 chord diagram with and without a time signature', async () => {
		const withTime = score(`
			<measure number="1">
				${HEADER}
				${metronome(65)}
				${diagramHarmony('C')}
				${note(16, 'half')}${note(16, 'half')}
			</measure>
		`);
		const withoutTime = score(`
			<measure number="1">
				${HEADER_NO_TIME}
				${metronome(65)}
				${diagramHarmony('C')}
				${note(16, 'half')}${note(16, 'half')}
			</measure>
		`);
		const renderedWithTime = await render(withTime, 600);
		expect(renderedWithTime.tempos).toHaveLength(1);
		expect(renderedWithTime.diagrams).toHaveLength(1);
		expect(
			must(renderedWithTime.tempos[0]).intersects(
				must(renderedWithTime.diagrams[0]),
			),
		).toBe(false);

		const renderedWithoutTime = await render(withoutTime, 600);
		expect(renderedWithoutTime.tempos).toHaveLength(1);
		expect(renderedWithoutTime.diagrams).toHaveLength(1);
		expect(must(renderedWithoutTime.tempos[0]).bottom).toBeLessThanOrEqual(
			must(renderedWithoutTime.diagrams[0]).y,
		);
	});

	it('stacks a metronome above a chord diagram on a TAB-only staff', async () => {
		const xml = score(`
			<measure number="1">
				<attributes>
					<divisions>8</divisions>
					<key><fifths>0</fifths></key>
					<time><beats>4</beats><beat-type>4</beat-type></time>
					<clef><sign>TAB</sign><line>5</line></clef>
					<staff-details>
						<staff-lines>6</staff-lines>
						<staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
						<staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
						<staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
						<staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
						<staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
						<staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
					</staff-details>
				</attributes>
				${metronome(90)}
				${diagramHarmony('C')}
				${tabNote(16, 'half', 5, 3)}
				${tabNote(16, 'half', 4, 2)}
			</measure>
		`);
		const { tempos, diagrams } = await render(xml, 600);
		expect(tempos).toHaveLength(1);
		expect(diagrams).toHaveLength(1);
		expect(must(tempos[0]).bottom).toBeLessThanOrEqual(must(diagrams[0]).y);
	});

	it('does not move rehearsal marks or chord symbols when a chord diagram sits beside them', async () => {
		const withDiagram = score(`
			<measure number="1">
				${HEADER}
				<direction placement="above"><direction-type><rehearsal>A</rehearsal></direction-type></direction>
				${diagramHarmony('C')}
				${note(16, 'half')}
				${plainHarmony('G')}
				${note(16, 'half')}
			</measure>
		`);
		const withoutDiagram = score(`
			<measure number="1">
				${HEADER}
				<direction placement="above"><direction-type><rehearsal>A</rehearsal></direction-type></direction>
				${note(16, 'half')}
				${plainHarmony('G')}
				${note(16, 'half')}
			</measure>
		`);
		const a = await render(withDiagram, 600);
		const b = await render(withoutDiagram, 600);
		expect(a.rehearsals).toHaveLength(1);
		expect(b.rehearsals).toHaveLength(1);
		expect(a.chords).toHaveLength(1);
		expect(b.chords).toHaveLength(1);
		const aStaveTop = must(a.measures[0]?.getStaves()[0]).getRect().y;
		const bStaveTop = must(b.measures[0]?.getStaves()[0]).getRect().y;
		expect(aStaveTop - must(a.rehearsals[0]).bottom).toBeCloseTo(
			bStaveTop - must(b.rehearsals[0]).bottom,
			1,
		);
		expect(aStaveTop - must(a.chords[0]).bottom).toBeCloseTo(
			bStaveTop - must(b.chords[0]).bottom,
			1,
		);
	});
});

describe('words clear of fermatas', () => {
	it('drops below-staff words past an inverted lower-voice fermata', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				<direction placement="below"><direction-type><words>words</words></direction-type></direction>
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				<backup><duration>32</duration></backup>
				${voicedNote('G', 4, 16, 'half', 2, 'down', '<notations><fermata type="inverted"/></notations>')}
				${voicedNote('E', 4, 16, 'half', 2, 'down')}
			</measure>
			<measure number="2">
				<direction placement="below"><direction-type><dynamics><p/></dynamics></direction-type></direction>
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				<backup><duration>32</duration></backup>
				${voicedNote('G', 4, 16, 'half', 2, 'down', '<notations><fermata type="inverted"/></notations>')}
				${voicedNote('E', 4, 16, 'half', 2, 'down')}
			</measure>
		`);
		const { texts, fermatas, dynamics } = await render(xml, 700);
		expect(texts).toHaveLength(1);
		expect(fermatas).toHaveLength(2);
		expect(dynamics).toHaveLength(1);
		const wordsRect = must(texts[0]);
		const fermata1 = must(fermatas[0]);
		const fermata2 = must(fermatas[1]);
		const dynRect = must(dynamics[0]);
		expect(wordsRect.y - fermata1.bottom).toBeGreaterThanOrEqual(
			WORDS_NOTE_CLEARANCE,
		);
		expect(dynRect.y - fermata2.bottom).toBeGreaterThanOrEqual(
			WORDS_NOTE_CLEARANCE,
		);
	});

	it('lifts above-staff words past an upright fermata', async () => {
		const xml = score(`
			<measure number="1">
				${HEADER}
				<direction placement="above"><direction-type><words>words</words></direction-type></direction>
				${voicedNote('C', 5, 16, 'half', 1, 'up', '<notations><fermata type="upright"/></notations>')}
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
			</measure>
		`);
		const { texts, fermatas } = await render(xml, 600);
		expect(texts).toHaveLength(1);
		expect(fermatas).toHaveLength(1);
		expect(must(texts[0]).bottom).toBeLessThanOrEqual(must(fermatas[0]).y);
	});

	it('does not drop below-staff words when no fermata is present', async () => {
		const withFermata = score(`
			<measure number="1">
				${HEADER}
				<direction placement="below"><direction-type><words>words</words></direction-type></direction>
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				<backup><duration>32</duration></backup>
				${voicedNote('G', 4, 16, 'half', 2, 'down', '<notations><fermata type="inverted"/></notations>')}
				${voicedNote('E', 4, 16, 'half', 2, 'down')}
			</measure>
		`);
		const withoutFermata = score(`
			<measure number="1">
				${HEADER}
				<direction placement="below"><direction-type><words>words</words></direction-type></direction>
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				${voicedNote('C', 5, 16, 'half', 1, 'up')}
				<backup><duration>32</duration></backup>
				${voicedNote('G', 4, 16, 'half', 2, 'down')}
				${voicedNote('E', 4, 16, 'half', 2, 'down')}
			</measure>
		`);
		const a = await render(withFermata, 600);
		const b = await render(withoutFermata, 600);
		const aStaveBottom = must(a.measures[0]?.getStaves()[0]).getRect().bottom;
		const bStaveBottom = must(b.measures[0]?.getStaves()[0]).getRect().bottom;
		expect(must(a.texts[0]).y - aStaveBottom).toBeGreaterThan(
			must(b.texts[0]).y - bStaveBottom + 5,
		);
	});
});

const HEADER = `<attributes>
	<divisions>8</divisions>
	<key><fifths>0</fifths></key>
	<time><beats>4</beats><beat-type>4</beat-type></time>
	<clef number="1"><sign>G</sign><line>2</line></clef>
</attributes>`;

const HEADER_NO_TIME = `<attributes>
	<divisions>8</divisions>
	<key><fifths>0</fifths></key>
	<clef number="1"><sign>G</sign><line>2</line></clef>
</attributes>`;

function metronome(bpm: number): string {
	return `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type></direction>`;
}

function diagramHarmony(root: string): string {
	return `<harmony><root><root-step>${root}</root-step></root><kind>major</kind><frame><frame-strings>6</frame-strings><frame-frets>5</frame-frets><frame-note><string>5</string><fret>3</fret></frame-note><frame-note><string>4</string><fret>2</fret></frame-note><frame-note><string>2</string><fret>1</fret></frame-note></frame></harmony>`;
}

function plainHarmony(root: string): string {
	return `<harmony><root><root-step>${root}</root-step></root><kind>major</kind></harmony>`;
}

function note(duration: number, type: string): string {
	return `<note><pitch><step>C</step><octave>5</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type><staff>1</staff></note>`;
}

function tabNote(
	duration: number,
	type: string,
	string: number,
	fret: number,
): string {
	return `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type><notations><technical><string>${string}</string><fret>${fret}</fret></technical></notations></note>`;
}

function voicedNote(
	step: string,
	octave: number,
	duration: number,
	type: string,
	voice: number,
	stem: 'up' | 'down',
	extra = '',
): string {
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><stem>${stem}</stem><staff>1</staff>${extra}</note>`;
}

function score(measures: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list>
	<part id="P1">${measures}</part>
</score-partwise>`;
}

function must<T>(value: T | undefined, label = 'value'): T {
	if (value === undefined) {
		throw new Error(`expected ${label}`);
	}
	return value;
}

async function render(xml: string, width = 960) {
	const mdoc = new MDOMParser().parseFromString(xml);
	const { score: rendered } = await renderedScore(mdoc, { width });
	const elements = rendered.getElements();
	const markings = elements.markings();
	const byKind = (kind: string) =>
		markings
			.filter((m) => m.getKind() === kind)
			.map((m) => m.rect)
			.sort((a, b) => a.x - b.x);
	return {
		measures: elements.measures(),
		tempos: byKind('tempo'),
		texts: byKind('text'),
		dynamics: byKind('dynamic'),
		fermatas: byKind('fermata'),
		rehearsals: byKind('rehearsal'),
		chords: byKind('chord'),
		diagrams: elements
			.chordDiagrams()
			.map((d) => d.rect)
			.sort((a, b) => a.x - b.x),
	};
}
