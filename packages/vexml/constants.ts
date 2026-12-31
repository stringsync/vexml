import type { LoupeOptions } from './loupe';

// Tunable magic numbers, centralized. Spacing/margins are px at the reference layout
// width; the finished result is then scaled to its container.

/** The most device px² any one canvas vexml makes may hold. Size a canvas, or a budget of
 * canvases, so its bitmap area stays at or under this. */
export const MAX_CANVAS_AREA =
	// iOS WebKit refuses to GPU-back a canvas past 4096², and a long score at dpr 3 blows well
	// past it: the engraving alone reaches ~37M px, and the page is killed for memory once a few
	// canvases that size pile up.
	4096 * 4096;

/** How many device px² of tiles one surface (the engraving, or a content layer) may keep
 * painted at once. */
export const TILE_BUDGET =
	// A surface whose painted tiles fit is painted whole; a bigger one keeps the tiles in view
	// and as many recent ones as fit, and repaints the rest as they scroll back in.
	MAX_CANVAS_AREA;

/** A tile's side in CSS px. */
export const TILE_SIZE =
	// 512-1536 device px from dpr 1 to 3: well under every browser's per-canvas limits, and
	// small enough that a view paints only what it shows.
	512;

/** Default standard-layout width. */
export const DEFAULT_WIDTH = 900;

/** Default stem stroke width (px) when the document declares no `<appearance>` stem width. */
export const DEFAULT_STEM_WIDTH =
	// Bravura's SMuFL engraving default (0.12 spaces at 10px/space): thinner than stave lines
	// (Behind Bars p. 13) without anti-aliasing to faint grey on 1x screens.
	1.2;

// VexFlow’s default beam width, also used for the heavy stroke of a closing barline.
export const DEFAULT_BEAM_WIDTH = 5;

/** Default notation stave-line thickness (px) when the document declares no `<appearance>` staff width. */
export const DEFAULT_STAFF_LINE_WIDTH =
	// Bravura's SMuFL engraving default (0.13 spaces at 10px/space), paired with DEFAULT_STEM_WIDTH.
	1.3;

/** Left/right page margin. Leaves room for the brace/bracket drawn left of the stave. */
export const PAGE_MARGIN_X = 15;

/** Room a sticky panoramic fold leaves after its widest key signature before its edge. */
export const FOLD_PADDING = 6;

/** How far the shadow a sticky panoramic fold casts reaches over the music beside it. */
export const FOLD_SHADOW_WIDTH = 14;

/** Top margin: the first system's y. */
export const PAGE_MARGIN_TOP = 40;

/** Top margin when the first measure carries a metronome mark (extra headroom so the
 * mark can lift clear of a high first note). */
export const PAGE_MARGIN_TOP_WITH_TEMPO = 70;

/** Bottom whitespace kept below the lowest drawn content. */
export const PAGE_MARGIN_BOTTOM = 40;

/** Stave bottom-text line a pedal mark draws on. */
export const PEDAL_BOTTOM_TEXT_LINE =
	// The stave bottom-text line a pedal mark ("Ped…*" text or bracket) draws on, and the
	// glyph descent below it. Grow the crop to that line plus the margin so the mark isn't
	// clipped.
	// vexflow's PedalMarking adds 3 to its line=0.
	3;
export const PEDAL_BOTTOM_MARGIN = 12;

/** How far a pedal mark's ink rises above its baseline. */
export const PEDAL_INK_RISE =
	// How far the pedal's ink rises above that baseline: the "Ped."/"*" glyphs measure ~23px
	// tall and the bracket only 10, so this is the taller of the two. The band it defines is
	// what gets dropped clear of notes hanging below the staff.
	24;

/** Vertical gap between stacked systems, plus room for the next system's notes that
 * rise above its top staff. The default for `Config.systemSpacing`. */
export const SYSTEM_GAP = 30;

/** The smallest vertical gap between staves within one part; the music can open it further. */
export const INTRA_PART_SPACING =
	// The smallest vertical gap between staves within one part; the music can open it further.
	// It exceeds INTER_PART_SPACING so a brace-joined group reads as one instrument.
	// The draw pass opens it wherever the music needs it (see SpillResolver.spacedOffsets).
	// Keep it a different number from INTER_PART_SPACING: the re-spacing pass tells a
	// within-part gap from a between-part one by its planned size. 100 leaves 6 staff spaces
	// of air between the two staves, about what a reference engraving gives a grand staff with
	// nothing in the gap. It used to be the whole answer at 120, sized for music it couldn't
	// see.
	100;

/** Vertical gap between adjacent parts. */
export const INTER_PART_SPACING = 80;

/** Minimum air between one stave's music and the next stave's. */
export const STAVE_CLEARANCE =
	// The air always kept between what one stave's music reaches down to and what the next
	// stave's reaches up to, however far the notes spill past their staff lines (see
	// SpillResolver.spacedOffsets).
	// Both gaps above are the *planned* spacing, sized for ordinary music; when the drawn
	// notes spill far enough to close that gap, the draw pass widens it by what this needs.
	12;

/** Width (px) of one column when measuring how far notes spill past a stave. */
export const SPILL_COLUMN =
	// Width of one x column in a stave's spill profile. Spill is measured per column, and two
	// staves only push each other apart where their profiles overlap, so a deep stem hanging
	// over an empty patch of the stave below costs nothing.
	// Per-column spill keeps a gap sized for the one bar that needs it rather than for the
	// worst drop plus the worst rise in the system. 8 is coarse enough that a notehead and a
	// stem a few px apart share a column (they'd read as colliding anyway), fine enough that
	// one bar's extremes stay out of its neighbours'.
	8;

/** Absolute floor for a measure's note area. */
export const BASE_VOICE_WIDTH = 80;

/** Reference note value for the logarithmic spacing curve: VexFlow ticks in a quarter
 * note (RESOLUTION / 4). A quarter note gets exactly one `noteSpacing` of width. */
export const QUARTER_NOTE_TICKS = 4096;

