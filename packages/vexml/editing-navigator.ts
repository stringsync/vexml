import type { Measure, Note, Part } from '@stringsync/mdom';
import { ChordNoteOrder } from './chord-note-order';
import type { EditingLayout } from './editing-layout';
import type {
	EditingBarline,
	EditingSession,
	EditingStructuralTarget,
	EditingVoice,
	SelectionOptions,
} from './editing-session';

/** Boundary for vertical/voice navigation: `'part'` clamps to the current part and system; `'score'` crosses parts and systems. */
export type EditingVerticalBoundary = 'part' | 'score';

export interface EditingNavigation {
	unit: 'note' | 'measure' | 'voice' | 'chordPitch' | 'vertical';
	direction: -1 | 1;
	boundary?: EditingVerticalBoundary;
}

/** Resolves musical targets, independent of keys, pixels, playback and mutation history. */
export class EditingNavigator {
	private readonly chordOrder = new ChordNoteOrder();
	constructor(
		private readonly editor: EditingSession,
		private readonly layout?: EditingLayout,
	) {}

	move(move: EditingNavigation, opts: SelectionOptions = {}): boolean {
		const structural = this.editor.getStructuralFocus();
		if (structural) {
			return this.moveStructural(structural, move, opts);
		}
		const focus = this.editor.getFocus();
		let target: Note | undefined;
		const boundary = move.boundary ?? 'part';
		switch (move.unit) {
			case 'note':
				target = this.nextNote(move.direction);
				break;
			case 'measure':
				target = focus
					? this.nextMeasure(focus, move.direction)
					: this.nextNote(move.direction);
				break;
			case 'voice':
				target = focus
					? this.nextVoice(focus, move.direction, boundary)
					: undefined;
				break;
			case 'vertical':
				target = this.nextVertical(focus, move.direction, boundary);
				break;
			case 'chordPitch':
				target = focus ? this.nextPitch(focus, move.direction) : undefined;
				break;
		}
		if (
			!target ||
			target === focus ||
			(opts.extend && !this.editor.canExtendTo(target))
		) {
			return false;
		}
		this.editor.select(target, opts);
		return true;
	}

	/** Select an explicit chord from the side approached by a vertical gesture. */
	selectChordEdge(note: Note, edge: 'top' | 'bottom'): boolean {
		const notes = this.chordOrder.of(note);
		const target = edge === 'top' ? notes[0] : notes.at(-1);
		if (!target) {
			return false;
		}
		this.editor.select(target);
		return true;
	}

	selectVoice(voice: EditingVoice): boolean {
		const available = this.editor
			.getVoices()
			.find(
				(candidate) =>
					candidate.part === voice.part && candidate.voice === voice.voice,
			);
		if (!available) {
			return false;
		}
		const notes = this.notes(available);
		const target = this.closest(notes, this.editor.getFocus());
		if (!target) {
			return false;
		}
		this.editor.select(target);
		return true;
	}

	/** A measure steps through its part, empty bars included, extending from the anchor;
	 * a barline steps through its part's barlines; vertical moves change part at the same bar. */
	private moveStructural(
		focus: EditingStructuralTarget,
		move: EditingNavigation,
		opts: SelectionOptions,
	): boolean {
		const vertical = move.unit === 'vertical' || move.unit === 'voice';
		if (move.unit === 'chordPitch' || (vertical && opts.extend)) {
			return false;
		}
		const measure = this.isBarline(focus) ? focus.measure : focus;
		if (vertical) {
			const parts = this.editor.document.score.parts;
			const part = parts[parts.indexOf(measure.part) + move.direction];
			const target = part?.measures[measure.index];
			if (!target) {
				return false;
			}
			if (this.isBarline(focus)) {
				this.editor.selectBarline({
					measure: target,
					location: focus.location,
					barline: null,
				});
			} else {
				this.editor.selectMeasure(target);
			}
			return true;
		}
		if (this.isBarline(focus)) {
			const barlines = this.barlines(measure);
			const at = barlines.findIndex(
				(barline) =>
					barline.measure === focus.measure &&
					barline.location === focus.location &&
					barline.barline === focus.barline,
			);
			const target = barlines[at + move.direction];
			if (at < 0 || !target) {
				return false;
			}
			this.editor.selectBarline(target);
			return true;
		}
		const target = measure.part.measures[measure.index + move.direction];
		if (!target) {
			return false;
		}
		this.editor.selectMeasure(target, opts);
		return true;
	}

