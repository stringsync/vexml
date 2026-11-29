import { VexFlow } from 'vexflow/core';
import { smuflGlyph } from './smufl';

/*
 * Resolve a MusicXML <notehead> to a custom SMuFL glyph codepoint when VexFlow's
 * built-in key-suffix path does not cover it (or when `@smufl` overrides the glyph).
 * Returns undefined when VexFlow's own key-suffix / default oval should stand.
 */
export function resolveCustomNoteheadGlyph(
	value: string,
	durationCode: string,
	filled: boolean | null,
	smufl: string | null,
): string | undefined {
	if (smufl) {
		const explicit = smuflGlyph(smufl);
		if (explicit) {
			return explicit;
		}
	}
	if (value === 'other' || value === 'none') {
		return undefined;
	}
	// Normal oval only needs an override when `@filled` contradicts the duration's default.
	if (value === 'normal' && filled === null) {
		return undefined;
	}
	const family = CUSTOM_NOTEHEAD_GLYPHS[value];
	if (!family) {
		return undefined;
	}
	if (filled === true) {
		return family.filled;
	}
	if (filled === false) {
		return family.open;
	}
	// circle dot has an open-circle-with-dot default across durations (unless filled="yes").
	if (value === 'circle dot') {
		return family.open;
	}
	if (durationCode === '1/2') {
		return family.doubleWhole ?? family.open;
	}
	if (durationCode === 'w') {
		return family.whole ?? family.open;
	}
	if (durationCode === 'h') {
		return family.open;
	}
	return family.filled;
}

const G = VexFlow.Glyphs;

/*
 * Open/filled/whole/double-whole SMuFL glyph set for a MusicXML <notehead> shape.
 * `open` is used for half notes and explicit filled="no"; `filled` for quarter/shorter
 * and explicit filled="yes". `whole` and `doubleWhole` default to `open` when omitted.
 */
interface NoteheadGlyphFamily {
	readonly filled: string;
	readonly open: string;
	readonly whole?: string;
	readonly doubleWhole?: string;
}

/*
 * Every MusicXML <notehead> shape whose SMuFL glyphs are applied directly via
 * NoteHead customGlyphCode rather than VexFlow's limited key-suffix table:
 * - shapes VexFlow lacks (`arrow down`, `arrow up`, `circle dot`, `cluster`, `cross`,
 *   `left triangle`, distinct `rectangle`, `slash`)
 * - shapes where VexFlow ignores duration or `@filled` (`inverted triangle`, `circled`,
 *   `circle-x`, `slashed`, `back slashed`, and the Aiken shape-note heads `do` to `ti`).
 */
const CUSTOM_NOTEHEAD_GLYPHS: Readonly<Record<string, NoteheadGlyphFamily>> = {
	'arrow down': {
		doubleWhole: G.noteheadLargeArrowDownDoubleWhole,
		whole: G.noteheadLargeArrowDownWhole,
		open: G.noteheadLargeArrowDownHalf,
		filled: G.noteheadLargeArrowDownBlack,
	},
	'arrow up': {
		doubleWhole: G.noteheadLargeArrowUpDoubleWhole,
		whole: G.noteheadLargeArrowUpWhole,
		open: G.noteheadLargeArrowUpHalf,
		filled: G.noteheadLargeArrowUpBlack,
	},
	'back slashed': {
		doubleWhole: G.noteheadSlashedDoubleWhole2,
		whole: G.noteheadSlashedWhole2,
		open: G.noteheadSlashedHalf2,
		filled: G.noteheadSlashedBlack2,
	},
	'circle dot': {
		open: G.noteheadRoundWhiteWithDot,
		filled: G.noteheadRoundBlack,
	},
	'circle-x': {
		doubleWhole: G.noteheadCircleXDoubleWhole,
		whole: G.noteheadCircleXWhole,
		open: G.noteheadCircleXHalf,
		filled: G.noteheadCircleX,
	},
	circled: {
		doubleWhole: G.noteheadCircledDoubleWhole,
		whole: G.noteheadCircledWhole,
		open: G.noteheadCircledHalf,
		filled: G.noteheadCircledBlack,
	},
	cluster: {
		doubleWhole: G.noteheadClusterDoubleWhole3rd,
		whole: G.noteheadClusterWhole3rd,
		open: G.noteheadClusterHalf3rd,
		filled: G.noteheadClusterQuarter3rd,
	},
	cross: {
		doubleWhole: G.noteheadPlusDoubleWhole,
		whole: G.noteheadPlusWhole,
		open: G.noteheadPlusHalf,
		filled: G.noteheadPlusBlack,
	},
	'inverted triangle': {
		doubleWhole: G.noteheadTriangleDownDoubleWhole,
		whole: G.noteheadTriangleDownWhole,
		open: G.noteheadTriangleDownHalf,
		filled: G.noteheadTriangleDownBlack,
	},
	// MusicXML defines "left triangle" as a right triangle with hypotenuse facing up and left;
	// in SMuFL/Bravura that orientation is noteheadTriangleRight* (vertical leg on the right).
	'left triangle': {
		open: G.noteheadTriangleRightWhite,
		filled: G.noteheadTriangleRightBlack,
	},
	normal: {
		doubleWhole: G.noteheadDoubleWhole,
		whole: G.noteheadWhole,
		open: G.noteheadHalf,
		filled: G.noteheadBlack,
	},
	// Distinct horizontal rectangle (aspect ~1.57) vs square (~1.25).
	rectangle: {
		doubleWhole: G.noteShapeSquareDoubleWhole,
		whole: G.noteShapeSquareWhite,
		open: G.noteShapeSquareWhite,
		filled: G.noteShapeSquareBlack,
	},
	slash: {
		doubleWhole: G.noteheadSlashWhiteDoubleWhole,
		whole: G.noteheadSlashWhiteWhole,
		open: G.noteheadSlashWhiteHalf,
		filled: G.noteheadSlashVerticalEnds,
	},
	slashed: {
		doubleWhole: G.noteheadSlashedDoubleWhole1,
		whole: G.noteheadSlashedWhole1,
		open: G.noteheadSlashedHalf1,
		filled: G.noteheadSlashedBlack1,
	},
	// Aiken 7-shape heads: open for half/whole or filled="no", black for quarter+ or filled="yes".
	do: {
		open: G.noteheadTriangleUpWhite,
		filled: G.noteheadTriangleUpBlack,
	},
	re: {
		open: G.noteheadMoonWhite,
		filled: G.noteheadMoonBlack,
	},
	mi: {
		open: G.noteheadDiamondWhite,
		filled: G.noteheadDiamondBlack,
	},
	fa: {
		open: G.noteheadTriangleLeftWhite,
		filled: G.noteheadTriangleLeftBlack,
	},
	'fa up': {
		open: G.noteheadTriangleRightWhite,
		filled: G.noteheadTriangleRightBlack,
	},
	so: {
		doubleWhole: G.noteheadDoubleWhole,
		whole: G.noteheadWhole,
		open: G.noteheadHalf,
		filled: G.noteheadBlack,
	},
	la: {
		open: G.noteheadSquareWhite,
		filled: G.noteheadSquareBlack,
	},
	ti: {
		open: G.noteheadTriangleRoundDownWhite,
		filled: G.noteheadTriangleRoundDownBlack,
	},
};
