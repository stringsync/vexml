import type { Measure, Part, StaffDetails } from '@stringsync/mdom';
import type { StaffFilter, StaffFilterTarget } from './config';
import {
	BRACE_LEFT_OVERHANG,
	BRACKET_GLYPH_OVERHANG,
	BRACKET_X_SHIFT,
	EPSILON,
	PART_GROUP_STEP,
	SQUARE_BRACKET_ARM,
} from './constants';

import { type PartGroup, partSymbolOf } from './score-reader';
import { type SystemStaffMode, SystemStavePlan } from './system-stave-plan';

export type { SystemStaffMode, SystemStavePlan };

const MAX_STAVES_PER_PART = 16;

export type PartSymbolKind = 'brace' | 'bracket' | 'square' | 'line';

export interface PartSymbolSpec {
	kind: PartSymbolKind;
	/** First and last visible staff numbers spanned by the symbol (e.g. '2', '3'). */
	topStaff: string;
	bottomStaff: string;
	/** True when `<part-symbol>` narrows the connector to a strict subset of the part's visible staves. */
	partial: boolean;
}

/* Which staves the caller asked to see. See Config.showTabs/showNotation/staffFilter. */
export interface StaveVisibility {
	showTabs: boolean;
	showNotation: boolean;
	staffFilter?: StaffFilter | null;
}

/** Deterministic, deduplicated representation of an active {@link StaffFilter} for snapshots
 * and equality checks. */
export type CanonicalPartStaffFilter = {
	partId: string;
	staves?: number[];
};

