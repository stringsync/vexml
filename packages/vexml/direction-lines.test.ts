import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { PaintOp } from './paint-op';
import { renderedScore } from './render-harness';

describe('direction lines', () => {
	it('draws a dashed line across the one note it covers, on the side of the words it continues', async () => {
		const { lines, texts, notes, bars } = await painted(
			words('cresc.', 'below') +
				direction('<dashes type="start" number="1"/>') +
				note('G4', 4) +
				direction('<dashes type="stop" number="1"/>'),
		);
		const word = required(texts.find((t) => t.text === 'cresc.'));
		const bar = required(bars[0]);
		expect(lines).toHaveLength(1);
		const line = required(lines[0]);
		expect(line.left).toBeGreaterThan(word.x);
		expect(line.y).toBeGreaterThan(bar.bottom);
		expect(line.right).toBeGreaterThan(required(notes[0]).right + 20);
		// The final barline's thin stroke stands about a staff space inside the bar's edge.
		expect(line.right).toBeLessThan(bar.right - 10);
	});

	it('ends a line over one note short of the note after it', async () => {
		const { lines, notes } = await painted(
			dashes('start', { text: 'rit.' }) +
				dashes('stop') +
				note('E5', 2) +
				note('G5', 2),
		);
		const line = required(lines[0]);
		expect(line.right).toBeGreaterThan(required(notes[0]).right);
		expect(line.right).toBeLessThan(required(notes[1]).x);
	});

	it.each(['let ring', 'P.M.'])(
		'prints "%s" once when two voices of a staff share it, over all either covers',
		async (text) => {
			const { lines, texts, notes } = await painted(
				dashes('start', { text }) +
					note('E5', 2) +
					note('F5', 1) +
					dashes('stop') +
					note('G5', 1) +
					BACKUP_BAR +
					dashes('start', { text, number: 2 }) +
					note('C4', 2, { voice: 2 }) +
					dashes('stop', { number: 2 }) +
					note('E4', 2, { voice: 2 }),
			);
			expect(texts.filter((t) => t.text === text)).toHaveLength(1);
			expect(lines).toHaveLength(1);
			expect(required(lines[0]).right).toBeCloseTo(
				Math.max(...notes.map((n) => n.right)),
				0,
			);
		},
	);

	it('keeps the lines of two voices that carry different words', async () => {
		const { lines, texts } = await painted(
			dashes('start', { text: 'let ring' }) +
				note('E5', 2) +
				dashes('stop') +
				note('G5', 2) +
				BACKUP_BAR +
				dashes('start', { text: 'P.M.', number: 2, placement: 'below' }) +
				note('C4', 2, { voice: 2 }) +
				dashes('stop', { number: 2, placement: 'below' }) +
				note('E4', 2, { voice: 2 }),
		);
		expect(texts.map((t) => t.text)).toEqual(
			expect.arrayContaining(['let ring', 'P.M.']),
		);
		expect(lines).toHaveLength(2);
	});

	it('pairs the lines of two voices that share a number across a barline', async () => {
		const { lines } = await painted(
			dashes('start', { text: 'let ring' }) +
				note('E5', 4) +
				BACKUP_BAR +
				dashes('start', { text: 'P.M.', placement: 'below' }) +
				note('C4', 4, { voice: 2 }),
			note('E5', 4) +
				dashes('stop') +
				BACKUP_BAR +
				note('C4', 4, { voice: 2 }) +
				dashes('stop', { placement: 'below' }),
		);
		expect(lines).toHaveLength(2);
	});

	it('holds a line through the tie on its last note', async () => {
		const { lines, notes } = await painted(
			dashes('start', { text: 'let ring' }) +
				note('E5', 2) +
				dashes('stop') +
				note('G5', 2, { tie: 'start' }),
			note('G5', 4, { tie: 'stop' }),
		);
		expect(required(lines[0]).right).toBeCloseTo(required(notes[2]).right, 0);
	});

	it('holds a line through a tie onto the next system', async () => {
		const { lines, bars } = await painted(
			dashes('start', { text: 'let ring' }) +
				note('E5', 2) +
				dashes('stop') +
				note('G5', 2, { tie: 'start' }),
			`<print new-system="yes"/>${note('G5', 4, { tie: 'stop' })}`,
		);
		expect(lines).toHaveLength(2);
		const [first, second] = lines.toSorted((a, b) => a.y - b.y);
		expect(required(first).right).toBeCloseTo(required(bars[0]).right, 0);
		expect(required(second).y).toBeGreaterThan(required(bars[0]).bottom);
	});

	it('ends "cresc." at the dynamic it reaches, however long that is tied', async () => {
		const { lines, notes } = await painted(
			dashes('start', { text: 'cresc.', placement: 'below' }) +
				note('E5', 2) +
				dashes('stop', { placement: 'below' }) +
				'<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>' +
				note('A4', 2, { tie: 'start' }),
			note('A4', 4, { tie: 'stop' }),
		);
		expect(required(lines[0]).right).toBeLessThan(required(notes[1]).right);
	});

	it.each([
		{ placement: 'above', outlying: 'G6', gap: gapAbove },
		{ placement: 'below', outlying: 'G3', gap: gapBelow },
		{ placement: 'below', outlying: 'C3', gap: gapBelow },
	] as const)(
		'moves a line and its word clear of a note it runs over, $placement the stave ($outlying)',
		async ({ placement, outlying, gap }) => {
			const lineOver = async (pitch: string) => {
				const { lines, texts, notes } = await painted(
					dashes('start', { text: 'let ring', placement }) +
						note('B4', 1) +
						note(pitch, 1) +
						note('B4', 1) +
						dashes('stop', { placement }) +
						note('B4', 1),
				);
				return {
					line: required(lines[0]),
					word: required(texts.find((t) => t.text === 'let ring')),
					over: required(notes[1]),
				};
			};
			const clear = await lineOver('B4');
			const { line, word, over } = await lineOver(outlying);
			expect(gap(line, over)).toBeGreaterThan(0);
			expect(line.y - word.y).toBeCloseTo(clear.line.y - clear.word.y, 1);
		},
	);

	it('stays under words on a further row and stops short of words at its end', async () => {
		const { lines, texts } = await painted(
			dashes('start', { text: 'accel.' }) +
				note('E4', 1) +
				note('A5', 1) +
				note('B4', 1) +
				dashes('stop') +
				words('Presto', 'above') +
				note('G6', 1),
		);
		const line = required(lines[0]);
		const accel = required(texts.find((t) => t.text === 'accel.'));
		const presto = required(texts.find((t) => t.text === 'Presto'));
		expect(line.right).toBeLessThan(presto.x);
		expect(Math.abs(line.y - accel.y)).toBeLessThan(8);
	});

	it('continues its word when a dynamic on the beat sets the word further along', async () => {
		const { lines, texts } = await painted(
			`<direction placement="above">${type('<dynamics><p/></dynamics>')}</direction>` +
				'<direction placement="above">' +
				type('<words>dim.</words>') +
				type('<dashes type="start" number="1"/>') +
				'<offset>1</offset></direction>' +
				note('D5', 2) +
				note('D5', 1) +
				dashes('stop') +
				note('D5', 1),
		);
		const line = required(lines[0]);
		const dim = required(texts.find((t) => t.text === 'dim.'));
		expect(line.left).toBeGreaterThan(dim.x);
		expect(Math.abs(line.y - dim.y)).toBeLessThan(8);
	});

	it.each([
		{ placement: 'above', gap: gapAbove },
		{ placement: 'below', gap: gapBelow },
	] as const)(
		'draws a dashed line on a TAB-only stave, $placement the stave',
		async ({ placement, gap }) => {
			const { lines, texts, bars } = await paintedTab(
				dashes('start', { text: 'P.M.', placement }) +
					tabNote(6, 0, 1) +
					tabNote(6, 0, 1) +
					tabNote(6, 0, 1) +
					dashes('stop', { placement }) +
					tabNote(6, 0, 1),
			);
			const word = required(texts.find((t) => t.text === 'P.M.'));
			const bar = required(bars[0]);
			expect(lines).toHaveLength(1);
			const line = required(lines[0]);
			expect(line.left).toBeGreaterThan(word.x);
			expect(Math.abs(line.y - word.y)).toBeLessThan(8);
			expect(gap(line, bar)).toBeGreaterThan(0);
		},
	);

	it('lifts a TAB-only dashed line and its word clear of a bend above the stave', async () => {
		const lineOver = async (bend: boolean) => {
			const { lines, texts } = await paintedTab(
				dashes('start', { text: 'P.M.' }) +
					tabNote(3, 5, 1) +
					tabNote(3, 7, 1, { bend }) +
					tabNote(3, 5, 1) +
					dashes('stop') +
					tabNote(3, 5, 1),
			);
			return {
				line: required(lines[0]),
				word: required(texts.find((t) => t.text === 'P.M.')),
			};
		};
		const plain = await lineOver(false);
		const bent = await lineOver(true);
		expect(bent.line.y).toBeLessThan(plain.line.y - 5);
		expect(bent.line.y - bent.word.y).toBeCloseTo(
			plain.line.y - plain.word.y,
			1,
		);
	});

	it('holds a TAB-only dashed line through a tied note', async () => {
		const { lines } = await paintedTab(
			dashes('start', { text: 'let ring' }) +
				tabNote(6, 0, 2) +
				dashes('stop') +
				tabNote(6, 0, 2, { tie: 'start' }),
			tabNote(6, 0, 4, { tie: 'stop' }),
		);
		expect(lines).toHaveLength(1);
	});

	it('splits a TAB-only dashed line across a system break', async () => {
		const { lines, bars } = await paintedTab(
			dashes('start', { text: 'P.M.' }) + tabNote(6, 0, 2) + tabNote(6, 0, 2),
			`<print new-system="yes"/>${tabNote(6, 0, 2)}${dashes('stop')}${tabNote(6, 0, 2)}`,
		);
		expect(lines).toHaveLength(2);
		const [first, second] = lines.toSorted((a, b) => a.y - b.y);
		expect(required(first).right).toBeCloseTo(required(bars[0]).right, 0);
		expect(required(second).y).toBeGreaterThan(required(bars[0]).bottom);
	});

	it('keeps one line when a part shows notation and TAB together', async () => {
		const { lines, bars } = await paintedScore(
			'<measure number="1">' +
				'<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>' +
				'<clef number="1"><sign>G</sign><line>2</line></clef>' +
				'<clef number="2"><sign>TAB</sign><line>5</line></clef>' +
				'<staff-details number="2"><staff-lines>6</staff-lines></staff-details></attributes>' +
				dashes('start', { text: 'P.M.' }) +
				note('E3', 2, { staff: 1 }) +
				dashes('stop') +
				note('E3', 2, { staff: 1 }) +
				BACKUP_BAR +
				tabNote(6, 0, 2, { staff: 2 }) +
				tabNote(6, 0, 2, { staff: 2 }) +
				'</measure>',
		);
		expect(lines).toHaveLength(1);
		expect(required(lines[0]).y).toBeLessThan(required(bars[0]).y);
	});

	it('lifts an above-stave bracket clear of high ledger-line notes while keeping a mid-staff control put', async () => {
		const { brackets, notes } = await paintedBass(
			bracket('start', { placement: 'above' }) +
				note('E4', 1) +
				note('F4', 1) +
				bracket('stop', { placement: 'above' }) +
				note('D4', 1) +
				note('C4', 1),
			bracket('start', { placement: 'above' }) +
				note('C3', 1) +
				bracket('stop', { placement: 'above' }) +
				note('C3', 1) +
				note('C3', 2),
		);
		expect(brackets).toHaveLength(2);
		const [high, control] = brackets;
		const f4 = required(notes[1]);
		expect(required(high).bottom).toBeLessThan(f4.y);
		expect(required(high).top).toBeLessThan(required(control).top - 5);
	});

	it('drops a below-stave bracket clear of low ledger-line notes and downward stems', async () => {
		const { brackets, notes } = await paintedBass(
			bracket('start', { placement: 'below' }) +
				note('C2', 1, { voice: 2 }) +
				note('B1', 1, { voice: 1 }) +
				bracket('stop', { placement: 'below' }) +
				note('E2', 1) +
				note('F2', 1),
			bracket('start', { placement: 'below' }) +
				note('C3', 1, { voice: 1 }) +
				bracket('stop', { placement: 'below' }) +
				note('C3', 1, { voice: 1 }) +
				note('C3', 2, { voice: 1 }),
		);
		expect(brackets).toHaveLength(2);
		const [low, control] = brackets;
		const c2 = required(notes[0]);
		const b1 = required(notes[1]);
		expect(required(low).top).toBeGreaterThan(Math.max(c2.bottom, b1.bottom));
		expect(required(low).bottom).toBeGreaterThan(required(control).bottom + 5);
	});

	it('drops a below-stave bracket clear of below-stave dynamics', async () => {
		const { brackets, markings } = await painted(
			bracket('start', { placement: 'below' }) +
				note('G3', 1) +
				direction('<dynamics><pp/></dynamics>', 'below') +
				note('G4', 1) +
				bracket('stop', { placement: 'below' }) +
				note('G4', 2),
		);
		expect(brackets).toHaveLength(1);
		const dyn = required(markings.find((m) => m.getKind() === 'dynamic'));
		expect(required(brackets[0]).top).toBeGreaterThan(dyn.rect.bottom);
	});

	it('keeps a bracket split across a system break clear of high ledger-line notes on both systems', async () => {
		const { brackets, notes } = await paintedBass(
			note('C3', 2) +
				bracket('start', { placement: 'above' }) +
				note('G4', 1) +
				note('A4', 1),
			`<print new-system="yes"/>${note('B4', 1)}${bracket('stop', { placement: 'above' })}${note('G4', 1)}${note('C3', 2)}`,
		);
		expect(brackets).toHaveLength(2);
		const [first, second] = brackets.toSorted((a, b) => a.top - b.top);
		const a4 = required(notes[2]);
		const b4 = required(notes[3]);
		expect(required(first).bottom).toBeLessThan(a4.y);
		expect(required(second).bottom).toBeLessThan(b4.y);
	});

	it('lifts non-inline dashes clear of high ledger-line notes', async () => {
		const { lines, notes } = await paintedBass(
			direction('<dashes type="start" number="1"/>', 'above') +
				note('G4', 1) +
				direction('<dashes type="stop" number="1"/>', 'above') +
				note('A4', 1) +
				note('C3', 2),
		);
		expect(lines).toHaveLength(1);
		const a4 = required(notes[1]);
		expect(required(lines[0]).y).toBeLessThan(a4.y);
	});
});