/** Extra note width per doubling of duration, as a fraction of `noteSpacing`. */
export const LOG_SPACING_RATIO =
	// Logarithmic spacing curve shape: extra note width per *doubling* of duration, as a
	// fraction of `noteSpacing` (and that much less per halving). ~0.17 reproduces the ~+50px-
	// per-8-notes-per-doubling that engravers use. The shape is fixed here; `noteSpacing`
	// scales the whole curve.
	0.17;

/** Floor on the curve's per-note multiplier, so very short notes (32nds and below) keep
 * a sane share before the collision-free minimum takes over. */
export const MIN_LOG_FACTOR = 0.4;

/** Estimated width (px) of the lead glyphs of a continuation measure, which carries only a barline. */
export const LEAD_BARLINE =
	// Lead glyph width estimate (px a stave prints before its notes): a continuation measure
	// carries only a barline. Lead estimates are deliberately generous so notes never collide
	// with the glyphs; measure stave.getNoteStartX() if exact alignment is ever needed.
	12;

/** Lead glyph width for a clef, re-stated at every system start. */
export const LEAD_CLEF = 32;

/** Lead glyph width for a mid-system clef CHANGE, which draws at vexflow's smaller
 * "change clef" size rather than the full system-start size. */
export const LEAD_CLEF_CHANGE = 24;

/** Lead glyph width for a key signature, when present. */
export const LEAD_KEY = 40;

/** Extra lead per double flat in a theoretical key (past 7 flats): Bravura's double flat is
 * about three quarters of a staff space wider than its flat. A double sharp is no wider than
 * a sharp, so it needs none. */
export const LEAD_KEY_DOUBLE_FLAT = 8;

/** Lead glyph width for a time signature, printed once at the piece start. */
export const LEAD_TIME = 32;

/** Extra lead width for an opening forward repeat barline (`||:`) beyond a plain barline. */
export const LEAD_REPEAT_BEGIN = 16;

/** Horizontal gap (px) between a right-aligned part label and its stave. */
export const LABEL_GAP =
	// Horizontal gap between a right-aligned part label and the stave it sits beside. Wide
	// enough to clear the brace drawn on multi-stave parts. Shared by layout (reserved indent)
	// and draw (drawn position) so they agree.
	28;

/** Estimated label width per char for 13px Arial, for sizing a part label where there is
 * nothing to measure it with. */
export const LABEL_CHAR_WIDTH =
	// Layout has no render context to measure with. A hair over the ~6.9px actual, so the
	// longest label never clips.
	7.5;

/** Score header font sizes: the title, each subtitle, and the lyricist/composer lines. */
export const HEADER_TITLE_SIZE = 24;
export const HEADER_SUBTITLE_SIZE = 15;
export const HEADER_CREDIT_SIZE = 13;
export const HEADER_SYMBOL_SIZE = 30;
export const HEADER_FOOTER_SIZE = 10;

/** Gap between the last system's content and the copyright footer under it. */
export const FOOTER_GAP = 16;

/** Gap between the score header's last line and the first system's highest ink. */
export const HEADER_GAP = 20;

/** Part label font size. */
export const LABEL_FONT_SIZE = 13;

/** Line-height multiplier for stacked multiline part/group labels (relative to font size). */
export const LABEL_LINE_HEIGHT = 1.45;

/** Minimum width per tab note. Floors each note's share so dense tab measures still
 * breathe past vexflow's cramped fret-digit packing. */
export const TAB_MIN_NOTE_SPACING = 32;

/** Minimum width, in px, a measure gives each outermost tuplet group in a voice, so runs of
 * triplet brackets and their numerals do not touch. */
export const TUPLET_MIN_GROUP_WIDTH = 64;

/** VexFlow's default distance between staff lines, in pixels. */
export const STAVE_LINE_DISTANCE = 10;

/** Space between tablature string lines, in px. Wider than a notation staff's 10px so stacked
 * fret digits and inner-string hammer-on arcs have vertical breathing room. */
export const TAB_LINE_DISTANCE = 15;

/** Bump tab fret digits bolder/larger than vexflow's default (1.022 * 11pt ≈ 15px). */
export const TAB_FRET_SCALE = 1.022;

/** Lead clearance (px) before a notation grace cluster. */
export const GRACE_SPACING =
	// Lead clearance (px) before a notation grace cluster. Pad it onto the RIGHT of the note
	// that precedes the grace's host, and grow the measure's width allocation by it too (see
	// graceWidthOf), unless that preceding note carries augmentation dots.
	// Padding the preceding note shifts the host and its attached grace right together, so the
	// grace gets breathing room from that note while staying snug to its host. Growing the
	// measure makes the clearance real space, not stolen from the bar's other notes. Dotted
	// notes are skipped because vexflow draws the dots after the displaced-head gap, so padding
	// it would fling the dots out to the right.
	16;

/** Grace tab frets, as a fraction of the main-note fret size (~80%). */
export const TAB_GRACE_SCALE = 0.8;

/** Padding added to a tab grace group's width (vexflow's groupSpacingTab is 0). */
export const TAB_GRACE_SPACING = 14;

/** How high a tab hammer-on/pull-off arc sits above its fret digits. */
export const TAB_CURVE_Y_SHIFT =
	// Shape of a tab hammer-on/pull-off arc (see TabCurve): how far the ends are lifted off
	// the fret digits, and the bezier control-point rise that sets the bow's depth (the apex
	// stands 0.75 of it above the ends). The slur counterparts are SLUR_Y_SHIFT /
	// SLUR_BOW_MIN.
	// Larger than the slur's lift because a fret digit is taller than a notehead and sits on
	// its string line. The arc is drawn with the notation slur renderer.
	12;
export const TAB_CURVE_CP_Y =
	// Shallower than a slur's bow because the arc spans two frets rather than a whole phrase.
	12;

/** How far a full-height tab arc bows above the fret digits it springs from. */
export const TAB_CURVE_RISE =
	// How far a full-height tab arc bows above the fret digits it springs from: the ends' lift
	// plus the apex's share of the control-point rise. Used both to scale the arc down under
	// the string line above it and to reserve the band it occupies as a collision obstacle.
	TAB_CURVE_Y_SHIFT + 0.75 * TAB_CURVE_CP_Y;

