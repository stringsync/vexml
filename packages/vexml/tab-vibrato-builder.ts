import type { Chord, Note, WavyLine } from '@stringsync/mdom';
import { type Stave, type StemmableNote, TabNote } from 'vexflow/core';
import type { CurveConnectors } from './curve-connectors';
import { type SpanEnd, type SpanScope, WHOLE_SCORE } from './span-scope';
import {
	type TabVibratoAnchor,
	type TabVibratoEnd,
	TabVibratoLine,
} from './tab-vibrato-line';

export interface TabVibratoAnchors {
	byTabLead: ReadonlyMap<Note, TabNote>;
	byTabGhost?: ReadonlyMap<Note, StemmableNote>;
}

export interface TabVibratoOptions {
	scope?: SpanScope;
	wraps?: (from: SpanEnd, to: SpanEnd) => boolean;
}

interface OpenTabVibrato {
	chordIndex: number;
	source: Note;
	note: TabVibratoAnchor;
	suppressed: boolean;
}

/*
 * Builds TAB vibrato spans (<ornaments><wavy-line>) across single notes, chords,
 * barlines, tied-into held notes, and system breaks.
 */
export class TabVibratoBuilder {
	constructor(private readonly connectors: CurveConnectors) {}

	build(
		chords: readonly Chord[],
		anchors: TabVibratoAnchors,
		{
			scope = WHOLE_SCORE,
			wraps = (from, to) =>
				(to.getStave()?.getY() ?? 0) > (from.getStave()?.getY() ?? 0),
		}: TabVibratoOptions = {},
	): TabVibratoLine[] {
		if (!chords.some((c) => c.notes.some((n) => n.wavyLines.length > 0))) {
			return [];
		}
		const noteOf = (lead: Note): TabVibratoAnchor | undefined =>
			anchors.byTabLead.get(lead) ?? anchors.byTabGhost?.get(lead);
		const notesByStave = this.groupByStave(chords, noteOf);
		const lines: TabVibratoLine[] = [];
		const open = new Map<string, OpenTabVibrato>();

		for (let i = 0; i < chords.length; i++) {
			const chord = chords[i];
			if (!chord) {
				continue;
			}
			const drawn = noteOf(chord.lead);
			if (!drawn?.getStave()) {
				continue;
			}
			const entries: { member: Note; wavy: WavyLine; key: string }[] = [];
			for (const member of chord.notes) {
				for (const wavy of member.wavyLines) {
					const partId = member.measure?.part?.id ?? '';
					const key = `${partId}:${member.staff}:${wavy.number}`;
					entries.push({ member, wavy, key });
				}
			}
			if (entries.length === 0) {
				continue;
			}
			// Close any span opened on an earlier chord before processing starts on this
			// chord, so a chained stop+start on the same chord closes the previous span
			// first regardless of XML order, while a same-chord start+stop still pairs.
			const handled = new Set<number>();
			for (const [idx, entry] of entries.entries()) {
				if (entry.wavy.wavyLineType !== 'stop') {
					continue;
				}
				const existing = open.get(entry.key);
				if (!existing || existing.chordIndex >= i) {
					continue;
				}
				handled.add(idx);
				open.delete(entry.key);
				if (!existing.suppressed && scope.owns(existing.note, drawn)) {
					this.emitPairedSpan(
						lines,
						chords,
						noteOf,
						notesByStave,
						existing,
						i,
						drawn,
						wraps,
					);
				}
			}
			for (const [idx, entry] of entries.entries()) {
				if (handled.has(idx)) {
					continue;
				}
				const { member, wavy, key } = entry;
				if (wavy.wavyLineType === 'start') {
					open.set(key, {
						chordIndex: i,
						source: member,
						note: drawn,
						suppressed: !member.printObject,
					});
					continue;
				}
				if (wavy.wavyLineType !== 'stop') {
					continue;
				}
				const from = open.get(key);
				open.delete(key);
				// Single-note (same-chord) start+stop and unpaired starts are drawn by
				// VexFlow's Vibrato modifier on the TabNote so they keep TAB's single-note
				// span and layout spacing unchanged.
				if (
					!from ||
					from.chordIndex === i ||
					from.suppressed ||
					!scope.owns(from.note, drawn)
				) {
					continue;
				}
				this.emitPairedSpan(
					lines,
					chords,
					noteOf,
					notesByStave,
					from,
					i,
					drawn,
					wraps,
				);
			}
		}

		return lines;
	}

