import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Clefs, staff details, key and time signatures, and transposition.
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

describe('render clefs-keys-time', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// A treble (G) clef stave with no time signature (the fixture declares neither).
	it.concurrent('renders clef_treble.png', async () => {
		expect(await testing.render('clef_treble.musicxml')).toMatchScreenshot(
			'clef_treble.png',
		);
	});

	// A treble clef with <clef-octave-change>-1 (treble-8vb), shifting noteheads up an octave.
	// Also two stemless-in-XML voices, which must not both auto-stem down.
	it.concurrent('renders clef_treble_octave.png', async () => {
		expect(
			await testing.render('clef_treble_octave.musicxml'),
		).toMatchScreenshot('clef_treble_octave.png');
	});

	it.concurrent('renders clef_treble_bass.png', async () => {
		expect(await testing.render('clef_treble_bass.musicxml')).toMatchScreenshot(
			'clef_treble_bass.png',
		);
	});

	// A lone 6-line TAB stave with its stacked "TAB" label and its own begin barline.
	it.concurrent('renders clef_tab_6_string.png', async () => {
		expect(
			await testing.render('clef_tab_6_string.musicxml'),
		).toMatchScreenshot('clef_tab_6_string.png');
	});

	// A lone 4-line TAB stave with its stacked "TAB" label and its own begin barline.
	it.concurrent('renders clef_tab_4_string.png', async () => {
		expect(
			await testing.render('clef_tab_4_string.musicxml'),
		).toMatchScreenshot('clef_tab_4_string.png');
	});

	// <tuning-alter>-1 on every <staff-tuning> (E-flat standard): frets derived from the tuning.
	it.concurrent('renders clef_tab_tuning_alter.png', async () => {
		expect(
			await testing.render('clef_tab_tuning_alter.musicxml'),
		).toMatchScreenshot('clef_tab_tuning_alter.png');
	});

	// A stave marked as tab only by <staff-tuning>s (clef is octave-down treble) still renders as TAB.
	// Also a <capo> on the tab staff, printed as "Capo 3".
	it.concurrent('renders staff_details_capo.png', async () => {
		expect(
			await testing.render('staff_details_capo.musicxml'),
		).toMatchScreenshot('staff_details_capo.png');
	});

	it.concurrent('renders clef_tab_staff_tuning.png', async () => {
		expect(
			await testing.render('clef_tab_staff_tuning.musicxml'),
		).toMatchScreenshot('clef_tab_staff_tuning.png');
	});

	// Notation over TAB gets a bracket by default; key and time print on the notation stave only.
	it.concurrent('renders clef_notation_and_tab.png', async () => {
		expect(
			await testing.render('clef_notation_and_tab.musicxml'),
		).toMatchScreenshot('clef_notation_and_tab.png');
	});

	// <staff-tuning>s on both staves (as Guitar Pro exports): tuning alone must not make a staff tab.
	// Only the staff that also declares <staff-lines> renders as TAB.
	it.concurrent('renders clef_notation_and_tab_tuned.png', async () => {
		expect(
			await testing.render('clef_notation_and_tab_tuned.musicxml'),
		).toMatchScreenshot('clef_notation_and_tab_tuned.png');
	});

	// Notation over TAB with an explicit <part-symbol>bracket</part-symbol>; frets map to pitches.
	it.concurrent('renders clef_notation_and_tab_bracket.png', async () => {
		expect(
			await testing.render('clef_notation_and_tab_bracket.musicxml'),
		).toMatchScreenshot('clef_notation_and_tab_bracket.png');
	});

	// A clef change every measure on one C4, each clef on the staff line its <line> names, a
	// none clef, which shows nothing, so the treble after it is redrawn, and a TAB clef.
	it.concurrent('renders clef_c.png', async () => {
		expect(await testing.render('clef_c.musicxml')).toMatchScreenshot(
			'clef_c.png',
		);
	});

	// A clef change inside a measure, drawn as a small inline clef; no reprint at the next barline.
	// Limit: the glyph rides voice 1 only and <backup> is not rewound (see lilypond_42b-MultiVoice-MidMeasureClefChange.xml).
	// See also in_measure_clefs.xml, clef_end_measure.xml, end_measure_clefs_staffentry_bbox.xml.
	it.concurrent('renders clef_mid_measure.png', async () => {
		expect(await testing.render('clef_mid_measure.musicxml')).toMatchScreenshot(
			'clef_mid_measure.png',
		);
	});

	// Mid-measure key (with cancellation naturals), time, and staff-details changes carrying into the next bar.
	it.concurrent('renders mid_measure_signatures.png', async () => {
		expect(
			await testing.render('mid_measure_signatures.musicxml'),
		).toMatchScreenshot('mid_measure_signatures.png');
	});

	// <unpitched> notes: <display-step>/<display-octave> set position, <notehead> sets the glyph.
	it.concurrent('renders percussion_display_step.png', async () => {
		expect(
			await testing.render('percussion_display_step.musicxml'),
		).toMatchScreenshot('percussion_display_step.png');
	});

	// Percussion clef on a 5-line and a 1-line (reduced) stave, from lilypond_73a-Percussion M1-2.
	// vexflow draws no ledger lines on a reduced stave (MuseScore does). See also drumset.xml, tutorial_percussion.xml.
	it.concurrent('renders clef_percussion.png', async () => {
		expect(await testing.render('clef_percussion.musicxml')).toMatchScreenshot(
			'clef_percussion.png',
		);
	});

	// <staff-lines> on non-tab staves: a 1-line part, and a part changing 5/4/2 lines per measure.
	// Mid-measure line-count changes are unsupported, so M3's change sits at the barline (unlike lilypond_14a).
	it.concurrent('renders line_detail.png', async () => {
		expect(await testing.render('line_detail.musicxml')).toMatchScreenshot(
			'line_detail.png',
		);
	});

	it.concurrent('renders clef_after_barline.png', async () => {
		expect(
			await testing.render('clef_after_barline.musicxml'),
		).toMatchScreenshot('clef_after_barline.png');
	});

	// Clef size attribute: full, cue and large on clef changes (cue ignores its <line> as the spec says).
	it.concurrent('renders clef_size.png', async () => {
		expect(await testing.render('clef_size.musicxml')).toMatchScreenshot(
			'clef_size.png',
		);
	});

	it.concurrent('renders staff_details_lines.png', async () => {
		expect(
			await testing.render('staff_details_lines.musicxml'),
		).toMatchScreenshot('staff_details_lines.png');
	});

	// <staff-size>: the first part shrinks to 60 percent from M2 (an ossia or cue staff).
	it.concurrent('renders staff_details_size.png', async () => {
		expect(
			await testing.render('staff_details_size.musicxml'),
		).toMatchScreenshot('staff_details_size.png');
	});

	// <staff-size scaling> independent of line spacing, plus scaled extended and group time signatures.
	it.concurrent('renders staff_size_scaling.png', async () => {
		expect(
			await testing.render('staff_size_scaling.musicxml'),
		).toMatchScreenshot('staff_size_scaling.png');
	});

	// Everything riding a 60 percent stave shrinks with it: grace notes, dots, parentheses,
	// articulations, ornaments, a mid-bar clef, tremolo strokes, beams, stems and TAB frets. The
	// opening grace clears the time signature though its main note is dotted.
	it.concurrent('renders staff_size_modifiers.png', async () => {
		expect(
			await testing.render('staff_size_modifiers.musicxml'),
		).toMatchScreenshot('staff_size_modifiers.png');
	});

	// <staff-type>: ossia staff at full size throughout; cue staff at 75 percent.
	it.concurrent('renders staff_type.png', async () => {
		expect(await testing.render('staff_type.musicxml')).toMatchScreenshot(
			'staff_type.png',
		);
	});

	// Key signatures and mid-system changes, with naturals cancelling a sharps/flats flip, and
	// a before-barline cancel kept ahead of the barline a lone stave draws itself.
	// M4's G# minor must render via the 'G#m' vexflow spec; bare 'G#' is invalid and throws.
	it.concurrent('renders key.png', async () => {
		expect(await testing.render('key.musicxml')).toMatchScreenshot('key.png');
	});

	// Every <mode> under the same <fifths>2: the signature never changes; mode must not leak into the vexflow key spec.
	it.concurrent('renders key_modes.png', async () => {
		expect(await testing.render('key_modes.musicxml')).toMatchScreenshot(
			'key_modes.png',
		);
	});

	// Non-traditional keys: <key-step>/<key-alter>, <key-octave> pinning and <key-accidental>.
	// Limit: unpinned custom G♯ sits inside the stave, unlike <fifths>. See also lilypond_13d-KeySignatures-Microtones.xml.
	it.concurrent('renders key_non_traditional.png', async () => {
		expect(
			await testing.render('key_non_traditional.musicxml'),
		).toMatchScreenshot('key_non_traditional.png');
	});

	// Key changes on a grand staff with <cancel>, including location right and before-barline.
	it.concurrent('renders key_cancel.png', async () => {
		expect(await testing.render('key_cancel.musicxml')).toMatchScreenshot(
			'key_cancel.png',
		);
	});

	// Time signatures and mid-system meter changes: common, cut and numeric 3/4.
	it.concurrent('renders time.png', async () => {
		expect(await testing.render('time.musicxml')).toMatchScreenshot('time.png');
	});

	// Additive meters (3+2/8, 5+3+1/4): numerator terms are summed, not parsed with Number().
	// An underfull measure reserves the missing beat as blank space before the end barline.
	it.concurrent('renders time_compound.png', async () => {
		expect(await testing.render('time_compound.musicxml')).toMatchScreenshot(
			'time_compound.png',
		);
	});

	// <time> forms beyond vexflow's spec: note-glyph denominators, <interchangeable> (compound too, per
	// 11i-TimeSignatures-Alternate.musicxml), multiple pairs.
	it.concurrent('renders time_extended.png', async () => {
		expect(await testing.render('time_extended.musicxml')).toMatchScreenshot(
			'time_extended.png',
		);
	});

	// <time separator> values: none, horizontal, diagonal, vertical and adjacent.
	it.concurrent('renders time_separator.png', async () => {
		expect(await testing.render('time_separator.musicxml')).toMatchScreenshot(
			'time_separator.png',
		);
	});

	// <group-time/> on a <part-group> draws one large time signature across the group's staves.
	it.concurrent('renders time_group.png', async () => {
		expect(await testing.render('time_group.musicxml')).toMatchScreenshot(
			'time_group.png',
		);
	});

	// <time symbol="single-number"> prints the beat count alone.
	it.concurrent('renders time_single_number.png', async () => {
		expect(
			await testing.render('time_single_number.musicxml'),
		).toMatchScreenshot('time_single_number.png');
	});

	// <senza-misura> prints no time signature and reserves no opening time-signature width.
	it.concurrent('renders time_senza_misura.png', async () => {
		expect(
			await testing.render('time_senza_misura.musicxml'),
		).toMatchScreenshot('time_senza_misura.png');
	});

	// <time number>: a grand staff whose treble reads 3/4 and bass 6/8 over the same bar.
	it.concurrent('renders time_per_staff.png', async () => {
		expect(await testing.render('time_per_staff.musicxml')).toMatchScreenshot(
			'time_per_staff.png',
		);
	});

	// Per-staff <key number> at measure start and post-<backup> beat-0 <attributes>
	// (numbered key/clef on staff 2, and unnumbered key/time on both staves with clef on staff 1 only).
	it.concurrent('renders staves_different_keys.png', async () => {
		expect(
			await testing.render('staves_different_keys.musicxml'),
		).toMatchScreenshot('staves_different_keys.png');
	});

	// Transposing parts: <transpose> must not move written pitch; this locks in that nothing transposes.
	it.concurrent('renders transpose.png', async () => {
		expect(await testing.render('transpose.musicxml')).toMatchScreenshot(
			'transpose.png',
		);
	});

	// A mid-score <transpose> change (lilypond_72c-TransposingInstruments-Change) shows the new written key.
	// ponytail: mid-score <part-name-display> in <print> is ignored. See also lilypond_72b-TransposingInstruments-Full.xml.
	it.concurrent('renders transpose_change.png', async () => {
		expect(await testing.render('transpose_change.musicxml')).toMatchScreenshot(
			'transpose_change.png',
		);
	});
});
