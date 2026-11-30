import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Grace notes, voices, cross-stave notes, beams and tuplets.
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

describe('render voices-beams-tuplets', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// Beam variations: slopes, flat beams on non-monotonic runs and chords, rests within beams, partial beams.
	it.concurrent('renders beam_variations.png', async () => {
		expect(await testing.render('beam_variations.musicxml')).toMatchScreenshot(
			'beam_variations.png',
		);
	});

	// Beamed and bracketed triplets and a sextuplet, marks on the beam side.
	// Prints the count alone ('6', not vexflow's '6:4'): MusicXML defaults to show-number="actual".
	it.concurrent('renders tuplet_triplet.png', async () => {
		expect(await testing.render('tuplet_triplet.musicxml')).toMatchScreenshot(
			'tuplet_triplet.png',
		);
	});

	// Nested <tuplet>s (a 5 inside a 3), the outer bracket offset by TUPLET_NESTING_EXTRA_GAP.
	// OSMD engraves the same nesting; MuseScore flattens it off <time-modification>, its own reading.
	it.concurrent('renders tuplet_nested.png', async () => {
		expect(await testing.render('tuplet_nested.musicxml')).toMatchScreenshot(
			'tuplet_nested.png',
		);
	});

	// <tuplet> display attributes (show-number, <tuplet-actual>/<tuplet-normal>) vs <time-modification>.
	// ponytail: show-type is ignored. See also lilypond_23b-Tuplets-Styles.xml,
	// lilypond_23f-Tuplets-DurationButNoBracket.xml and tuplet_placement.xml.
	it.concurrent('renders tuplet_display.png', async () => {
		expect(await testing.render('tuplet_display.musicxml')).toMatchScreenshot(
			'tuplet_display.png',
		);
	});

	// Grace notes: slashed/unslashed, beamed, accidentals, slurs to the main stem base (SLUR_GRACE_ANCHOR),
	// hammer-on/pull-off/slide graces, and playback-override and time-making graces.
	// Grace slurs always bow underneath, ignoring placement="above".
	it.concurrent('renders grace_notes.png', async () => {
		expect(await testing.render('grace_notes.musicxml')).toMatchScreenshot(
			'grace_notes.png',
		);
	});

	// A grace note on a bass stave uses its own clef, and its slur bows under to the stem base,
	// including into a stem-down chord (not vexflow's NEAR_HEAD top-note metric).
	it.concurrent('renders grace_bass_clef.png', async () => {
		expect(await testing.render('grace_bass_clef.musicxml')).toMatchScreenshot(
			'grace_bass_clef.png',
		);
	});

	// Cross-staff graces on the bass stave leading treble notes of the same voice on separate beats while the bass holds a measure rest.
	it.concurrent('renders grace_cross_staff_rest.png', async () => {
		expect(
			await testing.render('grace_cross_staff_rest.musicxml'),
		).toMatchScreenshot('grace_cross_staff_rest.png');
	});

	// Grace notes on notation + TAB: a measure with graces widens to fit them without squeezing its notes.
	// A grace after a dotted note skips its lead clearance so the dots stay snug.
	it.concurrent('renders grace_spacing.png', async () => {
		expect(await testing.render('grace_spacing.musicxml')).toMatchScreenshot(
			'grace_spacing.png',
		);
	});

	// A chord as a grace note on a notation-only stave, leading a single note and a chord.
	// ponytail: lilypond_24b carries no <slur> on its graces, so the grace-chord slur is unexercised.
	it.concurrent('renders grace_chord.png', async () => {
		expect(await testing.render('grace_chord.musicxml')).toMatchScreenshot(
			'grace_chord.png',
		);
	});

	// After-graces: a grace cluster at measure end decorates the note it follows; leading graces beam too.
	// A <grace steal-time-previous> with a note after it still leads that note, as MuseScore does.
	// ponytail: no slur to after-graces. See also lilypond_24c-GraceNote-MeasureEnd.xml, lilypond_24e-GraceNote-StaffChange.xml.
	it.concurrent('renders grace_after.png', async () => {
		expect(await testing.render('grace_after.musicxml')).toMatchScreenshot(
			'grace_after.png',
		);
	});

	// Two voices on one stave via <backup>/<forward>: gaps, dotted durations, missing <stem>s.
	// M5: <chord/> members without their own <voice> belong to the voice of the note they stack on.
	it.concurrent('renders two_voices.png', async () => {
		expect(await testing.render('two_voices.musicxml')).toMatchScreenshot(
			'two_voices.png',
		);
	});

	// Four voices (SATB) split two per stave on a grand staff, plus visible source rests in a chord texture.
	it.concurrent('renders voices_grand_staff.png', async () => {
		expect(
			await testing.render('voices_grand_staff.musicxml'),
		).toMatchScreenshot('voices_grand_staff.png');
	});

	// Cross-staff notes: a voice whose notes change <staff> mid-beam, including split chords and flipped beams.
	// See also cross_stave_16ths_ghost_notes_simple.xml.
	it.concurrent('renders cross_stave.png', async () => {
		expect(await testing.render('cross_stave.musicxml')).toMatchScreenshot(
			'cross_stave.png',
		);
	});

	// Cross-staff chords spanning two or three staves draw one continuous stem (unbeamed with one flag, and beamed), honoring explicit <stem> regardless of XML note order.
	it.concurrent('renders cross_stave_chords.png', async () => {
		expect(
			await testing.render('cross_stave_chords.musicxml'),
		).toMatchScreenshot('cross_stave_chords.png');
	});

	// A cross-staff tuplet voice (Schubert, Der Lindenbaum m. 51) spaced evenly, no wider than single-staff.
	it.concurrent('renders tuplet_cross_stave.png', async () => {
		expect(
			await testing.render('tuplet_cross_stave.musicxml'),
		).toMatchScreenshot('tuplet_cross_stave.png');
	});

	// tuplet_cross_stave at referenceWidth 720: the measure fits the page instead of overflowing it.
	it.concurrent('renders tuplet_cross_stave_narrow.png', async () => {
		expect(
			await testing.render('tuplet_cross_stave.musicxml', {
				layout: { type: 'standard', referenceWidth: 720 },
			}),
		).toMatchScreenshot('tuplet_cross_stave_narrow.png');
	});

	// Explicit <beam> forward hook and backward hook directions.
	it.concurrent('renders beam_explicit_hooks.png', async () => {
		expect(
			await testing.render('beam_explicit_hooks.musicxml'),
		).toMatchScreenshot('beam_explicit_hooks.png');
	});
});
