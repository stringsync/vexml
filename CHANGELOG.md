# Changelog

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
