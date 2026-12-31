import type { MElement } from '@stringsync/mdom';
import { FINGERING_FONT_SIZE, TECHNICAL_ROW_GAP } from './constants';
import { TechnicalAnnotation } from './technical-annotation';

export interface FingeringAnnotationOptions {
	/** Set in italic typeface (Behind Bars p. 374: right-hand `<pluck>` letters `p`, `i`, `m`, `a`). */
	italic?: boolean;
	/** Whether MusicXML supplied an explicit `placement="above"` or `placement="below"`. */
	explicitPlacement?: boolean;
	/** Whether an unplaced mark moves below the stave in lower-voice two-voice writing. */
	lowerVoiceBelow?: boolean;
	/** Font/row scale relative to full-size fingerings (e.g. a grace note's font scale). */
	scale?: number;
	/** Owning `<fingering>` or `<pluck>` element, for hit-target provenance. */
	source?: MElement | null;
}

/* Serves <pluck> as well as <fingering>: both print a short digit or letter off the notehead,
 * so they share one compact style, with <pluck> set in italic to distinguish right-hand letters. */
export class FingeringAnnotation extends TechnicalAnnotation {
	readonly italic: boolean;
	readonly source: MElement | null;
	readonly explicitPlacement: boolean;
	readonly scale: number;
	private readonly glyphSize: number;
	private readonly lowerVoiceBelow: boolean;

	constructor(
		text: string,
		below: boolean,
		opts: FingeringAnnotationOptions = {},
	) {
		super(text, below);
		this.italic = opts.italic ?? false;
		this.source = opts.source ?? null;
		this.explicitPlacement = opts.explicitPlacement ?? false;
		this.scale = opts.scale ?? 1;
		this.glyphSize = FINGERING_FONT_SIZE * this.scale;
		this.lowerVoiceBelow = opts.lowerVoiceBelow ?? false;
		this.setFontSize(this.glyphSize);
		if (this.italic) {
			this.fontStyle = 'italic';
		}
	}

	/** Place an unplaced fingering below the stave in lower-voice writing (Behind Bars p. 309). */
	placeLowerVoiceBelow(): this {
		if (this.lowerVoiceBelow && !this.explicitPlacement) {
			this.setBelow(true);
		}
		return this;
	}

	/** Place an unplaced fingering above the stave in upper-voice writing (Behind Bars p. 309). */
	placeUpperVoiceAbove(): this {
		if (this.lowerVoiceBelow && !this.explicitPlacement) {
			this.setBelow(false);
		}
		return this;
	}

	override rowHeight(): number {
		return this.glyphSize + TECHNICAL_ROW_GAP * this.scale;
	}

	/** Vertical ink span once pinned by SystemFormatter.pinTechnicals, or null beforehand. */
	override inkVerticalBounds(): { top: number; bottom: number } | null {
		if (!this.isPinned()) {
			return null;
		}
		const descent = Math.max(
			0,
			this.textMetrics?.actualBoundingBoxDescent ?? 0,
		);
		return {
			top: this.baselineY - this.glyphSize,
			bottom: this.baselineY + descent,
		};
	}
}
