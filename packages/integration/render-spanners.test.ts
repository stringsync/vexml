import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Ties, slurs, hairpins, wedges, octave shifts, pedals, glissandos and slides.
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

describe('render spanners', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// <wedge> hairpins: placement, clearing slurs, ledger lines and words, spread widths, and offset end-of-measure stops.
	it.concurrent('renders wedges.png', async () => {
		expect(await testing.render('wedges.musicxml')).toMatchScreenshot(
			'wedges.png',
		);
	});

	// Hairpins meeting dynamics and each other, in one bar, across barlines and system breaks, above and below.
	it.concurrent('renders hairpin_dynamics.png', async () => {
		expect(await testing.render('hairpin_dynamics.musicxml')).toMatchScreenshot(
			'hairpin_dynamics.png',
		);
	});

	// A hairpin between grand-staff staves shares the gap with a tie (Schubert, Der Lindenbaum m. 79).
	it.concurrent('renders wedges_grand_staff.png', async () => {
		expect(
			await testing.render('wedges_grand_staff.musicxml'),
		).toMatchScreenshot('wedges_grand_staff.png');
	});

	// <octave-shift> 8va/8vb/15ma/15mb: label prints and covered notes draw shifted, including post-note stops with positive print-only offsets.
	// TODO: shifts with no note in their measure are dropped; spans across systems don't split.
	// See also octave_shift_simple_piano.xml.
	it.concurrent('renders octave_shift.png', async () => {
		expect(await testing.render('octave_shift.musicxml')).toMatchScreenshot(
			'octave_shift.png',
		);
	});

	// An <octave-shift> on the treble staff leaves the bass staff's notes unshifted.
	it.concurrent('renders octave_shift_grand_staff.png', async () => {
		expect(
			await testing.render('octave_shift_grand_staff.musicxml'),
		).toMatchScreenshot('octave_shift_grand_staff.png');
	});

	// <octave-shift size="22">: a 22ma line above, then a 22mb line below.
	it.concurrent('renders octave_shift_22.png', async () => {
		expect(await testing.render('octave_shift_22.musicxml')).toMatchScreenshot(
			'octave_shift_22.png',
		);
	});

	// Ties on single notes: within a measure, split across a system break, and tied-note accidental suppression.
	it.concurrent('renders tie.png', async () => {
		expect(await testing.render('tie.musicxml')).toMatchScreenshot('tie.png');
	});

	// Unpaired <tied> stops, starts and continues as short open ties: a second ending, chords, two voices, tight eighths.
	it.concurrent('renders tie_open.png', async () => {
		expect(await testing.render('tie_open.musicxml')).toMatchScreenshot(
			'tie_open.png',
		);
	});

	// Ties bow clear of mid-measure clefs and key signatures; M5 already sits clear and keeps its usual arc.
	it.concurrent('renders tie_signature_clearance.png', async () => {
		expect(
			await testing.render('tie_signature_clearance.musicxml'),
		).toMatchScreenshot('tie_signature_clearance.png');
	});

	// <unpitched> chord ties sharing number="1" pair by display step and octave, with one drum left open.
	it.concurrent('renders tie_unpitched_chord.png', async () => {
		expect(
			await testing.render('tie_unpitched_chord.musicxml'),
		).toMatchScreenshot('tie_unpitched_chord.png');
	});

	// A three-note tie chain whose middle note lists <tied start> before <tied stop>.
	// mdom before 0.2.4 mis-paired this into one long arc.
	it.concurrent('renders tie_chain.png', async () => {
		expect(await testing.render('tie_chain.musicxml')).toMatchScreenshot(
			'tie_chain.png',
		);
	});

	// Tied stem-up triad: bottom tie bows under, upper two bow over.
	it.concurrent('renders tie_chord_triad.png', async () => {
		expect(await testing.render('tie_chord_triad.musicxml')).toMatchScreenshot(
			'tie_chord_triad.png',
		);
	});

	// Tied two-note chords (ascending and descending note order): lower tie bows under, upper bows over.
	it.concurrent('renders tie_chord_dyad.png', async () => {
		expect(await testing.render('tie_chord_dyad.musicxml')).toMatchScreenshot(
			'tie_chord_dyad.png',
		);
	});

	// Tied four-note chord across an octave: two ties under, two over.
	it.concurrent('renders tie_chord_octave.png', async () => {
		expect(await testing.render('tie_chord_octave.musicxml')).toMatchScreenshot(
			'tie_chord_octave.png',
		);
	});

	// Tied second with offset noteheads: lower bows under, upper over.
	it.concurrent('renders tie_chord_second.png', async () => {
		expect(await testing.render('tie_chord_second.musicxml')).toMatchScreenshot(
			'tie_chord_second.png',
		);
	});

	// Tied cluster of stacked seconds: lower half under, upper half over.
	it.concurrent('renders tie_chord_cluster.png', async () => {
		expect(
			await testing.render('tie_chord_cluster.musicxml'),
		).toMatchScreenshot('tie_chord_cluster.png');
	});

	// A tied chord split across a system break, detected by stave row rather than x.
	// referenceWidth 360 forces the break between M1 and M2.
	it.concurrent('renders tie_system_break.png', async () => {
		expect(
			await testing.render('tie_system_break.musicxml', {
				layout: { type: 'standard', referenceWidth: 360 },
			}),
		).toMatchScreenshot('tie_system_break.png');
	});

	// <tied> @placement, <tied type="continue"> @bezier-x2/y2, and <slur> @bezier-offset under documentLayout.
	it.concurrent('renders curves_tied_bezier_offsets.png', async () => {
		expect(
			await testing.render('curves_tied_bezier_offsets.musicxml', {
				layout: { type: 'standard', documentLayout: 'follow' },
			}),
		).toMatchScreenshot('curves_tied_bezier_offsets.png');
	});

	// A slur with no placement over stem-down notes bows above.
	it.concurrent('renders slur_default.png', async () => {
		expect(await testing.render('slur_default.musicxml')).toMatchScreenshot(
			'slur_default.png',
		);
	});

	// A stem-up slur with no placement bows above, clear of the other voice's rest.
	it.concurrent('renders slur_over_rest.png', async () => {
		expect(await testing.render('slur_over_rest.musicxml')).toMatchScreenshot(
			'slur_over_rest.png',
		);
	});

	// A slur with explicit placement="above".
	it.concurrent('renders slur_above.png', async () => {
		expect(await testing.render('slur_above.musicxml')).toMatchScreenshot(
			'slur_above.png',
		);
	});

	// A slur over stem-up notes bows below.
	it.concurrent('renders slur_stem_up.png', async () => {
		expect(await testing.render('slur_stem_up.musicxml')).toMatchScreenshot(
			'slur_stem_up.png',
		);
	});

	// Slurs over mixed-stem notes: opposing ends, explicit placement, and intermediate upward flags.
	it.concurrent('renders slur_mixed_stems.png', async () => {
		expect(await testing.render('slur_mixed_stems.musicxml')).toMatchScreenshot(
			'slur_mixed_stems.png',
		);
	});

	// Slurs across wide and steep same-staff leaps in both directions and orientations, plus a level control.
	it.concurrent('renders slur_leap.png', async () => {
		expect(await testing.render('slur_leap.musicxml')).toMatchScreenshot(
			'slur_leap.png',
		);
	});

	// Slurs over beamed runs: clearing near-end high notes and flattening at the depth ceiling.
	it.concurrent('renders slur_beamed.png', async () => {
		expect(await testing.render('slur_beamed.musicxml')).toMatchScreenshot(
			'slur_beamed.png',
		);
	});

	// Slurs over staccatos, accents and tenutos on the slur's side clear the articulations.
	it.concurrent('renders slur_articulations.png', async () => {
		expect(
			await testing.render('slur_articulations.musicxml'),
		).toMatchScreenshot('slur_articulations.png');
	});

	// Two independent slurs in one measure using distinct slur numbers.
	it.concurrent('renders slur_multiple.png', async () => {
		expect(await testing.render('slur_multiple.musicxml')).toMatchScreenshot(
			'slur_multiple.png',
		);
	});

	// Slurs written on a chord's non-lead note.
	it.concurrent('renders slur_chords.png', async () => {
		expect(await testing.render('slur_chords.musicxml')).toMatchScreenshot(
			'slur_chords.png',
		);
	});

	// Chained overlapping slurs with distinct numbers; notes carry both a stop and a start.
	it.concurrent('renders slur_chained.png', async () => {
		expect(await testing.render('slur_chained.musicxml')).toMatchScreenshot(
			'slur_chained.png',
		);
	});

	// A slur split across a system break into two partial arcs.
	// referenceWidth 350 forces the break between M1 and M2.
	it.concurrent('renders slur_system_break.png', async () => {
		expect(
			await testing.render('slur_system_break.musicxml', {
				layout: { type: 'standard', referenceWidth: 350 },
			}),
		).toMatchScreenshot('slur_system_break.png');
	});

	// A slur spanning a whole measure before a system break continues to the system's right edge.
	// referenceWidth 520 puts two measures on each system.
	it.concurrent('renders slur_system_break_long.png', async () => {
		expect(
			await testing.render('slur_system_break_long.musicxml', {
				layout: { type: 'standard', referenceWidth: 520 },
			}),
		).toMatchScreenshot('slur_system_break_long.png');
	});

	// A staff-1 hairpin in a measure whose first note is on staff 2 still draws on staff 1.
	it.concurrent('renders hairpin_other_staff_first.png', async () => {
		expect(
			await testing.render('hairpin_other_staff_first.musicxml'),
		).toMatchScreenshot('hairpin_other_staff_first.png');
	});

	// A crescendo spanning a whole measure before a system break continues to the system's right edge.
	// referenceWidth 520 puts two measures on each system.
	it.concurrent('renders hairpin_system_break_long.png', async () => {
		expect(
			await testing.render('hairpin_system_break_long.musicxml', {
				layout: { type: 'standard', referenceWidth: 520 },
			}),
		).toMatchScreenshot('hairpin_system_break_long.png');
	});

	// <slur line-type>: solid, dashed, dotted, and wavy (falls back to solid).
	it.concurrent('renders slur_line_types.png', async () => {
		expect(await testing.render('slur_line_types.musicxml')).toMatchScreenshot(
			'slur_line_types.png',
		);
	});

	// Spanner line types and orientations: dashed/dotted ties, slurs, glissando, slide, crescendo.
	// Also <tied orientation>, <slur orientation>, and hairpins from or to nothing.
	it.concurrent('renders spanner_line_types.png', async () => {
		expect(
			await testing.render('spanner_line_types.musicxml'),
		).toMatchScreenshot('spanner_line_types.png');
	});

	// <slur> with no placement takes its side from the sign of bezier-y; explicit placement wins.
	it.concurrent('renders slur_bezier_side.png', async () => {
		expect(await testing.render('slur_bezier_side.musicxml')).toMatchScreenshot(
			'slur_bezier_side.png',
		);
	});

	// Number-1 slurs paired across a <backup>: stop before start in document order, and nested voices.
	// A stop claims the start from its own voice; unplaced slurs go on each voice's stem side.
	it.concurrent('renders slur_backup_voices.png', async () => {
		expect(
			await testing.render('slur_backup_voices.musicxml'),
		).toMatchScreenshot('slur_backup_voices.png');
	});

	// Unplaced cross-stave slurs that cannot read as a bow: a ghost-stave fallback, and an
	// omitted slur when every bow is blocked by other voices.
	it.concurrent('renders slur_cross_stave_ghost.png', async () => {
		expect(
			await testing.render('slur_cross_stave_ghost.musicxml'),
		).toMatchScreenshot('slur_cross_stave_ghost.png');
	});

	// Cross-stave slurs keep the side placement or orientation states: beamed between, above and
	// below the staves, unbeamed, too steep for a bow, and over a system break, with unplaced
	// controls. Mm. 1-2 reduced from Schumann's 'Dichterliebe' mm. 4-5.
	it.concurrent('renders slur_cross_stave.png', async () => {
		expect(await testing.render('slur_cross_stave.musicxml')).toMatchScreenshot(
			'slur_cross_stave.png',
		);
	});

	// <pedal> variants: text vs bracket line, change, sign+line, abbreviated, sostenuto, discontinue/resume.
	// Text pedals over low notes drop below them instead of printing through.
	it.concurrent('renders pedal.png', async () => {
		expect(await testing.render('pedal.musicxml')).toMatchScreenshot(
			'pedal.png',
		);
	});

	// <glissando> and <slide> start/stop pairs: solid, wavy, text labels, crossing a barline, and a lone stop.
	it.concurrent('renders glissando.png', async () => {
		expect(await testing.render('glissando.musicxml')).toMatchScreenshot(
			'glissando.png',
		);
	});

	// Unpaired <slide type="stop"> (slide into a note) on notation and TAB staves.
	it.concurrent('renders slide_in.png', async () => {
		expect(await testing.render('slide_in.musicxml')).toMatchScreenshot(
			'slide_in.png',
		);
	});

	// Unpaired <slide type="start"> (slide out of a note) on notation and TAB staves; mirror of slide_in.
	it.concurrent('renders slide_out.png', async () => {
		expect(await testing.render('slide_out.musicxml')).toMatchScreenshot(
			'slide_out.png',
		);
	});
});
