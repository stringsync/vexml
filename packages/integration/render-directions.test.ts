import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Tempo, words, dynamics, direction lines and symbols, rehearsal marks, harmony, figured bass and chord diagrams.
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

describe('render directions', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// <metronome> marks (including beat-unit long), lifted clear of high notes and stacked above a chord symbol.
	it.concurrent('renders tempo.png', async () => {
		expect(await testing.render('tempo.musicxml')).toMatchScreenshot(
			'tempo.png',
		);
	});

	// <metronome> variants: <beat-unit-dot>, unit = unit, parentheses, <metronome-note> and <metronome-dot>.
	// Limit: playback reads the bpm as quarter-note bpm and ignores the swing figure.
	it.concurrent('renders tempo_beat_unit_dot.png', async () => {
		expect(
			await testing.render('tempo_beat_unit_dot.musicxml'),
		).toMatchScreenshot('tempo_beat_unit_dot.png');
	});

	// <beat-unit-tied>, <metronome-arrows>, <metronome-tied>, and justify on a metronome mark.
	it.concurrent('renders tempo_metronome_extras.png', async () => {
		expect(
			await testing.render('tempo_metronome_extras.musicxml'),
		).toMatchScreenshot('tempo_metronome_extras.png');
	});

	// <words> directions: placement above/below, lifted clear of notes, slurs and tuplet numbers,
	// end-of-bar/over-rest anchoring, <other-direction>, and inline compound words/dynamics directions.
	it.concurrent('renders words.png', async () => {
		expect(await testing.render('words.musicxml')).toMatchScreenshot(
			'words.png',
		);
	});

	// Text formatting on <words>, <rehearsal> and <dynamics>: style, weight, size, underline,
	// every enclosure shape, justify and halign, one attribute per measure.
	it.concurrent('renders text_formatting.png', async () => {
		expect(await testing.render('text_formatting.musicxml')).toMatchScreenshot(
			'text_formatting.png',
		);
	});

	// documentFonts: text takes its document's font-family, word-font and lyric-font faces.
	// The mono face is pinned because Chromium resolves generic monospace inconsistently.
	it.concurrent('renders text_font_family.png', async () => {
		expect(
			await testing.render('text_font_family.musicxml', {
				documentFonts: true,
			}),
		).toMatchScreenshot('text_font_family.png');
	});

	// <score-timewise> input is regrouped as partwise and renders like a partwise score.
	it.concurrent('renders score_timewise.png', async () => {
		expect(await testing.render('score_timewise.musicxml')).toMatchScreenshot(
			'score_timewise.png',
		);
	});

	// Lyric and dynamic font-size read relative to <defaults> lyric-font and music-font sizes.
	it.concurrent('renders text_lyric_music_font.png', async () => {
		expect(
			await testing.render('text_lyric_music_font.musicxml'),
		).toMatchScreenshot('text_lyric_music_font.png');
	});

	// <attributes><directive>, direction directive="yes", and <offset> shifting words and chords.
	it.concurrent('renders directives_offsets.png', async () => {
		expect(
			await testing.render('directives_offsets.musicxml'),
		).toMatchScreenshot('directives_offsets.png');
	});

	// <offset> across dynamics, hairpins, pedals, rehearsals, tempos, words, and harmonies,
	// including sub-beat interpolation, staff-aware anchoring, and mid-measure <divisions> changes.
	it.concurrent('renders direction_offsets.png', async () => {
		expect(
			await testing.render('direction_offsets.musicxml'),
		).toMatchScreenshot('direction_offsets.png');
	});

	// The full <dynamics> vocabulary as SMuFL glyphs, plus <other-dynamics> and note-attached <notations><dynamics>.
	// A repeated level prints once; accents like sfz always print.
	it.concurrent('renders dynamics.png', async () => {
		expect(await testing.render('dynamics.musicxml')).toMatchScreenshot(
			'dynamics.png',
		);
	});

	// <bracket> line-end/line-type variants and <dashes>, alone and trailing "cresc." (lilypond_33a-Spanners M10-15),
	// plus below-staff dashes, bracket, octave-shift and pedal spanners clearing lyrics.
	// TODO: line-end="arrow" draws as "down", wavy falls back to solid, wrapped spans are dropped.
	it.concurrent('renders direction_lines.png', async () => {
		expect(await testing.render('direction_lines.musicxml')).toMatchScreenshot(
			'direction_lines.png',
		);
	});

	// Symbol-style directions: damp, damp-all, eyeglasses, string-mute, staff-divide, principal-voice, <symbol>.
	it.concurrent('renders direction_symbols.png', async () => {
		expect(
			await testing.render('direction_symbols.musicxml'),
		).toMatchScreenshot('direction_symbols.png');
	});

	// <percussion> pictograms, <other-percussion>, <accordion-registration> and <scordatura> directions.
	it.concurrent('renders direction_pictograms.png', async () => {
		expect(
			await testing.render('direction_pictograms.musicxml'),
		).toMatchScreenshot('direction_pictograms.png');
	});

	// Direction <image> elements: embedded PNG data URIs sized by width/height/proportional/natural,
	// placed above/below with halign and collision clearance, skipping remote http(s) URLs.
	it.concurrent('renders direction_images.png', async () => {
		expect(await testing.render('direction_images.musicxml')).toMatchScreenshot(
			'direction_images.png',
		);
	});

	// Direction <image> elements bundled inside a compressed .mxl archive, resolved relative to the rootfile.
	it.concurrent('renders direction_images_mxl.png', async () => {
		expect(await testing.render('direction_images_mxl.mxl')).toMatchScreenshot(
			'direction_images_mxl.png',
		);
	});

	// <segno> and <coda> drawn as SMuFL glyphs at the measure's left edge, stacked clear of text.
	// Engraving only: D.C./D.S. playback is deliberately out of scope; sign placement/offset is ignored.
	// See also stave_repetitions_coda_etc_positioning.xml.
	it.concurrent('renders navigation.png', async () => {
		expect(await testing.render('navigation.musicxml')).toMatchScreenshot(
			'navigation.png',
		);
	});

	// <rehearsal> marks: boxed above the measure number, lifted over high notes, widened for long labels, and inline compound runs in one box.
	it.concurrent('renders rehearsal.png', async () => {
		expect(await testing.render('rehearsal.musicxml')).toMatchScreenshot(
			'rehearsal.png',
		);
	});

	// <harp-pedals> diagrams: all centered, raised/lowered, placed below, and partially specified.
	it.concurrent('renders harp_pedals.png', async () => {
		expect(await testing.render('harp_pedals.musicxml')).toMatchScreenshot(
			'harp_pedals.png',
		);
	});

	// <harmony> chord symbols: alters, slash bass, <degree>s, <inversion>, <bass-separator>, stack-degrees,
	// use-symbols, consecutive offsetless changes spread horizontally across a note, and lifting clear of
	// high notes, staccatos, ties and a tuplet (from LP-21-Jazz-I-G6-Day-1-04-Exercise-3 M3).
	// ponytail: above-stave tuplet brackets aren't obstacles.
	it.concurrent('renders harmony.png', async () => {
		expect(await testing.render('harmony.musicxml')).toMatchScreenshot(
			'harmony.png',
		);
	});

	// A chord symbol over a note with a grace: collision uses the notehead, not the grace's bogus bbox.
	it.concurrent('renders harmony_grace.png', async () => {
		expect(await testing.render('harmony_grace.musicxml')).toMatchScreenshot(
			'harmony_grace.png',
		);
	});

	// <harmony><staff> routes chord symbols, Roman numerals, and fret frames to the named staff, alongside beat-0 post-backup clefs.
	it.concurrent('renders harmony_staff.png', async () => {
		expect(await testing.render('harmony_staff.musicxml')).toMatchScreenshot(
			'harmony_staff.png',
		);
	});

	// <harmony type="alternate"> stacks over its primary: held, spread, and with a fret frame on either or both.
	// Measure 3 is the control: two primary chords stay spread.
	it.concurrent('renders harmony_alternate.png', async () => {
		expect(
			await testing.render('harmony_alternate.musicxml'),
		).toMatchScreenshot('harmony_alternate.png');
	});

	// The <kind> vocabulary through the ninths plus kind="none" (N.C. and text override), pinning HARMONY_KIND_SUFFIX (score-reader.ts).
	// ponytail: 11ths/13ths, sus/added and function kinds have no measure; lilypond_71f stops at ninths.
	it.concurrent('renders harmony_kinds.png', async () => {
		expect(await testing.render('harmony_kinds.musicxml')).toMatchScreenshot(
			'harmony_kinds.png',
		);
	});

	// Roman numeral analysis from <harmony><numeral> and deprecated <function>, hung below the stave:
	// inversions, qualities, <numeral-alter>, <numeral-key>, placement="above", clearing ledgers and lyrics.
	it.concurrent('renders harmony_analysis.png', async () => {
		expect(await testing.render('harmony_analysis.musicxml')).toMatchScreenshot(
			'harmony_analysis.png',
		);
	});

	// <figured-bass>: single figures, prefixed stacks in document order, parentheses, slash suffix (lilypond_74a).
	// ponytail: slash prints as a trailing solidus (FIGURE_SIGN).
	// See also lilypond_46g-PickupMeasure-Chordnames-FiguredBass.xml.
	it.concurrent('renders figured_bass.png', async () => {
		expect(await testing.render('figured_bass.musicxml')).toMatchScreenshot(
			'figured_bass.png',
		);
	});

	it.concurrent('renders figured_bass_extenders_durations.png', async () => {
		expect(
			await testing.render('figured_bass_extenders_durations.musicxml'),
		).toMatchScreenshot('figured_bass_extenders_durations.png');
	});

	// Cross-system <bracket>/<dashes>, custom dash/space lengths, @end-length, and arrow/both ends.
	it.concurrent('renders direction_lines_cross_system.png', async () => {
		expect(
			await testing.render('direction_lines_cross_system.musicxml'),
		).toMatchScreenshot('direction_lines_cross_system.png');
	});

	// <harmony><frame> fret boxes: first-fret, barre, compact boxes without <first-fret> ('Bumpin' on Wes'),
	// lifting clear of words and high notes, print-frame="no", unplayed="", <frame-frets>, and <frame-note><fingering>.
	it.concurrent('renders chord_diagram.png', async () => {
		expect(await testing.render('chord_diagram.musicxml')).toMatchScreenshot(
			'chord_diagram.png',
		);
	});

	// Adjacent fret boxes across a barline at a narrow width are nudged apart, also after both lift
	// clear of high notes (from Bass-LP-05-Fretboard M15).
	it.concurrent('renders chord_diagram_adjacent.png', async () => {
		expect(
			await testing.render('chord_diagram_adjacent.musicxml', {
				layout: { type: 'standard', referenceWidth: 500 },
			}),
		).toMatchScreenshot('chord_diagram_adjacent.png');
	});

	// chord_diagram_adjacent at 420px: a pair against the right margin packs leftward side by side
	// instead of both clamping to one x.
	it.concurrent('renders chord_diagram_adjacent_squeezed.png', async () => {
		expect(
			await testing.render('chord_diagram_adjacent.musicxml', {
				layout: { type: 'standard', referenceWidth: 420 },
			}),
		).toMatchScreenshot('chord_diagram_adjacent_squeezed.png');
	});

	// A fret box on the last note against the system's right edge is clamped inside the canvas.
	it.concurrent('renders chord_diagram_edge.png', async () => {
		expect(
			await testing.render('chord_diagram_edge.musicxml', {
				layout: { type: 'standard', referenceWidth: 500 },
			}),
		).toMatchScreenshot('chord_diagram_edge.png');
	});

	// A fret box on the lower of two parts stays in that part's headroom, widening the inter-part gap.
	// The <harmony> is duplicated per voice, as Guitar Pro writes it, yet draws once.
	it.concurrent('renders chord_diagram_lower_part.png', async () => {
		expect(
			await testing.render('chord_diagram_lower_part.musicxml'),
		).toMatchScreenshot('chord_diagram_lower_part.png');
	});

	// <direction> <staff> routing on a grand staff: dynamics and wedges land by their staff; per-staff clef change.
	it.concurrent('renders staff_dynamics.png', async () => {
		expect(await testing.render('staff_dynamics.musicxml')).toMatchScreenshot(
			'staff_dynamics.png',
		);
	});

	// Debussy's Mandoline m.37: a dynamic beside a long cross-staff stem moves sideways to clear it.
	it.concurrent('renders dynamics_cross_stave.png', async () => {
		expect(
			await testing.render('dynamics_cross_stave.musicxml'),
		).toMatchScreenshot('dynamics_cross_stave.png');
	});

	// Cross-cutting @color and @print-object across directions, spanners, lyrics, barlines, harmony, and notations.
	it.concurrent('renders styling_color_print_object.png', async () => {
		expect(
			await testing.render('styling_color_print_object.musicxml'),
		).toMatchScreenshot('styling_color_print_object.png');
	});

	// Text decorations (@overline, @line-through, @letter-spacing, @line-height, @dir) and font styling on credits, part-name, harmony, figured-bass, metronome, and lyrics.
	it.concurrent('renders text_decorations_fonts.png', async () => {
		expect(
			await testing.render('text_decorations_fonts.musicxml', {
				showHeader: true,
				documentFonts: true,
			}),
		).toMatchScreenshot('text_decorations_fonts.png');
	});

	// Polychords (harmony.chords[1..]) stacked over a dividing bar and <kind halign/valign> alignment.
	it.concurrent('renders harmony_polychords_alignment.png', async () => {
		expect(
			await testing.render('harmony_polychords_alignment.musicxml'),
		).toMatchScreenshot('harmony_polychords_alignment.png');
	});

	// Multiple <metronome> marks in one measure, custom <metronome-relation>, and non-note <footnote>/<level> marks.
	it.concurrent('renders metronome_multi_editorial.png', async () => {
		expect(
			await testing.render('metronome_multi_editorial.musicxml'),
		).toMatchScreenshot('metronome_multi_editorial.png');
	});
});
