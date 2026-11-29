import type { Measure, Part } from '@stringsync/mdom';
import {
	BRACE_LEFT_OVERHANG,
	BRACKET_GLYPH_OVERHANG,
	BRACKET_X_SHIFT,
	PART_GROUP_STEP,
	SQUARE_BRACKET_ARM,
} from './constants';
import { type PartGroup, partGroupInnerDepth } from './score-reader';

/* Which kinds of stave the caller asked to see. See Config.showTabs/showNotation. */
export interface StaveVisibility {
	showTabs: boolean;
	showNotation: boolean;
}

/*
 * Which staves a part puts on the page, and what kind each one is.
 *
 * Not a read of the document: the answer is the document's staves narrowed by what the caller
 * asked to see, so every question here needs both. The visibility is fixed for a render, so it
 * is held once here rather than threaded through the layout and draw passes that ask.
 *
 * Layout and draw both iterate this, so their stave rows (and the offsets, connectors and
 * brackets keyed off them) stay aligned.
 */
export class StavePlan {
	/* The tuning and tab answers walk every measure of the part, and mdom reads each measure's attributes by
	 * walking back to the last one that set them, so one uncached question costs the part's
	 * length squared, and layout and draw ask per stave per measure. A StavePlan lives for
	 * one render, over a document that doesn't change under it, so answering once is enough. */
	private readonly tunings = new Map<Part, Map<string, number[] | null>>();
	private readonly tabs = new Map<Part, Map<string, boolean>>();
	private readonly visible = new Map<Part, string[]>();
	// Likewise the part's connector: mdom finds <part-symbol> by scanning the part's
	// measures, all of them when it's never declared, and buildStave asks every measure.
	private readonly symbols = new Map<Part, 'brace' | 'bracket' | null>();

	constructor(private readonly visibility: StaveVisibility) {}

	/**
	 * The open-string MIDI pitches of a tab staff's `<staff-tuning>`, indexed by string
	 * number - 1 (so index 0 = string 1 = the highest-sounding string). MusicXML numbers
	 * tuning *lines* from the bottom up and strings from the top down, so they invert:
	 * string = lineCount - line + 1.
	 *
	 * Null when the staff declares no tunings: there is nothing to derive a fret from, so
	 * callers keep their explicit-fret-only behavior rather than guessing a tuning.
	 */
	tuningOf(part: Part, staffNumber: string): number[] | null {
		return memo(this.tunings, part, staffNumber, () =>
			this.readTuning(part, staffNumber),
		);
	}

	/** Open-string MIDI pitches in effect at `measure` for `staffNumber`, honoring mid-score
	 * `<staff-details><staff-tuning>` changes and falling back to the part's opening tuning. */
	tuningAt(part: Part, measure: Measure, staffNumber: string): number[] | null {
		const tunings = measure.getStaffTunings(staffNumber);
		if (tunings.length === 0) {
			return this.tuningOf(part, staffNumber);
		}
		const lineCount = Math.max(...tunings.map((t) => t.line));
		const midis: number[] = [];
		for (const tuning of tunings) {
			midis[lineCount - tuning.line] = tuning.midi;
		}
		return midis;
	}

	private readTuning(part: Part, staffNumber: string): number[] | null {
		for (const measure of part.measures) {
			const tunings = measure.getStaffTunings(staffNumber);
			if (tunings.length === 0) {
				continue;
			}
			const lineCount = Math.max(...tunings.map((t) => t.line));
			const midis: number[] = [];
			for (const tuning of tunings) {
				midis[lineCount - tuning.line] = tuning.midi;
			}
			return midis;
		}
		return null;
	}

	/** A staff is tablature when its clef sign is TAB, or when `<staff-details>` gives it
	 * string tunings, some exporters (Guitar Pro among them) notate a tab staff with an
	 * octave-down treble clef, so the clef sign alone doesn't settle it. A staff's clef is
	 * stable across a part, so the first measure that declares either settles it. */
	isTab(part: Part, staffNumber: string): boolean {
		return memo(this.tabs, part, staffNumber, () =>
			this.readIsTab(part, staffNumber),
		);
	}

	private readIsTab(part: Part, staffNumber: string): boolean {
		for (const measure of part.measures) {
			if (this.hasStaffTuning(measure, staffNumber)) {
				return true;
			}
			const clef = measure.getClef(staffNumber);
			if (clef) {
				return clef.sign === 'TAB';
			}
		}
		return false;
	}

	/** The part's `<staves>` count, raised to the highest numbered `<clef>` it declares: some
	 * exporters (Partitura's piano scores) omit `<staves>` but still number two clefs and
	 * write notes on staff 2, which would otherwise collapse onto one staff. */
	private staveCountOf(part: Part): number {
		let count = Math.max(part.staveCount, 1);
		const first = part.measures[0];
		while (first?.getClef(String(count + 1))) {
			count++;
		}
		return count;
	}

