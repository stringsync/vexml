import type { MDocument } from '@stringsync/mdom';
import type { Gap, StaffFilter } from './config';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { ScoreReader } from './score-reader';
import { SequenceFactory } from './sequence-factory';
import type { Timeline } from './timeline';

/** Options for {@link readTimeline}. A `Config` or `ConfigInput` can be passed directly. */
export type ReadTimelineConfig = {
	/** Non-musical gap measures to place in the timeline (see `Config.gaps`). */
	gaps?: Gap[];
	/** Include tablature staves in the timeline (default: true). */
	showTabs?: boolean;
	/** Include standard notation staves in the timeline (default: true). */
	showNotation?: boolean;
	/** Per-part and per-staff visibility filter, matching `Config.staffFilter` (default: null). */
	staffFilter?: StaffFilter | null;
};

/*
 * Read a score's playback timing without rendering it: parse text or a compressed .mxl Blob,
 * or reuse an MDocument (never edited), place `gaps` the way render does, and time it the way
 * the rendered Score's sequence does, skipping layout and drawing. For the same document,
 * gaps and visibility filter, every number equals what render's Score reports.
 */
export async function readTimeline(
	input: string | Blob | MDocument,
	config?: ReadTimelineConfig,
): Promise<Timeline> {
	const reader = new ScoreReader(new DynamicGlyphs());
	const gaps = new Gaps(config?.gaps ?? [], new GapInserter(reader));
	gaps.check(input);
	const document = await new DefaultScoreParser().parse(input);
	if (document.score.parts.length > 0) {
		gaps.resolve(document);
	}
	return new SequenceFactory(reader, gaps).timeline(document.score.parts, {
		showTabs: config?.showTabs ?? true,
		showNotation: config?.showNotation ?? true,
		staffFilter: config?.staffFilter ?? null,
	});
}