/** How wide a tab arc must be to reach full height. */
export const TAB_CURVE_FULL_WIDTH =
	// The span (px, notehead edge to notehead edge) at which a tab arc gets its full height.
	// Below it the arc scales down in proportion, so a short one (a grace note hammering into
	// the note beside it, or the stub half of an arc split across a system break) shrinks
	// instead of drawing as a tall narrow spike.
	// Just under the span of a normal fret-to-fret arc, so that one keeps its full height.
	28;

/** Gap (px) a tab arc on an inner string keeps below the string line above it, so it stays
 * visibly attached to its own fret digits instead of bowing into the string above's. */
export const TAB_CURVE_LINE_CLEARANCE = 2;

/** Font size (pt) of bold-italic "H" / "P" labels printed above tablature staves when
 * `showTabHammerPullText` is enabled. */
export const TAB_HAMMER_PULL_FONT_SIZE = 10;

/** Vertical ink height (px) reserved above the baseline of a tab hammer-on/pull-off label. */
export const TAB_HAMMER_PULL_LABEL_HEIGHT = 9.5;

/** Gap (px) between the top TAB string line and the baseline of an inner-string "H"/"P"
 * label when no top-string arc or obstacle sits under it. */
export const TAB_HAMMER_PULL_LINE_GAP = 4;

/** Clearance (px) between a top-string arc or other above-stave TAB obstacle and the
 * baseline of an "H"/"P" label lifted over it. */
export const TAB_HAMMER_PULL_CURVE_GAP = 2.5;

/** Vertical gap (px) separating stacked "H"/"P" labels from mixed chords or overlapping voices. */
export const TAB_HAMMER_PULL_STACK_GAP = 3;

/** Horizontal padding (px) around a tab hammer-on/pull-off label when checking overlaps. */
export const TAB_HAMMER_PULL_X_GAP = 2;

/** Smallest vertical rise/fall (SLIDE_MIN_SLANT) and end inset (SLIDE_PADDING), in px, of a notation slide line. */
export const SLIDE_MIN_SLANT =
	// A notation slide/glissando line (see NotationSlide) runs between the two notehead
	// centers, tilted by the slide direction. SLIDE_MIN_SLANT is the smallest vertical
	// rise/fall it is allowed (so a near-unison slide still reads instead of going flat, and a
	// chord's near-equal slides stay ~parallel); the tilt is also capped to the horizontal run
	// so a wide interval over a short grace-to-main gap doesn't spike near-vertical.
	// SLIDE_PADDING insets each end: the line starts just past the start notehead's outer edge
	// and ends just into the target head.
	6;
export const SLIDE_PADDING = 3;

/** Length and rise (px) of the short tick drawn for a slide with no partner note. */
export const SINGLE_SLIDE_LEN =
	// A single-note slide (a slide into or out of a note whose other end is indeterminate: an
	// unpaired <slide> start/stop) has no partner notehead to run to, so instead of a full
	// line it draws a short "/" tick beside the note: SINGLE_SLIDE_LEN long horizontally,
	// rising SINGLE_SLIDE_RISE from the far end up to the notehead. A slide-in sits just left
	// of the head (rising into it); a slide-out just right (rising out of it).
	10;
export const SINGLE_SLIDE_RISE = 7;

/** Extra gap (past SLIDE_PADDING) between a note glyph and the head-touching end of a
 * single-note slide tick. A bare tab fret digit needs more air than a notehead, so the tab
 * ticks and the notation slide-out (which reads cramped against the head) widen the gap by this. */
export const SINGLE_SLIDE_GAP = 5;

/** Pixels a notation+tab bracket is shifted left of the stave, so it sits just outside
 * the system's left line with a small gap. */
export const BRACKET_X_SHIFT = 3;

/** Horizontal step between nested <part-group> connectors, so an outer group's symbol
 * clears the inner one's glyph rather than printing over it. Wider than BRACKET_X_SHIFT
 * (a mere gap) because a bracket's curls have real width. */
export const PART_GROUP_STEP = 10;

/** Horizontal arm length (px) of a thin right-angled `<group-symbol>square</group-symbol>`
 * secondary bracket. */
export const SQUARE_BRACKET_ARM = 6;

/** Stroke thickness (px) of a thin right-angled `<group-symbol>square</group-symbol>`
 * secondary bracket, lighter than the beam-thickness outer curved bracket. */
export const SQUARE_BRACKET_THICKNESS = 1.5;

/** Minimum breathing room (px) kept left of an outer nested connector when its overhang
 * exceeds the default left page margin. */
export const CONNECTOR_LEFT_PADDING = 4;

/** How far a bracket's bar and curl glyphs reach left of the (already shifted) stave x.
 * Reserve it so a system-start measure box grows to contain the bracket instead of
 * clipping it. */
export const BRACKET_GLYPH_OVERHANG =
	// vexflow insets them ~5px more, plus a hair of glyph overhang.
	8;

/** How far a bracket's curls overhang past the top/bottom staff lines (px). */
export const CONNECTOR_VERTICAL_OVERHANG =
	// How far a bracket's curls overhang past the top/bottom staff lines (vexflow raises the
	// top and drops the bottom ~6px, plus glyph height). Reserved for the measure box.
	10;

/** How far a brace reaches left of the stave x (px). */
export const BRACE_LEFT_OVERHANG =
	// How far a brace (grand staff connector) reaches left of the stave x: vexflow draws it
	// ~14px out. Reserved so a braced part's system-start measure box contains it.
	14;

/** Chord-symbol (from `<harmony>`) text size, a touch smaller than the part label so it
 * reads as an annotation above the notes. */
export const HARMONY_FONT_SIZE = 13;

/** How far a chord symbol's baseline sits above the top staff line. */
export const HARMONY_Y_OFFSET = 14;

/** Clearance kept between a chord symbol's baseline and the top of a high note it
 * sits over, so the symbol lifts clear instead of colliding with the notehead. */
export const HARMONY_NOTE_CLEARANCE = 8;

/** Minimum horizontal gap (px) kept between neighboring chord symbols sharing one row. */
export const HARMONY_HORIZ_GAP = 8;

/** Natural horizontal footprint (px) of an ordinary note context; chord spans no wider
 * than this per covered onset add no extra reservation so sparse bars stay untouched. */
