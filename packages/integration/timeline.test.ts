import { describe, expect, it } from 'bun:test';
import type { VexmlContext } from '@vexml/renderer';
import { testing } from './setup';

// readTimeline times a score without laying it out or drawing it, and must report exactly
// what the rendered Score does for the same document and gaps. Full-corpus parity across
// every __data__/*.musicxml fixture runs headlessly against ScoreEngraver in
// packages/vexml/timeline-parity.test.ts; this file checks representative scores and tricky
// timing/engraving fixtures in real Chromium DOM (plain and with inserted gaps).

describe('readTimeline', () => {
	for (const file of chromiumFixtures()) {
		it.concurrent(`times ${file} as the render does`, async () => {
			const xml = await testing.fixture(file);
			const result = await testing.inspect(file, {}, compare, { arg: xml });
			expect(result.plain.timeline).toEqual(result.plain.score);
			expect(result.plain.mismatches).toEqual([]);
			expect(result.plain.steps).toEqual(result.plain.expectedSteps);
			expect(result.gapped.timeline).toEqual(result.gapped.score);
			expect(result.gapped.mismatches).toEqual([]);
			expect(result.gapped.steps).toEqual(result.gapped.expectedSteps);
			expect(result.gapped.score.gaps).toHaveLength(3);
		});
	}

	it.concurrent('splits a measure repeated back to back into two bars', async () => {
		const file = 'repeats_single_measure.musicxml';
		const xml = await testing.fixture(file);
		const result = await testing.inspect(file, {}, compare, { arg: xml });
		// 90 bpm: a 4/4 bar is 2667 ms, and the middle measure plays twice.
		expect(
			result.plain.bars.map((bar) => [
				bar.measureIndex,
				Math.round(bar.startMs),
				Math.round(bar.endMs),
			]),
		).toEqual([
			[0, 0, 2667],
			[1, 2667, 5333],
			[1, 5333, 8000],
			[2, 8000, 10667],
		]);
	});

	it.concurrent('follows D.S. al Coda: back to the segno, then on to the coda', async () => {
		const file = 'navigation.musicxml';
		const xml = await testing.fixture(file);
		const result = await testing.inspect(file, {}, compare, { arg: xml });
		expect(result.plain.bars.map((bar) => bar.measureIndex)).toEqual([
			0, 1, 2, 0, 1, 3, 4,
		]);
	});

	it.concurrent('times an MDocument with insertGaps gaps, leaving it unedited', async () => {
		const xml = await testing.fixture('repeats.musicxml');
		const result = await testing.inspect(
			'note.musicxml',
			{},
			async (context, xml) => {
				const { MDOMParser, readTimeline, insertGaps, render, container } =
					context;
				const document = new MDOMParser().parseFromString(xml);
				const count = () => document.score.parts[0]?.measures.length ?? 0;
				const before = count();
				const plain = await readTimeline(document);
				const unedited = count() === before;
				const bars = plain.getBars().length;
				const inserted = insertGaps(document, [
					{ beforeBarIndex: 0 },
					{ beforeBarIndex: bars },
				]);
				const gaps = inserted.map((measure, i) => ({
					measure,
					durationMs: 1000 + i * 500,
					label: `gap ${i}`,
				}));
				const timeline = await readTimeline(document, { gaps });
				context.score.dispose();
				const score = await render(document, container, {
					gaps,
					fonts: {
						notation: { family: 'Bravura' },
						text: { family: 'Source Sans 3' },
					},
				});
				return {
					unedited,
					timeline: {
						durationMs: timeline.getDurationMs(),
						gaps: timeline.getGaps(),
						bars: timeline.getBars().length,
					},
					score: {
						durationMs: score.getDurationMs(),
						gaps: score.getGaps(),
						bars: bars + 2,
					},
					added: Math.round(timeline.getDurationMs() - plain.getDurationMs()),
				};
			},
			{ arg: xml },
		);
		expect(result.unedited).toBe(true);
		expect(result.timeline).toEqual(result.score);
		expect(result.added).toBe(2500);
	});

	it.concurrent('refuses gaps its input cannot hold', async () => {
		const xml = await testing.fixture('note.musicxml');
		const result = await testing.inspect(
			'note.musicxml',
			{},
			async ({ MDOMParser, readTimeline }, xml) => {
				const document = new MDOMParser().parseFromString(xml);
				const messageOf = async (run: () => Promise<unknown>) => {
					try {
						await run();
						return '';
					} catch (error) {
						return error instanceof Error ? error.message : String(error);
					}
				};
				const measure = document.score.parts[0]?.measures[0];
				return {
					positioned: await messageOf(() =>
						readTimeline(document, {
							gaps: [{ beforeMeasureIndex: 0, durationMs: 1000 }],
						}),
					),
					named: measure
						? await messageOf(() =>
								readTimeline(xml, { gaps: [{ measure, durationMs: 1000 }] }),
							)
						: 'no measure',
				};
			},
			{ arg: xml },
		);
		expect(result).toEqual({
			positioned:
				'render: gaps for an MDocument must name measures in it (see insertGaps)',
			named: 'render: a gap naming a measure needs its MDocument as input',
		});
	});
});