describe('tempo words and metronome marks', () => {
	it.each([
		{ order: 'before', first: 'words' },
		{ order: 'after', first: 'mark' },
	])(
		'join on one line when the words are a direction of their own $order the mark',
		async ({ first }) => {
			const allegro = words('Allegro', 'above', 'font-weight="bold"');
			const mark = direction(METRONOME, 'above');
			const { texts } = await painted(
				(first === 'words' ? allegro + mark : mark + allegro) + note('C4', 4),
			);
			const word = required(texts.find((t) => t.text === 'Allegro'));
			const rate = required(texts.find((t) => t.text === '120'));
			expect(rate.x).toBeGreaterThan(word.x);
			expect(Math.abs(rate.y - word.y)).toBeLessThan(6);
		},
	);

	it('print words after the mark on its line when they follow it in one direction', async () => {
		const { texts } = await painted(
			`<direction placement="above">${type(METRONOME)}${type('<words>con brio</words>')}</direction>${note('C4', 4)}`,
		);
		const word = required(texts.find((t) => t.text === 'con brio'));
		const rate = required(texts.find((t) => t.text === '120'));
		expect(word.x).toBeGreaterThan(rate.x);
		expect(Math.abs(rate.y - word.y)).toBeLessThan(6);
	});

	it('lift with the mark over a slur the words after it reach in a later measure', async () => {
		const openingWith = async (text: string) => {
			const { texts, bars } = await painted(
				`<direction placement="above">${type(METRONOME)}${type(`<words font-weight="bold">${text}</words>`)}</direction>${note('C4', 4)}`,
				note('G5', 2, { voice: 2, slur: 'start' }) +
					note('G5', 2, { voice: 2, slur: 'stop' }),
			);
			const word = required(texts.find((t) => t.text === text));
			return required(bars[0]).y - word.y;
		};
		const short = await openingWith('Con brio');
		const long = await openingWith(
			'Feierlich, doch nicht zu langsam und immer mit sehr viel Ausdruck, dabei stets ruhig und breit',
		);
		expect(long).toBeGreaterThan(short + 5);
	});

	it.each([
		{ name: 'an expression', xml: ['dolce', 'font-style="italic"'] },
		{ name: 'a jump', xml: ['D.C. al Fine', 'font-weight="bold"'] },
		{ name: 'a boxed label', xml: ['Verse', 'enclosure="rectangle"'] },
	])('stay on separate rows for $name', async ({ xml: [text = '', attrs] }) => {
		const { texts } = await painted(
			words(text, 'above', attrs) +
				direction(METRONOME, 'above') +
				note('C4', 4),
		);
		const word = required(texts.find((t) => t.text === text));
		const rate = required(texts.find((t) => t.text === '120'));
		expect(word.y - rate.y).toBeGreaterThan(10);
	});
});

