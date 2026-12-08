import type { Rect } from 'core/geometry';
import type { PaintOp } from './paint-op';
import type { GridOrigin } from './tile-grid';

/** Independent paint-time glyph recolor channels, ordered by visual precedence:
 * selection colors sit above hover/playback decoration colors, matching the
 * prior z-index layering without needing separate overlay canvases. */
export type GlyphColorChannel = 'decoration' | 'selection';

const CHANNEL_ORDER: readonly GlyphColorChannel[] = ['selection', 'decoration'];

/** Tolerance in score px when matching a recorded fillText/strokeText op against
 * a captured NoteGlyph baseline. Absorbs the <=0.5px residual from snapping the
 * engraving's crop origin to whole device pixels. */
const MATCH_TOLERANCE = 1.0;

/** One score-space glyph to recolor directly on the base surface at paint time. */
export interface ColoredGlyph {
	readonly text: string;
	readonly x: number;
	readonly y: number;
	/** Score-space region covering this glyph (with padding), repainted on change. */
	readonly bounds: Rect;
	readonly color: string;
}

/**
 * Tracks active paint-time glyph color overrides across independent channels
 * (`decoration` for `.color.on()`, `selection` for editor selections) so
 * `PaintReplayer` draws recolored noteheads, accidentals, and tab frets in a
 * single pass with zero black base ink underneath.
 */
export class GlyphColorOverrides {
	private readonly channels = new Map<
		GlyphColorChannel,
		readonly ColoredGlyph[]
	>();
	private byText = new Map<string, ColoredGlyph[]>();
	private count = 0;

	get isEmpty(): boolean {
		return this.count === 0;
	}

	/** Replace one channel's active overrides and return the score-space bounds
	 * whose pixels changed (removed, added, or changed color). */
	setChannel(
		channel: GlyphColorChannel,
		next: readonly ColoredGlyph[],
	): Rect[] {
		const prev = this.channels.get(channel) ?? [];
		if (prev.length === 0 && next.length === 0) {
			return [];
		}
		if (sameEntries(prev, next)) {
			return [];
		}
		const dirty = diffBounds(prev, next);
		if (next.length === 0) {
			this.channels.delete(channel);
		} else {
			this.channels.set(channel, next);
		}
		this.rebuildIndex();
		return dirty;
	}

	/** Clear every channel and return the score-space bounds that were colored. */
	clear(): Rect[] {
		if (this.count === 0) {
			return [];
		}
		const dirty: Rect[] = [];
		for (const entries of this.channels.values()) {
			for (const entry of entries) {
				dirty.push(entry.bounds);
			}
		}
		this.channels.clear();
		this.byText = new Map();
		this.count = 0;
		return dirty;
	}

	/** Return the override color for a recorded text op, or null when untouched. */
	resolve(op: PaintOp, origin: GridOrigin): string | null {
		if (this.count === 0) {
			return null;
		}
		const { call } = op;
		if (call.kind !== 'fillText' && call.kind !== 'strokeText') {
			return null;
		}
		const candidates = this.byText.get(call.text);
		if (!candidates) {
			return null;
		}
		const m = op.state.matrix;
		const sx = m.a * call.x + m.c * call.y + m.e + origin.x;
		const sy = m.b * call.x + m.d * call.y + m.f + origin.y;
		for (const entry of candidates) {
			if (
				Math.abs(entry.x - sx) <= MATCH_TOLERANCE &&
				Math.abs(entry.y - sy) <= MATCH_TOLERANCE
			) {
				return entry.color;
			}
		}
		return null;
	}

	private rebuildIndex(): void {
		const next = new Map<string, ColoredGlyph[]>();
		let total = 0;
		// Insert higher-precedence channels first so resolve() hits them before lower ones.
		for (const channel of CHANNEL_ORDER) {
			const entries = this.channels.get(channel);
			if (!entries) {
				continue;
			}
			for (const entry of entries) {
				let bucket = next.get(entry.text);
				if (!bucket) {
					bucket = [];
					next.set(entry.text, bucket);
				}
				bucket.push(entry);
				total++;
			}
		}
		this.byText = next;
		this.count = total;
	}
}

function sameEntries(
	a: readonly ColoredGlyph[],
	b: readonly ColoredGlyph[],
): boolean {
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		const left = a[i];
		const right = b[i];
		if (
			!left ||
			!right ||
			left.text !== right.text ||
			left.x !== right.x ||
			left.y !== right.y ||
			left.color !== right.color
		) {
			return false;
		}
	}
	return true;
}

function glyphKey(entry: ColoredGlyph): string {
	return `${entry.text}\x1f${entry.x}\x1f${entry.y}`;
}

function diffBounds(
	prev: readonly ColoredGlyph[],
	next: readonly ColoredGlyph[],
): Rect[] {
	const prevByKey = new Map<string, ColoredGlyph>();
	for (const entry of prev) {
		prevByKey.set(glyphKey(entry), entry);
	}
	const nextByKey = new Map<string, ColoredGlyph>();
	for (const entry of next) {
		nextByKey.set(glyphKey(entry), entry);
	}
	const dirty: Rect[] = [];
	for (const [key, entry] of prevByKey) {
		const replacement = nextByKey.get(key);
		if (!replacement || replacement.color !== entry.color) {
			dirty.push(entry.bounds);
		}
	}
	for (const [key, entry] of nextByKey) {
		const prior = prevByKey.get(key);
		if (!prior || prior.color !== entry.color) {
			dirty.push(entry.bounds);
		}
	}
	return dirty;
}
