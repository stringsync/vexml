import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('two-voice fingerings', () => {
	it('places upper-voice fingerings above and lower-voice fingerings below on a two-voice bass staff while keeping the right hand unchanged', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(BASS_VOICES_XML),
		);

		const bar1 = score.getElements().measures()[0];
		const bassStave = bar1?.getStaves()[1];
		const bassTop = bassStave?.getLineYs()[0];
		const bassBottom = bassStave?.getLineYs()[4];
		if (bassTop === undefined || bassBottom === undefined) {
			throw new Error('Missing bar 1 bass stave');
		}

		const bar1Fingerings = fingeringsInMeasure(score, 0);
		expect(bar1Fingerings).toHaveLength(4);
		const byText = fingeringsByText(bar1Fingerings);
		const f1 = byText.get('1');
		const f2 = byText.get('2');
		const f5 = byText.get('5');
		const f4 = byText.get('4');
		if (!f1 || !f2 || !f5 || !f4) {
			throw new Error('Missing bar 1 bass fingerings');
		}

		expect(f1.bottom).toBeLessThan(bassTop);
		expect(f2.bottom).toBeLessThan(bassTop);
		expect(f5.y).toBeGreaterThan(bassBottom);
		expect(f4.y).toBeGreaterThan(bassBottom);
		expect(overlaps(f1, f5)).toBe(false);
		expect(overlaps(f2, f4)).toBe(false);

		const bar1Notes = soundingNotesInMeasure(score, 0);
		expect(collidingNoteBoxes([f1, f2, f5, f4], bar1Notes)).toEqual([]);

		const bar2 = score.getElements().measures()[1];
		const trebleStave = bar2?.getStaves()[0];
		const trebleTop = trebleStave?.getLineYs()[0];
		const trebleBottom = trebleStave?.getLineYs()[4];
		if (trebleTop === undefined || trebleBottom === undefined) {
			throw new Error('Missing bar 2 treble stave');
		}
		const bar2ByText = fingeringsByText(fingeringsInMeasure(score, 1));
		expect(bar2ByText.get('4')?.bottom).toBeLessThan(trebleTop);
		expect(bar2ByText.get('3')?.bottom).toBeLessThan(trebleTop);
		expect(bar2ByText.get('1')?.y).toBeGreaterThan(trebleBottom);
		expect(bar2ByText.get('2')?.y).toBeGreaterThan(trebleBottom);
	});

	it('moves an explicit placement="below" upper-voice fingering outward past the lower voice notehead, stem, and fingering', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(BELOW_TWO_VOICES_XML),
		);

		const bar1ByText = fingeringsByText(fingeringsInMeasure(score, 0));
		const b1f1 = bar1ByText.get('1');
		const b1f0 = bar1ByText.get('0');
		if (!b1f1 || !b1f0) {
			throw new Error('Missing bar 1 fingerings');
		}
		expect(overlaps(b1f1, b1f0)).toBe(false);
		expect(b1f1.y).toBeGreaterThanOrEqual(b1f0.bottom - 0.5);
		expect(
			collidingNoteBoxes([b1f1, b1f0], soundingNotesInMeasure(score, 0)),
		).toEqual([]);

		const bar2ByText = fingeringsByText(fingeringsInMeasure(score, 1));
		const b2f1 = bar2ByText.get('1');
		const b2f2 = bar2ByText.get('2');
		const b2f3 = bar2ByText.get('3');
		const b2f4 = bar2ByText.get('4');
		if (!b2f1 || !b2f2 || !b2f3 || !b2f4) {
			throw new Error('Missing bar 2 fingerings');
		}
		expect(overlaps(b2f1, b2f3)).toBe(false);
		expect(overlaps(b2f2, b2f4)).toBe(false);
		expect(b2f1.y).toBeGreaterThanOrEqual(b2f3.bottom - 0.5);
		expect(b2f2.y).toBeGreaterThanOrEqual(b2f4.bottom - 0.5);
		expect(
			collidingNoteBoxes(
				[b2f1, b2f2, b2f3, b2f4],
				soundingNotesInMeasure(score, 1),
			),
		).toEqual([]);

		const bar3Bottom =
			score.getElements().measures()[2]?.getStaves()[0]?.getLineYs()[4] ?? 0;
		const bar3Fingerings = fingeringsInMeasure(score, 2);
		expect(bar3Fingerings.map((f) => f.rect.y > bar3Bottom)).toEqual([
			true,
			true,
		]);
	});

	it('keeps chord fingerings in pitch order on both sides in two-voice bass writing', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(BASS_CHORD_VOICES_XML),
		);
		const byText = fingeringsByText(fingeringsInMeasure(score, 0));
		const upperTop = byText.get('1');
		const upperBottom = byText.get('2');
		const lowerTop = byText.get('4');
		const lowerBottom = byText.get('5');
		if (!upperTop || !upperBottom || !lowerTop || !lowerBottom) {
			throw new Error('Missing chord fingerings');
		}
		const bassStave = score.getElements().measures()[0]?.getStaves()[1];
		const bassTop = bassStave?.getLineYs()[0] ?? 0;
		const bassBottom = bassStave?.getLineYs()[4] ?? 0;
		expect(upperTop.bottom).toBeLessThan(upperBottom.y);
		expect(upperBottom.bottom).toBeLessThan(bassTop);
		expect(lowerTop.y).toBeGreaterThan(bassBottom);
		expect(lowerTop.bottom).toBeLessThan(lowerBottom.y);
	});

	it('stacks two-voice <pluck> letters on the same side without overlap', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(TWO_VOICE_PLUCK_XML),
		);
		const byText = fingeringsByText(fingeringsInMeasure(score, 0));
		const iMark = byText.get('i');
		const pMark = byText.get('p');
		if (!iMark || !pMark) {
			throw new Error('Missing pluck marks');
		}
		expect(overlaps(iMark, pMark)).toBe(false);
		expect(
			collidingNoteBoxes([iMark, pMark], soundingNotesInMeasure(score, 0)),
		).toEqual([]);
	});

	it('keeps a single-voice bass staff fingering below the staff', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(SINGLE_VOICE_BASS_XML),
		);
		const bassBottom =
			score.getElements().measures()[0]?.getStaves()[1]?.getLineYs()[4] ?? 0;
		const fingerings = fingeringsInMeasure(score, 0);
		expect(fingerings.map((f) => f.rect.y > bassBottom)).toEqual([true, true]);
	});

	it('moves an explicit placement="above" lower-voice fingering outward past the upper voice note, stem, and fingering', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(ABOVE_TWO_VOICES_XML),
		);
		const byText = fingeringsByText(fingeringsInMeasure(score, 0));
		const upper = byText.get('4');
		const lower = byText.get('1');
		if (!upper || !lower) {
			throw new Error('Missing above-side fingerings');
		}
		expect(overlaps(upper, lower)).toBe(false);
		expect(lower.bottom).toBeLessThanOrEqual(upper.y + 0.5);
		expect(
			collidingNoteBoxes([upper, lower], soundingNotesInMeasure(score, 0)),
		).toEqual([]);
	});
});

