# Changelog

## 2.11.0 (2026-12-31)

### Added

- **Playback follows expressive marks.** Cursors, seeking, `readTimeline` and note expressions now play what the score asks for:

  - A fermata holds its note or rest by shape, in every part.
  - `rit.`, `rall.` and `accel.` change the tempo gradually, onto the next tempo mark or to the end of their dashed line, and "a tempo" or "Tempo I" brings it back.
  - A piano arpeggio rolls through both hands in one sweep, unless `number` or `unbroken="no"` separates them, and grace notes no longer cancel a note's place in the roll.
  - A slide into or out of a single note glides in pitch.

  Scores with these marks now last longer or shorter than before. Snapshots are version 12, so cached ones from earlier versions need rendering again.

- **Expand ornaments in live and timeline playback.** `VoiceScheduler` and `readTimeline()` now expand single-note and two-note `<tremolo>`, `<trill-mark/>` (including tied continuations), `<mordent/>`, `<inverted-mordent/>`, and `<turn/>` / `<inverted-turn/>` / `<delayed-turn/>` / `<delayed-inverted-turn/>` ornaments into scheduled playback sub-notes by default, resolving auxiliary pitches from key signatures, carried measure accidentals, and `<accidental-mark>`s while keeping rendered `Score` cursor steps anchored to written notes.

- **Filter visible parts and staves in `render` and `readTimeline`.** `Config.staffFilter` and `readTimeline()` now accept per-part (`partId`) and 1-based per-staff `include`/`exclude` filters that compose with `showTabs` and `showNotation`, omitting hidden parts and staves from engraving, connectors, part labels, cursor steps, and `PedalEvent`s, and recording the filter in `SnapshotConfig`.

- **Paint any score region onto a canvas.** `Score.paintRegion(ctx, region, opts?)` paints an arbitrary score-space rectangle onto a caller-owned 2D canvas at device pixel ratio, drawing through intersecting systems on progressive renders first and honoring active voice focus and ink colors.

- **Draw playing marks on TAB-only staves.** Tablature parts rendered without a visible notation stave (native TAB-only parts and paired notation+TAB parts with `showNotation: false`) now draw pick strokes, taps, fingerings, pluck letters, chord arpeggio arrows, stacked `<other-technical>` labels, diagonal slide ticks (`scoop`, `plop`, `doit`, `falloff`), below-stave articulations, fermatas, single-note tremolos, and ornaments while keeping paired notation+TAB staves unchanged.

  ![Before: TAB-only stave drops playing marks except the first P.M. label](changelog/media/tab-only-playing-marks-before.png)

  ![After: TAB-only stave draws pick strokes, taps, fingerings, arpeggios, stacked labels, articulations, slide ticks, fermatas, tremolos, and ornaments](changelog/media/tab-only-playing-marks-after.png)

  ![Before: stemmed TAB-only stave drops articulations and single-note tremolos](changelog/media/tab-only-playing-marks-stemmed-before.png)

  ![After: stemmed TAB-only stave places articulations below stem tips and tremolo slashes across the stem](changelog/media/tab-only-playing-marks-stemmed-after.png)

- **Draw rests, dots, and time signatures on stemmed TAB.** When `tabStemPlacement` is `below` or `above`, TAB staves now draw augmentation dots beside the stem tip (tucked inside beams on beamed notes), render rests inside the TAB stave (including dotted and whole-measure rests while keeping tied-into held chords invisible), and print opening, mid-score, and cautionary time signatures after the `TAB` clef on standalone TAB staves while keeping bare TAB (`none`) and paired notation+TAB time signatures unchanged.

  ![Before: stemmed TAB below omits the 4/4 time signature, rests, and augmentation dots](changelog/media/tab-rhythm-notation-below-before.png)

  ![After: stemmed TAB below draws 4/4 after TAB, rests inside the stave, and dots beside stems and inside beams](changelog/media/tab-rhythm-notation-below-after.png)

  ![Before: stemmed TAB above omits the 4/4 time signature, rests, and augmentation dots](changelog/media/tab-rhythm-notation-above-before.png)

  ![After: stemmed TAB above draws 4/4 after TAB, rests inside the stave, and dots beside stems and inside beams](changelog/media/tab-rhythm-notation-above-after.png)

### Fixed

- **Stacked figured-bass numerals align in one column.** Prefix accidentals hang to the left and suffixes hang to the right while the numbers line up on their anchor notehead, leaving standalone accidentals centered.

  ![Before: prefixed and suffixed figures centered as whole strings, offsetting stacked numerals](changelog/media/align-figured-bass-column-before.png)

  ![After: stacked numerals aligned vertically with prefixes hanging left and suffixes hanging right](changelog/media/align-figured-bass-column-after.png)

- **Alternate chords stack vertically.** A `<harmony type="alternate">` now prints above the chord it is an alternative to, chord diagrams included, instead of looking like a chord change later in the note.

  ![Before: alternate chords spread across the note like chord changes](changelog/media/alternate-chords-before.png)

  ![After: alternate chords stacked above their primary chords](changelog/media/alternate-chords-after.png)

- **Below-staff text stays clear of low ledger-line notes.** Chord symbols, words, and figured bass placed below the staff now keep a consistent vertical gap beneath low noteheads (such as B3 and A3) instead of touching them, while leaving text under mid-staff notes and C4 untouched.

  ![Before: below-staff words and figured bass touching the A3 ledger-line notehead](changelog/media/below-text-low-notes-before.png)

  ![After: below-staff chord symbols, words, and figured bass stepping down cleanly with an even gap under every low notehead](changelog/media/below-text-low-notes-after.png)

- **Breath marks and caesuras ignore padding ghost notes.** On underfull measures, breath marks and caesuras on the last real note now sit just before the barline instead of floating in empty space.

  ![Before: breath mark floating in empty space on bar 1](changelog/media/breath-mark-underfull-before.png)

  ![After: breath mark sitting just before the barline on bar 1](changelog/media/breath-mark-underfull-after.png)

- **Chord symbols align over rests and backups.** Chord symbols and diagrams over whole-bar rests now start at beat 1 on the same row as neighbouring bars, and harmonies written after `<backup>` with no following note draw at their written beat.

  ![Before: chord symbols centered high over whole-bar rests and missing after backup](changelog/media/chord-symbols-on-rests-before.png)

  ![After: chord symbols starting at beat 1 on one row over whole-bar rests](changelog/media/chord-symbols-on-rests-after.png)

  ![Before: chord symbols written after backup dropped when no note follows](changelog/media/chord-symbol-after-backup-before.png)

  ![After: chord symbols after backup drawn at their written beats](changelog/media/chord-symbol-after-backup-after.png)

- **Repeats inside a coda play after D.C. or D.S. al Coda.** Playback now clears the post-jump repeat-skipping state when jumping to a coda, so repeats and volta endings inside the coda play in full while repeats on the D.C./D.S. return before `tocoda` still skip.

- **Courtesy signatures print after the barline on multi-stave systems.** On systems with two or more staves, the closing barline now aligns across all joined staves ahead of courtesy key and time signatures (matching single-stave systems), while courtesy clefs, before-barline cancels, and system-end spanners stay before the barline.

  ![Before: courtesy key and time signatures printing before the closing barline on two staves](changelog/media/courtesy-after-barline-before.png)

  ![After: closing barlines aligned across both staves ahead of courtesy key and time signatures](changelog/media/courtesy-after-barline-after.png)

- Expand inter-staff spacing so cross-staff slurs clear lyrics and content on neighbouring staves without widening the gap between the slur's own two staves.

- **Cross-staff slurs keep their stated side.** A slur between two staves now follows its MusicXML `placement` or `orientation`, clears the notes, stems and beams it passes, and keeps its full weight however steep it is.

  ![Before: the first slur ignores placement="below", and both slurs cut through the beam.](changelog/media/cross-staff-slur-placement-before.png)

  ![After: the first slur bows below, the second above, and both clear the beam.](changelog/media/cross-staff-slur-placement-after.png)

- **Non-overlapping voices share one lyric row and join hyphens.** When multiple voices on a staff carry lyrics in the same verse without overlapping on the same beat (below or above the staff), their syllables share one baseline and join hyphens continuously across voices and system breaks, while simultaneous two-voice lyrics still stack onto separate rows.

  ![Before: voice 2 syllable drops onto row 2 with a disconnected hyphen](changelog/media/cross-voice-lyric-row-before.png)

  ![After: voice 1 and voice 2 syllables share one baseline with a centered cross-voice hyphen](changelog/media/cross-voice-lyric-row-after.png)

- **Crowded chord symbols share one row.** Bars with dense chord symbols or Roman numerals now widen so consecutive symbols sit side by side instead of climbing into stairs, and chord symbols above the staff and Roman numerals below each align on one shared baseline per system.

  ![Before: crowded chord symbols stacking into four rows over fast notes](changelog/media/crowded-chord-symbols-before.png)

  ![After: crowded bars widened so chord symbols sit on one aligned row per system](changelog/media/crowded-chord-symbols-after.png)

- **Playback cursor and click-to-time now cover empty bars, multi-measure rests, measure-repeat bars, rest-only TAB bars, and cue notes.** Measures with no drawn notes receive measure-anchored silent steps across their own system boxes (with consolidated multi-measure rests distributed across their lead box), playback-only notes in measure-repeat/beat-repeat/slash bars glide smoothly across their bar, and `Score.getTimeAt()` falls through overlays and cue notes to the underlying measure.

- **Playback cursor no longer glides across skipped measures on the same system.** When playback skips forward over intermediate bars (such as skipping a 1st ending into a 2nd ending or jumping To Coda on the same system), the cursor glides to the current measure's right barline and jumps cleanly to the target measure instead of gliding through the skipped bars.

- **Dashed lines cover what they apply to.** Dashes over a single note now draw, follow the side of their words, clear the notes they pass, and last through a tie. Two voices sharing "let ring" or "P.M." print it once.

  ![Before: let ring printed twice, its dashes stopping at the tie](changelog/media/shared-let-ring-before.png)

  ![After: one let ring whose dashes run through the tie](changelog/media/shared-let-ring-after.png)

- **Neighbouring dynamics stay on one line.** Dense runs of dynamics now reserve enough horizontal space between neighbouring notes on the same side of a staff so marks stay level instead of stepping vertically row by row.

  ![Before: four sfz quarters in bar 3 and mixed dynamics in bar 5 step down row by row](changelog/media/dense-dynamics-line-before.png)

  ![After: every bar keeps its dynamics aligned on one horizontal line](changelog/media/dense-dynamics-line-after.png)

- **Below-stave brackets clear dynamics and annotations.** Direction brackets and non-inline dashes below a stave now clear below-stave dynamics, harmonies, and figured bass alongside notes, stems, words, and lyrics.

  ![Before: below-stave brackets grazing ff and cutting through pp](changelog/media/direction-bracket-clearance-before.png)

  ![After: below-stave brackets sitting cleanly below ff and pp](changelog/media/direction-bracket-clearance-after.png)

- **Doits, falls, scoops, and plops clear adjacent notes.** Brush ornaments now reserve their full horizontal offset and outer breathing room on either side of the notehead, so doits and falls stop before the next notehead or accidental and scoops and plops clear preceding notes and bar starts.

  ![Before: doits in bars 2 through 5 running into the following notehead](changelog/media/doit-next-note-before.png)

  ![After: doits and falls ending cleanly before the following notehead](changelog/media/doit-next-note-after.png)

