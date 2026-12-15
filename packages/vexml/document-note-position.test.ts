import { describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { NodeFs } from 'core/system';
import { DEFAULT_STANDARD_LAYOUT } from './config';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';

describe('document note positions under follow', () => {
	it('keeps every Winterreise note inside its own bar across system breaks', async () => {
		const { score } = await renderedScore(
			'score_schubert_gute_nacht.musicxml',
			{
				layout: {
					...DEFAULT_STANDARD_LAYOUT,
					referenceWidth: 900,
					documentLayout: 'follow',
					honorPageLayout: false,
				},
				crossStaffBeaming: 'outer',
				progressive: false,
			},
		);
		const notes = score
			.getElements()
			.notes()
			.filter((note) => !note.isRest());
		expect(notes.length).toBeGreaterThan(100);
		const outside = notes.filter((note) => {
			const bar = note.getMeasure().getBox().rect;
			return note.rect.x < bar.x || note.rect.right > bar.right;
		});
		expect([
			...new Set(outside.map((note) => note.getMeasure().getNumber())),
		]).toEqual([]);
	});

	it('keeps the authored spacing when the opening matches the document', async () => {
		const curve = await openingGraceSlur(0);
		expect(curve.p0.x).toBeCloseTo(178.5, 0);
		expect(curve.p1.x - curve.p0.x).toBeGreaterThan(60);
	});

	it('keeps a grace slur bowed under a narrower three-flat key', async () => {
		const curve = await openingGraceSlur(-3);
		expect(curve.p1.x - curve.p0.x).toBeGreaterThan(30);
	});

	it('moves the notes clear of a widened five-sharp key so a grace slur keeps its bow', async () => {
		const curve = await openingGraceSlur(5);
		expect(curve.p1.x - curve.p0.x).toBeGreaterThan(30);
	});

	it('moves the notes clear of a widened seven-sharp key so a grace slur keeps its bow', async () => {
		const curve = await openingGraceSlur(7);
		expect(curve.p1.x - curve.p0.x).toBeGreaterThan(30);
	});
});

// Mandoline's opening grace note is slurred to a half note, both placed by default-x
// against a measure that opens with no key signature.
async function openingGraceSlur(fifths: number) {
	const xml = await new NodeFs().read(
		path.resolve(
			import.meta.dir,
			'../integration/__data__/score_debussy_mandoline.musicxml',
		),
	);
	const doc = await new DefaultScoreParser().parse(
		xml.replaceAll('<fifths>0</fifths>', `<fifths>${fifths}</fifths>`),
	);
	const { score } = await renderedScore(doc, {
		layout: {
			...DEFAULT_STANDARD_LAYOUT,
			referenceWidth: 560,
			documentLayout: 'follow',
			honorPageLayout: false,
		},
	});
	const slur = score
		.getElements()
		.markings()
		.find((m) => m.getKind() === 'slur' && m.getMeasure().getIndex() === 0);
	const curve = slur?.getCurve();
	if (!curve) {
		throw new Error('no opening slur');
	}
	return curve;
}
