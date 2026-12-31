import {
	Accidental,
	Articulation,
	type Beam,
	Dot,
	type Element,
	type GraceNote,
	Ornament,
	Parenthesis,
	StaveNote,
	Stem,
	TabNote,
	type Tickable,
} from 'vexflow/core';
import { CUE_HEAD_SCALE } from './cue-note';
import { SpacedBeam } from './spaced-beam';
import { StaveOrnament } from './stave-ornament';
import { StaveTremolo } from './stave-tremolo';
import { VexmlGraceNote } from './vexml-grace-note';
import { VexmlStaveNote } from './vexml-stave-note';

/* The modifiers drawn as notation glyphs. Text (lyrics, fingerings, words) keeps its own size. */
const SCALED_MODIFIERS: ReadonlySet<string> = new Set([
	Accidental.CATEGORY,
	Articulation.CATEGORY,
	Dot.CATEGORY,
	Ornament.CATEGORY,
	Parenthesis.CATEGORY,
]);

/*
 * Draws a stave's notes at its share of full size (`<staff-size>`). VexFlow sizes every glyph,
 * stem and beam off a fixed font scale, not off the stave, so a small stave would otherwise
 * carry full-size ink. Each part scales once however often its note is visited: VexFlow
 * rebuilds noteheads when a note moves, and only the new ones still need sizing.
 */
export class StaffScaler {
	private readonly scaled = new WeakSet<object>();

	/** Size a note's heads, stem, flag, ledger lines and notation modifiers to `ratio`. */
	scaleNote(note: Tickable, ratio: number): void {
		if (ratio === 1) {
			return;
		}
		if (note instanceof TabNote) {
			this.scaleTabStem(note, ratio);
			return;
		}
		if (!(note instanceof StaveNote)) {
			return;
		}
		const isNew = this.claim(note);
		if (note instanceof VexmlGraceNote) {
			if (isNew) {
				note.applyCustomScale((note.customScale ?? CUE_HEAD_SCALE) * ratio);
			}
		} else {
			this.scaleGlyphs([...note.noteHeads, flagOf(note)], ratio);
			if (isNew) {
				this.scaleStem(note, ratio);
			}
		}
		if (isNew) {
			note.renderOptions.strokePx *= ratio;
		}
		for (const modifier of note.getModifiers()) {
			if (!SCALED_MODIFIERS.has(modifier.getCategory())) {
				continue;
			}
			const isUnscaled = this.scaleGlyphs([modifier], ratio);
			if (isUnscaled && modifier instanceof StaveOrnament) {
				modifier.scaleAccidentals(ratio);
			}
		}
	}

	/** Size a grace cluster and the beams joining it, before the cluster is measured. */
	scaleGraces(graces: readonly GraceNote[], ratio: number): void {
		for (const grace of graces) {
			this.scaleNote(grace, ratio);
		}
		for (const grace of graces) {
			const beam = grace.getBeam();
			if (beam) {
				this.scaleBeam(beam, ratio);
			}
		}
	}

	/** Size a beam's thickness, level spacing, hooks and stem floor to `ratio`. */
	scaleBeam(beam: Beam, ratio: number): void {
		if (ratio === 1 || !this.claim(beam)) {
			return;
		}
		const options = beam.renderOptions;
		options.beamWidth *= ratio;
		options.partialBeamLength *= ratio;
		options.stemletExtension *= ratio;
		options.minFlatBeamOffset *= ratio;
		if (beam instanceof SpacedBeam) {
			beam.scaleDistance(ratio);
		}
	}

	private scaleStem(note: StaveNote, ratio: number): void {
		let headScale = 1;
		if (note instanceof VexmlStaveNote) {
			note.staffScale = ratio;
			headScale = note.flagScale;
		}
		if (!note.hasStem()) {
			return;
		}
		note.setStemLength(Stem.HEIGHT * headScale * ratio);
		note.getStem()?.setExtension(note.getStemExtension());
		const tremolo = note
			.getModifiers()
			.find((modifier) => modifier instanceof StaveTremolo);
		if (tremolo) {
			StaveTremolo.extendStem(
				note,
				tremolo.strokeCount,
				note.getStave()?.getSpacingBetweenLines(),
			);
		}
	}

	private scaleTabStem(note: TabNote, ratio: number): void {
		if (!note.hasStem() || !this.claim(note)) {
			return;
		}
		const length = note.getStemLength() * ratio;
		const flag = flagOf(note);
		this.scaleGlyphs([flag], ratio);
		// VexFlow hangs a TAB flag a full-size stem away however long the stem is.
		flag?.setYShift(note.getStemDirection() * Stem.HEIGHT * (1 - ratio));
		note.setStemLength(length);
		note.getStem()?.setExtension(note.getStemExtension());
	}

	private scaleGlyphs(
		glyphs: readonly (Element | undefined)[],
		ratio: number,
	): boolean {
		let any = false;
		for (const glyph of glyphs) {
			if (glyph && this.claim(glyph)) {
				glyph.setFontSize(glyph.fontSizeInPoints * ratio);
				any = true;
			}
		}
		return any;
	}

	private claim(part: object): boolean {
		if (this.scaled.has(part)) {
			return false;
		}
		this.scaled.add(part);
		return true;
	}
}

function flagOf(note: StaveNote | TabNote): Element | undefined {
	return (note as unknown as { flag?: Element }).flag;
}
