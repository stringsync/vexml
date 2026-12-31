import type { Chord, Note } from '@stringsync/mdom';
import type { Stave, StaveNote } from 'vexflow/core';
import type { Appearance } from './appearance';
import {
	SLUR_ACCIDENTAL_GAP,
	SLUR_BARLINE_GAP,
	SLUR_GHOST_MAX_BETWEEN,
	SLUR_GHOST_STEEPNESS,
	SLUR_GRACE_CP_Y,
	SLUR_GRACE_Y_SHIFT,
} from './constants';
import type { CurveConnectors } from './curve-connectors';
import { SlurBow } from './slur-bow';
import { type SlurCurve, SlurCurveFactory } from './slur-curve-factory';
import { type SlurCandidate, SlurNesting } from './slur-nesting';
import { SlurObstacles } from './slur-obstacles';
import { SlurShape } from './slur-shape';
import { type SpanScope, WHOLE_SCORE } from './span-scope';

export type SlurOptions = {
	scope?: SpanScope;
	wraps?: (from: StaveNote, to: StaveNote) => boolean;
	nesting?: SlurNesting;
};

/*
 * Builds slurs, and the hammer-ons and pull-offs a notation stave draws as slurs: which
 * notes each one passes, which side it bows on, and whether it wraps onto the next system
 * or falls back to a ghost end.
 */
export class SlurBuilder {
	private readonly obstacles = new SlurObstacles();
	private readonly curves: SlurCurveFactory;

	constructor(
		private readonly connectors: CurveConnectors,
		appearance: Appearance,
	) {
		this.curves = new SlurCurveFactory(appearance);
	}

