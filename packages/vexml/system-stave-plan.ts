import type { Part } from '@stringsync/mdom';
import {
	BRACE_LEFT_OVERHANG,
	BRACKET_GLYPH_OVERHANG,
	BRACKET_X_SHIFT,
	EPSILON,
	INTER_PART_SPACING,
	INTRA_PART_SPACING,
	PART_GROUP_STEP,
	SQUARE_BRACKET_ARM,
} from './constants';
import { type PartGroup, partSymbolOf } from './score-reader';
import {
	effectiveStaffDetails,
	measureHasNotesOnStaff,
	type PartSymbolKind,
	type PartSymbolSpec,
	type StavePlan,
} from './stave-plan';

export type SystemStaffMode = 'visible' | 'collapse' | 'spacer';

/**
 * Per-system staff visibility derived from a score-wide {@link StavePlan} and the
 * musical measures on one system. A staff whose measures on the system are all rest-only
 * with `<staff-details print-object="no"/>` is suppressed on that system: collapsed by
 * default, or held as a blank vertical cutaway slot when `print-spacing="yes"` is explicit.
 * If every staff on the system would be suppressed, all staves stay visible so no system
 * collapses to zero staves.
 */
export class SystemStavePlan {
	private readonly modes = new Map<Part, Map<string, SystemStaffMode>>();
	private readonly visible = new Map<Part, string[]>();
	private readonly symbols = new Map<Part, PartSymbolSpec | null>();
	readonly hasSuppressed: boolean;
	readonly hasCollapsed: boolean;
	readonly totalStaves: number;
	readonly topRow: number;
	readonly bottomRow: number;
	readonly firstVisiblePartIndex: number;

	constructor(
		private readonly plan: StavePlan,
		parts: readonly Part[],
		measures: readonly number[],
	) {
		const candidates: Array<{
			part: Part;
			partIndex: number;
			staffNumber: string;
			row: number;
			mode: SystemStaffMode;
		}> = [];
		let row = 0;
		for (const [partIndex, part] of parts.entries()) {
			for (const staffNumber of plan.visibleNumbers(part)) {
				const mode =
					measures.length > 0
						? resolveSystemStaffMode(part, staffNumber, measures)
						: 'visible';
				candidates.push({ part, partIndex, staffNumber, row, mode });
				row++;
			}
		}

		// All-hidden safety guard: never collapse a system to zero visible staves.
		const anyVisible = candidates.some((c) => c.mode === 'visible');
		if (!anyVisible) {
			for (const c of candidates) {
				c.mode = 'visible';
			}
		}

		let hasSuppressed = false;
		let hasCollapsed = false;
		let totalStaves = 0;
		let topRow = -1;
		let bottomRow = -1;
		let firstVisiblePartIndex = -1;

		for (const part of parts) {
			this.modes.set(part, new Map());
			this.visible.set(part, []);
		}
		for (const c of candidates) {
			this.modes.get(c.part)?.set(c.staffNumber, c.mode);
			if (c.mode === 'visible') {
				this.visible.get(c.part)?.push(c.staffNumber);
				totalStaves++;
				if (topRow === -1) {
					topRow = c.row;
					firstVisiblePartIndex = c.partIndex;
				}
				bottomRow = c.row;
			} else {
				hasSuppressed = true;
				if (c.mode === 'collapse') {
					hasCollapsed = true;
				}
			}
		}

		this.hasSuppressed = hasSuppressed;
		this.hasCollapsed = hasCollapsed;
		this.totalStaves = totalStaves;
		this.topRow = topRow === -1 ? 0 : topRow;
		this.bottomRow = bottomRow === -1 ? 0 : bottomRow;
		this.firstVisiblePartIndex = firstVisiblePartIndex;
	}

	modeOf(part: Part, staffNumber: string): SystemStaffMode {
		return this.modes.get(part)?.get(staffNumber) ?? 'visible';
	}

	isVisible(part: Part, staffNumber: string): boolean {
		return this.modeOf(part, staffNumber) === 'visible';
	}

	visibleNumbers(part: Part): string[] {
		return this.visible.get(part) ?? this.plan.visibleNumbers(part);
	}

	partSymbolOf(part: Part): PartSymbolSpec | null {
		if (!this.hasSuppressed) {
			return this.plan.partSymbolOf(part);
		}
		if (!this.symbols.has(part)) {
			this.symbols.set(part, this.readPartSymbol(part));
		}
		return this.symbols.get(part) ?? null;
	}

	symbolOf(part: Part): PartSymbolKind | null {
		return this.partSymbolOf(part)?.kind ?? null;
	}

