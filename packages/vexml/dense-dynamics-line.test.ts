import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('neighbouring dynamics horizontal alignment', () => {
	it('keeps sfz on four quarters and mixed marks on one horizontal line in R6_dense', async () => {
		const { score } = await renderedScore(
			new MDOMParser().parseFromString(r6DenseXml()),
		);
		const byBar = (idx: number) =>
			score
				.getElements()
				.markings()
				.filter(
					(m) => m.getMeasure().getIndex() === idx && m.getKind() === 'dynamic',
				)
				.map((m) => m.rect)
				.sort((a, b) => a.x - b.x);

		expectOneHorizontalLine(byBar(0), 4);
		expectOneHorizontalLine(byBar(1), 8);
		expectOneHorizontalLine(byBar(2), 4);
		expectOneHorizontalLine(byBar(3), 8);
		expectOneHorizontalLine(byBar(4), 4);
	});

	it('keeps above-stave dense dynamics on one horizontal line too', async () => {
		const xml = scoreXml([
			fourQuarters(['sfz', 'sfz', 'sfz', 'sfz'], 'above'),
			eightEighths(['f', 'p', 'f', 'p', 'f', 'p', 'f', 'p'], 'above'),
			fourQuarters(['sfz', 'sfz', 'sfz', 'sfz'], 'above'),
			eightEighths(['f', 'p', 'f', 'p', 'f', 'p', 'f', 'p'], 'above'),
			fourQuarters(['mf', 'fp', 'sffz', 'mp'], 'above'),
		]);
		const bar3 = await measureDynamics(xml, 2);
		const bar5 = await measureDynamics(xml, 4);
		expectOneHorizontalLine(bar3.marks, 4);
		expectOneHorizontalLine(bar5.marks, 4);
	});

	it('leaves bars whose dynamics already clear each other at their natural width', async () => {
		const sparseMarks = fourQuarters(['sfz', null, 'sfz', null]);
		const plainQuarters = fourQuarters([null, null, null, null]);
		const [markedQ, plainQ] = await Promise.all([
			measureDynamics(paddedScore(sparseMarks), BARS - 1),
			measureDynamics(paddedScore(plainQuarters), BARS - 1),
		]);
		expect(markedQ.measure.w).toBe(plainQ.measure.w);
		expectOneHorizontalLine(markedQ.marks, 2);

		const narrowEighths = eightEighths([
			'f',
			'p',
			'f',
			'p',
			'f',
			'p',
			'f',
			'p',
		]);
		const plainEighths = eightEighths([
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
		]);
		const [markedE, plainE] = await Promise.all([
			measureDynamics(paddedScore(narrowEighths), BARS - 1),
			measureDynamics(paddedScore(plainEighths), BARS - 1),
		]);
		expect(markedE.measure.w).toBe(plainE.measure.w);
		expectOneHorizontalLine(markedE.marks, 8);
	});

	it('does not reserve room between dynamics on opposite sides of a staff', async () => {
		const alternatingSides =
			dyn('sffz', 'above') +
			note('C', 'eighth', 2) +
			dyn('sffz', 'below') +
			note('D', 'eighth', 2) +
			note('E', 'eighth', 2) +
			note('F', 'eighth', 2) +
			note('C', 'half', 8);
		const plain =
			note('C', 'eighth', 2) +
			note('D', 'eighth', 2) +
			note('E', 'eighth', 2) +
			note('F', 'eighth', 2) +
			note('C', 'half', 8);
		const [marked, control] = await Promise.all([
			measureDynamics(paddedScore(alternatingSides), BARS - 1),
			measureDynamics(paddedScore(plain), BARS - 1),
		]);
		expect(marked.measure.w).toBe(control.measure.w);
	});

	it('keeps neighbouring <other-dynamics> and sub-beat dynamics on one horizontal line', async () => {
		const otherBar = fourQuarters(
			['dolce', 'espress.', 'dolce', 'espress.'],
			'below',
			true,
		);
		const { marks: otherMarks } = await measureDynamics(
			paddedScore(otherBar),
			BARS - 1,
		);
		expectOneHorizontalLine(otherMarks, 4);

		const subBeatBar =
			dyn('sfz', 'below') +
			dyn('sfz', 'below', { offset: 2 }) +
			note('C', 'quarter', 4) +
			note('D', 'quarter', 4) +
			note('E', 'quarter', 4) +
			note('F', 'quarter', 4);
		const { marks: subMarks } = await measureDynamics(
			paddedScore(subBeatBar),
			BARS - 1,
		);
		expectOneHorizontalLine(subMarks, 2);
	});

	it('isolates neighbouring dynamic room to the same staff on a grand staff', async () => {
		const grandAttrs =
			'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
		const backup = '<backup><duration>16</duration></backup>';
		const staff1Plain =
			note('C', 'eighth', 2, 1, 1) +
			note('D', 'eighth', 2, 1, 1) +
			note('E', 'eighth', 2, 1, 1) +
			note('F', 'eighth', 2, 1, 1) +
			note('C', 'half', 8, 1, 1);
		const staff2Plain =
			note('C', 'eighth', 2, 2, 2) +
			note('D', 'eighth', 2, 2, 2) +
			note('E', 'eighth', 2, 2, 2) +
			note('F', 'eighth', 2, 2, 2) +
			note('C', 'half', 8, 2, 2);
		const staff1Marked =
			dyn('sffz', 'below', { staff: 1 }) +
			note('C', 'eighth', 2, 1, 1) +
			note('D', 'eighth', 2, 1, 1) +
			note('E', 'eighth', 2, 1, 1) +
			note('F', 'eighth', 2, 1, 1) +
			note('C', 'half', 8, 1, 1);
		const staff2Marked =
			note('C', 'eighth', 2, 2, 2) +
			dyn('sffz', 'below', { staff: 2 }) +
			note('D', 'eighth', 2, 2, 2) +
			note('E', 'eighth', 2, 2, 2) +
			note('F', 'eighth', 2, 2, 2) +
			note('C', 'half', 8, 2, 2);

		const grandPad = (bar: string) =>
			scoreXml(
				[
					`${note('C', 'whole', 16, 1, 1)}${backup}${note('C', 'whole', 16, 2, 2)}`,
					...Array.from({ length: BARS - 1 }, () => bar),
				],
				grandAttrs,
			);
		const [marked, control] = await Promise.all([
			measureDynamics(
				grandPad(`${staff1Marked}${backup}${staff2Marked}`),
				BARS - 1,
			),
			measureDynamics(
				grandPad(`${staff1Plain}${backup}${staff2Plain}`),
				BARS - 1,
			),
		]);
		expect(marked.measure.w).toBe(control.measure.w);
	});

	it('does not widen a bar for suppressed consecutive repeats of a sustained dynamic', async () => {
		const repeated =
			dyn('mf', 'below') +
			note('C', 'eighth', 2) +
			dyn('mf', 'below') +
			note('D', 'eighth', 2) +
			note('E', 'eighth', 2) +
			note('F', 'eighth', 2) +
			note('C', 'half', 8);
		const single =
			dyn('mf', 'below') +
			note('C', 'eighth', 2) +
			note('D', 'eighth', 2) +
			note('E', 'eighth', 2) +
			note('F', 'eighth', 2) +
			note('C', 'half', 8);
		const [dup, once] = await Promise.all([
			measureDynamics(paddedScore(repeated), BARS - 1),
			measureDynamics(paddedScore(single), BARS - 1),
		]);
		expect(dup.measure.w).toBe(once.measure.w);
	});
});

