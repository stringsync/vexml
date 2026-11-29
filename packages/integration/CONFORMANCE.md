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

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `11a-TimeSignatures.musicxml` | pending | |
| `11b-TimeSignatures-NoTime.musicxml` | pending | |
| `11c-TimeSignatures-Complex.musicxml` | pending | |
| `11c-TimeSignatures-CompoundSimple.musicxml` | pending | |
| `11d-TimeSignatures-ComplexMultiple.musicxml` | pending | |
| `11d-TimeSignatures-CompoundMultiple.musicxml` | pending | |
| `11e-TimeSignatures-ComplexMixed.musicxml` | pending | |
| `11e-TimeSignatures-CompoundMixed.musicxml` | pending | |
| `11f-TimeSignatures-SymbolMeaning.musicxml` | pending | |
| `11g-TimeSignatures-SingleNumber.musicxml` | pending | |
| `11h-TimeSignatures-SenzaMisura.musicxml` | pending | |
| `11i-TimeSignatures-Alternate.musicxml` | pending | |
| `12a-Clefs.musicxml` | pending | |
| `12b-Clefs-NoKeyOrClef.musicxml` | pending | |
| `13a-KeySignatures.musicxml` | pending | |
| `13b-KeySignatures-ChurchModes.musicxml` | pending | |
| `13c-KeySignatures-NonTraditional.musicxml` | pending | |
| `13d-KeySignatures-Microtones.musicxml` | pending | |
| `13e-KeySignatures-Cancel.musicxml` | pending | |
| `13e-KeySignatures-MidMeasure-Change.musicxml` | pending | |
| `13f-KeySignatures-Visible.musicxml` | pending | |
| `14a-StaffDetails-LineChanges.musicxml` | pending | |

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

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `31a-Directions.musicxml` | pending | |
| `31b-Directions-Order.musicxml` | pending | |
| `31c-MetronomeMarks.musicxml` | pending | |
| `31d-Directions-Compounds.musicxml` | pending | |
| `31f-Direction-Multiline-Compounds.musicxml` | pending | |
| `32a-Notations.musicxml` | pending | |
| `32b-Articulations-Texts.musicxml` | pending | |
| `32c-MultipleNotationChildren.musicxml` | pending | |
| `32d-Arpeggio.musicxml` | pending | |
| `32e-Arpeggios-Cross.musicxml` | pending | |
| `32e-Fermatas.musicxml` | pending | |
| `33a-Spanners.musicxml` | pending | |
| `33b-Spanners-Tie.musicxml` | pending | |
| `33c-Spanners-Slurs.musicxml` | pending | |
| `33d-Spanners-OctaveShifts.musicxml` | pending | |
| `33da-Spanners-OctaveShifts-before.musicxml` | pending | |
| `33db-Spanners-OctaveShifts-after.musicxml` | pending | |
| `33e-Spanners-OctaveShifts-InvalidSize.musicxml` | pending | |
| `33f-Trill-EndingOnGraceNote.musicxml` | pending | |
| `33g-Slur-ChordedNotes.musicxml` | pending | |
| `33h-Spanners-Glissando.musicxml` | pending | |
| `33i-Ties-NotEnded.musicxml` | pending | |
| `33j-Beams-Tremolos.musicxml` | pending | |
| `33k-Tie-Types.musicxml` | pending | |
| `34a-Print-Object-Spanners.musicxml` | pending | |
| `34b-Colors.musicxml` | pending | |
| `34c-Font-Size.musicxml` | pending | |
| `34d-Note-Attributes.musicxml` | pending | |

## 41-43: Parts

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `41a-MultiParts-Partorder.musicxml` | pending | |
| `41b-MultiParts-MoreThan10.musicxml` | pending | |
| `41c-StaffGroups.musicxml` | pending | |
| `41d-StaffGroups-Nested.musicxml` | pending | |
| `41e-StaffGroups-InstrumentNames-Linebroken.musicxml` | pending | |
| `41f-StaffGroups-Overlapping.musicxml` | pending | |
| `41g-PartNoId.invalid.musicxml` | pending | |
| `41g-StaffGroups-NestingOrder.musicxml` | pending | |
| `41h-TooManyParts.musicxml` | pending | |
| `41i-PartNameDisplay-Override.musicxml` | pending | |
| `41j-PartNameDisplay-Multiple-DisplayText-Children.musicxml` | pending | |
| `41k-PartName-Print.musicxml` | pending | |
| `41l-GroupNameDisplay-Override.musicxml` | pending | |
| `42a-MultiVoice-TwoVoicesOnStaff-Lyrics.musicxml` | pending | |
| `42b-MultiVoice-MidMeasureClefChange.musicxml` | pending | |
| `43a-PianoStaff.musicxml` | pending | |
| `43b-MultiStaff-DifferentKeys.musicxml` | pending | |
| `43c-MultiStaff-DifferentKeysAfterBackup.musicxml` | pending | |
| `43d-MultiStaff-StaffChange.musicxml` | pending | |
| `43e-Multistaff-ClefDynamics.musicxml` | pending | |
| `43f-MultiStaff-Lyrics.musicxml` | pending | |
| `43g-MultiStaff-PartSymbol.musicxml` | pending | |
| `43h-MultiStaff-Chords.musicxml` | pending | |
| `43i-MultiStaff-StaffChange-SingleVoice.musicxml` | pending | |
| `43j-MultiStaff-TimeSignatureAfterBackup.musicxml` | pending | |