const METRONOME =
	'<metronome><beat-unit>quarter</beat-unit><per-minute>120</per-minute></metronome>';
const BACKUP_BAR = '<backup><duration>4</duration></backup>';

function gapAbove(line: { y: number }, rect: { y: number }): number {
	return rect.y - line.y;
}

function gapBelow(line: { y: number }, rect: { bottom: number }): number {
	return line.y - rect.bottom;
}

function type(content: string): string {
	return `<direction-type>${content}</direction-type>`;
}

function direction(content: string, placement?: Placement): string {
	return `<direction${placement ? ` placement="${placement}"` : ''}>${type(content)}</direction>`;
}

function words(text: string, placement: Placement, attrs = ''): string {
	return direction(`<words ${attrs}>${text}</words>`, placement);
}

function dashes(kind: 'start' | 'stop', opts: DashesOptions = {}): string {
	const { text, number = 1, placement = 'above' } = opts;
	const label = text ? type(`<words>${text}</words>`) : '';
	return `<direction placement="${placement}">${label}${type(`<dashes type="${kind}" number="${number}"/>`)}</direction>`;
}

function bracket(kind: 'start' | 'stop', opts: BracketOptions = {}): string {
	const { number = 1, placement = 'above', lineEnd = 'down' } = opts;
	return `<direction placement="${placement}">${type(`<bracket type="${kind}" number="${number}" line-end="${lineEnd}"/>`)}</direction>`;
}

