import { describe, expect, it } from 'bun:test';
import type { Rect } from 'core/geometry';
import { DefaultScoreParser } from './default-score-parser';
import { renderedScore } from './render-harness';
import { SignatureFold } from './signature-fold';

describe('back-to-back repeat with signature changes', () => {
	it('splits the joined repeat so a clef change clears both repeat barlines and dots', async () => {
		const result = await measureTwoClearance(
			'<clef><sign>F</sign><line>4</line></clef>',
			['clef'],
		);
		expect(result.foundKinds).toEqual(['clef']);
		expect(result.overlaps).toEqual([]);
		expect(result.hasLeftRepeat).toBe(true);
		expect(result.hasRightRepeat).toBe(true);
	});

	it('splits the joined repeat so a key change clears both repeat barlines and dots', async () => {
		const result = await measureTwoClearance('<key><fifths>3</fifths></key>', [
			'key-signature',
		]);
		expect(result.foundKinds).toEqual(['key-signature']);
		expect(result.overlaps).toEqual([]);
		expect(result.hasLeftRepeat).toBe(true);
		expect(result.hasRightRepeat).toBe(true);
	});

	it('splits the joined repeat so a time change clears both repeat barlines and dots', async () => {
		const result = await measureTwoClearance(
			'<time><beats>3</beats><beat-type>4</beat-type></time>',
			['time-signature'],
		);
		expect(result.foundKinds).toEqual(['time-signature']);
		expect(result.overlaps).toEqual([]);
		expect(result.hasLeftRepeat).toBe(true);
		expect(result.hasRightRepeat).toBe(true);
	});

	it('splits the joined repeat so clef, key and time changes clear both repeat barlines and dots', async () => {
		const result = await measureTwoClearance(
			'<key><fifths>3</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef>',
			['clef', 'key-signature', 'time-signature'],
		);
		expect(result.foundKinds).toEqual([
			'clef',
			'key-signature',
			'time-signature',
		]);
		expect(result.overlaps).toEqual([]);
		expect(result.hasLeftRepeat).toBe(true);
		expect(result.hasRightRepeat).toBe(true);
	});

	it('splits across both staves of a grand staff and aligns the forward repeat', async () => {
		const doc = await new DefaultScoreParser().parse(
			repeatBothXml({
				grandStaff: true,
				change:
					'<key><fifths>3</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef number="1"><sign>F</sign><line>4</line></clef>',
			}),
		);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const m2 = score.getParts()[0]?.getMeasures()[1];
		expect(engraving).toBeDefined();
		expect(m2).toBeDefined();
		if (!engraving || !m2) {
			return;
		}
		const staves = m2.getStaves();
		expect(staves.length).toBe(2);
		const m2Sigs = score
			.getElements()
			.markings()
			.filter(
				(m) =>
					m.getMeasure() === m2 &&
					(m.getKind() === 'clef' ||
						m.getKind() === 'key-signature' ||
						m.getKind() === 'time-signature'),
			);
		expect(m2Sigs.length).toBeGreaterThanOrEqual(5);

		const perStaff = staves.map((stave, idx) => {
			const staveSigs = m2Sigs.filter((s) => s.getStaff() === idx + 1);
			const ys = stave.getLineYs();
			const bars = barlineOpsNear(
				engraving,
				m2.rect.x - 30,
				m2.rect.x + 150,
				(ys[0] ?? 0) - 10,
				(ys.at(-1) ?? 0) + 10,
			);
			const overlaps = overlappingPairs(
				staveSigs.map((s) => s.rect),
				bars,
			);
			const sigRight = Math.max(...staveSigs.map((s) => s.rect.right));
			const fwdBars = bars.filter((b) => b.x >= sigRight);
			return {
				overlaps,
				forwardX:
					fwdBars.length > 0 ? Math.min(...fwdBars.map((b) => b.x)) : null,
			};
		});

		expect(perStaff.map((s) => s.overlaps)).toEqual([[], []]);
		expect(perStaff[0]?.forwardX).not.toBeNull();
		expect(perStaff[1]?.forwardX).not.toBeNull();
		expect(
			Math.abs((perStaff[0]?.forwardX ?? 0) - (perStaff[1]?.forwardX ?? 0)),
		).toBeLessThan(1);
	});

	it('keeps signatures clear of the forward repeat across a system break', async () => {
		const doc = await new DefaultScoreParser().parse(
			repeatBothXml({
				systemBreak: true,
				change:
					'<key><fifths>3</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef>',
			}),
		);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const m2 = score.getParts()[0]?.getMeasures()[1];
		const stave = m2?.getStaves()[0];
		expect(engraving).toBeDefined();
		expect(m2).toBeDefined();
		expect(stave).toBeDefined();
		if (!engraving || !m2 || !stave) {
			return;
		}
		const m2Sigs = score
			.getElements()
			.markings()
			.filter(
				(m) =>
					m.getMeasure() === m2 &&
					(m.getKind() === 'clef' ||
						m.getKind() === 'key-signature' ||
						m.getKind() === 'time-signature'),
			);
		expect(m2Sigs.length).toBe(3);
		const ys = stave.getLineYs();
		const bars = barlineOpsNear(
			engraving,
			m2.rect.x - 10,
			m2.rect.x + 150,
			(ys[0] ?? 0) - 10,
			(ys.at(-1) ?? 0) + 10,
		);
		expect(
			overlappingPairs(
				m2Sigs.map((s) => s.rect),
				bars,
			),
		).toEqual([]);
		const sigRight = Math.max(...m2Sigs.map((s) => s.rect.right));
		expect(bars.some((b) => b.x >= sigRight)).toBe(true);
	});

	it('keeps the panoramic signature fold aligned when a back-to-back repeat splits', async () => {
		const doc = await new DefaultScoreParser().parse(
			repeatBothXml({
				change:
					'<key><fifths>3</fifths></key><clef><sign>F</sign><line>4</line></clef>',
			}),
		);
		const { score, stage } = await renderedScore(doc, {
			layout: {
				type: 'panoramic',
				stickySignatures: true,
				scale: 1,
				fitHeight: null,
			},
		});
		const fold = stage.folds.at(-1);
		const engraving = stage.engravings.at(-1);
		const m2 = score.getParts()[0]?.getMeasures()[1];
		const stave = m2?.getStaves()[0];
		expect(fold).toBeInstanceOf(SignatureFold);
		expect(engraving).toBeDefined();
		expect(m2).toBeDefined();
		expect(stave).toBeDefined();
		if (!(fold instanceof SignatureFold) || !engraving || !m2 || !stave) {
			return;
		}
		expect(fold.starts.length).toBe(2);
		expect(fold.starts[1]).toBe(m2.rect.x);
		expect(fold.indexAt(m2.rect.x)).toBe(1);
		const ys = stave.getLineYs();
		const bars = barlineOpsNear(
			engraving,
			m2.rect.x - 30,
			m2.rect.x + 150,
			(ys[0] ?? 0) - 10,
			(ys.at(-1) ?? 0) + 10,
		);
		const m2Sigs = score
			.getElements()
			.markings()
			.filter(
				(m) =>
					m.getMeasure() === m2 &&
					(m.getKind() === 'clef' || m.getKind() === 'key-signature'),
			);
		expect(m2Sigs.length).toBe(2);
		expect(
			overlappingPairs(
				m2Sigs.map((s) => s.rect),
				bars,
			),
		).toEqual([]);
	});

	it('control: keeps the joined :||: barline when no signature changes', async () => {
		const doc = await new DefaultScoreParser().parse(
			repeatBothXml({ change: '' }),
		);
		const { score, stage } = await renderedScore(doc);
		const engraving = stage.engravings.at(-1);
		const m2 = score.getParts()[0]?.getMeasures()[1];
		const stave = m2?.getStaves()[0];
		expect(engraving).toBeDefined();
		expect(m2).toBeDefined();
		expect(stave).toBeDefined();
		if (!engraving || !m2 || !stave) {
			return;
		}
		const ys = stave.getLineYs();
		const bars = barlineOpsNear(
			engraving,
			m2.rect.x - 30,
			m2.rect.x + 40,
			(ys[0] ?? 0) - 10,
			(ys.at(-1) ?? 0) + 10,
		);
		const hasLeftSide = bars.some((b) => b.x < m2.rect.x - 2);
		const hasRightSide = bars.some((b) => b.right > m2.rect.x + 2);
		const maxRight = Math.max(...bars.map((b) => b.right));
		expect(hasLeftSide).toBe(true);
		expect(hasRightSide).toBe(true);
		expect(maxRight - m2.rect.x).toBeLessThan(20);
	});
});