	private emitPairedSpan(
		lines: TabVibratoLine[],
		chords: readonly Chord[],
		noteOf: (lead: Note) => TabVibratoAnchor | undefined,
		notesByStave: Map<Stave, TabVibratoAnchor[]>,
		from: OpenTabVibrato,
		stopIndex: number,
		stopNote: TabVibratoAnchor,
		wraps: (from: SpanEnd, to: SpanEnd) => boolean,
	): void {
		const fromStave = from.note.getStave();
		const stopStave = stopNote.getStave();
		if (!fromStave || !stopStave) {
			return;
		}
		if (!wraps(from.note, stopNote)) {
			const end = this.resolveEnd(
				chords,
				noteOf,
				notesByStave,
				from.chordIndex,
				stopIndex,
				from.note,
				stopNote,
			);
			const covered = this.collectTabNotes(
				chords,
				noteOf,
				from.chordIndex,
				stopIndex,
				fromStave.getY(),
				from.source,
			);
			lines.push(
				new TabVibratoLine(from.note, end, {
					continued: false,
					coveredNotes: covered,
				}),
			);
			return;
		}
		const part = from.source.measure?.part;
		const staff = from.source.staff;
		const rows = new Map<
			number,
			{
				firstNote: TabVibratoAnchor;
				firstStave: Stave;
				lastStave: Stave;
				covered: TabNote[];
			}
		>();
		for (let k = from.chordIndex; k <= stopIndex; k++) {
			const midChord = chords[k];
			if (
				!midChord ||
				(part !== undefined &&
					(midChord.lead.measure?.part !== part ||
						midChord.lead.staff !== staff))
			) {
				continue;
			}
			const note = noteOf(midChord.lead);
			const stave = note?.getStave();
			if (!note || !stave) {
				continue;
			}
			const y = stave.getY();
			if (
				y !== fromStave.getY() &&
				y !== stopStave.getY() &&
				(!wraps(from.note, note) || !wraps(note, stopNote))
			) {
				continue;
			}
			const entry = rows.get(y);
			if (!entry) {
				rows.set(y, {
					firstNote: note,
					firstStave: stave,
					lastStave: stave,
					covered: note instanceof TabNote ? [note] : [],
				});
			} else {
				if (
					stave.getX() < entry.firstStave.getX() ||
					(stave === entry.firstStave &&
						note.getAbsoluteX() < entry.firstNote.getAbsoluteX())
				) {
					entry.firstNote = note;
					entry.firstStave = stave;
				}
				if (stave.getX() > entry.lastStave.getX()) {
					entry.lastStave = stave;
				}
				if (note instanceof TabNote) {
					entry.covered.push(note);
				}
			}
		}
		for (const [rowY, row] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
			if (rowY === fromStave.getY()) {
				lines.push(
					new TabVibratoLine(
						from.note,
						{ kind: 'barline', stave: row.lastStave },
						{ continued: false, coveredNotes: row.covered },
					),
				);
			} else if (rowY !== stopStave.getY()) {
				lines.push(
					new TabVibratoLine(
						row.firstNote,
						{ kind: 'barline', stave: row.lastStave },
						{ continued: true, coveredNotes: row.covered },
					),
				);
			} else {
				const stopEnd = this.resolveStopSystemEnd(
					chords,
					noteOf,
					notesByStave,
					from.chordIndex,
					stopIndex,
					row.firstStave,
					stopNote,
				);
				if (stopEnd) {
					lines.push(
						new TabVibratoLine(row.firstNote, stopEnd, {
							continued: true,
							coveredNotes: row.covered,
						}),
					);
				}
			}
		}
	}

	private collectTabNotes(
		chords: readonly Chord[],
		noteOf: (lead: Note) => TabVibratoAnchor | undefined,
		fromIndex: number,
		stopIndex: number,
		rowY: number,
		source: Note,
	): TabNote[] {
		const part = source.measure?.part;
		const staff = source.staff;
		const notes: TabNote[] = [];
		for (let k = fromIndex; k <= stopIndex; k++) {
			const chord = chords[k];
			if (
				!chord ||
				(part !== undefined &&
					(chord.lead.measure?.part !== part || chord.lead.staff !== staff))
			) {
				continue;
			}
			const note = noteOf(chord.lead);
			if (note instanceof TabNote && note.getStave()?.getY() === rowY) {
				notes.push(note);
			}
		}
		return notes;
	}

	private resolveEnd(
		chords: readonly Chord[],
		noteOf: (lead: Note) => TabVibratoAnchor | undefined,
		notesByStave: Map<Stave, TabVibratoAnchor[]>,
		fromIndex: number,
		stopIndex: number,
		fromNote: TabVibratoAnchor,
		stopNote: TabVibratoAnchor,
	): TabVibratoEnd {
		const fromStave = fromNote.checkStave();
		const stopStave = stopNote.checkStave();
		const stopChord = chords[stopIndex];
		if (
			stopChord &&
			this.isTiedWithinSpan(chords, fromIndex, stopIndex, stopChord)
		) {
			const next = this.nextNoteOnStave(notesByStave, stopStave, stopNote);
			if (next) {
				return { kind: 'before-note', note: next };
			}
			return { kind: 'barline', stave: stopStave };
		}
		if (stopStave === fromStave) {
			return { kind: 'before-note', note: stopNote };
		}
		const precedingStave = this.lastStaveBeforeStop(
			chords,
			noteOf,
			fromIndex,
			stopIndex,
			fromStave,
			stopStave,
		);
		const hasEarlierInStopMeasure = this.hasEarlierNoteOnStave(
			notesByStave,
			stopStave,
			stopNote,
		);
		if (!hasEarlierInStopMeasure || stopStave.getY() !== fromStave.getY()) {
			return { kind: 'barline', stave: precedingStave };
		}
		return { kind: 'before-note', note: stopNote };
	}