interface Box {
	x: number;
	y: number;
	right: number;
	bottom: number;
}

type RenderedScore = Awaited<ReturnType<typeof renderedScore>>['score'];

function overlaps(a: Box, b: Box): boolean {
	return a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;
}

function fingeringsInMeasure(score: RenderedScore, measureIndex: number) {
	return score
		.getElements()
		.markings()
		.filter(
			(m) =>
				m.getKind() === 'fingering' &&
				m.getMeasure().getIndex() === measureIndex,
		);
}

function fingeringsByText(
	markings: ReturnType<typeof fingeringsInMeasure>,
): Map<string, Box> {
	return new Map(
		markings.map((m) => [m.getSources()[0]?.text?.trim() ?? '', m.rect]),
	);
}

function soundingNotesInMeasure(score: RenderedScore, measureIndex: number) {
	return score
		.getElements()
		.notes()
		.filter((n) => n.getMeasure().getIndex() === measureIndex && !n.isRest());
}

function collidingNoteBoxes(
	marks: readonly Box[],
	notes: ReturnType<typeof soundingNotesInMeasure>,
): Array<{ mark: Box; note: Box }> {
	const hits: Array<{ mark: Box; note: Box }> = [];
	for (const mark of marks) {
		for (const note of notes) {
			if (overlaps(mark, note.rect)) {
				hits.push({ mark, note: note.rect });
			}
		}
	}
	return hits;
}