type ScoreOptions = {
	change: string;
	grandStaff?: boolean;
	systemBreak?: boolean;
};

function repeatBothXml({
	change,
	grandStaff = false,
	systemBreak = false,
}: ScoreOptions): string {
	const m1Attrs = grandStaff
		? `<divisions>4</divisions><staves>2</staves>
			<key><fifths>0</fifths></key>
			<time><beats>4</beats><beat-type>4</beat-type></time>
			<clef number="1"><sign>G</sign><line>2</line></clef>
			<clef number="2"><sign>F</sign><line>4</line></clef>`
		: `<divisions>4</divisions>
			<key><fifths>0</fifths></key>
			<time><beats>4</beats><beat-type>4</beat-type></time>
			<clef><sign>G</sign><line>2</line></clef>`;
	const m1Notes = grandStaff
		? `<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
			<backup><duration>16</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type><staff>2</staff></note>`
		: `<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>`;
	const m2Notes = grandStaff
		? `<note><pitch><step>C</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>
			<backup><duration>12</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>12</duration><voice>2</voice><type>half</type><dot/><staff>2</staff></note>`
		: `<note><pitch><step>C</step><octave>3</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><dot/></note>`;

	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
	<part id="P1">
		<measure number="1">
			<attributes>${m1Attrs}</attributes>
			${m1Notes}
			<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
		</measure>
		<measure number="2">
			${systemBreak ? '<print new-system="yes"/>' : ''}
			<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>
			${change ? `<attributes>${change}</attributes>` : ''}
			${m2Notes}
			<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>
		</measure>
	</part>
</score-partwise>`;
}

async function measureTwoClearance(
	change: string,
	kinds: readonly string[],
): Promise<{
	foundKinds: string[];
	overlaps: Array<[Rect, Rect]>;
	hasLeftRepeat: boolean;
	hasRightRepeat: boolean;
}> {
	const doc = await new DefaultScoreParser().parse(repeatBothXml({ change }));
	const { score, stage } = await renderedScore(doc);
	const engraving = stage.engravings.at(-1);
	const m2 = score.getParts()[0]?.getMeasures()[1];
	const stave = m2?.getStaves()[0];
	if (!engraving || !m2 || !stave) {
		return {
			foundKinds: [],
			overlaps: [],
			hasLeftRepeat: false,
			hasRightRepeat: false,
		};
	}
	const m2Markings = score
		.getElements()
		.markings()
		.filter(
			(marking) =>
				marking.getMeasure() === m2 && kinds.includes(marking.getKind()),
		);
	const ys = stave.getLineYs();
	const barlines = barlineOpsNear(
		engraving,
		m2.rect.x - 30,
		m2.rect.x + 150,
		(ys[0] ?? 0) - 10,
		(ys.at(-1) ?? 0) + 10,
	);
	const sigLeft = Math.min(...m2Markings.map((m) => m.rect.x));
	const sigRight = Math.max(...m2Markings.map((m) => m.rect.right));
	return {
		foundKinds: m2Markings.map((m) => m.getKind()).sort(),
		overlaps: overlappingPairs(
			m2Markings.map((m) => m.rect),
			barlines,
		),
		hasLeftRepeat: barlines.some((b) => b.right <= sigLeft),
		hasRightRepeat: barlines.some((b) => b.x >= sigRight),
	};
}

function barlineOpsNear(
	engraving: {
		origin: { x: number; y: number };
		ops: readonly {
			element?: { kind: string };
			bounds: Rect | null;
		}[];
	},
	xMin: number,
	xMax: number,
	yMin: number,
	yMax: number,
): Rect[] {
	const result: Rect[] = [];
	for (const op of engraving.ops) {
		if (op.element?.kind !== 'stavebarline' || !op.bounds) {
			continue;
		}
		const b = op.bounds.translate(engraving.origin.x, engraving.origin.y);
		if (b.right >= xMin && b.x <= xMax && b.bottom >= yMin && b.y <= yMax) {
			result.push(b);
		}
	}
	return result;
}

function overlappingPairs(
	sigs: readonly Rect[],
	bars: readonly Rect[],
): Array<[Rect, Rect]> {
	const pairs: Array<[Rect, Rect]> = [];
	for (const sig of sigs) {
		for (const bar of bars) {
			if (
				sig.x < bar.right &&
				sig.right > bar.x &&
				sig.y < bar.bottom &&
				sig.bottom > bar.y
			) {
				pairs.push([sig, bar]);
			}
		}
	}
	return pairs;
}
