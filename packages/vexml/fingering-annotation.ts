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
	/** Owning `<fingering>` or `<pluck>` element, for hit-target provenance. */
	source?: MElement | null;
}

/* Serves <pluck> as well as <fingering>: both print a short digit or letter off the notehead,
 * so they share one compact style, with <pluck> set in italic to distinguish right-hand letters. */
export class FingeringAnnotation extends TechnicalAnnotation {
	readonly italic: boolean;
	readonly source: MElement | null;
	private readonly explicitPlacement: boolean;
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
		this.lowerVoiceBelow = opts.lowerVoiceBelow ?? false;
		this.setFontSize(FINGERING_FONT_SIZE);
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

	override rowHeight(): number {
		return FINGERING_FONT_SIZE + TECHNICAL_ROW_GAP;
	}
}
