import { Rect } from 'core/geometry';
import type { Gap, GapAppearance, GapDefaults, GapStyle } from './config';

export interface ResolvedGapOptions {
	readonly appearance: GapAppearance;
	readonly showDuration: boolean;
	readonly style: GapStyle;
}

export type GapCardPlacement = 'leading' | 'trailing' | 'mid' | 'mid-start';

export interface GapCardGeometry {
	readonly rect: Rect;
	readonly radius: number;
	readonly compact: boolean;
	readonly appearance: GapAppearance;
	readonly placement: GapCardPlacement;
	readonly spanBounds: {
		readonly left: number;
		readonly right: number;
		readonly top: number;
		readonly bottom: number;
	};
}

export interface GapCardText {
	readonly label: string | null;
	readonly sublabel: string | null;
}

/** Merge score-wide `gapStyle` defaults with per-gap overrides. */
export function resolveGapOptions(
	gap: Pick<Gap, 'appearance' | 'showDuration' | 'style'>,
	defaults?: GapDefaults,
): ResolvedGapOptions {
	const appearance: GapAppearance =
		gap.appearance ?? defaults?.appearance ?? 'hatch';
	const showDuration =
		gap.showDuration ?? defaults?.showDuration ?? appearance !== 'legacy';
	let mergedHatch: GapStyle['hatch'];
	if (gap.style?.hatch === false) {
		mergedHatch = false;
	} else if (gap.style?.hatch !== undefined) {
		mergedHatch = {
			...(defaults?.hatch && typeof defaults.hatch === 'object'
				? defaults.hatch
				: {}),
			...gap.style.hatch,
		};
	} else if (defaults?.hatch !== undefined) {
		mergedHatch = defaults.hatch;
	}
	const style: GapStyle = {
		...(defaults?.fontFamily !== undefined
			? { fontFamily: defaults.fontFamily }
			: {}),
		...(defaults?.fontSize !== undefined
			? { fontSize: defaults.fontSize }
			: {}),
		...(defaults?.fontWeight !== undefined
			? { fontWeight: defaults.fontWeight }
			: {}),
		...(defaults?.fontColor !== undefined
			? { fontColor: defaults.fontColor }
			: {}),
		...(defaults?.sublabelColor !== undefined
			? { sublabelColor: defaults.sublabelColor }
			: {}),
		...(defaults?.fill !== undefined ? { fill: defaults.fill } : {}),
		...(defaults?.border !== undefined ? { border: defaults.border } : {}),
		...(defaults?.borderRadius !== undefined
			? { borderRadius: defaults.borderRadius }
			: {}),
		...(defaults?.staffOpacity !== undefined
			? { staffOpacity: defaults.staffOpacity }
			: {}),
		...gap.style,
		...(mergedHatch !== undefined ? { hatch: mergedHatch } : {}),
	};
	return { appearance, showDuration, style };
}

/** Format a gap's duration in milliseconds as a calm clock string (`m:ss`). */
export function formatGapDuration(durationMs: number): string {
	const total = Math.floor(Math.max(0, durationMs) / 1000);
	const mins = Math.floor(total / 60);
	const secs = total % 60;
	return `${mins}:${String(secs).padStart(2, '0')}`;
}

/** Resolve what primary label and secondary sublabel (duration or custom) a gap displays. */
export function resolveGapText(
	gap: Pick<
		Gap,
		| 'label'
		| 'sublabel'
		| 'showDuration'
		| 'durationMs'
		| 'appearance'
		| 'style'
	>,
	defaults?: GapDefaults,
): GapCardText {
	const opts = resolveGapOptions(gap, defaults);
	const label = gap.label?.trim() || null;
	let sublabel: string | null;
	if (gap.sublabel !== undefined) {
		sublabel = gap.sublabel.trim() || null;
	} else if (!opts.showDuration) {
		sublabel = null;
	} else {
		const formatted = formatGapDuration(gap.durationMs);
		// Avoid duplicating the clock when a caller already passed the duration as `label`.
		sublabel = label === formatted ? null : formatted;
	}
	return { label, sublabel };
}

