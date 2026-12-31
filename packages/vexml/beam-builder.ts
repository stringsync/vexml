import type { BeamRun, Note } from '@stringsync/mdom';
import { type Beam, type StaveNote, Stem, type TabNote } from 'vexflow/core';
import type { Appearance } from './appearance';
import { DEFAULT_BEAM_WIDTH, QUARTER_NOTE_TICKS } from './constants';
import { type BeamFan, FeatheredBeam } from './feathered-beam';
import { InvisibleStaveNote } from './invisible-stave-note';
import { staffMiddleLine } from './middle-line-stem';
import { NoteheadArticulation } from './notehead-articulation';
import { colorOf, type ScoreReader } from './score-reader';
import { type BeamHookDirection, SpacedBeam } from './spaced-beam';

export type BeamOptions = {
	defaultStem?: 'up' | 'down';
	/* Number of visible staff lines on the stave hosting this beam (1–5; default 5). */
	staffLines?: number;
	/** Keep each note's already-settled stem direction (e.g. double-stemmed cross-staff beams). */
	preserveStems?: boolean;
	/** Force a horizontal outer beam when a single-sided cross-staff beam is rendered in `'outer'` mode. */
	flatCrossStaff?: boolean;
	/* Overrides what a lead resolves to, for a chord split across two staves: it drew one
	 * StaveNote per staff and only one of them is reachable through `byLead`, so the caller
	 * supplies the whole set, already ordered the way the beam should run through them. */
	notesByLead?: Map<Note, StaveNote[]>;
	/* Stave row index for each StaveNote (top staff = 0), used to check whether a beam's
	 * beam-side notes stay on one stave or cross staves. */
	rowOf?: ReadonlyMap<StaveNote, number>;
};

/* Builds the beams of beam groups, to the document's beam widths. */
export class BeamBuilder {
	constructor(
		private readonly reader: ScoreReader,
		private readonly appearance: Appearance,
	) {}