export const HARMONY_NATURAL_NOTE_SPAN = 18;

/** Extra clearance below a chord symbol, so it lifts off a note under it. */
export const HARMONY_PADDING =
	// Extra clearance below a chord symbol, so it lifts off a note under it.
	// The box then reaches down to the top staff line, past its text baseline (HARMONY_Y_OFFSET
	// above that line), so the lift-clear probe reaches a notehead just under the baseline. A
	// hair past HARMONY_Y_OFFSET so a note on the top line/space is reliably caught.
	15;

/** How far a tie arches above its note. */
export const TIE_APEX_RISE =
	// How far a single note's tie ribbon peaks above the notehead center when it bows upward
	// (stem-down note). Vexflow draws the tie as a bezier whose outer edge clears the notehead
	// by its yShift (7) plus the deeper control-point excursion (cp2 12): ~13px. A chord
	// symbol over a tied note lifts past this so it doesn't touch the arc.
	13;

/** Width and height (px) of a chord diagram drawn above the stave. */
export const CHORD_DIAGRAM_WIDTH =
	// Chord-diagram (fret box from a `<harmony><frame>`) overall width/height, drawn above the
	// stave at the lead note's x. Smaller than vexchords' 100×120 default so the box reads as
	// an inline annotation over the music.
	88;
export const CHORD_DIAGRAM_HEIGHT = 84;

/** Gap kept between the bottom of a chord diagram and the top staff line. */
export const CHORD_DIAGRAM_GAP = 6;

/** Padding added below a chord diagram's collision box (which sits CHORD_DIAGRAM_GAP above
 * the top staff line), so the box rises off a note in the top stave space instead of
 * overlapping it. */
export const CHORD_DIAGRAM_PADDING =
	// It lets the lift-clear probe reach a note just under the box: the same treatment a
	// chord symbol's box gets (see HARMONY_PADDING).
	15;

/** Words-direction (e.g. "ritardando") text size; it matches the chord-symbol size so
 * both read as annotations above the notes. */
export const WORDS_FONT_SIZE = 13;

/** Default text size for tempo indications (`<words>` paired with `<sound tempo>` or
 * `<metronome>`), larger than ordinary text so tempo headings stand out (Behind Bars p. 182). */
export const TEMPO_WORDS_FONT_SIZE = 16;

/** How far a words-direction baseline sits above the top staff line. */
export const WORDS_Y_OFFSET = 14;

/** Estimated px per character of a words directive, for reserving room where text can't be measured. */
export const WORDS_CHAR_WIDTH =
	// Estimated px per character of a words directive at WORDS_FONT_SIZE, used by the layout
	// planner to reserve room for a directive on a measure's last note (no render context
	// there to measure with). Deliberately over the ~8.0px italic Arial measures, because an
	// under-estimate is what puts the text back over the barline.
	8.5;

/** Clearance kept between a words-direction baseline and the top of a high note it sits over. */
export const WORDS_NOTE_CLEARANCE =
	// Clearance kept between a words-direction baseline and the top of a high note it sits
	// over, so the directive lifts clear instead of colliding with the notehead. Matched to
	// WORDS_Y_OFFSET so a lifted directive keeps the same air over a notehead that an
	// uncollided one keeps over the top staff line: at 8 the text grazed the noteheads.
	WORDS_Y_OFFSET;

/** Dynamics-marking glyph size. */
export const DYNAMICS_FONT_SIZE =
	// Dynamics-marking glyph size. Larger than the text annotations because SMuFL's dynamic
	// letters are drawn small within their em box: at WORDS_FONT_SIZE a "p" reads as a
	// footnote next to the noteheads.
	24;

/** Percussion pictogram glyph size. SMuFL draws a pictogram about two staff spaces tall at
 * the stave's own em, which reads as an instrument picture without crowding the line. */
export const PICTOGRAM_FONT_SIZE = 30;

/** An accordion registration circle's diameter: two staff spaces, the size SMuFL draws its
 * register glyphs at, so three middle dots still read as three. */
export const ACCORDION_REGISTRATION_SIZE = 20;

/** Segno/coda glyph size. Sized like a dynamics marking rather than like text: both are
 * SMuFL glyphs, and a navigation sign is a landmark a player finds while sight-reading, so
 * it wants to be at least as visible as an "mf". */
export const NAVIGATION_FONT_SIZE = 24;

/** Barline fermata glyph size: the notation font's own size, so it matches a note's fermata. */
export const BARLINE_FERMATA_FONT_SIZE = 30;

/** Height (px) of a barline fermata's ink. */
export const BARLINE_FERMATA_INK_HEIGHT =
	// The height of a fermata's ink at BARLINE_FERMATA_FONT_SIZE: SMuFL draws one about a
	// third of its em tall, and the collision box should hug the arc, not the em.
	12;

/** Air a segno/coda keeps beside other above-stave text. A sign sharing a baseline with
 * text it only abuts reads as part of it: "D.S. al Coda" ending on the barline runs straight
 * into the coda that opens the next bar. So text within this distance of the sign's side
 * lifts the sign above it, the way MuseScore stacks the two. */
export const NAVIGATION_TEXT_GAP = 4;

/** How tall a crescendo/diminuendo hairpin's open mouth is. */
export const HAIRPIN_HEIGHT = 10;

/** Fraction of a hairpin's mouth height kept open at the broken end of a system wrap
 * (the left of a continuing crescendo, the right of a continuing diminuendo). */
export const HAIRPIN_BREAK_OPEN_RATIO = 0.4;

/** Horizontal air between a crescendo and the diminuendo immediately following it. */
export const HAIRPIN_CHAIN_GAP = 4;

/** Air between a dynamic and the hairpin that starts past it. */
export const HAIRPIN_DYNAMIC_GAP = 3;

/** Minimum horizontal air (px) kept between neighbouring dynamics on the same side of a staff. */
export const DYNAMIC_NEIGHBOUR_GAP = 4;

/** The shortest hairpin, in staff spaces, a bar is widened to hold between its dynamics. */
export const HAIRPIN_MIN_SPACES = 3;

/** Estimated px per dynamic letter at DYNAMICS_FONT_SIZE, for reserving room where glyphs
 * can't be measured. Over Bravura's widest letter (m) so the estimate errs toward room. */
