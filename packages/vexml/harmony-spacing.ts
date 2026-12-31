import type { Measure } from '@stringsync/mdom';
import { Element } from 'vexflow/core';
import {
	CHORD_DIAGRAM_WIDTH,
	EPSILON,
	HARMONY_ACCIDENTAL_FONT_SIZE,
	HARMONY_ACCIDENTAL_KERN,
	HARMONY_ACCIDENTALS,
	HARMONY_FONT_SIZE,
	HARMONY_HORIZ_GAP,
	HARMONY_NATURAL_NOTE_SPAN,
	HARMONY_STACK_FONT_SIZE,
	WORDS_CHAR_WIDTH,
} from './constants';
import { FontFamilies } from './font-families';
import type { HarmonySymbol, ScoreReader, TextFormat } from './score-reader';

const MIN_HARMONY_FRACTION = 1 / 64;
const MAX_SPREAD_FLOOR = 4000;

export interface HarmonyMeasureOptions {
	labelFont: string;
	documentFonts: boolean;
}

export interface HarmonySpacingOptions extends HarmonyMeasureOptions {
	/** How document positions are handled; `'strict'` skips automatic widening. */
	documentPositions?: 'follow' | 'strict';
}

export interface HarmonyColumnSpacing {
	/** Per onset beat (keyed by {@link beatKey}), minimum horizontal span (px) from that
	 * onset to the next onset or barline so crowded chord symbols stay on one row. */
	readonly beatSpans: ReadonlyMap<number, number>;
	/** Minimum note-area width (px) when multiple harmonies share a single note/rest span. */
	readonly spreadFloor: number;
}

/** Integer lookup key for a measure beat (exact for common binary and ternary subdivisions). */
export function beatKey(beat: number): number {
	return Math.round(beat * 960);
}

/** Measures the drawn horizontal width (px) of a chord symbol or Roman numeral using the
 * same font, accidental kerning, stacked-degree column, and polychord rules as drawHarmony. */
export function measureHarmonySymbolWidth(
	symbol: HarmonySymbol,
	format: TextFormat | undefined,
	opts: HarmonyMeasureOptions,
): number {
	const measured = measureSymbol(symbol, format, opts);
	if (measured > 0) {
		return measured;
	}
	const scale = format?.scale ?? 1;
	return symbol.text.length * WORDS_CHAR_WIDTH * scale;
}

/** Computes horizontal width reservations for a measure column's chord symbols and Roman
 * numerals so consecutive symbols fit on one row without widening sparse bars. */
export function harmonyColumnSpacing(
	measures: readonly Measure[],
	reader: ScoreReader,
	opts: HarmonySpacingOptions,
): HarmonyColumnSpacing {
	if (opts.documentPositions === 'strict') {
		return { beatSpans: new Map(), spreadFloor: 0 };
	}

	const onsetSet = new Map<number, number>();
	let endBeat = 0;
	for (const measure of measures) {
		endBeat = Math.max(endBeat, measure.endBeat);
		for (const voice of reader.voicesOf(measure)) {
			for (const chord of voice.chords) {
				if (chord.lead.isGrace) {
					continue;
				}
				const beat = reader.measureBeatOf(chord.lead);
				if (beat !== null) {
					const key = beatKey(beat);
					if (!onsetSet.has(key)) {
						onsetSet.set(key, beat);
					}
				}
			}
		}
	}
	const onsets = [...onsetSet.values()].sort((a, b) => a - b);
	const beatSpans = new Map<number, number>();
	let spreadFloor = 0;

	for (const measure of measures) {
		const harmonies = reader.harmoniesOf(measure);
		if (harmonies.length === 0) {
			continue;
		}
		const measureEnd = Math.max(endBeat, measure.endBeat);

		// Preserve spread-harmony floor for chord frames (which don't use beatSpans).
		if (harmonies.some((h) => h.spread && h.frame)) {
			spreadFloor = Math.max(
				spreadFloor,
				spreadFrameFloor(harmonies, measureEnd),
			);
		}

		// Chord frames keep their own push-right collision handling and only need the legacy
		// spread floor; alternates stack vertically over their primary rather than widening.
		const bySlot = new Map<
			string,
			Map<number, { beat: number; width: number }>
		>();
		for (const h of harmonies) {
			if (h.frame || h.alternate || h.beat === null) {
				continue;
			}
			if (opts.documentPositions === 'follow' && h.position?.x != null) {
				continue;
			}
			const width = measureHarmonySymbolWidth(h.symbol, h.format, opts);
			const slotKey = `${h.staff}|${h.placement}`;
			let byBeat = bySlot.get(slotKey);
			if (!byBeat) {
				byBeat = new Map();
				bySlot.set(slotKey, byBeat);
			}
			const bk = beatKey(h.beat);
			const prev = byBeat.get(bk);
			if (!prev || width > prev.width) {
				byBeat.set(bk, { beat: h.beat, width });
			}
		}

		for (const byBeat of bySlot.values()) {
			const entries = [...byBeat.values()].sort((a, b) => a.beat - b.beat);
			for (let i = 0; i < entries.length; i++) {
				const cur = entries[i];
				if (!cur) {
					continue;
				}
				const next = entries[i + 1];
				const nextBeat = next ? next.beat : measureEnd;
				const needed = cur.width + HARMONY_HORIZ_GAP;

				const spanOnsets = onsets.filter(
					(o) => o >= cur.beat - EPSILON && o < nextBeat - EPSILON,
				);
				// A sub-beat chord falls strictly between two onsets (spread chords or
				// <forward>/<offset> over a held note or whole-measure rest).
				const nextOnsetAfterCur = onsets.find((o) => o > cur.beat + EPSILON);
				const interpolatedWithinNote =
					next !== undefined &&
					(nextOnsetAfterCur === undefined ||
						nextBeat < nextOnsetAfterCur - EPSILON);

				if (spanOnsets.length === 0 || interpolatedWithinNote) {
					if (measureEnd > EPSILON && nextBeat > cur.beat + EPSILON) {
						const fraction = Math.max(
							MIN_HARMONY_FRACTION,
							(nextBeat - cur.beat) / measureEnd,
						);
						const margin = next !== undefined ? 24 : 0;
						spreadFloor = Math.min(
							MAX_SPREAD_FLOOR,
							Math.max(
								spreadFloor,
								(needed + (next !== undefined ? 4 : 0)) / fraction + margin,
							),
						);
					}
					continue;
				}

				const perOnset = needed / spanOnsets.length;
				if (perOnset <= HARMONY_NATURAL_NOTE_SPAN) {
					continue;
				}
				for (const onset of spanOnsets) {
					const key = beatKey(onset);
					const prev = beatSpans.get(key) ?? 0;
					if (perOnset > prev) {
						beatSpans.set(key, perOnset);
					}
				}
			}
		}
	}

	return { beatSpans, spreadFloor };
}

