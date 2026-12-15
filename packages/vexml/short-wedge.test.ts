import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('a short hairpin between dynamics', () => {
	it('gets room for a readable diminuendo between neighbouring notes', async () => {
		const { dynamics, hairpins } = await lastBar(
			dynamic('mp') +
				wedge('diminuendo') +
				note('E', 'eighth', 2) +
				wedge('stop') +
				dynamic('p') +
				note('G', 'eighth', 2) +
				sixteenths(12),
		);
		const [mp, p] = dynamics;
		const [hairpin] = hairpins;
		if (!mp || !p || !hairpin) {
			throw new Error('Missing a dynamic or the hairpin');
		}
		expect(hairpin.w).toBeGreaterThanOrEqual(MIN_WEDGE);
		expect(hairpin.x).toBeGreaterThanOrEqual(mp.x + mp.w);
		expect(hairpin.x + hairpin.w).toBeLessThanOrEqual(p.x);
	});

	it('gets room for a crescendo the same way', async () => {
		const { dynamics, hairpins } = await lastBar(
			dynamic('p') +
				wedge('crescendo') +
				note('E', 'eighth', 2) +
				wedge('stop') +
				dynamic('mf') +
				note('G', 'eighth', 2) +
				sixteenths(12),
		);
		const [p, mf] = dynamics;
		const [hairpin] = hairpins;
		if (!p || !mf || !hairpin) {
			throw new Error('Missing a dynamic or the hairpin');
		}
		expect(hairpin.w).toBeGreaterThanOrEqual(MIN_WEDGE);
		expect(hairpin.x + hairpin.w).toBeLessThanOrEqual(mf.x);
	});

	it('gets room for a sub-beat span inside one note', async () => {
		const { dynamics, hairpins } = await lastBar(
			dynamic('mp') +
				wedge('diminuendo') +
				wedge('stop', 1) +
				dynamic('p', 1) +
				note('E', 'quarter', 4) +
				sixteenths(12),
		);
		const [mp, p] = dynamics;
		const [hairpin] = hairpins;
		if (!mp || !p || !hairpin) {
			throw new Error('Missing a dynamic or the hairpin');
		}
		expect(hairpin.w).toBeGreaterThanOrEqual(MIN_WEDGE);
		expect(hairpin.x + hairpin.w).toBeLessThanOrEqual(p.x);
	});

	it('leaves a bar that already has room at its own width', async () => {
		const wide = (withWedge: boolean) =>
			lastBar(
				dynamic('mp') +
					(withWedge ? wedge('diminuendo') : '') +
					note('E', 'quarter', 4).repeat(3) +
					(withWedge ? wedge('stop') : '') +
					dynamic('p') +
					note('G', 'quarter', 4),
			);
		const [marked, plain] = await Promise.all([wide(true), wide(false)]);
		expect(marked.measure.w).toBe(plain.measure.w);
		expect(marked.hairpins[0]?.w).toBeGreaterThan(MIN_WEDGE);
	});

	it('keeps a wedge that starts and stops on one note suppressed', async () => {
		const bar = (withWedge: boolean) =>
			lastBar(
				dynamic('mp') +
					(withWedge ? wedge('diminuendo') + wedge('stop') : '') +
					dynamic('p') +
					note('E', 'eighth', 2) +
					note('G', 'eighth', 2) +
					sixteenths(12),
			);
		const [marked, plain] = await Promise.all([bar(true), bar(false)]);
		expect(marked.hairpins).toEqual([]);
		expect(marked.measure.w).toBe(plain.measure.w);
	});
});

const MIN_WEDGE = 30;

const note = (step: string, type: string, duration: number) =>
	`<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;
const direction = (inner: string, offset?: number) =>
	`<direction placement="below"><direction-type>${inner}</direction-type>${offset === undefined ? '' : `<offset>${offset}</offset>`}</direction>`;
const dynamic = (mark: string, offset?: number) =>
	direction(`<dynamics><${mark}/></dynamics>`, offset);
const wedge = (type: string, offset?: number) =>
	direction(`<wedge type="${type}"/>`, offset);
const sixteenths = (count: number) => note('G', '16th', 1).repeat(count);

const BARS = 7;

// A short score stretches its only system; enough bars leave the last one at its natural width.
const score = (bar: string) =>
	`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note('C', 'whole', 16)}</measure>${Array.from({ length: BARS - 1 }, (_, i) => `<measure number="${i + 2}">${bar}</measure>`).join('')}</part></score-partwise>`;

const lastBar = async (bar: string) => {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(score(bar)),
	);
	const marks = rendered
		.getElements()
		.markings()
		.filter((m) => m.getMeasure().getIndex() === BARS - 1);
	const dynamics = marks
		.filter((m) => m.getKind() === 'dynamic')
		.map((m) => m.rect)
		.sort((a, b) => a.x - b.x);
	const hairpins = marks
		.filter((m) => m.getKind() === 'hairpin')
		.map((m) => m.rect);
	const measure = rendered.getElements().measures()[BARS - 1]?.rect;
	if (!measure) {
		throw new Error('Missing the last bar');
	}
	return { dynamics, hairpins, measure };
};
