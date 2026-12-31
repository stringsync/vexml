import type { Chord, Note } from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import type {
	Stave,
	StaveNote,
	StaveTie,
	TabNote,
	TieNotes,
} from 'vexflow/core';
import type { Appearance } from './appearance';
import type { CurveConnectors, TieEnd } from './curve-connectors';
import {
	DashedTie,
	TAB_LV_LENGTH,
	TIE_LV_LENGTH,
	TIE_MIN_OPEN,
	TIE_OFF_DISPLACED,
	TIE_OFF_LINE,
	tieLineBand,
} from './dashed-tie';
import { type SpanScope, WHOLE_SCORE } from './span-scope';
import { NO_CLEARANCE, type TieClearance, widerClearance } from './tie-arc';
import {
	addedAccidentalHitsSide,
	otherVoiceLedgerBands,
} from './tie-obstacles';
import { tieSpecs } from './tie-specs';

export type TieOptions = {
	scope?: SpanScope;
	wraps?: (from: StaveNote, to: StaveNote) => boolean;
	/** The drawn boxes of the mid-measure clefs and key signatures on a stave. */
	signatures?: (stave: Stave) => readonly Rect[];
};

/* White space (staff spaces) an unpaired tie leaves before the next note, so it
 * doesn't read as reaching it. */
const OPEN_TIE_GAP = 0.5;

/* How much deeper (in staff spaces) a tie may bow past a mid-measure signature on its usual
 * side before the other side is worth taking. A chord's ties give up their split less readily. */
const SIGNATURE_FLIP = 1;
const SIGNATURE_FLIP_CHORD = 3;

/* One <tied> on its way to being drawn. */
type PendingTie = {
	// An incoming open tie has no start, so this is the note it ends on.
	from: { staveNote: StaveNote; index: number };
	to: { staveNote: StaveNote; index: number } | null;
	incoming: boolean;
	tie: TieEnd;
	direction: number | null;
	extraOff: number;
	voice: string;
	row: number | undefined;
	left: number;
	right: number | undefined;
	line: number | undefined;
	doubleStemmed: boolean;
	openLength: number;
};

type OpenLengthOptions = {
	incoming: boolean;
	neighbours: Iterable<StaveNote>;
};

/* Builds the ties between notes of one pitch. */
export class TieBuilder {
	constructor(
		private readonly connectors: CurveConnectors,
		private readonly appearance: Appearance,
	) {}

