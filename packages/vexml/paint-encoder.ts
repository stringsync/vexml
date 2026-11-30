import type { Affine } from './affine';
import type { PaintCall, PaintOp, PathKind, PathSegment } from './paint-op';
import {
	type Clip,
	PAINT_PROPS,
	type PaintProps,
	PaintState,
} from './paint-state';

/*
 * Encodes op lists against tables shared between them, so the engraving and the fold's strips
 * store a state they share once. Coordinates stay exact: rounding them, even to a thousandth of
 * a px, moves glyphs across the rasterizer's subpixel steps. Bounds are rounded out to whole px,
 * which only files an op under a tile it leaves blank, and stored from the op's anchor (see
 * anchorOf), so the same glyph or line drawn anywhere stores the same four small numbers. A
 * path segment stores its transform only where it differs from the one before (the op's own,
 * for the first), and its argument count only where the call's varies. Throws on what a
 * snapshot cannot carry: images without a data URI, Path2D, gradients and patterns, which
 * vexml's own engraving never draws.
 *
 * The op stream, per op: call * 4 + (1 when it has bounds) + (2 for text with no maxWidth),
 * state, [x, y, w, h], the path's segment count or -1, each segment, then the call's own
 * arguments.
 */
export class PaintEncoder {
	private readonly strings: string[] = [];
	private readonly stringIndex = new Map<string, number>();
	private readonly images: string[] = [];
	private readonly imageIndex = new Map<string, number>();
	private readonly matrices: number[] = [];
	private readonly matrixIndex = new Map<Affine, number>();
	private readonly matrixByValue = new Map<string, number>();
	private readonly props: EncodedPaint['props'] = [];
	private readonly propsIndex = new Map<PaintProps, number>();
	private readonly propsByValue = new Map<string, number>();
	private readonly clips: EncodedPaint['clips'] = [];
	private readonly clipsIndex = new Map<readonly Clip[], number>();
	private readonly clipsByValue = new Map<string, number>();
	private readonly dashes: number[][] = [];
	private readonly dashIndex = new Map<readonly number[], number>();
	private readonly dashByValue = new Map<string, number>();
	private readonly states: number[] = [];
	private readonly stateIndex = new Map<PaintState, number>();
	private readonly stateByValue = new Map<string, number>();

	constructor(
		private readonly imageDataUri: (
			image: CanvasImageSource,
		) => string | null = () => null,
	) {}

	encode(ops: readonly PaintOp[]): PaintStream {
		const out: PaintStream = [];
		for (const op of ops) {
			const call = PAINT_CALLS.indexOf(op.call.kind as never);
			if (call < 0) {
				throw new Error(`vexml: a snapshot cannot hold a ${op.call.kind}`);
			}
			const unbounded =
				(op.call.kind === 'fillText' || op.call.kind === 'strokeText') &&
				op.call.maxWidth === undefined;
			out.push(
				call * CALL_FLAGS +
					(op.bounds ? HAS_BOUNDS : 0) +
					(unbounded ? NO_MAX_WIDTH : 0),
				this.state(op.state),
			);
			if (op.bounds) {
				const { x, y, right, bottom } = op.bounds;
				const x0 = Math.floor(x);
				const y0 = Math.floor(y);
				const [ax, ay] = anchorOf(op.state.matrix, op.path, op.call);
				out.push(
					x0 - ax,
					y0 - ay,
					Math.ceil(right) - x0,
					Math.ceil(bottom) - y0,
				);
			}
			if (op.path) {
				out.push(op.path.length);
				this.path(op.path, this.matrix(op.state.matrix), out);
			} else {
				out.push(-1);
			}
			this.call(op.call, out);
		}
		return out;
	}

	tables(): EncodedPaint {
		return {
			strings: this.strings,
			...(this.images.length > 0 ? { images: this.images } : {}),
			matrices: this.matrices,
			props: this.props,
			clips: this.clips,
			dashes: this.dashes,
			states: this.states,
		};
	}

	private call(call: PaintCall, out: PaintStream): void {
		switch (call.kind) {
			case 'fill':
				if (call.path2d) {
					throw new Error('vexml: a snapshot cannot hold a Path2D');
				}
				out.push(FILL_RULES.indexOf(call.fillRule));
				return;
			case 'stroke':
				if (call.path2d) {
					throw new Error('vexml: a snapshot cannot hold a Path2D');
				}
				return;
			case 'fillRect':
			case 'strokeRect':
			case 'clearRect':
				out.push(exact(call.x), exact(call.y), exact(call.w), exact(call.h));
				return;
			case 'fillText':
			case 'strokeText':
				out.push(this.string(call.text), exact(call.x), exact(call.y));
				if (call.maxWidth !== undefined) {
					out.push(exact(call.maxWidth));
				}
				return;
			case 'drawImage': {
				const uri = this.imageDataUri(call.image);
				if (!uri) {
					throw new Error('vexml: a snapshot cannot hold a drawImage');
				}
				out.push(this.image(uri), call.args.length, ...call.args.map(exact));
				return;
			}
		}
	}

