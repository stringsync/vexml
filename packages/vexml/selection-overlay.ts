import { Rect } from 'core/geometry';
import type { Barline } from './barline';
import { ColorStyle } from './color-style';
import { PILL_HALO_RADIUS } from './constants';
import type { Decoratable } from './decoration';
import type { EditingPresentation, EditingView } from './editing-view';
import type { ColoredGlyph } from './glyph-color-overrides';
import { HaloStyle } from './halo-style';
import type { Layer } from './layer';
import type { Measure } from './measure';
import type { Note } from './note';
import type { Part } from './part';
import type { System } from './system';
import { drawVerticalDrag } from './vertical-drag-overlay';

export interface SelectionOverlayOptions {
	/** Selected note color, also used translucently for the cursor halo and selection region. */
	color?: string;
	/** Cursor halo outline color; defaults to the selection color. */
	focusColor?: string;
	/** Step-entry caret color; defaults to the focus color. */
	caretColor?: string;
	/** Step-entry caret width in score pixels. Defaults to 2. */
	caretWidth?: number;
	/** Paper under the engraving, used when fading a dragged glyph at its origin. */
	paperColor?: () => string;
	/** Optional paint-time glyph color sink on the base surface, avoiding overlay AA bleed. */
	setGlyphColors?: (entries: readonly ColoredGlyph[]) => void;
}

/* How far a measure or barline's shading reaches past its staff lines. */
const STRUCTURE_PAD = 4;
const BAND_ALPHA = 0.1;
const LONE_HALO_ALPHA = 0.12;
const FOCUS_HALO_ALPHA = 0.2;

/** Shared halo geometry on editing-owned layers, independent of hover and playback. */
export class SelectionOverlay implements EditingView {
	private previous: Rect[] = [];
	private previousFocus: Rect[] = [];
	private previousCaret: Rect | null = null;
	private hadGlyphColors = false;
	private readonly halo = new HaloStyle();
	private readonly color = new ColorStyle();
	constructor(
		private readonly layer: Layer,
		private readonly opts: SelectionOverlayOptions = {},
		private readonly focusLayer: Layer = layer,
	) {}