export const DYNAMIC_LETTER_WIDTH = 14;

/** Furthest a downbeat note may sit past its barline (in staff spaces) for an incoming
 * crescendo resolving into a dynamic there to stop at the barline instead of crossing it. */
export const HAIRPIN_BARLINE_STOP_MAX_SPACES = 3;

/** Radius of the circle at a niente hairpin's point. */
export const HAIRPIN_NIENTE_RADIUS = 3;

/** Gap between a hairpin's near edge and the staff line it sits off, matched to the air a
 * words directive keeps, so a wedge and a directive on the same side read as one band. */
export const HAIRPIN_STAVE_GAP = 14;

/** Lyric-syllable text size. A notch under the other typeset annotations (a chord symbol or
 * words directive is a heading and prints larger), which is also what a syllable can afford:
 * a verse sets one syllable per note, so its text (not the notes) decides how wide a sung
 * measure has to be, and every point of type here costs horizontal room on every line the
 * voice sings. */
export const LYRIC_FONT_SIZE = 11;

/** Air a lyric syllable claims either side of its text, so adjacent syllables stay separate. */
export const LYRIC_PADDING =
	// Air a lyric syllable claims either side of its text, so adjacent syllables read as
	// separate words instead of running together ("lowhighledg") when a measure is formatted
	// at its minimum width. A word gap, not a column: this is doubled between neighbours and
	// paid on every syllable, so it drives the minimum width of a sung line more than any
	// notehead does.
	3;

/** How far a lyric row's baseline sits below the bottom staff line. */
export const LYRIC_Y_OFFSET = 18;

/** How far an above-stave lyric row's baseline sits above the top staff line. */
export const LYRIC_ABOVE_Y_OFFSET = 12;

/** Clearance kept between a lyric row's baseline and the bottom of a note hanging below the stave. */
export const LYRIC_NOTE_CLEARANCE =
	// Clearance kept between a lyric row's baseline and the bottom of a note hanging below the
	// stave on ledger lines. Bigger than LYRIC_Y_OFFSET: the offset is measured from a staff
	// line with the empty bottom space already between it and the text, while this is measured
	// from ink, so it has to cover the syllable's own ascent plus that same air.
	26;

/** Clearance kept between an above-stave lyric row's baseline and the top of a note, stem,
 * or slur reaching above the stave. Matches WORDS_NOTE_CLEARANCE so above lyrics keep the
 * same breathing room over stems and ledger lines. */
export const LYRIC_ABOVE_NOTE_CLEARANCE = 14;

/** Vertical pitch between stacked verses: each extra verse drops one row further below
 * the stave. Roomy enough that a descender ("g", "y") clears the row under it. */
export const LYRIC_LINE_HEIGHT = LYRIC_FONT_SIZE + 5;

/** Default maximum horizontal span (px) per lyric hyphen when the document sets no
 * `<distance type="hyphen">`: wider gaps between syllables receive evenly spaced hyphens
 * at roughly this interval (10 staff spaces; Behind Bars pp. 448–449). */
export const DEFAULT_HYPHEN_DISTANCE = 100;

/** <technical><fingering>/<pluck> label size. Smaller than the other annotations: a
 * fingering is a performance hint read off the notehead it labels, not a heading, and a
 * chord's worth of them stacks into a column that has to stay compact. */
export const FINGERING_FONT_SIZE = 11;

/** <technical><string> indicator: the digit's size, the radius of the ring drawn around it,
 * and that ring's stroke width. */
export const STRING_NUMBER_FONT_SIZE = 11;
export const STRING_NUMBER_RADIUS = 7;
export const STRING_NUMBER_RING_WIDTH = 1;

/** Vertical offset of a string-number digit inside its ring. */
export const STRING_NUMBER_DIGIT_RISE =
	// How far the digit's baseline sits below its ring's center: half the cap height of a
	// STRING_NUMBER_FONT_SIZE digit, which has no descender to allow for.
	4;

/** Air between two stacked <technical> marks in one note's column. */
export const TECHNICAL_ROW_GAP = 4;

/** Air between the column's first mark and whatever it clears: the stave's near line, or a
 * note reaching past it. Wider than the gap between rows: a digit sitting that close to a
 * notehead reads as part of the note, whereas the rows above it read as one column. */
export const TECHNICAL_EDGE_GAP = 9;

// vexflow's own step (15px Tuplet.NESTING_OFFSET) is shorter than the numeral it centers
// on each bracket line, so without this an outer "3" and an inner "5" print through each
// other.

/** Extra room between the brackets of nested tuplets, on top of vexflow's own spacing. */
export const TUPLET_NESTING_EXTRA_GAP =
	// Extra room between the brackets of NESTED tuplets, on top of vexflow's own spacing.
	10;

/** Half the height (px) of a tuplet numeral's band around its bracket line. */
export const TUPLET_NUMERAL_HALF_HEIGHT =
	// Half the height of the band a tuplet's numeral fills around its bracket line, for
	// anything that has to clear it (a hairpin under a below-placed triplet). The "3" stands
	// about 12px; the rest is air.
	8;

/** Minimum vertical air (px) a longer tuplet bracket keeps outside a shorter or intersecting slur on the same side. */
export const TUPLET_SLUR_GAP = 4;

/** Rehearsal-mark (section header, e.g. "A" or "Chorus") text size, bigger and bolder than
 * the other above-stave annotations, since it's the label a player navigates the chart by. */
export const REHEARSAL_FONT_SIZE = 14;

/** Air between a rehearsal mark's text and its enclosing box. */
export const REHEARSAL_PADDING = 4;

/** Air between a words direction or dynamic and the enclosure its document draws around
 * it: a little tighter than a rehearsal mark's, as the text is smaller. */
export const ENCLOSURE_PADDING = 3;

/** Where enclosed text stands in its font-size box, as a share of the box's height from its
 * top: the ink of a font sits in the box's lower part, so standing on the box's bottom it
 * reads as low inside its shape. */
export const ENCLOSED_BASELINE = 0.85;

/** How far a text's first underline sits under its baseline. */
export const UNDERLINE_OFFSET = 2;