	visibleSpanOf(
		parts: readonly Part[],
		span: { fromPart: number; toPart: number },
	): { fromPart: number; toPart: number; partCount: number } | null {
		if (!this.hasSuppressed) {
			return this.plan.visibleSpanOf(parts, span);
		}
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

	activeGroupSpan(
		parts: readonly Part[],
		group: Pick<PartGroup, 'fromPart' | 'toPart'>,
	): { fromPart: number; toPart: number } | null {
		if (!this.hasSuppressed) {
			return this.plan.activeGroupSpan(parts, group);
		}
		if (group.fromPart === group.toPart) {
			const part = parts[group.fromPart];
			if (!part) {
				return null;
			}
			const visible = this.visibleNumbers(part).length;
			if (visible === 0) {
				return null;
			}
			if (visible === 1 && this.plan.staveCountOf(part) > 1) {
				return null;
			}
			return { fromPart: group.fromPart, toPart: group.toPart };
		}
		const span = this.visibleSpanOf(parts, group);
		return span && span.partCount >= 2
			? { fromPart: span.fromPart, toPart: span.toPart }
			: null;
	}

	groupStaveCount(
		parts: readonly Part[],
		span: { fromPart: number; toPart: number },
	): number {
		if (!this.hasSuppressed) {
			return this.plan.groupStaveCount(parts, span);
		}
		return parts
			.slice(span.fromPart, span.toPart + 1)
			.reduce((n, part) => n + this.visibleNumbers(part).length, 0);
	}

	pairsTabWithNotation(part: Part): boolean {
		const staves = this.visibleNumbers(part);
		return (
			staves.some((n) => this.plan.isTab(part, n)) &&
			staves.some((n) => !this.plan.isTab(part, n))
		);
	}

	partsPairTabWithNotation(parts: readonly Part[]): boolean {
		if (!this.hasSuppressed) {
			return this.plan.partsPairTabWithNotation(parts as Part[]);
		}
		const activeParts = parts.filter((p) => this.visibleNumbers(p).length > 0);
		if (activeParts.length < 2) {
			return false;
		}
		if (activeParts.some((part) => this.pairsTabWithNotation(part))) {
			return false;
		}
		const kinds: boolean[] = [];
		for (const part of activeParts) {
			for (const staff of this.visibleNumbers(part)) {
				kinds.push(this.plan.isTab(part, staff));
			}
		}
		return kinds.includes(true) && kinds.includes(false);
	}

	systemSymbol(
		parts: readonly Part[],
		partGroups: readonly PartGroup[] = [],
	): PartSymbolKind | null {
		if (!this.hasSuppressed) {
			return this.plan.systemSymbol(parts as Part[], partGroups);
		}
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

	partGroupOffset(
		group: PartGroup,
		parts: readonly Part[],
		partGroups: readonly PartGroup[],
	): number {
		if (!this.hasSuppressed) {
			return this.plan.partGroupOffset(group, parts, partGroups);
		}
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

	systemOverhang(
		parts: readonly Part[],
		partGroups: readonly PartGroup[] = [],
	): number {
		if (!this.hasSuppressed) {
			return this.plan.systemOverhang(parts as Part[], partGroups);
		}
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

	/** Per-row vertical y offsets for this system, collapsing `'collapse'` rows to zero
	 * vertical space while keeping `'spacer'` rows' slots open. Indexed by global stave row. */
	staveOffsets(parts: readonly Part[]): number[] {
		const offsets: number[] = [];
		let offset = 0;
		let prevPart: Part | null = null;
		let started = false;
		for (const part of parts) {
			const all = this.plan.visibleNumbers(part);
			const intra = this.symbolOf(part)
				? INTRA_PART_SPACING
				: INTER_PART_SPACING;
			for (const staffNumber of all) {
				if (this.modeOf(part, staffNumber) === 'collapse') {
					offsets.push(offset);
					continue;
				}
				if (started) {
					offset += prevPart === part ? intra : INTER_PART_SPACING;
				}
				offsets.push(offset);
				prevPart = part;
				started = true;
			}
		}
		return offsets;
	}

	private partGroupStep(group: PartGroup, parts: readonly Part[]): number {
		if (group.symbol === 'brace') {
			return (
				(this.groupStaveCount(parts, group) <= 1 ? 0 : BRACKET_X_SHIFT) +
				BRACE_LEFT_OVERHANG
			);
		}
		return PART_GROUP_STEP;
	}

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
			if (visible.every((n) => this.plan.isTab(part, n))) {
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
}

function resolveSystemStaffMode(
	part: Part,
	staffNumber: string,
	measures: readonly number[],
): SystemStaffMode {
	let preserveSpacing = false;
	for (const m of measures) {
		const measure = part.measures[m];
		if (!measure) {
			continue;
		}
		const details = effectiveStaffDetails(measure, staffNumber);
		if (details?.printObject !== false) {
			return 'visible';
		}
		if (
			measure
				.staffDetailsChanges(staffNumber)
				.some(
					(change) =>
						change.beat > EPSILON && change.staffDetails.printObject === true,
				)
		) {
			return 'visible';
		}
		if (measureHasNotesOnStaff(measure, staffNumber)) {
			return 'visible';
		}
		// mdom's StaffDetails.printSpacing defaults to true when omitted, so check
		// the raw attribute to reserve a cutaway slot only when explicitly requested.
		if (details.getAttribute('print-spacing') === 'yes') {
			preserveSpacing = true;
		}
	}
	return preserveSpacing ? 'spacer' : 'collapse';
}