	/** A part's barlines in written order: each measure's explicit left and middle ones, then
	 * its right edge, explicit or implicit. */
	private barlines(measure: Measure): EditingBarline[] {
		return measure.part.measures.flatMap((candidate) => {
			const explicit = (location: string) =>
				candidate.barlines.filter((barline) => barline.location === location);
			return [
				...explicit('left').map((barline) => ({
					measure: candidate,
					location: 'left' as const,
					barline,
				})),
				...explicit('middle')
					.sort((a, b) => (a.measureBeat ?? 0) - (b.measureBeat ?? 0))
					.map((barline) => ({
						measure: candidate,
						location: 'middle' as const,
						barline,
					})),
				{
					measure: candidate,
					location: 'right' as const,
					barline: explicit('right')[0] ?? null,
				},
			];
		});
	}

	private isBarline(target: EditingStructuralTarget): target is EditingBarline {
		return 'barline' in target;
	}

	private notes(voice: EditingVoice, measures = voice.part.measures): Note[] {
		return measures.flatMap((measure) =>
			measure.chords
				.filter(
					(chord) =>
						chord.lead.part === voice.part && chord.lead.voice === voice.voice,
				)
				.map((chord) => chord.lead),
		);
	}

	private nextNote(direction: -1 | 1): Note | undefined {
		const focus = this.editor.getFocus();
		const voice = focus
			? { part: focus.part, voice: focus.voice }
			: this.editor.getActiveVoice();
		if (!voice) {
			return undefined;
		}
		const chords = voice.part.measures.flatMap((measure) =>
			measure.chords.filter((chord) => chord.lead.voice === voice.voice),
		);
		if (!focus) {
			return (direction === 1 ? chords[0] : chords.at(-1))?.lead;
		}
		const at = chords.findIndex((chord) => chord.notes.includes(focus));
		return chords[at + direction]?.lead;
	}

	private nextMeasure(focus: Note, direction: -1 | 1): Note | undefined {
		const measures = focus.part.measures;
		for (
			let index = focus.measure.index + direction;
			index >= 0 && index < measures.length;
			index += direction
		) {
			const target = measures[index]?.chords.find(
				(chord) => chord.lead.voice === focus.voice,
			)?.lead;
			if (target) {
				return target;
			}
		}
		return undefined;
	}

	private nextVoice(
		focus: Note,
		direction: -1 | 1,
		boundary: EditingVerticalBoundary = 'part',
	): Note | undefined {
		const partFilter = boundary === 'part' ? focus.part : undefined;
		const systems = this.layout?.getSystems();
		if (!systems) {
			const voices = this.editor
				.getVoices()
				.filter((voice) => !partFilter || voice.part === partFilter);
			const at = voices.findIndex(
				(voice) => voice.part === focus.part && voice.voice === focus.voice,
			);
			if (at < 0) {
				return undefined;
			}
			const groups = voices.map((voice) => this.notes(voice));
			return this.pickAdjacentGroup(groups, at, direction, focus);
		}
		const index = systems.findIndex((measures) =>
			measures.includes(focus.measure),
		);
		const system = systems[index];
		if (!system) {
			return undefined;
		}
		const groups = this.groups(system, partFilter);
		const at = groups.findIndex((notes) =>
			notes.some(
				(note) => note.part === focus.part && note.voice === focus.voice,
			),
		);
		if (at < 0) {
			return undefined;
		}
		const inSystem = this.pickAdjacentGroup(groups, at, direction, focus);
		if (inSystem) {
			return inSystem;
		}
		if (boundary !== 'score') {
			return undefined;
		}
		for (
			let next = index + direction;
			next >= 0 && next < systems.length;
			next += direction
		) {
			const measures = systems[next];
			if (!measures) {
				continue;
			}
			const nextGroups = this.groups(measures);
			const target =
				direction === 1 ? nextGroups[0]?.[0] : nextGroups.at(-1)?.at(-1);
			if (target) {
				return target;
			}
		}
		return undefined;
	}