// Runs in the page, so it's self-contained: eval serializes it, and nothing outside it exists there.
async function compare(context: VexmlContext, xml: string) {
	const { readTimeline, render, container } = context;
	type Timeline = Awaited<ReturnType<typeof readTimeline>>;
	// The Score has steps, not bars. Each bar must hold exactly the steps of its pass: contiguous
	// bars from 0 to the duration, every step inside one bar of its own measure, and a bar's first
	// step starting exactly where the bar does. The Score only marks a boundary where a drawn
	// note starts or ends, so silence is excused: a bar opening on an undrawn rest (a tab stave's)
	// has its first step late, and a silent step can run on into measures with no drawn notes
	// (a multi-measure rest).
	const barMismatches = (timeline: Timeline, score: typeof context.score) => {
		const steps = score.getSequence().getSteps();
		const bars = timeline.getBars();
		const silentAt = (ms: number) =>
			(steps.findLast((step) => step.startMs <= ms)?.active.length ?? 0) === 0;
		const mismatches: string[] = [];
		let s = 0;
		for (const [i, bar] of bars.entries()) {
			const start = bars[i - 1]?.endMs ?? 0;
			if (bar.startMs !== start) {
				mismatches.push(`bar ${i} starts at ${bar.startMs}, not ${start}`);
			}
			const first = steps[s];
			if (
				first &&
				first.startMs < bar.endMs &&
				first.startMs !== bar.startMs &&
				!silentAt(bar.startMs)
			) {
				mismatches.push(`bar ${i}'s first step starts at ${first.startMs}`);
			}
			for (; s < steps.length; s++) {
				const step = steps[s];
				if (!step || step.startMs >= bar.endMs) {
					break;
				}
				if (step.measureIndex !== bar.measureIndex && step.active.length > 0) {
					mismatches.push(`step ${s} is in measure ${step.measureIndex}`);
				}
			}
		}
		if (s !== steps.length) {
			mismatches.push(`steps ${s}+ fall after the last bar`);
		}
		if ((bars.at(-1)?.endMs ?? 0) !== score.getDurationMs()) {
			mismatches.push('the bars end before the score does');
		}
		return mismatches;
	};
	const scoreTiming = (score: typeof context.score) => {
		const sequence = score.getSequence();
		const beats = sequence.getDurationBeats();
		return {
			durationMs: score.getDurationMs(),
			durationBeats: beats,
			ms: [0, 0.5, beats / 3, beats, beats + 1].map((b) =>
				sequence.beatsToMs(b),
			),
			gaps: score.getGaps(),
			pedals: sequence.getPedalEvents(),
		};
	};
	const timelineTiming = (timeline: Timeline) => {
		const beats = timeline.getDurationBeats();
		return {
			durationMs: timeline.getDurationMs(),
			durationBeats: beats,
			ms: [0, 0.5, beats / 3, beats, beats + 1].map((b) =>
				timeline.beatsToMs(b),
			),
			gaps: timeline.getGaps(),
			pedals: timeline.getPedalEvents(),
		};
	};
	// Every step with the pitched notes it starts and sustains, as the Score's sequence classifies
	// them: classify(previous step, this step) on the Score's sequence.
	// Notes sharing a step have no order, so each list is compared sorted.
	const ordered = <T extends { pitch: string; partId: string }>(
		list: readonly T[],
	) =>
		[...list].sort((a, b) =>
			`${a.partId}${a.pitch}`.localeCompare(`${b.partId}${b.pitch}`),
		);
	const stepsOf = (steps: ReturnType<Timeline['getSteps']>) =>
		steps.map((step) => ({
			...step,
			started: ordered(step.started),
			sustained: ordered(step.sustained),
		}));
	const scoreSteps = (score: typeof context.score) => {
		const sequence = score.getSequence();
		const notes = (list: ReturnType<typeof sequence.classify>['started']) =>
			list.flatMap((note) => {
				const pitch = note.getPitch();
				return pitch === null
					? []
					: [
							{
								pitch,
								partId: note.getMeasure().getPart().getId(),
								expression: note.getExpression(),
							},
						];
			});
		return sequence.getSteps().map((step) => {
			const { started, sustained } = sequence.classify(
				step.index === 0 ? null : step.index - 1,
				step.index,
			);
			return {
				startMs: step.startMs,
				endMs: step.endMs,
				started: notes(started),
				sustained: notes(sustained),
			};
		});
	};
	const timed = async (score: typeof context.score, timeline: Timeline) => {
		const scoreStepList = stepsOf(scoreSteps(score));
		const timelineStepList = stepsOf(timeline.getSteps());
		const hasOrnaments = scoreStepList.some((step) =>
			[...step.started, ...step.sustained].some(
				(note) => (note.expression.ornament ?? null) !== null,
			),
		);
		// Scores with ornaments expand sub-notes in readTimeline while keeping Score cursor steps
		// anchored to written notes; compare exact spans for ornamented fixtures and full steps otherwise.
		const summaryOf = (list: typeof scoreStepList) => ({
			expanded: list.length >= scoreStepList.length,
			startMs: list[0]?.startMs ?? 0,
			endMs: list.at(-1)?.endMs ?? 0,
		});
		return {
			score: scoreTiming(score),
			timeline: timelineTiming(timeline),
			bars: timeline.getBars(),
			steps: hasOrnaments ? summaryOf(timelineStepList) : timelineStepList,
			expectedSteps: hasOrnaments ? summaryOf(scoreStepList) : scoreStepList,
			mismatches: barMismatches(timeline, score),
		};
	};

	const plain = await timed(context.score, await readTimeline(xml));

	// The parser reads timewise roots too, which a bare MDOMParser document cannot answer for.
	const measures =
		Math.max(-1, ...plain.bars.map((bar) => bar.measureIndex)) + 1;
	const gaps = [
		{ beforeMeasureIndex: 0, durationMs: 1500, label: 'Lead-in' },
		{ beforeMeasureIndex: Math.floor(measures / 2), durationMs: 750 },
		{ beforeMeasureIndex: measures, durationMs: 2000, label: 'End' },
	];
	context.score.dispose();
	const score = await render(xml, container, {
		gaps,
		fonts: {
			notation: { family: 'Bravura' },
			text: { family: 'Source Sans 3' },
		},
	});
	const gapped = await timed(score, await readTimeline(xml, { gaps }));
	score.dispose();
	return { plain, gapped };
}

function chromiumFixtures(): readonly string[] {
	return [
		'score_amazing_grace.musicxml',
		'score_bach_air.musicxml',
		'score_schubert_gute_nacht.musicxml',
		'score_mozart_string_quartet.musicxml',
		'score_timewise.musicxml',
		'navigation.musicxml',
		'barline_navigation.musicxml',
		'repeats.musicxml',
		'repeats_single_measure.musicxml',
		'repeats_nested.musicxml',
		'repeats_multiple_times.musicxml',
		'repeats_notation_and_tab.musicxml',
		'measure_style.musicxml',
		'tab_bend.musicxml',
		'tab_tie.musicxml',
		'tab_grace.musicxml',
		'tab_notation_rest.musicxml',
		'structure_tab_parts.musicxml',
		'rest_multi_measure.musicxml',
		'rest_multi_measure_symbols.musicxml',
		'pickup_measure.musicxml',
		'blank_page.musicxml',
		'grace_notes.musicxml',
		'grace_after.musicxml',
		'cue_notes.musicxml',
		'swing.musicxml',
		'tempo.musicxml',
		'fermata.musicxml',
		'pedal.musicxml',
		'ornaments.musicxml',
		'tuplet_nested.musicxml',
		'divisions_change.musicxml',
	];
}