	/*
	 * vexflow anchors a Curve only at its two endpoints, so the arc ignores notes in
	 * between and a high (or low) middle note pokes through it. We anchor each
	 * endpoint on the bulge side of its own noteheads, then raise the bezier control
	 * points so the arc clears the most extreme note it spans.
	 * `wraps` tells a later system from another stave of the same one (a downward
	 * cross-staff slur sits lower on the page without wrapping); without it, a
	 * lower stave wraps.
	 */
	build(
		chords: Chord[],
		byLead: ReadonlyMap<Note, StaveNote>,
		{
			scope = WHOLE_SCORE,
			wraps = (from, to) =>
				(to.getStave()?.getY() ?? 0) > (from.getStave()?.getY() ?? 0),
			nesting = new SlurNesting(),
		}: SlurOptions = {},
	): SlurCurve[] {
		// No chord starts a slur or a hammer-on/pull-off, so skip the per-note maps below.
		if (
			!chords.some((c) =>
				c.notes.some((n) => {
					const { slurs, techniques } = this.connectors.connectorsOf(n);
					return slurs.length > 0 || techniques.length > 0;
				}),
			)
		) {
			return [];
		}
		const slurs: SlurCurve[] = [];
		const candidates: SlurCandidate[] = [];
		const spans = this.connectors.slurSpans(chords);
		const indexOf = new Map(chords.map((chord, i) => [chord.lead, i]));
		// A slur can start or stop on any note of a chord, not just its lead, but only a
		// lead has a StaveNote to anchor to, so each end is read as its chord's lead. A
		// chord slurred note-for-note into the next one then names the same two leads
		// once per note, and draws one bow per side.
		const leadOf = new Map(
			chords.flatMap((chord) => chord.notes.map((note) => [note, chord.lead])),
		);
		// The chords a tie starts or ends on: a slur ending on one stands off the tie.
		const tiedLeads = new Set<Note>();
		for (const chord of chords) {
			for (const note of chord.notes) {
				for (const tie of this.connectors.tiesOf(note)) {
					tiedLeads.add(chord.lead);
					if (tie.partner) {
						tiedLeads.add(leadOf.get(tie.partner) ?? tie.partner);
					}
				}
			}
		}
		const voiceOf = new Map<StaveNote, string>();
		for (const chord of chords) {
			const note = byLead.get(chord.lead);
			if (note) {
				voiceOf.set(note, `${chord.lead.staff}/${chord.lead.voice}`);
			}
		}
		let notesByRow:
			| Map<number, Array<{ note: StaveNote; index: number }>>
			| undefined;
		const notesOnStave = (stave: Stave) => {
			if (!notesByRow) {
				const index = new Map<
					number,
					Array<{ note: StaveNote; index: number }>
				>();
				notesByRow = index;
				chords.forEach((chord, chordIndex) => {
					const note = byLead.get(chord.lead);
					const row = note?.getStave()?.getY();
					if (note && row !== undefined) {
						const notes = index.get(row);
						if (notes) {
							notes.push({ note, index: chordIndex });
						} else {
							index.set(row, [{ note, index: chordIndex }]);
						}
					}
				});
			}
			return notesByRow.get(stave.getY()) ?? [];
		};
		chords.forEach((chord, i) => {
			const from = byLead.get(chord.lead);
			const isGrace = chord.lead.isGrace;
			const connectors = [
				...this.connectors.slurConnectors(chord.lead, spans),
				...chord.notes
					.filter((note) => note !== chord.lead)
					.flatMap((note) => this.connectors.connectorsOf(note).slurs),
			];
			const reached = new Map<Note, Set<string>>();
			const reachedSides = new Map<Note, Set<boolean>>();
			for (const slur of connectors) {
				if (slur.slurType !== 'start' || !slur.partner || !from) {
					continue;
				}
				const partner = leadOf.get(slur.partner.note) ?? slur.partner.note;
				const to = byLead.get(partner);
				const writtenSide = slur.writtenPlacement ?? '';
				const seen = reached.get(partner);
				if (!to || seen?.has(writtenSide) || !scope.owns(from, to)) {
					continue;
				}
				if (seen) {
					seen.add(writtenSide);
				} else {
					reached.set(partner, new Set([writtenSide]));
				}
				const j = indexOf.get(partner) ?? -1;
				// `chords` is the whole score in document order, so the slice between two
				// notes also sweeps up every other part, stave and voice that happens to be
				// notated in between: the last note of a bass-stave voice and the first note
				// of the next measure's same voice are separated by the whole treble stave.
				// Clearing those would inflate a two-note bow into a spike reaching the stave
				// above, so only notes sharing a stave with an endpoint count.
				let span =
					j > i
						? chords
								.slice(i, j + 1)
								.map((c) => byLead.get(c.lead))
								.filter((n): n is StaveNote => n !== undefined)
								.filter(
									(n) =>
										n.getStave() === from.getStave() ||
										n.getStave() === to.getStave(),
								)
						: [from, to];

				// A cross-stave slur: the two ends sit on different staves of the same system
				// (either ascending or descending). A stop that WRAPS onto a later system is
				// identified by `wraps` and splits into two half-curves below instead.
				const fromStave = from.getStave();
				const toStave = to.getStave();
				const isWrapped = Boolean(fromStave && toStave && wraps(from, to));
				const crossStave =
					!isWrapped &&
					!!fromStave &&
					!!toStave &&
					toStave.getY() !== fromStave.getY();
				// A cross-stave slur's two ends sit on different staves, which `chords` lists one
				// after the other, so the slice above can't hold the notes between them (the
				// stop can even come first). Both ends are on one system, so what the bow passes
				// over is every note on either stave between their Xs. So does a slur along one
				// row of staves: the slice misses a second voice written after the stop (a
				// <backup> replays the measure), and its beam is just as much under the bow.
				// That row is every measure's stave at the ends' height, not just the two
				// measures the ends sit in. A grace curve hugs its two notes and keeps the slice.
				const sameRow =
					!!fromStave && !!toStave && toStave.getY() === fromStave.getY();
				if ((crossStave || (sameRow && !isGrace)) && fromStave && toStave) {
					const left = from.getAbsoluteX();
					const right = to.getAbsoluteX();
					const sliced = new Set(span);
					const candidates = crossStave
						? [...notesOnStave(fromStave), ...notesOnStave(toStave)].sort(
								(a, b) => a.index - b.index,
							)
						: notesOnStave(fromStave);
					span = candidates
						.filter(
							({ note: n }) =>
								n.getAbsoluteX() >= left &&
								n.getAbsoluteX() <= right &&
								// Another voice's rest can make way instead, so only the slice's own
								// rests count, as they always have.
								(crossStave || sliced.has(n) || !n.isRest()),
						)
						.map(({ note }) => note);
				}

				// Bulge up for placement="above", down for "below", otherwise opposite the
				// stems (slurs sit on the notehead side). The opening direction forces the
				// arc's sign even when the two endpoints' stems disagree. A grace-to-main
				// slur always hugs under (under the grace, down to the main notehead),
				// ignoring placement: grace slurs read as a consistent underneath bow.
				// A cross-stave slur keeps a side its `placement` or `orientation` states; one
				// that states none takes the side crossStaffSlurBulgeUp picks.
				// Another voice's rest sounding under the slur is as much in its way as that
				// voice's notes: the bow on the notehead side would run through the rest, which
				// the formatter has already parked on that side to clear its own voice.
				const otherVoiceRests =
					sameRow && !isGrace
						? notesOnStave(fromStave)
								.filter(
									({ note: n }) =>
										n.isRest() &&
										voiceOf.get(n) !== undefined &&
										voiceOf.get(n) !== voiceOf.get(from) &&
										n.getAbsoluteX() >= from.getAbsoluteX() &&
										n.getAbsoluteX() <= to.getAbsoluteX(),
								)
								.map(({ note }) => note)
						: [];
				const restedOver = otherVoiceRests.length > 0;
				// A beam from the other hand can overlap the melody before its
				// first head reaches this stave. Keep the melody on its stem side.
				const crossingVoiceNotes =
					sameRow && !isGrace && !slur.placement
						? notesOnStave(fromStave)
								.filter(({ note }) => {
									const beam = note.getBeam();
									if (!beam || voiceOf.get(note) === voiceOf.get(from)) {
										return false;
									}
									const group = beam.getNotes();
									return (
										group.some(
											(n) => n.getStave()?.getY() !== fromStave.getY(),
										) &&
										group.every(
											(n) =>
												n.isRest() ||
												n.getStemDirection() === note.getStemDirection(),
										) &&
										group.some(
											(n) =>
												n.getAbsoluteX() >= from.getAbsoluteX() &&
												n.getAbsoluteX() <= to.getAbsoluteX(),
										)
									);
								})
								.map(({ note }) => note)
						: [];
				const crossingVoice = crossingVoiceNotes.length > 0;
				const otherVoiceNotes = span.filter(
					(n) =>
						n !== to &&
						!n.isRest() &&
						voiceOf.get(n) !== undefined &&
						voiceOf.get(n) !== voiceOf.get(from),
				);
				const hasOtherVoice =
					crossingVoice || restedOver || otherVoiceNotes.length > 0;
				let bulgeUp: boolean;
				// Only a side the score leaves free is scored: a written placement, a grace and
				// a cross-stave slur keep theirs.
				// Nor does one whose stems disagree or that shares the stave with another voice
				// (a rest included): those have rules of their own (Gould) that the score
				// cannot see.
				const sideIsFree =
					!crossingVoice &&
					!isGrace &&
					!crossStave &&
					!slur.placement &&
					!restedOver &&
					from.getStemDirection() === to.getStemDirection() &&
					span.every(
						(n) =>
							voiceOf.get(n) === undefined ||
							voiceOf.get(n) === voiceOf.get(from),
					);
				if (isGrace) {
					bulgeUp = this.graceBulgeUp(
						from,
						to,
						span,
						slur.placement,
						crossStave,
						fromStave,
						voiceOf,
						notesOnStave,
					);
				} else if (crossStave && fromStave && toStave) {
					bulgeUp = slur.writtenPlacement
						? slur.writtenPlacement === 'above'
						: crossStaffSlurBulgeUp(from, to, span, fromStave, toStave);
				} else if (slur.placement === 'above') {
					bulgeUp = true;
				} else if (slur.placement === 'below') {
					bulgeUp = false;
				} else if (
					(from.getStemDirection() === to.getStemDirection() ||
						voiceOf.get(from) !== voiceOf.get(to)) &&
					hasOtherVoice
				) {
					// Another voice sharing the stave under the slur puts it on the stem side
					// (Gould): the notehead side is where the other voice sits, and a bow there
					// either cuts through it or swings out around it.
					bulgeUp = from.getStemDirection() === 1;
				} else if (hasOtherVoice) {
					// Mixed stems with another voice sharing the stave still bow away from
					// the other voice: upper voice above, lower voice below.
					const ownVoice = voiceOf.get(from);
					const ownNotes = span.filter(
						(n) => !n.isRest() && voiceOf.get(n) === ownVoice,
					);
					let otherNotes = otherVoiceNotes;
					if (otherNotes.length === 0) {
						otherNotes =
							otherVoiceRests.length > 0 ? otherVoiceRests : crossingVoiceNotes;
					}
					bulgeUp = mixedStemVoiceBulgeUp(
						ownNotes.length > 0 ? ownNotes : [from, to],
						otherNotes,
						chord.lead.voice,
					);
				} else {
					// Stems disagreeing across the slur put it above the notes (Gould): a bow
					// from a stem-up note to a stem-down one has no notehead side to follow,
					// and below it has to dive under the whole run to reach the far end.
					bulgeUp =
						from.getStemDirection() !== to.getStemDirection() ||
						from.getStemDirection() !== 1;
				}
				if (sideIsFree) {
					bulgeUp = this.obstacles.cheaperSide(from, to, span, bulgeUp);
				}

				// The last resort for a cross-stave slur that can't read as a bow: it ends on a
				// ghost note, at its start's own height on its start's stave and directly under
				// the stop, and draws as a level slur on that stave, bowing away from the gap.
				// A beamed run, a document's own control points and a slur across a phrase keep
				// their real end, since their shape is what says where they go. So does one whose
				// stated side faces the gap: a ghost end there hangs among the stems it crosses.
				const voicesBetween = span.filter(
					(n) =>
						n !== from &&
						n !== to &&
						(voiceOf.get(n) === voiceOf.get(from) ||
							voiceOf.get(n) === voiceOf.get(to)),
				).length;
				const ghostBulgeUp = Boolean(
					fromStave && toStave && toStave.getY() > fromStave.getY(),
				);
				const mayGhost =
					crossStave &&
					(isGrace || !slur.writtenPlacement || bulgeUp === ghostBulgeUp) &&
					!from.hasBeam() &&
					!to.hasBeam() &&
					!slur.bezier &&
					voicesBetween <= SLUR_GHOST_MAX_BETWEEN;
				const ghost =
					mayGhost &&
					Math.abs(to.getAbsoluteX() - from.getAbsoluteX()) <
						Math.abs(from.getStemExtents().baseY - to.getStemExtents().baseY) *
							SLUR_GHOST_STEEPNESS;
				if (ghost && !(isGrace && slur.placement)) {
					bulgeUp = ghostBulgeUp;
				}
				const drawnSides = reachedSides.get(partner);
				if (drawnSides?.has(bulgeUp)) {
					continue;
				}
				if (drawnSides) {
					drawnSides.add(bulgeUp);
				} else {
					reachedSides.set(partner, new Set([bulgeUp]));
				}
				candidates.push({
					from,
					to,
					lead: chord.lead,
					partner,
					slur,
					isGrace,
					span,
					fromStave,
					toStave,
					crossStave,
					bulgeUp,
					mayGhost,
					ghost,
					wraps: isWrapped,
					width: Math.abs(to.getAbsoluteX() - from.getAbsoluteX()),
				});
			}
		});

		// Build shorter slurs first so a longer simultaneous slur on the same side
		// clears any inner slur and lifts past shared endpoints (Behind Bars p. 113).
		candidates.sort((a, b) => {
			if (a.wraps !== b.wraps) {
				return a.wraps ? 1 : -1;
			}
			return a.width - b.width;
		});

		for (const c of candidates) {
			const { from, to, slur, span, fromStave, toStave } = c;
			const bowOpts = {
				from,
				to,
				isGrace: c.isGrace,
				crossStave: c.crossStave,
				wraps: c.wraps,
				mayGhost: c.mayGhost,
				bulgeUp: c.bulgeUp,
				ghost: c.ghost,
				tiedFrom: tiedLeads.has(c.lead),
				tiedTo: tiedLeads.has(c.partner),
			};
			let bow = new SlurBow(this.obstacles, bowOpts);

			// When the stop note wraps onto a later system its stave sits lower on the
			// page (greater Y), so a single Curve would slant across the page gap. Split
			// it into two partial curves like a wrapped tie (see tieSpecs): one bowing off
			// the right edge of the start note's stave ("slur to nothing") and one bowing
			// in from the left edge of the stop note's ("slur from nothing"). vexflow
			// renders a Curve given only a `from` or only a `to` exactly so, anchoring the
			// open end at the stave's tie edge. (Y, not X: a slur whose start note is the
			// first in its system shares the stop note's left X but not its row.)
			if (c.wraps && toStave && fromStave) {
				const rowEndX = Math.max(
					fromStave.getTieEndX(),
					...notesOnStave(fromStave).map(
						({ note }) => note.getStave()?.getTieEndX() ?? 0,
					),
				);
				const rowStartX = Math.min(
					toStave.getTieStartX(),
					...notesOnStave(toStave).map(
						({ note }) => note.getStave()?.getTieStartX() ?? Infinity,
					),
				);
				const fromX = from.getAbsoluteX();
				const toX = to.getAbsoluteX();
				const fromOver = slur.bezier
					? []
					: nesting.overlapping(fromStave.getY(), bow.bulgeUp, fromX, rowEndX);
				const toOver = slur.bezier
					? []
					: nesting.overlapping(toStave.getY(), bow.bulgeUp, rowStartX, toX);
				const fromTuplets = slur.bezier
					? []
					: nesting.shorterTuplets(
							span,
							fromStave.getY(),
							bow.bulgeUp,
							fromX,
							rowEndX,
						);
				const toTuplets = slur.bezier
					? []
					: nesting.shorterTuplets(
							span,
							toStave.getY(),
							bow.bulgeUp,
							rowStartX,
							toX,
						);
				bow = nesting.liftBow(
					bow,
					fromOver,
					toOver,
					fromTuplets,
					toTuplets,
					bowOpts,
				);
				// At a system break, the outgoing half reaches the closing barline's X as a level
				// open arc. Lift it when needed so its tip clears the outer edge of the closing
				// barline instead of touching or crossing it (Behind Bars p. 112 / house style).
				const barlineEdge = bow.bulgeUp
					? fromStave.getYForLine(0)
					: fromStave.getYForLine(fromStave.getNumLines() - 1);
				const barlineMinYShift = slur.bezier
					? 0
					: bow.dir * (barlineEdge - bow.endpointY(from)) + SLUR_BARLINE_GAP;
				const intermediateStaves = new Map<number, Stave>();
				const startIndex = indexOf.get(c.lead) ?? -1;
				const stopIndex = indexOf.get(c.partner) ?? -1;
				if (startIndex >= 0 && stopIndex > startIndex) {
					const part = c.lead.measure.part;
					const staff = c.lead.staff;
					for (let k = startIndex + 1; k < stopIndex; k++) {
						const midChord = chords[k];
						if (
							!midChord ||
							midChord.lead.measure.part !== part ||
							midChord.lead.staff !== staff
						) {
							continue;
						}
						const midNote = byLead.get(midChord.lead);
						const midStave = midNote?.getStave();
						if (!midNote || !midStave) {
							continue;
						}
						const rowY = midStave.getY();
						if (
							rowY === fromStave.getY() ||
							rowY === toStave.getY() ||
							!wraps(from, midNote) ||
							!wraps(midNote, to)
						) {
							continue;
						}
						const prev = intermediateStaves.get(rowY);
						if (!prev || midStave.getX() < prev.getX()) {
							intermediateStaves.set(rowY, midStave);
						}
					}
				}
				const middleSegments = [...intermediateStaves.entries()]
					.sort((a, b) => a[0] - b[0])
					.map(([rowY, midStave]) => {
						const rowNotes = notesOnStave(midStave);
						const midStartX = Math.min(
							midStave.getTieStartX(),
							...rowNotes.map(
								({ note }) => note.getStave()?.getTieStartX() ?? Infinity,
							),
						);
						const midEndX = Math.max(
							midStave.getTieEndX(),
							...rowNotes.map(({ note }) => note.getStave()?.getTieEndX() ?? 0),
						);
						const midSpan = rowNotes
							.filter(
								({ note }) =>
									!note.isRest() || voiceOf.get(note) === voiceOf.get(from),
							)
							.map(({ note }) => note);
						const midOver = slur.bezier
							? []
							: nesting.overlapping(rowY, bow.bulgeUp, midStartX, midEndX);
						const midTuplets = slur.bezier
							? []
							: nesting.shorterTuplets(
									midSpan,
									rowY,
									bow.bulgeUp,
									midStartX,
									midEndX,
								);
						const midY = bow.bulgeUp
							? midStave.getYForLine(0)
							: midStave.getYForLine(midStave.getNumLines() - 1);
						return {
							stave: midStave,
							from: undefined,
							to: undefined,
							openX: undefined,
							middle: {
								stave: midStave,
								anchor: from,
								xL: midStartX,
								xR: midEndX,
								y: midY,
							},
							spanNotes: midSpan,
							xL: midStartX,
							xR: midEndX,
							y: midY,
							over: midOver,
							tuplets: midTuplets,
							minYShift: SLUR_BARLINE_GAP,
						};
					});
				const segments = [
					{
						stave: fromStave,
						from,
						to: undefined,
						openX: rowEndX,
						middle: undefined,
						spanNotes: span.filter((n) => n.getStave() === fromStave),
						xL: fromX,
						xR: rowEndX,
						y: bow.endpointY(from),
						over: fromOver,
						tuplets: fromTuplets,
						minYShift: barlineMinYShift,
					},
					...middleSegments,
					{
						stave: toStave,
						from: undefined,
						to,
						openX: rowStartX,
						middle: undefined,
						spanNotes: span.filter((n) => n.getStave() === toStave),
						xL: rowStartX,
						xR: toX,
						y: bow.endpointY(to),
						over: toOver,
						tuplets: toTuplets,
						minYShift: 0,
					},
				];
				for (const seg of segments) {
					const shape = new SlurShape(
						bow,
						seg.spanNotes,
						{ xL: seg.xL, xR: seg.xR, yL: seg.y, yR: seg.y },
						[
							...nesting.obstacles(seg.over, seg.xL, seg.xR),
							...nesting.tupletObstacles(
								seg.tuplets,
								bow.bulgeUp,
								bow.dir,
								seg.xL,
								seg.xR,
							),
						],
						seg.minYShift,
					);
					nesting.record({
						stave: seg.stave,
						rowY: seg.stave.getY(),
						bulgeUp: bow.bulgeUp,
						from: seg.from,
						to: seg.to,
						xL: seg.xL,
						xR: seg.xR,
						yL: seg.y,
						yR: seg.y,
						shape,
						dir: bow.dir,
					});
					slurs.push(
						this.curves.create(bow, slur, {
							from: seg.from,
							to: seg.to,
							openX: seg.openX,
							middle: seg.middle,
							shape,
						}),
					);
				}
				continue;
			}

			const canNest =
				!c.isGrace &&
				!c.crossStave &&
				!slur.bezier &&
				fromStave !== undefined &&
				toStave !== undefined &&
				fromStave.getY() === toStave.getY();
			const over = canNest
				? nesting.overlapping(
						fromStave.getY(),
						bow.bulgeUp,
						from.getAbsoluteX(),
						to.getAbsoluteX(),
					)
				: [];
			const innerTuplets = canNest
				? nesting.shorterTuplets(
						span,
						fromStave.getY(),
						bow.bulgeUp,
						from.getAbsoluteX(),
						to.getAbsoluteX(),
					)
				: [];
			if (over.length > 0 || innerTuplets.length > 0) {
				bow = nesting.liftBow(
					bow,
					over,
					over,
					innerTuplets,
					innerTuplets,
					bowOpts,
				);
			}
			const extra = [
				...(over.length > 0
					? nesting.obstacles(over, from.getAbsoluteX(), to.getAbsoluteX())
					: []),
				...(innerTuplets.length > 0
					? nesting.tupletObstacles(
							innerTuplets,
							bow.bulgeUp,
							bow.dir,
							from.getAbsoluteX(),
							to.getAbsoluteX(),
						)
					: []),
			];

			// A bow held to its real end clears its own voices only: rising over a melody
			// in another voice would send it through that melody, not between the parts.
			const ownVoices = new Set([voiceOf.get(from), voiceOf.get(to)]);
			const passedBy = ({ ghost }: SlurBow) => {
				if (ghost) {
					return span.filter((n) => n.getStave()?.getY() === fromStave?.getY());
				}
				return c.crossStave && !c.mayGhost && !c.isGrace
					? span.filter((n) => ownVoices.has(voiceOf.get(n)))
					: span;
			};
			const solve = () =>
				new SlurShape(
					bow,
					passedBy(bow),
					{
						xL: from.getAbsoluteX(),
						xR: to.getAbsoluteX(),
						yL: bow.endpointY(from),
						yR: bow.endpointY(to),
					},
					extra,
				);
			let shape = solve();
			if (c.mayGhost && !bow.ghost && !c.isGrace && shape.blocked) {
				// A stated side is never traded for a clearer one.
				if (!slur.writtenPlacement) {
					bow.takeSide(!bow.bulgeUp);
					shape = solve();
				}
				if (shape.blocked) {
					bow.ghost = true;
					bow.takeSide(
						Boolean(fromStave && toStave && toStave.getY() > fromStave.getY()),
					);
					shape = solve();
				}
			}
			// A ghost end is only useful if it clears the intervening ink. When it
			// cannot, omit the slur rather than draw a detached bow through the notes,
			// unless its side is stated: that one is drawn to its real end.
			if (bow.ghost && shape.blocked) {
				if (!slur.writtenPlacement) {
					continue;
				}
				bow.ghost = false;
				shape = solve();
			}
			if (canNest) {
				nesting.record({
					stave: fromStave,
					rowY: fromStave.getY(),
					bulgeUp: bow.bulgeUp,
					from,
					to,
					xL: from.getAbsoluteX(),
					xR: to.getAbsoluteX(),
					yL: bow.endpointY(from),
					yR: bow.endpointY(to),
					shape,
					dir: bow.dir,
				});
			}
			slurs.push(
				this.curves.create(bow, slur, {
					from,
					to,
					openX: undefined,
					shape,
				}),
			);
		}
		return slurs;
	}