	/*
	 * Ties (<tied>) and slurs (<slur>) both connect a start note to its partner;
	 * ties draw as a StaveTie, slurs as a Curve. Drawn after the notes are placed.
	 * `wraps` tells a later system from another stave of the same one (a downward
	 * cross-staff tie sits lower on the page without wrapping); without it, a
	 * lower stave wraps.
	 */
	build(
		chords: Chord[],
		byLead: Map<Note, StaveNote>,
		{
			scope = WHOLE_SCORE,
			wraps = (from, to) =>
				(to.getStave()?.getY() ?? 0) > (from.getStave()?.getY() ?? 0),
			signatures = () => [],
		}: TieOptions = {},
	): StaveTie[] {
		// Nothing to draw, so skip the per-note maps below.
		if (
			!chords.some((c) =>
				c.notes.some(
					(n) =>
						this.connectors.tiesOf(n).length > 0 ||
						this.connectors.openStopsOf(n).length > 0,
				),
			)
		) {
			return [];
		}
		// Each chord member can carry its own tie, so map every note (not just the lead)
		// to its StaveNote and notehead index: the tie must land on the right notehead,
		// and its partner may itself be a chord member.
		const placement = new Map<Note, { staveNote: StaveNote; index: number }>();
		for (const chord of chords) {
			const staveNote = byLead.get(chord.lead);
			if (staveNote) {
				chord.notes.forEach((note, index) => {
					placement.set(note, { staveNote, index });
				});
			}
		}

		// Sounding notes grouped by stave (for double-stemmed measures) and by stave row (for
		// ties spanning across measures with another voice sounding between their endpoints).
		let voicesByStave: Map<unknown, Set<string>> | undefined;
		let voicesByRow:
			| Map<number, { note: StaveNote; voice: string }[]>
			| undefined;
		const indexVoices = () => {
			if (voicesByStave && voicesByRow) {
				return;
			}
			const byStave = new Map<unknown, Set<string>>();
			const byRow = new Map<number, { note: StaveNote; voice: string }[]>();
			for (const c of chords) {
				const note = byLead.get(c.lead);
				const stave = note?.getStave();
				if (note && stave && !note.isRest()) {
					const voice = `${c.lead.staff}/${c.lead.voice}`;
					let staveVoices = byStave.get(stave);
					if (!staveVoices) {
						staveVoices = new Set();
						byStave.set(stave, staveVoices);
					}
					staveVoices.add(voice);
					const y = stave.getY();
					const entry = { note, voice };
					const notes = byRow.get(y);
					if (notes) {
						notes.push(entry);
					} else {
						byRow.set(y, [entry]);
					}
				}
			}
			voicesByStave = byStave;
			voicesByRow = byRow;
		};
		const inDoubleStemmedVoice = (
			chord: Chord,
			first: StaveNote,
			last: StaveNote | null,
		) => {
			indexVoices();
			const voice = `${chord.lead.staff}/${chord.lead.voice}`;
			for (const stave of last
				? [first.getStave(), last.getStave()]
				: [first.getStave()]) {
				const others = stave ? voicesByStave?.get(stave) : undefined;
				if (
					others &&
					(others.size > 1 || (others.size === 1 && !others.has(voice)))
				) {
					return true;
				}
			}
			if (!last) {
				return false;
			}
			const row = first.getStave()?.getY();
			if (row === undefined || last.getStave()?.getY() !== row) {
				return false;
			}
			const left = first.getAbsoluteX();
			const right = last.getAbsoluteX();
			return (voicesByRow?.get(row) ?? []).some(
				({ note, voice: other }) =>
					other !== voice &&
					note.getAbsoluteX() > left &&
					note.getAbsoluteX() < right,
			);
		};

		const pendingByChord: { heads: number; pending: PendingTie[] }[] = [];
		for (const chord of chords) {
			const heads = chord.notes.length;
			const voice = `${chord.lead.staff}/${chord.lead.voice}`;
			const props = byLead.get(chord.lead)?.getKeyProps();
			const pitchRank =
				heads > 1 && props
					? (() => {
							const order = Array.from({ length: heads }, (_, i) => i).sort(
								(a, b) => (props[a]?.line ?? a) - (props[b]?.line ?? b),
							);
							const ranks = new Array<number>(heads);
							order.forEach((index, rank) => {
								ranks[index] = rank;
							});
							return ranks;
						})()
					: null;
			const outgoing: PendingTie[] = [];
			const incoming: PendingTie[] = [];
			for (const note of chord.notes) {
				const from = placement.get(note);
				if (!from) {
					continue;
				}
				const tiesOnNote = [
					...this.connectors
						.tiesOf(note)
						.map((tie) => ({ tie, isIncoming: false })),
					...this.connectors
						.openStopsOf(note)
						.map((tie) => ({ tie, isIncoming: true })),
				];
				for (const { tie, isIncoming } of tiesOnNote) {
					let to: { staveNote: StaveNote; index: number } | null = null;
					if (tie.partner) {
						const resolved = placement.get(tie.partner);
						if (!resolved || !scope.owns(from.staveNote, resolved.staveNote)) {
							continue;
						}
						to = resolved;
					} else if (
						from.staveNote.isRest() ||
						!(isIncoming
							? scope.owns(from.staveNote, from.staveNote)
							: scope.ownsOpen(note))
					) {
						continue;
					}
					// In double-stemmed writing, every tie (including all ties on a chord)
					// curves towards its own voice's stem: upper voice up (-1), lower voice
					// down (+1) (Behind Bars p. 67). In single-voice writing, a chord
					// member's tie bows away from the chord's center (odd middle away from
					// the stem), and opposite-stem single notes curve away from the first
					// note's stem.
					const doubleStemmed = inDoubleStemmedVoice(
						chord,
						from.staveNote,
						to?.staveNote ?? null,
					);
					let direction: number | null = null;
					if (doubleStemmed) {
						direction = from.staveNote.getStemDirection() === 1 ? -1 : 1;
					} else if (heads > 1) {
						const rank = pitchRank?.[from.index] ?? from.index;
						const middle = (heads - 1) / 2;
						if (rank === middle) {
							// The middle member of an odd chord bows away from the stem.
							direction = from.staveNote.getStemDirection() === 1 ? 1 : -1;
						} else {
							direction = rank > middle ? -1 : 1;
						}
					} else if (
						to &&
						from.staveNote.getStemDirection() !== 0 &&
						from.staveNote.getStemDirection() !==
							to.staveNote.getStemDirection()
					) {
						// Opposite stems (including a stemless note whose virtual stem disagrees
						// with its partner, or a tie split over a system break): curve away from
						// the first note's stem so both halves keep one direction and clear any
						// start flag (Behind Bars p. 65; Verovio, decisions.md 2026-11-26).
						direction = from.staveNote.getStemDirection();
					}
					// An explicit orientation (or placement when orientation is absent) overrides defaults.
					if (tie.orientation === 'over') {
						direction = -1;
					} else if (tie.orientation === 'under') {
						direction = 1;
					} else if (tie.placement === 'above') {
						direction = -1;
					} else if (tie.placement === 'below') {
						direction = 1;
					}
					const firstRow = from.staveNote.getStave()?.getY();
					const lastRow = to?.staveNote.getStave()?.getY();
					(isIncoming ? incoming : outgoing).push({
						from,
						to,
						incoming: isIncoming,
						tie,
						direction,
						extraOff: 0,
						voice,
						row:
							firstRow !== undefined && firstRow === lastRow
								? firstRow
								: undefined,
						left: from.staveNote.getAbsoluteX(),
						right: to?.staveNote.getAbsoluteX(),
						line: from.staveNote.getKeyProps()[from.index]?.line,
						doubleStemmed,
						openLength: to
							? 0
							: this.openLength(from.staveNote, {
									incoming: isIncoming,
									neighbours: tie.letRing ? [] : byLead.values(),
								}),
					});
				}
			}

			// The ties into a chord sit left of its heads and those out of it sit right, so
			// each set is split and spaced by itself.
			for (const pending of [outgoing, incoming]) {
				if (pending.length > 0) {
					pendingByChord.push({ heads, pending });
				}
				// A lone second in a single-voice chord curves its two ties away from each other
				// and sets the split for the rest of the chord (Behind Bars p. 66). Multiple
				// seconds (two pairs or a cluster) keep the chord's middle split.
				if (heads < 2 || pending.length < 2 || pending[0]?.doubleStemmed) {
					continue;
				}
				const byLine = pending
					.map((item) => ({
						item,
						line: item.line,
					}))
					.filter(
						(entry): entry is { item: PendingTie; line: number } =>
							entry.line !== undefined,
					)
					.sort((a, b) => a.line - b.line);
				const seconds: number[] = [];
				for (let i = 0; i < byLine.length - 1; i++) {
					const low = byLine[i];
					const high = byLine[i + 1];
					if (low && high && Math.abs(high.line - low.line - 0.5) < 0.01) {
						seconds.push(i);
					}
				}
				if (seconds.length === 1) {
					const split = seconds[0] as number;
					byLine.forEach(({ item }, index) => {
						if (!item.tie.orientation) {
							item.direction = index <= split ? 1 : -1;
						}
					});
				}
			}
		}

		// When two crossed double-stemmed voices are both tied over an overlapping span,
		// their normal stem-side directions point towards each other (the lower-pitched
		// up-stem tie curves up into the higher-pitched down-stem tie). Reverse both so
		// the higher tie curves up and the lower tie curves down (Behind Bars p. 67).
		const doubleTies = pendingByChord
			.flatMap(({ pending }) => pending)
			.filter(
				(item) =>
					item.doubleStemmed &&
					item.to !== null &&
					item.right !== undefined &&
					item.row !== undefined &&
					item.line !== undefined,
			);
		const flipCrossed = new Set<PendingTie>();
		for (let i = 0; i < doubleTies.length; i++) {
			const a = doubleTies[i] as PendingTie;
			for (let j = i + 1; j < doubleTies.length; j++) {
				const b = doubleTies[j] as PendingTie;
				if (
					a.row !== b.row ||
					a.voice === b.voice ||
					a.right === undefined ||
					b.right === undefined ||
					a.left >= b.right ||
					b.left >= a.right
				) {
					continue;
				}
				const aLine = a.line as number;
				const bLine = b.line as number;
				if (
					(a.direction === -1 && b.direction === 1 && aLine < bLine) ||
					(a.direction === 1 && b.direction === -1 && aLine > bLine)
				) {
					flipCrossed.add(a);
					flipCrossed.add(b);
				}
			}
		}
		for (const item of flipCrossed) {
			if (!item.tie.orientation && item.direction !== null) {
				item.direction = -item.direction;
			}
		}

		// Keep a tie clear of another part's ledger lines: if its arc would pass
		// between or intersect another voice's ledger lines, curve it the other way
		// when that side is clear (Behind Bars p. 68).
		for (const { heads, pending } of pendingByChord) {
			for (const item of pending) {
				if (
					!item.doubleStemmed ||
					!item.to ||
					item.right === undefined ||
					item.tie.orientation ||
					item.direction === null ||
					item.row === undefined ||
					item.line === undefined
				) {
					continue;
				}
				const stave = item.from.staveNote.getStave();
				if (!stave) {
					continue;
				}
				const space = stave.getSpacingBetweenLines();
				const ledgerBands = otherVoiceLedgerBands(
					voicesByRow?.get(item.row) ?? [],
					item.voice,
					item.from.staveNote,
					item.to.staveNote,
					space,
				);
				if (ledgerBands.length === 0) {
					continue;
				}
				const lengthInSpaces = Math.max(0, (item.right - item.left) / space);
				const hits = (dir: number) => {
					const [min, max] = tieLineBand(
						item.line as number,
						dir,
						heads > 1,
						lengthInSpaces,
					);
					return ledgerBands.some(([lo, hi]) => min <= hi && max >= lo);
				};
				if (hits(item.direction) && !hits(-item.direction)) {
					item.direction = -item.direction;
				}
			}
		}

		// In single-stemmed moving chords, curve a tie away from an added note carrying an
		// accidental on the tie's side when the opposite side is clear (Behind Bars p. 71).
		for (const { pending } of pendingByChord) {
			for (const item of pending) {
				if (
					item.doubleStemmed ||
					!item.to ||
					item.tie.orientation ||
					item.line === undefined
				) {
					continue;
				}
				const to = item.to;
				const stave = to.staveNote.getStave();
				if (!stave || to.staveNote.getKeys().length < 2) {
					continue;
				}
				const dir =
					item.direction ??
					(item.from.staveNote.getStemDirection() === -1 ? -1 : 1);
				const tiedToIndices = new Set(
					pending
						.filter((p) => p.to?.staveNote === to.staveNote)
						.map((p) => p.to?.index as number),
				);
				const space = stave.getSpacingBetweenLines();
				const lengthInSpaces =
					item.row !== undefined && item.right !== undefined
						? Math.max(0, (item.right - item.left) / space)
						: 4;
				if (
					addedAccidentalHitsSide(
						to.staveNote,
						tiedToIndices,
						item.line,
						dir,
						lengthInSpaces,
					) &&
					!addedAccidentalHitsSide(
						to.staveNote,
						tiedToIndices,
						item.line,
						-dir,
						lengthInSpaces,
					)
				) {
					item.direction = -dir;
				}
			}
		}

		// Curve a tie away from a mid-measure clef or key signature when bowing past it on the
		// usual side would take a much deeper arc.
		for (const { heads, pending } of pendingByChord) {
			for (const item of pending) {
				if (item.doubleStemmed || item.tie.orientation || item.tie.placement) {
					continue;
				}
				const trial = this.staveTies(item, wraps, signatures);
				const space =
					item.from.staveNote.getStave()?.getSpacingBetweenLines() ?? 10;
				const dir = item.direction ?? trial[0]?.getDirection() ?? 1;
				const cost = (side: number) =>
					Math.max(
						...trial.map((tie) => {
							const clearance = tie.clearanceIn(side);
							return clearance
								? (clearance.lift + clearance.shift) / space
								: Number.POSITIVE_INFINITY;
						}),
					);
				const usual = cost(dir);
				const margin = heads > 1 ? SIGNATURE_FLIP_CHORD : SIGNATURE_FLIP;
				if (usual > margin && cost(-dir) < usual - margin) {
					item.direction = -dir;
				}
			}
		}

		const ties: StaveTie[] = [];
		for (const { heads, pending } of pendingByChord) {
			// Keep same-direction chord ties at least one stave-space apart: in a second or
			// cluster, an inner line note's tie claims the adjacent space note's space, so the
			// outer tie pushes outward by a space.
			if (heads > 1 && pending.length > 1) {
				for (const dir of [-1, 1] as const) {
					const group = pending
						.filter((item) => item.direction === dir)
						.map((item) => ({
							item,
							line: item.line,
						}))
						.filter(
							(entry): entry is { item: PendingTie; line: number } =>
								entry.line !== undefined,
						)
						.sort((a, b) => (dir < 0 ? a.line - b.line : b.line - a.line));
					let prevEnd: number | null = null;
					for (let idx = 0; idx < group.length; idx++) {
						const { item, line } = group[idx] as {
							item: PendingTie;
							line: number;
						};
						// Downward staff position (up to a constant): matches DashedTie.offHead.
						const pos = -line;
						const base = Number.isInteger(line)
							? TIE_OFF_LINE
							: 0.5 - TIE_OFF_LINE;
						let natural = pos + dir * base;
						// A displaced second's tie curving away from its partner (with room on its
						// tie side) and sharing its direction with an outer tie starts clear of its
						// own head so it sits in the space between the heads and pushes the outer
						// tie clear of its own head.
						const disp =
							item.from.staveNote.noteHeads[
								item.from.index
							]?.getDisplacementX() ?? 0;
						if (idx < group.length - 1 && disp !== 0) {
							const props = item.from.staveNote.getKeyProps();
							const awayFromSecond = props.some(
								(p) => Math.abs(p.line - (line + dir * 0.5)) < 0.01,
							);
							const clearOnTieSide = !props.some(
								(p) => Math.abs(p.line - (line - dir * 0.5)) < 0.01,
							);
							if (
								awayFromSecond &&
								clearOnTieSide &&
								base < TIE_OFF_DISPLACED
							) {
								item.extraOff = TIE_OFF_DISPLACED - base;
								natural = pos + dir * TIE_OFF_DISPLACED;
							}
						}
						if (prevEnd !== null && dir * (natural - prevEnd) < 1) {
							const target: number = prevEnd + dir;
							item.extraOff = dir * (target - (pos + dir * base));
							prevEnd = target;
						} else {
							prevEnd = natural;
						}
					}
				}
			}

			const drawn = pending.map((item) => ({
				line: item.line ?? 0,
				ties: this.staveTies(item, wraps, signatures),
			}));
			this.clearSignatures(drawn);
			ties.push(...drawn.flatMap((item) => item.ties));
		}
		return ties;
	}

