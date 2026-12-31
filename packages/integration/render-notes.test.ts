import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Notes, rests, chords, noteheads, accidentals and visibility.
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

describe('render notes', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// Single notes: durations, default stem direction, explicit <stem>, and <stem>none</stem>.
	it.concurrent('renders note.png', async () => {
		expect(await testing.render('note.musicxml')).toMatchScreenshot('note.png');
	});

	// <stem>double</stem> drawing both upward and downward stems (and flags when unbeamed).
	it.concurrent('renders stem_double.png', async () => {
		expect(await testing.render('stem_double.musicxml')).toMatchScreenshot(
			'stem_double.png',
		);
	});

	// Logarithmic spacing: measure width tracks note count, not ticks; trailing system unjustified.
	it.concurrent('renders note_density.png', async () => {
		expect(await testing.render('note_density.musicxml')).toMatchScreenshot(
			'note_density.png',
		);
	});

	// Dotted notes: single dots, double dots, and dots inside beams.
	it.concurrent('renders dotted_notes.png', async () => {
		expect(await testing.render('dotted_notes.musicxml')).toMatchScreenshot(
			'dotted_notes.png',
		);
	});

	// Rest durations, a typeless Finale spacer rest filling the bar, and two voices' rests offset apart.
	it.concurrent('renders rest.png', async () => {
		expect(await testing.render('rest.musicxml')).toMatchScreenshot('rest.png');
	});

	// Rests with no <type>: <rest measure="yes"/> and bar-filling rests draw whole; a one-beat rest a quarter.
	it.concurrent('renders rest_measure_typeless.png', async () => {
		expect(
			await testing.render('rest_measure_typeless.musicxml'),
		).toMatchScreenshot('rest_measure_typeless.png');
	});

	// Explicit <rest measure="yes"/> centers as a whole-measure rest (breve in 4/2) regardless of <type>, dots, or meter.
	it.concurrent('renders rest_measure_explicit.png', async () => {
		expect(
			await testing.render('rest_measure_explicit.musicxml'),
		).toMatchScreenshot('rest_measure_explicit.png');
	});

	// Rests positioned by <display-step>/<display-octave>, including simultaneous dual-voice pitched rests; rests take no ledger lines.
	// See also rest_positioning_*.xml for the realistic two-voice version.
	it.concurrent('renders rest_pitched.png', async () => {
		expect(await testing.render('rest_pitched.musicxml')).toMatchScreenshot(
			'rest_pitched.png',
		);
	});

	// <multiple-rest> collapses resting bars into one measure; measureNumbering 'every' shows the skip.
	// A <multiple-rest>1 stays a whole-rest bar; runs collapse only when every part and staff agree.
	// See also multiple_rest_measures.xml, auto_multirest.xml, measure_numbers_xml_starting_at_3_with_multirest.xml.
	it.concurrent('renders rest_multi_measure.png', async () => {
		expect(
			await testing.render('rest_multi_measure.musicxml', {
				measureNumbering: 'every',
			}),
		).toMatchScreenshot('rest_multi_measure.png');
	});

	// <multiple-rest use-symbols="yes"> draws old-style rest symbols; use-symbols="no" for comparison.
	it.concurrent('renders rest_multi_measure_symbols.png', async () => {
		expect(
			await testing.render('rest_multi_measure_symbols.musicxml', {
				measureNumbering: 'every',
			}),
		).toMatchScreenshot('rest_multi_measure_symbols.png');
	});

	// <measure-style> signs: one- and two-bar <measure-repeat>, <beat-repeat>, and <slash> notation
	// (including lyrics on stemless slashes).
	it.concurrent('renders measure_style.png', async () => {
		expect(await testing.render('measure_style.musicxml')).toMatchScreenshot(
			'measure_style.png',
		);
	});

	// Every accidental form: standard, quarter-tone, cautionary/editorial, Gould arrows, Persian,
	// Turkish slash and comma, SMuFL "other", and accidental parentheses/bracket attributes.
	it.concurrent('renders accidentals.png', async () => {
		expect(await testing.render('accidentals.musicxml')).toMatchScreenshot(
			'accidentals.png',
		);
	});

	// <supports element="accidental" type="no"/> infers printed accidentals from pitch alter, key signature, and bar-local state.
	it.concurrent('renders accidentals_inferred.png', async () => {
		expect(
			await testing.render('accidentals_inferred.musicxml'),
		).toMatchScreenshot('accidentals_inferred.png');
	});

	// <divisions> changing mid-measure rescales <duration>; the rhythm must stay evenly spaced.
	it.concurrent('renders divisions_change.png', async () => {
		expect(await testing.render('divisions_change.musicxml')).toMatchScreenshot(
			'divisions_change.png',
		);
	});

	// <note print-object="no">: hidden notes and rests keep their ticks and suppress their lyrics by default.
	// Limit: hiding reads the chord's lead note; print-object on <staff>/<measure> is ignored.
	it.concurrent('renders invisible_notes.png', async () => {
		expect(await testing.render('invisible_notes.musicxml')).toMatchScreenshot(
			'invisible_notes.png',
		);
	});

	// print-dot, print-leger, print-lyric, print-object on <notations>/<ending>/<staff-details>, and spanners suppressed from print-object="no" notes.
	it.concurrent('renders print_object.png', async () => {
		expect(await testing.render('print_object.musicxml')).toMatchScreenshot(
			'print_object.png',
		);
	});

	// print-object="no" on <key>, <time> and <clef>, then a visible key change.
	it.concurrent('renders print_object_signatures.png', async () => {
		expect(
			await testing.render('print_object_signatures.musicxml'),
		).toMatchScreenshot('print_object_signatures.png');
	});

	// Whole-system empty staff with <staff-details print-object="no"/> collapses its slot by default, and reserves a blank cutaway slot when print-spacing="yes" is explicit.
	it.concurrent('renders print_object_hidden_staves.png', async () => {
		expect(
			await testing.render('print_object_hidden_staves.musicxml', {
				showPartLabels: true,
			}),
		).toMatchScreenshot('print_object_hidden_staves.png');
	});

	// Ghost flams carry their <notehead parentheses="yes"> on the grace note, not the main one.
	it.concurrent('renders grace_parentheses.png', async () => {
		expect(
			await testing.render('grace_parentheses.musicxml'),
		).toMatchScreenshot('grace_parentheses.png');
	});

	// Editorial marks on notes: <level> parentheses and bracket, and <footnote> text.
	it.concurrent('renders editorial_marks.png', async () => {
		expect(await testing.render('editorial_marks.musicxml')).toMatchScreenshot(
			'editorial_marks.png',
		);
	});

	// MusicXML color attributes on <note>, <notehead> and <stem> (color.xml M1-2), not the colors.png config.
	// Limit: <beam color> and <lyric color> are ignored. See also auto_custom_coloring_entchen.xml.
	it.concurrent('renders note_color.png', async () => {
		expect(await testing.render('note_color.musicxml')).toMatchScreenshot(
			'note_color.png',
		);
	});

	// Quarter-note chords: triad, second, cluster, and a chord with a second on top.
	it.concurrent('renders chord.png', async () => {
		expect(await testing.render('chord.musicxml')).toMatchScreenshot(
			'chord.png',
		);
	});

	// Ledger lines on every natural pitch from F3 to E6.
	it.concurrent('renders ledger_lines.png', async () => {
		expect(await testing.render('ledger_lines.musicxml')).toMatchScreenshot(
			'ledger_lines.png',
		);
	});

	// <notehead>x</notehead> on notation and TAB: string placement, beaming, chords, mixed with normal heads.
	// X noteheads suppress printed accidentals (notes.ts addAccidentals).
	it.concurrent('renders notehead_x.png', async () => {
		expect(await testing.render('notehead_x.musicxml')).toMatchScreenshot(
			'notehead_x.png',
		);
	});

	// <notehead-text> labels and <accidental-text> glyphs centered inside noteheads.
	it.concurrent('renders notehead_text.png', async () => {
		expect(await testing.render('notehead_text.musicxml')).toMatchScreenshot(
			'notehead_text.png',
		);
	});

	// <notehead parentheses="yes">: notation heads, normal/pitched rests, and TAB frets wrapped in parentheses.
	it.concurrent('renders notehead_parentheses.png', async () => {
		expect(
			await testing.render('notehead_parentheses.musicxml'),
		).toMatchScreenshot('notehead_parentheses.png');
	});

	// <notehead>slash</notehead> at quarter, half and whole durations (filled vs open).
	it.concurrent('renders notehead_slash.png', async () => {
		expect(await testing.render('notehead_slash.musicxml')).toMatchScreenshot(
			'notehead_slash.png',
		);
	});

	// Diamond, triangle and circle-x <notehead> shapes, filled and open, via vexflow key-suffix codes.
	it.concurrent('renders notehead_shapes.png', async () => {
		expect(await testing.render('notehead_shapes.musicxml')).toMatchScreenshot(
			'notehead_shapes.png',
		);
	});

	// Slash, triangle, diamond and square <notehead>s with filled="no" overriding the default fill.
	// ponytail: 'cross' and 'none' still draw an oval (vexflow codes neither); see also
	// notehead_shapes.xml and lilypond_22b-Staff-Notestyles.xml.
	it.concurrent('renders notehead_shapes_extended.png', async () => {
		expect(
			await testing.render('notehead_shapes_extended.musicxml'),
		).toMatchScreenshot('notehead_shapes_extended.png');
	});

	// <notehead> inverted triangle, slashed, back slashed, rectangle, and the Aiken shape notes do-ti.
	it.concurrent('renders notehead_shapes_aiken.png', async () => {
		expect(
			await testing.render('notehead_shapes_aiken.musicxml'),
		).toMatchScreenshot('notehead_shapes_aiken.png');
	});

	// Remaining SMuFL <notehead> shapes (arrows, circle dot, cluster, cross, left triangle, rectangle, other/@smufl) and @filled overrides.
	it.concurrent('renders notehead_shapes_custom.png', async () => {
		expect(
			await testing.render('notehead_shapes_custom.musicxml'),
		).toMatchScreenshot('notehead_shapes_custom.png');
	});

	// Cue notes from <cue/> and <type size="cue">: single, beamed, dotted and chord.
	it.concurrent('renders cue_notes.png', async () => {
		expect(await testing.render('cue_notes.musicxml')).toMatchScreenshot(
			'cue_notes.png',
		);
	});

	// <type size="grace-cue"> graces beside plain graces, single and paired.
	it.concurrent('renders grace_cue.png', async () => {
		expect(await testing.render('grace_cue.musicxml')).toMatchScreenshot(
			'grace_cue.png',
		);
	});

	// <type size="large"> notes and rests, plus explicit <accidental size> overrides.
	it.concurrent('renders note_accidental_sizes.png', async () => {
		expect(
			await testing.render('note_accidental_sizes.musicxml'),
		).toMatchScreenshot('note_accidental_sizes.png');
	});
});