interface DynamicOptions {
	staff?: number;
	offset?: number;
	other?: boolean;
}

const ATTRS =
	'<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>';

const BARS = 7;

function note(
	step: string,
	type: string,
	duration: number,
	staff?: number,
	voice = 1,
) {
	return `<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${staff ? `<staff>${staff}</staff>` : ''}</note>`;
}

function dyn(
	mark: string,
	placement: 'above' | 'below' = 'below',
	opts: DynamicOptions = {},
) {
	const inner = opts.other
		? `<other-dynamics>${mark}</other-dynamics>`
		: `<${mark}/>`;
	return `<direction placement="${placement}"><direction-type><dynamics>${inner}</dynamics></direction-type>${opts.offset !== undefined ? `<offset>${opts.offset}</offset>` : ''}${opts.staff ? `<staff>${opts.staff}</staff>` : ''}</direction>`;
}

function fourQuarters(
	marks: readonly (string | null)[],
	placement: 'above' | 'below' = 'below',
	other = false,
) {
	return (['C', 'D', 'E', 'F'] as const)
		.map(
			(step, i) =>
				`${marks[i] ? dyn(marks[i] as string, placement, { other }) : ''}${note(step, 'quarter', 4)}`,
		)
		.join('');
}

function eightEighths(
	marks: readonly (string | null)[],
	placement: 'above' | 'below' = 'below',
) {
	return (['C', 'D', 'E', 'F', 'C', 'D', 'E', 'F'] as const)
		.map(
			(step, i) =>
				`${marks[i] ? dyn(marks[i] as string, placement) : ''}${note(step, 'eighth', 2)}`,
		)
		.join('');
}

function scoreXml(measures: readonly string[], attrs = ATTRS) {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">
${measures.map((body, i) => `<measure number="${i + 1}">${i === 0 ? attrs : ''}${body}</measure>`).join('\n')}
</part></score-partwise>`;
}

function r6DenseXml() {
	return scoreXml([
		fourQuarters(['sfz', 'sfz', 'sfz', 'sfz']),
		eightEighths(['f', 'p', 'f', 'p', 'f', 'p', 'f', 'p']),
		fourQuarters(['sfz', 'sfz', 'sfz', 'sfz']),
		eightEighths(['f', 'p', 'f', 'p', 'f', 'p', 'f', 'p']),
		fourQuarters(['mf', 'fp', 'sffz', 'mp']),
	]);
}

function paddedScore(bar: string, attrs = ATTRS) {
	return scoreXml(
		[note('C', 'whole', 16), ...Array.from({ length: BARS - 1 }, () => bar)],
		attrs,
	);
}

async function measureDynamics(xml: string, measureIndex: number) {
	const { score } = await renderedScore(new MDOMParser().parseFromString(xml));
	const marks = score
		.getElements()
		.markings()
		.filter(
			(m) =>
				m.getMeasure().getIndex() === measureIndex && m.getKind() === 'dynamic',
		)
		.map((m) => m.rect)
		.sort((a, b) => a.x - b.x);
	const measure = score.getElements().measures()[measureIndex]?.rect;
	if (!measure) {
		throw new Error(`Missing measure ${measureIndex}`);
	}
	return { marks, measure };
}

function expectOneHorizontalLine(
	marks: readonly { x: number; y: number; w: number }[],
	expectedCount: number,
) {
	expect(marks).toHaveLength(expectedCount);
	const firstY = marks[0]?.y;
	for (let i = 0; i < marks.length; i++) {
		const cur = marks[i];
		expect(cur?.y).toBe(firstY);
		if (i > 0) {
			const prev = marks[i - 1];
			expect(cur?.x).toBeGreaterThanOrEqual((prev?.x ?? 0) + (prev?.w ?? 0));
		}
	}
}
