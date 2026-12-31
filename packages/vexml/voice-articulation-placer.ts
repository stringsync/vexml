import {
	GraceNoteGroup,
	Modifier,
	StaveNote,
	Stem,
	type Tickable,
} from 'vexflow/core';
import { FingeringAnnotation } from './fingering-annotation';
import { NoteheadArticulation } from './notehead-articulation';
import { StaveArticulation } from './stave-articulation';
import { StaveOrnament } from './stave-ornament';
import { StringNumberAnnotation } from './string-number-annotation';

/*
 * Moves a notehead-side articulation to the stem side when another voice on the stave
 * strikes a note on the mark's side at the same moment, places an unplaced lower-voice
 * ornament below the stave (Behind Bars p. 135), inverts a lower-voice default fermata, on a
 * note or a rest, below the stave in double-stemmed writing (Behind Bars p. 189), and routes unplaced
 * lower-voice fingerings, string designations, open-string marks, and left-hand pizzicato
 * `+` signs below the stave (Behind Bars pp. 309, 394–395, 412).
 *
 * With two voices on a stave the upper one stems up, so its accents and staccatos fall
 * below its noteheads, into the lower voice. A lower note struck on the same beat buries the
 * mark in its noteheads: the accent is drawn but can't be seen. Distance doesn't save it,
 * since vexflow pushes a notehead-side mark out past the stave lines, where the other voice's
 * notes sit. Past the stem tip it reads clearly. A mark whose other voice rests (or sits on
 * the stem side) stays where the single-voice rule puts it.
 */
export class VoiceArticulationPlacer {
	/*
	 * `defaultStems` is parallel to `voices`: the side each voice takes on the stave. A rest
	 * has no stem of its own to read, so a voice of rests alone is upper or lower by this.
	 */
	place(
		voices: ReadonlyArray<{ getTickables(): Tickable[] }>,
		defaultStems: readonly ('up' | 'down' | undefined)[] = [],
	): void {
		if (voices.length < 2) {
			return;
		}
		const onsets = voices.map((voice) => this.onsets(voice.getTickables()));
		this.invertRestFermatas(voices, onsets, defaultStems);
		onsets.forEach((notes, voiceIndex) => {
			const hasOtherVoice = onsets.some(
				(other, index) => index !== voiceIndex && other.size > 0,
			);
			for (const [tick, note] of notes) {
				if (hasOtherVoice && note.getStemDirection() === Stem.DOWN) {
					const flippedFingerings: FingeringAnnotation[] = [];
					for (const mod of note.getModifiers()) {
						if (mod instanceof StaveOrnament && !mod.explicitPlacement) {
							mod.setPosition(Modifier.Position.BELOW);
						} else if (mod instanceof StaveArticulation && mod.fermata) {
							mod.invertFermata();
						} else if (mod instanceof StaveArticulation) {
							mod.placeLowerVoiceBelow();
						} else if (mod instanceof StringNumberAnnotation) {
							mod.placeLowerVoiceBelow();
						} else if (mod instanceof FingeringAnnotation) {
							const wasBelow = mod.below;
							mod.placeLowerVoiceBelow();
							if (mod.below !== wasBelow) {
								flippedFingerings.push(mod);
							}
						}
					}
					this.reverseModifiers(note, flippedFingerings);
				} else if (hasOtherVoice && note.getStemDirection() === Stem.UP) {
					const flippedFingerings: FingeringAnnotation[] = [];
					for (const mod of note.getModifiers()) {
						if (mod instanceof FingeringAnnotation) {
							const wasBelow = mod.below;
							mod.placeUpperVoiceAbove();
							if (mod.below !== wasBelow) {
								flippedFingerings.push(mod);
							}
						}
					}
					this.reverseModifiers(note, flippedFingerings);
				}
				const marks = note
					.getModifiers()
					.filter((m) => m instanceof NoteheadArticulation);
				if (marks.length === 0) {
					continue;
				}
				const others = onsets
					.filter((_, other) => other !== voiceIndex)
					.map((other) => other.get(tick))
					.filter((other): other is StaveNote => other !== undefined);
				if (this.crowded(note, others)) {
					for (const mark of marks) {
						mark.setSide(note, 'stem');
					}
				}
			}
		});
		this.placeGraceVoiceTechnicals(voices, onsets);
		this.deduplicateSharedBeats(onsets);
	}