function note(pitch: string, beats: 1 | 2 | 4, opts: NoteOptions = {}): string {
	const { voice = 1, tie, slur, staff } = opts;
	const name = { 1: 'quarter', 2: 'half', 4: 'whole' }[beats];
	return `<note><pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch><duration>${beats}</duration><voice>${voice}</voice><type>${name}</type><stem>${voice === 1 ? 'up' : 'down'}</stem>${staff ? `<staff>${staff}</staff>` : ''}${tie ? `<notations><tied type="${tie}"/></notations>` : ''}${slur ? `<notations><slur type="${slur}" number="1"/></notations>` : ''}</note>`;
}

function tabNote(
	string: number,
	fret: number,
	beats: 1 | 2 | 4,
	opts: TabNoteOptions = {},
): string {
	const { voice = 1, tie, bend, staff } = opts;
	const name = { 1: 'quarter', 2: 'half', 4: 'whole' }[beats];
	const bendXml = bend ? '<bend><bend-alter>2</bend-alter></bend>' : '';
	const tieXml = tie ? `<tied type="${tie}"/>` : '';
	return `<note><pitch><step>E</step><octave>2</octave></pitch><duration>${beats}</duration>${tie ? `<tie type="${tie}"/>` : ''}<voice>${voice}</voice><type>${name}</type>${staff ? `<staff>${staff}</staff>` : ''}<notations>${tieXml}<technical><string>${string}</string><fret>${fret}</fret>${bendXml}</technical></notations></note>`;
}