	/*
	 * Beams: map each beam group's notes to their StaveNotes. Built before formatting
	 * so the beamed notes drop their flags.
	 */
	build(
		groups: BeamRun[],
		byLead: Map<Note, StaveNote>,
		opts: BeamOptions = {},
	): Beam[] {
		const {
			defaultStem,
			preserveStems,
			flatCrossStaff,
			notesByLead,
			rowOf,
			staffLines = 5,
		} = opts;
		const beams: Beam[] = [];
		for (const group of groups) {
			const pairs = group.notes
				// Grace notes are beamed by their own GraceNoteGroup; they live in byLead
				// only for slur resolution, so skip them here to avoid a second, conflicting
				// auto-stemmed beam drawn over the ornament.
				// Hidden notes (print-object="no" or notes replaced by a <beat-repeat>/<slash>
				// sign) draw no noteheads or stems, so skip them too: otherwise vexflow's Beam
				// draws empty stems and beam bars over the replaced beat.
				.filter((note) => !note.isGrace)
				.flatMap((mdomNote) =>
					(notesByLead?.get(mdomNote) ?? [byLead.get(mdomNote)]).map(
						(staveNote) => ({ mdomNote, staveNote }),
					),
				)
				.filter(
					(pair): pair is { mdomNote: Note; staveNote: StaveNote } =>
						pair.staveNote !== undefined &&
						!(pair.staveNote instanceof InvisibleStaveNote),
				);
			const notes = pairs.map((pair) => pair.staveNote);
			// VexFlow Beam only accepts notes shorter than a quarter note; half and quarter notes
			// carrying <beam> elements (such as two-note tremolos) are rendered by TremoloBuilder.
			if (
				notes.length > 1 &&
				notes.every((note) => note.getIntrinsicTicks() < QUARTER_NOTE_TICKS)
			) {
				// auto_stem=true picks one direction for the whole group (notes' own
				// autoStem would conflict). But explicit <stem>s (e.g. voice separation)
				// and a multi-voice default direction must stand, so only auto-stem when
				// neither applies.
				// The translator builds such a group already stemmed the beam's way, so the Beam
				// only has to re-stem (rebuilding every notehead, and dropping slash heads) when
				// it didn't.
				const targetStem = beamStem(notes, staffLines);
				const autoStem =
					!defaultStem &&
					!preserveStems &&
					pairs.every(({ mdomNote }) => !mdomNote.stem) &&
					!notes.every((note) => note.getStemDirection() === targetStem);
				// vexflow's own auto-stem sums distances, so the majority rule stems the notes
				// here and the beam keeps their direction.
				if (autoStem) {
					for (const note of notes) {
						note.setStemDirection(targetStem, true);
					}
				} else {
					// Align any un-stemmed rest inside the beam to the pitched notes' shared
					// direction so it never splits the beam into a fake kneed beam.
					const pitchedDirs = new Set(
						notes
							.filter((note) => !note.isRest())
							.map((note) => note.getStemDirection()),
					);
					if (pitchedDirs.size === 1) {
						const [shared] = pitchedDirs;
						if (shared !== undefined) {
							for (const note of group.notes) {
								if (note.isRest && !note.stem) {
									const restNote = byLead.get(note);
									if (restNote && restNote.getStemDirection() !== shared) {
										restNote.setStemDirection(shared, true);
									}
								}
							}
						}
					}
				}
				const collapsed =
					!preserveStems &&
					collapseCrampedKneed(notes, defaultStem, staffLines, rowOf);
				const beam = this.beamOf(notes, false, fanOf(group, this.reader));
				const hooks = hooksOf(pairs, this.reader);
				if (hooks.size > 0) {
					beam.setHooks(hooks);
				}
				const beamColor = group.notes
					.flatMap((note) => note.childrenNamed('beam'))
					.map((el) => colorOf(el))
					.find((c): c is string => c !== null);
				if (beamColor) {
					beam.setStyle({ fillStyle: beamColor, strokeStyle: beamColor });
				}
				// Behind Bars p. 165: when a beam extends across outer rests (or a rest inside
				// a beam explicitly carries a <stem>), draw short stemlets from the beam
				// stopping short of each rest.
				const hasStemletRest =
					(notes[0]?.isRest() ?? false) ||
					(notes.at(-1)?.isRest() ?? false) ||
					group.notes.some(
						(note) =>
							note.isRest && (note.stem === 'up' || note.stem === 'down'),
					);
				if (hasStemletRest) {
					beam.renderOptions.showStemlets = true;
				}
				beam.renderOptions.beamWidth =
					this.appearance.lineWidth('beam') ?? DEFAULT_BEAM_WIDTH;
				// A fractional beam is as long as a notehead (Gould, p. 17); vexflow's default is
				// a fixed 10px, shorter than a head.
				const head = notes[0]?.getGlyphWidth();
				if (head) {
					beam.renderOptions.partialBeamLength = head;
				}
				// The beam just settled stem directions; re-pin articulations placed
				// against each note's pre-beam direction onto the notehead side.
				if (autoStem || collapsed) {
					notes.forEach((note) => {
						this.reorientArticulations(note);
					});
				}
				// vexflow's flat beam averages stem tips as if all stemmed one way, which parks a
				// beam of opposing written stems (across staves) past its outermost tip.
				const opposed = notes.some(
					(note) => note.getStemDirection() !== notes[0]?.getStemDirection(),
				);
				if (
					!opposed &&
					(flatCrossStaff || this.isFlatBeam(group, byLead, notesByLead, rowOf))
				) {
					beam.renderOptions.flatBeams = true;
					// vexflow parks a flat beam at the group's *average* stem tip, so a group
					// spanning a wide range leaves the note closest to the beam with a stub of
					// a stem. Raise vexflow's floor (default 15) for three or more beams so the
					// innermost beam stays a standard stem from the notehead; one- and two-beam
					// horizontal stems are sized in SpacedBeam.calculateFlatSlope (Gould pp. 18-19).
					beam.renderOptions.minFlatBeamOffset =
						Stem.HEIGHT - beam.levelDistance();
				}
				const breaks = secondaryBreaksOf(pairs, this.reader);
				if (breaks.size > 0) {
					beam.breakSecondaryLevelsAt(breaks);
				}
				beams.push(beam);
			}
		}
		return beams;
	}

