/*
 * The page, system and staff layout a document asks for, in vexml px: what
 * `documentLayout` follows. Read by ScoreReader.documentLayoutOf, answered per system by
 * its first measure.
 *
 * MusicXML gives every distance in tenths, a tenth of a staff space. vexml engraves a staff
 * space at 10px, so a tenth is exactly one px here, whatever `<scaling>` says: scaling ties
 * tenths to millimeters, and vexml never draws at a physical size.
 *
 * A `<print>` layout applies to the system (or page) it starts and no further, as the
 * MusicXML spec has it; everything else falls back to `<defaults>`, and what neither sets
 * falls back to vexml's own spacing (null here).
 */
import {
	PAGE_MARGIN_BOTTOM,
	PAGE_MARGIN_TOP,
	PAGE_MARGIN_X,
} from './constants';

export class DocumentLayout {
	constructor(
		private readonly defaults: LayoutBlock,
		/* Per measure index, each part's `<print>` layout there (null for a part with none). */
		private readonly prints: ReadonlyMap<
			number,
			readonly (LayoutBlock | null)[]
		>,
	) {}

	/* The page `<defaults>` sets, or null without a page width, or with margins that leave
	 * the page no room. A page height is only needed by a paged layout, and margins left out
	 * use vexml's own spacing. */
	page(): DocumentPage | null {
		const { pageWidth, pageHeight, pageMargins } = this.defaults;
		const margins = pageMargins ?? {
			left: PAGE_MARGIN_X,
			right: PAGE_MARGIN_X,
			top: PAGE_MARGIN_TOP,
			bottom: PAGE_MARGIN_BOTTOM,
		};
		if (
			pageWidth === null ||
			pageWidth <= margins.left + margins.right ||
			(pageHeight !== null && pageHeight <= margins.top + margins.bottom)
		) {
			return null;
		}
		const even = this.defaults.evenPageMargins;
		const evenWidth = even ? pageWidth - even.left - even.right : null;
		if (
			even &&
			evenWidth !== null &&
			(evenWidth <= 0 ||
				(pageHeight !== null && pageHeight <= even.top + even.bottom))
		) {
			return null;
		}
		return {
			width: pageWidth,
			height: pageHeight,
			margins,
			evenShift: even ? even.left - margins.left : 0,
			evenNarrowing:
				evenWidth !== null
					? Math.max(0, pageWidth - margins.left - margins.right - evenWidth)
					: 0,
		};
	}

	/* The height and vertical margins the page opened by the system on measure `m` asks for in
	 * a `<print>` page-layout, each null where it sets none or the result would leave the page
	 * no room. The first part that sets one wins, as for a system value. Paged layouts only:
	 * the page's width and side margins stay `<defaults>`', since the systems flow at one
	 * width. */
	pageSize(m: number): PageSize | null {
		for (const print of this.prints.get(m) ?? []) {
			const height = print?.pageHeight ?? null;
			const margins = print?.pageMargins ?? null;
			if (height === null && margins === null) {
				continue;
			}
			const own = {
				height,
				marginTop: margins?.top ?? null,
				marginBottom: margins?.bottom ?? null,
			};
			const defaults = this.page();
			const total =
				(own.height ?? defaults?.height ?? Number.POSITIVE_INFINITY) -
				(own.marginTop ?? defaults?.margins.top ?? 0) -
				(own.marginBottom ?? defaults?.margins.bottom ?? 0);
			return total > 0 ? own : null;
		}
		return null;
	}

	/* The indent from the page margins of the system opening on measure `m`. */
	systemMargins(m: number): { left: number; right: number } {
		return {
			left: this.systemValue(m, 'systemLeft') ?? 0,
			right: this.systemValue(m, 'systemRight') ?? 0,
		};
	}

	/* Px from the bottom line of the system above to the top line of the one opening on `m`. */
	systemDistance(m: number): number | null {
		return this.systemValue(m, 'systemDistance');
	}

	/* Px from the page's top margin to the top line of the system opening on `m`, when it opens
	 * a page. */
	topSystemDistance(m: number): number | null {
		return this.systemValue(m, 'topSystemDistance');
	}

