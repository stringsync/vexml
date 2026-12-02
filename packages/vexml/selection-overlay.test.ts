import { describe, expect, it } from 'bun:test';
import { Rect } from 'core/geometry';
import { PILL_HALO_RADIUS } from './constants';
import type { EditingPresentation } from './editing-view';
import { FakeDecorations } from './fake-decorations';
import { FakeLayer } from './fake-layer';
import { FakeViewport } from './fake-viewport';
import { HaloStyle } from './halo-style';
import { Measure } from './measure';
import { MeasureBox } from './measure-box';
import { Note, type NoteKey } from './note';
import { Part } from './part';
import { DEFAULT_NOTE_EXPRESSION } from './playback-expression';
import { SelectionOverlay } from './selection-overlay';
import { System } from './system';
import { Voice } from './voice';

describe('SelectionOverlay', () => {
	const halo = new HaloStyle();

	it('emits 1 merged rounded band for contiguous notes 1, 2, 3 and a deeper fill-only focus halo', () => {
		const { notes } = buildSystem([
			[{ x: 40 }, { x: 100 }, { x: 160 }, { x: 220 }],
		]);
		const [n1, n2, n3] = notes as [Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const fg = new FakeLayer({ kind: 'content' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' }, fg);

		overlay.render(presentation([n1, n2, n3], n3));

		expect(bg.recording.roundRects).toHaveLength(1);
		const band = required(bg.recording.roundRects[0], 'merged band');
		const expected = halo
			.bounds(n1)
			.union(halo.bounds(n2))
			.union(halo.bounds(n3));
		expect(new Rect(band.x, band.y, band.w, band.h)).toEqual(expected);
		expect(band.radius).toBe(PILL_HALO_RADIUS);
		expect(band.style).toBe('#ff2e93');
		expect(band.alpha).toBeCloseTo(0.1);

		// Focus note gets a deeper fill-only circular halo with no stroke outline.
		expect(bg.recording.arcFills).toHaveLength(1);
		expect(
			required(bg.recording.arcFills[0], 'focus halo').alpha,
		).toBeGreaterThan(band.alpha);
		expect(bg.recording.ops.filter((op) => op.startsWith('stroke:'))).toEqual(
			[],
		);
		expect(fg.recording.ops.filter((op) => op.startsWith('stroke:'))).toEqual(
			[],
		);
	});

	it('emits separate non-overlapping halos for non-contiguous notes 1 and 3 without shading note 2', () => {
		const { notes } = buildSystem([[{ x: 40 }, { x: 120 }, { x: 200 }]]);
		const [n1, n2, n3] = notes as [Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const fg = new FakeLayer({ kind: 'content' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' }, fg);

		overlay.render(presentation([n1, n3], n3));

		// No merged band bridging across note 2.
		expect(bg.recording.roundRects).toHaveLength(0);
		expect(bg.recording.fills).toHaveLength(0);

		// Two separate circular halos: soft halo on lone n1, deeper focus halo on lone n3.
		expect(bg.recording.arcFills).toHaveLength(2);
		expect(
			bg.recording.arcFills.map((circle) =>
				overlaps(
					new Rect(
						circle.x - circle.radius,
						circle.y - circle.radius,
						circle.radius * 2,
						circle.radius * 2,
					),
					n2.rect,
				),
			),
		).toEqual([false, false]);
		const n1Circle = required(bg.recording.arcFills[0], 'n1 halo');
		const n3Circle = required(bg.recording.arcFills[1], 'n3 focus halo');
		expect(n3Circle.alpha).toBeGreaterThan(n1Circle.alpha);
	});

	it('shades lone C5 with a circular halo and contiguous E5-F5 with a merged band while leaving D5 unshaded', () => {
		const { notes } = buildSystem([
			[{ x: 40 }, { x: 120 }, { x: 200 }, { x: 260 }],
		]);
		const [c5, d5, e5, f5] = notes as [Note, Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const fg = new FakeLayer({ kind: 'content' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' }, fg);

		overlay.render(presentation([c5, e5, f5], f5));

		// Exactly one merged band for E5-F5, not overlapping D5 or C5.
		expect(bg.recording.roundRects).toHaveLength(1);
		const band = required(bg.recording.roundRects[0], 'E5-F5 band');
		const bandRect = new Rect(band.x, band.y, band.w, band.h);
		expect(bandRect).toEqual(halo.bounds(e5).union(halo.bounds(f5)));
		expect(overlaps(bandRect, d5.rect)).toBe(false);
		expect(overlaps(bandRect, c5.rect)).toBe(false);

		// Circular halos: soft halo on lone C5 + deeper focus halo on F5.
		expect(bg.recording.arcFills).toHaveLength(2);
		const c5Circle = required(bg.recording.arcFills[0], 'C5 halo');
		const f5Circle = required(bg.recording.arcFills[1], 'F5 focus halo');
		expect(c5Circle.x).toBeCloseTo(c5.rect.x + c5.rect.w / 2);
		expect(f5Circle.x).toBeCloseTo(f5.rect.x + f5.rect.w / 2);
		expect(f5Circle.alpha).toBeGreaterThan(c5Circle.alpha);
	});

	it('emits two separate merged bands for two non-contiguous multi-note runs', () => {
		const { notes } = buildSystem([
			[{ x: 40 }, { x: 90 }, { x: 160 }, { x: 230 }, { x: 280 }],
		]);
		const [n1, n2, n3, n4, n5] = notes as [Note, Note, Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' });

		overlay.render(presentation([n1, n2, n4, n5], n5));

		expect(bg.recording.roundRects).toHaveLength(2);
		const [r1, r2] = bg.recording.roundRects.map(
			(r) => new Rect(r.x, r.y, r.w, r.h),
		) as [Rect, Rect];
		expect(r1).toEqual(halo.bounds(n1).union(halo.bounds(n2)));
		expect(r2).toEqual(halo.bounds(n4).union(halo.bounds(n5)));
		expect(overlaps(r1, n3.rect)).toBe(false);
		expect(overlaps(r2, n3.rect)).toBe(false);
	});

	it('keeps a contiguous run merged across a barline on the same system', () => {
		const { notes } = buildSystem([
			[{ x: 40 }, { x: 140 }],
			[{ x: 240 }, { x: 340 }],
		]);
		const [, m1n2, m2n1] = notes as [Note, Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' });

		overlay.render(presentation([m1n2, m2n1], m2n1));

		expect(bg.recording.roundRects).toHaveLength(1);
		const band = required(bg.recording.roundRects[0], 'cross-barline band');
		expect(new Rect(band.x, band.y, band.w, band.h)).toEqual(
			halo.bounds(m1n2).union(halo.bounds(m2n1)),
		);
	});

	it('does not let unselected notes in another voice break a contiguous run', () => {
		const { notes } = buildSystem([
			[
				{ x: 40, voice: '1' },
				{ x: 100, voice: '1' },
				{ x: 160, voice: '1' },
				{ x: 40, y: 70, voice: '2' },
				{ x: 130, y: 70, voice: '2' },
			],
		]);
		const [v1n1, v1n2, v1n3] = notes as [Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' });

		overlay.render(presentation([v1n1, v1n2, v1n3], v1n3));

		expect(bg.recording.roundRects).toHaveLength(1);
		const band = required(bg.recording.roundRects[0], 'voice 1 band');
		expect(new Rect(band.x, band.y, band.w, band.h)).toEqual(
			halo.bounds(v1n1).union(halo.bounds(v1n2)).union(halo.bounds(v1n3)),
		);
	});

	it('treats adjacent chord beats as contiguous even when only one note of a chord is selected', () => {
		const { notes } = buildSystem([
			[
				{ x: 40, y: 40, chord: 1 },
				{ x: 40, y: 60, chord: 1 },
				{ x: 120, y: 50 },
			],
		]);
		const [chordTop, , beat2] = notes as [Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' });

		overlay.render(presentation([chordTop, beat2], beat2));

		expect(bg.recording.roundRects).toHaveLength(1);
		const band = required(bg.recording.roundRects[0], 'chord band');
		expect(new Rect(band.x, band.y, band.w, band.h)).toEqual(
			halo.bounds(chordTop).union(halo.bounds(beat2)),
		);
	});

	it('clears both rounded bands and lone halos when selection is cleared', () => {
		const { notes } = buildSystem([
			[{ x: 40 }, { x: 120 }, { x: 200 }, { x: 260 }],
		]);
		const [c5, , e5, f5] = notes as [Note, Note, Note, Note];
		const bg = new FakeLayer({ kind: 'background' });
		const overlay = new SelectionOverlay(bg, { color: '#ff2e93' });

		overlay.render(presentation([c5, e5, f5], f5));
		overlay.render(presentation([], null));

		const bandBounds = halo.bounds(e5).union(halo.bounds(f5));
		const loneBounds = halo.bounds(c5);
		expect(
			bg.recording.clears.some((c) => {
				const r = new Rect(c.x, c.y, c.w, c.h);
				return (
					r.x <= bandBounds.x &&
					r.right >= bandBounds.right &&
					r.y <= bandBounds.y &&
					r.bottom >= bandBounds.bottom
				);
			}),
		).toBe(true);
		expect(
			bg.recording.clears.some((c) => {
				const r = new Rect(c.x, c.y, c.w, c.h);
				return (
					r.x <= loneBounds.x &&
					r.right >= loneBounds.right &&
					r.y <= loneBounds.y &&
					r.bottom >= loneBounds.bottom
				);
			}),
		).toBe(true);
	});
});

interface NoteSpec {
	x: number;
	y?: number;
	voice?: string;
	stave?: number;
	chord?: number;
}

interface BuildSystemOptions {
	systemIndex?: number;
	part?: Part;
}

function buildSystem(
	measuresSpec: NoteSpec[][],
	opts: BuildSystemOptions = {},
) {
	const viewport = new FakeViewport();
	const decorations = new FakeDecorations();
	const partMeasures: Measure[] = [];
	const part = opts.part ?? new Part(null, 'P1', null, partMeasures);
	const boxes: MeasureBox[] = [];
	const system = new System(
		new Rect(0, 0, 800, 100),
		viewport,
		opts.systemIndex ?? 0,
		boxes,
	);
	const noteLookup = new Map<NoteKey, Note>();
	const tabLookup = new Map<NoteKey, never>();
	const allNotes: Note[] = [];

	for (let m = 0; m < measuresSpec.length; m++) {
		const specs = measuresSpec[m] ?? [];
		const columnMeasures: Measure[] = [];
		const box = new MeasureBox(
			new Rect(m * 200, 20, 200, 60),
			viewport,
			String(m + 1),
			m,
			[],
			system,
			columnMeasures,
		);
		boxes.push(box);

		const voiceKeys = new Map<
			string,
			{ id: string; stave: number; keys: NoteKey[] }
		>();
		const chordGroups = new Map<number, NoteKey[]>();
		const pending: { spec: NoteSpec; key: NoteKey }[] = [];

		for (const spec of specs) {
			const key: NoteKey = {};
			pending.push({ spec, key });
			const voiceId = spec.voice ?? '1';
			const stave = spec.stave ?? 1;
			const bucketKey = `${stave}:${voiceId}`;
			let bucket = voiceKeys.get(bucketKey);
			if (!bucket) {
				bucket = { id: voiceId, stave, keys: [] };
				voiceKeys.set(bucketKey, bucket);
			}
			bucket.keys.push(key);
			if (spec.chord !== undefined) {
				const group = chordGroups.get(spec.chord) ?? [];
				group.push(key);
				chordGroups.set(spec.chord, group);
			}
		}

		const voices = [...voiceKeys.values()].map(
			(v) => new Voice(v.id, v.stave, v.keys, noteLookup),
		);
		const measure = new Measure(
			new Rect(m * 200, 20, 200, 60),
			viewport,
			null,
			String(m + 1),
			m,
			part,
			box,
			voices,
			[],
		);
		columnMeasures.push(measure);
		partMeasures.push(measure);

		for (const { spec, key } of pending) {
			const chord =
				spec.chord !== undefined
					? (chordGroups.get(spec.chord) ?? [key])
					: [key];
			const rect = new Rect(spec.x, spec.y ?? 45, 12, 10);
			const note = new Note({
				key,
				source: null,
				facts: {
					pitch: 'C/5',
					beats: 1,
					articulations: [],
					expression: DEFAULT_NOTE_EXPRESSION,
					grace: false,
					swingExempt: false,
					chordMember: chord.length > 1,
					graces: [],
				},
				rect,
				ink: rect,
				viewport,
				decorations,
				measure,
				chord,
				notes: noteLookup,
				tabs: tabLookup,
				glyph: null,
			});
			noteLookup.set(key, note);
			allNotes.push(note);
		}
	}

	return { system, part, notes: allNotes };
}

function presentation(
	selected: readonly Note[],
	focus: Note | null = selected.at(-1) ?? null,
): EditingPresentation {
	return {
		selected,
		focus,
		caret: null,
		measures: [],
		barline: null,
		structuralFocus: null,
		markings: [],
		marking: null,
		position: null,
	};
}

function overlaps(a: Rect, b: Rect): boolean {
	return a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;
}

function required<T>(value: T | undefined, label: string): T {
	if (value === undefined) {
		throw new Error(`expected ${label}`);
	}
	return value;
}