	private placeGraceVoiceTechnicals(
		voices: ReadonlyArray<{ getTickables(): Tickable[] }>,
		onsets: Map<number, StaveNote>[],
	): void {
		voices.forEach((voice, voiceIndex) => {
			const hasOtherVoice = onsets.some(
				(other, index) => index !== voiceIndex && other.size > 0,
			);
			if (!hasOtherVoice) {
				return;
			}
			for (const tickable of voice.getTickables()) {
				for (const mod of tickable.getModifiers()) {
					if (!(mod instanceof GraceNoteGroup)) {
						continue;
					}
					for (const grace of mod.getGraceNotes()) {
						if (!(grace instanceof StaveNote)) {
							continue;
						}
						if (grace.getStemDirection() === Stem.DOWN) {
							const flippedFingerings: FingeringAnnotation[] = [];
							for (const gmod of grace.getModifiers()) {
								if (gmod instanceof StringNumberAnnotation) {
									gmod.placeLowerVoiceBelow();
								} else if (gmod instanceof FingeringAnnotation) {
									const wasBelow = gmod.below;
									gmod.placeLowerVoiceBelow();
									if (gmod.below !== wasBelow) {
										flippedFingerings.push(gmod);
									}
								}
							}
							this.reverseModifiers(grace, flippedFingerings);
						} else if (grace.getStemDirection() === Stem.UP) {
							const flippedFingerings: FingeringAnnotation[] = [];
							for (const gmod of grace.getModifiers()) {
								if (gmod instanceof FingeringAnnotation) {
									const wasBelow = gmod.below;
									gmod.placeUpperVoiceAbove();
									if (gmod.below !== wasBelow) {
										flippedFingerings.push(gmod);
									}
								}
							}
							this.reverseModifiers(grace, flippedFingerings);
						}
					}
				}
			}
		});
	}

	private invertRestFermatas(
		voices: ReadonlyArray<{ getTickables(): Tickable[] }>,
		onsets: Map<number, StaveNote>[],
		defaultStems: readonly ('up' | 'down' | undefined)[],
	): void {
		const rests = voices.map((voice) =>
			voice
				.getTickables()
				.filter(
					(tickable): tickable is StaveNote =>
						tickable instanceof StaveNote &&
						tickable.isRest() &&
						tickable.renderOptions.draw !== false,
				),
		);
		rests.forEach((own, voiceIndex) => {
			const shared = voices.some(
				(_, other) =>
					other !== voiceIndex &&
					((onsets[other]?.size ?? 0) > 0 || (rests[other]?.length ?? 0) > 0),
			);
			const notes = [...(onsets[voiceIndex]?.values() ?? [])];
			const lower =
				notes.length > 0
					? notes.every((note) => note.getStemDirection() === Stem.DOWN)
					: defaultStems[voiceIndex] === 'down';
			if (!shared || !lower) {
				return;
			}
			for (const rest of own) {
				for (const mod of rest.getModifiers()) {
					if (mod instanceof StaveArticulation && mod.fermata) {
						mod.invertFermata();
					}
				}
			}
		});
	}