/** The step between a text's underlines when it has more than one. */
export const UNDERLINE_GAP = 2;

/** How far the bottom of a rehearsal mark's box sits above the top staff line. */
export const REHEARSAL_Y_OFFSET = 8;

/** Clearance kept between a rehearsal mark's box and anything it lifts clear of. Matched to
 * REHEARSAL_Y_OFFSET so a lifted mark keeps the same air over a notehead that an uncollided
 * one keeps over the top staff line. */
export const REHEARSAL_NOTE_CLEARANCE = REHEARSAL_Y_OFFSET;

/** Clearance kept between the bottom of a metronome mark's ink and whatever it lifts clear
 * of. */
export const TEMPO_NOTE_CLEARANCE =
	// A note obstacle is a thin box at the notehead's center (vexflow reports notehead
	// positions, not glyph extents), so this has to cover half a notehead plus the air.
	10;

/** Uniform scale applied to the metronome mark. */
export const TEMPO_SCALE =
	// vexflow's StaveTempo defaults (14pt text, 25pt note glyph) render oversized.
	0.7;

/** Air between a "note = bpm" mark and a metric modulation printed beside it. */
export const TEMPO_MARK_GAP =
	// Air between a "note = bpm" mark and a note-group metric modulation printed beside it.
	// Wider than the 3px StaveTempo puts between its own pieces, so the two read as two
	// statements rather than one long equation. Pre-scale, like everything else in the mark.
	12;

/** Horizontal gap (px) between a tempo word and a following inline metronome mark in the
 * same `<direction>` (e.g. `Tempo I (quarter = 72)`). */
export const TEMPO_WORD_METRONOME_GAP = 6;

/** bpm a metronome directive falls back to when it carries no number. */
export const DEFAULT_TEMPO_BPM = 120;

/** Extra room (px) per system for content below the stave, such as deep ledger lines. */
export const LEDGER_HEADROOM =
	// Bump this if an extreme low tessitura ever clips at the scratch bottom.
	300;

/** Raises a slur's endpoints off the notes. */
export const SLUR_Y_SHIFT = 10;

/** Minimum vertical clearance (px) an open system-break slur end keeps outside the closing barline. */
export const SLUR_BARLINE_GAP = 4;

/** How much further a slur end lifts to clear a tie on its own note (px). */
export const SLUR_TIE_GAP =
	// How much further a slur end lifts to clear a tie on its own note, in px: a slur ending
	// on a tied note bows past the tie rather than lying on it.
	7;

/** How much further an outer nested slur's shared endpoint lifts past an inner slur's endpoint (px). */
export const SLUR_NESTED_END_GAP = 4;

/** Minimum vertical air an outer nested slur keeps outside an inner slur's arc (px). */
export const SLUR_NESTED_GAP = 3;

/** How much further a longer slur's endpoint lifts past a shorter same-side tuplet bracket (px). */
export const SLUR_TUPLET_END_GAP = 4;

/** Minimum vertical air a longer slur keeps outside a shorter same-side tuplet bracket and numeral (px). */
export const SLUR_TUPLET_GAP = 4;

/** Extra clearance the arc keeps above/below the most extreme note it spans. */
export const SLUR_MARGIN = 14;

/** The gap a slur keeps off an accidental it passes: only one it would cross lifts it. */
export const SLUR_ACCIDENTAL_GAP = 4;
/** Minimum vertical air a slur arc keeps outside a mid-phrase fermata on its bulge side (Behind Bars p. 189). */
export const SLUR_FERMATA_GAP = 6;
/** Minimum vertical air an above-staff slur arc keeps above an intermediate upward flag tip. */
export const SLUR_FLAG_GAP = 6;
/** Minimum vertical air a slur keeps outside a fingering sitting under it. */
export const SLUR_FINGERING_GAP = 4;
/** Minimum vertical air a same-stave slur guarantees over an interior notehead in a narrow bar. */
export const SLUR_NOTEHEAD_GAP = 6;
/** The air a slur end keeps past an articulation on its own note (a staccato it starts or
 * ends over), in px. Tighter than SLUR_MARGIN: the end is meant to read as attached to the
 * note, just clear of the mark. */
export const SLUR_MARK_GAP = 3;

/** Depth of a slur's bow, in px, which grows with the slur's width up to SLUR_BOW_MAX. */
export const SLUR_BOW_MIN = 9.1;
export const SLUR_BOW_FLAT_WIDTH = 51;
export const SLUR_BOW_GROWTH = 0.12;
export const SLUR_BOW_MAX = 14.5;

/** The most a slur narrower than SLUR_BOW_FLAT_WIDTH bows, as a fraction of its width, so a
 * tight one doesn't draw as a spike. */
export const SLUR_BOW_ASPECT = 0.22;

/** Where a slur's control points sit, as a fraction of its width from each end. */
export const SLUR_SHOULDER =
	// Where a slur's control points sit, as a fraction of its width from each end. A quarter
	// draws a parabola; nearer the ends leaves the note steeper and runs fuller across the
	// top.
	0.16;

/** The tallest a slur's arch may grow, whatever its width. */
export const SLUR_MAX_CP_Y =
	// Ceiling on a slur's control-point rise, whatever its width: the bow stands at most 0.75
	// of this (about five staff spaces) off its chord. A long slur that needs more room
	// flattens its shoulders instead (SLUR_MIN_SHOULDER).
	// SLUR_MAX_ASPECT alone lets a slur across a whole system dome ten spaces high to clear
	// one beam near its end.
	64;

/** Closest to its ends a long slur may pull its control points, as a fraction of its width. */
export const SLUR_MIN_SHOULDER =
	// How close to its ends a capped slur may pull its control points, as a fraction of its
	// width. Nearer the ends, the bow climbs steeply off each notehead and runs level across
	// the middle (the flat-topped long slur an engraver draws), so it clears a beam near one
	// end without growing deeper.
	// Well inside vexflow's default of a quarter.
	0.05;

/** Fraction of a slur's width at each end that does not set the bow's depth. */
export const SLUR_END_ZONE =
	// The bow is pinned to its endpoints, so buying clearance for a note lying under one of
	// them means doming the whole arc far past what the rest of the span needs.
	0.15;

