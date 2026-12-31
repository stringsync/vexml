import { Rect } from 'core/geometry';
import type { RenderContext, Stave, StaveNote, TabNote } from 'vexflow/core';
import type { CollisionResolver } from './collision-resolver';
import { LYRIC_PADDING } from './constants';
import {
	isLyricExtendMark,
	isLyricMark,
	type LyricExtendMark,
	type LyricMark,
	type LyricPlacement,
	lyricVerseKey,
} from './lyric-mark';
import type { PinnedSyllable } from './lyric-placer';
import type { PaintVoice } from './paint-op';
import { RecordingCanvasContext } from './recording-canvas-context';

/*
 * Draw melisma extenders across all verses of `system` once every measure in the system
 * has been pinned (Behind Bars p. 447).
 *
 * - Explicit `<extend type="start"/>` ... `<extend type="stop"/>` spans cross barlines to
 *   the final written notehead, stop at system-end barlines before cautionary signatures,
 *   and resume before the first note of the new system.
 * - Bare `<extend/>` (no `type`) spans across barlines and system breaks up to the last
 *   pitched note before the next syllable in the same verse or a rest.
 *
 * Returns a map of `<row>\0<placement>\0<verseKey>` keys to their open state for extenders
 * remaining open at the end of this system so the following system resumes them in the same ink.
 */
