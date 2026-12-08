import type { Note as MNote } from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import {
	FRET_HALF_W,
	FRET_HALO_PAD_Y,
	FRET_HALO_RADIUS,
	PILL_HALO_PAD_X,
} from './constants';
import type { Decorations, HaloShape } from './decoration';
import { Element, type Highlightable } from './element';
import type { NoteGlyph } from './geometry-collector';
import type { Note } from './note';
import { Toggle } from './toggle';
import type { Viewport } from './viewport';

/* A fret number on a tab string. The same note can render as both a Note (notehead) and a
 * TabPosition (fret); they cross-reference via Note.getTabPosition() / TabPosition.getNote(). */
/* What a TabPosition is built from: where on the fretboard it sits, the Note it shares an
 * mdom note with, and the decoration stores its toggles delegate to. */
export interface TabPositionOptions {
	string: number;
	fret: number;
	note: Note;
	decorations: Decorations;
	/* The engraved fret glyph ("5", "<7>", "(2)", "✕") captured with vexflow's exact
	 * baseline, so a decoration replays the digit recolored. Null when no fret was drawn
	 * (a tie-stop/held string omits its number): nothing on the tab to recolor. */
	glyph: NoteGlyph | null;
}

export class TabPosition extends Element implements Highlightable {
	readonly type = 'tab-position';
	readonly color: Toggle;
	readonly halo: Toggle;
	private glyph: NoteGlyph | null;

	constructor(
		rect: Rect,
		viewport: Viewport,
		private readonly opts: TabPositionOptions,
	) {
		super(rect, viewport);
		this.color = new Toggle(this, opts.decorations.color);
		this.halo = new Toggle(this, opts.decorations.halo);
		this.glyph = opts.glyph;
	}

	/* Take the box and fret glyph the draw gave this position, once its system is drawn (see
	 * ElementPlacer). */
	drawn(raw: { rect: Rect; glyph: NoteGlyph | null }): void {
		this.relocate(raw.rect);
		this.glyph = raw.glyph;
	}

	/* The same mdom note its Note wraps: one source of truth for both renderings. */
	getSources(): readonly MNote[] {
		return this.opts.note.getSources();
	}

	/* Replay vexflow's own fret glyph recolored so the digit lights up exactly where it was
	 * engraved. No glyph means the fret was omitted (a tie-stop/held string), so there's nothing
	 * to recolor; draw nothing rather than stamping a phantom ellipse blip on an empty string. */
	override drawColor(ctx: CanvasRenderingContext2D, color: string): void {
		if (this.glyph) {
			this.stampGlyph(ctx, this.glyph, color);
		}
	}

	/* Return [] (not null) when a tie-stop omits its fret so DefaultDecoration does not fall
	 * back to Element.drawColor's ellipse overlay on an empty string. */
	override getColorGlyphs(): readonly NoteGlyph[] {
		return this.glyph ? [this.glyph] : [];
	}

	override getHaloShape(): HaloShape {
		// Multi-digit or ornamented frets ("12", "<15>", "(10)") widen past the single-digit
		// box; wrap them in a compact horizontal pill that stays clear of adjacent tab strings.
		if (this.rect.w > 2 * FRET_HALF_W + 0.5) {
			return {
				kind: 'pill',
				padX: PILL_HALO_PAD_X,
				padY: FRET_HALO_PAD_Y,
				radius: FRET_HALO_RADIUS,
			};
		}
		return { kind: 'circle' };
	}

	getString(): number {
		return this.opts.string;
	}

	getFret(): number {
		return this.opts.fret;
	}

	getNote(): Note {
		return this.opts.note;
	}
}