	/*
	 * Flat rhythm beams for tablature notes when tabStemPlacement is enabled. Built before
	 * formatting so beamed TabNotes drop their flags, and always horizontal outside the
	 * TAB staff in each note's already-configured stem direction.
	 */
	buildTab(groups: BeamRun[], byTabLead: Map<Note, TabNote>): Beam[] {
		const beams: Beam[] = [];
		const distance = this.appearance.distance('beam');
		const beamWidth = this.appearance.lineWidth('beam') ?? DEFAULT_BEAM_WIDTH;
		for (const group of groups) {
			const pairs = group.notes
				// A hidden stemless note doesn't split its run (see ScoreReader.beamRuns), but the
				// beam would still draw it a stem.
				.filter((note) => !note.isGrace && note.stem !== 'none')
				.map((mdomNote) => ({ mdomNote, tabNote: byTabLead.get(mdomNote) }))
				.filter(
					(pair): pair is { mdomNote: Note; tabNote: TabNote } =>
						pair.tabNote !== undefined,
				);
			const notes = pairs.map((pair) => pair.tabNote);
			if (
				notes.length > 1 &&
				notes.every((note) => note.getIntrinsicTicks() < QUARTER_NOTE_TICKS)
			) {
				const beam = new SpacedBeam(notes, false).setDistance(distance);
				beam.renderOptions.flatBeams = true;
				beam.renderOptions.beamWidth = beamWidth;
				const hooks = hooksOf(pairs, this.reader);
				if (hooks.size > 0) {
					beam.setHooks(hooks);
				}
				const beamColor = group.notes
					.flatMap((note) => note.childrenNamed('beam'))
					.map((el) => colorOf(el))
					.find((c): c is string => c !== null);
				if (beamColor) {
					beam.setStyle({ fillStyle: beamColor, strokeStyle: beamColor });
				}
				const breaks = secondaryBreaksOf(pairs, this.reader);
				if (breaks.size > 0) {
					beam.breakSecondaryLevelsAt(breaks);
				}
				beams.push(beam);
			}
		}
		return beams;
	}

	/* The beam for one group: feathered when it fans, otherwise SpacedBeam so flat-beam
	 * stem lengths follow Gould and any document beam distance applies. */
	private beamOf(
		notes: StaveNote[],
		autoStem: boolean,
		fan: BeamFan | null,
	): SpacedBeam {
		const distance = this.appearance.distance('beam');
		if (fan) {
			return new FeatheredBeam(notes, autoStem, fan).setDistance(distance);
		}
		return new SpacedBeam(notes, autoStem).setDistance(distance);
	}