	render(state: EditingPresentation): void {
		// Nothing to erase and nothing to draw: leave the layers untouched (a lazy one stays unmade).
		if (
			this.previous.length === 0 &&
			this.previousFocus.length === 0 &&
			!this.previousCaret &&
			!this.hadGlyphColors &&
			!state.marquee &&
			!state.verticalDrag &&
			!state.grabbed &&
			!state.focus &&
			!state.caret &&
			state.selected.length === 0 &&
			state.measures.length === 0 &&
			!state.barline &&
			!state.structuralFocus &&
			!state.marking &&
			state.markings.length === 0
		) {
			return;
		}
		const caretWidth = this.opts.caretWidth ?? 2;
		const ctx = this.layer.ctx;
		for (const rect of this.previous) {
			ctx.clearRect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
		}
		this.previous = [];
		for (const rect of this.previousFocus) {
			this.focusLayer.ctx.clearRect(
				rect.x - 1,
				rect.y - 1,
				rect.w + 2,
				rect.h + 2,
			);
		}
		this.previousFocus = [];
		if (this.previousCaret) {
			this.focusLayer.ctx.clearRect(
				this.previousCaret.x - caretWidth / 2 - 1,
				this.previousCaret.y - 1,
				caretWidth + 2,
				this.previousCaret.h + 2,
			);
			this.previousCaret = null;
		}
		ctx.save();
		const color = this.opts.color ?? '#155dfc';
		ctx.fillStyle = color;
		ctx.globalAlpha = BAND_ALPHA;
		const dragged = state.verticalDrag?.note;
		if (state.marquee) {
			ctx.fillRect(
				state.marquee.x,
				state.marquee.y,
				state.marquee.w,
				state.marquee.h,
			);
			this.previous.push(state.marquee);
		} else {
			const { bands, lone } = this.noteSelection(state.selected);
			for (const rect of bands) {
				this.fillRoundedRect(ctx, rect);
				this.previous.push(rect);
			}
			for (const rect of this.measureRegions(state.measures)) {
				ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
				this.previous.push(rect);
			}
			const focusElements = new Set<Decoratable>();
			if (state.focus && state.focus !== dragged) {
				focusElements.add(state.focus);
				const tab = state.focus.getTabPosition();
				if (tab) {
					focusElements.add(tab);
				}
			}
			for (const element of lone) {
				if (element !== dragged && !focusElements.has(element)) {
					ctx.globalAlpha = LONE_HALO_ALPHA;
					this.halo.draw(ctx, element, color);
					this.previous.push(this.halo.bounds(element));
				}
			}
		}
		const glyphOverrides: ColoredGlyph[] = [];
		const paintColor = (element: Decoratable): void => {
			if (this.opts.setGlyphColors) {
				const glyphs = element.getColorGlyphs?.();
				if (glyphs !== undefined && glyphs !== null) {
					const bounds = this.color.bounds(element);
					for (const glyph of glyphs) {
						glyphOverrides.push({
							text: glyph.text,
							x: glyph.x,
							y: glyph.y,
							bounds,
							color,
						});
					}
					return;
				}
			}
			const foreground = this.focusLayer.ctx;
			foreground.save();
			foreground.globalAlpha = 1;
			this.color.draw(foreground, element, color);
			foreground.restore();
			this.previousFocus.push(this.color.bounds(element));
		};
		const colored = new Set([
			...state.selected,
			...(state.focus ? [state.focus] : []),
			...(state.grabbed ? [state.grabbed] : []),
		]);
		for (const note of colored) {
			for (const element of [note, note.getTabPosition()]) {
				if (element && element !== dragged) {
					paintColor(element);
				}
			}
		}
		if (state.focus && state.focus !== dragged) {
			for (const element of [state.focus, state.focus.getTabPosition()]) {
				if (element) {
					ctx.globalAlpha = FOCUS_HALO_ALPHA;
					this.halo.draw(ctx, element, color);
					this.previous.push(this.halo.bounds(element));
				}
			}
		}
		const needsForeground =
			state.caret !== null ||
			state.structuralFocus !== null ||
			state.verticalDrag !== undefined ||
			state.markings.some(
				(marking) =>
					marking.hasInkStamp() &&
					(!this.opts.setGlyphColors || marking.getColorGlyphs() === null),
			);
		for (const marking of state.markings) {
			ctx.globalAlpha = 0.2;
			this.halo.draw(ctx, marking, color);
			this.previous.push(this.halo.bounds(marking));
			if (marking.hasInkStamp()) {
				paintColor(marking);
			}
		}
		if (needsForeground) {
			const foreground = this.focusLayer.ctx;
			foreground.save();
			foreground.globalAlpha = 1;
			if (state.caret) {
				foreground.fillStyle =
					this.opts.caretColor ?? this.opts.focusColor ?? color;
				foreground.fillRect(
					state.caret.x - caretWidth / 2,
					state.caret.y,
					caretWidth,
					state.caret.h,
				);
				this.previousCaret = state.caret;
			}
			if (state.structuralFocus) {
				const rect = this.padded(state.structuralFocus);
				foreground.fillStyle = this.opts.focusColor ?? color;
				this.outline(foreground, rect, 2);
				this.previousFocus.push(rect);
			}
			if (state.verticalDrag) {
				this.previousFocus.push(
					drawVerticalDrag(
						foreground,
						state.verticalDrag,
						color,
						this.opts.paperColor?.() ?? '#fff',
					),
				);
			}
			foreground.restore();
		}
		if (state.barline) {
			const rect = this.padded(state.barline);
			ctx.globalAlpha = 0.24;
			ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
			this.previous.push(rect);
		}
		if (this.opts.setGlyphColors) {
			this.opts.setGlyphColors(glyphOverrides);
			this.hadGlyphColors = glyphOverrides.length > 0;
		}
		ctx.globalAlpha = 1;
		if (state.marquee) {
			const rect = state.marquee;
			ctx.fillStyle = color;
			this.outline(ctx, rect, 1);
		}
		ctx.restore();
	}

	dispose(): void {
		if (this.hadGlyphColors) {
			this.opts.setGlyphColors?.([]);
			this.hadGlyphColors = false;
		}
		this.layer.dispose();
		if (this.focusLayer !== this.layer) {
			this.focusLayer.dispose();
		}
	}

	/** A frame `width` thick inside `rect`. */
	private outline(
		ctx: CanvasRenderingContext2D,
		rect: Rect,
		width: number,
	): void {
		ctx.fillRect(rect.x, rect.y, rect.w, width);
		ctx.fillRect(rect.x, rect.bottom - width, rect.w, width);
		ctx.fillRect(rect.x, rect.y, width, rect.h);
		ctx.fillRect(rect.right - width, rect.y, width, rect.h);
	}

	private padded(element: Measure | Barline): Rect {
		const r = element.rect;
		return new Rect(r.x, r.y - STRUCTURE_PAD, r.w, r.h + 2 * STRUCTURE_PAD);
	}

	/** One band per score line, so a range across a system break shades each line's bars only. */
	private measureRegions(measures: readonly Measure[]): Rect[] {
		const systems = new Map<System, Rect>();
		for (const measure of measures) {
			const system = measure.getBox().getSystem();
			const rect = this.padded(measure);
			systems.set(system, systems.get(system)?.union(rect) ?? rect);
		}
		return [...systems.values()];
	}