	/* The length (px) of an open tie: a laissez-vibrer tie's, cut short of a close neighbour. */
	private openLength(
		note: StaveNote,
		{ incoming, neighbours }: OpenLengthOptions,
	): number {
		const stave = note.getStave();
		const space = stave?.getSpacingBetweenLines() ?? 10;
		const left = note.getNoteHeadBeginX();
		const right = note.getNoteHeadEndX();
		let room = Number.POSITIVE_INFINITY;
		for (const other of neighbours) {
			if (other === note || other.getStave() !== stave || other.isRest()) {
				continue;
			}
			const gap = incoming
				? left - other.getNoteHeadEndX()
				: other.getNoteHeadBeginX() - right;
			if (gap > 0) {
				room = Math.min(room, gap);
			}
		}
		return Math.max(
			TIE_MIN_OPEN * space,
			Math.min(TIE_LV_LENGTH * space, room - OPEN_TIE_GAP * space),
		);
	}

	/*
	 * Bow one chord's ties past the signatures under them, working outward on each side so an
	 * outer tie bows at least as far as the one inside it and the two never cross.
	 */
	private clearSignatures(drawn: { line: number; ties: DashedTie[] }[]): void {
		for (const dir of [-1, 1]) {
			const outward = [...drawn].sort((a, b) => dir * (b.line - a.line));
			const claimed = new Map<number, TieClearance>();
			for (const { ties } of outward) {
				ties.forEach((tie, piece) => {
					if (tie.getDirection() !== dir) {
						return;
					}
					const clearance = widerClearance(
						claimed.get(piece) ?? NO_CLEARANCE,
						tie.clearanceIn(dir) ?? NO_CLEARANCE,
					);
					claimed.set(piece, clearance);
					tie.bowPast(clearance);
				});
			}
		}
	}