	/*
	 * Behind Bars pp. 129–130: single-voice grace-note slurs curve below by default,
	 * but curve away from the stave in two-voice writing (upper voice above, lower
	 * voice below), and above in single-voice writing when curving below would collide
	 * with an accidental on the measured note or when slurring to a chord's upper note.
	 */
	private graceBulgeUp(
		from: StaveNote,
		to: StaveNote,
		span: StaveNote[],
		placement: string | null | undefined,
		crossStave: boolean,
		fromStave: Stave | undefined,
		voiceOf: ReadonlyMap<StaveNote, string>,
		notesOnStave: (stave: Stave) => Array<{ note: StaveNote; index: number }>,
	): boolean {
		if (crossStave) {
			return placement === 'above';
		}
		const sharedStave =
			fromStave !== undefined &&
			notesOnStave(fromStave).some(
				({ note: n }) =>
					n.getStave() === fromStave &&
					voiceOf.get(n) !== undefined &&
					voiceOf.get(n) !== voiceOf.get(from),
			);
		if (sharedStave) {
			return from.getStemDirection() === 1;
		}
		const accBoxes = this.obstacles.accidentalBoxes(to);
		if (accBoxes.length > 0) {
			const xL = from.getAbsoluteX();
			const xR = to.getAbsoluteX();
			const width = xR - xL;
			const yL = from.getNoteHeadBounds().yBottom;
			const yR = to.getNoteHeadBounds().yBottom;
			const hitsAccidental = accBoxes.some((box) => {
				const cx = box.getX() + box.getW() / 2;
				const s = width > 0 ? Math.max(0, Math.min(1, (cx - xL) / width)) : 0.5;
				const curveY =
					yL +
					SLUR_GRACE_Y_SHIFT +
					s * (yR - yL) +
					3 * s * (1 - s) * SLUR_GRACE_CP_Y;
				return curveY <= box.getY() + box.getH() + SLUR_ACCIDENTAL_GAP;
			});
			if (hitsAccidental) {
				return true;
			}
		}
		if (to.getKeys().length > 1) {
			const resolving =
				span.length >= 2 ? (span[span.length - 2] ?? from) : from;
			const graceBounds = resolving.getNoteHeadBounds();
			const graceMidY = (graceBounds.yTop + graceBounds.yBottom) / 2;
			const toBounds = to.getNoteHeadBounds();
			const chordMidY = (toBounds.yTop + toBounds.yBottom) / 2;
			if (graceMidY <= chordMidY) {
				return true;
			}
		}
		return false;
	}
}