/** Corner radius for a gap card of a given height and appearance, honoring an explicit override. */
export function gapCardRadius(
	height: number,
	override?: number,
	appearance: GapAppearance = 'hatch',
): number {
	if (appearance === 'legacy') {
		return Math.max(0, Math.min(override ?? 0, height / 2));
	}
	const compactHeight = height <= GAP_CARD_COMPACT_HEIGHT;
	let defaultRadius = compactHeight ? GAP_CARD_COMPACT_RADIUS : GAP_CARD_RADIUS;
	if (appearance === 'pill') {
		defaultRadius = compactHeight ? 8 : GAP_PILL_RADIUS;
	} else if (appearance === 'hatch' || appearance === 'veil') {
		defaultRadius = compactHeight ? 4 : GAP_HATCH_EDGE_RADIUS;
	}
	const base = override ?? defaultRadius;
	return Math.max(0, Math.min(base, height / 2));
}

/** Compute the visual card/pill/legacy box inside a gap measure's column bounds. */
export function gapCardBox(
	bounds: { left: number; right: number; top: number; bottom: number },
	placement: GapCardPlacement,
	opts?: GapCardBoxOptions,
): GapCardGeometry {
	const appearance = opts?.appearance ?? 'hatch';
	const spanH = Math.max(0, bounds.bottom - bounds.top);
	const compact = spanH <= GAP_CARD_COMPACT_HEIGHT;

	if (appearance === 'legacy') {
		const rect = new Rect(
			bounds.left,
			bounds.top,
			Math.max(0, bounds.right - bounds.left),
			spanH,
		);
		return {
			rect,
			radius: gapCardRadius(spanH, opts?.radiusOverride, 'legacy'),
			compact,
			appearance,
			placement,
			spanBounds: bounds,
		};
	}

	if (appearance === 'hatch' || appearance === 'veil') {
		const isEdge = placement === 'leading' || placement === 'trailing';
		if (!isEdge) {
			const padL = placement === 'mid-start' ? 2 : 0.5;
			const padR = 0.5;
			const x = bounds.left + padL;
			const w = Math.max(0, bounds.right - padR - x);
			return {
				rect: new Rect(x, bounds.top, w, spanH),
				radius: 0,
				compact,
				appearance,
				placement,
				spanBounds: bounds,
			};
		}
		const padL = placement === 'trailing' ? GAP_CARD_EDGE_INSET : 0;
		const padV = compact ? 1 : 2;
		const x = bounds.left + padL;
		const w = Math.max(0, bounds.right - x);
		const y = bounds.top + padV;
		const h = Math.max(0, spanH - padV * 2);
		const radius = Math.min(
			gapCardRadius(h, opts?.radiusOverride, appearance),
			w / 2,
		);
		return {
			rect: new Rect(x, y, w, h),
			radius,
			compact,
			appearance,
			placement,
			spanBounds: bounds,
		};
	}

	let padL = GAP_CARD_MID_INSET;
	if (placement === 'leading') {
		padL = 0;
	} else if (placement === 'trailing') {
		padL = GAP_CARD_EDGE_INSET;
	} else if (placement === 'mid-start') {
		padL = GAP_CARD_SYSTEM_START_INSET;
	}
	const padR =
		placement === 'leading' || placement === 'trailing'
			? 0
			: GAP_CARD_MID_INSET;
	const x = bounds.left + padL;
	const w = Math.max(0, bounds.right - padR - x);

	if (appearance === 'pill' && !compact) {
		let labelLines = 0;
		if (opts?.hasLabel) {
			labelLines = opts.multiLine ? 2 : 1;
		}
		const contentLines = labelLines + (opts?.hasSublabel ? 1 : 0);
		let targetH = 38;
		if (contentLines >= 3) {
			targetH = 72;
		} else if (contentLines === 2) {
			targetH = 56;
		}
		const h = Math.min(Math.max(0, spanH - 6), targetH);
		const y = bounds.top + (spanH - h) / 2;
		const pillW = opts?.hasLabel ? w : Math.min(w, 84);
		const pillX = x + (w - pillW) / 2;
		const radius = Math.min(
			gapCardRadius(h, opts?.radiusOverride, 'pill'),
			pillW / 2,
		);
		return {
			rect: new Rect(pillX, y, pillW, h),
			radius,
			compact,
			appearance,
			placement,
			spanBounds: bounds,
		};
	}

	const padV = compact ? 1 : 3;
	const y = bounds.top + padV;
	const h = Math.max(0, spanH - padV * 2);
	const radius = Math.min(
		gapCardRadius(h, opts?.radiusOverride, appearance),
		w / 2,
	);
	return {
		rect: new Rect(x, y, w, h),
		radius,
		compact,
		appearance,
		placement,
		spanBounds: bounds,
	};
}

