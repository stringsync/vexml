import type { ChordFrame } from './chord-diagram-glyph';
import type { StaveModel } from './element-model';
import type { NoteGlyph } from './geometry-collector';
import type { MarkingCurve, MarkingKind, MarkingWedge } from './marking';
import type { EncodedPaint, PaintStream } from './paint-encoder';
import type { PaintElement } from './paint-op';
import type { NoteExpression, PedalKind } from './playback-expression';
import type { GapInfo } from './score';
import type { SnapshotConfig } from './snapshot-config';
import type { TempoSegment } from './tempo-map';

/** The snapshot version this vexml renders: a cached snapshot with any other `version` is stale,
 * and `render` throws SnapshotMismatchError on it. */
export const SNAPSHOT_VERSION = 12;

/** Marks a ScoreSnapshot among render's other inputs. */
export const SNAPSHOT_FORMAT = 'vexml-score-snapshot';

/** [x, y, w, h] in score px. */
export type SnapshotRect = [number, number, number, number];

/**
 * A rendered score to cache: take one from Score.snapshot() or createSnapshot, store it as JSON
 * (`JSON.stringify` and `structuredClone` are safe), and pass it to `render` on a later visit
 * for the same Score without parsing, laying out or drawing. Read only `format` and `version`;
 * the rest changes shape between versions.
 */
export interface ScoreSnapshot {
	readonly format: typeof SNAPSHOT_FORMAT;
	readonly version: number;
	/** The config the score was engraved with, as far as it shapes the engraving. */
	readonly config: SnapshotConfig;
	readonly paint: EncodedPaint;
	readonly engraving: SnapshotEngraving | null;
	readonly fold: SnapshotFold | null;
	readonly pages: SnapshotRect[];
	readonly elements: SnapshotElements;
	readonly sequence: SnapshotSequence;
	readonly gaps: GapInfo[];
	/** Outlines of the text it draws, which let `paint` draw it before any font loads: present
	 * in a snapshot from createSnapshot, null in one from Score.snapshot(). */
	readonly outlines: SnapshotOutlines | null;
}

/* Glyph outlines for the texts a snapshot fills. */
export interface SnapshotOutlines {
	/* SVG path data per glyph, in its font's units, y up. */
	glyphs: string[];
	/* Two numbers per form: the px per font unit, and the slant (a synthesized italic's). */
	forms: number[];
	/* The canvas fonts `texts` name by index. */
	fonts: string[];
	/* Per text: its font, its index in the paint strings, then four numbers per glyph: the
	 * glyph, its x and y from the pen in px, and its form. */
	texts: number[][];
}

export interface SnapshotEngraving {
	ops: PaintStream;
	/* Which element each op paints, in op order; a replay ignores them. */
	elements?: Array<PaintElement | null>;
	width: number;
	height: number;
	/* Exact, in score px: the stage snaps it to its own device pixels. */
	origin: [number, number];
	scale: number;
}

export interface SnapshotFold {
	left: number;
	width: number;
	height: number;
	starts: number[];
	strips: PaintStream[];
}

/* ElementModel with its rects as arrays and no mdom sources. */
export interface SnapshotElements {
	bounds: SnapshotRect;
	boxes: Array<{
		rect: SnapshotRect;
		index: number;
		number: string;
		systemIndex: number;
	}>;
	parts: Array<{
		id: string;
		label: string | null;
		measures: Array<{
			rect: SnapshotRect;
			index: number;
			number: string;
			voices: Array<{ id: string; staff: number; notes: number[] }>;
			staves: StaveModel[];
		}>;
	}>;
	/* Fonts the note glyphs name by index. */
	fonts: string[];
	notes: SnapshotNote[];
	tabs: Array<{
		note: number;
		rect: SnapshotRect;
		string: number;
		fret: number;
		glyph: NoteGlyph | null;
	}>;
	diagrams: Array<{
		rect: SnapshotRect;
		frame: ChordFrame;
		title: string | null;
	}>;
	barlines: Array<{
		rect: SnapshotRect;
		location: 'left' | 'right' | 'middle';
		part: number;
		measure: number;
	}>;
	markings?: Array<{
		kind: MarkingKind;
		rect: SnapshotRect;
		part: number;
		measure: number;
		staff: number;
		curve: MarkingCurve | null;
		wedge?: MarkingWedge | null;
		glyph: NoteGlyph | null;
	}>;
	targets: number[];
}

/* A NoteModel packed as a tuple: a score has thousands. `ink` is null where it equals the
 * rect, `chord` null where the note is alone in it, and a glyph's x null where it is the
 * rect's. `flags` is grace | swingExempt << 1 | chordMember << 2 | rest << 3. */
export type SnapshotNote = [
	x: number,
	y: number,
	w: number,
	h: number,
	ink: SnapshotRect | null,
	glyph: [text: string, font: number, x: number | null, y: number] | null,
	part: number,
	measure: number,
	pitch: string | null,
	beats: number,
	flags: number,
	chord: number[] | null,
	graces: number[],
	articulations: string[],
	expression: NoteExpression | null,
];

export interface SnapshotPedal {
	partId: string;
	beat: number;
	pedal: PedalKind;
	depth: number;
}

/* SequenceModel with its rects as arrays. */
export interface SnapshotSequence {
	steps: Array<{
		measureIndex: number;
		startBeat: number;
		endBeat: number;
		x: number;
		glideToX: number;
		systemRect: SnapshotRect;
		gap?: { rect: SnapshotRect; radius: number };
		active: number[];
	}>;
	segments: TempoSegment[];
	durationBeats: number;
	measureCount: number;
	ties: Array<[number, number]>;
	pedals?: SnapshotPedal[];
	multiRests?: Array<[number, number]>;
}
