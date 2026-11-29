import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Whole real-world scores and the measures cut from them.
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
 *
 * Whole real-world scores, engraved end to end at the default 900px reference width. Every
 * case in the other suites is hand-cut to prove one thing; these prove the opposite: that the
 * whole-page path holds up at realistic size. They are the broadest cases, so they get their
 * own suite, and they are NOT diagnostic: a diff here says something moved somewhere, not what.
 * Find the system that changed, then reproduce it in a focused fixture before
 * touching vexml. Comments stay one line: the score is the description.
 *
 * Excluded: Gounod's Méditation (365 measures, 92MP) and Lee Actor's Prelude to a Tragedy
 * (902 measures across 22 parts, 135MP). Both render, but diffing the latter needs ~1.6GB
 * of raw buffers.
 */

describe('render scores', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// A single measure extracted from 'aloof' for focused testing.
	it.concurrent('renders aloof_measure_1.png', async () => {
		expect(await testing.render('aloof_measure_1.musicxml')).toMatchScreenshot(
			'aloof_measure_1.png',
		);
	});

	// Notation + TAB: tied chord notes omit held frets in the tab; fret-changing slurs draw as hammer/pull arcs.
	it.concurrent('renders aloof_measure_2.png', async () => {
		expect(await testing.render('aloof_measure_2.musicxml')).toMatchScreenshot(
			'aloof_measure_2.png',
		);
	});

	it.concurrent('renders aloof_measure_7.png', async () => {
		expect(await testing.render('aloof_measure_7.musicxml')).toMatchScreenshot(
			'aloof_measure_7.png',
		);
	});

	it.concurrent('renders aloof_measure_14.png', async () => {
		expect(await testing.render('aloof_measure_14.musicxml')).toMatchScreenshot(
			'aloof_measure_14.png',
		);
	});

	it.concurrent('renders aloof_measure_15.png', async () => {
		expect(await testing.render('aloof_measure_15.musicxml')).toMatchScreenshot(
			'aloof_measure_15.png',
		);
	});

	// Chopin prelude: one measure of piano, both staves in bass clef, 3 flats.
	it.concurrent('renders score_chopin_prelude.png', async () => {
		expect(
			await testing.render('score_chopin_prelude.musicxml'),
		).toMatchScreenshot('score_chopin_prelude.png');
	});

	// Brahms violin concerto: solo violin double stops with fingerings and circled string numbers.
	it.concurrent('renders score_brahms_violin_concerto.png', async () => {
		expect(
			await testing.render('score_brahms_violin_concerto.musicxml'),
		).toMatchScreenshot('score_brahms_violin_concerto.png');
	});

	// Fauré, "Après un rêve": voice over braced piano with lyrics and hairpins.
	it.concurrent('renders score_faure_apres_un_reve.png', async () => {
		expect(
			await testing.render('score_faure_apres_un_reve.musicxml'),
		).toMatchScreenshot('score_faure_apres_un_reve.png');
	});

	// Mozart K. 387: string quartet with viola in alto C clef and a pickup.
	it.concurrent('renders score_mozart_string_quartet.png', async () => {
		expect(
			await testing.render('score_mozart_string_quartet.musicxml'),
		).toMatchScreenshot('score_mozart_string_quartet.png');
	});

	// Debussy, "Mandoline": voice over piano in 6/8, the densest annotation stack here.
	// M1: the bass grace slur bows above, clear of sfp and the piano hairpin.
	it.concurrent('renders score_debussy_mandoline.png', async () => {
		expect(
			await testing.render('score_debussy_mandoline.musicxml'),
		).toMatchScreenshot('score_debussy_mandoline.png');
	});

	// Beethoven, "An die ferne Geliebte": voice over piano with pedal marks and a mid-measure clef change.
	it.concurrent('renders score_beethoven_an_die_ferne_geliebte.png', async () => {
		expect(
			await testing.render('score_beethoven_an_die_ferne_geliebte.musicxml'),
		).toMatchScreenshot('score_beethoven_an_die_ferne_geliebte.png');
	});

	// Solo guitar on a TAB stave with no notation stave above it.
	it.concurrent('renders score_wanna_skip_class.png', async () => {
		expect(
			await testing.render('score_wanna_skip_class.musicxml'),
		).toMatchScreenshot('score_wanna_skip_class.png');
	});

	// Mozart, "An Chloe": voice over piano in cut common, with turn ornaments.
	it.concurrent('renders score_mozart_an_chloe.png', async () => {
		expect(
			await testing.render('score_mozart_an_chloe.musicxml'),
		).toMatchScreenshot('score_mozart_an_chloe.png');
	});

	// Schubert, "Gute Nacht": 137 measures of voice and piano; the render-speed benchmark score.
	it.concurrent('renders score_schubert_gute_nacht.png', async () => {
		expect(
			await testing.render('score_schubert_gute_nacht.musicxml'),
		).toMatchScreenshot('score_schubert_gute_nacht.png');
	});

	// Bach, "Air": string quartet with repeats and numbered endings spanning all four parts.
	it.concurrent('renders score_bach_air.png', async () => {
		expect(await testing.render('score_bach_air.musicxml')).toMatchScreenshot(
			'score_bach_air.png',
		);
	});

	// Mozart, "Das Veilchen": voice over piano with graces; engraved lines too wide for 900px wrap in two.
	// Slurs that would cross the verse open the voice-piano gap only where they reach (recordStaveSpill).
	it.concurrent('renders score_mozart_das_veilchen.png', async () => {
		expect(
			await testing.render('score_mozart_das_veilchen.musicxml'),
		).toMatchScreenshot('score_mozart_das_veilchen.png');
	});

	// Austrian national anthem: voice over piano, three stacked lyric verses setting measure widths.
	it.concurrent('renders score_land_der_berge.png', async () => {
		expect(
			await testing.render('score_land_der_berge.musicxml'),
		).toMatchScreenshot('score_land_der_berge.png');
	});

	// "Amazing Grace": voice over guitar notation + TAB, lyrics and chord diagrams; bracket/barlines per part.
	// Chord roots stay plain despite explicit <root-alter>0</root-alter>; see harmony.musicxml M6.
	// TODO: final measure's "A/C#" overlaps stems, which are not lift-clear obstacles.
	it.concurrent('renders score_amazing_grace.png', async () => {
		expect(
			await testing.render('score_amazing_grace.musicxml'),
		).toMatchScreenshot('score_amazing_grace.png');
	});
});