## 45-46: Repeats, barlines, measures

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `45a-SimpleRepeat.musicxml` | pending | |
| `45b-RepeatWithAlternatives.musicxml` | pending | |
| `45c-RepeatMultipleTimes.musicxml` | pending | |
| `45c-SimpleRepeat-Nested.musicxml` | pending | |
| `45d-Repeats-MultipleEndings.musicxml` | pending | |
| `45d-Repeats-Nested-Alternatives.musicxml` | pending | |
| `45e-Repeats-Combination.musicxml` | pending | |
| `45e-Repeats-Nested-Alternatives.musicxml` | pending | |
| `45f-Repeats-InvalidEndings.musicxml` | pending | |
| `45g-Repeats-NotEnded.musicxml` | pending | |
| `45h-Repeats-Partial.musicxml` | pending | |
| `45i-Repeats-Nested.musicxml` | pending | |
| `45j-SimpleRepeat-Start.musicxml` | pending | |
| `45k-Repeats-Chords-FiguredBass.musicxml` | pending | |
| `46a-Barlines.musicxml` | pending | |
| `46b-MidmeasureBarline.musicxml` | pending | |
| `46c-Midmeasure-Clef.musicxml` | pending | |
| `46d-PickupMeasure-ImplicitMeasures.musicxml` | pending | |
| `46e-PickupMeasure-SecondVoiceStartsLater.musicxml` | pending | |
| `46f-IncompleteMeasures.musicxml` | pending | |
| `46g-PickupMeasure-Chordnames-FiguredBass.musicxml` | pending | |
| `46h-Barline-Fermata.musicxml` | pending | |
| `46i-OverfullMeasures.musicxml` | pending | |
| `46j-EmptyMeasure.musicxml` | pending | |

## 51-59: Page layout and positioning

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `51a-Header-Credits.musicxml` | pending | |
| `51b-Header-Quotes.musicxml` | pending | |
| `51c-MultipleMetadata.musicxml` | pending | |
| `51c-MultipleRights.musicxml` | pending | |
| `51d-EmptyTitle.musicxml` | pending | |
| `52a-PageLayout.musicxml` | pending | |
| `52b-Breaks.musicxml` | pending | |

## 61: Lyrics

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `61a-Lyrics.musicxml` | pending | |
| `61b-MultipleLyrics.musicxml` | pending | |
| `61c-Lyrics-Pianostaff.musicxml` | pending | |
| `61d-Lyrics-Melisma.musicxml` | pending | |
| `61e-Lyrics-Chords.musicxml` | pending | |
| `61f-Lyrics-GracedNotes.musicxml` | pending | |
| `61g-Lyrics-NameNumber.musicxml` | pending | |
| `61h-Lyrics-BeamsMelismata.musicxml` | pending | |
| `61i-Lyrics-Chords.musicxml` | pending | |
| `61j-Lyrics-Elisions.musicxml` | pending | |
| `61k-Lyrics-SpannersExtenders.musicxml` | pending | |

## 71-75: Instrument-specific

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `71a-Chordnames.musicxml` | pending | |
| `71b-Chordnames-Kinds.musicxml` | pending | |
| `71c-ChordsFrets.musicxml` | pending | |
| `71d-ChordsFrets-Multistaff.musicxml` | pending | |
| `71e-TabStaves.musicxml` | pending | |
| `71f-AllChordTypes.musicxml` | pending | |
| `71g-MultipleChordnames.musicxml` | pending | |
| `72a-TransposingInstruments.musicxml` | pending | |
| `72b-TransposingInstruments-Full.musicxml` | pending | |
| `72c-TransposingInstruments-Change.musicxml` | pending | |
| `72d-TransposingInstruments-scorePitch.musicxml` | pending | |
| `73a-Percussion.musicxml` | pending | |
| `74a-FiguredBass.musicxml` | pending | |
| `74b-FiguredBass.invalid.musicxml` | pending | |
| `75a-AccordionRegistrations.musicxml` | pending | |
| `75b-Accordion.invalid.musicxml` | pending | |

## 90-99: Compressed formats, broken files

Status: pending

| File | Status | Notes |
| --- | --- | --- |
| `90a-Compressed-MusicXML.mxl` | pending | |
| `99a-Sibelius5-IgnoreBeaming.musicxml` | pending | |
| `99b-Lyrics-BeamsMelismata-IgnoreBeams.musicxml` | pending | |
| `99c-Wavy-Lines-No-Numbers.musicxml` | pending | |
