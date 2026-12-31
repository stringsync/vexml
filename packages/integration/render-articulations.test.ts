import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Articulations, ornaments, tremolos, technical marks, fermatas and arpeggios.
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

describe('render articulations', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// Staccato, accent, tenuto, staccatissimo placed by stem direction, beams, and a second voice.
	it.concurrent('renders articulations.png', async () => {
		expect(await testing.render('articulations.musicxml')).toMatchScreenshot(
			'articulations.png',
		);
	});

	// The rest of <articulations>, plus <other-articulation> and <other-notation> (lilypond_32a-Notations M3-6).
	it.concurrent('renders articulations_extended.png', async () => {
		expect(
			await testing.render('articulations_extended.musicxml'),
		).toMatchScreenshot('articulations_extended.png');
	});

	// <soft-accent> on notes with stems down and up, placed opposite the stem.
	it.concurrent('renders soft_accent.png', async () => {
		expect(await testing.render('soft_accent.musicxml')).toMatchScreenshot(
			'soft_accent.png',
		);
	});

	// <ornaments> vocabulary: trills, turns, mordents, long/compound mordents, <accidental-mark>, <other-ornament>.
	// Source: lilypond_32a-Notations M7-11, 33a-Spanners M6; see also ornaments.xml, lilypond_33f-Trill-EndingOnGraceNote.xml.
	it.concurrent('renders ornaments.png', async () => {
		expect(await testing.render('ornaments.musicxml')).toMatchScreenshot(
			'ornaments.png',
		);
	});

	// Single-note <tremolo> slashes on one-note tuplets (unbracketed numerals) and on non-first chord notes.
	// Start/stop tremolos are in beam_tremolo_extras.png.
	it.concurrent('renders tremolo.png', async () => {
		expect(await testing.render('tremolo.musicxml')).toMatchScreenshot(
			'tremolo.png',
		);
	});

	// <beam fan="accel"/"rit"> and two-note <tremolo type="start"/"stop">.
	// beam@repeater is deprecated in MusicXML 3.0 and ignored.
	it.concurrent('renders beam_tremolo_extras.png', async () => {
		expect(
			await testing.render('beam_tremolo_extras.musicxml'),
		).toMatchScreenshot('beam_tremolo_extras.png');
	});

	// <tremolo type="unmeasured"> on a quarter and a half, after a three-stroke single tremolo.
	it.concurrent('renders tremolo_unmeasured.png', async () => {
		expect(
			await testing.render('tremolo_unmeasured.musicxml'),
		).toMatchScreenshot('tremolo_unmeasured.png');
	});

	// <technical> marks on a notation stave: bowing, harmonics, fingering, pluck, tongue, harmon-mute,
	// hole, arrow, handbell, tap, open and more; beam-side marks clear the beam (see StaveArticulation).
	// The tab side of <technical> is in tab_bend, tab_hammer_pull, tab_harmonic and tab_annotation.
	it.concurrent('renders technical_marks.png', async () => {
		expect(await testing.render('technical_marks.musicxml')).toMatchScreenshot(
			'technical_marks.png',
		);
	});

	// <fingering> on grand-staff chords (above and below) and mixed above/below fingerings on one note.
	it.concurrent('renders fingering.png', async () => {
		expect(await testing.render('fingering.musicxml')).toMatchScreenshot(
			'fingering.png',
		);
	});

	// <technical><string> rings stacked outside any <fingering>, regardless of document order, incl. chords.
	// The low chord pins the draw-pass column build (DrawPass.pinTechnicals) over vexflow's stacking.
	it.concurrent('renders string_numbers.png', async () => {
		expect(await testing.render('string_numbers.musicxml')).toMatchScreenshot(
			'string_numbers.png',
		);
	});

	// <fermata> shapes, upright and inverted, side set by type not stem, plus <barline> fermatas.
	it.concurrent('renders fermata.png', async () => {
		expect(await testing.render('fermata.musicxml')).toMatchScreenshot(
			'fermata.png',
		);
	});

	// <fermata>s on rests, whole-measure and quarter, upright and inverted.
	it.concurrent('renders rest-fermata.png', async () => {
		expect(await testing.render('rest-fermata.musicxml')).toMatchScreenshot(
			'rest-fermata.png',
		);
	});

	// <fermata>s on rests in two voices: the lower voice inverts unless marked upright; one voice alone stays above.
	it.concurrent('renders fermata_rest_voices.png', async () => {
		expect(
			await testing.render('fermata_rest_voices.musicxml'),
		).toMatchScreenshot('fermata_rest_voices.png');
	});

	// <arpeggiate unbroken="yes"> joins both grand-staff hands into one roll; plain stays per stave.
	it.concurrent('renders arpeggio_unbroken.png', async () => {
		expect(
			await testing.render('arpeggio_unbroken.musicxml'),
		).toMatchScreenshot('arpeggio_unbroken.png');
	});

	// <arpeggiate> undirected, direction="up", direction="down", and partial subset on a chord.
	it.concurrent('renders arpeggio.png', async () => {
		expect(await testing.render('arpeggio.musicxml')).toMatchScreenshot(
			'arpeggio.png',
		);
	});

	// <non-arpeggiate> bottom/top bracket on a chord, with arpeggiated chords as the control.
	it.concurrent('renders non_arpeggiate.png', async () => {
		expect(await testing.render('non_arpeggiate.musicxml')).toMatchScreenshot(
			'non_arpeggiate.png',
		);
	});

	// <harmonic><natural/> as diamond noteheads on single notes and chords; tab counterpart is tab_harmonic.
	it.concurrent('renders harmonic.png', async () => {
		expect(await testing.render('harmonic.musicxml')).toMatchScreenshot(
			'harmonic.png',
		);
	});

	// Explicit above/below placement on regular articulations, SMuFL other-articulation, and <strong-accent type="down">.
	it.concurrent('renders articulation_placement_marcato.png', async () => {
		expect(
			await testing.render('articulation_placement_marcato.musicxml'),
		).toMatchScreenshot('articulation_placement_marcato.png');
	});

	// Guitar <bend> arrows and <other-technical> labels/glyphs on a standard notation stave.
	it.concurrent('renders notation_bend_other_technical.png', async () => {
		expect(
			await testing.render('notation_bend_other_technical.musicxml'),
		).toMatchScreenshot('notation_bend_other_technical.png');
	});

	// Numbered <arpeggiate number> rolls: stacked ranges on one chord, shared-number cross-voice/cross-staff joins, and distinct-number voice separation.
	it.concurrent('renders arpeggio_numbered.png', async () => {
		expect(
			await testing.render('arpeggio_numbered.musicxml'),
		).toMatchScreenshot('arpeggio_numbered.png');
	});

	// Plain unnumbered same-staff multi-voice <arpeggiate/> joins clear of lower-voice accidentals; opposing directions and unbroken="no" stay separate.
	it.concurrent('renders arpeggio_voices.png', async () => {
		expect(await testing.render('arpeggio_voices.musicxml')).toMatchScreenshot(
			'arpeggio_voices.png',
		);
	});

	// Woodwind <hole> shapes, types, and half-closed locations, plus two-headed, extended-style, and circular <arrow>s.
	it.concurrent('renders technical_holes_arrows.png', async () => {
		expect(
			await testing.render('technical_holes_arrows.musicxml'),
		).toMatchScreenshot('technical_holes_arrows.png');
	});
});