	/* The drawable ties of one <tied>: two when it wraps onto a later system, else one. */
	private staveTies(
		{ from, to, incoming, tie, direction, extraOff, openLength }: PendingTie,
		wraps: NonNullable<TieOptions['wraps']>,
		signatures: NonNullable<TieOptions['signatures']>,
	): DashedTie[] {
		let specs: TieNotes[];
		if (to) {
			specs = tieSpecs(
				from.staveNote,
				to.staveNote,
				[from.index],
				[to.index],
				wraps(from.staveNote, to.staveNote),
			);
		} else if (incoming) {
			specs = [
				{
					lastNote: from.staveNote,
					firstIndexes: [from.index],
					lastIndexes: [from.index],
				},
			];
		} else {
			specs = [
				{
					firstNote: from.staveNote,
					firstIndexes: [from.index],
					lastIndexes: [from.index],
					laissezVibrer: openLength,
				},
			];
		}
		return specs.map((spec) => {
			const staves = [spec.firstNote, spec.lastNote]
				.map((note) => note?.getStave())
				.filter((end): end is Stave => end !== undefined);
			// A tie across the staves of a system passes between them, not over a signature.
			const oneRow = new Set(staves.map((end) => end.getY())).size === 1;
			const staveTie = new DashedTie(spec, {
				dash: tie.dash,
				tip: this.appearance.lineWidth('tie tip'),
				// A document's own tie line widths keep vexflow's bows, sized as it asks.
				fit:
					this.appearance.lineWidth('tie tip') === null &&
					this.appearance.lineWidth('tie middle') === null,
				extraOff,
				incomingReach: incoming ? openLength : null,
				signatures: oneRow ? [...new Set(staves)].flatMap(signatures) : [],
				bezier: tie.bezier && {
					start: spec.firstNote ? tie.bezier.start : { x: null, y: null },
					end: spec.lastNote ? tie.bezier.end : { x: null, y: null },
				},
			});
			// A solid tie is the lens between two quadratic bows, cp1 and cp2 off
			// the ends, so it is (cp2 - cp1) / 2 deep at its middle.
			const middle = this.appearance.lineWidth('tie middle');
			if (middle !== null) {
				const options = staveTie.renderOptions;
				options.cp1 = options.cp2 - 2 * middle;
				options.cp1Short = options.cp2Short - 2 * middle;
			}
			if (direction !== null) {
				staveTie.setDirection(direction);
			}
			if (tie.color) {
				staveTie.setStyle({
					fillStyle: tie.color,
					strokeStyle: tie.color,
				});
			}
			return staveTie;
		});
	}