	/** The staff numbers ('1', '2', …) a part renders, in order. All of them normally; with
	 * showTabs off its tablature staves are dropped, with showNotation off its notation staves
	 * are. A notation+tab part then shows only the kept kind, and a part of the dropped kind
	 * alone shows nothing. Layout and draw both iterate this so their stave rows (and the
	 * offsets/connectors keyed off them) stay aligned. */
	visibleNumbers(part: Part): string[] {
		let visible = this.visible.get(part);
		if (!visible) {
			const { showTabs, showNotation } = this.visibility;
			const all = Array.from({ length: this.staveCountOf(part) }, (_, s) =>
				String(s + 1),
			);
			visible = all.filter((n) =>
				this.isTab(part, n) ? showTabs : showNotation,
			);
			this.visible.set(part, visible);
		}
		return visible;
	}

	/** How many staves the parts in the run `from..to` (inclusive) render. */
	groupStaveCount(
		parts: readonly Part[],
		span: { fromPart: number; toPart: number },
	): number {
		return parts
			.slice(span.fromPart, span.toPart + 1)
			.reduce((n, part) => n + this.visibleNumbers(part).length, 0);
	}

	/** True when every stave the part renders is tablature. */
	isAllTab(part: Part): boolean {
		const staves = this.visibleNumbers(part);
		return staves.length > 0 && staves.every((n) => this.isTab(part, n));
	}

	/*
	 * True when the part stacks a TAB stave with at least one non-TAB (notation) stave:
	 * the guitar notation+tab pairing, which is bracketed rather than braced by convention.
	 */
	pairsTabWithNotation(part: Part): boolean {
		// A notation+tab pairing needs both kinds on screen; hide either and it can't pair.
		if (!this.visibility.showTabs || !this.visibility.showNotation) {
			return false;
		}
		const staves = this.visibleNumbers(part);
		return (
			staves.some((n) => this.isTab(part, n)) &&
			staves.some((n) => !this.isTab(part, n))
		);
	}

	/*
	 * True when a notation+tab pair is split across separate single-stave parts (a
	 * guitar's notation in one part, its TAB in another) rather than stacked in one
	 * two-stave part. Such a system is bracketed by convention, the cross-part analog
	 * of pairsTabWithNotation. Only meaningful for multi-part systems: a single
	 * notation+tab part already brackets itself via partSymbol.
	 */
	partsPairTabWithNotation(parts: Part[]): boolean {
		// A notation+tab pairing needs both kinds on screen; hide either and it can't pair.
		if (
			!this.visibility.showTabs ||
			!this.visibility.showNotation ||
			parts.length < 2
		) {
			return false;
		}
		// A part that stacks both kinds ITSELF is not a cross-part pairing: it already brackets
		// its own two staves via partSymbol. Without this, a score that merely CONTAINS such a
		// part (a singer over a notation+TAB guitar) also brackets the whole system, sweeping the
		// unrelated part into the guitar's bracket.
		if (parts.some((part) => this.pairsTabWithNotation(part))) {
			return false;
		}
		// ponytail: the bracket still spans the whole system, which is right for the two-part
		// case this exists for. Track the pair's part indexes if a score ever puts an ungrouped
		// third part alongside a split notation/TAB pair.
		const kinds: boolean[] = [];
		for (const part of parts) {
			for (const staff of this.visibleNumbers(part)) {
				kinds.push(this.isTab(part, staff));
			}
		}
		return kinds.includes(true) && kinds.includes(false);
	}

	/*
	 * The stave connector that joins a multi-staff part's own staves. An explicit
	 * <part-symbol> in any measure's attributes wins: bracket, none (no connector), or
	 * brace (the MusicXML default; line/square fall back to it). With none declared, a
	 * guitar notation+tab pair brackets by convention; a tab+tab stack (two tunings, or a
	 * "played" and "written" pair) gets nothing (a brace would claim a grand staff that
	 * isn't one), and everything else (piano grand staves, …) braces.
	 */
	symbolOf(part: Part): 'brace' | 'bracket' | null {
		if (!this.symbols.has(part)) {
			this.symbols.set(part, this.readSymbol(part));
		}
		return this.symbols.get(part) ?? null;
	}

	/* The symbol opening a system's left edge: a bracket (a notation+tab pair split across
	 * parts, any part's own bracket, or a `<part-group>` bracket/square) outranks a brace (a
	 * multi-stave part's brace, or a `<part-group>` brace); null when no symbol joins staves. */
	systemSymbol(
		parts: Part[],
		partGroups: readonly PartGroup[] = [],
	): 'brace' | 'bracket' | null {
		let bracket = this.partsPairTabWithNotation(parts);
		let brace = false;
		for (const part of parts) {
			const count = this.visibleNumbers(part).length;
			if (count <= 1) {
				continue;
			}
			const symbol = this.symbolOf(part);
			bracket ||= symbol === 'bracket';
			brace ||= symbol === 'brace';
		}
		for (const group of partGroups) {
			bracket ||= group.symbol === 'bracket' || group.symbol === 'square';
			brace ||= group.symbol === 'brace';
		}
		if (bracket) {
			return 'bracket';
		}
		return brace ? 'brace' : null;
	}