/** The most a slur may lift off its notes to clear obstacles, as a fraction of its width. */
export const SLUR_MAX_ASPECT =
	// Ceiling on how far past its base lift a slur will stand off its chord to clear things,
	// as a fraction of its width, covering both the bow's depth and the endpoint lift (see
	// shapeFor). Past this the slur stops trying to clear.
	// A span can hold obstacles no slur can get over (a second voice, the stem of a run
	// beamed into the other hand); giving up keeps it a slur rather than deforming into a
	// spike or floating off its own noteheads.
	0.25;

/** How much height difference a slur will accept between its two ends to anchor them on
 * the stem tips rather than the noteheads, as a fraction of its width. */
export const SLUR_STEM_TIP_SLANT =
	// Stem tips are the right anchors when a stem (or the beam it runs into) sits between the
	// notehead and the bow; otherwise the curve leaves its notehead by cutting straight through
	// the beam. But an end on a stem tip and an end on a notehead can be most of a stave apart,
	// which over a short span draws a near-vertical whip rather than a bow. A long span carries
	// the same drop as a gentle slant, so the test is against the width, not an absolute height.
	0.5;

/** Endpoint lift, control-point rise and clearance margin (px) of a grace-to-main curve, a small tight bow under the two noteheads. */
export const SLUR_GRACE_Y_SHIFT =
	// A grace-to-main curve (an explicit slur or a hammer-on/pull-off) is drawn as a small
	// tight bow hugging directly under the two noteheads, not the fuller slur arc: a subtler
	// endpoint lift, a shallow control-point rise, and a tighter clearance margin. CP_Y is a
	// floor, not a fixed rise: when the two noteheads sit far apart (a grace into a wide
	// chord) the arc still inflates enough to stay concave and clear of what it spans, instead
	// of flattening into a straight diagonal across them.
	4;
export const SLUR_GRACE_CP_Y = 6;
export const SLUR_GRACE_MARGIN = 5;

/** A cross-stave slur whose run across is under this fraction of its rise is too steep to
 * read as a bow: it ends on a ghost note instead, on its start's stave under the stop. */
export const SLUR_GHOST_STEEPNESS = 2 / 3;
/** How far, in px, a cross-stave bow may still run into a note it passes before it counts as
 * blocked. */
export const SLUR_GHOST_OVERLAP = 4;
/** A cross-stave slur over more of its own voices' notes than this joins a phrase, and keeps
 * its real end however it has to bend. */
export const SLUR_GHOST_MAX_BETWEEN = 2;

/** How far across its notehead, from the left, a grace curve starts. */
export const GRACE_START = 0.35;

/** Horizontal clearance (px) a below grace slur keeps left of a down-stem target note so the tip does not touch the stem. */
export const GRACE_END_STEM_GAP = 4;

/** Guards float drift when comparing dyadic beat positions. */
export const EPSILON = 1e-6;

/** Accidental glyphs in a chord symbol; pulled tight against their root letter. */
export const HARMONY_ACCIDENTALS = new Set(['♯', '♭', '♮']);

/** How far a chord-symbol accidental is kerned in toward its root letter on each side. */
export const HARMONY_ACCIDENTAL_KERN = 2.5;

/** Chord-symbol accidental font size, a touch smaller than the root letter. */
export const HARMONY_ACCIDENTAL_FONT_SIZE = HARMONY_FONT_SIZE - 3;

/** Font size of the degrees a chord symbol stacks (`<kind stack-degrees="yes">`), small
 * enough that two rows stand about as tall as the root letter beside them. */
export const HARMONY_STACK_FONT_SIZE = 9;

/** Baseline-to-baseline step between a chord symbol's stacked degrees. */
export const HARMONY_STACK_LINE = 10;

/** How many px a stave grace group sits off its note; tab groups get 0. */
export const GRACE_GROUP_SPACING_STAVE =
	// How many px a stave grace group sits off its note; tab groups get 0.
	// Private to vexflow, so mirrored here.
	4;

/** Half-size (CSS px) of the boxes that pick a note or fret under a pointer. */
export const NOTEHEAD_HALF_H =
	// Half-heights/half-widths (CSS px) for the note/fret hit-index boxes. A notehead's x-span
	// is measured exactly (getNoteHeadBeginX/EndX); its height and the fret box are
	// approximated to ~one notehead: enough to pick a target and draw a centered color/halo.
	5;
export const FRET_HALF_W = 6;
export const FRET_HALF_H = 7;

/** How long every smooth scroll takes, regardless of distance. */
export const SCROLL_DURATION_MS =
	// vexml tweens the scroll box itself because native smooth scroll's duration is UA-defined
	// and varies with distance. 200 is a feel choice, not a measured one.
	200;

/** Scroll speed (px/ms) above which a scroll jumps instead of animating. */
export const MAX_SCROLL_SPEED_PX_PER_MS =
	// Above this scroll speed (px of travel per ms, i.e. distance / SCROLL_DURATION_MS), the
	// tween would fling too fast to read, so we snap instantly instead. At 200ms this snaps
	// travels beyond ~600px, which is most horizontal page-turns, and they read better as a
	// cut than as a blur.
	3;

/** How often (ms) a smooth scroll advances. */
export const SCROLL_FRAME_MS =
	// Interval between smooth-scroll tween steps (~60fps).
	// Stepped by setTimeout, not requestAnimationFrame: rAF isn't available in the bun unit-test
	// runtime, and performance.now() keeps the tween's timing accurate despite setTimeout jitter.
	16;

/** Breathing room left above a rect scrolled to the top of the viewport, so it isn't pinned flush. */
export const SCROLL_TOP_PADDING_PX = 16;

/** Breathing room left beside a rect scrolled to the near or far edge of the viewport, so it isn't
 * pinned flush against it. */
export const SCROLL_SIDE_PADDING_PX = 16;

/** How long the scroll box must go without a resize before the ScrollController resumes
 * scrolling. */
export const RESIZE_SETTLE_MS =
	// A resize arrives as a burst of ResizeObserver callbacks, and scrolling mid-burst targets
	// stale geometry, so scrolling waits for the size to hold still this long.
	150;