const BASS_VOICES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><note><rest/><duration>32</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
<backup><duration>32</duration></backup><note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>5</voice><type>half</type><stem>up</stem><staff>2</staff><notations><technical><fingering>1</fingering></technical></notations></note>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>5</voice><type>half</type><stem>up</stem><staff>2</staff><notations><technical><fingering>2</fingering></technical></notations></note>
<backup><duration>32</duration></backup><note><pitch><step>G</step><octave>3</octave></pitch><duration>16</duration><voice>6</voice><type>half</type><stem>down</stem><staff>2</staff><notations><technical><fingering>5</fingering></technical></notations></note>
<note><pitch><step>E</step><octave>3</octave></pitch><duration>16</duration><voice>6</voice><type>half</type><stem>down</stem><staff>2</staff><notations><technical><fingering>4</fingering></technical></notations></note>
</measure><measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><notations><technical><fingering>4</fingering></technical></notations></note>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><notations><technical><fingering>3</fingering></technical></notations></note>
<backup><duration>32</duration></backup><note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering>1</fingering></technical></notations></note>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering>2</fingering></technical></notations></note>
<backup><duration>32</duration></backup><note><rest/><duration>32</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
</measure></part></score-partwise>`;

const BELOW_TWO_VOICES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering placement="below">1</fingering></technical></notations></note>
<note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering placement="below">2</fingering></technical></notations></note>
<backup><duration>32</duration></backup><note><pitch><step>E</step><octave>3</octave></pitch><duration>32</duration><voice>2</voice><type>whole</type><staff>1</staff><notations><technical><fingering>0</fingering></technical></notations></note>
</measure><measure number="2"><note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><notations><technical><fingering placement="below">1</fingering></technical></notations></note>
<note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><notations><technical><fingering placement="below">2</fingering></technical></notations></note>
<backup><duration>32</duration></backup><note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering>3</fingering></technical></notations></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering>4</fingering></technical></notations></note>
</measure><measure number="3"><note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering placement="below">1</fingering></technical></notations></note>
<note><pitch><step>F</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering placement="below">2</fingering></technical></notations></note>
</measure></part></score-partwise>`;

const BASS_CHORD_VOICES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><note><rest/><duration>32</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
<backup><duration>32</duration></backup><note><pitch><step>B</step><octave>3</octave></pitch><duration>32</duration><voice>5</voice><type>whole</type><stem>up</stem><staff>2</staff><notations><technical><fingering>2</fingering></technical></notations></note>
<note><chord/><pitch><step>D</step><octave>4</octave></pitch><duration>32</duration><voice>5</voice><type>whole</type><stem>up</stem><staff>2</staff><notations><technical><fingering>1</fingering></technical></notations></note>
<backup><duration>32</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>32</duration><voice>6</voice><type>whole</type><stem>down</stem><staff>2</staff><notations><technical><fingering>5</fingering></technical></notations></note>
<note><chord/><pitch><step>E</step><octave>3</octave></pitch><duration>32</duration><voice>6</voice><type>whole</type><stem>down</stem><staff>2</staff><notations><technical><fingering>4</fingering></technical></notations></note>
</measure></part></score-partwise>`;

const TWO_VOICE_PLUCK_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Classical Guitar</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><notations><technical><pluck>i</pluck></technical></notations></note>
<backup><duration>16</duration></backup><note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><notations><technical><pluck>p</pluck></technical></notations></note>
</measure></part></score-partwise>`;

const SINGLE_VOICE_BASS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><note><rest/><duration>32</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
<backup><duration>32</duration></backup><note><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>5</voice><type>half</type><stem>up</stem><staff>2</staff><notations><technical><fingering>1</fingering></technical></notations></note>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>5</voice><type>half</type><stem>up</stem><staff>2</staff><notations><technical><fingering>2</fingering></technical></notations></note>
</measure></part></score-partwise>`;

const ABOVE_TWO_VOICES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>8</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>6</octave></pitch><duration>16</duration><voice>1</voice><type>half</type><stem>up</stem><staff>1</staff><notations><technical><fingering>4</fingering></technical></notations></note>
<backup><duration>16</duration></backup><note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice><type>half</type><stem>down</stem><staff>1</staff><notations><technical><fingering placement="above">1</fingering></technical></notations></note>
</measure></part></score-partwise>`;
