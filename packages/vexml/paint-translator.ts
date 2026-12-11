import { Affine } from './affine';
import type { SystemExtent } from './draw-pass';
import type {
	NoteGlyph,
	RawChordDiagram,
	RawMarking,
	RawMeasure,
	RawNote,
} from './geometry-collector';
import { translateCurve, translateWedge } from './marking';
import type { PaintOp, PathSegment } from './paint-op';
import { type Clip, PaintState } from './paint-state';

/*
 * Shifts recorded paint ops and raw geometry vertically by a scalar offset without re-engraving.
 * Preserves exact references when `dy === 0` so untouched systems share memory across live steps
 * and tiles with unchanged op lists skip repainting.
 */
export class PaintTranslator {
	translateOps(ops: readonly PaintOp[], dy: number): readonly PaintOp[] {
		if (dy === 0 || ops.length === 0) {
			return ops;
		}
		const states = new Map<PaintState, PaintState>();
		const clips = new Map<readonly Clip[], readonly Clip[]>();
		return ops.map((op) => ({
			...op,
			state: this.translateState(op.state, dy, states, clips),
			path: op.path ? this.translatePath(op.path, dy) : null,
			bounds: op.bounds ? op.bounds.translate(0, dy) : null,
		}));
	}

	translateNotes(notes: readonly RawNote[], dy: number): readonly RawNote[] {
		if (dy === 0 || notes.length === 0) {
			return notes;
		}
		return notes.map((note) => ({
			...note,
			rect: note.rect.translate(0, dy),
			ink: note.ink.translate(0, dy),
			glyph: note.glyph ? this.translateGlyph(note.glyph, dy) : null,
			accidental: note.accidental && {
				glyph: this.translateGlyph(note.accidental.glyph, dy),
				rect: note.accidental.rect.translate(0, dy),
			},
		}));
	}

	translateMeasures(
		measures: readonly RawMeasure[],
		dy: number,
	): readonly RawMeasure[] {
		if (dy === 0 || measures.length === 0) {
			return measures;
		}
		return measures.map((measure) => ({
			...measure,
			rect: measure.rect.translate(0, dy),
			staves: measure.staves.map((stave) => ({
				...stave,
				lines: stave.lines.map((y) => y + dy),
				keyAccidentals: stave.keyAccidentals.map((acc) => ({
					...acc,
					y: acc.y + dy,
				})),
			})),
			barlines: measure.barlines.map((barline) => ({
				...barline,
				rect: barline.rect.translate(0, dy),
			})),
			...(measure.gapCard
				? {
						gapCard: {
							...measure.gapCard,
							rect: measure.gapCard.rect.translate(0, dy),
						},
					}
				: {}),
		}));
	}

	translateChordDiagrams(
		diagrams: readonly RawChordDiagram[],
		dy: number,
	): readonly RawChordDiagram[] {
		if (dy === 0 || diagrams.length === 0) {
			return diagrams;
		}
		return diagrams.map((diagram) => ({
			...diagram,
			rect: diagram.rect.translate(0, dy),
		}));
	}

	translateMarkings(
		markings: readonly RawMarking[],
		dy: number,
	): readonly RawMarking[] {
		if (dy === 0 || markings.length === 0) {
			return markings;
		}
		return markings.map((marking) => ({
			...marking,
			rect: marking.rect.translate(0, dy),
			curve: marking.curve ? translateCurve(marking.curve, 0, dy) : null,
			wedge: marking.wedge ? translateWedge(marking.wedge, 0, dy) : null,
			glyph: marking.glyph ? this.translateGlyph(marking.glyph, dy) : null,
		}));
	}

	translateExtent(
		extent: SystemExtent | undefined,
		dy: number,
	): SystemExtent | undefined {
		if (!extent || dy === 0) {
			return extent;
		}
		return { top: extent.top + dy, bottom: extent.bottom + dy };
	}

	private translateGlyph(glyph: NoteGlyph, dy: number): NoteGlyph {
		return { ...glyph, y: glyph.y + dy };
	}

	private translateState(
		state: PaintState,
		dy: number,
		states: Map<PaintState, PaintState>,
		clips: Map<readonly Clip[], readonly Clip[]>,
	): PaintState {
		const cached = states.get(state);
		if (cached) {
			return cached;
		}
		const shiftedClips = this.translateClips(state.clips, dy, clips);
		const shifted = PaintState.of(
			state.props,
			this.translateMatrix(state.matrix, dy),
			shiftedClips,
			state.lineDash,
		);
		states.set(state, shifted);
		return shifted;
	}

	private translateClips(
		list: readonly Clip[],
		dy: number,
		cache: Map<readonly Clip[], readonly Clip[]>,
	): readonly Clip[] {
		if (list.length === 0) {
			return list;
		}
		const cached = cache.get(list);
		if (cached) {
			return cached;
		}
		const shifted = list.map((clip) => ({
			...clip,
			path: Array.isArray(clip.path)
				? this.translatePath(clip.path, dy)
				: clip.path,
			matrix: this.translateMatrix(clip.matrix, dy),
			rect: clip.rect ? clip.rect.translate(0, dy) : null,
		}));
		cache.set(list, shifted);
		return shifted;
	}

	private translatePath(
		path: readonly PathSegment[],
		dy: number,
	): readonly PathSegment[] {
		return path.map((seg) => ({
			...seg,
			matrix: this.translateMatrix(seg.matrix, dy),
		}));
	}

	// Left-multiplying by translate(0, dy) shifts the final y-translation component `f` by `dy`.
	private translateMatrix(matrix: Affine, dy: number): Affine {
		return new Affine(
			matrix.a,
			matrix.b,
			matrix.c,
			matrix.d,
			matrix.e,
			matrix.f + dy,
		);
	}
}