export function drawSystemMelismas(
	input: SystemMelismaInput,
): Map<string, OpenMelisma> {
	const outgoingOpen = new Map<string, OpenMelisma>();
	const { measuresByRow } = input;
	if (!measuresByRow || measuresByRow.size === 0) {
		return outgoingOpen;
	}

	const strokeLine = (
		x1: number,
		x2: number,
		y: number,
		row: number,
		startLyric: LyricMark | null,
		voice: PaintVoice | null,
		color: string | null,
	): void => {
		if (x2 <= x1) {
			return;
		}
		RecordingCanvasContext.withVoice(input.context, voice, () => {
			input.context.save();
			input.context.setStrokeStyle(color ?? input.notationColor);
			input.context.setLineWidth(input.extendWidth);
			// Half-pixel offset so a 1px line lands on one device row instead of straddling
			// two and coming out gray next to the black staff lines.
			const crisp = Math.round(y) + 0.5;
			input.context.beginPath();
			input.context.moveTo(x1, crisp);
			input.context.lineTo(x2, crisp);
			input.context.stroke();
			input.context.restore();
		});
		input.collisionResolver.add({
			rect: new Rect(
				x1,
				y - Math.max(1, input.extendWidth / 2),
				x2 - x1,
				Math.max(2, input.extendWidth),
			),
			kind: 'lyric',
			band: row,
		});
		if (startLyric) {
			const pinned = input.pinned.find((p) => p.lyric === startLyric);
			if (pinned) {
				pinned.melismaEndX = x2;
			}
		}
	};

	for (const [row, measures] of measuresByRow) {
		if (measures.length === 0) {
			continue;
		}

		const flatNotes: Array<{
			note: StaveNote;
			stave: Stave;
			baseline: number;
			aboveBaseline: number | undefined;
		}> = [];
		const tracks = new Map<
			string,
			{ placement: LyricPlacement; verseKey: string; verseIndex: number }
		>();
		const addTrack = (
			placement: LyricPlacement,
			verseKey: string,
			verseIndex: number,
		): void => {
			const id = `${placement}\0${verseKey}`;
			if (!tracks.has(id)) {
				tracks.set(id, { placement, verseKey, verseIndex });
			}
		};
		for (const m of measures) {
			for (const note of m.notes) {
				flatNotes.push({
					note,
					stave: m.stave,
					baseline: m.baseline,
					aboveBaseline: m.aboveBaseline,
				});
				for (const lyric of lyricsOf(note)) {
					if (lyric.extend) {
						addTrack(lyric.placement, lyricVerseKey(lyric), lyric.verseIndex);
					}
				}
				for (const mark of extendMarksOf(note)) {
					addTrack(mark.placement, lyricVerseKey(mark), mark.verseIndex);
				}
			}
		}
		if (input.incomingOpen) {
			for (const open of input.incomingOpen.values()) {
				if (open.row !== row) {
					continue;
				}
				const resolvedIndex =
					input.verseIndexOf?.(row, open.placement, open.verseKey) ??
					open.verseIndex;
				addTrack(open.placement, open.verseKey, resolvedIndex);
			}
		}

		const firstMeasure = measures[0];
		const lastMeasure = measures.at(-1);
		if (!firstMeasure || !lastMeasure) {
			continue;
		}

		for (const { placement, verseKey, verseIndex } of tracks.values()) {
			const openKey = `${row}\0${placement}\0${verseKey}`;
			let active: ActiveExtender | null = null;
			const incoming = input.incomingOpen?.get(openKey);
			if (incoming) {
				const x1 = systemStartX(firstMeasure.stave, flatNotes[0]?.note);
				const y = input.verseBaselineOf(
					verseIndex,
					firstMeasure.stave,
					row,
					firstMeasure.baseline,
					placement,
					firstMeasure.aboveBaseline,
				);
				active = {
					x1,
					y,
					startNote: null,
					startLyric: null,
					color: incoming.color,
					bare: incoming.bare ?? false,
				};
			}

			const voiceFor = (
				startNote: StaveNote | null,
				endNote?: StaveNote | null,
			): PaintVoice | null => {
				if (startNote) {
					const found = input.noteVoices?.get(startNote);
					if (found) {
						return found;
					}
				}
				if (endNote) {
					const found = input.noteVoices?.get(endNote);
					if (found) {
						return found;
					}
				}
				const prior = input.pinned.findLast(
					(p) =>
						p.row === row &&
						lyricVerseKey(p.lyric) === verseKey &&
						p.lyric.placement === placement &&
						p.voice,
				);
				return prior?.voice ?? null;
			};

			let prevNote: StaveNote | null = null;
			for (const { note, baseline, aboveBaseline } of flatNotes) {
				const lyrics = lyricsOf(note).filter(
					(l) => lyricVerseKey(l) === verseKey && l.placement === placement,
				);
				const marks = extendMarksOf(note).filter(
					(m) => lyricVerseKey(m) === verseKey && m.placement === placement,
				);
				const hasStop =
					marks.some((m) => m.extendType === 'stop') ||
					lyrics.some((l) => l.extend && l.extendType === 'stop');

				if (active) {
					if (active.bare) {
						if (isRest(note) || lyrics.length > 0 || hasStop) {
							if (prevNote && prevNote !== active.startNote) {
								const x2 = prevNote.getAbsoluteX() + input.noteheadHalfWidth;
								strokeLine(
									active.x1,
									x2,
									active.y,
									row,
									active.startLyric,
									voiceFor(active.startNote, prevNote),
									active.color,
								);
							}
							active = null;
						}
					} else if (hasStop) {
						if (note !== active.startNote) {
							const x2 = note.getAbsoluteX() + input.noteheadHalfWidth;
							strokeLine(
								active.x1,
								x2,
								active.y,
								row,
								active.startLyric,
								voiceFor(active.startNote, note),
								active.color,
							);
						}
						active = null;
					} else if (lyrics.length > 0) {
						// A new syllable arrived without an explicit stop: close before it.
						if (prevNote && prevNote !== active.startNote) {
							const x2 = prevNote.getAbsoluteX() + input.noteheadHalfWidth;
							strokeLine(
								active.x1,
								x2,
								active.y,
								row,
								active.startLyric,
								voiceFor(active.startNote, prevNote),
								active.color,
							);
						}
						active = null;
					}
				}

				const starter = lyrics.find(
					(l) => l.extend && (!l.extendType || l.extendType === 'start'),
				);
				if (starter) {
					active = {
						x1: syllableRightX(note, starter, input.pinned),
						y: input.baselineOf(
							starter,
							note.checkStave(),
							row,
							baseline,
							aboveBaseline,
						),
						startNote: note,
						startLyric: starter,
						color: starter.extendColor ?? null,
						bare: !starter.extendType,
					};
				}

				prevNote = note;
			}

			if (active) {
				const continues =
					!input.isLastSystem &&
					(!active.bare ||
						(input.continuesOnNextSystem
							? input.continuesOnNextSystem(row, placement, verseKey)
							: true));
				if (continues) {
					const x2 = systemEndX(lastMeasure.stave);
					strokeLine(
						active.x1,
						x2,
						active.y,
						row,
						active.startLyric,
						voiceFor(active.startNote, prevNote),
						active.color,
					);
					outgoingOpen.set(openKey, {
						row,
						placement,
						verseKey,
						verseIndex,
						color: active.color,
						...(active.bare ? { bare: true } : {}),
					});
				} else {
					const lastNote = findLastNonRest(flatNotes);
					if (lastNote && lastNote !== active.startNote) {
						const x2 = lastNote.getAbsoluteX() + input.noteheadHalfWidth;
						strokeLine(
							active.x1,
							x2,
							active.y,
							row,
							active.startLyric,
							voiceFor(active.startNote, lastNote),
							active.color,
						);
					}
				}
			}
		}
	}

	return outgoingOpen;
}

