import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import { renderedScore } from './render-harness';

describe('wrapped slur words clearance', () => {
	it('keeps above-stave words clear of both the opening wrapped slur and a second cross-measure slur on the receiving system', async () => {
		const xml = score(
			measure(
				1,
				[
					note('F', 4, 4, 'quarter', {
						alter: 1,
						slur: 'start',
						slurOver: true,
					}),
					note('G', 4, 4, 'quarter', { alter: 1 }),
					words('crescendo'),
					note('B', 4, 4, 'quarter'),
					note('D', 5, 4, 'quarter'),
				].join(''),
				{ withAttrs: true },
			) +
				measure(
					2,
					[
						words('ritardando'),
						note('B', 5, 8, 'half', { slur: 'stop', slurOver: true }),
						note('B', 3, 4, 'quarter', { slur: 'start', slurOver: true }),
						note('F', 4, 4, 'quarter', { alter: 1 }),
					].join(''),
					{ newSystem: true },
				) +
				measure(
					3,
					[
						words('L.H.'),
						note('B', 4, 8, 'half'),
						note('B', 4, 8, 'half', { slur: 'stop', slurOver: true }),
					].join(''),
				),
		);

		const rendered = await draw(xml);
		expect(rendered.slurs).toHaveLength(3);

		const [sys0Slur, sys1IncomingSlur, sys1CrossSlur] = rendered.slurs.sort(
			(a, b) => a.y - b.y || a.x - b.x,
		);
		const crescendo = rendered.word('crescendo');
		const ritardando = rendered.word('ritardando');
		const lh = rendered.word('L.H.');

		if (!sys0Slur || !sys1IncomingSlur || !sys1CrossSlur) {
			throw new Error('Expected three rendered slurs');
		}
		expect(crescendo.bottom + 5).toBeLessThanOrEqual(sys0Slur.top);
		expect(ritardando.bottom + 5).toBeLessThanOrEqual(sys1IncomingSlur.top);
		expect(lh.bottom + 5).toBeLessThanOrEqual(sys1CrossSlur.top);
	});

	it('does not push a below-stave wrapped slur downward when the receiving system redraws', async () => {
		const buildXml = (withReceivingRedraw: boolean) =>
			score(
				measure(
					1,
					[
						note('C', 5, 4, 'quarter', { slur: 'start', slurOver: false }),
						note('B', 4, 4, 'quarter'),
						note('A', 4, 4, 'quarter'),
						note('G', 4, 4, 'quarter'),
					].join(''),
					{ withAttrs: true },
				) +
					measure(
						2,
						[
							note('F', 4, 8, 'half', { slur: 'stop', slurOver: false }),
							note('B', 3, 4, 'quarter', {
								slur: withReceivingRedraw ? 'start' : undefined,
								slurOver: true,
							}),
							note('F', 4, 4, 'quarter'),
						].join(''),
						{ newSystem: true },
					) +
					measure(
						3,
						[
							withReceivingRedraw ? words('L.H.') : '',
							note('B', 4, 8, 'half'),
							note('B', 4, 8, 'half', {
								slur: withReceivingRedraw ? 'stop' : undefined,
								slurOver: true,
							}),
						].join(''),
					),
			);

		const withRedraw = await draw(buildXml(true));
		const baseline = await draw(buildXml(false));

		const sys0WithRedraw = withRedraw.slurs.sort((a, b) => a.y - b.y)[0];
		const sys0Baseline = baseline.slurs.sort((a, b) => a.y - b.y)[0];
		if (!sys0WithRedraw || !sys0Baseline) {
			throw new Error('Expected opening system wrapped slur');
		}
		expect(Math.abs(sys0WithRedraw.bottom - sys0Baseline.bottom)).toBeLessThan(
			1,
		);
	});

	it('keeps a single-system cross-measure slur control clear of words and leaves unslurred words at natural height', async () => {
		const withSlur = await draw(
			score(
				measure(
					1,
					[
						note('B', 3, 8, 'half', { slur: 'start', slurOver: true }),
						note('F', 4, 8, 'half', { alter: 1 }),
					].join(''),
					{ withAttrs: true },
				) +
					measure(
						2,
						[
							words('L.H.'),
							note('B', 4, 8, 'half'),
							note('B', 4, 8, 'half', { slur: 'stop', slurOver: true }),
						].join(''),
					),
			),
		);
		const withoutSlur = await draw(
			score(
				measure(
					1,
					[note('B', 3, 8, 'half'), note('F', 4, 8, 'half', { alter: 1 })].join(
						'',
					),
					{ withAttrs: true },
				) +
					measure(
						2,
						[
							words('L.H.'),
							note('B', 4, 8, 'half'),
							note('B', 4, 8, 'half'),
						].join(''),
					),
			),
		);

		expect(withSlur.slurs).toHaveLength(1);
		const slur = withSlur.slurs[0];
		if (!slur) {
			throw new Error('Expected one cross-measure slur');
		}
		const lhWithSlur = withSlur.word('L.H.');
		const lhWithoutSlur = withoutSlur.word('L.H.');

		expect(lhWithSlur.bottom + 5).toBeLessThanOrEqual(slur.top);
		expect(lhWithoutSlur.bottom).toBeGreaterThan(lhWithSlur.bottom);
	});
});

function score(measures: string): string {
	return `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no">P</part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`;
}

function measure(num: number, body: string, opts: MeasureOptions = {}): string {
	const print = opts.newSystem ? '<print new-system="yes"/>' : '';
	const attrs = opts.withAttrs
		? '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef number="1"><sign>G</sign><line>2</line></clef></attributes>'
		: '';
	return `<measure number="${num}">${print}${attrs}${body}</measure>`;
}

interface MeasureOptions {
	withAttrs?: boolean;
	newSystem?: boolean;
}

function words(text: string): string {
	return `<direction placement="above"><direction-type><words>${text}</words></direction-type><voice>1</voice><staff>1</staff></direction>`;
}

function note(
	step: string,
	octave: number,
	duration: number,
	type: string,
	opts: NoteOptions = {},
): string {
	const alter = opts.alter !== undefined ? `<alter>${opts.alter}</alter>` : '';
	const notations = opts.slur
		? `<notations><slur type="${opts.slur}" orientation="${opts.slurOver ? 'over' : 'under'}" number="1"/></notations>`
		: '';
	return `<note><pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type><staff>1</staff>${notations}</note>`;
}

interface NoteOptions {
	alter?: number;
	slur?: 'start' | 'stop';
	slurOver?: boolean;
}

async function draw(xml: string) {
	const { score: rendered, stage } = await renderedScore(
		new MDOMParser().parseFromString(xml),
		{ width: 960 },
		2000,
	);
	const eng = stage.engravings.at(-1);
	if (!eng) {
		throw new Error('Expected rendered engraving');
	}
	const dy = eng.origin.y;
	const slurs = rendered
		.getElements()
		.markings()
		.filter((m) => m.getKind() === 'slur')
		.map((m) => m.rect);
	return {
		slurs,
		word(text: string): Rect {
			const op = eng.ops.find(
				(o) => o.call.kind === 'fillText' && o.call.text === text,
			);
			if (!op?.bounds) {
				throw new Error(`Expected rendered words "${text}"`);
			}
			return op.bounds.translate(0, dy);
		},
	};
}
