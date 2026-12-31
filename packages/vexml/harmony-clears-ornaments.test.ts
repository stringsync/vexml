import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('above-stave marks clear ornaments', () => {
	it('lifts chord symbols above mordents on low and high pitches', async () => {
		await expectLiftedAboveOrnament('chord', '<mordent/>', 'D', 4);
		await expectLiftedAboveOrnament('chord', '<mordent/>', 'B', 4);
		await expectLiftedAboveOrnament('chord', '<mordent/>', 'G', 5);
		await expectLiftedAboveOrnament('chord', '<mordent/>', 'C', 6);
	});

	it('lifts chord symbols above inverted mordents on low and high pitches', async () => {
		await expectLiftedAboveOrnament('chord', '<inverted-mordent/>', 'D', 4);
		await expectLiftedAboveOrnament('chord', '<inverted-mordent/>', 'B', 4);
		await expectLiftedAboveOrnament('chord', '<inverted-mordent/>', 'G', 5);
		await expectLiftedAboveOrnament('chord', '<inverted-mordent/>', 'C', 6);
	});

	it('lifts chord symbols above trills on low and high pitches', async () => {
		await expectLiftedAboveOrnament('chord', '<trill-mark/>', 'D', 4);
		await expectLiftedAboveOrnament('chord', '<trill-mark/>', 'B', 4);
		await expectLiftedAboveOrnament('chord', '<trill-mark/>', 'G', 5);
		await expectLiftedAboveOrnament('chord', '<trill-mark/>', 'C', 6);
	});

	it('lifts chord symbols above turns on low and high pitches', async () => {
		await expectLiftedAboveOrnament('chord', '<turn/>', 'D', 4);
		await expectLiftedAboveOrnament('chord', '<turn/>', 'B', 4);
		await expectLiftedAboveOrnament('chord', '<turn/>', 'G', 5);
		await expectLiftedAboveOrnament('chord', '<turn/>', 'C', 6);
	});

	it('lifts above-stave words above mordents, trills, and turns', async () => {
		await expectLiftedAboveOrnament('text', '<mordent/>', 'B', 4);
		await expectLiftedAboveOrnament('text', '<inverted-mordent/>', 'G', 5);
		await expectLiftedAboveOrnament('text', '<trill-mark/>', 'D', 4);
		await expectLiftedAboveOrnament('text', '<turn/>', 'C', 6);
	});

	it('keeps the harmony baseline unchanged on notes without ornaments', async () => {
		const plain = await measureFirstMarking(
			'chord',
			harmony() + note('B', 4) + note('A', 4) + note('B', 4) + note('A', 4),
		);

		expect(plain.offsetFromStaveTop).toBe(-23);
	});
});

async function expectLiftedAboveOrnament(
	kind: 'chord' | 'text',
	ornamentXml: string,
	step: string,
	octave: number,
) {
	const mark = kind === 'chord' ? harmony() : words('dolce');
	const plain = await measureFirstMarking(kind, mark + note(step, octave));
	const withOrnament = await measureFirstMarking(
		kind,
		mark + note(step, octave, ornamentXml),
	);

	expect(withOrnament.offsetFromStaveTop).toBeLessThan(
		plain.offsetFromStaveTop - 4,
	);
}

function harmony(): string {
	return '<harmony><root><root-step>E</root-step></root><kind text="">major</kind></harmony>';
}

function words(text: string): string {
	return `<direction placement="above"><direction-type><words>${text}</words></direction-type></direction>`;
}

function note(step: string, octave: number, ornamentXml = ''): string {
	const notations = ornamentXml
		? `<notations><ornaments>${ornamentXml}</ornaments></notations>`
		: '';
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff>${notations}</note>`;
}

function score(measureBody: string): string {
	return `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>${measureBody}</measure></part></score-partwise>`;
}

async function measureFirstMarking(kind: 'chord' | 'text', body: string) {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(score(body)),
		{ stretchSingleSystem: false },
	);
	const elements = rendered.getElements();
	const staveTop = elements.measures()[0]?.getStaves()[0]?.getRect().y ?? 0;
	const marking = elements.markings().find((m) => m.getKind() === kind);
	if (!marking) {
		throw new Error(`Expected a ${kind} marking`);
	}
	return {
		rect: marking.rect,
		staveTop,
		offsetFromStaveTop: marking.rect.bottom - staveTop,
	};
}
