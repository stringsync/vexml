# Conformance

vexml swept against the [W3C MusicXML test suite](https://github.com/w3c-cg/musicxmlTestSuite)
at pinned commit `0618bdee1bfcb965ffdd9f4e52271c909d744fd1`. Each category is one sweep task, in this
order; a file's status is `pending`, `pass`, `findings` (with the tasks or answers it led to) or
`skipped` (with why). Fixtures derived from the suite carry its MIT notice in
`__data__/LICENSE.musicxmlTestSuite`.

## 01-03: Pitches, rests, rhythm

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `01a-Pitches-Pitches.musicxml` | pass | All pitches, accidentals, naturals, cautionary/editorial marks render cleanly |
| `01b-Pitches-Intervals.musicxml` | pass | All 41 interval measures render cleanly |
| `01c-Pitches-NoVoiceElement.musicxml` | pass | Note and lyric render cleanly without `<voice>` |
| `01d-Pitches-Microtones.musicxml` | findings | #5009: fractional `<alter>` without `<accidental>` draws no accidentals |
| `01e-Pitches-ParenthesizedAccidentals.musicxml` | findings | #5010: `<accidental cautionary="yes" parentheses="no">` still draws parentheses |
| `01f-Pitches-ParenthesizedMicrotoneAccidentals.musicxml` | pass | Microtone accidentals with editorial/cautionary marks render cleanly |
| `01g-Pitches-AllArrowAccidentals.musicxml` | pass | All 12 arrow accidentals render cleanly |
| `01h-Pitches-TurkishPersian.musicxml` | pass | All 14 Turkish/Persian accidentals render cleanly |
| `02a-Rests-Durations.musicxml` | findings | #5011: `256th`/`512th`/`1024th` rests render as quarter rests; m. 6 `measure="no"` dotted whole rest is correct (MuseScore wrong) |
| `02b-Rests-PitchedRests.musicxml` | pass | Quarter rest pitches pass; user confirmed pitched whole rests hang directly from the named `<display-step>`/`<display-octave>` line (m. 2) |
| `02c-Rests-MultiMeasureRests.musicxml` | pass | Multi-measure rests including `use-symbols` render cleanly |
| `02d-Rests-Multimeasure-TimeSignatures.musicxml` | pass | Multi-measure rests across time signature changes render cleanly |
| `02e-Rests-NoType.musicxml` | pass | Typeless pickup rest and staffless voice-2 note render cleanly |
| `02f-Rests-Placement.musicxml` | findings | #5011 (`256th`/`512th`/`1024th` rests); m. 3 whole-rest `<display-step>` passes per user call on `02b` |
| `03a-Rhythm-Durations.musicxml` | findings | #5011 (`256th`/`512th`/`1024th` notes), #5012 (`maxima`/`long` notes render as quarter notes) |
| `03b-Rhythm-Backup.musicxml` | pass | Mid-measure `<backup>` aligns voice 2 to beat 2 cleanly |
| `03c-Rhythm-DivisionChange.musicxml` | pass | Mid-measure `<divisions>` changes render cleanly |
| `03d-Rhythm-DottedDurations-Factors.musicxml` | pass | Dotted durations and single-measure rests across odd meters render cleanly |
| `03e-Rhythm-No-Divisions.musicxml` | pass | Missing `<divisions>` defaults cleanly to 1 |
| `03e-Rhythm-SecondaryBeamBreaks.musicxml` | findings | #5013: per-level secondary beam breaks break all secondary levels |
| `03f-Rhythm-Forward.musicxml` | pass | `<forward>` offsets notes with no visible rests cleanly |

## 11-14: Time, clefs, keys, staff attributes

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `11a-TimeSignatures.musicxml` | findings | #5019: m. 2 4/4 `symbol="common"` after 2/2 `symbol="common"` draws no time signature; m. 1 2/2 with `symbol="common"` draws C, as the spec says (the description's "alla breve" names the meter) |
| `11b-TimeSignatures-NoTime.musicxml` | pass | Default 4/4 shown at the start; `print-object="no"` honored per staff |
| `11c-TimeSignatures-Complex.musicxml` | pass | (3+2)/8 and (5+3+1)/4 render cleanly |
| `11c-TimeSignatures-CompoundSimple.musicxml` | pass | Same content as `11c-TimeSignatures-Complex` |
| `11d-TimeSignatures-ComplexMultiple.musicxml` | pass | 3/8+2/8+3/4 and 5/2+1/8 render cleanly |
| `11d-TimeSignatures-CompoundMultiple.musicxml` | pass | Same content as `11d-TimeSignatures-ComplexMultiple` |
| `11e-TimeSignatures-ComplexMixed.musicxml` | pass | (3+2)/8+3/4 renders cleanly |
| `11e-TimeSignatures-CompoundMixed.musicxml` | pass | Same content as `11e-TimeSignatures-ComplexMixed` |
| `11f-TimeSignatures-SymbolMeaning.musicxml` | pass | Application-dependent: 3/8 `cut` draws ¢, 1/8+2/4 `single-number` draws both fractions |
| `11g-TimeSignatures-SingleNumber.musicxml` | pass | 3 and 3+2 numerator-only signatures render cleanly |
| `11h-TimeSignatures-SenzaMisura.musicxml` | pass | Empty and `X` senza-misura draw no signature (application-dependent; OSMD and MuseScore draw none either) |
| `11i-TimeSignatures-Alternate.musicxml` | findings | #5020: m. 3 `4/4 = 7/8+1/8` drops the `+1/8`; the other five alternates render cleanly |
| `12a-Clefs.musicxml` | findings | #5021 (F line 3, G line 1, C lines 1/2/5 draw on default lines), #5022 (mid-part TAB clef draws treble), #5023 (G clef after `none` not redrawn) |
| `12b-Clefs-NoKeyOrClef.musicxml` | pass | Defaults to treble clef with the given 4/4 |
| `13a-KeySignatures.musicxml` | findings | #5031: `<fifths>` beyond ±7 draws no key; user chose theoretical keys with double flats/sharps on the first steps (-8 is B𝄫 plus six flats), not MuseScore's clamp at 7. ±7 and inside render cleanly |
| `13b-KeySignatures-ChurchModes.musicxml` | pass | All ten modes draw the two-sharp signature |
| `13c-KeySignatures-NonTraditional.musicxml` | pass | Per-step alterations and `<key-octave>` placement render as encoded |
| `13d-KeySignatures-Microtones.musicxml` | findings | #5024: microtone `<key-alter>`s without `<key-accidental>` draw nothing |
| `13e-KeySignatures-Cancel.musicxml` | findings | #5025: m. 4 `location="before-barline"` naturals draw after the barline; default, `right` and `left` cancels render cleanly |
| `13e-KeySignatures-MidMeasure-Change.musicxml` | pass | Mid-measure key changes, including naturals into C, render cleanly |
| `13f-KeySignatures-Visible.musicxml` | pass | Invisible A♭ major key draws nothing and the notes take no accidentals |
| `14a-StaffDetails-LineChanges.musicxml` | pass | 1-line staff matches the accepted `staff_details_lines` baseline; 4, mid-measure 3, and hidden lines 2/4 render cleanly |

## 21-24: Notes, chords, tuplets, grace notes

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `21a-Chord-Basic.musicxml` | pass | Basic two-note chord and quarter rest render cleanly |
| `21b-Chords-TwoNotes.musicxml` | findings | #5042: chord ties invert and cross when chord notes are listed descending in XML (m. 2); m. 3 explicit `placement`/`orientation` pass |
| `21c-Chords-ThreeNotesDuration.musicxml` | pass | Three-note chords across dotted, eighth, quarter, and half durations render cleanly |
| `21d-Chords-SchubertStabatMater.musicxml` | pass | Opening ornaments/fermata and second-measure chords with `p` render cleanly |
| `21e-Chords-PickupMeasures.musicxml` | pass | Chords after a pickup measure align cleanly |
| `21f-Chord-ElementInBetween.musicxml` | pass | Mid-chord `p` attaches to the following rest; `<alter>1</alter>` omits `<accidental>`; segno follows Behind Bars barline alignment |
| `21g-Chords-Tremolos.musicxml` | findings | #5043: single-note `<tremolo>` ornaments on non-first `<chord/>` notes are dropped; first-note measured and unmeasured tremolos pass |
| `21h-Chord-Accidentals.musicxml` | pass | Normal flat, cautionary parenthesized sharp, and editorial bracketed natural render cleanly |
| `21i-Chord-DifferentVoices.musicxml` | pass | Two-voice split chord renders cleanly without collision |
| `22a-Noteheads.musicxml` | findings | #5044: `<notehead>x</notehead>` on a half note renders as `circle-x` instead of unfilled `x` (m. 17); all other shapes and Aiken noteheads pass |
| `22b-Staff-Notestyles.musicxml` | findings | #5045: lyrics attached to notes in stemless slash-notation measure (`use-stems="no"`, m. 2) are dropped; stemmed slashes, hidden notes, and hidden staff lines pass |
| `22c-Noteheads-Chords.musicxml` | findings | #5046: lyrics attached to non-first `<chord/>` notes are dropped; mixed chord notehead shapes pass |
| `22d-Parenthesized-Noteheads.musicxml` | findings | #5047: `<notehead parentheses="yes">` on normal and pitched quarter rests draws no parentheses; parenthesized notes and chords pass |
| `23a-Tuplets.musicxml` | pass | All 7 tuplets (3:2, 4:2, 4:1, 7:3, 6:2) including missing `number` attribute render cleanly |
| `23b-Tuplets-Styles.musicxml` | pass | Bracketed, slurred, and bracketless tuplets across all number/note-type styles and 4:3/17:2 ratios render cleanly |
| `23c-Tuplet-Display-NonStandard.musicxml` | pass | Non-standard `<tuplet-actual>`/`<tuplet-normal>` numbers, note types, and dots render cleanly |
| `23d-Tuplets-Nested.musicxml` | pass | Nested 5:2 inside 3:2 and division-changed nested triplets render cleanly with Behind Bars side placement |
| `23e-Tuplets-Tremolo.musicxml` | pass | Eighth triplets and dotted tremolo triplets/sextuplets render cleanly |
| `23f-Tuplets-DurationButNoBracket.musicxml` | pass | Bracketless `<time-modification>` tuplets across grand-staff staves align cleanly |
| `24a-GraceNotes.musicxml` | pass | Single, beamed, slashed, appoggiatura, acciaccatura, and barline grace notes render cleanly (m. 3 final grace note omits `<accidental>natural</accidental>`) |
| `24b-ChordAsGraceNote.musicxml` | pass | Grace chords and ties between grace chords and main chord render cleanly |
| `24c-GraceNote-MeasureEnd.musicxml` | pass | Beamed grace notes at measure end render cleanly |
| `24d-AfterGrace.musicxml` | pass | `steal-time-previous` / `steal-time-following` and measure-end grace notes match MuseScore cleanly |
| `24e-GraceNote-StaffChange.musicxml` | findings | #5048: cross-staff grace notes from beats 1 and 3 collapse into one group before beat 1 |
| `24f-GraceNote-Slur.musicxml` | pass | Slurred grace note without `slash` attribute renders cleanly |
| `24g-GraceNote-Dynamics.musicxml` | pass | `f`, diminuendo hairpin, and `p` align cleanly from grace group to main beat |
| `24h-GraceNote-Simultaneous.musicxml` | pass | Simultaneous multi-staff grace groups of different lengths align cleanly |

## 31-34: Notations and articulations

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `31a-Directions.musicxml` | findings | #5062 (`principal-voice` stop corner stacks over start note, m. 14), #5063 (below-staff `dashes`/`bracket`/`octave-shift`/`pedal` collide with lyrics, mm. 9-11); rehearsal and segno/coda barline alignment follow Behind Bars; `<image>` is optional |
| `31b-Directions-Order.musicxml` | findings | #5064: diminuendo `<wedge>` with positive `<offset>` stopping after the last note is dropped (m. 2); m. 1 `Lento` + offset metronome passes |
| `31c-MetronomeMarks.musicxml` | pass | All four dotted and parenthesized metronome marks render cleanly |
| `31d-Directions-Compounds.musicxml` | findings | #5065 (compound `<direction-type>` children stack vertically instead of inline, mm. 1, 2, 4, 5), #5066 (`<beat-unit>long</beat-unit>` draws a stemless breve instead of longa, m. 1) |
| `31f-Direction-Multiline-Compounds.musicxml` | pass | Three-line boxed `<words>` and `p` dynamic render cleanly without overlap (vertical stacking matches MuseScore and OSMD) |
| `32a-Notations.musicxml` | findings | #5067 (note-attached `<notations><dynamics>` dropped, m. 23), #5068 (`<accidental-mark placement="below">` collides with `<turn>`, m. 11), #5069 (mixed `above`/`below` `<fingering>` elements collapse onto one side, m. 15), #5070 (fractional `<bend-alter>` `-0.5`/`3.5` format as `-0`/`1`, m. 20) |
| `32b-Articulations-Texts.musicxml` | pass | All seven text markups with CSS font sizes, weights, and red color render cleanly |
| `32c-MultipleNotationChildren.musicxml` | pass | Staccato and accent render on all three notes regardless of `<notations>`/`<articulations>` grouping |
| `32d-Arpeggio.musicxml` | findings | #5071: partial `<arpeggiate/>` on E5-G5 spans the full chord including C4 (m. 3); normal, up, down, full and partial `<non-arpeggiate>` brackets pass |
| `32e-Arpeggios-Cross.musicxml` | findings | #5072: `<arpeggiate number="...">` ignores `number` across staves (m. 1 not connected) and voices (m. 3 merged into one wave) |
| `32e-Fermatas.musicxml` | pass | All seven fermata shapes (`normal`, `angled`, `square`, `double-dot`, `half-curve`, `double-square`, `double-angled`) render cleanly |
| `33a-Spanners.musicxml` | findings | #5060 (crash on m. 19 two-note half-note tremolo with `<beam>`), #5068 (m. 6 natural collides with trill `wavy-line`), #5075 (m. 16 `glissando` `wavy` draws solid) |
| `33b-Spanners-Tie.musicxml` | pass | Two whole notes with a tie render cleanly |
| `33c-Spanners-Slurs.musicxml` | pass | Chained, nested, and cross-voice slurs render cleanly |
| `33d-Spanners-OctaveShifts.musicxml` | pass | All four octave shifts (`15ma`, `15mb`, `8va`, `8vb`) render cleanly |
| `33da-Spanners-OctaveShifts-before.musicxml` | pass | Octave shifts with `<octave-shift type="stop"/>` before the note end on the right notes |
| `33db-Spanners-OctaveShifts-after.musicxml` | findings | #5073: `<octave-shift type="stop"/>` placed after its last note anchors one note too far (m. 1) |
| `33e-Spanners-OctaveShifts-InvalidSize.musicxml` | pass | Invalid sizes 27 and 11 render without crashing (OSMD crashes) |
| `33f-Trill-EndingOnGraceNote.musicxml` | findings | #5074: trill `wavy-line` cuts through the spanned grace note A5 instead of lifting clear above it (m. 25) |
| `33g-Slur-ChordedNotes.musicxml` | pass | Slurs attached to non-first `<chord/>` notes render cleanly |
| `33h-Spanners-Glissando.musicxml` | findings | #5075: `line-type="wavy"` draws a straight solid line and `<glissando>`/`<slide>` text labels are dropped (mm. 1, 3, 4, 5) |
| `33i-Ties-NotEnded.musicxml` | pass | Ties A to C and D to E render cleanly; unended tie at C is omitted |
| `33j-Beams-Tremolos.musicxml` | findings | #5060: two-note tremolos on half and quarter notes carrying `<beam>` crash VexFlow `Beam` |
| `33k-Tie-Types.musicxml` | pass | Cross-voice tie, enharmonic tie, arpeggio ties into chord, and laissez-vibrer tie render cleanly |
| `34a-Print-Object-Spanners.musicxml` | findings | #5076: spanners starting from `<note print-object="no">` draw hanging from invisible notes instead of being suppressed (mm. 2-9) |
| `34b-Colors.musicxml` | findings | #5060 (crash on m. 9 two-note half-note tremolo), #5061 (red `<octave-shift>` in m. 6 leaks red canvas color into all subsequent systems) |
| `34c-Font-Size.musicxml` | pass | Scales rehearsal, dynamics, tempo text, lyrics, and crescendo cleanly (non-text glyph scaling is application-dependent; vexml exceeds MuseScore and OSMD) |
| `34d-Note-Attributes.musicxml` | findings | #5077: `<note print-object="no">` still shows lyrics (m. 1 E, m. 2 F/G), `<note print-dot="no">` on a chord note draws all dots (m. 1 C), and `<lyric print-object="yes">` fails to override `print-lyric="no"` (m. 3 J2/L2) |

## 41-43: Parts

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `41a-MultiParts-Partorder.musicxml` | pass | All four parts render in order (`Part 1`-`Part 4` with `showPartLabels`) |
| `41b-MultiParts-MoreThan10.musicxml` | pass | All 20 parts (`P0`-`P19`) render in numerical order |
| `41c-StaffGroups.musicxml` | findings | #5085 (nested bracket/brace overlap on Organ), #5086 (symbolless `<part-group>` names `Flute`/`Clarinet in Bb`/`Bassoon` dropped), #5087 (Organ `<part-symbol top-staff="1" bottom-staff="2">` ignored), #5088 (`xml:space="preserve"` `1\n2` collapsed) |
| `41d-StaffGroups-Nested.musicxml` | findings | #5085: nested bracket (staves 2-4) and brace (staves 3-4) overlap horizontally |
| `41e-StaffGroups-InstrumentNames-Linebroken.musicxml` | pass | Collapsing newlines without `xml:space="preserve"` is implementation-dependent per description; full name and `St. Nm.` abbreviations render cleanly |
| `41f-StaffGroups-Overlapping.musicxml` | pass | Overlapping brackets (staves 1-4 and 3-5) both draw cleanly offset horizontally |
| `41g-PartNoId.invalid.musicxml` | skipped | Invalid MusicXML: `<part>` omits required `id` attribute; vexml, OSMD, and MuseScore all reject it |
| `41g-StaffGroups-NestingOrder.musicxml` | pass | Nested braces and two-staff Mensurstrich barlines render cleanly; `<group-symbol default-x>` ordering is optional (neither OSMD nor MuseScore honors it) |
| `41h-TooManyParts.musicxml` | pass | Renders all three parts cleanly without crashing (valid per description) |
| `41i-PartNameDisplay-Override.musicxml` | findings | #5088: `<display-text xml:space="preserve">` newlines collapse onto one line and wider display override clips off the left edge |
| `41j-PartNameDisplay-Multiple-DisplayText-Children.musicxml` | findings | #5089: multiple `<display-text>` children inherit the first child's style instead of per-span color/size/italic, and large font clips off the left edge |
| `41k-PartName-Print.musicxml` | findings | #5088: `<print><part-name-display>` overrides apply, but `xml:space="preserve"` newlines collapse into spaces |
| `41l-GroupNameDisplay-Override.musicxml` | findings | #5088: `<group-name-display>` `xml:space="preserve"` newlines collapse onto one line and clip off the left edge |
| `42a-MultiVoice-TwoVoicesOnStaff-Lyrics.musicxml` | findings | #5090 (`<lyric placement="above">` renders below the staff), #5091 (m. 2 voice 2 pitched quarter rest suppressed); m. 3 default-position whole rest passes |
| `42b-MultiVoice-MidMeasureClefChange.musicxml` | findings | #5092 (m. 84 mid-measure bass clef collides with simultaneous quarter rest in voice 3), #5067 (m. 85 `<notations><dynamics><fp/></dynamics></notations>` dropped) |
| `43a-PianoStaff.musicxml` | pass | Two-staff piano brace, treble/bass clefs, and whole notes render cleanly |
| `43b-MultiStaff-DifferentKeys.musicxml` | pass | Independent per-staff key signatures (C major and D major) render cleanly |
| `43c-MultiStaff-DifferentKeysAfterBackup.musicxml` | findings | #5093: `<key number="2">` in `<attributes>` after `<backup>` is dropped on staff 2 |
| `43d-MultiStaff-StaffChange.musicxml` | pass | Cross-staff beaming (m. 1) and cross-staff chords with beam below staff 2 (m. 2) render cleanly (better than OSMD and MuseScore) |
| `43e-Multistaff-ClefDynamics.musicxml` | pass | Per-staff clef changes, dynamics, hairpin, and shared D-major key change on both staves render cleanly |
| `43f-MultiStaff-Lyrics.musicxml` | findings | #5090: voice 1 `<lyric placement="above">` renders below staff 1 instead of above |
| `43g-MultiStaff-PartSymbol.musicxml` | findings | #5087: `<part-symbol top-staff="2" bottom-staff="3">square</part-symbol>` ignored; draws a 4-staff brace instead |
| `43h-MultiStaff-Chords.musicxml` | findings | #5094: cross-staff chords split unbeamed stems per staff (m. 1), draw double vertical stems when beamed (mm. 2-4), and flip m. 4 beats 1-2 to down-stems |
| `43i-MultiStaff-StaffChange-SingleVoice.musicxml` | pass | Single voice crossing between staff 2 and staff 1 beams cleanly |
| `43j-MultiStaff-TimeSignatureAfterBackup.musicxml` | findings | #5093: unnumbered `<key>`, `<time>3/4</time>`, and `<clef>F</clef>` after `<backup>` drop key/time and leave staff 2 in treble clef |

## 45-46: Repeats, barlines, measures

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `45a-SimpleRepeat.musicxml` | pass | Simple backward repeat with `5x` count renders cleanly |
| `45b-RepeatWithAlternatives.musicxml` | pass | Closed `1.` and open `2.` volta brackets render cleanly |
| `45c-RepeatMultipleTimes.musicxml` | pass | Nested inner (`5x`) and outer (`3x`) repeats render cleanly |
| `45c-SimpleRepeat-Nested.musicxml` | pass | Nested inner (`5x`) and outer (`times="1"`, no label) repeats render cleanly |
| `45d-Repeats-MultipleEndings.musicxml` | pass | Multiple volta brackets (`1.`, `2.`, `3. 5. 7.` across system break, `Foo`, open `8.`) render cleanly |
| `45d-Repeats-Nested-Alternatives.musicxml` | pass | Five sequential alternative endings across system break render cleanly |
| `45e-Repeats-Combination.musicxml` | findings | #5098: consecutive `<ending number="">` brackets (mm. 2–3) merge into one bracket and print a stray `.` label; back-to-back repeats and `1.`/`2.` endings pass |
| `45e-Repeats-Nested-Alternatives.musicxml` | pass | Back-to-back repeats (mm. 5–6 and across system break mm. 7–8) and alternative endings render cleanly |
| `45f-Repeats-InvalidEndings.musicxml` | pass | Invalid repeat/ending stress test renders cleanly without crashing (application-dependent sanitizing per description) |
| `45g-Repeats-NotEnded.musicxml` | pass | Forward repeat without closing backward repeat renders cleanly (OSMD invents an end repeat) |
| `45h-Repeats-Partial.musicxml` | pass | Partial-bar pickup and `heavy-heavy` back-to-back repeat render cleanly (OSMD invents an end repeat) |
| `45i-Repeats-Nested.musicxml` | pass | Nested repeats inside first and second endings render cleanly |
| `45j-SimpleRepeat-Start.musicxml` | pass | Explicit forward repeat at start of measure 1 renders cleanly |
| `45k-Repeats-Chords-FiguredBass.musicxml` | pass | Split `<barline>` repeat/ending, chord names, and durationless figured bass render cleanly |
| `46a-Barlines.musicxml` | pass | All 12 non-repeat barline styles (default, regular, dotted, dashed, heavy, light-light, light-heavy, heavy-light, heavy-heavy, tick, short, none) render cleanly |
| `46b-MidmeasureBarline.musicxml` | pass | Mid-measure dotted barline (`location="middle"`) renders cleanly |
| `46c-Midmeasure-Clef.musicxml` | pass | Mid-measure clef changes via implicit measure (m. 2) and mid-measure `<attributes>` (m. 3) render cleanly |
| `46d-PickupMeasure-ImplicitMeasures.musicxml` | pass | 3/8 pickup, split implicit measure with invisible barline, and incomplete 3/4 measure render cleanly |
| `46e-PickupMeasure-SecondVoiceStartsLater.musicxml` | pass | Pickup measure and second voice starting on beat 2 after `<backup>` render cleanly |
| `46f-IncompleteMeasures.musicxml` | pass | Incomplete two-quarter measures in 4/4 render cleanly |
| `46g-PickupMeasure-Chordnames-FiguredBass.musicxml` | pass | Pickup measure with chord names and figured bass renders cleanly |
| `46h-Barline-Fermata.musicxml` | pass | Red fermata above barline 1–2 and upright plus larger inverted fermata on barline 2–3 render cleanly |
| `46i-OverfullMeasures.musicxml` | pass | Overfull five-quarter measures in 4/4 render cleanly |
| `46j-EmptyMeasure.musicxml` | pass | Rectifies empty measure 2 with `3/4` and breaks cleanly to measure 3 (semantically questionable non-portable pattern per description) |

## 51-59: Page layout and positioning

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `51a-Header-Credits.musicxml` | findings | #5100 (typed `composer`/`lyricist` credits below `pageHeight/2` dropped), #5101 (`documentLayout` header `<credit-words default-y>` clipped off top), #5102 (`<credit-words enclosure="rectangle">` ignored); `<print blank-page="1"/>` without `new-page="yes"` ignored per spec; `page number` and custom `foo`/`bar` credits optional; `MusicXML Part` left-edge clip covered by #5088 |
| `51b-Header-Quotes.musicxml` | pass | Double quotes in title, composer, part name, and rights footer render cleanly |
| `51c-MultipleMetadata.musicxml` | pass | Both composers and both rights lines render cleanly stacked (better than MuseScore) |
| `51c-MultipleRights.musicxml` | pass | Both `<rights>` lines render cleanly stacked in the footer |
| `51d-EmptyTitle.musicxml` | pass | Falls back cleanly to `<movement-title>` when `<work-title>` is empty; `part-name print-object="no"` hidden |
| `52a-PageLayout.musicxml` | findings | #5101 (title `Layout options` vanishes under standard `documentLayout: "follow"` due to `default-y` crop mismatch); page size, margins, system indents/distances, line/page breaks, page numbers 8 and 12, and all four CSS `<words>` font sizes pass |
| `52b-Breaks.musicxml` | pass | `<print new-system="yes"/>` (m. 2) and `<print new-page="yes"/>` (m. 3) break systems and pages cleanly |

## 61: Lyrics

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `61a-Lyrics.musicxml` | pass | Simple syllables (`begin`, `middle`, `end`, `single`) and skipped-note hyphens render cleanly |
| `61b-MultipleLyrics.musicxml` | findings | #5104: bare `<extend/>` without `type` on m. 1 beat 4 draws no extender across the barline; explicit `start`/`stop` in stanza `iij` and stanza ordering pass |
| `61c-Lyrics-Pianostaff.musicxml` | pass | Lyrics under both staves of a piano staff render cleanly |
| `61d-Lyrics-Melisma.musicxml` | pass | Slurred and tied melismata render cleanly with hyphens and extender |
| `61e-Lyrics-Chords.musicxml` | pass | Lyrics attached to chorded notes render cleanly |
| `61f-Lyrics-GracedNotes.musicxml` | findings | #5105: m. 2 bare `<extend/>` on `notes` overshoots beat 2 to beat 3's grace note before `with`; m. 1 grace notes and syllable assignment pass |
| `61g-Lyrics-NameNumber.musicxml` | pass | Application-dependent per description; all `number`/`name` combinations render cleanly without dropping any syllable |
| `61h-Lyrics-BeamsMelismata.musicxml` | findings | #5106 (mm. 1, 3, 4 bare `<extend/>` runs through trailing eighth rest), #5107 (m. 2 `<extend color="#FF0000"/>` draws black), #5108 (m. 3 above-staff slurs collide with upward eighth-note flags) |
| `61i-Lyrics-Chords.musicxml` | pass | Three lyrics on separate chord notes render cleanly as three stacked stanzas |
| `61j-Lyrics-Elisions.musicxml` | findings | #5109: m. 4 per-span `<elision color="#00FF00">` and `<text color="#0000FF" font-style="italic">` render red and upright; empty `<elision/>` and mm. 1-3 pass |
| `61k-Lyrics-SpannersExtenders.musicxml` | findings | #5106: m. 3 bare `<extend/>` on `eee` runs through beat 4 quarter rest; `justify="left"`/`"right"` and mm. 1-2 pass |

## 71-75: Instrument-specific

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `71a-Chordnames.musicxml` | pass | All 8 chord names and degree alterations render cleanly |
| `71b-Chordnames-Kinds.musicxml` | findings | #5111: `<kind>none</kind>` renders root chord `C` instead of `N.C.` (m. 7 beat 3); all 31 other chord kinds pass |
| `71c-ChordsFrets.musicxml` | findings | #5112: `<frame-note><fingering>` labels dropped on 10-string chord diagram (m. 2 beat 4); custom string/fret counts and position labels pass |
| `71d-ChordsFrets-Multistaff.musicxml` | pass | User confirmed `<harmony>` omitting `<staff>` stays above staff 1, matching MuseScore and OSMD |
| `71e-TabStaves.musicxml` | pass | All 8 tab staves (4/5/6-string tunings and French lute letter frets) render cleanly |
| `71f-AllChordTypes.musicxml` | findings | #5113 (`Fbb/C` drops double-flat `root-alter="-2"`, m. 9), #5114 (`<degree-type>subtract</degree-type>` dropped on single-chord harmony, m. 10), #5115 (lyric on quarter rest dropped, m. 9) |
| `71g-MultipleChordnames.musicxml` | findings | #5116: user chose spreading consecutive offsetless `<harmony>` elements horizontally across the note's duration (matching OSMD) instead of stacking vertically |
| `72a-TransposingInstruments.musicxml` | pass | Trumpet in Bb (2 sharps), Horn in Eb (3 sharps), and Piano C major scales render cleanly |
| `72b-TransposingInstruments-Full.musicxml` | pass | All 11 transposing staves including bass 8vb with 6 sharps render cleanly |
| `72c-TransposingInstruments-Change.musicxml` | pass | Clarinet Eb to Bb key change and `<accidental-text>flat</accidental-text>` part labels (`Clarinet in E♭`, `Cl. (B♭)`) render cleanly |
| `72d-TransposingInstruments-scorePitch.musicxml` | pass | All 11 score-pitch transposing staves render cleanly |
| `73a-Percussion.musicxml` | pass | Timpani 5-line bass clef, 5-line percussion clef, and 1-line unpitched percussion staff render cleanly |
| `74a-FiguredBass.musicxml` | pass | Altered, parenthesized `(6)`, and slashed (`5/`, `b127/`) figures render cleanly |
| `74b-FiguredBass.invalid.musicxml` | pass | Empty trailing `<figured-bass/>` handled gracefully without crashing; valid figures render cleanly |
| `75a-AccordionRegistrations.musicxml` | pass | All 16 accordion registration dot combinations render cleanly |
| `75b-Accordion.invalid.musicxml` | pass | Malformed `<accordion-middle>` values handled gracefully without crashing |

## 90-99: Compressed formats, broken files

Status: swept 2026-11-29

| File | Status | Notes |
| --- | --- | --- |
| `90a-Compressed-MusicXML.mxl` | pass | Compressed `.mxl` archive inflates and renders identically to its uncompressed XML (A major, cut time, four C♯4 quarters) |
| `99a-Sibelius5-IgnoreBeaming.musicxml` | findings | #5121: `<supports element="accidental" type="no"/>` ignored, omitting sharps on F♯6 and G♯6; unclosed Dolet 3 / Sibelius 5 beams close cleanly without crashing |
| `99b-Lyrics-BeamsMelismata-IgnoreBeams.musicxml` | findings | #5106 (bare `<extend/>` runs through trailing eighth rest, mm. 1–4); #5108 (m. 3 slur-flag collision, fixed on main); all lyric syllables assign to the right notes |
| `99c-Wavy-Lines-No-Numbers.musicxml` | findings | #5122: standalone `<wavy-line placement="below"/>` renders above the staff; unnumbered stop-before-start wavy-line pairing renders cleanly as two end-to-end spans (better than OSMD, MuseScore, and alphaTab) |
