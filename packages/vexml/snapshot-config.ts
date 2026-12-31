import {
	type Config,
	DEFAULT_FONT_CONFIG,
	type GapAppearance,
	type GapHatchStyle,
	type Layout,
	type PagedLayout,
	type PanoramicLayout,
	type StandardLayout,
} from './config';
import { type CanonicalStaffFilter, normalizeStaffFilter } from './stave-plan';

export function snapshotConfig(config: Config): SnapshotConfig {
	const font = (
		override: Config['fonts']['notation'],
		family: string,
	): SnapshotFont => ({
		family: override?.family ?? family,
		url: override?.url ?? null,
	});
	return {
		layout: layoutOf(config.layout),
		noteSpacing: config.noteSpacing,
		softmaxFactor: config.softmaxFactor,
		systemSpacing: config.systemSpacing,
		showPartLabels: config.showPartLabels,
		showHeader: config.showHeader,
		measureNumbering: config.measureNumbering,
		showTabSlideText: config.showTabSlideText,
		...(config.showTabHammerPullText
			? { showTabHammerPullText: true as const }
			: {}),
		...(config.showTabTuplets ? { showTabTuplets: true as const } : {}),
		tabStemPlacement: config.tabStemPlacement,
		...(config.crossStaffBeaming === 'outer'
			? { crossStaffBeaming: 'outer' as const }
			: {}),
		showTabs: config.showTabs,
		showNotation: config.showNotation,
		...(() => {
			const filter = normalizeStaffFilter(config.staffFilter);
			return filter ? { staffFilter: filter } : {};
		})(),
		minLastSystemFill: config.minLastSystemFill,
		stretchSingleSystem: config.stretchSingleSystem,
		maxSystemFill: config.maxSystemFill,
		fonts: {
			notation: font(
				config.fonts.notation,
				DEFAULT_FONT_CONFIG.notation.family,
			),
			text: font(config.fonts.text, DEFAULT_FONT_CONFIG.text.family),
		},
		documentFonts: config.documentFonts,
		...(config.gapStyle ? { gapStyle: config.gapStyle } : {}),
		gaps: config.gaps.map((gap) => ({
			beforeMeasureIndex: gap.beforeMeasureIndex ?? null,
			beforeBarIndex: gap.beforeBarIndex ?? null,
			measureIndex: gap.measure?.index ?? null,
			durationMs: gap.durationMs,
			...(gap.appearance !== undefined ? { appearance: gap.appearance } : {}),
			label: gap.label ?? null,
			...(gap.sublabel !== undefined ? { sublabel: gap.sublabel } : {}),
			...(gap.showDuration !== undefined
				? { showDuration: gap.showDuration }
				: {}),
			minWidth: gap.minWidth ?? null,
			style: gap.style
				? {
						fontFamily: gap.style.fontFamily ?? null,
						fontSize: gap.style.fontSize ?? null,
						...(gap.style.fontWeight !== undefined
							? { fontWeight: gap.style.fontWeight }
							: {}),
						fontColor: gap.style.fontColor ?? null,
						...(gap.style.sublabelColor !== undefined
							? { sublabelColor: gap.style.sublabelColor }
							: {}),
						fill: gap.style.fill ?? null,
						border: gap.style.border ?? null,
						...(gap.style.borderRadius !== undefined
							? { borderRadius: gap.style.borderRadius }
							: {}),
						...(gap.style.hatch !== undefined
							? { hatch: gap.style.hatch }
							: {}),
						...(gap.style.staffOpacity !== undefined
							? { staffOpacity: gap.style.staffOpacity }
							: {}),
					}
				: null,
		})),
	};
}

/* The part of a resolved Config that shapes what a snapshot holds: everything the engraving,
 * the element geometry or the timeline depends on, in a fixed key order so two compare as JSON.
 * What only sizes or places the stage (width, height, their caps, the scroll container), the
 * pixel ratio and the colors are left out: a snapshot engraves at its reference width and
 * replays at any, and its ink takes the colors it is painted with (see Ink). */
export type SnapshotConfig = {
	layout: SnapshotLayout;
	noteSpacing: number;
	softmaxFactor: number;
	systemSpacing: number;
	showPartLabels: boolean;
	showHeader: boolean;
	measureNumbering: Config['measureNumbering'];
	showTabSlideText: boolean;
	showTabHammerPullText?: true;
	showTabTuplets?: true;
	tabStemPlacement: Config['tabStemPlacement'];
	crossStaffBeaming?: 'outer';
	showTabs: boolean;
	showNotation: boolean;
	staffFilter?: CanonicalStaffFilter;
	minLastSystemFill: number;
	stretchSingleSystem: boolean;
	maxSystemFill: number;
	fonts: { notation: SnapshotFont; text: SnapshotFont };
	documentFonts: boolean;
	gapStyle?: Config['gapStyle'];
	gaps: SnapshotGap[];
};

/* A Layout as recorded: documentLayout only when it follows the document (see documentLayoutOf). */
type SnapshotLayout =
	| DocumentLayoutKnob<StandardLayout>
	| PanoramicLayout
	| DocumentLayoutKnob<PagedLayout>;

type DocumentLayoutKnob<T extends StandardLayout | PagedLayout> = Omit<
	T,
	'documentLayout'
> & { documentLayout?: 'follow' | 'strict' };

type SnapshotFont = {
	family: string;
	url: string | null;
};

/* A gap as placed: a document gap names its measure by index. */
type SnapshotGap = {
	beforeMeasureIndex: number | null;
	beforeBarIndex: number | null;
	measureIndex: number | null;
	durationMs: number;
	appearance?: GapAppearance;
	label: string | null;
	sublabel?: string;
	showDuration?: boolean;
	minWidth: number | null;
	style: {
		fontFamily: string | null;
		fontSize: number | null;
		fontWeight?: string | number;
		fontColor: string | null;
		sublabelColor?: string;
		fill: string | null;
		border: string | null;
		borderRadius?: number;
		hatch?: GapHatchStyle | false;
		staffOpacity?: number;
	} | null;
};

/* The layout's own knobs in a fixed order, whatever order the caller wrote them in. */
function layoutOf(layout: Layout): SnapshotLayout {
	switch (layout.type) {
		case 'standard':
			return {
				type: layout.type,
				referenceWidth: layout.referenceWidth,
				honorSystemBreaks: layout.honorSystemBreaks,
				...documentLayoutOf(layout),
				overflow: layout.overflow,
			};
		case 'panoramic':
			return {
				type: layout.type,
				stickySignatures: layout.stickySignatures,
				scale: layout.scale,
				fitHeight: layout.fitHeight,
			};
		case 'paged':
			return {
				type: layout.type,
				pageWidth: layout.pageWidth,
				pageHeight: layout.pageHeight,
				margin: layout.margin,
				honorSystemBreaks: layout.honorSystemBreaks,
				...documentLayoutOf(layout),
				overflow: layout.overflow,
			};
	}
}

/* documentLayout, recorded only when it follows the document: it came after snapshots did, and a
 * snapshot made without it laid the score out exactly as one that ignores the document, so it
 * still matches. */
function documentLayoutOf(layout: StandardLayout | PagedLayout): {
	documentLayout?: 'follow' | 'strict';
	honorPageLayout?: false;
} {
	return layout.documentLayout === 'ignore'
		? {}
		: {
				documentLayout: layout.documentLayout,
				...(layout.type === 'standard' && layout.honorPageLayout === false
					? { honorPageLayout: false as const }
					: {}),
			};
}