	/*
	 * Beam slope follows the notes nearest the beam (Gould, Behind Bars pp. 22-24): the beam
	 * slants with the interval between its outer notes, whatever the inner notes do, and is
	 * horizontal only when
	 * - the outer notes sit on the same line,
	 * - an inner note lies nearer the beam than both outer notes (a concave group),
	 * - the notes repeat a pattern, each step reversing the last, or
	 * - two pitches share the group and the odd end note is the one furthest from the beam.
	 * A convex group (inner notes further from the beam) therefore slopes.
	 *
	 * A chord counts by its note nearest the beam: its top note under a beam above (stems
	 * up), its bottom note under a beam below. Rests and grace notes are excluded: a rest
	 * under a beam sits at a fixed staff position that has nothing to do with the melodic
	 * contour, and graces beam on their own. vexflow's own slope search (capped at +-0.25)
	 * still shapes the slanted case.
	 */
	private isFlatBeam(
		group: BeamRun,
		byLead: Map<Note, StaveNote>,
		notesByLead?: Map<Note, StaveNote[]>,
		rowOf?: ReadonlyMap<StaveNote, number>,
	): boolean {
		const leads = group.notes.filter((note) => !note.isGrace && !note.isRest);
		const firstNote = leads
			.map((lead) => notesByLead?.get(lead)?.[0] ?? byLead.get(lead))
			.find((note): note is StaveNote => note !== undefined);
		const up = firstNote?.getStemDirection() !== Stem.DOWN;
		const events = leads
			.map((note) => {
				const halves = notesByLead?.get(note);
				if (halves && halves.length > 0) {
					return up ? halves[0] : halves.at(-1);
				}
				return byLead.get(note);
			})
			.filter((note): note is StaveNote => note !== undefined);
		if (events.length < 2) {
			return false;
		}
		if (rowOf && notesByLead && notesByLead.size > 0) {
			const rows = new Set(
				events
					.map((note) => rowOf.get(note))
					.filter((r): r is number => r !== undefined),
			);
			if (rows.size > 1) {
				return false;
			}
		}
		// vexflow's `line` counts upward from the bottom stave line, so a higher pitch is
		// a larger number. Flip it so a larger number is nearer the beam.
		const near = events.map((note) => {
			const lines = note.getKeyProps().map((key) => key.line);
			return up ? Math.max(...lines) : -Math.min(...lines);
		});
		const first = near[0];
		const last = near.at(-1);
		if (first === undefined || last === undefined || first === last) {
			return true;
		}
		const inner = near.slice(1, -1);
		if (inner.some((line) => line > Math.max(first, last))) {
			return true;
		}
		const steps = near
			.slice(1)
			.map((line, i) => Math.sign(line - (near[i] ?? 0)));
		if (
			steps.length >= 3 &&
			steps.every(
				(step, i) => step !== 0 && (i === 0 || step === -(steps[i - 1] ?? 0)),
			)
		) {
			return true;
		}
		// Two pitches, the odd end note furthest from the beam.
		const pitches = new Set(near);
		if (pitches.size === 2 && inner.length > 0) {
			const far = Math.min(first, last);
			const oddFirst = inner.every((line) => line === last);
			const oddLast = inner.every((line) => line === first);
			return (oddFirst && first === far) || (oddLast && last === far);
		}
		return false;
	}

	/*
	 * A Beam reassigns one stem direction across its group, which can flip a note's
	 * direction after addArticulations already placed its marks on the old side. Re-pin
	 * each notehead-side articulation to the now-final stem direction. Fermatas (a@a/a@u)
	 * keep their fixed side, so leave them alone.
	 */
	private reorientArticulations(staveNote: StaveNote): void {
		for (const mod of staveNote.getModifiers()) {
			if (mod instanceof NoteheadArticulation) {
				mod.setSide(staveNote);
			}
		}
	}
}

/*
 * The direction a beam group stems (Gould, p. 24): the side with more noteheads sets it, unless
 * a minority note lies at least 1½ spaces further from the middle line than the majority's
 * furthest, when the minority's side does. With as many either side, vexflow's rule stands: the
 * summed distance from the middle line decides, down when they sit on or above it on balance.
 */
const FAR_MINORITY = 1.5;

/*
 * Behind Bars p. 26: a same-staff beam between opposite stems requires at least 2½ stave-spaces
 * per stem on both sides of the beam stack. When explicit written stems oppose across a narrower
 * gap, collapse the group to one stem direction (majority written stem, breaking ties with the
 * voice default and then staff position) so no notehead is crushed into the beam.
 */
function collapseCrampedKneed(
	notes: readonly StaveNote[],
	defaultStem: 'up' | 'down' | undefined,
	staffLines: number,
	rowOf: ReadonlyMap<StaveNote, number> | undefined,
): boolean {
	if (rowOf) {
		const rows = new Set(
			notes
				.map((note) => rowOf.get(note))
				.filter((row): row is number => row !== undefined),
		);
		if (rows.size > 1) {
			return false;
		}
	}
	const pitched = notes.filter((note) => !note.isRest());
	let upCount = 0;
	let downCount = 0;
	let maxUpLine = -Infinity;
	let minDownLine = Infinity;
	let beamCount = 1;
	for (const note of pitched) {
		const lines = note.getKeyProps().map((key) => key.line);
		if (lines.length === 0) {
			continue;
		}
		beamCount = Math.max(beamCount, note.getGlyphProps().beamCount);
		if (note.getStemDirection() === Stem.DOWN) {
			downCount++;
			minDownLine = Math.min(minDownLine, ...lines);
		} else {
			upCount++;
			maxUpLine = Math.max(maxUpLine, ...lines);
		}
	}
	if (upCount === 0 || downCount === 0) {
		return false;
	}
	const minGapSpaces = 5 + 0.5 + (beamCount - 1) * 0.75;
	if (minDownLine - maxUpLine >= minGapSpaces) {
		return false;
	}
	let unified: number;
	if (downCount !== upCount) {
		unified = downCount > upCount ? Stem.DOWN : Stem.UP;
	} else if (defaultStem === 'down') {
		unified = Stem.DOWN;
	} else if (defaultStem === 'up') {
		unified = Stem.UP;
	} else {
		unified = beamStem(notes, staffLines);
	}
	for (const note of notes) {
		if (note.getStemDirection() !== unified) {
			note.setStemDirection(unified, true);
		}
	}
	return true;
}

