import type { MDocument } from '@stringsync/mdom';
import {
	BRAVURA_COMMON_RANGE,
	BRAVURA_COMMON_URL,
	BRAVURA_REST_RANGE,
	BRAVURA_URL,
} from './bravura-url';
import { BrowserIdleScheduler } from './browser-idle-scheduler';
import { type Config, type ConfigInput, resolveConfig } from './config';
import { DefaultFontLoader } from './default-font-loader';
import { DefaultImageLoader } from './default-image-loader';
import { DefaultScoreParser } from './default-score-parser';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ElementFactory } from './element-factory';
import { GapInserter } from './gap-inserter';
import { Gaps } from './gaps';
import { Ink } from './ink';
import type { Score } from './score';
import { ScoreEngraver } from './score-engraver';
import { ScoreReader } from './score-reader';
import { ScoreRenderer } from './score-renderer';
import type { ScoreSnapshot } from './score-snapshot';
import { SequenceFactory } from './sequence-factory';
import { SnapshotReader } from './snapshot-reader';
import { Stage } from './stage';

/*
 * Render a MusicXML score into a container: parse text or a compressed .mxl Blob, or reuse an
 * editor-owned MDocument, which is never edited: its gaps must name measures already in it. A
 * ScoreSnapshot (Score.snapshot) skips parsing, layout and drawing and brings its own gaps
 * (config.gaps is ignored); one recorded by another snapshot version or with a different
 * engraving config throws SnapshotMismatchError before the container is touched.
 * Build the stage inside the div, lay the score out, and draw it onto the stage's
 * managed canvas. The caller never sees the canvas: only the returned Score, which owns the DOM
 * and is the handle for events/decorations/layers (and dispose).
 *
 * This and renderLive are the composition root: it merges the caller's partial config over the defaults and wires
 * the production classes into a ScoreRenderer. No logic lives here, so a change to how the score
 * is built belongs in one of those classes rather than in this function.
 */
export function render(
	input: string | Blob | MDocument | ScoreSnapshot,
	container: HTMLDivElement,
	config?: ConfigInput,
): Promise<Score> {
	const resolved = resolveConfig(config);
	const reader = new ScoreReader(new DynamicGlyphs());
	const gaps = new Gaps(resolved.gaps, new GapInserter(reader));
	// Before the stage touches the container. A snapshot's gaps were placed when it was
	// recorded, so config.gaps is ignored for one, and the rest of its config must match.
	if (SnapshotReader.isSnapshot(input)) {
		new SnapshotReader(resolved).check(input);
	} else {
		gaps.check(input);
	}
	return renderer(resolved, reader, gaps, container).render(input);
}

/*
 * Render an editor-owned MDocument that stays on screen while it is edited: the returned Score
 * is the one handle for the document's life. Each edit, undo or redo (through
 * `document.history`) shows the document's new render on the same stage, in the same
 * notification, with no DOM torn down, so the scroll position holds and nothing flashes. A
 * render is kept for each history step it showed (the last LIVE_RENDER_CAPACITY of them), so
 * undo and redo back to one show it again with no layout or engraving. Cursors and editing
 * controllers made on the Score follow each swap; elements, the timeline and pages read before
 * a `render` event belong to the render it replaced. Engraved whole: config.progressive is
 * ignored. The document must change only through its history, which renderLive follows.
 */
export function renderLive(
	document: MDocument,
	container: HTMLDivElement,
	config?: ConfigInput,
): Promise<Score> {
	const resolved = resolveConfig(config);
	const pipeline = () => {
		const reader = new ScoreReader(new DynamicGlyphs());
		return { reader, gaps: new Gaps(resolved.gaps, new GapInserter(reader)) };
	};
	const { reader, gaps } = pipeline();
	gaps.check(document);
	// Each engraving of the edited document reads it afresh: a reader caches what it read.
	return renderer(resolved, reader, gaps, container).renderLive(
		document,
		() => {
			const fresh = pipeline();
			return ScoreEngraver.create(
				resolved,
				fresh.reader,
				fresh.gaps,
				new ElementFactory(),
				new SequenceFactory(fresh.reader, fresh.gaps),
			);
		},
	);
}

/* The production ScoreRenderer for a container, its stage built inside it. */
function renderer(
	resolved: Config,
	reader: ScoreReader,
	gaps: Gaps,
	container: HTMLDivElement,
): ScoreRenderer {
	// Scale-to-fit + center by default for a system-stacked layout that isn't a horizontal scroll
	// box: the score is engraved once at its reference width, then shrunk to fit a narrower container
	// (never blown up past that width) and centered. A panoramic layout, or one the caller capped into
	// a horizontal scroll box, wants its intrinsic width and to scroll, so it opts out.
	const fit =
		resolved.layout.type !== 'panoramic' &&
		resolved.width == null &&
		resolved.maxWidth == null;
	const stage = new Stage(container, {
		height: resolved.height,
		maxHeight: resolved.maxHeight,
		width: resolved.width,
		maxWidth: resolved.maxWidth,
		backgroundColor: resolved.backgroundColor,
		pixelRatio: resolved.pixelRatio,
		fit,
		scrollContainer: resolved.scrollContainer,
		ink: new Ink(
			resolved.fonts.notation?.color ?? null,
			resolved.fonts.text?.color ?? null,
		),
	});
	const elements = new ElementFactory();
	const sequences = new SequenceFactory(reader, gaps);
	return new ScoreRenderer(
		resolved,
		stage,
		new DefaultFontLoader([
			{ url: BRAVURA_COMMON_URL, unicodeRange: BRAVURA_COMMON_RANGE },
			{ url: BRAVURA_URL, unicodeRange: BRAVURA_REST_RANGE },
		]),
		new DefaultScoreParser(),
		ScoreEngraver.create(resolved, reader, gaps, elements, sequences),
		elements,
		sequences,
		new BrowserIdleScheduler(),
		new DefaultImageLoader(),
	);
}
