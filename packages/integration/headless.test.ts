import { describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import type { ConfigInput, ScoreSnapshot } from '@stringsync/vexml';
import { createSnapshot } from '@stringsync/vexml/headless';
import type { VexmlContext } from '@vexml/renderer';
import { testing } from './setup';

// createSnapshot engraves with no DOM, measuring text on @napi-rs/canvas with the same font
// files the browser draws in. Its text metrics differ a little from the browser's (Linux
// Chromium hints them to whole px), so its snapshot renders a near copy of the page's own
// render: the same notes, measures and timeline, each box within a few px, under a baseline of
// its own.

const FONT_DIR = path.resolve(import.meta.dir, '../vex/fonts');
const FONTS = ['Light', 'Regular', 'SemiBold'].map((weight) => ({
	family: 'Source Sans 3',
	source: path.join(FONT_DIR, `SourceSans3-${weight}.ttf`),
}));

describe('createSnapshot', () => {
	it.concurrent('engraves score_amazing_grace with no DOM', async () => {
		const { image, result } = await headless('score_amazing_grace.musicxml');
		expectNearCopy(result);
		expect(image).toMatchScreenshot('headless_amazing_grace.png');
	});

	it.concurrent('engraves score_schubert_gute_nacht with no DOM', async () => {
		const { image, result } = await headless(
			'score_schubert_gute_nacht.musicxml',
		);
		expectNearCopy(result);
		expect(image).toMatchScreenshot('headless_schubert_gute_nacht.png');
	});

	it.concurrent('colors notes from their outlines', async () => {
		const snapshot = await snapshotOf('score_amazing_grace.musicxml');
		const { image, result } = await testing.eval(
			'note.musicxml',
			{},
			colorHeadless,
			{ arg: snapshot },
		);
		expect(result).toBeGreaterThan(0);
		expect(image).toMatchScreenshot('headless_colored_amazing_grace.png');
	});
});

// The same elements and timeline, every box within DRIFT px of the full render's. Metrics a
// little off shift a long score a few px by its last systems.
const DRIFT = 15;
function expectNearCopy({ full, replayed }: Replayed) {
	expect(replayed.pitches).toEqual(full.pitches);
	expect(replayed.durationMs).toBe(full.durationMs);
	expect(replayed.steps).toBe(full.steps);
	expect(replayed.rects).toHaveLength(full.rects.length);
	const drift = replayed.rects.map((rect, i) =>
		Math.max(...rect.map((n, k) => Math.abs(n - (full.rects[i]?.[k] ?? n)))),
	);
	expect(Math.max(0, ...drift)).toBeLessThanOrEqual(DRIFT);
}

type Summary = {
	pitches: (string | null)[];
	rects: number[][];
	durationMs: number;
	steps: number;
};
type Replayed = { full: Summary; replayed: Summary };

const snapshots = new Map<string, Promise<ScoreSnapshot>>();

function snapshotOf(
	file: string,
	config: ConfigInput = {},
): Promise<ScoreSnapshot> {
	const key = `${file}:${JSON.stringify(config)}`;
	let pending = snapshots.get(key);
	if (!pending) {
		pending = (async () =>
			createSnapshot(await testing.fixture(file), createCanvas(1, 1), {
				config,
				fonts: FONTS,
				fontRegistry: GlobalFonts,
			}))();
		snapshots.set(key, pending);
	}
	return pending;
}

async function headless(file: string, config: ConfigInput = {}) {
	const snapshot = await snapshotOf(file, config);
	return testing.eval(file, config, replayHeadless, {
		arg: { snapshot, config },
	});
}

// Runs in the page, so it's self-contained: eval serializes it, and nothing outside it exists there.
async function replayHeadless(
	{ score, container, render }: VexmlContext,
	{ snapshot, config }: { snapshot: ScoreSnapshot; config: ConfigInput },
): Promise<Replayed> {
	const box = (r: { x: number; y: number; w: number; h: number }) => [
		r.x,
		r.y,
		r.w,
		r.h,
	];
	const summarize = (s: typeof score) => ({
		pitches: s
			.getElements()
			.notes()
			.map((note) => note.getPitch()),
		rects: [
			...s
				.getElements()
				.notes()
				.map((note) => box(note.rect)),
			...s
				.getElements()
				.measureBoxes()
				.map((b) => box(b.rect)),
		],
		durationMs: s.getDurationMs(),
		steps: s.getSequence().length,
	});
	const full = summarize(score);
	score.dispose();
	const replayed = await render(snapshot, container, {
		...config,
		fonts: {
			notation: { family: 'Bravura' },
			text: { family: 'Source Sans 3' },
		},
	});
	return { full, replayed: summarize(replayed) };
}

// Runs in the page, so it's self-contained. Each notehead and fret restamps from its outline.
async function colorHeadless(
	{ score, container, render }: VexmlContext,
	snapshot: ScoreSnapshot,
): Promise<number> {
	score.dispose();
	const replayed = await render(snapshot, container, {
		fonts: {
			notation: { family: 'Bravura' },
			text: { family: 'Source Sans 3' },
		},
	});
	const targets = replayed
		.getElements()
		.notes()
		.map((note) => note.getTabPosition() ?? note);
	for (const target of targets) {
		target.color.on('#2962ff');
	}
	return targets.length;
}