/*
 * Behind Bars p. 322 (kbd-slur-cross-staff-beam): on a cross-staff beamed group,
 * place the slur on the side of the group that has the majority of notes (above
 * for an upper-stave majority, below for a lower-stave majority), without
 * intersecting the cross-staff beam. Equal counts bow away from a single-sided
 * beam, or above when stems oppose around a beam between the staves. Unbeamed
 * cross-staff slurs keep bowing away from the opening stem.
 */
function crossStaffSlurBulgeUp(
	from: StaveNote,
	to: StaveNote,
	span: readonly StaveNote[],
	fromStave: Stave,
	toStave: Stave,
): boolean {
	const beam = from.getBeam();
	if (beam && beam === to.getBeam()) {
		const beamNotes = span.filter((n) => n.getBeam() === beam);
		const stemDirs = new Set(beamNotes.map((n) => n.getStemDirection()));
		// A single-sided outer cross-staff beam keeps its beam on the stem side; bow on the
		// opposite (notehead) side so the slur never slashes across the outer beam.
		if (stemDirs.size === 1) {
			return from.getStemDirection() !== 1;
		}
		const upperY = Math.min(fromStave.getY(), toStave.getY());
		const lowerY = Math.max(fromStave.getY(), toStave.getY());
		let upper = 0;
		let lower = 0;
		for (const note of beamNotes) {
			const y = note.getStave()?.getY();
			if (y === upperY) {
				upper += 1;
			} else if (y === lowerY) {
				lower += 1;
			}
		}
		if (upper !== lower) {
			return upper > lower;
		}
		return true;
	}
	return from.getStemDirection() !== 1;
}