function beamStem(notes: readonly StaveNote[], staffLines = 5): number {
	if (staffLines === 1) {
		return Stem.UP;
	}
	const middleLine = staffMiddleLine(staffLines);
	let sum = 0;
	let above = 0;
	let below = 0;
	let aboveFar = 0;
	let belowFar = 0;
	for (const note of notes) {
		if (note.isRest()) {
			continue;
		}
		for (const props of note.getKeyProps()) {
			const offset = props.line - middleLine;
			sum += offset;
			if (offset > 0) {
				above++;
				aboveFar = Math.max(aboveFar, offset);
			} else if (offset < 0) {
				below++;
				belowFar = Math.max(belowFar, -offset);
			}
		}
	}
	if (above !== below) {
		const aboveMajor = above > below;
		const major = aboveMajor ? aboveFar : belowFar;
		const minor = aboveMajor ? belowFar : aboveFar;
		const minorityWins = minor - major >= FAR_MINORITY;
		return aboveMajor !== minorityWins ? Stem.DOWN : Stem.UP;
	}
	return sum >= 0 ? Stem.DOWN : Stem.UP;
}

// MusicXML beam level number -> VexFlow getBeamLines duration threshold.
const HOOK_LEVEL_DURATION: Record<string, string> = {
	'2': '8',
	'3': '16',
	'4': '32',
	'5': '64',
	'6': '128',
	'7': '256',
	'8': '512',
};

/* Each note after which a secondary level stops mid-group, with the lowest level that stops:
 * a `<beam number="3">end</beam>` beside `<beam number="2">continue</beam>` breaks only
 * level 3 and up. */
function secondaryBreaksOf(
	pairs: readonly { mdomNote: Note }[],
	reader: ScoreReader,
): Map<number, number> {
	const breaks = new Map<number, number>();
	pairs.forEach(({ mdomNote }, index) => {
		if (index === pairs.length - 1 || mdomNote === pairs[index + 1]?.mdomNote) {
			return;
		}
		const levels = reader
			.beamsOf(mdomNote)
			.filter((beam) => beam.number !== '1' && beam.text === 'end')
			.map((beam) => Number.parseInt(beam.number, 10))
			.filter((level) => level >= 2);
		if (levels.length > 0) {
			breaks.set(index, Math.min(...levels));
		}
	});
	return breaks;
}

function hooksOf(
	pairs: readonly { mdomNote: Note }[],
	reader: ScoreReader,
): Map<string, BeamHookDirection> {
	const hooks = new Map<string, BeamHookDirection>();
	pairs.forEach(({ mdomNote }, index) => {
		for (const beam of reader.beamsOf(mdomNote)) {
			const duration = HOOK_LEVEL_DURATION[beam.number];
			if (!duration) {
				continue;
			}
			if (beam.text === 'forward hook') {
				hooks.set(`${duration}:${index}`, 'forward');
			} else if (beam.text === 'backward hook') {
				hooks.set(`${duration}:${index}`, 'backward');
			}
		}
	});
	return hooks;
}

function fanOf(group: BeamRun, reader: ScoreReader): BeamFan | null {
	for (const note of group.notes) {
		for (const beam of reader.beamsOf(note)) {
			const fan = beam.getAttribute('fan');
			if (fan === 'accel' || fan === 'rit') {
				return fan;
			}
		}
	}
	return null;
}
