import type { EndingSystem } from '@stringsync/mdom';
import { Barline, type BarNote, Volta } from 'vexflow/core';
import { DocumentBarNote } from './document-bar-note';
import type { MeasureEnding, MeasureRepeat, Winged } from './score-reader';

/*
 * Translates mdom measure repeats to the decorations a `<barline>` draws: the repeat dots and
 * volta brackets at a measure's edges, plus the vexflow BarNote a mid-measure one puts between
 * two notes.
 */
export class BarlineTranslator {
	/**
	 * Each measure's barline decorations, translated from the repeat rows ScoreReader.measureRepeats
	 * reads (playback reads the same rows). An ending run's bracket opens with a left hook (BEGIN),
	 * continues hookless (MID), and closes with a right hook (END); BEGIN_END when the run is one
	 * measure. A `discontinue` close leaves the bracket open on the right, so it keeps the hookless
	 * form.
	 *
	 * When `multiRestLeads` is given, each consolidated `<multiple-rest>` lead measure inherits its
	 * closing repeat sign, repeat count, right wing, and closing volta state from the final
	 * swallowed measure of the run so the right edge of the multi-bar rest draws what closes it.
	 */
	decorations(
		repeats: readonly MeasureRepeat[],
		multiRestLeads?: ReadonlyMap<number, number>,
	): BarlineDecoration[] {
		return repeats.map((opening, m) => {
			const count = multiRestLeads?.get(m);
			const end =
				count && count > 1 ? Math.min(m + count - 1, repeats.length - 1) : m;
			const closing = repeats[end] ?? opening;
			const openingEnding = opening.ending;
			const sameEnding =
				openingEnding !== null &&
				closing.ending !== null &&
				closing.ending.number === openingEnding.number;
			const ending: MeasureEnding | null =
				openingEnding && sameEnding && closing.ending
					? {
							...openingEnding,
							last: closing.ending.last,
							open: closing.ending.open,
						}
					: openingEnding;
			return {
				repeatBegin: opening.repeatBegin,
				repeatEnd: closing.repeatEnd,
				// <repeat times> counts the total passes, and two is what a repeat sign already
				// says, so only three or more is worth printing.
				repeatTimesLabel:
					closing.repeatEnd && closing.repeatTimes && closing.repeatTimes > 2
						? `${closing.repeatTimes}x`
						: null,
				beginWinged: opening.geometry.beginWinged,
				endWinged: closing.geometry.endWinged,
				volta:
					ending && !ending.hidden
						? {
								type: this.voltaType(ending),
								label: ending.text ?? this.voltaLabel(ending.number),
								...(ending.system !== undefined
									? { system: ending.system }
									: {}),
								startJog: opening.geometry.startJog,
								endJog: sameEnding
									? (closing.geometry.endJog ?? opening.geometry.endJog)
									: opening.geometry.endJog,
								textX: opening.geometry.textX,
							}
						: null,
			};
		});
	}

	/**
	 * A vexflow BarNote for a mid-measure `<barline>`: a zero-duration tickable the formatter
	 * places between the notes it divides, so the measure widens to hold it instead of the line
	 * landing on a notehead. A style vexflow can't draw becomes an invisible bar of the same
	 * width, painted over by the draw pass (see DrawPass.paintBarStyle).
	 */
	midBarNote(style: string, color?: string | null): BarNote {
		const type = Object.hasOwn(BAR_STYLE_TYPES, style)
			? BAR_STYLE_TYPES[style]
			: undefined;
		if (type === undefined) {
			return new DocumentBarNote(Barline.type.NONE)
				.setColor(color ?? null)
				.setWidth(CUSTOM_MID_BAR_WIDTH);
		}
		return new DocumentBarNote(type).setColor(color ?? null);
	}

	private voltaType(ending: MeasureEnding): number {
		const hooked = ending.last && !ending.open;
		if (ending.first) {
			return hooked ? Volta.type.BEGIN_END : Volta.type.BEGIN;
		}
		return hooked ? Volta.type.END : Volta.type.MID;
	}

	/* "1" -> "1.", "1,2" -> "1. 2.", "" -> "": the printed form of an `<ending>`'s number list. */
	private voltaLabel(number: string): string {
		return number
			.split(',')
			.map((part) => part.trim())
			.filter((part) => part.length > 0)
			.map((part) => `${part}.`)
			.join(' ');
	}
}

/*
 * The MusicXML <bar-style> values vexflow's own Barline draws. Its Barline knows four
 * non-repeat types and MusicXML names nine, so the rest (dotted, dashed, heavy, tick, …)
 * have no type here and are painted by DrawPass.paintBarStyle. 'regular' is the plain
 * single line, the style an absent <bar-style> means.
 */
export const BAR_STYLE_TYPES: Record<string, number> = {
	regular: Barline.type.SINGLE,
	'light-light': Barline.type.DOUBLE,
	'light-heavy': Barline.type.END,
	none: Barline.type.NONE,
};

/** The width a mid-measure divider with no vexflow type of its own reserves, matching the
 * SINGLE barline it is painted in place of. */
const CUSTOM_MID_BAR_WIDTH = 8;

// What a measure's <barline>s ask the renderer to draw at its edges: repeat dots (as a vexflow
// Barline type) and the volta bracket over it (as a vexflow Volta type + its printed label).
export type BarlineDecoration = {
	repeatBegin: boolean;
	repeatEnd: boolean;
	/** The printed "Nx" label of a repeat played more than twice, or null. A plain backward
	 * repeat means two passes and is drawn by its dots alone. */
	repeatTimesLabel: string | null;
	/** The wings on the opening and closing repeat signs ('none' for plain ones). */
	beginWinged: Winged;
	endWinged: Winged;
	volta: VoltaDecoration | null;
};

/** A measure's piece of a volta bracket: its vexflow Volta type, printed label, system scope,
 * and the document's own jog lengths and label offset in tenths (null for the defaults). */
export type VoltaDecoration = {
	type: number;
	label: string;
	system?: EndingSystem | null;
	startJog: number | null;
	endJog: number | null;
	textX: number | null;
};

export const NO_DECORATION: BarlineDecoration = {
	repeatBegin: false,
	repeatEnd: false,
	repeatTimesLabel: null,
	beginWinged: 'none',
	endWinged: 'none',
	volta: null,
};