	private path(
		path: readonly PathSegment[],
		from: number,
		out: PaintStream,
	): void {
		let previous = from;
		for (const segment of path) {
			const matrix = this.matrix(segment.matrix);
			const fixed = PATH_ARGS[segment.kind] === segment.args.length;
			out.push(
				PATH_KINDS.indexOf(segment.kind) +
					(matrix === previous ? 0 : SEGMENT_MATRIX) +
					(fixed ? 0 : SEGMENT_COUNT),
			);
			if (matrix !== previous) {
				out.push(matrix);
				previous = matrix;
			}
			if (!fixed) {
				out.push(segment.args.length);
			}
			for (const arg of segment.args) {
				out.push(this.arg(arg));
			}
		}
	}

	private arg(arg: unknown): PaintStream[number] {
		if (typeof arg === 'number') {
			return exact(arg);
		}
		if (typeof arg === 'boolean' || arg === null) {
			return arg;
		}
		if (arg === undefined) {
			return null;
		}
		// roundRect's radii.
		if (Array.isArray(arg) && arg.every((r) => typeof r === 'number')) {
			return arg.map(exact);
		}
		throw new Error('vexml: a snapshot cannot hold this path argument');
	}

	private state(state: PaintState): number {
		const known = this.stateIndex.get(state);
		if (known !== undefined) {
			return known;
		}
		// States equal in value are distinct objects wherever the canvas was saved and restored.
		const entry = [
			this.propsOf(state.props),
			this.matrix(state.matrix),
			this.clipsOf(state.clips),
			this.dash(state.lineDash),
		];
		const key = entry.join(',');
		let index = this.stateByValue.get(key);
		if (index === undefined) {
			index = this.states.length / 4;
			this.states.push(...entry);
			this.stateByValue.set(key, index);
		}
		this.stateIndex.set(state, index);
		return index;
	}

	private propsOf(props: PaintProps): number {
		const known = this.propsIndex.get(props);
		if (known !== undefined) {
			return known;
		}
		const changed: Record<string, string | number | boolean> = {};
		for (const prop of PAINT_PROPS) {
			const value = props[prop];
			if (value === PaintState.INITIAL.props[prop]) {
				continue;
			}
			if (
				typeof value !== 'string' &&
				typeof value !== 'number' &&
				typeof value !== 'boolean'
			) {
				throw new Error(`vexml: a snapshot cannot hold this ${prop}`);
			}
			changed[prop] = value;
		}
		const key = JSON.stringify(changed);
		let index = this.propsByValue.get(key);
		if (index === undefined) {
			index = this.props.length;
			this.props.push(changed);
			this.propsByValue.set(key, index);
		}
		this.propsIndex.set(props, index);
		return index;
	}

	private matrix(matrix: Affine): number {
		const known = this.matrixIndex.get(matrix);
		if (known !== undefined) {
			return known;
		}
		const { a, b, c, d, e, f } = matrix;
		const key = `${a},${b},${c},${d},${e},${f}`;
		let index = this.matrixByValue.get(key);
		if (index === undefined) {
			index = this.matrices.length / 6;
			this.matrices.push(a, b, c, d, e, f);
			this.matrixByValue.set(key, index);
		}
		this.matrixIndex.set(matrix, index);
		return index;
	}

	private clipsOf(clips: readonly Clip[]): number {
		const known = this.clipsIndex.get(clips);
		if (known !== undefined) {
			return known;
		}
		const encoded = clips.map((clip): EncodedPaint['clips'][number][number] => {
			if (!Array.isArray(clip.path)) {
				throw new Error('vexml: a snapshot cannot hold a Path2D clip');
			}
			const matrix = this.matrix(clip.matrix);
			const path: PaintStream = [clip.path.length];
			this.path(clip.path, matrix, path);
			const { rect } = clip;
			return [
				path,
				matrix,
				FILL_RULES.indexOf(clip.fillRule),
				rect ? [rect.x, rect.y, rect.w, rect.h] : null,
			];
		});
		const key = JSON.stringify(encoded);
		let index = this.clipsByValue.get(key);
		if (index === undefined) {
			index = this.clips.length;
			this.clips.push(encoded);
			this.clipsByValue.set(key, index);
		}
		this.clipsIndex.set(clips, index);
		return index;
	}