/** Optional geometry overrides when computing a gap card box. */
export interface GapCardBoxOptions {
	appearance?: GapAppearance;
	radiusOverride?: number;
	hasLabel?: boolean;
	hasSublabel?: boolean;
	multiLine?: boolean;
}

/**
 * Estimate the inner card width (excluding outer barline insets) a gap needs during layout.
 * Multi-staff systems get a taller proportion floor (`86px`) so short gaps never read as skinny
 * vertical slabs; long labels budget for a balanced two-line wrap up to GAP_CARD_MAX_AUTO_WIDTH.
 */
export function estimateGapCardWidth(
	gap: Gap,
	defaults?: GapDefaults,
	multiStaff = false,
): number {
	const opts = resolveGapOptions(gap, defaults);
	if (opts.appearance === 'legacy') {
		if (!gap.label) {
			return 0;
		}
		const fontSize = opts.style.fontSize ?? GAP_LEGACY_FONT_SIZE;
		return Math.ceil(gap.label.length * fontSize * 0.58) + 24;
	}
	const { label, sublabel } = resolveGapText(gap, defaults);
	const fontSize =
		opts.style.fontSize ??
		(multiStaff ? GAP_CARD_FONT_SIZE : GAP_CARD_COMPACT_FONT_SIZE);
	const charW = fontSize * 0.56;
	let textWidth = 0;
	if (label) {
		const single = Math.ceil(label.length * charW) + GAP_CARD_TEXT_PAD_X * 2;
		if (single <= GAP_CARD_MAX_AUTO_WIDTH) {
			textWidth = single;
		} else {
			// Cap two-line auto-sizing so long commentary wraps instead of crowding neighboring bars.
			const twoLine =
				Math.ceil((label.length / 2) * charW) + GAP_CARD_TEXT_PAD_X * 2 + 10;
			textWidth = Math.min(GAP_CARD_MAX_AUTO_WIDTH, Math.max(120, twoLine));
		}
	}
	if (sublabel) {
		const subSize = multiStaff
			? GAP_CARD_SUBLABEL_SIZE
			: GAP_CARD_COMPACT_SUBLABEL_SIZE;
		const subW =
			Math.ceil(sublabel.length * subSize * 0.58) + GAP_CARD_TEXT_PAD_X * 2;
		textWidth = Math.max(textWidth, subW);
	}
	const floor = multiStaff ? GAP_CARD_TALL_MIN_WIDTH : GAP_CARD_MIN_WIDTH;
	return Math.max(floor, textWidth);
}

/** Wrap text into at most `maxLines` lines fitting `maxWidth`, ellipsizing any overflow. */
export function wrapGapLines(
	text: string,
	maxWidth: number,
	maxLines: number,
	measure: (s: string) => number,
): string[] {
	const trimmed = text.trim();
	if (!trimmed || maxLines <= 0 || maxWidth <= 0) {
		return [];
	}
	const ellipsize = (line: string): string => {
		if (measure(line) <= maxWidth) {
			return line;
		}
		const ellipsis = '…';
		if (measure(ellipsis) > maxWidth) {
			return '';
		}
		let lo = 0;
		let hi = line.length;
		while (lo < hi) {
			const mid = Math.ceil((lo + hi) / 2);
			const candidate = `${line.slice(0, mid).trimEnd()}${ellipsis}`;
			if (measure(candidate) <= maxWidth) {
				lo = mid;
			} else {
				hi = mid - 1;
			}
		}
		const prefix = line.slice(0, lo).trimEnd();
		return prefix ? `${prefix}${ellipsis}` : ellipsis;
	};

	if (maxLines === 1) {
		const fitted = ellipsize(trimmed);
		return fitted ? [fitted] : [];
	}

	const words = trimmed.split(/\s+/);
	const lines: string[] = [];
	let current = '';
	for (let i = 0; i < words.length; i++) {
		const word = words[i] ?? '';
		const candidate = current ? `${current} ${word}` : word;
		if (measure(candidate) <= maxWidth) {
			current = candidate;
			continue;
		}
		if (!current) {
			// Single word wider than the card: ellipsize rather than letting ink spill over barlines.
			if (lines.length === maxLines - 1) {
				const rest = words.slice(i).join(' ');
				const fitted = ellipsize(rest);
				if (fitted) {
					lines.push(fitted);
				}
				return lines;
			}
			const fitted = ellipsize(word);
			if (fitted) {
				lines.push(fitted);
			}
			continue;
		}
		lines.push(current);
		if (lines.length === maxLines - 1) {
			const rest = words.slice(i).join(' ');
			const fitted = ellipsize(rest);
			if (fitted) {
				lines.push(fitted);
			}
			return lines;
		}
		current = word;
	}
	if (current) {
		const fitted = ellipsize(current);
		if (fitted) {
			lines.push(fitted);
		}
	}
	return lines;
}