/*
 * When a slur's end stems disagree while another voice sounds under or over it,
 * bow away from the other voice: upper voice above, lower voice below. Staff-relative
 * notehead height handles stemless whole notes and system breaks; stem direction and
 * voice number break exact-unison ties.
 */
function mixedStemVoiceBulgeUp(
	ownNotes: readonly StaveNote[],
	otherNotes: readonly StaveNote[],
	ownVoiceId: string,
): boolean {
	const meanRelativeY = (notes: readonly StaveNote[]): number => {
		let sum = 0;
		for (const note of notes) {
			const { yTop, yBottom } = note.getNoteHeadBounds();
			sum += (yTop + yBottom) / 2 - (note.getStave()?.getY() ?? 0);
		}
		return sum / notes.length;
	};
	if (otherNotes.length > 0) {
		const ownY = meanRelativeY(ownNotes);
		const otherY = meanRelativeY(otherNotes);
		if (Math.abs(ownY - otherY) > 1e-3) {
			return ownY < otherY;
		}
		const otherStems = new Set(
			otherNotes
				.filter((n) => !n.isRest() && n.hasStem())
				.map((n) => n.getStemDirection()),
		);
		if (otherStems.size === 1) {
			return !otherStems.has(1);
		}
	}
	let up = 0;
	let down = 0;
	for (const note of ownNotes) {
		if (!note.hasStem()) {
			continue;
		}
		if (note.getStemDirection() === 1) {
			up += 1;
		} else if (note.getStemDirection() === -1) {
			down += 1;
		}
	}
	if (up !== down) {
		return up > down;
	}
	return ownVoiceId === '1';
}