- **Double-stem notes clear lyrics, dynamics, and words.** The opposite stem on `<stem>double</stem>` notes is now included in note extents, bounding boxes, and collision obstacles, so below- and above-staff lyrics, dynamics, words, slurs, and tuplets clear both stems.

  ![Before: downward opposite stem piercing dynamics and below-staff words](changelog/media/double-stem-below-marks-before.png)

  ![After: dynamics and below-staff words sitting clear of the downward opposite stem](changelog/media/double-stem-below-marks-after.png)

  ![Before: downward opposite stem crowding below-staff lyrics](changelog/media/double-stem-lyrics-before.png)

  ![After: below-staff lyrics dropping clear of the downward opposite stem](changelog/media/double-stem-lyrics-after.png)

- **Drum chord ties and ghost grace notes.** Ties between drum chords join matching drums rather than different lines, and grace notes print their parentheses.

  ![Before: a tie slanting from one drum to another, and grace notes without parentheses](changelog/media/drum-ties-grace-parentheses-before.png)

  ![After: the tie joining the same drum, and grace notes in parentheses](changelog/media/drum-ties-grace-parentheses-after.png)

- **Print dynamics that follow a hairpin, `"sub."`, or a combined `<dynamics>` mark.** Sustained dynamics restated after a hairpin, a `cresc.`/`dim.` word, or words on the same beat now print instead of being dropped as plain repeats, and multi-child `<dynamics>` elements such as `<sf/><mp/>` and `<ff/><other-dynamics>z</other-dynamics>` join into one music-font mark without a gap.

  ![Before: dropped dynamics after sub. and crescendo, truncated sfmp, and gapped ff z](changelog/media/dynamics-not-dropped-before.png)

  ![After: dynamics printed after sub. and crescendo, complete sfmp, and joined ffz](changelog/media/dynamics-not-dropped-after.png)

- **Enclosed text fits its ink height.** Boxes, circles, and other enclosures around large rehearsal marks and words now size from the text's real ink ascent and descent so letters stay centered with even padding at every font size.

  ![Before: large enclosed rehearsal marks and words touching the top border with spare space below](changelog/media/enclosed-text-size-before.png)

  ![After: enclosed rehearsal marks and words centered with even padding at every font size](changelog/media/enclosed-text-size-after.png)

- **Marks stay inside the row.** A long chord symbol or tempo mark on the last beat of a row no longer runs off the page. A mark pulled back from the edge, "D.C. al Coda" and rehearsal marks included, now also clears the notes it lands over.

  ![Before: a long chord symbol cut off at the right edge](changelog/media/end-of-row-chord-symbol-before.png)

  ![After: the whole chord symbol inside the margin, above the high notes](changelog/media/end-of-row-chord-symbol-after.png)

- **Enharmonic ties print their new accidental.** A tied note respelled enharmonically, such as F sharp tied to G flat, now prints its written accidental instead of suppressing it as a same-pitch continuation.

  ![Before: F sharp tied to G flat with the flat missing](changelog/media/enharmonic-tie-accidental-before.png)

  ![After: F sharp tied to G flat with the flat printed](changelog/media/enharmonic-tie-accidental-after.png)

- **Keep ornaments and wavy lines clear of fingerings and plucks.** Trill wavy lines, standalone wavy lines, and below-stave ornaments now clear `<fingering>` and `<pluck>` annotations (including descenders and chord stacks) on both sides of the staff while keeping fingerings closest to the note, and lifted ornaments above fingering stacks now report their height to system bounds.

  ![Before: wavy lines slice through fingerings above and below the staff, and a below-stave trill crowds a pluck descender](changelog/media/fingering-ornament-clearance-before.png)

  ![After: wavy lines and ornaments clear fingerings, chord stacks, and pluck descenders on both sides of the staff](changelog/media/fingering-ornament-clearance-after.png)

- **Grace notes follow mid-bar clef changes.** Grace notes after a mid-measure clef change now sit on the staff lines of the new clef drawn ahead of them instead of the previous clef.

  ![Before: C3 and D3 grace notes after the bass clef change sit far below the staff in treble clef positions](changelog/media/grace-after-clef-change-before.png)

  ![After: C3 and D3 grace notes sit inside the bass staff in their written bass clef positions](changelog/media/grace-after-clef-change-after.png)

- **Opening grace notes clear time signatures.** On full-size staves, leading grace notes before a main note carrying trailing marks such as dots or parentheses now stay clear of the time signature, with TAB grace frets aligned beneath them.

  ![Before: an opening grace note colliding with the 4/4 time signature on a full-size staff](changelog/media/grace-clears-time-signature-before.png)

  ![After: the opening grace note and its TAB grace fret sitting clear of the 4/4 time signature](changelog/media/grace-clears-time-signature-after.png)

- **Grace notes print fingerings and string numbers.** Fingerings, italic pluck letters, and circled string numbers on grace notes now render at grace scale using main-note placement and stacking rules, clearing grace beams, slashes, slurs, and main-note marks.

  ![Before: fingerings and string numbers on grace notes are omitted](changelog/media/grace-fingerings-before.png)

  ![After: scaled fingerings and string numbers print above their grace notes](changelog/media/grace-fingerings-after.png)

- **One slash per beamed grace group.** Beamed grace-note groups with `slash="yes"` now draw a single diagonal stroke through the first stem instead of a crossed stroke on every note, and separate beamed grace groups before the same note stay split.

  ![Before: crossed strokes on every slashed grace note in a beamed group](changelog/media/grace-group-slash-before.png)

  ![After: a single diagonal stroke through the first stem of each beamed grace group](changelog/media/grace-group-slash-after.png)

- **Beams carry across grace notes.** Grace notes written inside a beamed group no longer break the main beam in notation or TAB, and beamed tuplets with an inner grace note drop their redundant bracket while beamed grace pairs keep their own beam.

  ![Before: grace notes breaking beams and leaving a triplet bracketed](changelog/media/grace-inside-beam-before.png)

  ![After: beams carrying cleanly across grace notes with no extra triplet bracket](changelog/media/grace-inside-beam-after.png)

- **Hairpins clear their dynamics.** A crescendo or diminuendo now stops just short of the dynamic it leads into, across barlines too, and sits level with it above or below the staff. Back-to-back hairpins keep a small gap, and when two parts have hairpins across the same barline, both now draw. A hairpin beside a slur that wraps onto a new row no longer drifts into the row above.

  ![Before: hairpins running into p and into each other](changelog/media/hairpin-dynamics-before.png)

  ![After: each hairpin stopping short of the next dynamic or hairpin](changelog/media/hairpin-dynamics-after.png)

- **Hairpins stop before voice changes.** A crescendo or diminuendo whose stop sits mid-bar right before a backup to another voice now ends at that beat instead of running to the barline.

  ![Before: bar 1 crescendo running all the way to the barline instead of stopping after the dotted quarter](changelog/media/hairpin-stop-voice-change-before.png)

  ![After: bar 1 crescendo stopping after the dotted quarter, matching bar 2](changelog/media/hairpin-stop-voice-change-after.png)

- **Hardened layout, snapshot decoding, and XML lookups.** Untrusted MusicXML scores and snapshots are now bounded against infinite loops, oversized allocations, prototype-chain lookup collisions, quadratic spanner scans, and unvalidated color, filter, or image MIME values.

- **Chord symbols and above-stave text clear ornaments.** Above-stave ornaments (mordents, inverted mordents, trills, and turns) now register with the system collision resolver so chord symbols and above-stave directions lift clear instead of printing over them.

  ![Before: chord symbols print over mordents and crowd ornaments](changelog/media/harmony-clears-ornaments-before.png)

  ![After: chord symbols lift cleanly above every ornament](changelog/media/harmony-clears-ornaments-after.png)

