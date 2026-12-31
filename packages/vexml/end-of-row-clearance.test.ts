import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { renderedScore } from './render-harness';

describe('marks at the end of a row', () => {
	it('keep a long chord symbol above the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth('chord', harmony('above'), 'above');
	});

	it('keep "To Coda" above the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth('text', words('To Coda', 'above'), 'above');
	});

	it('keep "D.C. al Coda" above the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth(
			'text',
			words('D.C. al Coda', 'above'),
			'above',
		);
	});

	it('keep "D.S. al Coda e poi Fine" above the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth(
			'text',
			words('D.S. al Coda e poi Fine', 'above'),
			'above',
		);
	});

	it('keep a long chord symbol below the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth('chord', harmony('below'), 'below');
	});

	it('keep "To Coda" below the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth('text', words('To Coda', 'below'), 'below');
	});

	it('keep "D.C. al Coda" below the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth(
			'text',
			words('D.C. al Coda', 'below'),
			'below',
		);
	});

	it('keep "D.S. al Coda e poi Fine" below the stave inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth(
			'text',
			words('D.S. al Coda e poi Fine', 'below'),
			'below',
		);
	});

	it('keep a tempo mark inside the margin, clear of the notes it lands on', async () => {
		await expectClearAtEveryWidth(
			'tempo',
			direction(
				'<metronome><beat-unit>quarter</beat-unit><per-minute>132-144</per-minute></metronome>',
				'above',
			),
			'above',
		);
	});

	it('leave a mid-bar chord symbol on its note', async () => {
		const { mark, heads } = await measure({
			kind: 'chord',
			mark: harmony('above'),
			placement: 'above',
			width: 900,
			at: 2,
		});
		expect(mark.x).toBeCloseTo(heads[2]?.x ?? 0, 3);
	});
});

const WIDTHS = [300, 320, 340, 360, 380, 420, 460, 500];

/* Late in the last note, where layout reserves no width for the mark. */
const LATE = '<offset>1</offset>';

function harmony(placement: Placement): string {
	return `<harmony placement="${placement}"><root><root-step>F</root-step><root-alter>1</root-alter></root><kind text="maj7(#11)">major-seventh</kind><bass><bass-step>C</bass-step><bass-alter>1</bass-alter></bass></harmony>`;
}

function direction(type: string, placement: Placement): string {
	return `<direction placement="${placement}"><direction-type>${type}</direction-type>${LATE}</direction>`;
}

function words(text: string, placement: Placement): string {
	return direction(`<words>${text}</words>`, placement);
}

function note(step: string, octave: number, eighths: 1 | 2): string {
	return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${eighths}</duration><voice>1</voice><type>${eighths === 1 ? 'eighth' : 'quarter'}</type></note>`;
}

/* Six eighths reaching into the mark's row, then a quarter inside the stave: only a mark
 * pulled back off that quarter meets the eighths. */
function score({ mark, placement, at = 6 }: MeasureOptions): string {
	const outlying = placement === 'above' ? note('D', 6, 1) : note('F', 3, 1);
	const notes = [...Array<string>(6).fill(outlying), note('B', 4, 2)];
	notes.splice(at, 0, mark);
	return `<score-partwise version="4.0"><part-list><score-part id="P"><part-name>P</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes.join('')}</measure></part></score-partwise>`;
}

async function measure(opts: MeasureOptions) {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(score(opts)),
		{ layout: { ...DEFAULT_STANDARD_LAYOUT, referenceWidth: opts.width } },
	);
	const elements = rendered.getElements();
	const mark = elements.markings().find((m) => m.getKind() === opts.kind)?.rect;
	const stave = elements.measures()[0]?.getStaves()[0]?.getRect();
	if (!mark || !stave) {
		throw new Error(`no ${opts.kind}`);
	}
	return {
		mark,
		// The bar fills its row, so its stave ends on the right margin.
		margin: stave.right,
		heads: elements.notes().map((n) => n.rect),
	};
}

async function expectClearAtEveryWidth(
	kind: string,
	mark: string,
	placement: Placement,
): Promise<void> {
	for (const width of WIDTHS) {
		const placed = await measure({ kind, mark, placement, width });
		expect(placed.mark.right).toBeLessThanOrEqual(placed.margin + 0.001);
		expect(placed.heads.filter((h) => h.intersects(placed.mark))).toEqual([]);
	}
}

type Placement = 'above' | 'below';

interface MeasureOptions {
	kind: string;
	mark: string;
	placement: Placement;
	width: number;
	at?: number;
}