	/*
	 * Extra horizontal offset (px) that a `<part-group>` connector steps left of the
	 * default bracket/brace column to clear nested `<part-group>`s and any multi-stave
	 * member part's own `<part-symbol>` (such as a marimba curly brace inside a
	 * percussion section bracket; Behind Bars pp. 533–534).
	 */
	partGroupOffset(
		group: PartGroup,
		parts: readonly Part[],
		partGroups: readonly PartGroup[],
	): number {
		let innerSymbol = 0;
		for (let i = group.fromPart; i <= group.toPart; i++) {
			const part = parts[i];
			if (!part || this.visibleNumbers(part).length <= 1) {
				continue;
			}
			const symbol = this.symbolOf(part);
			if (symbol === 'brace') {
				innerSymbol = Math.max(innerSymbol, BRACE_LEFT_OVERHANG);
			} else if (symbol === 'bracket') {
				innerSymbol = Math.max(innerSymbol, PART_GROUP_STEP);
			}
		}
		return (
			PART_GROUP_STEP * partGroupInnerDepth(group, partGroups) + innerSymbol
		);
	}

	/* How far left of a system's first stave its opening symbol(s) reach (0 with none).
	 * Layout reserves it in front of the system when a gap sits there or when nested brackets
	 * outgrow the default left page margin; draw measures the system's left furniture with it. */
	systemOverhang(parts: Part[], partGroups: readonly PartGroup[] = []): number {
		let overhang = 0;
		switch (this.systemSymbol(parts, [])) {
			case 'bracket':
				overhang = BRACKET_X_SHIFT + BRACKET_GLYPH_OVERHANG;
				break;
			case 'brace':
				overhang = BRACE_LEFT_OVERHANG;
				break;
		}
		for (const group of partGroups) {
			// Skip a duplicate single-part braced <part-group> on a multi-stave part:
			// ConnectorDrawer skips it because drawPartSymbol already drew the brace.
			const singlePart =
				group.fromPart === group.toPart ? parts[group.fromPart] : undefined;
			if (
				singlePart &&
				group.symbol === 'brace' &&
				this.visibleNumbers(singlePart).length > 1
			) {
				continue;
			}
			const step = this.partGroupOffset(group, parts, partGroups);
			let reach = 0;
			switch (group.symbol) {
				case 'bracket':
					reach = BRACKET_X_SHIFT + BRACKET_GLYPH_OVERHANG + step;
					break;
				case 'square':
					reach = BRACKET_X_SHIFT + SQUARE_BRACKET_ARM + step;
					break;
				case 'brace':
					reach = BRACE_LEFT_OVERHANG + step;
					break;
				case 'line':
					reach = BRACKET_X_SHIFT + 1 + step;
					break;
			}
			overhang = Math.max(overhang, reach);
		}
		return overhang;
	}

	private readSymbol(part: Part): 'brace' | 'bracket' | null {
		const symbol = part.partSymbol;
		if (symbol === null) {
			if (this.pairsTabWithNotation(part)) {
				return 'bracket';
			}
			return this.isAllTab(part) ? null : 'brace';
		}
		if (symbol === 'none') {
			return null;
		}
		return symbol === 'bracket' ? 'bracket' : 'brace';
	}

	/** True when `<staff-details>` gives this staff both string tunings and an explicit
	 * `<staff-lines>`: the MusicXML signal for tablature that doesn't depend on the clef.
	 *
	 * Tunings alone are not enough: Guitar Pro copies a guitar's six `<staff-tuning>`s onto
	 * the *notation* staff of a notation+tab part (and onto unrelated parts sharing the
	 * instrument), where they mean nothing. A real tab staff always sizes itself with
	 * `<staff-lines>`, so requiring both keeps those spurious tunings from turning notation
	 * staves into tab. StaffDetails is what makes this askable: Measure.getStaveLines applies
	 * the 5-line default, which erases the difference between declared and absent. */
	private hasStaffTuning(measure: Measure, staffNumber: string): boolean {
		const details = measure.getStaffDetails(staffNumber);
		return (
			!!details &&
			details.staffTunings.length > 0 &&
			details.staffLines !== null
		);
	}
}

function memo<T>(
	cache: Map<Part, Map<string, T>>,
	part: Part,
	staffNumber: string,
	read: () => T,
): T {
	let byStaff = cache.get(part);
	if (!byStaff) {
		byStaff = new Map();
		cache.set(part, byStaff);
	}
	if (!byStaff.has(staffNumber)) {
		byStaff.set(staffNumber, read());
	}
	return byStaff.get(staffNumber) as T;
}
