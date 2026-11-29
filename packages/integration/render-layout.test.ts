import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * System and page breaks, document layout and defaults, overflow, measure numbering and spacing.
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

describe('render layout', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// Default width-based wrapping: 'system' measure numbering, and a ragged under-filled last system.
	it.concurrent('renders system_break.png', async () => {
		expect(await testing.render('system_break.musicxml')).toMatchScreenshot(
			'system_break.png',
		);
	});

	// <print new-system="yes"> forces a system break, overriding width-based wrapping.
	it.concurrent('renders print_new_system.png', async () => {
		expect(await testing.render('print_new_system.musicxml')).toMatchScreenshot(
			'print_new_system.png',
		);
	});

	// honorSystemBreaks false: the <print new-system="yes"> is ignored.
	it.concurrent('renders ignore_new_system.png', async () => {
		expect(
			await testing.render('print_new_system.musicxml', {
				layout: { type: 'standard', honorSystemBreaks: false },
			}),
		).toMatchScreenshot('ignore_new_system.png');
	});

	// documentLayout 'follow': slur and tie Bézier control points from the document, incl. continuations and breaks.
	it.concurrent('renders document_curves.png', async () => {
		expect(
			await testing.render('document_curves.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('document_curves.png');
	});

	// The same curves without document layout: authored control data and offsets have no effect.
	it.concurrent('renders document_curves_ignore.png', async () => {
		expect(await testing.render('document_curves.musicxml')).toMatchScreenshot(
			'document_curves_ignore.png',
		);
	});

	// A document page without <page-margins> keeps the default side margins.
	it.concurrent('renders document_layout_no_margins.png', async () => {
		expect(
			await testing.render('document_layout_no_margins.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('document_layout_no_margins.png');
	});

	// documentLayout 'follow': page size, margins, <system-margins> and <print> staff/system distances.
	it.concurrent('renders document_layout.png', async () => {
		expect(
			await testing.render('document_layout.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('document_layout.png');
	});

	// documentLayout 'strict': document distances, positions, lyric baselines, slur beziers and widths kept exactly,
	// even where the grand staff collides.
	it.concurrent('renders document_layout_strict.png', async () => {
		expect(
			await testing.render('score_mozart_das_veilchen.musicxml', {
				layout: { type: 'standard', documentLayout: 'strict' },
			}),
		).toMatchScreenshot('document_layout_strict.png');
	});

	// Paged document layout: page size, first-system offset and <print new-page="yes">.
	it.concurrent('renders document_layout_paged.png', async () => {
		expect(
			await testing.render('document_layout.musicxml', {
				layout: { type: 'paged', documentLayout: 'follow' },
				backgroundColor: '#ffffff',
			}),
		).toMatchScreenshot('document_layout_paged.png');
	});

	// <print new-page="yes" blank-page="2"> inserts two blank pages; a plain new-page inserts none.
	it.concurrent('renders blank_page.png', async () => {
		expect(
			await testing.render('blank_page.musicxml', {
				layout: { type: 'paged', documentLayout: 'follow' },
				backgroundColor: '#ffffff',
			}),
		).toMatchScreenshot('blank_page.png');
	});

	// A <page-layout> inside <print new-page> overrides the <defaults> page for that page (paged only).
	it.concurrent('renders document_layout_print_page.png', async () => {
		expect(
			await testing.render('document_layout_print_page.musicxml', {
				layout: { type: 'paged', documentLayout: 'follow' },
				backgroundColor: '#ffffff',
			}),
		).toMatchScreenshot('document_layout_print_page.png');
	});

	// Mirrored odd/even <page-margins> in paged document layout.
	it.concurrent('renders document_layout_even_margins.png', async () => {
		expect(
			await testing.render('document_layout_even_margins.musicxml', {
				layout: { type: 'paged', documentLayout: 'follow' },
				backgroundColor: '#ffffff',
			}),
		).toMatchScreenshot('document_layout_even_margins.png');
	});

	// <measure-distance>, mid-score <print> part-name/abbreviation-display, and <print page-number>.
	it.concurrent('renders print_measure_distance_labels_page_number.png', async () => {
		expect(
			await testing.render(
				'print_measure_distance_labels_page_number.musicxml',
				{
					layout: { type: 'paged', documentLayout: 'follow' },
					showPartLabels: true,
					backgroundColor: '#ffffff',
				},
			),
		).toMatchScreenshot('print_measure_distance_labels_page_number.png');
	});

	// <defaults><appearance> line widths, distances and tip styles applied to every line-drawn element.
	it.concurrent('renders defaults_appearance.png', async () => {
		expect(
			await testing.render('defaults_appearance.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('defaults_appearance.png');
	});

	// <appearance> beam distance: stems still reach the beams, cross-staff and flat.
	it.concurrent('renders beam_distance_stems.png', async () => {
		expect(
			await testing.render('beam_distance_stems.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('beam_distance_stems.png');
	});

	// <defaults><appearance> glyph choices: clef variants, Z-shaped quarter rests and ottava labels.
	it.concurrent('renders defaults_appearance_glyphs.png', async () => {
		expect(
			await testing.render('defaults_appearance_glyphs.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('defaults_appearance_glyphs.png');
	});

	// <defaults><appearance> note-size percentages for cue, grace, grace-cue, and large notes.
	it.concurrent('renders defaults_appearance_note_sizes.png', async () => {
		expect(
			await testing.render('defaults_appearance_note_sizes.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('defaults_appearance_note_sizes.png');
	});

	// documentLayout 'follow': marks placed by default-y/relative-x/-y, lifting clear of collisions.
	it.concurrent('renders document_positions.png', async () => {
		expect(
			await testing.render('document_positions.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('document_positions.png');
	});

	// Document lyric baselines shared across measures, with per-lyric offsets; follow mode pushes them clear.
	it.concurrent('renders document_lyric_positions.png', async () => {
		expect(
			await testing.render('document_lyric_positions.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('document_lyric_positions.png');
	});

	// documentLayout 'strict' keeps the document lyric baselines exactly, even near ledger notes.
	it.concurrent('renders document_lyric_positions_strict.png', async () => {
		expect(
			await testing.render('document_lyric_positions.musicxml', {
				layout: { type: 'standard', documentLayout: 'strict' },
			}),
		).toMatchScreenshot('document_lyric_positions_strict.png');
	});

	// documentLayout 'strict': every placed mark stays on its default-y, even through notes.
	it.concurrent('renders document_positions_strict.png', async () => {
		expect(
			await testing.render('document_positions.musicxml', {
				layout: { type: 'standard', documentLayout: 'strict' },
			}),
		).toMatchScreenshot('document_positions_strict.png');
	});

	// Panoramic layout: every measure on one unbroken system.
	it.concurrent('renders layout_panoramic.png', async () => {
		expect(
			await testing.render('system_break.musicxml', {
				layout: { type: 'panoramic' },
			}),
		).toMatchScreenshot('layout_panoramic.png');
	});

	// A forced engraved line wider than the reference width under overflow 'wrap' (default): it breaks to fit.
	// Fixture is An Chloe's M1-5.
	it.concurrent('renders overflow_wrap.png', async () => {
		expect(
			await testing.render('overflow_forced_line.musicxml'),
		).toMatchScreenshot('overflow_wrap.png');
	});

	// overflow 'allow': the forced line stays on one system at its minimum, and the page grows to fit.
	it.concurrent('renders overflow_allow.png', async () => {
		expect(
			await testing.render('overflow_forced_line.musicxml', {
				layout: { type: 'standard', overflow: 'allow' },
			}),
		).toMatchScreenshot('overflow_allow.png');
	});

	// overflow 'widen': the reference width grows so the forced line fits at its ideal spacing.
	it.concurrent('renders overflow_widen.png', async () => {
		expect(
			await testing.render('overflow_forced_line.musicxml', {
				layout: { type: 'standard', overflow: 'widen' },
			}),
		).toMatchScreenshot('overflow_widen.png');
	});

	// minLastSystemFill 0: the last system always justifies to the page width.
	// A one-measure line stretched to full width is the expected result, not a bug.
	it.concurrent('renders last_system_stretch.png', async () => {
		expect(
			await testing.render('system_break.musicxml', {
				minLastSystemFill: 0,
			}),
		).toMatchScreenshot('last_system_stretch.png');
	});

	// stretchSingleSystem false: a lone under-filled system stays ragged at its natural width.
	it.concurrent('renders stretch_single_system_off.png', async () => {
		expect(
			await testing.render('aloof_measure_1.musicxml', {
				stretchSingleSystem: false,
			}),
		).toMatchScreenshot('stretch_single_system_off.png');
	});

	// measureNumbering 'every': a number above every measure.
	it.concurrent('renders measure_numbering_every.png', async () => {
		expect(
			await testing.render('system_break.musicxml', {
				measureNumbering: 'every',
			}),
		).toMatchScreenshot('measure_numbering_every.png');
	});

	// measureNumbering 'none': no measure numbers.
	it.concurrent('renders measure_numbering_none.png', async () => {
		expect(
			await testing.render('system_break.musicxml', {
				measureNumbering: 'none',
			}),
		).toMatchScreenshot('measure_numbering_none.png');
	});

	// measureNumbering 'every-2': every 2nd measure plus each system start (M10 shows the union).
	it.concurrent('renders measure_numbering_every_2.png', async () => {
		expect(
			await testing.render('system_break.musicxml', {
				measureNumbering: 'every-2',
			}),
		).toMatchScreenshot('measure_numbering_every_2.png');
	});

	// measureNumbering 'every-3': every 3rd measure plus each system start.
	it.concurrent('renders measure_numbering_every_3.png', async () => {
		expect(
			await testing.render('system_break.musicxml', {
				measureNumbering: 'every-3',
			}),
		).toMatchScreenshot('measure_numbering_every_3.png');
	});

	// <print><measure-numbering> under the 'document' default: system, only-bottom, also-bottom, staff attributes.
	it.concurrent('renders measure_numbering.png', async () => {
		expect(
			await testing.render('measure_numbering.musicxml'),
		).toMatchScreenshot('measure_numbering.png');
	});

	// Non-numeric measure@number (1a, X1), measure@text overrides, and implicit="yes" skipped under measureNumbering 'every'.
	it.concurrent('renders measure_labels.png', async () => {
		expect(
			await testing.render('measure_labels.musicxml', {
				measureNumbering: 'every',
			}),
		).toMatchScreenshot('measure_labels.png');
	});

	// Vertical spacing between systems: low ledger notes above high ledger notes must not clash.
	it.concurrent('renders system_spacing.png', async () => {
		expect(
			await testing.render('system_spacing.musicxml', {
				layout: { type: 'standard', referenceWidth: 660 },
			}),
		).toMatchScreenshot('system_spacing.png');
	});

	// Within-part stave gap widens so ledger-line extremes on adjacent staves don't collide.
	it.concurrent('renders stave_spacing.png', async () => {
		expect(await testing.render('stave_spacing.musicxml')).toMatchScreenshot(
			'stave_spacing.png',
		);
	});

	// Stave gap measured per x column and per system: interleaved extremes stay close, stacked ones open.
	it.concurrent('renders stave_spacing_dynamic.png', async () => {
		expect(
			await testing.render('stave_spacing_dynamic.musicxml'),
		).toMatchScreenshot('stave_spacing_dynamic.png');
	});

	// Between-part gap widens so ledger-line extremes on adjacent parts' staves don't collide.
	it.concurrent('renders part_spacing.png', async () => {
		expect(await testing.render('part_spacing.musicxml')).toMatchScreenshot(
			'part_spacing.png',
		);
	});
});