/** How far a note's activity halo extends past the notehead's half-extent, so the note sits evenly
 * inside the circle. */
export const HALO_MARGIN = 8;

/** Horizontal and vertical padding (score px) around a rounded-pill halo (rests, wide tab frets, box markings). */
export const PILL_HALO_PAD_X = 5;
export const PILL_HALO_PAD_Y = 4;

/** Corner radius (score px) for compact soft-rounded box-marking halos (Variant A). */
export const PILL_HALO_RADIUS = 6;

/** Corner radius (score px) for tall rest pill halos. */
export const REST_HALO_RADIUS = 8;

/** Vertical padding and corner radius (score px) for multi-digit tab-fret pill halos so they clear adjacent strings. */
export const FRET_HALO_PAD_Y = 3;
export const FRET_HALO_RADIUS = 7;

/** Stroke width (score px) for a slur's translucent curve halo band. */
export const SLUR_HALO_WIDTH = 10;

/** Stroke width (score px) for a hairpin's translucent V-wedge halo arms. */
export const WEDGE_HALO_WIDTH = 10;

/** Maximum Euclidean distance (score px) from a slur's centerline that registers a hit. */
export const SLUR_HIT_TOLERANCE = 6;

/** Maximum Euclidean distance (score px) from a hairpin's V-wedge arms that registers a hit. */
export const WEDGE_HIT_TOLERANCE = 6;

/** Default color of the built-in cursor bar. */
export const CURSOR_COLOR = '#2563eb';

/** Default width (px) of the built-in cursor bar. */
export const CURSOR_WIDTH_PX = 2;

/** Default loupe (CSS px): wide and tall enough to show the music around a thumb, not just the
 * beat under it. */
export const LOUPE_OPTIONS: Required<LoupeOptions> = {
	width: 200,
	height: 96,
	zoom: 1.5,
	radius: 16,
	gap: 8,
	paper: null,
};

/** How long a loupe takes to grow out of its anchor when shown, and to shrink back into it when
 * hidden (ms), and the scale it grows from. Short, like the platform magnifiers: it says where the
 * loupe came from without delaying the drag it serves. */
export const LOUPE_ENTER_MS = 150;
export const LOUPE_EXIT_MS = 100;
export const LOUPE_MIN_SCALE = 0.5;

/** The far edge of a half-open collision probe rect. */
export const FAR =
	// Finite, because Infinity arithmetic produces NaN.
	1e6;

/** Playback bar width (px). */
export const BAR_WIDTH =
	// Playback bar width: the bar is a thin line the view thickens; a nonzero width keeps it a
	// valid, hit-testable box.
	1;

/** Default guitar string tuning (low to high) for a chord diagram with no explicit tuning. */
export const DEFAULT_TUNING = ['E', 'A', 'D', 'G', 'B', 'E'];

/** How far a volta (ending) bracket's horizontal line sits above the top staff line:
 * roughly three staff spaces, enough to clear a note a couple of ledger lines up. */
export const VOLTA_STAVE_GAP = 34;

/** Which of vexflow's above/below-stave text lines a <bracket>/<dashes> span rides on. */
export const DIRECTION_LINE_TEXT_LINE =
	// Which of vexflow's above/below-stave text lines a <bracket>/<dashes> span rides on. Line
	// 1 is where the ottava brackets sit, so these take the next one out and stay clear of
	// them.
	2;

/** Line above the stave an ottava bracket starts on. */
export const OTTAVA_TEXT_LINE =
	// Where an ottava bracket (<octave-shift>) starts out, matching TextBracket's own default
	// line. It only ever moves further out from there. See DrawPass.clearOctaveBracket.
	1;

/** Length (px) of the vertical hook a <bracket>'s `line-end` terminates in. */
export const DIRECTION_LINE_HOOK = 8;

/** Horizontal air (px) between a word (e.g. "cresc.") and the <dashes> line that continues it. */
export const DIRECTION_LINE_WORD_GAP = 4;

/** Inset (px) of a consolidated multi-bar rest's thick horizontal bar from each edge of its
 * measure, so the bar reads as sitting inside the measure rather than touching its barlines. */
export const MULTI_REST_PADDING = 12;

/** Maximum bar count for which traditional combined rest symbols (`use-symbols="yes"`) are drawn;
 * 10 or more bars switch to a centred horizontal H-bar (Behind Bars p. 564). */
export const MULTI_REST_MAX_SYMBOL_COUNT = 9;

/** Width (px) floor for a measure holding a consolidated multi-bar rest. Its one whole rest
 * would otherwise size it like any empty bar, and the bar plus its count needs room to read as
 * a multirest rather than as a stray thick line. */
export const MULTI_REST_MIN_WIDTH = 110;

/** Extra ideal width for a consolidated multi-bar rest per doubling of its bar count past 2,
 * as a fraction of MULTI_REST_MIN_WIDTH. */
export const MULTI_REST_COUNT_RATIO =
	// Behind Bars p. 565: proportion successive multiple-rest bar widths by their bar counts
	// when space allows, while keeping the floor at MULTI_REST_MIN_WIDTH so tight systems can
	// still compress consecutive multiple-rest bars toward equal length.
	0.25;

/** How far a volta bracket (its line plus the label hanging below it) clears the highest
 * glyph under it (a notehead, a stem tip, a slur bow) when a measure reaches past
 * VOLTA_STAVE_GAP and the bracket has to be lifted off its default height. */
export const VOLTA_NOTE_CLEARANCE = 12;

/** Height (px) of a volta bracket's box for lifting annotations clear of it. */
export const VOLTA_LABEL_DROP =
	// vexflow draws the "1." label hanging below the bracket line, so the box has to reach
	// past the text.
	20;

/** Accepts a CSS unicode-range string. */
export const UNICODE_RANGE =
	// A CSS unicode-range: comma-separated `U+` codepoints, ranges (`U+E050-E062`) and
	// wildcards (`U+E0??`). FontFile.unicodeRange must match, since it is written into a
	// stylesheet.
	/^\s*U\+[0-9A-F?]{1,6}(-[0-9A-F]{1,6})?(\s*,\s*U\+[0-9A-F?]{1,6}(-[0-9A-F]{1,6})?)*\s*$/i;