	/* Px from the bottom line of the stave above to the top line of part `partIndex`'s staff
	 * `staffNumber`, in the system opening on `m`. A staff-layout naming its staff beats one
	 * naming none, and the part's own `<print>` beats `<defaults>`. */
	staffDistance(
		m: number,
		partIndex: number,
		staffNumber: string,
	): number | null {
		const print = this.prints.get(m)?.[partIndex]?.staffDistances;
		const defaults = this.defaults.staffDistances;
		return (
			print?.get(staffNumber) ??
			print?.get(ANY_STAFF) ??
			defaults.get(staffNumber) ??
			defaults.get(ANY_STAFF) ??
			null
		);
	}

	/* Whether the document starts a page at measure `m`. */
	startsPage(m: number): boolean {
		return this.prints.get(m)?.some((print) => print?.newPage) ?? false;
	}

	/* The blank pages the document leaves before the page it starts at measure `m`. The spec
	 * ignores them without new-page, so they count only where {@link startsPage} does. */
	blankPages(m: number): number {
		return this.startsPage(m)
			? Math.max(
					0,
					...(this.prints.get(m) ?? []).map((p) => p?.blankPages ?? 0),
				)
			: 0;
	}

	/* The explicit `<print page-number="...">` label for a page opened at measure `m` (with
	 * `new-page="yes"`, or on the score's opening measure 0); null when unset. */
	pageNumber(m: number): string | null {
		if (m !== 0 && !this.startsPage(m)) {
			return null;
		}
		for (const print of this.prints.get(m) ?? []) {
			if (print?.pageNumber) {
				return print.pageNumber;
			}
		}
		return null;
	}

	/* Horizontal gap before measure `m` from `<print><measure-layout><measure-distance>`, or null. */
	measureDistance(m: number): number | null {
		for (const print of this.prints.get(m) ?? []) {
			if (
				print?.measureDistance !== null &&
				print?.measureDistance !== undefined
			) {
				return print.measureDistance;
			}
		}
		return null;
	}

	// A system-layout value is the score's, not a part's: the first part that sets it wins.
	private systemValue(
		m: number,
		key: 'systemLeft' | 'systemRight' | 'systemDistance' | 'topSystemDistance',
	): number | null {
		for (const print of this.prints.get(m) ?? []) {
			const value = print?.[key];
			if (value !== null && value !== undefined) {
				return value;
			}
		}
		return this.defaults[key];
	}
}

/* The key of a `<staff-layout>` with no number, which applies to every staff. */
export const ANY_STAFF = '';

/* One `<defaults>` or `<print>`'s layout, in px, null (or absent from the map) where unset. */
export type LayoutBlock = {
	pageWidth: number | null;
	pageHeight: number | null;
	/* The odd-page (or both-page) margins. */
	pageMargins: PageMargins | null;
	/* The even-page margins, when the document gives even pages their own. */
	evenPageMargins: PageMargins | null;
	systemLeft: number | null;
	systemRight: number | null;
	systemDistance: number | null;
	topSystemDistance: number | null;
	/* Staff number (ANY_STAFF for none) to its staff-distance. */
	staffDistances: ReadonlyMap<string, number>;
	/* `<print><measure-layout><measure-distance>` in px; null when absent. */
	measureDistance?: number | null;
	/* A `<print new-page="yes">`; always false for `<defaults>`. */
	newPage: boolean;
	/* A `<print blank-page="N">`: pages left blank before the one a new-page print starts; 0
	 * for `<defaults>`. */
	blankPages: number;
	/* `<print page-number="...">`; null when absent. */
	pageNumber?: string | null;
};

export type PageMargins = {
	left: number;
	right: number;
	top: number;
	bottom: number;
};

/* What a `<print>` page-layout sets of one page; null where it leaves the default. */
export type PageSize = {
	height: number | null;
	marginTop: number | null;
	marginBottom: number | null;
};

export type DocumentPage = {
	width: number;
	height: number | null;
	/* The odd-page margins (page one is odd). */
	margins: PageMargins;
	/* How far right an even page's content starts from an odd page's: its left margin less the
	 * odd one. 0 without even margins. */
	evenShift: number;
	/* How much narrower the even page's content is than the odd page's, 0 if it is not. A paged
	 * layout flows every system to the narrower. */
	evenNarrowing: number;
};
