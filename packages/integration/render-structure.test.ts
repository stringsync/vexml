import { describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { fileUrl } from '@vexml/renderer';
import { testing } from './setup';

/*
 * Parts, staves, part groups, headers, labels and fonts.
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
 * A stave with no <clef> engraves as treble, while a part with no <time> prints no time
 * signature (matching <senza-misura>, as in time_senza_misura).
 */

describe('render structure', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// One part with two staves (grand staff) under a brace; the default clef and 4/4 apply per stave.
	it.concurrent('renders structure_grand_staff.png', async () => {
		expect(
			await testing.render('structure_grand_staff.musicxml'),
		).toMatchScreenshot('structure_grand_staff.png');
	});

	// Two ungrouped single-stave parts: no brace, and barlines do not join across the parts.
	it.concurrent('renders structure_two_parts.png', async () => {
		expect(
			await testing.render('structure_two_parts.musicxml'),
		).toMatchScreenshot('structure_two_parts.png');
	});

	// Mixed stave counts: a single-stave part over a braced two-stave part.
	// Barlines join within the braced part but stop at the boundary between parts.
	it.concurrent('renders structure_mixed_staves.png', async () => {
		expect(
			await testing.render('structure_mixed_staves.musicxml'),
		).toMatchScreenshot('structure_mixed_staves.png');
	});

	// The four <group-symbol> values on flat <part-group>s, with <group-barline> yes/no/absent.
	// vexflow has no squared bracket, so 'square' falls back to a bracket (see partGroups).
	it.concurrent('renders structure_part_group_symbols.png', async () => {
		expect(
			await testing.render('structure_part_group_symbols.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('structure_part_group_symbols.png');
	});

	// Nested <part-group>s: a line group around a bracket group, barlines joined per group.
	it.concurrent('renders structure_part_groups.png', async () => {
		expect(
			await testing.render('structure_part_groups.musicxml'),
		).toMatchScreenshot('structure_part_groups.png');
	});

	// A <part-group> with <group-name> / <group-abbreviation> and no <group-symbol> prints its label without shifting the outer bracket.
	it.concurrent('renders structure_part_group_symbolless.png', async () => {
		expect(
			await testing.render('structure_part_group_symbolless.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('structure_part_group_symbolless.png');
	});

	// Multi-staff <part-symbol> kinds (square, brace, line, none) and top-staff/bottom-staff ranges.
	it.concurrent('renders structure_part_symbol.png', async () => {
		expect(
			await testing.render('structure_part_symbol.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('structure_part_symbol.png');
	});

	// Nested <part-group>s: an outer bracket clears an inner brace horizontally without overlapping.
	it.concurrent('renders structure_part_group_nested_brace.png', async () => {
		expect(
			await testing.render('structure_part_group_nested_brace.musicxml'),
		).toMatchScreenshot('structure_part_group_nested_brace.png');
	});

	// A <part-group> bracket on the top part: vexml lifts measure 1's number clear of the curl.
	// The two measure numbers deliberately do not line up; measure 2 keeps vexflow's placement.
	it.concurrent('renders structure_part_group_bracket_top.png', async () => {
		expect(
			await testing.render('structure_part_group_bracket_top.musicxml', {
				measureNumbering: 'every',
			}),
		).toMatchScreenshot('structure_part_group_bracket_top.png');
	});

	// showHeader reads the page-one <credit>s (title, subtitle, lyricist, composer by halign).
	// The <work-title>, page-number credit and copyright footer are deliberately not printed.
	it.concurrent('renders header.png', async () => {
		expect(
			await testing.render('header.musicxml', { showHeader: true }),
		).toMatchScreenshot('header.png');
	});

	// documentLayout 'follow' keeps default-y credit-words headers inside the cropped canvas.
	it.concurrent('renders header_document_layout.png', async () => {
		expect(
			await testing.render('header.musicxml', {
				showHeader: true,
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('header_document_layout.png');
	});

	// Header with no credits falls back to <work-title>, <movement-title> and <creator>s.
	it.concurrent('renders header_catalog.png', async () => {
		expect(
			await testing.render('header_catalog.musicxml', { showHeader: true }),
		).toMatchScreenshot('header_catalog.png');
	});

	// Header extras: an enclosed title, a <credit-symbol> drawn as a SMuFL glyph, and a "rights" footer.
	it.concurrent('renders header_extras.png', async () => {
		expect(
			await testing.render('header_extras.musicxml', { showHeader: true }),
		).toMatchScreenshot('header_extras.png');
	});

	// header.musicxml at a 330px reference width: colliding left/right credits wrap to their own rows.
	it.concurrent('renders header_narrow.png', async () => {
		expect(
			await testing.render('header_narrow.musicxml', {
				showHeader: true,
				layout: { type: 'standard', referenceWidth: 330 },
			}),
		).toMatchScreenshot('header_narrow.png');
	});

	// Title, subtitle, credits and footer too long for the page wrap inside its margins.
	it.concurrent('renders header_long.png', async () => {
		expect(
			await testing.render('header_long.musicxml', {
				showHeader: true,
				layout: { type: 'standard', referenceWidth: 375 },
			}),
		).toMatchScreenshot('header_long.png');
	});

	// <credit-type>part name</credit-type> prints on the left side of the score header.
	it.concurrent('renders header_part_name.png', async () => {
		expect(
			await testing.render('header_part_name.musicxml', { showHeader: true }),
		).toMatchScreenshot('header_part_name.png');
	});

	// Typeless and non-standard <creator> entries fall back to the right header column.
	it.concurrent('renders header_creator_fallback.png', async () => {
		expect(
			await testing.render('header_creator_fallback.musicxml', {
				showHeader: true,
			}),
		).toMatchScreenshot('header_creator_fallback.png');
	});

	// Explicitly typed header credits render even when default-y sits below page mid-height.
	it.concurrent('renders header_typed_below_midpage.png', async () => {
		expect(
			await testing.render('header_typed_below_midpage.musicxml', {
				showHeader: true,
			}),
		).toMatchScreenshot('header_typed_below_midpage.png');
	});

	// Page-one <credit-image> logos from inline data URIs flank the title block (remote URLs skipped).
	it.concurrent('renders header_credit_images.png', async () => {
		expect(
			await testing.render('header_credit_images.musicxml', {
				showHeader: true,
			}),
		).toMatchScreenshot('header_credit_images.png');
	});

	// Under documentLayout, <credit-image> switches to its authored default-x/default-y page coordinates.
	it.concurrent('renders header_credit_images_document_layout.png', async () => {
		expect(
			await testing.render('header_credit_images.musicxml', {
				showHeader: true,
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('header_credit_images_document_layout.png');
	});

	// Page-one <credit-image> resolved from a relative entry inside an .mxl archive.
	it.concurrent('renders header_credit_images_mxl.png', async () => {
		expect(
			await testing.render('header_credit_images_mxl.mxl', {
				showHeader: true,
			}),
		).toMatchScreenshot('header_credit_images_mxl.png');
	});

	// Tab across separate parts: notation+TAB parts get a bracket; an all-tab score gets no brace.
	// Also a <staff>2 words direction on a two-stave TAB part, and a textless power <harmony> on tab.
	it.concurrent('renders structure_tab_parts.png', async () => {
		expect(
			await testing.render('structure_tab_parts.musicxml'),
		).toMatchScreenshot('structure_tab_parts.png');
	});

	it.concurrent('renders structure_notation_and_tab_parts.png', async () => {
		expect(
			await testing.render('structure_notation_and_tab_parts.musicxml'),
		).toMatchScreenshot('structure_notation_and_tab_parts.png');
	});

	// showPartLabels: part names centered on a single-stave part and on a braced two-stave part.
	it.concurrent('renders structure_part_labels.png', async () => {
		expect(
			await testing.render('structure_part_labels.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('structure_part_labels.png');
	});

	// Part names on the first system, abbreviations after; display-text, accidental-text, print-object="no".
	it.concurrent('renders structure_part_abbreviations.png', async () => {
		expect(
			await testing.render('structure_part_abbreviations.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('structure_part_abbreviations.png');
	});

	// xml:space="preserve" newlines (including empty lines) in part/group display-text and <print> overrides, with full left indent.
	it.concurrent('renders structure_part_display_multiline.png', async () => {
		expect(
			await testing.render('structure_part_display_multiline.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('structure_part_display_multiline.png');
	});

	// Multi-span <part-name-display>: each <display-text> carries its own color, size and style, with indent reserved for the styled width.
	it.concurrent('renders structure_part_name_display.png', async () => {
		expect(
			await testing.render('structure_part_name_display.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('structure_part_name_display.png');
	});

	// <group-barline>Mensurstrich</group-barline>: barlines drawn only in the gaps between staves.
	it.concurrent('renders group_barline_mensurstrich.png', async () => {
		expect(
			await testing.render('group_barline_mensurstrich.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('group_barline_mensurstrich.png');
	});

	// fonts.text overrides the text font family (Times New Roman) used for part labels.
	it.concurrent('renders font_text.png', async () => {
		expect(
			await testing.render('structure_part_labels.musicxml', {
				showPartLabels: true,
				fonts: { text: { family: 'Times New Roman' } },
			}),
		).toMatchScreenshot('font_text.png');
	});

	// fonts.notation.color, fonts.text.color and backgroundColor recolor glyphs, labels and background.
	// Covers ledger lines, octave brackets and pedals, which vexflow otherwise paints gray/black.
	it.concurrent('renders colors.png', async () => {
		expect(
			await testing.render('colors.musicxml', {
				showPartLabels: true,
				backgroundColor: '#fce4ec',
				fonts: {
					notation: { family: 'Bravura', color: '#1d4ed8' },
					text: { family: 'Source Sans 3', color: '#c2410c' },
				},
			}),
		).toMatchScreenshot('colors.png');
	});

	// fonts.notation swaps the engraving font to Petaluma.
	// The woff2 is the face VexFlow 5.0.0 embeds, loaded by url since vexml no longer pulls VexFlow's fonts.
	it.concurrent('renders font_notation_petaluma.png', async () => {
		expect(
			await testing.render('font_notation_petaluma.musicxml', {
				fonts: {
					notation: {
						family: 'Petaluma',
						url: fileUrl(
							path.resolve(import.meta.dir, '__data__/Petaluma.woff2'),
						),
					},
				},
			}),
		).toMatchScreenshot('font_notation_petaluma.png');
	});
});