/** Apply an alpha channel to a CSS color (hex, rgb/rgba, or fallback via color-mix). */
export function withColorAlpha(color: string, alpha: number): string | null {
	const clamped = Math.max(0, Math.min(1, alpha));
	const rgb = parseRgb(color);
	if (rgb) {
		const rounded = Math.round(clamped * 1000) / 1000;
		return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${rounded})`;
	}
	const trimmed = color.trim();
	if (!trimmed) {
		return null;
	}
	return `color-mix(in srgb, ${trimmed} ${Math.round(clamped * 100)}%, transparent)`;
}

/** Inner width floor (px) on single staves so short or unlabeled gaps stay legible. */
export const GAP_CARD_MIN_WIDTH = 68;
/** Inner width floor (px) on multi-staff systems so tall cards never collapse into skinny slabs. */
export const GAP_CARD_TALL_MIN_WIDTH = 86;
/** Auto-width cap (px) for wrapped gap labels when the caller does not ask for a wider minWidth. */
export const GAP_CARD_MAX_AUTO_WIDTH = 172;
/** Horizontal breathing room (px) on each side of a mid-score gap card inside its measure column. */
export const GAP_CARD_MID_INSET = 7;
/** Breathing room (px) between an edge gap card and the adjacent barline or system bracket. */
export const GAP_CARD_EDGE_INSET = 8;
/** Clearance (px) right of opening signatures when a mid-score gap starts a system. */
export const GAP_CARD_SYSTEM_START_INSET = 4;
/** Height threshold (px) below which a gap uses compact single-staff proportions. */
export const GAP_CARD_COMPACT_HEIGHT = 50;
/** Default corner radii (px) for multi-staff cards, compact single-staff cards, and pills. */
export const GAP_CARD_RADIUS = 8;
export const GAP_CARD_COMPACT_RADIUS = 5;
export const GAP_PILL_RADIUS = 11;
export const GAP_HATCH_EDGE_RADIUS = 5;
/** Diagonal hatch line pitch (px) for the `'hatch'` preset. */
export const GAP_HATCH_SPACING = 8;
/** Horizontal inner text padding (px) inside a gap card. */
export const GAP_CARD_TEXT_PAD_X = 12;
/** Default true-pixel font sizes for multi-staff and compact single-staff gap labels. */
export const GAP_CARD_FONT_SIZE = 14;
export const GAP_CARD_COMPACT_FONT_SIZE = 12;
export const GAP_CARD_SUBLABEL_SIZE = 12;
export const GAP_CARD_COMPACT_SUBLABEL_SIZE = 11;
export const GAP_CARD_SOLO_DURATION_SIZE = 13;
export const GAP_LEGACY_FONT_SIZE = 16;
/** Default font weight for primary gap labels. */
export const GAP_CARD_FONT_WEIGHT = '500';
/** Height (px) of the quiet bottom playback progress rail inside an active gap card. */
export const GAP_RAIL_HEIGHT = 3.5;
export const GAP_RAIL_COMPACT_HEIGHT = 2.5;

type Rgb = readonly [number, number, number];

function parseRgb(color: string): Rgb | null {
	const text = color.trim().toLowerCase();
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text)?.[1];
	if (hex) {
		const full =
			hex.length === 3 ? [...hex].map((ch) => ch + ch).join('') : hex;
		return [
			Number.parseInt(full.slice(0, 2), 16),
			Number.parseInt(full.slice(2, 4), 16),
			Number.parseInt(full.slice(4, 6), 16),
		];
	}
	const rgb =
		/^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/.exec(
			text,
		);
	if (rgb) {
		return [
			Math.round(Number(rgb[1])),
			Math.round(Number(rgb[2])),
			Math.round(Number(rgb[3])),
		];
	}
	return null;
}