/* The dashed lines and texts drawn for `measures`, with the notes and bars they sit by. */
async function painted(...measures: string[]) {
	const xml = measures.map(
		(content, i) =>
			`<measure number="${i + 1}">${i === 0 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' : ''}${content}</measure>`,
	);
	return paintedScore(xml.join(''));
}

async function paintedBass(...measures: string[]) {
	const xml = measures.map(
		(content, i) =>
			`<measure number="${i + 1}">${i === 0 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>' : ''}${content}</measure>`,
	);
	return paintedScore(xml.join(''));
}

async function paintedTab(...measures: string[]) {
	const xml = measures.map(
		(content, i) =>
			`<measure number="${i + 1}">${i === 0 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines></staff-details></attributes>' : ''}${content}</measure>`,
	);
	return paintedScore(xml.join(''));
}

async function paintedScore(measuresXml: string) {
	const { score, stage } = await renderedScore(
		new MDOMParser().parseFromString(
			`<score-partwise version="4.0"><part-list><score-part id="P"><part-name>P</part-name></score-part></part-list><part id="P">${measuresXml}</part></score-partwise>`,
		),
	);
	const ops = stage.engravings.at(-1)?.ops ?? [];
	const at = (op: PaintOp, x: number, y: number) => {
		const { a, d, e, f } = op.state.matrix;
		return { x: a * x + e, y: d * y + f };
	};
	const pointsOf = (op: PaintOp) =>
		(op.path ?? [])
			.filter((segment) => segment.args.length === 2)
			.map(({ args }) => at(op, Number(args[0]), Number(args[1])));
	const elements = score.getElements();
	const bars = elements
		.measures()
		.map((m) => required(m.getStaves()[0]).getRect());
	// Needed because the page's top slack is cropped only after ops are recorded.
	const cropped =
		Math.min(
			...ops
				.filter((op) => op.element?.kind === 'stave')
				.flatMap(pointsOf)
				.map(({ y }) => y),
		) - Math.min(...bars.map((bar) => bar.y));
	const lines = ops
		.filter((op) => op.element?.kind === 'dashes')
		.map(pointsOf)
		.map((points) => ({
			left: Math.min(...points.map(({ x }) => x)),
			right: Math.max(...points.map(({ x }) => x)),
			y: required(points[0]).y - cropped,
		}));
	const brackets = ops
		.filter((op) => op.element?.kind === 'bracket')
		.map(pointsOf)
		.map((points) => ({
			left: Math.min(...points.map(({ x }) => x)),
			right: Math.max(...points.map(({ x }) => x)),
			top: Math.min(...points.map(({ y }) => y)) - cropped,
			bottom: Math.max(...points.map(({ y }) => y)) - cropped,
		}));
	const texts = ops.flatMap((op) => {
		if (op.call.kind !== 'fillText') {
			return [];
		}
		const { x, y } = at(op, op.call.x, op.call.y);
		return [{ text: op.call.text, x, y: y - cropped }];
	});
	return {
		lines,
		brackets,
		texts,
		notes: elements.notes().map((n) => n.rect),
		markings: elements.markings(),
		bars,
	};
}

function required<T>(value: T | undefined): T {
	if (value === undefined) {
		throw new Error('nothing drawn');
	}
	return value;
}

type Placement = 'above' | 'below';

interface DashesOptions {
	text?: string;
	number?: number;
	placement?: Placement;
}

interface BracketOptions {
	number?: number;
	placement?: Placement;
	lineEnd?: 'up' | 'down' | 'both' | 'arrow' | 'none';
}

interface NoteOptions {
	voice?: 1 | 2;
	tie?: 'start' | 'stop';
	slur?: 'start' | 'stop';
	staff?: number;
}

interface TabNoteOptions {
	voice?: 1 | 2;
	tie?: 'start' | 'stop';
	bend?: boolean;
	staff?: number;
}