	/** Prefer the nearest voice in `direction` that has a note or rest in `focus.measure`,
	 * falling back to the immediately adjacent populated voice in the same scope. */
	private pickAdjacentGroup(
		groups: readonly (readonly Note[])[],
		at: number,
		direction: -1 | 1,
		focus: Note,
	): Note | undefined {
		for (let i = at + direction; i >= 0 && i < groups.length; i += direction) {
			const group = groups[i];
			if (group?.some((note) => note.measure.index === focus.measure.index)) {
				return this.closest(group, focus);
			}
		}
		for (let i = at + direction; i >= 0 && i < groups.length; i += direction) {
			const group = groups[i];
			if (group && group.length > 0) {
				return this.closest(group, focus);
			}
		}
		return undefined;
	}

	private groups(measures: readonly Measure[], part?: Part): Note[][] {
		return this.editor
			.getVoices()
			.filter((voice) => !part || voice.part === part)
			.map((voice) => this.notes(voice, [...measures]))
			.filter((notes) => notes.length > 0);
	}

	private closest(
		notes: readonly Note[],
		focus: Note | null,
	): Note | undefined {
		if (!focus) {
			return notes[0];
		}
		return [...notes].sort(
			(a, b) =>
				Math.abs(a.measure.index - focus.measure.index) -
					Math.abs(b.measure.index - focus.measure.index) ||
				Math.abs((a.measureBeat ?? 0) - (focus.measureBeat ?? 0)) -
					Math.abs((b.measureBeat ?? 0) - (focus.measureBeat ?? 0)),
		)[0];
	}

	/** Visit every chord member before leaving its voice. Enter the next chord
	 * from above when descending and below when ascending. */
	private nextVertical(
		focus: Note | null,
		direction: -1 | 1,
		boundary: EditingVerticalBoundary = 'part',
	): Note | undefined {
		if (!focus) {
			const initial = this.nextNote(direction);
			const notes = initial ? this.chordOrder.of(initial) : [];
			return direction === 1 ? notes[0] : notes.at(-1);
		}
		const notes = this.chordOrder.of(focus);
		const at = notes.indexOf(focus);
		const adjacent = notes[at + direction];
		if (at >= 0 && adjacent) {
			return adjacent;
		}
		const voice = this.nextVoice(focus, direction, boundary);
		if (!voice) {
			return undefined;
		}
		const entering = this.chordOrder.of(voice);
		return direction === 1 ? entering[0] : entering.at(-1);
	}

	private nextPitch(focus: Note, direction: -1 | 1): Note | undefined {
		const chord = focus.measure.chords.find((chord) =>
			chord.notes.includes(focus),
		);
		const notes = (chord?.notes ?? [])
			.filter((note) => note.pitch !== null)
			.sort((a, b) => this.pitchNumber(a) - this.pitchNumber(b));
		const at = notes.indexOf(focus);
		return at < 0 ? undefined : notes[at + direction];
	}

	private pitchNumber(note: Note): number {
		const pitch = note.pitch;
		const semitones: Record<string, number> = {
			C: 0,
			D: 2,
			E: 4,
			F: 5,
			G: 7,
			A: 9,
			B: 11,
		};
		return pitch
			? pitch.octave * 12 + (semitones[pitch.step] ?? 0) + pitch.alter
			: 0;
	}
}