	/*
	 * When multiple voices on the same stave strike on the same tick and carry identical
	 * same-side articulations (for example two stem-up voices both marked with `>`), keep
	 * a single mark on the outermost note on that side and drop the duplicate(s) before
	 * VexFlow formats modifiers. Distinct marks on the same side (e.g. staccato + accent)
	 * are preserved and stacked cleanly after formatting.
	 */
	private deduplicateSharedBeats(onsets: Map<number, StaveNote>[]): void {
		const byTick = new Map<number, StaveNote[]>();
		for (const voiceOnsets of onsets) {
			for (const [tick, note] of voiceOnsets) {
				const list = byTick.get(tick);
				if (list) {
					list.push(note);
				} else {
					byTick.set(tick, [note]);
				}
			}
		}
		for (const notes of byTick.values()) {
			if (notes.length < 2) {
				continue;
			}
			for (const side of [Modifier.Position.ABOVE, Modifier.Position.BELOW]) {
				const byGlyph = new Map<
					string,
					Array<{ note: StaveNote; mark: StaveArticulation }>
				>();
				for (const note of notes) {
					for (const mod of note.getModifiers()) {
						if (
							mod instanceof StaveArticulation &&
							mod.getPosition() === side
						) {
							const glyph = mod.getText();
							const entries = byGlyph.get(glyph);
							if (entries) {
								entries.push({ note, mark: mod });
							} else {
								byGlyph.set(glyph, [{ note, mark: mod }]);
							}
						}
					}
				}
				for (const entries of byGlyph.values()) {
					const distinctNotes = new Set(entries.map((e) => e.note));
					if (distinctNotes.size < 2) {
						continue;
					}
					const first = entries[0];
					if (!first) {
						continue;
					}
					let keeper = first.note;
					let bestReach = this.outerReach(keeper, side);
					for (const note of distinctNotes) {
						const reach = this.outerReach(note, side);
						if (
							side === Modifier.Position.ABOVE
								? reach > bestReach
								: reach < bestReach
						) {
							bestReach = reach;
							keeper = note;
						}
					}
					for (const { note, mark } of entries) {
						if (note === keeper) {
							continue;
						}
						const mods = note.getModifiers();
						const idx = mods.indexOf(mark);
						if (idx !== -1) {
							mods.splice(idx, 1);
						}
					}
				}
			}
		}
	}

	/* Furthest staff-line reach of a note (including its stem when pointing toward `side`). */
	private outerReach(note: StaveNote, side: number): number {
		const lines = note.getKeyProps().map((p) => p.line);
		const stemLines = note.hasStem() ? 3.5 : 0;
		if (side === Modifier.Position.ABOVE) {
			const top = Math.max(...lines);
			return note.getStemDirection() === Stem.UP ? top + stemLines : top;
		}
		const bottom = Math.min(...lines);
		return note.getStemDirection() === Stem.DOWN ? bottom - stemLines : bottom;
	}

	private crowded(note: StaveNote, others: StaveNote[]): boolean {
		const lines = (n: StaveNote) => n.getKeyProps().map((p) => p.line);
		if (note.getStemDirection() === 1) {
			const bottom = Math.min(...lines(note));
			return others.some((o) => lines(o).some((line) => line < bottom));
		}
		const top = Math.max(...lines(note));
		return others.some((o) => lines(o).some((line) => line > top));
	}

	/*
	 * Flipping a chord's fingerings from above to below (or vice versa) reverses the direction
	 * SystemFormatter.pinTechnicals grows the column, so reverse their modifier slots to keep
	 * top-to-bottom digit order matching high-to-low chord pitch order.
	 */
	private reverseModifiers(
		note: StaveNote,
		targets: readonly Modifier[],
	): void {
		if (targets.length < 2) {
			return;
		}
		const mods = note.getModifiers();
		const slots = targets
			.map((target) => mods.indexOf(target))
			.filter((index) => index !== -1);
		for (let i = 0; i < Math.floor(slots.length / 2); i++) {
			const a = slots[i];
			const b = slots[slots.length - 1 - i];
			if (a === undefined || b === undefined) {
				continue;
			}
			const first = mods[a];
			const second = mods[b];
			if (first !== undefined && second !== undefined) {
				mods[a] = second;
				mods[b] = first;
			}
		}
	}

	private onsets(tickables: Tickable[]): Map<number, StaveNote> {
		const out = new Map<number, StaveNote>();
		let tick = 0;
		for (const tickable of tickables) {
			if (
				tickable instanceof StaveNote &&
				!tickable.isRest() &&
				tickable.renderOptions.draw !== false
			) {
				out.set(tick, tickable);
			}
			tick += tickable.getTicks().value();
		}
		return out;
	}
}