	private resolveStopSystemEnd(
		chords: readonly Chord[],
		noteOf: (lead: Note) => TabVibratoAnchor | undefined,
		notesByStave: Map<Stave, TabVibratoAnchor[]>,
		fromIndex: number,
		stopIndex: number,
		stopSystemFirstStave: Stave,
		stopNote: TabVibratoAnchor,
	): TabVibratoEnd | null {
		const stopStave = stopNote.checkStave();
		const stopChord = chords[stopIndex];
		if (
			stopChord &&
			this.isTiedWithinSpan(chords, fromIndex, stopIndex, stopChord)
		) {
			const next = this.nextNoteOnStave(notesByStave, stopStave, stopNote);
			if (next) {
				return { kind: 'before-note', note: next };
			}
			return { kind: 'barline', stave: stopStave };
		}
		if (this.hasEarlierNoteOnStave(notesByStave, stopStave, stopNote)) {
			return { kind: 'before-note', note: stopNote };
		}
		if (stopStave !== stopSystemFirstStave) {
			const precedingStave = this.lastStaveBeforeStop(
				chords,
				noteOf,
				fromIndex,
				stopIndex,
				stopSystemFirstStave,
				stopStave,
			);
			return { kind: 'barline', stave: precedingStave };
		}
		return null;
	}

	private isTiedWithinSpan(
		chords: readonly Chord[],
		fromIndex: number,
		stopIndex: number,
		stopChord: Chord,
	): boolean {
		const targets = new Set(stopChord.notes);
		for (let i = fromIndex; i < stopIndex; i++) {
			const chord = chords[i];
			if (!chord) {
				continue;
			}
			for (const note of chord.notes) {
				for (const tie of this.connectors.tiesOf(note)) {
					if (tie.partner && targets.has(tie.partner)) {
						return true;
					}
				}
			}
		}
		return false;
	}

	private groupByStave(
		chords: readonly Chord[],
		noteOf: (lead: Note) => TabVibratoAnchor | undefined,
	): Map<Stave, TabVibratoAnchor[]> {
		const byStave = new Map<Stave, TabVibratoAnchor[]>();
		for (const chord of chords) {
			const note = noteOf(chord.lead);
			const stave = note?.getStave();
			if (!note || !stave) {
				continue;
			}
			let list = byStave.get(stave);
			if (!list) {
				list = [];
				byStave.set(stave, list);
			}
			list.push(note);
		}
		return byStave;
	}

	private nextNoteOnStave(
		notesByStave: Map<Stave, TabVibratoAnchor[]>,
		stave: Stave,
		note: TabVibratoAnchor,
	): TabVibratoAnchor | null {
		const x = note.getAbsoluteX();
		let next: TabVibratoAnchor | null = null;
		let nextX = Infinity;
		for (const candidate of notesByStave.get(stave) ?? []) {
			if (candidate === note) {
				continue;
			}
			const cx = candidate.getAbsoluteX();
			if (cx > x + 0.5 && cx < nextX) {
				next = candidate;
				nextX = cx;
			}
		}
		return next;
	}

	private hasEarlierNoteOnStave(
		notesByStave: Map<Stave, TabVibratoAnchor[]>,
		stave: Stave,
		note: TabVibratoAnchor,
	): boolean {
		const x = note.getAbsoluteX();
		for (const candidate of notesByStave.get(stave) ?? []) {
			if (candidate !== note && candidate.getAbsoluteX() < x - 0.5) {
				return true;
			}
		}
		return false;
	}

	private lastStaveBeforeStop(
		chords: readonly Chord[],
		noteOf: (lead: Note) => TabVibratoAnchor | undefined,
		fromIndex: number,
		stopIndex: number,
		fromStave: Stave,
		stopStave: Stave,
	): Stave {
		const rowY = fromStave.getY();
		let last = fromStave;
		for (let i = fromIndex; i < stopIndex; i++) {
			const chord = chords[i];
			if (!chord) {
				continue;
			}
			const stave = noteOf(chord.lead)?.getStave();
			if (
				stave &&
				stave !== stopStave &&
				stave.getY() === rowY &&
				stave.getX() >= last.getX()
			) {
				last = stave;
			}
		}
		return last;
	}
}