- **Long header text wraps.** Titles, subtitles, credits and copyright lines too wide for the page now wrap inside its margins and move the music down, instead of running off both edges.

  ![Before: a long title, subtitle and copyright cut off at a phone's width](changelog/media/header-wrap-before.png)

  ![After: the same header wrapped inside the page margins](changelog/media/header-wrap-after.png)

- **Hidden notes reserve no accidental height.** A hidden note (`print-object="no"`) carrying an `<accidental>` no longer attaches an unpositioned accidental modifier, keeping normal vertical spacing between systems.

  ![Before: three systems blown up to 2,564 px tall by hidden accidentals](changelog/media/hidden-accidental-before.png)

  ![After: the same three systems at normal 562 px height](changelog/media/hidden-accidental-after.png)

- **Slurs keep hidden endpoints.** Slurs starting or ending on a `print-object="no"` note now draw anchored at the hidden note's column instead of disappearing, while slurs hidden at both ends and hammer-ons/pull-offs from hidden notes remain omitted.

  ![Before: bar 1 drops the slur when its start note is hidden](changelog/media/hidden-note-slurs-before.png)

  ![After: bar 1 draws the slur anchored at the hidden start note's column](changelog/media/hidden-note-slurs-after.png)

- **Empty hidden staves collapse per system.** Rest-only staves marked `<staff-details print-object="no"/>` across an entire system are now suppressed on that system (hiding their clef, signatures, barlines, rests, part label, and connector participation) and collapse their vertical slot unless `print-spacing="yes"` is explicit. Cutaway measures with notes keep hiding staff lines only, and partial-system rest measures draw normal staff lines.

  ![Before: an empty hidden staff leaving floating clefs, signatures, barlines, and rests](changelog/media/hide-empty-staves-before.png)

  ![After: the empty hidden staff collapsed on systems where it rests, with measure numbers above the top visible staff](changelog/media/hide-empty-staves-after.png)

- **Implicit-start repeats no longer replay.** Jumping back to bar 1 from a later backward repeat with no forward repeat now plays straight through earlier already-taken implicit-start repeats instead of repeating them again.

- **Mid-bar clefs keep a gap before the next note.** Inline clef changes now reserve a half staff space of clearance (0.6 for cue clefs) so the clef glyph no longer touches or overlaps the following notehead.

  ![Before: bass clef dots touch the following half notehead in every bar](changelog/media/inline-clef-gap-before.png)

  ![After: bass clef dots keep a clear half-space gap before the following half notehead](changelog/media/inline-clef-gap-after.png)

- **Same-staff multi-voice arpeggios join cleanly.** Simultaneous plain unnumbered `<arpeggiate/>` marks across voices on the same staff now draw as one continuous wavy line placed left of all joined voices' accidentals and displaced noteheads, while keeping cross-staff plain arpeggios, opposing directions, differing explicit numbers, and `unbroken="no"` separate.

  ![Before: simultaneous same-staff voices drawing separate tiny arpeggio wiggles](changelog/media/same-staff-arpeggios-before.png)

  ![After: simultaneous same-staff voices joined into one continuous arpeggio line clear of lower-voice accidentals](changelog/media/same-staff-arpeggios-after.png)

- **Justified lyrics keep clear.** Left- and right-justified syllables, including those held over a slur, tie or extender line, no longer print over the next word, within a bar or across a barline.

  ![Before: "everlasting" printed over "unforgotten" across the barline](changelog/media/justified-lyric-spacing-before.png)

  ![After: the two words clear of each other either side of the barline](changelog/media/justified-lyric-spacing-after.png)

- **Hairpins and trill lines continue on every system.** Hairpins spanning three or more systems now draw full-width open middle pieces, and trill extension lines resume after each system break.

  ![Before: hairpin missing on the middle system](changelog/media/long-spans-wedge-before.png)

  ![After: hairpin continuing full-width across the middle system](changelog/media/long-spans-wedge-after.png)

  ![Before: trill line stopping at the end of the first system](changelog/media/long-spans-trill-before.png)

  ![After: trill line resuming on the next system](changelog/media/long-spans-trill-after.png)

- **Lower-voice ornaments print below the staff.** Unplaced mordents, turns, and inverted mordents on a lower voice now sit below the staff in two-voice writing, matching trills while still honoring an explicit placement.

  ![Before: lower-voice mordents and turns colliding with upper-voice notes](changelog/media/lower-voice-ornaments-before.png)

  ![After: lower-voice mordents and turns placed cleanly below the staff](changelog/media/lower-voice-ornaments-after.png)

- **Lower-voice mixed-stem slurs bow away.** On a multi-voice stave, a slur whose end stems disagree now bows down in the lower voice and up in the upper voice instead of cutting through the other voice.

  ![Before: bar 1 lower-voice mixed-stem slur bows up through the upper voice](changelog/media/lower-voice-slur-side-before.png)

  ![After: bar 1 lower-voice mixed-stem slur bows down clear of the upper voice](changelog/media/lower-voice-slur-side-after.png)

- **Lyric extenders start clear and cross breaks.** Lyric melisma extenders now start strictly to the right of the syllable on braced and bracketed system-start measures, and bare `<extend/>` lines continue across system breaks before cautionary signatures and resume on the next system.

  ![Before: extender line overlapping the final letter of "me" on a braced measure](changelog/media/lyric-extender-start-before.png)

  ![After: extender line starting cleanly to the right of "me"](changelog/media/lyric-extender-start-after.png)

  ![Before: bare extender on "stars," disappearing across the system break](changelog/media/lyric-extender-break-before.png)

  ![After: bare extender continuing to the barline and resuming on the next system](changelog/media/lyric-extender-break-after.png)

- **Lyric verses keep their own rows.** Every syllable, hyphen, and melisma extender stays on its verse's row across a system even when an earlier verse has no syllable under a note, and named verses stay in score first-appearance order without leaving blank rows on systems where a verse is absent.

  ![Before: verse 2 jumps up onto verse 1's row where verse 1 is silent and drops verse 1's extender](changelog/media/lyric-verse-rows-before.png)

  ![After: verse 2 stays on its own row throughout the system and verse 1's extender spans the gap](changelog/media/lyric-verse-rows-after.png)

- **Measure-repeat, beat-repeat, and slash bars now sound in playback.** `readTimeline()` includes the written notes inside `<measure-repeat>`, `<beat-repeat>`, and `<slash>` measures instead of playing silence, while keeping multi-measure rests silent and leaving engraving unchanged.

- **Multi-staff, dense-chord, and 64th-note measures size without barline overflow or trailing gaps.** Multi-staff columns now account for their combined cross-staff minimum width so displaced seconds and simultaneous accidentals stay inside the closing barline, stacked chord accidentals reserve room for the beats that follow them, and crowded 64th-note bars fill cleanly to the closing barline instead of collapsing early.

  ![Before: multi-staff chord crossing the closing barline](changelog/media/measure-width-overflow-sq33-before.png)

  ![After: multi-staff chords contained inside the closing barline](changelog/media/measure-width-overflow-sq33-after.png)

  ![Before: stacked-accidental chord jamming following beats](changelog/media/measure-width-overflow-ac0-before.png)

  ![After: stacked-accidental chord leaving room for following beats](changelog/media/measure-width-overflow-ac0-after.png)

  ![Before: 64th-note bar stopping short of the closing barline](changelog/media/measure-width-overflow-t64b-before.png)

  ![After: 64th-note bar filling cleanly to the closing barline](changelog/media/measure-width-overflow-t64b-after.png)

- **Preserve line breaks in multiline identification creator headers.** `<identification><creator>` entries with embedded newlines now render on separate lines in score headers, matching `<rights>` and `<credit-words>`.

  ![Before: multiline lyricist and composer collapsed onto single lines](changelog/media/multiline-catalog-creator-before.png)

  ![After: multiline lyricist and composer rendered on separate lines](changelog/media/multiline-catalog-creator-after.png)

- **MuseScore transparent colors render accurately.** Eight-digit `#RRGGBBAA` colors in MusicXML files exported by MuseScore are now read with alpha last, while all other scores keep the standard `#AARRGGBB` order.

  ![Before: half-transparent red #FF000080 from MuseScore drawing as solid navy](changelog/media/musescore-alpha-colors-before.png)

  ![After: half-transparent red #FF000080 from MuseScore drawing as translucent red](changelog/media/musescore-alpha-colors-after.png)

- **Hidden notes stay silent during playback.** Notes marked `print-object="no"` keep their cursor beat slot and position for timing and lyrics, without sounding in `readTimeline()` or appearing in active or highlighted cursor notes.

- **Scores without a time signature stay unmarked.** When a score omits `<time>`, vexml draws no time signature and reserves no opening time-signature width instead of printing `4/4`. Later `<time>` declarations (including `4/4` and system-end cautionary signatures) still print, and beaming, rests, and playback keep their `4/4` fallback.

  ![Before: an invented 4/4 printed on a score with no time element](changelog/media/no-invented-time-signature-before.png)

  ![After: no time signature printed when the score omits time](changelog/media/no-invented-time-signature-after.png)

- **Notation glissandos omit inner text labels.** Glissando and slide lines on standard-notation staves no longer print inner text labels like `gliss.`, keeping lines clean across barlines and key or time signature changes.

  ![Before: gliss. label colliding with barline and key signature](changelog/media/omit-notation-gliss-labels-before.png)

  ![After: glissando lines rendered cleanly without inner text labels](changelog/media/omit-notation-gliss-labels-after.png)

- **Whole and full-measure rests hang from the line on one-line staves.** Both `<rest measure="yes"/>` and explicit whole rests now hang beneath the single staff line instead of floating above it, while half rests continue to sit on top of the line.

  ![Before: whole and full-measure rests floated above the single staff line](changelog/media/one-line-whole-rest-before.png)

  ![After: whole and full-measure rests hang directly beneath the single staff line](changelog/media/one-line-whole-rest-after.png)

- **Unpaired ties and lower-voice fermatas print correctly.** A tie that starts or stops with no partner, as at a second ending, draws as a short open tie, and a fermata on a lower-voice rest turns upside down below the rest.

  ![Before: the rest's fermata collides with the upper voice, and the tie into measure 2 is missing](changelog/media/open-ties-rest-fermatas-before.png)

  ![After: the fermata sits inverted under the rest, and a short tie leads into measure 2](changelog/media/open-ties-rest-fermatas-after.png)

- **Octave lines clear dynamics, hairpins, and direction words.** Below-stave octave lines (`8vb`/`15mb`) now drop clear of co-located dynamics, mid-span dynamics, hairpins, and direction words, and above-stave octave lines (`8va`/`15ma`) clear above-stave hairpins, while plain octave lines with no co-located directions keep their default distance.

  ![Before: 8vb collides with mp, f, crescendo hairpin, and dolce](changelog/media/ottava-below-clears-directions-before.png)

  ![After: 8vb drops cleanly below mp, f, crescendo hairpin, and dolce](changelog/media/ottava-below-clears-directions-after.png)

- **Ottava labels clear ledger-line notes.** An `8va` bracket now lifts cleanly above high noteheads and ledger lines (and `8vb` drops clear below low ones) on single notes, multi-note spans, and continued segments after a system break, while leaving brackets over in-staff notes at their natural height.

  ![Before: 8va prints on top of the high C6 noteheads](changelog/media/ottava-high-notes-before.png)

  ![After: 8va lifts clear of the high C6 noteheads while G5 stays put](changelog/media/ottava-high-notes-after.png)

- **Octave lines pair by musical time.** An 8va or 8vb bracket now draws and shifts its notes to written pitch even when a `<backup>` places the `stop` ahead of the start in document order.

  ![Before: the 8va bracket in measure 1 is missing and the notes print at sounding pitch.](changelog/media/ottava-stop-first-before.png)

  ![After: the 8va bracket draws in measure 1 and shifts its notes to written pitch.](changelog/media/ottava-stop-first-after.png)

- **Paired slurs draw on both sides.** When two slurs join the same notes or chords with opposite placements, both bows now draw instead of dropping the second.

  ![Before: only the lower slur draws on the chord pair](changelog/media/paired-slurs-both-sides-before.png)

  ![After: both the lower and upper slurs draw on the chord pair](changelog/media/paired-slurs-both-sides-after.png)

- **Pedal marks draw under the staff they name.** Pedal start, change, and stop directions written in the right-hand stream with `<staff>2</staff>` now anchor to the bass staff at the same beats instead of drawing between the staves.

  ![Before: bars 2 and 3 pedal lines drawn under the treble staff](changelog/media/pedal-named-staff-before.png)

  ![After: all three bars' pedal lines drawn below the bass staff](changelog/media/pedal-named-staff-after.png)

- **Pickup measures size proportionally to their notes.** Explicit `<measure implicit="yes">` bars and incomplete opening measures (shorter than the time signature, excluding empty bars and whole-measure rests) now size their note area to their beats with a one-beat (`noteSpacing`) minimum floor instead of stretching to a full bar width.

  ![Before: 1-beat pickup bar in 4/4 wider than full 4-beat bars](changelog/media/pickup-measure-width-before.png)

  ![After: 1-beat pickup bar sized proportionally to its single beat](changelog/media/pickup-measure-width-after.png)

- **Progressive rendering keeps single barlines on mid-score systems.** Under `progressive: true`, mid-score systems now draw ordinary single barlines and keep system-break courtesy signatures and repeats intact, reserving the final double barline and last-system state for the true end of the score.

  ![Before: progressive rendering drawing thick final double barlines at the end of mid-score systems 2, 3, and 4](changelog/media/progressive-midscore-final-barline-before.png)

  ![After: progressive rendering drawing ordinary single barlines on mid-score systems and the final double barline only at the end of the score](changelog/media/progressive-midscore-final-barline-after.png)

- **Signature changes clear back-to-back repeats.** When a measure after a backward repeat opens with a forward repeat and a clef, key, or time change, the repeat splits so the change prints between the backward and forward repeats instead of over the right half of a joined sign.

  ![Before: clef, key, and time changes printing over the right half of a joined repeat](changelog/media/repeat-both-signature-change-before.png)

  ![After: the repeat split around each clef, key, and time change](changelog/media/repeat-both-signature-change-after.png)

- **Mid-bar clefs in a second or later voice print before the note they govern.** Multi-voice staves now assign each mid-measure clef change to the voice with the earliest note at or after its beat instead of always attaching it to voice 1, so clefs no longer pile up at a later beat or at the barline.

  ![Before: bass and treble clefs pile up at the barline in bar 1 and collide at beat 3 in bar 2](changelog/media/second-voice-clef-before.png)

  ![After: each mid-bar clef prints once right before the note it governs](changelog/media/second-voice-clef-after.png)

- **Single-note trill wavy lines draw to note end.** A trill `<wavy-line>` that starts and stops on the same note now draws its wavy extension line from `tr` to before the next note or rest in the bar, or to the barline when it ends the measure.

  ![Before: whole note E5 with trill mark and no wavy extension line](changelog/media/single-note-trill-wavy-line-before.png)

  ![After: whole note E5 with wavy extension line running from tr to the barline](changelog/media/single-note-trill-wavy-line-after.png)

- **Glissandos and slides cross system breaks.** A glissando or slide whose two notes fall on different systems now splits into an outgoing half at the end of the first system and an incoming half at the start of the next, on both notation and TAB staves, keeping the slide's slope direction.

  ![Before: notation glissando and slide missing across system breaks](changelog/media/slides-system-break-before.png)

  ![After: notation glissando and slide split cleanly across system breaks](changelog/media/slides-system-break-after.png)

  ![Before: TAB slide drawn backwards across the first system](changelog/media/tab-slides-system-break-before.png)

  ![After: TAB slide split cleanly across the system break](changelog/media/tab-slides-system-break-after.png)

- **Slurs clear inner tuplets, fingerings and noteheads.** Longer slurs now arch outside number-only tuplet numerals, clear fingerings pinned under multi-measure slurs, and clear peaked interior noteheads even in narrow measures.

  ![Before: slurs cut through unbracketed triplet numerals in bars 1 and 3.](changelog/media/slur-inner-clearance-before.png)

  ![After: slurs arch cleanly over the triplet numerals while leaving opposite-side tuplets unchanged.](changelog/media/slur-inner-clearance-after.png)

- **Octave lines and chord symbols clear slurs.** `8va` brackets now lift clear above slurs under them (`8vb` drops clear below), and chord symbols lift clear of slur ends, cross-measure slurs, and slurs resuming after a system break, while marks with no slur nearby stay at their natural height.

  ![Before: slur arch runs along the dashed 8va line](changelog/media/slur-outer-clearance-before.png)

  ![After: 8va label and dashed line lift cleanly above the slur arch](changelog/media/slur-outer-clearance-after.png)

- **Chord-note fingerings stack vertically.** Multiple plain `<fingering>` elements attached to one note of a chord now stack outward from the stave instead of printing in a single horizontal row, while single-note fingerings and inline substitutions or alternates stay on one line.

  ![Before: multiple fingerings on a chord note printed horizontally](changelog/media/stack-chord-note-fingerings-before.png)

  ![After: multiple fingerings on a chord note stacked vertically outward](changelog/media/stack-chord-note-fingerings-after.png)

- **Small staves shrink every mark.** On a staff with `<staff-size>`, grace notes, dots, parentheses, articulations, ornaments, tremolos, mid-bar clefs, beams, stems and TAB frets now draw at the staff's size instead of full size. Opening grace notes on those staves also stay clear of the time signature.

  ![Before: full-size marks and frets crowding a 60 percent staff, with the opening grace note on top of the time signature](changelog/media/staff-size-modifiers-before.png)

  ![After: the same marks and frets drawn at 60 percent, with the grace note clear of the time signature](changelog/media/staff-size-modifiers-after.png)

- **Steep same-staff slurs keep full weight.** Every slur now lays its stroke weight perpendicular to the line between its endpoints rather than vertically, so steep single-staff leaps no longer thin to a hairline.

  ![Before: steep same-staff slurs from A3 to C6 and back thin to a hairline on their steep half.](changelog/media/steep-slur-weight-before.png)

  ![After: both steep slurs hold their full engraving weight from end to end.](changelog/media/steep-slur-weight-after.png)

- **Stemless notes stay stemless.** Notes marked `<stem>none</stem>` no longer pick up stems, flags or beams when they sit in a beamed group, on grace notes, or on a TAB staff with `tabStemPlacement` set. A beam that meets a stemless note splits around it.

  ![Before: stemless notes drawn with stems and beams on both staves](changelog/media/stem-none-before.png)

  ![After: the same notes drawn as bare noteheads and fret numbers](changelog/media/stem-none-after.png)

- **Slurs on stemless notes anchor to noteheads.** Slurs spanning `<stem>none</stem>` notes and other stemless noteheads now anchor to the notehead instead of floating at a phantom stem tip.

  ![Before: an above-staff slur on stemless notes floats several staff spaces above the noteheads at a phantom stem tip.](changelog/media/stemless-slur-anchor-before.png)

  ![After: the above-staff slur anchors cleanly to the stemless noteheads while below-staff slurs stay put.](changelog/media/stemless-slur-anchor-after.png)

- **Keep trills, vibrato lines, and pre-bends clear of circled string numbers.** On notation staves, ornaments (`tr`), wavy lines, and pre-bend arrows now clear circled string numbers (both single notes and chord stacks, above and below the stave) while keeping the recorded stacking order (articulation, harmonic circle, fingering, string number, ornament, fermata, bowing) and leaving notes without string numbers unchanged.

  ![Before: trill sign, wavy line, and pre-bend arrow collide with circled string numbers](changelog/media/string-number-clearance-before.png)

  ![After: trill sign, wavy line, and pre-bend arrow clear circled string numbers](changelog/media/string-number-clearance-after.png)

- **Draw every bend on TAB and notation.** TAB staves now draw bends on any member of a chord (staggering simultaneous bends so their curves stay clear), bends and releases on tied-into notes across barlines and system breaks while keeping the held fret hidden, and every stage of multi-stage bends (progressive bends, bend-release-bend, and pre-bend-release) on both TAB and standard notation.

  ![Before: chord bends on non-lead notes vanish and simultaneous chord bends drop the second bend](changelog/media/tab-every-bend-chord-before.png)

  ![After: every bent chord note draws its own nested bend curve and label](changelog/media/tab-every-bend-chord-after.png)

  ![Before: releases and bends on tied-into TAB notes vanish](changelog/media/tab-every-bend-tied-before.png)

  ![After: tied-into bends and releases draw from their held string with the fret hidden](changelog/media/tab-every-bend-tied-after.png)

  ![Before: multi-stage bends drop later stages including progressive rises, re-bends, and pre-bend releases](changelog/media/tab-every-bend-multi-before.png)

  ![After: every stage of progressive, bend-release-bend, and pre-bend-release chains draws left to right](changelog/media/tab-every-bend-multi-after.png)

- **One- and two-line TAB staves draw barlines and a readable clef.** One-line TAB now draws its opening, measure, repeat, and final barlines at the same height as one-line percussion, and two-line TAB keeps its `TAB` clef large enough to read instead of shrinking it into a single space.

  ![Before: one-line TAB missing barlines and two-line TAB with an unreadable clef](changelog/media/tab-few-lines-before.png)

  ![After: one-line TAB with full barlines and two-line TAB with a readable clef](changelog/media/tab-few-lines-after.png)

- **Tab-only scores keep their chords.** Hiding the notation with `showNotation: false` no longer drops the chord symbols and fret diagrams written on it. They now print above the TAB stave at the same beats.

  ![Before: a tab-only guitar part with no chords](changelog/media/tab-only-chords-before.png)

  ![After: chord symbols and fret diagrams above the TAB stave](changelog/media/tab-only-chords-after.png)

- **Dashed and bracketed direction lines draw on TAB-only staves.** Spans like `P.M.` and `let ring` now resolve against TAB notes (including tied notes and system breaks), clear bends, stems, and annotations above or below the stave, and still draw a single line when notation and TAB appear together.

  ![Before: P.M. prints on a TAB-only stave with no dashed line](changelog/media/tab-only-dashed-lines-before.png)

  ![After: the dashed line continues P.M. across the frets it covers](changelog/media/tab-only-dashed-lines-after.png)

- **Draw trailing and ghost-hosted TAB grace notes.** Grace notes at the end of a TAB measure, or before a rest or tied-into held note on TAB, now print their fret numbers, keep hammer-on and pull-off arcs ending on them, and align under paired notation graces.

  ![Before: TAB drops the trailing grace at the end of measure 1](changelog/media/tab-trailing-grace-before.png)

  ![After: TAB draws the trailing grace at the end of measure 1 while leaving leading graces unchanged](changelog/media/tab-trailing-grace-after.png)

  ![Before: paired notation and TAB drops the trailing grace, hammer-on arc, and graces before a tied note or rest on TAB](changelog/media/tab-trailing-grace-paired-before.png)

  ![After: paired TAB draws the trailing grace with its hammer-on arc and graces before a tied note or rest aligned under notation](changelog/media/tab-trailing-grace-paired-after.png)

- **Run TAB vibrato lines to their stop note.** Vibrato `<wavy-line>` spans on tablature now run from their start note to their stop note across multiple notes, barlines, tied-into held notes, and system breaks, and read wavy lines from every member of a chord while keeping single-note TAB vibratos unchanged.

  ![Before: multi-note TAB vibratos stop after the first note, upper chord vibratos vanish, and tied vibratos stop at the barline](changelog/media/tab-vibrato-span-before.png)

  ![After: multi-note, upper-chord, and tied cross-barline TAB vibratos span cleanly to their stop note](changelog/media/tab-vibrato-span-after.png)

  ![Before: TAB vibratos crossing a system break drop their continuation on the next system](changelog/media/tab-vibrato-break-before.png)

  ![After: TAB vibratos continue across the system break to their stop note](changelog/media/tab-vibrato-break-after.png)

- **Metronome marks clear chord diagrams and low words clear fermatas.** Metronome marks (and paired leading tempo words) now stack cleanly above chord diagrams on the same beat regardless of document order or staff type, and words below the staff drop clear of inverted lower-voice fermatas.

  ![Before: metronome marks printing across chord diagrams](changelog/media/tempo-over-diagram-before.png)

  ![After: metronome marks and tempo words stacked cleanly above chord diagrams](changelog/media/tempo-over-diagram-after.png)

  ![Before: below-staff words overprinting an inverted fermata](changelog/media/words-under-fermata-before.png)

  ![After: below-staff words dropped clear of the inverted fermata](changelog/media/words-under-fermata-after.png)

- **Tempo words join their metronome mark.** Tempo words and a metronome mark on the same beat now print on one line even when the file stores them separately, and words after the mark follow it.

  ![Before: Allegro stacked away from its metronome mark, and cresc. with no dashes](changelog/media/tempo-words-and-dashes-before.png)

  ![After: Allegro and its metronome mark on one line, and cresc. dashes under the whole note](changelog/media/tempo-words-and-dashes-after.png)

- **Ties clear mid-measure clefs and keys.** A tie across a clef or key change bows past it, or curves to the other side, instead of running through it.

  ![Before: ties running through clefs, sharps and flats](changelog/media/ties-clear-signatures-before.png)

  ![After: the same ties bowing clear of them](changelog/media/ties-clear-signatures-after.png)

- **Trailing directions sit at bar end.** Dynamics, metronome marks, segnos and codas written after a bar's last note now print at the end of that bar instead of jumping back to the opening note or barline, with `To Coda` kept clear of its closing coda sign.

  ![Before: trailing dynamic, metronome, coda and segno jump to the start of their bars](changelog/media/trailing-directions-before.png)

  ![After: trailing dynamic, metronome, To Coda with coda sign, and segno placed at the end of their bars](changelog/media/trailing-directions-after.png)

- **Transposing instruments emit sounding pitch.** `Note.getPitch()` and `readTimeline()` now apply `<transpose>` diatonic, chromatic, and octave changes so playback sounds at concert pitch while engraving stays written.

- **Tuplet numbers clear fingerings and string numbers.** Tuplet numerals and brackets now step outward past same-side fingerings, right-hand pluck letters, and circled string numbers (as well as TAB text annotations) across single-voice, two-voice, chord, and nested tuplet writing.

  ![Before: tuplet numbers and brackets overprinting below-stave fingerings and string numbers](changelog/media/tuplet-number-fingerings-before.png)

  ![After: tuplet numbers and brackets standing clear of fingerings and string numbers](changelog/media/tuplet-number-fingerings-after.png)

- **Tuplet notes align across staves.** Notes in and after a tuplet now take their timing strictly from `<time-modification>` while `<tuplet-actual>` and `<tuplet-normal>` control only the printed label, fixing alignment for TAB tuplet rests, display-ratio tuplets, unbracketed partial-bar `<time-modification>` groups, and nested tuplets.

  ![Before: quintuplets with non-matching tuplet-normal note values squeeze beat 1 and pull following beats out of alignment with the bass](changelog/media/tuplet-timing-before.png)

  ![After: quintuplets time from time-modification so every following beat aligns with the bass](changelog/media/tuplet-timing-after.png)

- **Two-voice fingerings stay apart.** On two-voice staves, upper-voice unplaced fingerings now sit above the staff (including on bass grand staves), lower-voice unplaced fingerings sit below, and explicit `placement` fingerings stack outward past the other voice's notes, stems, and fingerings.

  ![Before: two-voice bass fingerings overprinting below the staff](changelog/media/two-voice-fingerings-bass-before.png)

  ![After: upper-voice bass fingerings above and lower-voice fingerings below](changelog/media/two-voice-fingerings-bass-after.png)

  ![Before: explicit below fingerings landing on lower-voice noteheads and stems](changelog/media/two-voice-fingerings-below-before.png)

  ![After: explicit below fingerings stacked outward past the lower voice](changelog/media/two-voice-fingerings-below-after.png)

- **Two-voice rests stay visible and on their staff.** Simultaneous rests with matching base durations and different dot counts both print, merged rests keep a single upright fermata without blank space above the system, rests beside cross-staff voices stay on their own staff, and an all-hidden second voice no longer shifts visible rests or below-staff words.

  ![Before: dotted half and dotted quarter rests dropped the second voice's rest](changelog/media/two-voice-rests-before.png)

  ![After: both unequal-dot rests print stacked cleanly while equal rests still merge](changelog/media/two-voice-rests-after.png)

- **Multi-voice heads, dots, and stems clear each other.** Two- and three-voice passages now keep explicit stem directions over whole notes, separate crossed or touching dotted chords with clear dot columns, and offset three-voice whole notes so heads never overprint.

  ![Before: crossed dotted chords overprinting heads and dots](changelog/media/voice-head-collisions-before.png)

  ![After: crossed dotted chords separated with clear dot columns](changelog/media/voice-head-collisions-after.png)

- **Continuous volta brackets across signature changes.** Multi-measure volta brackets stay unbroken across mid-ending key and time signature changes instead of leaving a gap over the new signature.

  ![Before: volta bracket breaks with a gap over a mid-ending 3-sharp key signature](changelog/media/volta-bracket-across-signatures-before.png)

  ![After: volta bracket runs continuously across the mid-ending 3-sharp key signature](changelog/media/volta-bracket-across-signatures-after.png)

- **Volta endings without a backward repeat do not loop.** Open or lone endings with no backward repeat play straight through without jumping back, and a backward repeat placed after an ending stop before the next ending stays grouped in the same volta instead of looping repeatedly.

- **Start pedals, hairpins, dynamics, and dashed lines at beat 1 of a whole-bar rest.** Marks attached to a centered whole-bar rest now anchor at beat 1 instead of the center of the bar, and continuing pedals resume at the start of the new system while keeping the whole-bar rest centered.

  ![Before: hairpin, dynamic, and dashed line starting at the centered whole-bar rest](changelog/media/whole-rest-span-start-before.png)

  ![After: hairpin, dynamic, and dashed line starting at beat 1 while the whole-bar rest stays centered](changelog/media/whole-rest-span-start-after.png)

- **Separate-direction words sit beside their dynamic.** Expression words written in a separate `<direction>` on the same beat, staff, and side as a dynamic now lay out inline on one baseline in document order, with bare `sub.`/`subito` placed to the right of its dynamic.

  ![Before: separate-direction sub., sempre, and espr. stacking on a second line outside their dynamics](changelog/media/words-beside-dynamic-before.png)

  ![After: p sub., p sempre, and f espr. aligned on one baseline beside their dynamics](changelog/media/words-beside-dynamic-after.png)

- **Words clear wrapped and cross-measure slurs.** Above-stave directions lift cleanly above wrapped slurs on the opening system and keep their clearance over cross-measure slurs on the receiving system without self-nesting drift across redraws.

  ![Before: wrapped slur crowds crescendo on the opening system](changelog/media/wrapped-slur-words-clearance-before.png)

  ![After: crescendo and receiving-system words sit cleanly clear of both slurs](changelog/media/wrapped-slur-words-clearance-after.png)

- **Metronome marks print written tempo text.** Non-numeric `<per-minute>` text such as `c. 108`, `ca. 96`, and `108-112` now renders as written across plain, parenthesised, and arrow forms, while playback uses `<sound tempo>` when present or the first number in the text instead of falling back to 120.

  ![Before: c. 108, ca. 96, and 108-112 all printed as 120](changelog/media/written-tempo-text-before.png)

  ![After: c. 108, ca. 96, 108-112, and 72 print as written](changelog/media/written-tempo-text-after.png)

## 2.10.1 (2026-12-28)

### Fixed

- **Overlays stay aligned under CSS transforms.** Content layers, viewport layers, markers, and scroll offsets now convert client-pixel measurements into local CSS pixels when an ancestor applies a CSS scale transform.

## 2.10.0 (2026-12-25)

### Added

- **Print bold-italic "H" and "P" labels on tablature hammer-ons and pull-offs.** Set `showTabHammerPullText: true` to display bold-italic *H* and *P* labels above TAB staves for explicit `<hammer-on>` and `<pull-off>` markings while keeping plain `<slur>` arcs unlabeled. Mixed chords and overlapping voices stack vertically in string order, and chord symbols and words lift clear across barlines and system breaks.

  ![Before: explicit hammer-ons and pull-offs drawn as plain arcs without H or P labels](changelog/media/tab-hammer-pull-labels-before.png)

  ![After: bold-italic H and P labels printed above the TAB staff with mixed chords stacked and annotations lifted clear](changelog/media/tab-hammer-pull-labels-after.png)

### Fixed

- **Inter-staff dynamics stay clear of cross-staff beams.** Dynamics, words, and harmonies between grand staves now check between-staves cross-staff beams locally along their drawn bars instead of jumping past open inter-staff space into the neighboring stave.

  ![Before: forte pushed past the cross-staff beam into the bass stave](changelog/media/cross-beam-clearance-before.png)

  ![After: forte sitting in the open inter-staff gap above the cross-staff beam](changelog/media/cross-beam-clearance-after.png)

## 2.9.3 (2026-12-19)

### Fixed

- **TAB arcs follow individual chord tones.** Hammer-ons and pull-offs now appear on the marked string even when another note comes first in the chord.

  ![Before: Both changes on the top string lack arcs.](changelog/media/tab-chord-legato-before.png)

  ![After: Arcs connect frets 5 to 7 and 7 to 5 on the top string.](changelog/media/tab-chord-legato-after.png)

## 2.9.2 (2026-12-19)

### Fixed

- **Multi-voice articulations clear shared beats and brackets.** Identical same-side articulations on a shared beat now deduplicate onto the outermost note, distinct same-side marks stack with clearance, and tuplet brackets stay clear of cross-voice articulations and sibling brackets.

  ![Before: beat-1 accents overlapping above the staff and splitting across tuplet brackets below](changelog/media/multivoice-accent-clearance-before.png)

  ![After: a single accent above and below beat 1 with every tuplet bracket clear](changelog/media/multivoice-accent-clearance-after.png)

## 2.9.1 (2026-12-17)

Maintenance release.

## 2.9.0 (2026-12-17)

### Added

- **Rhythm beams on TAB staves.** When `tabStemPlacement` is `'below'` or `'above'`, MusicXML `<beam>` groups on TAB staves now render as flat horizontal rhythm beams (including multi-level beams, partial-beam hooks, secondary beam breaks, and beam colors) with flags suppressed on beamed notes while unbeamed notes keep their flags.

  ![Before: beamed TAB notes rendered with separate eighth and sixteenth flags](changelog/media/tab-stem-beams-before.png)

  ![After: beamed TAB notes grouped under flat horizontal rhythm beams](changelog/media/tab-stem-beams-after.png)

## 2.8.0 (2026-12-15)

Maintenance release.

## 2.7.0 (2026-12-15)

### Added

- **Host-spelled drag labels.** `EditingController` accepts `verticalDragLabel`, a function that receives the snapped drag and returns the text for the floating label, so a host can spell pitches in the bar's key or note a transposition. Returning `null` keeps the default label.

### Fixed

- **Bar-closing words clear the barline.** Text written at the end of a bar between two staves, such as "D.S. al Coda" under the treble of a grand staff, now ends just before the closing barline instead of running into a double, final or repeat barline. Above or below the system it still ends on the barline.

  ![Before: The closing double barline runs through the last letters of "D.S. al Coda" on a grand staff.](changelog/media/closing-words-barline-before.png)

  ![After: "D.S. al Coda" ends a little before the double barline.](changelog/media/closing-words-barline-after.png)

- **Imported notes stay inside their measures.** When MusicXML note positions would push a note past the closing barline in follow mode, vexml spaces that measure automatically across all staves. Strict mode still uses the supplied positions.

  ![Before: Piano notes extend past the closing barline in Schubert’s Gute Nacht.](changelog/media/imported-note-overflow-before.png)

  ![After: The piano notes fit within their measures on both systems.](changelog/media/imported-note-overflow-after.png)

  Excerpt engraved from the [Schubert Winterreise Dataset](https://doi.org/10.5281/zenodo.5139893) by Weiss et al. (2021), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

- **Cross-staff piano phrases stay distinct.** With outer beams, the melody slur clears the crossing arpeggio. When stems block the gap between staves, the hairpin moves outside the pair and keeps its original beats.

  ![Before: the slurs cross and the crescendo runs through stems](changelog/media/outer-beam-phrases-before.png)

  ![After: separate slurs and a crescendo above the pedal](changelog/media/outer-beam-phrases-after.png)

- **Short hairpins between dynamics stay readable.** When a crescendo or diminuendo runs between dynamics on neighbouring notes, or within one note, vexml opens room after the note so the wedge keeps about three staff spaces between the markings. Bars that already have room keep their spacing.

  ![Before: mp and p sit side by side with a sliver of wedge between them.](changelog/media/short-hairpin-room-before.png)

  ![After: a readable diminuendo runs between mp and p.](changelog/media/short-hairpin-room-after.png)

## 2.6.0 (2026-12-15)

### Added

- **Configurable outer cross-staff beaming mode.** Pass `crossStaffBeaming: 'outer'` in `Config` to draw cross-staff beamed groups with unified horizontal outer beams above the upper staff or below the lower staff instead of the default `'between'` kneebeam style, while preserving multi-voice separation and honoring explicit unified written stems.

  ![Before: default between-staves cross-staff kneebeams](changelog/media/cross-staff-beaming-between.png)

  ![After: outer cross-staff beaming with crossStaffBeaming set to outer](changelog/media/cross-staff-beaming-outer.png)

### Fixed

- **Cross-staff slurs, hairpins, dynamics, and pedals keep clear.** Compressed cross-staff slurs no longer swing into circular loops, inter-stave hairpins and dynamics clear adjacent-staff noteheads and TAB `P.M.` labels, and narrow-bar `Ped.` and `*` signs keep horizontal separation and full ledger-line clearance.

  ![Before: compressed cross-staff slur loop and overlapping narrow-bar Ped. and * signs](changelog/media/cross-staff-slur-pedal-before.png)

  ![After: compact cross-staff slur and separated Ped. and * signs clear of low D2](changelog/media/cross-staff-slur-pedal-after.png)

  ![Before: below-staff dynamic colliding with TAB P.M. label](changelog/media/tab-dynamic-pm-before.png)

  ![After: below-staff dynamic cleanly separated from TAB P.M. label](changelog/media/tab-dynamic-pm-after.png)

- **Vertical navigation follows visual staff order and boundaries.** `EditingSession.getVoices()` now orders grand-staff voices top-to-bottom by part, home staff, and numeric voice ID, and `EditingNavigator` anchors vertical moves to the current measure while clamping at part and system boundaries by default (with opt-in `boundary: 'score'` for cross-part and cross-system traversal).

## 2.5.0 (2026-12-13)

### Added

- **Live scores can render positioned musical gaps without mutating the document.** `renderLive` now accepts positioned `gaps` (`beforeBarIndex` / `beforeMeasureIndex`) via a read-only virtual score view, keeping `MDocument`, `MHistory`, and `EditingSession` untouched while laying out gap cards and playback timing inline.

### Fixed

- **Sticky signatures align vertically with scrolling staves.** Panoramic sticky clef and key folds now apply the engraving's snapped crop-origin residual and unstretched vertical pixel scale so pinned staff lines meet the scrolling staff lines pixel-for-pixel.

  ![Before: pinned clef staff lines sitting slightly lower than the scrolling staff lines at the seam](changelog/media/sticky-fold-align-before.png)

  ![After: pinned clef staff lines aligned pixel-for-pixel with the scrolling staff lines](changelog/media/sticky-fold-align-after.png)

## 2.4.0 (2026-12-11)

### Added

- **Synchronous view flush on Score.** Call `score.flush()` after a programmatic scroll to paint newly visible tiles, update the sticky fold, and reposition viewport layers immediately without waiting for `requestAnimationFrame`.

- **Laissez-vibrer ties render on TAB staves.** Open `<tied type="let-ring"/>` marks now draw beside each ringing fret on tablature staves, curving outward on chords to mirror standard notation.

  ![Before: no let-ring ties on the TAB staff](changelog/media/tab-let-ring-before.png)

  ![After: open let-ring ties beside each ringing TAB fret](changelog/media/tab-let-ring-after.png)

### Changed

- **Polished non-musical gap measures with configurable crosshatch overlays, haloed typography, presets, and gap cursor modes.** Mid-score gap measures now preserve the musical system's continuous staves and crisp barlines with a configurable 45° diagonal or crosshatch overlay (`gapStyle.hatch`: `pattern: 'diagonal' | 'reverse' | 'cross'`, `spacing`, `lineWidth`, `color`, `opacity`, or `false`) over softened staff lines (`gapStyle.staffOpacity`), matching solid-hairline-border hatched edge blocks before bar 1 or after the final barline, true-pixel borderless haloed sans typography that wraps and ellipsizes cleanly, and automatic `m:ss` duration labels (customizable via `sublabel`, `gapStyle.showDuration`, and per-gap overrides). Score-wide `config.gapStyle` lets apps choose between `'hatch'` (default), `'veil'`, `'card'`, `'pill'`, and `'legacy'` classic visuals. During playback, `Playhead` defaults to keeping the full per-system-height vertical caret paired with a configurable soft sweep wash clipped inside the gap card (`gapMode: 'caret-wash'`, `gapWash: true`, toggleable live via `setGapWash()`), and also supports `'caret'`, `'fill'`, `'rail'`, and `'highlight'` modes (switchable live via `setGapMode()`), while `CursorChangeEvent.gap` exposes gap geometry and progress for custom cursor views.

  ![Before: sharp rectangular edge slabs and oversized labels](changelog/media/gap-cards-before.png)

  ![After: crosshatched gap measures preserving continuous staves with borderless haloed typography and progress wash](changelog/media/gap-cards-after.png)

  ![Playback transitioning cleanly from vertical caret on music to progress wash and bottom rail inside gaps](changelog/media/gap-playback-rail.gif)

  ![Configurable gap appearance presets: hatch, veil, card, pill, and legacy](changelog/media/gap-presets.png)

### Fixed

- **Wavy lines clear the next system, and ornament accidentals stack with brackets.** Below-staff wavy lines and above-staff ornaments now reserve full cross-system headroom, and repeated or bracketed `<accidental-mark>` elements stay on their declared side with editorial brackets or parentheses.

  ![Before: below-staff wavy line colliding with the next system's sharp and unbracketed double-sharp below the turn](changelog/media/w3c-32a-notations-before.png)

  ![After: clear inter-system spacing and bracketed double-sharp stacked above the sharp on the turn](changelog/media/w3c-32a-notations-after.png)

## 2.3.0 (2026-12-09)

### Added

- **Show tuplets on tablature.** Set `showTabTuplets: true` to draw tuplet brackets and numbers on TAB. Groups can span fretted notes, held notes and rests.

  ![TAB triplets spanning a fretted note and rests, and a group of three rests](changelog/media/tab-tuplet-brackets.png)

### Fixed

- **Technical text annotations clear beams and TAB lines.** Standard-staff `<other-technical>` annotations now lift clear of upward beams and drop clear of downward beams, and TAB `<other-technical>` labels pin onto a uniform baseline clear of the top TAB line, top-string frets, bends, and vibratos.

  ![Before: Slap and Pop colliding with upward bass beams and stems](changelog/media/technical-annotation-clearance-before.png)

  ![After: Slap and Pop clearing upward bass beams cleanly](changelog/media/technical-annotation-clearance-after.png)

## 2.2.1 (2026-12-09)

### Fixed

- **Subtracted chord degrees print without diagrams.** Single-chord harmonies without a chord diagram now print unspelled `<degree-type>subtract</degree-type>` degrees with `no` (such as `Cno3♭5` and `C7no3`), while harmonies carrying a visible `<frame>` diagram continue to omit them.

  ![Before: subtracted degrees omitted on diagram-free harmonies](changelog/media/chord-degree-subtract-before.png)

  ![After: subtracted degrees printed with no on diagram-free harmonies](changelog/media/chord-degree-subtract-after.png)

## 2.2.0 (2026-12-08)

### Changed

- **Note fills and fitted scores render crisper.** Recolored noteheads, accidentals, rests, and tab frets now paint in a single pass on the base surface instead of stamping a stroked copy over black ink, and fitted scores rasterize tiles at their displayed pixel density. Adds `Score.setSelectionColors` so custom editing views can use the same single-pass selection channel.

  ![Before: recolored tab frets and noteheads stamped over black ink with stroke bloat and dark edge fringing](changelog/media/sharp-note-recolor-before.png)

  ![After: single-pass paint-time recoloring with crisp tab counters and clean edges](changelog/media/sharp-note-recolor-after.png)

### Fixed

- **Drag selection respects external voice focus.** Marquee and musical-range drags now scope to the active voice whenever paint-time voice focus is active on the score, even when `dimInactiveVoices` is disabled.

## 2.1.1 (2026-12-07)

### Changed

- **Explore vexml’s engraving and interaction features.** The illustrated README introduces the engraving guidance from *Behind Bars* and shows rhythmic tab, harmony analysis, voice focus and overlays. The public skill now guides readers through document layout, score inspection and marking selection.

  ![Voice focus keeps one line at full ink](changelog/media/v1.16.0-voice-dimming.png)

## 2.1.0 (2026-12-07)

### Added

- **Multi-staff voice focus for paired staves.** `score.setVoiceFocus()` now accepts a `voices` array of `{ staff?, voiceId }` targets so paired standard notation and TAB staves dim inactive voices together at paint time while existing single-voice callers continue working unchanged.

  ```ts
  score.setVoiceFocus({
    partId: 'P1',
    voices: [
      { staff: 1, voiceId: '2' },
      { staff: 2, voiceId: '6' },
    ],
  });
  ```

- **Musical-range drag selection and grabbed-note state in `EditingController`.** Pass `dragSelection: 'musical-range'` to select contiguous musical passages across system breaks in time order without a geometric marquee rectangle or switching the active voice. When `verticalDrag` is enabled, `EditingPresentation.grabbed` now exposes the held note immediately on `pointerdown` (cleared on release, cancel, or when range selection takes over), with `grab`/`grabbing` cursor feedback on draggable notes.

## 2.0.9 (2026-12-05)

### Fixed

- **Positioned notes clear a widened key signature.** Under `documentLayout: 'follow'`, a measure whose opening key signature is wider than the one its `default-x` positions were measured against (after a transpose, say) now moves its notes right of the signature, so they no longer print through it and grace-note slurs keep their bow. `'strict'` still keeps the document's positions exactly.

  ![Mandoline in five sharps: the grace note's slur bows to the fermata note, clear of the key signature](changelog/media/follow-layout-widened-key.png)

## 2.0.8 (2026-12-05)

### Fixed

- **Opening directives align with the time signature.** Tempo words marked as directives no longer double-count the staff's left margin or anchor on cautionary end-of-bar time signatures, so they stay on one line with following metronome marks even on margined pages or wider key signatures.

  ![Allegretto vivace aligned over the 6/8 time signature on the same line as the metronome mark](changelog/media/directive-time-sig-alignment.png)

- **Sticky signatures keep their size under CSS transforms.** Panoramic scores inside a CSS-scaled ancestor (`transform: scale(...)`) now size the sticky clef and key fold in local layout pixels instead of transformed client pixels, so the pinned clef no longer shrinks or shifts above the staff.

## 2.0.7 (2026-12-04)

### Fixed

- **Cramped kneed beams collapse to one direction.** Same-staff beams whose opposing stems sit too close for a kneed beam now take one stem direction (the group's majority, breaking ties by voice direction and staff position) instead of crushing a stem to zero length, and any remaining tight kneed beam centers between its opposing heads.

  ![Cramped opposite-stem beam collapsed to one direction](changelog/media/collapse-cramped-kneed-beam.png)

- **Above-stave words clear high notes.** Words directions such as `ritard.` get full vertical clearance over high and ledger-line notes and lift clear of cross-measure slurs, matching how dynamics and within-measure slurs are spaced.

  ![Above-stave ritard. lifted clear of C4 ledger-line note and cross-measure slur](changelog/media/above-words-note-clearance.png)

- **Below-stave directions and wrapped slurs stop clashing.** Tempo and words directions stay clear of slurs below after second-pass lyric or mark shifts, and wrapped cross-system slurs nest cleanly outside shorter slurs sharing their starting note.

  ![Measure 36 with "a tempo" clearing the treble slur and nested bass slurs](changelog/media/cross-system-slur-clearance.png)

- **Cross-voice slurs and voice-end hairpins land correctly.** Two placement fixes:

  - Cross-voice slurs with opposing stems now bow above the melody when no other voice sounds over the slur's span, instead of diving through interior chords and ties.
  - Hairpin stops placed at the end of a voice before a `<backup>` now close at the end of the measure rather than anchoring backward to the next voice's earlier beat and colliding with dynamics.

  ![Fixed measure 27 slur and crescendo](changelog/media/cross-voice-slur-and-backup-hairpin.png)

- **Long hairpins clear every measure they cross.** Hairpins spanning several measures on a system get full vertical clearance from notes, beams, articulations, tuplets, and lyrics in each measure, not just the first.

  ![Cross-barline crescendo hairpin clearing M25 right-hand beam](changelog/media/hairpin-row-clearance.png)

- **Overlays stay on the staff after edits.** Content and background layers stay aligned with the engraving after live edits that shrink score height, change width, or shift the crop origin, so selection and cursor overlays no longer float above the staff after deleting bars across systems.

- **Hairpins below lyrics clear slurs beneath.** Inter-staff gaps widen when a system redraw pushes below-stave hairpins or other markings deeper beneath dropped lyrics, keeping them clear of rising slurs on the staff below.

  ![Hairpins and slurs clearing each other across staves](changelog/media/redraw-spill-curve-dynamic-clearance.png)

- **Slurs clear accidentals.** Slurs check the full width of interior and destination accidentals with a wider gap, so slanted arcs no longer graze the tall stems of flats, naturals, or sharps.

  ![Slur clearing an interior flat accidental](changelog/media/slur-accidental-clearance.png)

- **Long slurs continue across middle systems.** A phrase slur spanning three or more systems draws a level, open-ended arc across each intermediate system, on the slur's side and clear of notes, beams, nested slurs, and tuplets.

  ![Continuation slur arching across measures 37 and 38 of a three-system phrase slur](changelog/media/multi-system-slur-segments.png)

- **Wrapped slurs clear beams.** Continuation slurs at a system break anchor at the stem tip when the stem points toward the bow, so they arch above beamed notes instead of cutting through stems and beams.

  ![Wrapped continuation slur clearing the beam](changelog/media/wrapped-slur-stem-tip-anchor.png)

## 2.0.6 (2026-12-03)

Maintenance release.

## 2.0.5 (2026-12-02)

### Added

- **Incremental live editing.** Edits made through `renderLive` now re-engrave only the affected systems, repaint only changed tiles, and keep up to 64 undo steps cached for instant undo and redo.

  <img src="changelog/media/v2.0.5-live-editing.gif" alt="Hovering notes and a dynamic marking with accent ink and halos, selecting across measures, editing pitch live, and undoing">

- **Hover feedback and clickable markings.** Hovering editable notes, tab frets, hairpins, dynamics, and other markings shows a pointer cursor, accent ink, and a shape-aware halo. Hairpins and remaining score markings are now indexed for hover and click-to-edit.

- **Vertical drag snapping and sharper selection.** Note and rest drags snap vertically across staff positions (`VerticalDrag`, `VerticalDragPreview`). Drag-selection selects every touched notehead (staying inside the active voice when inactive voices are dimmed), shades non-contiguous selections per contiguous run, and includes accidentals in both hit-testing and selection highlighting.

- **Tied-bend continuations and playback expression helpers.** Exported tied-bend continuation support and bend math helpers (`requiredBendRange`, `combinePitchCurves`, `samplePitchCurve`, `evalPitchCurve`, `evalVibrato`) alongside expression defaults (`DEFAULT_GATE`, `DEFAULT_VELOCITY`, `isDefaultExpression`, `CursorTransition`).

  ```ts
  import { combinePitchCurves, requiredBendRange, samplePitchCurve } from '@stringsync/vexml/playback';
  ```

### Changed

- **Borderless playground halos.** Updated selection and hover halos on `vexml.dev` to borderless translucent brand-pink accents.

## 2.0.4 (2026-12-02)

### Added

- **Dedicated `@stringsync/vexml/playback` subpath.** Exported `VoiceScheduler`, `parsePitchToMidi`, `semitonesToPitchBend14`, `evalPitchCurve`, `PEDAL_CC`, and shared playback expression types from their own entry point so notation-only bundles stay tree-shaken and playback-only callers pull in no parser, layout, or VexFlow code.

  ```ts
  import { VoiceScheduler, parsePitchToMidi } from '@stringsync/vexml/playback';
  ```

### Fixed

- **Highlight layer alignment.** Aligned the highlight and decoration overlay with rendered sheet music across cached snapshots and sub-pixel layouts.

## 2.0.3 (2026-12-01)

### Changed

- **Expressive SoundFont playback on `vexml.dev`.** Replaced the playground synth with a MIDI SoundFont synthesizer that plays back score dynamics, articulations, pitch bends, vibrato, and sustain, sostenuto, and soft pedals.

### Fixed

- **No duplicate dynamics on paired tab staves.** A tablature staff no longer repeats a dynamic mark that its part's paired notation staff already prints in the same measure.

## 2.0.2 (2026-11-30)

### Changed

- **Package manifest and CSS tree-shaking.** Added npm package metadata (`description`, `keywords`, `homepage`, `bugs`), declared `./css/*.css` in `sideEffects` so bundlers preserve vexml stylesheets, moved `@types/fontkit` to `devDependencies`, and refreshed README links.
- **Playground social previews.** Added Open Graph and social preview metadata for `vexml.dev` and trimmed internal-only development files from the public repository mirror.

## 2.0.1 (2026-11-30)

### Added

- **Score header `<credit-image>` elements.** Render logos, emblems, and other `<credit-image>` assets inside score headers alongside title and composer credits when `showHeader` is enabled.

  <img src="changelog/media/v2.0.1-credit-images.png" width="600" alt="Score header displaying left and right credit-image emblems beside the title and composer">

- **Inline `<image>` directions.** Render MusicXML `<image>` directions from both inline data URIs and images embedded inside compressed `.mxl` archives, placed above or below the staff with collision clearance.

  <img src="changelog/media/v2.0.1-direction-images.png" width="600" alt="Score measures with inline direction images placed above and below the staff">

## 2.0.0 (2026-11-30)

Completed a full sweep of the [W3C MusicXML test suite](https://github.com/w3c-cg/musicxmlTestSuite) across categories 01-99, closing dozens of notation, layout, and MusicXML edge cases across the specification.

### Added

- **Continuous cross-staff stems.** Beamed and unbeamed cross-staff chords now connect with a single continuous stem across staves.

  <img src="changelog/media/v2.0.0-cross-staff-stems.png" width="600" alt="Three-staff piano-style score with continuous stems connecting cross-staff beamed and unbeamed chords">

- **Wavy glissandos and labeled slides.** Glissandos and notation slides now render wavy lines and inline text labels (`gliss.`, `slide`, or custom text), and standalone below-staff wavy lines draw cleanly beneath the staff.

  <img src="changelog/media/v2.0.0-glissando.png" width="600" alt="Measures showing straight and wavy glissando and slide lines with gliss. and slide text labels">

- **Extended durations, clefs, keys, and meters.** Added modern open-headed maxima and long notes (plain, dotted, and double-dotted), F/G/C clefs on custom `<line>` positions (baritone, French violin, soprano, mezzo-soprano, sub-bass), mid-part TAB clef changes, compound interchangeable time signatures (such as `4/4 = 7/8 + 1/8`), and stemmed longa metronome beat units.
- **Harmonies, chord diagrams, and header enclosures.** Render `N.C.` no-chord symbols, double-flat and double-sharp chord alterations, horizontally spread consecutive harmonies, fingering labels beneath chord diagrams, and enclosure shapes around header and footer `<credit-words>`.
- **Lyrics, dynamics, and part-group styling.** Support lyrics placed above the staff, lyrics on rests and non-first chord notes, lyrics in stemless slash measures, per-span color and font styling on lyrics and part/group names (with preserved newlines), symbolless group names, `part-symbol` staff ranges, dynamics inside `<notations>`, compound inline direction types, tall chord parentheses, and rest parentheses.

### Fixed

- **Rhythm, beams, and signatures.** Fixed per-level secondary beam breaks so lower beam levels stay continuous, post-backup beat-0 signatures, repeated common-time symbol changes, before-barline key cancellations, system-end cautionary key width reservation, clef redraws after `none` clefs, inferred accidentals when `<supports element="accidental" value="no"/>` is set, and cautionary accidentals with `parentheses="no"`.
- **Chords, ornaments, and spanners.** Fixed pitch-ordered chord ties regardless of XML note order, partial and numbered cross-staff arpeggios, single-note tremolos on non-first chord notes, two-note tremolos on half and quarter notes, cross-staff grace positioning, simultaneous pitched rests across voices, fractional quarter-tone bend labels, per-element fingering placement, nested staff-group bracket offsetting, and `print-object="no"` suppression for spanners and lyrics.
- **Collision and extender polish.** Lifted above-staff slurs clear of upward eighth flags, lifted trills clear of spanned grace notes, cleared ornament accidental marks from turns/mordents/trills, cleared below-staff spanners from lyrics, extended bare lyric extenders across barlines while stopping before rests and grace notes, anchored offset wedges and post-note octave-shift stops, and kept document-positioned headers inside the cropped canvas.

## 1.16.0 (2026-11-29)

### Added

- **Live undo/redo and paint-time voice dimming.** Added `renderLive` with instant cached undo/redo that preserves scroll, editing, and playback state, plus `score.setVoiceFocus()` to dim non-active voices at paint time with zero re-engraving.

  <img src="changelog/media/v1.16.0-voice-dimming.png" width="600" alt="Three measures of two-voice treble notation with voice 1 in full black ink and voice 2 dimmed">

  ```ts
  const score = await renderLive(document, element);
  score.setVoiceFocus({ voiceId: '1' });
  ```

- **Right-click, double-click, and clickable markings.** Added `contextmenu` and `dblclick` score events, hit-testable `Marking` targets, and shape-aware halos (`HaloShape`).
- **Synth-agnostic playback expressions.** Exposed playback articulations, dynamics, pitch bends, vibrato, and sustain/sostenuto/soft pedal instructions (`NoteExpression`, `PedalEvent`) across `Score`, snapshots, and `readTimeline`, along with exact grace make-time/steal-time, polymeter, implied repeat, and jump timing.
- **Broad MusicXML 4.0 notation coverage.** Rendered all MusicXML notehead shapes (including pinched cluster ovals and circled noteheads), 256th/512th/1024th notes and rests, theoretical key signatures beyond ±7 fifths, quarter-tone accidentals and key alters, figured-bass extenders, lettered tab frets, notation bends, cross-system direction lines, Mensurstrich barlines, diagonal system dividers, barline navigation marks, custom ending labels, non-numeric measure labels, and full text/color/font styling.

### Changed

- **Behind Bars vocal, keyboard, and orchestral rules.** Improved vocal lyric alignment, melisma extenders, hyphen spacing, cross-staff keyboard slurs/beams/glissandos, stacked piano pedals, H-bar multi-measure rests at 10+ bars, ossia staves, and multi-voice offset spacing.

## 1.15.0 (2026-11-28)

### Changed

- **Behind Bars engraving overhaul.** Swept core notation rules against *Behind Bars* across stems, slanted and cross-voice beams, barline stroke weights, duration-dot alignment in unisons and crossed voices, ties and slurs across system breaks and chords, laissez vibrer ties, nested and cross-barline tuplets, grace notes, single- and two-note tremolos, breath/caesura marks, cautionary clefs/keys/time signatures, lyric hyphen centering, and instrument conventions for keyboard, harp, guitar, strings, percussion, and woodwinds.
- **VexFlow 5.11 and clean subclassing.** Upgraded to VexFlow 5.11 and replaced all runtime VexFlow prototype patches with clean subclasses and official VexFlow settings so vexml never leaks changes into host pages.

## 1.14.0 (2026-11-05)

Includes patch releases `1.14.1` to `1.14.8` through `2026-11-23`.

### Added

- **Split Bravura font loading.** Default Bravura now ships split into a ~33 kB common subset (`@stringsync/vexml/fonts/bravura-common.woff2` on `BRAVURA_COMMON_RANGE`) loaded first, with rare glyphs falling back to the full face (`@stringsync/vexml/fonts/bravura.woff2` on `BRAVURA_REST_RANGE`).
- **Headless timeline reader (`readTimeline`).** Added `readTimeline` (`1.14.1`) to read every playback step and sounding pitch in exact rendered timing order without mounting or rendering a score.
- **Key-signature accidental geometry.** Added `Stave.getKeyAccidentals()` (`1.14.6`) exposing the step, alteration, and score-space bounding rect of each sharp, flat, or cancelling natural opening a stave, carried in snapshots.

### Changed

- **Tighter system breaking and fuller curves.** Standard layout now breaks systems on each measure's collision-free minimum width and justifies them cleanly. Ties and slurs use a fuller, near-even weight with blunt ends, cross-system continuation, and improved accidental and rest avoidance.
- **VexFlow 5.9 and layout polish.** Upgraded to VexFlow 5.9 (`1.14.7`), refined `documentLayout` bar spacing and margins, improved hairpin/dynamic/slur clearance, drew implicit second staves when a part numbers two clefs without `<staves>`, and added vertical breathing room on tab staves (`1.14.8`).

## 1.13.0 (2026-10-26)

Includes patch releases `1.13.1` to `1.13.13` through `2026-11-04`.

### Added

- **Progressive rendering (`progressive: true`).** Resolve `render()` as soon as the first visible screen of a long score is drawn and engrave the remaining systems in <50 ms idle slices, exposing `draw`/`complete` events, `isComplete()`, and `whenComplete()`.

  ```ts
  const score = await render(musicXML, element, { progressive: true });
  score.events.on('draw', (e) => console.log('drawn systems', e.systems));
  await score.whenComplete();
  ```

- **Score headers and `documentLayout`.** Added `showHeader` for title, subtitle, composer, lyricist, and copyright lines, plus `documentLayout` (`'ignore' | 'follow' | 'strict'`) and `documentFonts` to honor MusicXML page geometry, appearance line widths, glyphs, and explicit element positions.

  <img src="changelog/media/v1.13.0-header.png" width="600" alt="Score header displaying title Air, subtitle, lyricist, and composer above the first system">

- **Roman numeral analysis and expanded MusicXML 4.0 engraving.** Added Roman numeral and functional harmony analysis, chord degrees and symbol styles, measure/beat repeats and slash notation, feathered beams, two-note tremolos, cue notes, D.C./D.S./Fine/Coda playback navigation, harp pedal diagrams, percussion pictograms, accordion registrations, scordatura, pre-bends and whammy bars, extended piano pedals, full fermata shapes, arrow/microtonal/Turkish accidentals, ossia/cue staves, staff-size scaling, group time signatures, capo labels, and `<score-timewise>` support.

  <img src="changelog/media/v1.13.0-harmony-analysis.png" width="600" alt="Measures engraved with Roman numeral and functional harmony analysis beneath the staff">

- **Split font faces, stave geometry, and editing targets.** Added `FontOverride.faces` for `unicode-range` font splitting, `Measure.getStaves()` for staff-line coordinates in score space, measure/barline selection with a step-entry caret, and atomic tab position editing.

## 1.12.0 (2026-10-09)

Includes patch release `1.12.1` (`2026-10-11`).

### Added

- **Server-side snapshots and instant pre-hydration painting.** Added `@stringsync/vexml/headless` to generate score snapshots on a server and an ~8 KB `@stringsync/vexml/paint` script to paint cached snapshots immediately before your app loads.

### Fixed

- **Theme color inheritance.** Font overrides can now set only a `color` without replacing the default font face, and pedal lines and ottava brackets inherit the configured notation color.

## 1.11.0 (2026-10-09)

### Added

- **Timeline reading without rendering and gapped snapshots.** Added support for reading a score's playback timeline without rendering it, snapshotting scores that include gap measures, and leaving leading gap boxes open on the side facing the system bracket.

## 1.10.0 (2026-10-09)

### Added

- **JSON score snapshots.** Serialize a rendered score with `score.snapshot()` and pass the snapshot back to `render(snapshot, element)` to re-render roughly 10x faster.

  ```ts
  const snapshot = score.snapshot();
  await render(snapshot, element);
  ```

## 1.9.0 (2026-10-08)

Includes patch release `1.9.1` (`2026-10-08`).

### Changed

- **~40% faster rendering and bundled Bravura WOFF2.** Trimmed per-note engraving overhead for roughly 40% faster renders and switched the default Bravura font to a shipped WOFF2 asset.
- **Drag loupe and playground fonts.** Enabled the drag loupe for mouse and pen pointers (in addition to touch), snapped sticky signature folds right at the viewport edge, and added Petaluma and Gonville font options on `vexml.dev`.

## 1.8.0 (2026-10-06)

Includes patch releases `1.8.1` to `1.8.2` through `2026-10-07`.

### Added

- **Panoramic height-fit scaling and `Note.getInkRect()`.** Added options to scale a panoramic score or fit it to a fixed-height strip, exposed `Note.getInkRect()` for a note's full drawn extent, and made the `vexml.dev` example picker searchable.

### Fixed

- **Slur, articulation, and rest placement.** Solved slur rise exactly along the bezier curve, placed multi-voice slurs on the stem side, cleared slurs from articulations, centered dynamics and bass figures on noteheads, rendered typeless bar-filling rests as whole rests, and kept hidden notes from pulling the playback cursor off the staff.

## 1.7.0 (2026-10-01)

Includes patch releases `1.7.1` to `1.7.5` through `2026-10-06`.

### Added

- **Paged layout and PNG export.** Added `layout: { type: 'paged' }` to lay out fixed-size pages and export each page as a PNG via `page.toBlob()`.

  ```ts
  const score = await render(musicXML, element, {
    layout: { type: 'paged', pageWidth: 816, pageHeight: 1056, margin: 48 },
  });
  const pngs = await Promise.all(score.getPages().map((page) => page.toBlob()));
  ```

- **Tiled canvases for long scores.** Tiled the score surface and overlay layers so arbitrarily long scores render smoothly without hitting browser canvas size limits, with linear-time connector caching.
- **Document-level `insertGaps` and grace-note playback.** Added `insertGaps` to insert playback-synced gap measures (with leading/trailing gap boxes and optional borders) and added dedicated playback steps for grace notes, grace chords, and after-graces.

### Fixed

- **Spacing and fit-container polish.** Kept hairpins and words clear of notes, ties, and tuplet numbers, widened gaps above staves for tuplet brackets, kept cross-staff tuplet timing aligned, and allowed fit-width scores to shrink cleanly inside grid containers.

## 1.6.0 (2026-09-28)

Includes patch release `1.6.1` (`2026-09-28`).

### Added

- **Markers, resizable playhead, and magnification loupe.** Added caller-placed markers (including rounded markers), a resizable playhead, and a draggable magnification loupe that repaints cleanly over transparent backgrounds.

## 1.5.0 (2026-09-24)

Includes patch releases `1.5.1` to `1.5.3` through `2026-09-28`.

### Added

- **Sticky clefs and key signatures.** Panoramic scores can now pin their active clefs and key signatures at the left edge while scrolling horizontally, switching automatically as signature changes pass underneath.

  <img src="changelog/media/v1.5.0-sticky.png" width="450" alt="A single-line panoramic score scrolled sideways with its clefs and key signatures pinned at the left edge">

  ```ts
  await render(musicXML, element, {
    layout: { type: 'panoramic', stickySignatures: true },
    width: 420,
  });
  ```

- **Caller-owned scroll containers and agent skill.** Added `scrollContainer` support so scores measure and scroll inside an external scrollable container, and published the installable `vexml` coding-agent skill (`npx skills add stringsync/vexml@vexml`).

### Changed

- **Mobile playback and long-score memory.** Reduced canvas memory for long scores on iOS, enabled playground audio through the iOS silent switch, kept playback running across re-renders of the same score, and added keyboard notation entry on `vexml.dev`.

## 1.4.0 (2026-09-07)

### Added

- **Interactive score editing (`EditingSession`).** Added document-backed note editing with keyboard navigation, voice switching, pointer and rectangle drag selection, undo/redo, shaded selection overlays, and `score.createEditingController(editor)`.

  <img src="changelog/media/v1.4.0-editing.gif" alt="A selection stepping through notes, extending across measures, and moving the selected notes up to G">

  ```ts
  import { EditingSession, render } from '@stringsync/vexml';

  const score = await render(document, element);
  const editor = new EditingSession(document);
  score.createEditingController(editor);
  editor.move('next');
  editor.setPitch({ step: 'G', octave: 5 });
  ```

- **Panoramic view and Guitar Pro support.** Added a panoramic scrolling view to the refreshed `vexml.dev` playground and accepted Guitar Pro (`.gp`) files via `@stringsync/mdom`.

### Fixed

- **Tuplet timing and selection polish.** Fixed tuplet voice timing and playhead interpolation, improved chord-member vertical traversal, and eliminated dark fringes when recoloring noteheads and tab frets.

## 1.3.0 (2026-08-22)

### Changed

- **Disposable `Resource` handles and automatic font loading.** Methods such as `sync()` and event observers now return `Resource` disposables instead of bare unsubscribe callbacks, public APIs accept named options objects, and `render()` automatically waits for configured fonts before drawing.

### Fixed

- **Volta, notehead, and chord-diagram polish.** Lifted volta brackets clear of slurs beneath them, colored displaced second noteheads completely, and packed crowded chord diagrams leftward instead of letting them overlap.

## 1.2.0 (2026-08-01)

Includes patch releases `1.2.1` to `1.2.4` through `2026-08-04`.

### Added

- **Granular layout and container controls.** Exposed finer controls for layout sizing, width, and host container styling.

### Changed

- **Unified notation and tablature curves.** Unified curve rendering across standard slurs and guitar tab hammer-ons/pull-offs, sharpened tab slides, and improved cross-staff slurs so control points account for intermediate notes and system height.

### Fixed

- **Collision clearance across spanners and markings.** Resolved collisions between slurs, lyrics, hairpins, harmonies, text annotations, bends, chord diagrams, rests, voltas, and measure numbers, and stopped repeating identical consecutive dynamics.

## 1.1.0 (2026-07-31)

### Added

- **Lyrics and expanded notation.** Added lyrics (including multi-voice lyrics, elisions, and melismas), mid-measure clef and barline changes, cross-staff beams, figured bass, percussion clefs, octave-shift spanners, ornaments, tremolos, fingerings, string numbers, nested tuplets, multi-measure rests, after-graces, grace chords, non-arpeggio brackets, exotic and compound time signatures, non-traditional key signatures, swing tempos, and part-group connectors.

## 1.0.0 (2026-07-03)

Initial stable release of `@stringsync/vexml` (covers `1.0.0` to `1.0.14` through `2026-07-30`).

### Added

- **Canvas engraving for notation and guitar tablature.** Engravings for standard notation, guitar tab (chord diagrams, bends, vibrato, harmonics, hammer-ons, pull-offs, slides), repeats and voltas, rehearsal marks, arpeggios, octave clefs, minor keys, and CSS container scaling.

  <img src="changelog/media/v1.0.0-notation.png" width="600" alt="Two measures of Amazing Grace with lyrics, chord diagrams, guitar notation and tab">

- **Playback cursor and playhead.** Unrolls repeats and voltas into a timed playback sequence, driving a synchronized playhead and reporting starting, sustained, and stopped notes.

  <img src="changelog/media/v1.0.0-playback.gif" alt="A playback bar sweeping two measures while sounding notes turn red">

- **Hit-testable pointer events and canvas layers.** Every note, measure, and fret supports click and hover events with color/halo toggles, alongside z-indexed custom 2D canvas layers (`score.addLayer()`).

  <img src="changelog/media/v1.0.0-events.gif" alt="A halo following the pointer from note to note">

- **Custom fonts, themes, and gap measures.** Configure custom notation and text fonts with light or dark color themes, and insert empty labeled gap measures (`gaps`) to align scores with audio or video recordings.

  <img src="changelog/media/v1.0.0-style.png" width="600" alt="A score engraved in Petaluma with light ink on a dark background">

  <img src="changelog/media/v1.0.0-gaps.png" width="600" alt="A labeled Intro gap before the first measure">

*Pre-1.0 releases (`v0.1.3` to `v0.2.3`) are archived on [GitHub Releases](https://github.com/stringsync/vexml/releases).*
