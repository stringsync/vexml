import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Measures, barlines, pickups and repeats.
 *
 * The render-*.test.ts suites split vexml's screenshot cases by MusicXML domain, so bun runs
 * the files in parallel and `vex test <name>` reaches one case fast. Each case is one small
 * fixture proving one concept, ordered by increasing rendering complexity.
 *
 * lilypond_* and OSMD names in the comments refer to the upstream corpora these fixtures were
 * cut from (the Unofficial MusicXML Test Suite and OpenSheetMusicDisplay's test files).
 *
 * A new case's first `vex test` run WILL pass (the screenshot becomes its own baseline): review
 * the image, then accept it with `vex test <name> --update`.
 *
 * A stave with no <clef> engraves as treble and a part with no <time> opens in 4/4, so many
 * minimal fixtures show both; only <senza-misura> gives a blank meter (time_senza_misura).
 */

describe('render measures-repeats', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// Multi-stave barlines drawn by stave connectors, with a final thin-thick end barline.
	it.concurrent('renders measures_end_barline.png', async () => {
		expect(
			await testing.render('measures_end_barline.musicxml'),
		).toMatchScreenshot('measures_end_barline.png');
	});

	// An explicit right <barline> with <bar-style>light-light</bar-style>.
	it.concurrent('renders measures_light_light.png', async () => {
		expect(
			await testing.render('measures_light_light.musicxml'),
		).toMatchScreenshot('measures_light_light.png');
	});

	// The whole non-repeat <bar-style> vocabulary, one style per measure. See also bar_lines.xml.
	it.concurrent('renders barline_styles.png', async () => {
		expect(await testing.render('barline_styles.musicxml')).toMatchScreenshot(
			'barline_styles.png',
		);
	});

	// Multi-stave barline styles: dotted, dashed, heavy*, tick, short, and none without solid overdraw.
	it.concurrent('renders barline_styles_multi_stave.png', async () => {
		expect(
			await testing.render('barline_styles_multi_stave.musicxml'),
		).toMatchScreenshot('barline_styles_multi_stave.png');
	});

	// <barline> segno, coda, wavy-line, and middle-barline fermatas anchored at their barlines.
	it.concurrent('renders barline_navigation.png', async () => {
		expect(
			await testing.render('barline_navigation.musicxml'),
		).toMatchScreenshot('barline_navigation.png');
	});

	// <barline location="middle">: a dotted divider mid-measure, spaced like a note, not splitting numbering.
	// TODO: rides the first voice only; a multi-voice measure could place it early.
	it.concurrent('renders barline_mid_measure.png', async () => {
		expect(
			await testing.render('barline_mid_measure.musicxml'),
		).toMatchScreenshot('barline_mid_measure.png');
	});

	// <measure implicit="yes">: pickups and split measures sized to their music, unnumbered, unpadded.
	// See implicit_pickup_measure_width.xml, pickup_measure_double_rhythm.xml, lilypond_46f-IncompleteMeasures.xml,
	// and lilypond_46e-PickupMeasure-SecondVoiceStartsLater.xml.
	it.concurrent('renders pickup_measure.png', async () => {
		expect(await testing.render('pickup_measure.musicxml')).toMatchScreenshot(
			'pickup_measure.png',
		);
	});

	// Repeat barlines and volta brackets: back-to-back repeats, multi-ending blocks, discontinue, blank-number endings.
	// Brackets clear chord symbols, high notes, accidentals and slurs at one shared height per system.
	it.concurrent('renders repeats.png', async () => {
		expect(await testing.render('repeats.musicxml')).toMatchScreenshot(
			'repeats.png',
		);
	});

	// Repeat barlines across a notation stave and a TAB stave: aligned, unbroken, dots per stave.
	it.concurrent('renders repeats_notation_and_tab.png', async () => {
		expect(
			await testing.render('repeats_notation_and_tab.musicxml'),
		).toMatchScreenshot('repeats_notation_and_tab.png');
	});

	// <repeat direction="backward" times="5"> prints a "5x" label; times="2" or none prints none.
	it.concurrent('renders repeats_multiple_times.png', async () => {
		expect(
			await testing.render('repeats_multiple_times.musicxml'),
		).toMatchScreenshot('repeats_multiple_times.png');
	});

	// One measure opening and closing its own repeat.
	it.concurrent('renders repeats_single_measure.png', async () => {
		expect(
			await testing.render('repeats_single_measure.musicxml'),
		).toMatchScreenshot('repeats_single_measure.png');
	});

	// <repeat winged> variants and <ending> end-length and text-x.
	it.concurrent('renders repeats_geometry.png', async () => {
		expect(await testing.render('repeats_geometry.musicxml')).toMatchScreenshot(
			'repeats_geometry.png',
		);
	});

	// Custom <ending> text content and <ending system="only-top|also-top|none"> across parts.
	it.concurrent('renders repeats_ending_system.png', async () => {
		expect(
			await testing.render('repeats_ending_system.musicxml'),
		).toMatchScreenshot('repeats_ending_system.png');
	});

	// A repeat block nested inside another, each with its own two endings.
	// See also lilypond_45e-Repeats-Nested-Alternatives.xml.
	it.concurrent('renders repeats_nested.png', async () => {
		expect(await testing.render('repeats_nested.musicxml')).toMatchScreenshot(
			'repeats_nested.png',
		);
	});

	// config.gaps: a labeled, filled leading edge gap and a plain mid gap, skipped by measure numbering.
	it.concurrent('renders measures_gap.png', async () => {
		expect(
			await testing.render('measures_two.musicxml', {
				measureNumbering: 'every',
				gaps: [
					{
						beforeMeasureIndex: 0,
						durationMs: 5000,
						label: 'What are pitches?',
						minWidth: 250,
						style: { fill: 'rgba(255, 255, 255, 0.65)' },
					},
					{ beforeMeasureIndex: 1, durationMs: 2000 },
				],
			}),
		).toMatchScreenshot('measures_gap.png');
	});

	// config.gaps: a leading labeled gap with fill and border before a grand staff, open toward the brace.
	it.concurrent('renders measures_gap_grand_staff.png', async () => {
		expect(
			await testing.render('clef_treble_bass.musicxml', {
				gaps: [
					{
						beforeMeasureIndex: 0,
						durationMs: 3000,
						label: 'Intro',
						minWidth: 150,
						style: { fill: '#f2f2f2', border: '#d9d9d9' },
					},
				],
			}),
		).toMatchScreenshot('measures_gap_grand_staff.png');
	});

	// config.gaps before the first and after the last measure, drawn as labeled boxes outside the staves.
	it.concurrent('renders measures_gap_edges.png', async () => {
		const style = { fill: '#f2f2f2', border: '#d9d9d9' };
		expect(
			await testing.render('tab_notation_durations.musicxml', {
				gaps: [
					{
						beforeMeasureIndex: 0,
						durationMs: 26000,
						label: '0:26',
						minWidth: 100,
						style,
					},
					{
						beforeMeasureIndex: 4,
						durationMs: 4000,
						label: '50:36',
						minWidth: 100,
						style,
					},
				],
			}),
		).toMatchScreenshot('measures_gap_edges.png');
	});
});