export type CanonicalStaffFilter = {
	include?: CanonicalPartStaffFilter[];
	exclude?: CanonicalPartStaffFilter[];
};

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
	private readonly symbols = new Map<Part, PartSymbolSpec | null>();
	private readonly includeRules: CompiledRuleMap | null;
	private readonly excludeRules: CompiledRuleMap | null;

	constructor(private readonly visibility: StaveVisibility) {
		const canonical = normalizeStaffFilter(visibility.staffFilter);
		this.includeRules =
			canonical?.include !== undefined
				? compileTargets(canonical.include)
				: null;
		this.excludeRules =
			canonical?.exclude !== undefined
				? compileTargets(canonical.exclude)
				: null;
	}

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

	/** Per-system staff visibility after suppressing rest-only staves marked
	 * `<staff-details print-object="no"/>` across every musical measure of the system. */
	forSystem(
		parts: readonly Part[],
		measures: readonly number[],
	): SystemStavePlan {
		return new SystemStavePlan(this, parts, measures);
	}

	/** The part's `<staves>` count, raised to the highest numbered `<clef>` it declares: some
	 * exporters (Partitura's piano scores) omit `<staves>` but still number two clefs and
	 * write notes on staff 2, which would otherwise collapse onto one staff. */
	staveCountOf(part: Part): number {
		let count = Math.max(1, Math.min(MAX_STAVES_PER_PART, part.staveCount));
		const first = part.measures[0];
		while (count < MAX_STAVES_PER_PART && first?.getClef(String(count + 1))) {
			count++;
		}
		return count;
	}

	/** The staff numbers ('1', '2', …) a part renders, in order. All of them normally; with
	 * showTabs off its tablature staves are dropped, with showNotation off its notation staves
	 * are, and `staffFilter` further narrows by part id and 1-based staff number. Layout and
	 * draw both iterate this so their stave rows (and the offsets/connectors keyed off them)
	 * stay aligned. */
	visibleNumbers(part: Part): string[] {
		let visible = this.visible.get(part);
		if (!visible) {
			const { showTabs, showNotation } = this.visibility;
			const all = Array.from({ length: this.staveCountOf(part) }, (_, s) =>
				String(s + 1),
			);
			visible = all.filter(
				(n) =>
					(this.isTab(part, n) ? showTabs : showNotation) &&
					this.matchesStaffFilter(part.id, Number(n)),
			);
			this.visible.set(part, visible);
		}
		return visible;
	}

	/** Whether `part` renders at least one staff. */
	isPartVisible(part: Part): boolean {
		return this.visibleNumbers(part).length > 0;
	}

	/** The first and last visible part index within `span`, plus how many parts in it are
	 * visible, or null when every part in `span` is hidden. */
	visibleSpanOf(
		parts: readonly Part[],
		span: { fromPart: number; toPart: number },
	): { fromPart: number; toPart: number; partCount: number } | null {
		let fromPart = -1;
		let toPart = -1;
		let partCount = 0;
		for (let i = span.fromPart; i <= span.toPart; i++) {
			const part = parts[i];
			if (part && this.visibleNumbers(part).length > 0) {
				if (fromPart === -1) {
					fromPart = i;
				}
				toPart = i;
				partCount++;
			}
		}
		return partCount > 0 ? { fromPart, toPart, partCount } : null;
	}

	/** The visible part span a `<part-group>` connector/label covers, or null when filtering
	 * hides it or collapses a multi-part group or multi-stave part down to a single staff. */
	activeGroupSpan(
		parts: readonly Part[],
		group: Pick<PartGroup, 'fromPart' | 'toPart'>,
	): { fromPart: number; toPart: number } | null {
		if (group.fromPart === group.toPart) {
			const part = parts[group.fromPart];
			if (!part) {
				return null;
			}
			const visible = this.visibleNumbers(part).length;
			if (visible === 0) {
				return null;
			}
			// A single-part group on an originally multi-stave part (e.g. a grand-staff piano
			// brace) drops once filtering leaves only one visible staff.
			if (visible === 1 && this.staveCountOf(part) > 1) {
				return null;
			}
			return { fromPart: group.fromPart, toPart: group.toPart };
		}
		const span = this.visibleSpanOf(parts, group);
		return span && span.partCount >= 2
			? { fromPart: span.fromPart, toPart: span.toPart }
			: null;
	}

	private matchesStaffFilter(partId: string, staff: number): boolean {
		if (
			this.includeRules !== null &&
			!matchesRuleMap(this.includeRules, partId, staff)
		) {
			return false;
		}
		if (
			this.excludeRules !== null &&
			matchesRuleMap(this.excludeRules, partId, staff)
		) {
			return false;
		}
		return true;
	}

	/** The TAB staff that carries the chord symbols of a notation staff the render hides: the
	 * nearest visible one below it, else the first. Null while the staff is on screen, or when
	 * the part shows no TAB. */
	tabStandIn(part: Part, staffNumber: string): string | null {
		if (this.visibility.showNotation || this.isTab(part, staffNumber)) {
			return null;
		}
		const tabs = this.visibleNumbers(part);
		return tabs.find((n) => Number(n) > Number(staffNumber)) ?? tabs[0] ?? null;
	}

	/** The hidden notation part whose chord symbols an all-TAB `part` carries, when a guitar's
	 * notation and TAB are split across a score's only two parts. Null otherwise. */
	hiddenNotationOf(parts: readonly Part[], part: Part): Part | null {
		if (this.visibility.showNotation || parts.length !== 2) {
			return null;
		}
		const other = parts.find((candidate) => candidate !== part);
		const isTabOnly =
			this.visibleNumbers(part).length === this.staveCountOf(part);
		return other && isTabOnly && this.visibleNumbers(other).length === 0
			? other
			: null;
	}

	/** The visible notation part paired with an all-TAB `part`, when a guitar's notation and
	 * TAB are split across a score's only two parts. Null otherwise. */
	visibleNotationOf(parts: readonly Part[], part: Part): Part | null {
		if (
			!this.visibility.showNotation ||
			parts.length !== 2 ||
			!this.isAllTab(part)
		) {
			return null;
		}
		const other = parts.find((candidate) => candidate !== part);
		if (!other) {
			return null;
		}
		const otherVisible = this.visibleNumbers(other);
		return otherVisible.length > 0 &&
			otherVisible.every((n) => !this.isTab(other, n))
			? other
			: null;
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

	/** True when this TAB stave has no visible paired notation stave (native TAB-only part,
	 * or paired notation+TAB rendered with `showNotation: false`). */
	isStandaloneTab(parts: Part[], part: Part, staffNumber: string): boolean {
		return (
			this.isTab(part, staffNumber) &&
			this.isAllTab(part) &&
			!this.partsPairTabWithNotation(parts)
		);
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
	 * The stave connector and visible staff range that joins a multi-staff part's own staves.
	 * An explicit `<part-symbol>` in any measure's attributes wins (`brace`, `bracket`,
	 * `square`, `line`, or `none`) along with its `top-staff`/`bottom-staff` range. With none
	 * declared, a guitar notation+tab pair brackets by convention; a tab+tab stack gets
	 * nothing, and everything else braces across all visible staves.
	 */
	partSymbolOf(part: Part): PartSymbolSpec | null {
		if (!this.symbols.has(part)) {
			this.symbols.set(part, this.readPartSymbol(part));
		}
		return this.symbols.get(part) ?? null;
	}

	/** The symbol kind joining a multi-staff part's own staves, or null when none. */
	symbolOf(part: Part): PartSymbolKind | null {
		return this.partSymbolOf(part)?.kind ?? null;
	}

	/* The symbol opening a system's left edge: a bracket (a notation+tab pair split across
	 * parts, any part's own bracket, or a `<part-group>` bracket/square) outranks a brace (a
	 * multi-stave part's brace, or a `<part-group>` brace); null when no symbol joins staves. */
	systemSymbol(
		parts: Part[],
		partGroups: readonly PartGroup[] = [],
	): PartSymbolKind | null {
		let bracket = this.partsPairTabWithNotation(parts);
		let brace = false;
		let square = false;
		let line = false;
		for (const part of parts) {
			const symbol = this.symbolOf(part);
			bracket ||= symbol === 'bracket';
			brace ||= symbol === 'brace';
			square ||= symbol === 'square';
			line ||= symbol === 'line';
		}
		for (const group of partGroups) {
			if (!this.activeGroupSpan(parts, group)) {
				continue;
			}
			bracket ||= group.symbol === 'bracket';
			square ||= group.symbol === 'square';
			brace ||= group.symbol === 'brace';
			line ||= group.symbol === 'line';
		}
		if (bracket) {
			return 'bracket';
		}
		if (brace) {
			return 'brace';
		}
		if (square) {
			return 'square';
		}
		return line ? 'line' : null;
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
		const active = this.activeGroupSpan(parts, group);
		if (!active) {
			return 0;
		}
		let offset = 0;
		for (let i = active.fromPart; i <= active.toPart; i++) {
			const part = parts[i];
			if (!part) {
				continue;
			}
			const symbol = this.symbolOf(part);
			if (symbol === 'brace') {
				offset = Math.max(offset, BRACE_LEFT_OVERHANG);
			} else if (
				symbol === 'bracket' ||
				symbol === 'square' ||
				symbol === 'line'
			) {
				offset = Math.max(offset, PART_GROUP_STEP);
			}
		}
		for (const other of partGroups) {
			const otherSpan = this.activeGroupSpan(parts, other);
			if (
				!otherSpan ||
				other.symbol === null ||
				other.depth <= group.depth ||
				otherSpan.fromPart > active.toPart ||
				otherSpan.toPart < active.fromPart ||
				this.isDuplicatePartBrace(other, parts)
			) {
				continue;
			}
			offset = Math.max(
				offset,
				this.partGroupOffset(other, parts, partGroups) +
					this.partGroupStep(other, parts),
			);
		}
		return offset;
	}

	/* How far left of its own anchor an inner `<part-group>` reaches so an outer
	 * group clears it: braces are wider than brackets/squares/lines, and multi-stave
	 * `<part-group>` braces also carry `BRACKET_X_SHIFT`. */
	private partGroupStep(group: PartGroup, parts: readonly Part[]): number {
		if (group.symbol === 'brace') {
			return (
				(this.groupStaveCount(parts, group) <= 1 ? 0 : BRACKET_X_SHIFT) +
				BRACE_LEFT_OVERHANG
			);
		}
		return PART_GROUP_STEP;
	}

	/* True for a single-part braced `<part-group>` on a multi-stave part, which
	 * ConnectorDrawer skips because drawPartSymbol already drew the part's brace. */
	private isDuplicatePartBrace(
		group: PartGroup,
		parts: readonly Part[],
	): boolean {
		const singlePart =
			group.fromPart === group.toPart ? parts[group.fromPart] : undefined;
		return (
			!!singlePart &&
			group.symbol === 'brace' &&
			this.visibleNumbers(singlePart).length > 1
		);
	}

	/* How far left of a system's first stave its opening symbol(s) reach (0 with none).
	 * Layout reserves it in front of the system when a gap sits there or when nested brackets
	 * outgrow the default left page margin; draw measures the system's left furniture with it. */
	systemOverhang(parts: Part[], partGroups: readonly PartGroup[] = []): number {
		let overhang = this.partsPairTabWithNotation(parts)
			? BRACKET_X_SHIFT + BRACKET_GLYPH_OVERHANG
			: 0;
		for (const part of parts) {
			switch (this.symbolOf(part)) {
				case 'bracket':
					overhang = Math.max(
						overhang,
						BRACKET_X_SHIFT + BRACKET_GLYPH_OVERHANG,
					);
					break;
				case 'square':
					overhang = Math.max(overhang, BRACKET_X_SHIFT + SQUARE_BRACKET_ARM);
					break;
				case 'brace':
					overhang = Math.max(overhang, BRACE_LEFT_OVERHANG);
					break;
				case 'line':
					overhang = Math.max(overhang, BRACKET_X_SHIFT + 1);
					break;
			}
		}
		for (const group of partGroups) {
			if (
				group.symbol === null ||
				!this.activeGroupSpan(parts, group) ||
				this.isDuplicatePartBrace(group, parts)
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
					reach =
						(this.groupStaveCount(parts, group) <= 1 ? 0 : BRACKET_X_SHIFT) +
						BRACE_LEFT_OVERHANG +
						step;
					break;
				case 'line':
					reach = BRACKET_X_SHIFT + 1 + step;
					break;
			}
			overhang = Math.max(overhang, reach);
		}
		return overhang;
	}

	private readPartSymbol(part: Part): PartSymbolSpec | null {
		const visible = this.visibleNumbers(part);
		if (visible.length <= 1) {
			return null;
		}
		const raw = partSymbolOf(part);
		if (raw === null) {
			if (this.pairsTabWithNotation(part)) {
				return {
					kind: 'bracket',
					topStaff: visible[0] as string,
					bottomStaff: visible[visible.length - 1] as string,
					partial: false,
				};
			}
			if (this.isAllTab(part)) {
				return null;
			}
			return {
				kind: 'brace',
				topStaff: visible[0] as string,
				bottomStaff: visible[visible.length - 1] as string,
				partial: false,
			};
		}
		if (raw.kind === 'none') {
			return null;
		}
		const topNum = raw.topStaff
			? Number.parseInt(raw.topStaff, 10)
			: Number.NaN;
		const botNum = raw.bottomStaff
			? Number.parseInt(raw.bottomStaff, 10)
			: Number.NaN;
		const inRange = visible.filter((n) => {
			const num = Number.parseInt(n, 10);
			if (Number.isFinite(topNum) && num < topNum) {
				return false;
			}
			if (Number.isFinite(botNum) && num > botNum) {
				return false;
			}
			return true;
		});
		if (inRange.length <= 1) {
			return null;
		}
		const topStaff = inRange[0] as string;
		const bottomStaff = inRange[inRange.length - 1] as string;
		return {
			kind: raw.kind,
			topStaff,
			bottomStaff,
			partial:
				topStaff !== visible[0] || bottomStaff !== visible[visible.length - 1],
		};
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

/** Normalize a {@link StaffFilter} into a canonical JSON-stable shape, or null when it filters
 * nothing. */
export function normalizeStaffFilter(
	filter: StaffFilter | null | undefined,
): CanonicalStaffFilter | null {
	if (!filter) {
		return null;
	}
	const include =
		filter.include !== undefined
			? canonicalizeTargets(filter.include, true)
			: undefined;
	const exclude =
		filter.exclude !== undefined
			? canonicalizeTargets(filter.exclude, false)
			: undefined;
	const hasExclude = exclude !== undefined && exclude.length > 0;
	if (include === undefined && !hasExclude) {
		return null;
	}
	return {
		...(include !== undefined ? { include } : {}),
		...(hasExclude ? { exclude } : {}),
	};
}

function canonicalizeTargets(
	targets: readonly StaffFilterTarget[],
	keepEmptyStaves: boolean,
): CanonicalPartStaffFilter[] {
	// null value means every staff of that part is matched.
	const byPart = new Map<string, Set<number> | null>();
	for (const target of targets) {
		if (typeof target === 'string') {
			byPart.set(target, null);
			continue;
		}
		if (target.staves === undefined) {
			byPart.set(target.partId, null);
			continue;
		}
		const existing = byPart.get(target.partId);
		if (existing === null) {
			continue;
		}
		const set = existing ?? new Set<number>();
		for (const staff of target.staves) {
			if (Number.isInteger(staff) && staff >= 1) {
				set.add(staff);
			}
		}
		byPart.set(target.partId, set);
	}
	const entries: CanonicalPartStaffFilter[] = [];
	for (const [partId, staves] of byPart) {
		if (staves === null) {
			entries.push({ partId });
		} else if (staves.size > 0 || keepEmptyStaves) {
			entries.push({ partId, staves: [...staves].sort((a, b) => a - b) });
		}
	}
	entries.sort((a, b) => {
		if (a.partId < b.partId) {
			return -1;
		}
		return a.partId > b.partId ? 1 : 0;
	});
	return entries;
}

type CompiledRuleMap = Map<string, ReadonlySet<number> | null>;

function compileTargets(
	targets: readonly CanonicalPartStaffFilter[],
): CompiledRuleMap {
	const map: CompiledRuleMap = new Map();
	for (const entry of targets) {
		map.set(entry.partId, entry.staves ? new Set(entry.staves) : null);
	}
	return map;
}

function matchesRuleMap(
	map: CompiledRuleMap,
	partId: string,
	staff: number,
): boolean {
	if (!map.has(partId)) {
		return false;
	}
	const staves = map.get(partId);
	return staves === null || (staves?.has(staff) ?? false);
}

/** The `<staff-details>` in effect at beat 0 of `measure` for `staffNumber`, honoring
 * a post-`<backup>` beat-0 block when the leading `<attributes>` omits one. */
export function effectiveStaffDetails(
	measure: Measure,
	staffNumber: string,
): StaffDetails | null {
	const beatZero = measure
		.staffDetailsChanges(staffNumber)
		.filter((change) => change.beat <= EPSILON)
		.at(-1)?.staffDetails;
	return beatZero ?? measure.getStaffDetails(staffNumber);
}

/** True when `measure` has at least one non-rest note on `staffNumber`. */
export function measureHasNotesOnStaff(
	measure: Measure,
	staffNumber: string,
): boolean {
	return measure.notes.some(
		(note) => note.staff === staffNumber && !note.isRest,
	);
}