function spreadFrameFloor(
	harmonies: ReturnType<ScoreReader['harmoniesOf']>,
	endBeat: number,
): number {
	if (endBeat <= EPSILON) {
		return 0;
	}
	let floor = 0;
	const bySlot = new Map<string, typeof harmonies>();
	for (const h of harmonies) {
		if (!h.frame || h.beat === null) {
			continue;
		}
		const slotKey = `${h.staff}|${h.placement}`;
		const list = bySlot.get(slotKey);
		if (list) {
			list.push(h);
		} else {
			bySlot.set(slotKey, [h]);
		}
	}
	for (const list of bySlot.values()) {
		if (!list.some((h) => h.spread)) {
			continue;
		}
		list.sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0));
		for (const cur of list) {
			if (cur.beat === null) {
				continue;
			}
			const curBeat = cur.beat;
			const nextBeat =
				list.find((h) => (h.beat ?? 0) > curBeat + EPSILON)?.beat ?? endBeat;
			const fraction = Math.max(
				MIN_HARMONY_FRACTION,
				(nextBeat - curBeat) / endBeat,
			);
			floor = Math.min(
				MAX_SPREAD_FLOOR,
				Math.max(floor, (CHORD_DIAGRAM_WIDTH + 12) / fraction + 24),
			);
		}
	}
	return floor;
}

function measureRun(
	text: string,
	size: number,
	format: TextFormat | undefined,
	opts: HarmonyMeasureOptions,
): number {
	if (!text) {
		return 0;
	}
	const face =
		opts.documentFonts && format?.family
			? FontFamilies.documentStack(format.family, opts.labelFont)
			: opts.labelFont;
	const weight = format?.bold ? 'bold' : 'normal';
	const fontStyle = format?.italic ? 'italic' : 'normal';
	const scale = size / HARMONY_FONT_SIZE;
	const kern = HARMONY_ACCIDENTAL_KERN * scale;
	const accidentalSize = HARMONY_ACCIDENTAL_FONT_SIZE * scale;
	const probe = new Element();
	let cursor = 0;
	for (const ch of text) {
		const accidental = HARMONY_ACCIDENTALS.has(ch);
		probe.setFont(face, accidental ? accidentalSize : size, weight, fontStyle);
		probe.setText(ch);
		const w = probe.getTextMetrics().width;
		if (w <= 0) {
			return 0;
		}
		if (accidental) {
			cursor -= kern;
		}
		cursor += w - (accidental ? kern : 0);
	}
	return cursor;
}

function measureSymbol(
	symbol: HarmonySymbol,
	format: TextFormat | undefined,
	opts: HarmonyMeasureOptions,
): number {
	if (symbol.polychord && symbol.polychord.length > 1) {
		return Math.max(
			...symbol.polychord.map((sub) => measureSymbol(sub, format, opts)),
		);
	}
	const fontScale = format?.scale ?? 1;
	const fontSize = HARMONY_FONT_SIZE * fontScale;
	const stackFontSize = HARMONY_STACK_FONT_SIZE * fontScale;
	let cursor = 0;
	if (symbol.kindPart) {
		const kp = symbol.kindPart;
		cursor += measureRun(kp.root, fontSize, format, opts);
		const kindSize =
			kp.valign && kp.valign !== 'baseline' ? fontSize * 0.78 : fontSize;
		let kindOffset = 0;
		if (kp.halign === 'center') {
			kindOffset = 1;
		} else if (kp.halign === 'right') {
			kindOffset = 2;
		}
		cursor += measureRun(kp.kind, kindSize, format, opts) + kindOffset;
		if (kp.rest) {
			cursor += measureRun(kp.rest, fontSize, format, opts);
		}
	} else {
		cursor += measureRun(symbol.head, fontSize, format, opts);
	}
	let column = 0;
	for (const row of symbol.stack) {
		column = Math.max(column, measureRun(row, stackFontSize, format, opts));
	}
	cursor += column;
	cursor += measureRun(symbol.tail, fontSize, format, opts);
	return cursor;
}