	private dash(dash: readonly number[]): number {
		const known = this.dashIndex.get(dash);
		if (known !== undefined) {
			return known;
		}
		const key = dash.join(',');
		let index = this.dashByValue.get(key);
		if (index === undefined) {
			index = this.dashes.length;
			this.dashes.push([...dash]);
			this.dashByValue.set(key, index);
		}
		this.dashIndex.set(dash, index);
		return index;
	}

	private string(text: string): number {
		let index = this.stringIndex.get(text);
		if (index === undefined) {
			index = this.strings.length;
			this.strings.push(text);
			this.stringIndex.set(text, index);
		}
		return index;
	}

	private image(dataUri: string): number {
		let index = this.imageIndex.get(dataUri);
		if (index === undefined) {
			index = this.images.length;
			this.images.push(dataUri);
			this.imageIndex.set(dataUri, index);
		}
		return index;
	}
}

/*
 * Recorded paint ops as JSON-safe data. A naive dump repeats every op's state; here each distinct
 * state, transform, clip list, dash, prop set and text is stored once in a table and an op names
 * it by index, and every op is a run of numbers in one flat stream.
 */
export interface EncodedPaint {
	strings: string[];
	/* Deduplicated self-contained `data:` URIs referenced by `drawImage` ops; absent when none. */
	images?: string[];
	/* Six numbers per transform, in the canvas's (a, b, c, d, e, f) order. */
	matrices: number[];
	/* Only the props that differ from a fresh context's: an op leaves most at their defaults. */
	props: Array<Record<string, string | number | boolean>>;
	/* Each a clip stack: [path stream, matrix, fill rule, rect or null] per clip; the path's
	 * segments start from the clip's matrix. */
	clips: Array<Array<[PaintStream, number, number, number[] | null]>>;
	dashes: number[][];
	/* Four indexes per state: props, matrix, clips, dash. */
	states: number[];
}

/* One op list in the stream form PaintEncoder writes and PaintDecoder reads. */
export type PaintStream = Array<number | string | boolean | null | number[]>;

/* Positions in the stream's lookup lists are the format: append, never reorder. */
export const PAINT_CALLS = [
	'fill',
	'stroke',
	'fillRect',
	'strokeRect',
	'clearRect',
	'fillText',
	'strokeText',
	'drawImage',
] as const;
export const PATH_KINDS: readonly PathKind[] = [
	'moveTo',
	'lineTo',
	'quadraticCurveTo',
	'bezierCurveTo',
	'arc',
	'arcTo',
	'ellipse',
	'rect',
	'roundRect',
	'closePath',
];
export const FILL_RULES = [undefined, 'nonzero', 'evenodd'] as const;

/* How many arguments each path call takes, where that is always the same; the rest store it. */
export const PATH_ARGS: Partial<Record<PathKind, number>> = {
	moveTo: 2,
	lineTo: 2,
	quadraticCurveTo: 4,
	bezierCurveTo: 6,
	arcTo: 5,
	rect: 4,
	closePath: 0,
};
// An op's code: its call times CALL_FLAGS, plus these flags.
export const CALL_FLAGS = 4;
export const HAS_BOUNDS = 1;
export const NO_MAX_WIDTH = 2;
// A path segment's code: its kind, plus these flags.
export const SEGMENT_MATRIX = 16;
export const SEGMENT_COUNT = 32;

/*
 * The whole device px an op's bounds are stored from: where it starts drawing (its path's first
 * point, or its rect's or text's x and y) under its transform, floored. The decoder computes it
 * from the same exact numbers, so it lands on the same px.
 */
export function anchorOf(
	stateMatrix: Affine,
	path: readonly PathSegment[] | null,
	call: PaintCall,
): [number, number] {
	let matrix = stateMatrix;
	let x: unknown = 0;
	let y: unknown = 0;
	const first = path?.[0];
	if (first) {
		matrix = first.matrix;
		[x, y] = first.args;
	} else if ('x' in call) {
		x = call.x;
		y = call.y;
	} else if (call.kind === 'drawImage') {
		if (call.args.length === 8) {
			x = call.args[4];
			y = call.args[5];
		} else {
			x = call.args[0];
			y = call.args[1];
		}
	}
	const px = typeof x === 'number' ? x : 0;
	const py = typeof y === 'number' ? y : 0;
	const { a, b, c, d, e, f } = matrix;
	return [Math.floor(a * px + c * py + e), Math.floor(b * px + d * py + f)];
}

/* A number as JSON can hold it: NaN and the infinities would come back as null. */
function exact(value: number): number {
	if (!Number.isFinite(value)) {
		throw new Error('vexml: a snapshot cannot hold a non-finite coordinate');
	}
	return value;
}