	/*
	 * Open laissez-vibrer ties (<tied type="let-ring"/>) on a tablature stave: one short arc
	 * extending to the right of each ringing fret, bowing outward by string position in a chord
	 * (upper strings up, lower/middle strings down) and down by default on a single note.
	 */
	buildTabLetRing(
		chords: Chord[],
		byTabLead: Map<Note, TabNote>,
		scope: SpanScope = WHOLE_SCORE,
	): DashedTie[] {
		const ties: DashedTie[] = [];
		const tipWidth = this.appearance.lineWidth('tie tip');
		const middleWidth = this.appearance.lineWidth('tie middle');
		const fit = tipWidth === null && middleWidth === null;

		for (const chord of chords) {
			const tabNote = byTabLead.get(chord.lead);
			if (!tabNote) {
				continue;
			}
			const positions = tabNote.getPositions();
			if (positions.length === 0) {
				continue;
			}
			// Rank positions from top string (smallest str) to bottom string (largest str) so
			// chord l.v. ties mirror standard notation: upper half bows up, lower half down.
			const order = Array.from({ length: positions.length }, (_, i) => i).sort(
				(a, b) =>
					Number(positions[a]?.str ?? a) - Number(positions[b]?.str ?? b),
			);
			const stringRank = new Array<number>(positions.length);
			order.forEach((posIndex, rank) => {
				stringRank[posIndex] = rank;
			});
			const struckNotes = chord.notes.filter(
				(n) => !n.ties.some((tie) => tie.tieType === 'stop'),
			);
			const mappedNotes = struckNotes.length > 0 ? struckNotes : chord.notes;
			const space = tabNote.getStave()?.getSpacingBetweenLines() ?? 13;

			for (const note of chord.notes) {
				const letRingTies = this.connectors
					.tiesOf(note)
					.filter((tie) => tie.letRing);
				if (letRingTies.length === 0 || !scope.ownsOpen(note)) {
					continue;
				}
				const byString =
					note.string != null
						? positions.findIndex((pos) => Number(pos.str) === note.string)
						: -1;
				const fallbackIndex = mappedNotes.indexOf(note);
				let posIndex = byString;
				if (
					posIndex < 0 &&
					fallbackIndex >= 0 &&
					fallbackIndex < positions.length
				) {
					posIndex = fallbackIndex;
				}
				if (posIndex < 0) {
					continue;
				}
				let defaultDir = 1;
				if (
					positions.length > 1 &&
					(stringRank[posIndex] ?? posIndex) < (positions.length - 1) / 2
				) {
					defaultDir = -1;
				}

				for (const tie of letRingTies) {
					let direction = defaultDir;
					if (tie.orientation === 'over') {
						direction = -1;
					} else if (tie.orientation === 'under') {
						direction = 1;
					} else if (tie.placement === 'above') {
						direction = -1;
					} else if (tie.placement === 'below') {
						direction = 1;
					}
					const staveTie = new DashedTie(
						{
							firstNote: tabNote,
							firstIndexes: [posIndex],
							lastIndexes: [posIndex],
							laissezVibrer: TAB_LV_LENGTH * space,
						},
						{
							dash: tie.dash,
							tip: tipWidth,
							fit,
						},
					);
					if (middleWidth !== null) {
						const options = staveTie.renderOptions;
						options.cp1 = options.cp2 - 2 * middleWidth;
						options.cp1Short = options.cp2Short - 2 * middleWidth;
					}
					staveTie.setDirection(direction);
					if (tie.color) {
						staveTie.setStyle({
							fillStyle: tie.color,
							strokeStyle: tie.color,
						});
					}
					ties.push(staveTie);
				}
			}
		}
		return ties;
	}
}
