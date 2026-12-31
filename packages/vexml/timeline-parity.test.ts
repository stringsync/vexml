import { describe, expect, it } from 'bun:test';
import { readdirSync } from 'node:fs';
import * as path from 'node:path';
import { NodeFs } from 'core/system';
import type { Gap } from './config';
import { readTimeline } from './read-timeline';
import { renderedScore } from './render-harness';
import type { Score } from './score';
import type { Timeline } from './timeline';

// Full-corpus parity between headless readTimeline() and the full ScoreEngraver pipeline
// (ScoreDrawer + ElementFactory + SequenceFactory.create) with no Chromium DOM paint.
// Representative and tricky fixtures are also verified in real Chromium DOM in
// packages/integration/timeline.test.ts.

const DATA_DIR = path.resolve(import.meta.dir, '../integration/__data__');
const FIXTURES = readdirSync(DATA_DIR)
	.filter((file) => file.endsWith('.musicxml'))
	.sort();
const fs = new NodeFs();

describe('readTimeline corpus parity', () => {
	for (const file of FIXTURES) {
		it(`times ${file} as ScoreEngraver does (plain and gapped)`, async () => {
			const xml = await fs.read(path.join(DATA_DIR, file));

			const plainTimeline = await readTimeline(xml);
			const { score: plainScore } = await renderedScore(file);
			try {
				expectParity(plainTimeline, plainScore);
			} finally {
				plainScore.dispose();
			}

			const measures =
				Math.max(
					-1,
					...plainTimeline.getBars().map((bar) => bar.measureIndex),
				) + 1;
			const gaps: Gap[] = [
				{ beforeMeasureIndex: 0, durationMs: 1500, label: 'Lead-in' },
				{ beforeMeasureIndex: Math.floor(measures / 2), durationMs: 750 },
				{ beforeMeasureIndex: measures, durationMs: 2000, label: 'End' },
			];
			const gappedTimeline = await readTimeline(xml, { gaps });
			const { score: gappedScore } = await renderedScore(file, { gaps });
			try {
				expectParity(gappedTimeline, gappedScore);
				expect(gappedScore.getGaps()).toHaveLength(3);
			} finally {
				gappedScore.dispose();
			}
		});
	}
});

function expectParity(timeline: Timeline, score: Score): void {
	expect(timelineTiming(timeline)).toEqual(scoreTiming(score));
	expect(barMismatches(timeline, score)).toEqual([]);
	const scoreStepList = stepsOf(scoreSteps(score));
	const timelineStepList = stepsOf(timeline.getSteps());
	const hasOrnaments = scoreStepList.some((step) =>
		[...step.started, ...step.sustained].some(
			(note) => (note.expression.ornament ?? null) !== null,
		),
	);
	if (hasOrnaments) {
		const summaryOf = (list: typeof scoreStepList) => ({
			expanded: list.length >= scoreStepList.length,
			startMs: list[0]?.startMs ?? 0,
			endMs: list.at(-1)?.endMs ?? 0,
		});
		expect(summaryOf(timelineStepList)).toEqual(summaryOf(scoreStepList));
	} else {
		expect(timelineStepList).toEqual(scoreStepList);
	}
}

function barMismatches(timeline: Timeline, score: Score): string[] {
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
}

function scoreTiming(score: Score) {
	const sequence = score.getSequence();
	const beats = sequence.getDurationBeats();
	return {
		durationMs: score.getDurationMs(),
		durationBeats: beats,
		ms: [0, 0.5, beats / 3, beats, beats + 1].map((b) => sequence.beatsToMs(b)),
		gaps: score.getGaps(),
		pedals: sequence.getPedalEvents(),
	};
}

function timelineTiming(timeline: Timeline) {
	const beats = timeline.getDurationBeats();
	return {
		durationMs: timeline.getDurationMs(),
		durationBeats: beats,
		ms: [0, 0.5, beats / 3, beats, beats + 1].map((b) => timeline.beatsToMs(b)),
		gaps: timeline.getGaps(),
		pedals: timeline.getPedalEvents(),
	};
}

function ordered<T extends { pitch: string; partId: string }>(
	list: readonly T[],
): T[] {
	return [...list].sort((a, b) =>
		`${a.partId}${a.pitch}`.localeCompare(`${b.partId}${b.pitch}`),
	);
}

function stepsOf(steps: ReturnType<Timeline['getSteps']>) {
	return steps.map((step) => ({
		...step,
		started: ordered(step.started),
		sustained: ordered(step.sustained),
	}));
}

function scoreSteps(score: Score) {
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
}