	/**
	 * Partition selected notes into per-voice contiguous runs on each system so multi-note runs
	 * draw as merged rounded bands while lone non-contiguous notes get single halos without
	 * shading across unselected notes in between.
	 */
	private noteSelection(notes: readonly Note[]): {
		bands: Rect[];
		lone: Decoratable[];
	} {
		if (notes.length === 0) {
			return { bands: [], lone: [] };
		}
		if (notes.length === 1) {
			const note = notes[0];
			if (!note) {
				return { bands: [], lone: [] };
			}
			const tab = note.getTabPosition();
			return { bands: [], lone: tab ? [note, tab] : [note] };
		}
		const selected = new Set(notes);
		const bySystem = new Map<System, Set<Note>>();
		for (const note of notes) {
			const system = note.getMeasure().getBox().getSystem();
			let bucket = bySystem.get(system);
			if (!bucket) {
				bucket = new Set<Note>();
				bySystem.set(system, bucket);
			}
			bucket.add(note);
		}
		const visited = new Set<Note>();
		const runs: Note[][] = [];
		for (const [system, systemSelected] of bySystem) {
			const streams = this.systemVoiceStreams(system);
			for (const stream of streams) {
				let run: Note[] = [];
				const seenInStream = new Set<Note>();
				for (const note of stream) {
					if (seenInStream.has(note)) {
						continue;
					}
					const slot = note.getChordSiblings({ includeSelf: true });
					const selectedInSlot: Note[] = [];
					for (const member of slot) {
						seenInStream.add(member);
						if (selected.has(member) && !visited.has(member)) {
							selectedInSlot.push(member);
							visited.add(member);
						}
					}
					if (selectedInSlot.length > 0) {
						run.push(...selectedInSlot);
					} else if (run.length > 0) {
						runs.push(run);
						run = [];
					}
				}
				if (run.length > 0) {
					runs.push(run);
				}
			}
			for (const note of systemSelected) {
				if (!visited.has(note)) {
					visited.add(note);
					runs.push([note]);
				}
			}
		}
		const bands: Rect[] = [];
		const lone: Decoratable[] = [];
		for (const run of runs) {
			const tabs = run
				.map((note) => note.getTabPosition())
				.filter((tab): tab is NonNullable<typeof tab> => tab !== null);
			if (run.length >= 2) {
				bands.push(this.unionBounds(run));
			} else if (run[0]) {
				lone.push(run[0]);
			}
			if (tabs.length >= 2) {
				bands.push(this.unionBounds(tabs));
			} else if (tabs[0]) {
				lone.push(tabs[0]);
			}
		}
		return { bands, lone };
	}

	/** Ordered note streams per `(part, stave, voiceId)` across a system's measure columns. */
	private systemVoiceStreams(system: System): Note[][] {
		const byPart = new Map<Part, Map<string, Note[]>>();
		for (const box of system.getMeasureBoxes()) {
			for (const measure of box.getMeasures()) {
				const part = measure.getPart();
				let partVoices = byPart.get(part);
				if (!partVoices) {
					partVoices = new Map<string, Note[]>();
					byPart.set(part, partVoices);
				}
				for (const voice of measure.getVoices()) {
					const key = `${voice.getStave()}:${voice.getId()}`;
					let stream = partVoices.get(key);
					if (!stream) {
						stream = [];
						partVoices.set(key, stream);
					}
					stream.push(...voice.getNotes());
				}
			}
		}
		const streams: Note[][] = [];
		for (const partVoices of byPart.values()) {
			for (const stream of partVoices.values()) {
				streams.push(stream);
			}
		}
		return streams;
	}

	private unionBounds(elements: readonly Decoratable[]): Rect {
		let rect: Rect | undefined;
		for (const element of elements) {
			const bounds = this.halo.bounds(element);
			rect = rect ? rect.union(bounds) : bounds;
		}
		return rect ?? new Rect(0, 0, 0, 0);
	}

	private fillRoundedRect(ctx: CanvasRenderingContext2D, rect: Rect): void {
		const radius = Math.min(PILL_HALO_RADIUS, rect.w / 2, rect.h / 2);
		ctx.beginPath();
		if (typeof ctx.roundRect === 'function') {
			ctx.roundRect(rect.x, rect.y, rect.w, rect.h, radius);
		} else {
			const right = rect.x + rect.w;
			const bottom = rect.y + rect.h;
			ctx.moveTo(rect.x + radius, rect.y);
			ctx.arcTo(right, rect.y, right, bottom, radius);
			ctx.arcTo(right, bottom, rect.x, bottom, radius);
			ctx.arcTo(rect.x, bottom, rect.x, rect.y, radius);
			ctx.arcTo(rect.x, rect.y, right, rect.y, radius);
			ctx.closePath();
		}
		ctx.fill();
	}
}