function syllableRightX(
	note: StaveNote,
	lyric: LyricMark,
	pinned: readonly PinnedSyllable[],
): number {
	const entry = pinned.find((p) => p.lyric === lyric);
	if (entry) {
		return entry.left + entry.width - LYRIC_PADDING;
	}
	return (
		lyric.boxLeft(note.getNoteHeadBeginX(), note.getNoteHeadEndX()) +
		lyric.getWidth() -
		LYRIC_PADDING
	);
}

/* Just before the first note on a new system, aligned with incoming ties and slurs. */
function systemStartX(stave: Stave, firstNote: StaveNote | undefined): number {
	if (typeof stave.getTieStartX === 'function') {
		return stave.getTieStartX();
	}
	return firstNote ? firstNote.getNoteHeadBeginX() - 8 : stave.getX() + 4;
}

/* The closing barline x at the end of a system, before any cautionary signatures. */
function systemEndX(stave: Stave): number {
	if (typeof stave.getTieEndX === 'function') {
		return stave.getTieEndX();
	}
	return stave.getX() + stave.getWidth();
}

function isRest(note: StaveNote): boolean {
	return typeof note.isRest === 'function' && note.isRest();
}

function findLastNonRest(
	notes: readonly { note: StaveNote }[],
): StaveNote | undefined {
	for (let i = notes.length - 1; i >= 0; i--) {
		const note = notes[i]?.note;
		if (note && !isRest(note)) {
			return note;
		}
	}
	return undefined;
}

function lyricsOf(note: StaveNote): LyricMark[] {
	return note.getModifiers().filter(isLyricMark);
}

function extendMarksOf(note: StaveNote): LyricExtendMark[] {
	return note.getModifiers().filter(isLyricExtendMark);
}

/* One measure's notes and row baseline, kept in measure order per `(system, row)`. */
export interface PinnedMeasure {
	readonly stave: Stave;
	readonly notes: readonly StaveNote[];
	readonly baseline: number;
	readonly aboveBaseline?: number;
}

/* A melisma extender still open at a system break. */
export interface OpenMelisma {
	readonly row: number;
	readonly placement: LyricPlacement;
	readonly verseKey: string;
	readonly verseIndex: number;
	readonly color: string | null;
	readonly bare?: boolean;
}

export interface SystemMelismaInput {
	readonly isLastSystem: boolean;
	readonly measuresByRow:
		| ReadonlyMap<number, readonly PinnedMeasure[]>
		| undefined;
	readonly incomingOpen: ReadonlyMap<string, OpenMelisma> | undefined;
	readonly pinned: readonly PinnedSyllable[];
	readonly extendWidth: number;
	readonly notationColor: string;
	readonly noteheadHalfWidth: number;
	readonly context: RenderContext;
	readonly collisionResolver: CollisionResolver;
	readonly noteVoices?: ReadonlyMap<StaveNote | TabNote, PaintVoice>;
	readonly verseIndexOf?: (
		row: number,
		placement: LyricPlacement,
		verseKey: string,
	) => number | undefined;
	readonly continuesOnNextSystem?: (
		row: number,
		placement: LyricPlacement,
		verseKey: string,
	) => boolean;
	readonly baselineOf: (
		lyric: LyricMark,
		stave: Stave,
		row: number,
		baseline: number,
		aboveBaseline?: number,
	) => number;
	readonly verseBaselineOf: (
		verseIndex: number,
		stave: Stave,
		row: number,
		baseline: number,
		placement?: LyricPlacement,
		aboveBaseline?: number,
	) => number;
}

interface ActiveExtender {
	readonly x1: number;
	readonly y: number;
	readonly startNote: StaveNote | null;
	readonly startLyric: LyricMark | null;
	readonly color: string | null;
	readonly bare: boolean;
}
