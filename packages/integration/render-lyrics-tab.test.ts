import { describe, expect, it } from 'bun:test';
import { testing } from './setup';

/*
 * Lyrics, and tablature techniques beyond the tab clef.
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

describe('render lyrics-tab', () => {
	// Concurrent: each render borrows its own tab from the pool (see pool.ts), so
	// bun runs up to POOL_SIZE of them in parallel across separate renderer processes.

	// <lyric> basics: hyphenated syllables, gaps, multiple verses, varied pitches, below-stave marks, multi-word syllables, non-first chord notes, and lyrics on rests.
	it.concurrent('renders lyrics.png', async () => {
		expect(await testing.render('lyrics.musicxml')).toMatchScreenshot(
			'lyrics.png',
		);
	});

	// Melismas: <lyric><extend/> draws an extender line within a measure and across barlines (stopping before a trailing rest or a following syllable's grace note, honoring <extend color> and <lyric color>); a syllable without <extend/> draws none.
	it.concurrent('renders lyrics_melisma.png', async () => {
		expect(await testing.render('lyrics_melisma.musicxml')).toMatchScreenshot(
			'lyrics_melisma.png',
		);
	});

	// <lyric justify>: left, center, right, and the centered default.
	it.concurrent('renders lyrics_justify.png', async () => {
		expect(await testing.render('lyrics_justify.musicxml')).toMatchScreenshot(
			'lyrics_justify.png',
		);
	});

	// <elision>: several syllables on one note, empty <elision/> underties, and per-span <text>/<elision> styling.
	it.concurrent('renders lyrics_elision.png', async () => {
		expect(await testing.render('lyrics_elision.musicxml')).toMatchScreenshot(
			'lyrics_elision.png',
		);
	});

	// <humming/> and <laughing/> lyrics; <end-line/> and <end-paragraph/> change nothing.
	it.concurrent('renders lyrics_sounds.png', async () => {
		expect(await testing.render('lyrics_sounds.musicxml')).toMatchScreenshot(
			'lyrics_sounds.png',
		);
	});

	// Lyrics under two voices: per-side verse rows, plus <lyric placement="above"> clearing stems, high notes, and slurs.
	// See also lilypond_61c-Lyrics-Pianostaff.xml and lilypond_61e-Lyrics-Chords.xml.
	it.concurrent('renders lyrics_two_voices.png', async () => {
		expect(
			await testing.render('lyrics_two_voices.musicxml'),
		).toMatchScreenshot('lyrics_two_voices.png');
	});

	// TAB hammer-ons/pull-offs from <slur>s or <technical> markers, drawn as plain arcs without H/P labels.
	// Covers chords, slur+slide overlap, a slur spanning techniques, and a stray Guitar Pro slur start.
	it.concurrent('renders tab_hammer_pull.png', async () => {
		expect(await testing.render('tab_hammer_pull.musicxml')).toMatchScreenshot(
			'tab_hammer_pull.png',
		);
	});

	// tab_hammer_pull at a width that breaks between M3 and M4, splitting the pull-off tie across systems.
	// The width is load-bearing: at 320 and up M3 and M4 share a system and nothing splits.
	it.concurrent('renders tab_hammer_pull_wrap.png', async () => {
		expect(
			await testing.render('tab_hammer_pull.musicxml', {
				layout: { type: 'standard', referenceWidth: 300 },
			}),
		).toMatchScreenshot('tab_hammer_pull_wrap.png');
	});

	// Explicit <hammer-on>/<pull-off> labels enabled on tab_hammer_pull: M8 and M10 print H/P while plain slurs stay unlabeled.
	it.concurrent('renders tab_hammer_pull_text.png', async () => {
		expect(
			await testing.render('tab_hammer_pull.musicxml', {
				showTabHammerPullText: true,
			}),
		).toMatchScreenshot('tab_hammer_pull_text.png');
	});

	// TAB H/P labels across long slurs, chord/words clearance, mixed chords, cross-barline, same-beat and staggered voices, and system wraps.
	it.concurrent('renders tab_hammer_pull_labels.png', async () => {
		expect(
			await testing.render('tab_hammer_pull_labels.musicxml', {
				showTabHammerPullText: true,
			}),
		).toMatchScreenshot('tab_hammer_pull_labels.png');
	});

	// TAB ties vs slurs: a tied (held) fret is dropped, a slurred fret change prints.
	// A fully held beat keeps a ghost note so the tab stays aligned (see vexflowTabTickables).
	it.concurrent('renders tab_tie.png', async () => {
		expect(await testing.render('tab_tie.musicxml')).toMatchScreenshot(
			'tab_tie.png',
		);
	});

	// TAB grace notes: single, paired, and slurred to the main note.
	it.concurrent('renders tab_grace.png', async () => {
		expect(await testing.render('tab_grace.musicxml')).toMatchScreenshot(
			'tab_grace.png',
		);
	});

	// Notation+TAB parts: a TAB grace fret aligns under its grace notehead, not dragged by an accidental.
	it.concurrent('renders tab_grace_notation_align.png', async () => {
		expect(
			await testing.render('tab_grace_notation_align.musicxml'),
		).toMatchScreenshot('tab_grace_notation_align.png');
	});

	// Like tab_grace_notation_align with grace CHORDS before main chords that carry their own accidentals.
	// Guards against the main chord's accidental dragging the grace frets right (old shared modLeftPx).
	it.concurrent('renders tab_grace_chord_align.png', async () => {
		expect(
			await testing.render('tab_grace_chord_align.musicxml'),
		).toMatchScreenshot('tab_grace_chord_align.png');
	});

	// TAB <slide>s up and down, drawn as tilted lines; 'sl.' labels off by default (showTabSlideText).
	it.concurrent('renders tab_slide.png', async () => {
		expect(await testing.render('tab_slide.musicxml')).toMatchScreenshot(
			'tab_slide.png',
		);
	});

	it.concurrent('renders tab_slide_text.png', async () => {
		expect(
			await testing.render('tab_slide.musicxml', {
				showTabSlideText: true,
			}),
		).toMatchScreenshot('tab_slide_text.png');
	});

	// The same slides on a notation stave and a TAB stave; the TAB string line is erased under each slide.
	it.concurrent('renders tab_slide_notation.png', async () => {
		expect(
			await testing.render('tab_slide_notation.musicxml'),
		).toMatchScreenshot('tab_slide_notation.png');
	});

	// TAB slide line-types (dashed, dotted, solid) and multi-note/non-lead chord slides.
	it.concurrent('renders tab_slide_styles.png', async () => {
		expect(await testing.render('tab_slide_styles.musicxml')).toMatchScreenshot(
			'tab_slide_styles.png',
		);
	});

	// TAB <bend>s: whole/half step, bend-and-release, angled shape, pre-bend, whammy bar, <with-bar/>.
	// A words direction over a bend clears the arrow and its label.
	it.concurrent('renders tab_bend.png', async () => {
		expect(await testing.render('tab_bend.musicxml')).toMatchScreenshot(
			'tab_bend.png',
		);
	});

	// TAB vibrato runs to the next note or the bar's end, whichever comes first.
	it.concurrent('renders tab_vibrato.png', async () => {
		expect(await testing.render('tab_vibrato.musicxml')).toMatchScreenshot(
			'tab_vibrato.png',
		);
	});

	// TAB <other-technical> text annotations (P.M., x), and a words direction clearing a slur's arc.
	it.concurrent('renders tab_annotation.png', async () => {
		expect(await testing.render('tab_annotation.musicxml')).toMatchScreenshot(
			'tab_annotation.png',
		);
	});

	// Words directions on a TAB part centered on their note column, with varied text widths.
	// On a first note the word gets leading room (leadingWordsPad); at a system start behind a repeat
	// it is bounded to the note area. Unjustified last system (see system_break).
	it.concurrent('renders tab_words_align.png', async () => {
		expect(await testing.render('tab_words_align.musicxml')).toMatchScreenshot(
			'tab_words_align.png',
		);
	});

	// TAB chords of varied density, a grace before a chord, and string/fret derived from <staff-tuning>
	// for pitch-only notes (highest string that reaches it; see derivePosition in voice-translator.ts).
	it.concurrent('renders tab_chord.png', async () => {
		expect(await testing.render('tab_chord.musicxml')).toMatchScreenshot(
			'tab_chord.png',
		);
	});

	// TAB natural <harmonic>s: the fret wrapped in <> (notes.ts tabPositions), on single notes and chords.
	// styleFrets bolds the digit but leaves the brackets unbolded on purpose.
	it.concurrent('renders tab_harmonic.png', async () => {
		expect(await testing.render('tab_harmonic.musicxml')).toMatchScreenshot(
			'tab_harmonic.png',
		);
	});

	// Notation+TAB: a rest keeps the staves aligned, the TAB reserving its beat as blank space.
	it.concurrent('renders tab_notation_rest.png', async () => {
		expect(
			await testing.render('tab_notation_rest.musicxml'),
		).toMatchScreenshot('tab_notation_rest.png');
	});

	// Notation+TAB with dotted, double-dotted and triplet rhythms; TAB frets stay under their noteheads,
	// including a triplet opening on a tied-into (omitted) fret, from the jazz corpus m. 25.
	it.concurrent('renders tab_notation_durations.png', async () => {
		expect(
			await testing.render('tab_notation_durations.musicxml'),
		).toMatchScreenshot('tab_notation_durations.png');
	});

	it.concurrent('renders tab_notation_durations_stems_below.png', async () => {
		expect(
			await testing.render('tab_notation_durations.musicxml', {
				tabStemPlacement: 'below',
			}),
		).toMatchScreenshot('tab_notation_durations_stems_below.png');
	});

	it.concurrent('renders tab_notation_durations_stems_above.png', async () => {
		expect(
			await testing.render('tab_notation_durations.musicxml', {
				tabStemPlacement: 'above',
			}),
		).toMatchScreenshot('tab_notation_durations_stems_above.png');
	});

	it.concurrent('renders tab_beams_below.png', async () => {
		expect(
			await testing.render('tab_beams.musicxml', {
				tabStemPlacement: 'below',
			}),
		).toMatchScreenshot('tab_beams_below.png');
	});

	it.concurrent('renders tab_beams_above.png', async () => {
		expect(
			await testing.render('tab_beams.musicxml', {
				tabStemPlacement: 'above',
			}),
		).toMatchScreenshot('tab_beams_above.png');
	});

	it.concurrent('renders tab_notation_durations_no_notation.png', async () => {
		expect(
			await testing.render('tab_notation_durations.musicxml', {
				showNotation: false,
			}),
		).toMatchScreenshot('tab_notation_durations_no_notation.png');
	});

	// Chord symbols and fret diagrams written on the notation staff, moved to the tab when it is
	// hidden: over frets, between them (measure 2) and over a tab rest (measure 3).
	it.concurrent('renders tab_only_harmony.png', async () => {
		expect(
			await testing.render('tab_only_harmony.musicxml', {
				showNotation: false,
			}),
		).toMatchScreenshot('tab_only_harmony.png');
	});

	it.concurrent('renders tab_notation_durations_no_tab.png', async () => {
		expect(
			await testing.render('tab_notation_durations.musicxml', {
				showTabs: false,
			}),
		).toMatchScreenshot('tab_notation_durations_no_tab.png');
	});

	// Voice over piano with lyrics and piano tuplet brackets (incl. cross-staff) sharing the gap between.
	it.concurrent('renders lyrics_voice_and_piano.png', async () => {
		expect(
			await testing.render('lyrics_voice_and_piano.musicxml'),
		).toMatchScreenshot('lyrics_voice_and_piano.png');
	});

	// Lettered tab frets (<staff-details show-frets="letters">) and per-line <line-detail> on a tab stave.
	it.concurrent('renders tab_letter_frets.png', async () => {
		expect(await testing.render('tab_letter_frets.musicxml')).toMatchScreenshot(
			'tab_letter_frets.png',
		);
	});

	// lyric@time-only pass prefixes and per-verse <lyric-font> sizing without <text font-size>.
	it.concurrent('renders lyrics_time_only_verse_fonts.png', async () => {
		expect(
			await testing.render('lyrics_time_only_verse_fonts.musicxml'),
		).toMatchScreenshot('lyrics_time_only_verse_fonts.png');
	});
});
