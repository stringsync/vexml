import { Rect } from 'core/geometry';
import { CURSOR_COLOR, CURSOR_WIDTH_PX } from './constants';
import type { CursorView } from './cursor-view';
import type { CursorChangeEvent, CursorGap } from './events';
import {
	GAP_CARD_COMPACT_HEIGHT,
	GAP_RAIL_COMPACT_HEIGHT,
	GAP_RAIL_HEIGHT,
	withColorAlpha,
} from './gap-card';
import type { Marker } from './marker';

/*
 * vexml's built-in CursorView: a thin vertical bar spanning the system on musical measures and
 * inside non-musical gaps (default: full per-system-height vertical caret paired with a
 * configurable soft left-to-right elapsed wash clipped inside the gap card, with no bottom rail).
 * Every piece is a Marker, not ink on a layer, so per-frame updates stay compositor-only and keep
 * iOS WebKit's GPU canvas budget intact. Callers who want something else implement CursorView
 * themselves; this is what Score.createPlayhead returns.
 */

/** How the built-in Playhead presents playback inside a non-musical gap measure.
 * - `'caret-wash'` (default): full per-system-height vertical caret gliding across the gap with a soft elapsed wash clipped inside the gap card, no bottom rail
 * - `'caret'`: full per-system-height vertical caret gliding across the gap, no wash or bottom rail
 * - `'fill'`: smooth left-to-right progress wash + quiet bottom rail, no vertical caret
 * - `'rail'`: soft active card tint + clipped bottom progress rail, no vertical caret
 * - `'highlight'`: hide vertical caret, show subtle active highlight only */
export type GapCursorMode =
	| 'caret-wash'
	| 'caret'
	| 'fill'
	| 'rail'
	| 'highlight';

export interface PlayheadOptions {
	color?: string;
	widthPx?: number;
	/** How the playhead behaves inside non-musical gap measures (default: `'caret-wash'`, or `'caret'` when `gapWash` is `false`). */
	gapMode?: GapCursorMode;
	/** Whether the default caret presentation pairs with a soft left-to-right elapsed wash clipped inside the gap card (default: `true`). */
	gapWash?: boolean;
}

/** Internal constructor options for Playhead, including optional lazy gap markers. */
export interface PlayheadConstructorOptions extends PlayheadOptions {
	gapMarkers?: PlayheadGapMarkers | (() => PlayheadGapMarkers);
}

/** Optional extra markers for the active gap card's soft tint/wash, track, and bottom progress rail. */
export interface PlayheadGapMarkers {
	readonly tint: Marker;
	readonly track: Marker;
	readonly rail: Marker;
}

export class Playhead implements CursorView {
	private readonly color: string;
	private readonly gapTint: string;
	private readonly gapHighlightTint: string;
	private readonly gapFillWash: string;
	private readonly gapBorder: string;
	private readonly gapTrack: string;
	private widthPx: number;
	private gapMode: GapCursorMode;
	private visible = true;
	private event: CursorChangeEvent | null = null;
	private gapMarkers: PlayheadGapMarkers | null;
	private readonly gapMarkerFactory: (() => PlayheadGapMarkers) | null;

	constructor(
		private readonly marker: Marker,
		opts?: PlayheadConstructorOptions,
	) {
		this.color = opts?.color ?? CURSOR_COLOR;
		this.gapTint = withColorAlpha(this.color, 0.075) ?? this.color;
		this.gapHighlightTint = withColorAlpha(this.color, 0.09) ?? this.color;
		this.gapFillWash = withColorAlpha(this.color, 0.085) ?? this.color;
		this.gapBorder = withColorAlpha(this.color, 0.44) ?? this.color;
		this.gapTrack = withColorAlpha(this.color, 0.15) ?? this.color;
		this.widthPx = opts?.widthPx ?? CURSOR_WIDTH_PX;
		const defaultMode: GapCursorMode =
			opts?.gapWash === false ? 'caret' : 'caret-wash';
		this.gapMode = opts?.gapMode ?? defaultMode;
		const gapMarkers = opts?.gapMarkers;
		this.gapMarkers =
			typeof gapMarkers === 'function' ? null : (gapMarkers ?? null);
		this.gapMarkerFactory =
			typeof gapMarkers === 'function' ? gapMarkers : null;
		this.marker.hide();
		this.hideGap();
	}

	/** Hide the playhead without detaching its cursor or changing playback position. */
	setVisible(visible: boolean): void {
		if (this.visible === visible) {
			return;
		}
		this.visible = visible;
		if (this.event) {
			this.render(this.event);
		}
	}

	/** Change the bar's width (score px) and redraw it where it is, e.g. on a 'resize' that
	 * rescaled the score, to keep it a constant on-screen width. */
	setWidthPx(widthPx: number): void {
		this.widthPx = widthPx;
		if (this.event) {
			this.render(this.event);
		}
	}

	/** Change how the playhead renders inside non-musical gaps live without re-rendering the score. */
	setGapMode(mode: GapCursorMode): void {
		if (this.gapMode === mode) {
			return;
		}
		this.gapMode = mode;
		if (this.event) {
			this.render(this.event);
		}
	}

	/** Toggle the soft left-to-right elapsed wash drawn behind the caret inside gaps. */
	setGapWash(enabled: boolean): void {
		const next: GapCursorMode = enabled ? 'caret-wash' : 'caret';
		if (this.gapMode === next) {
			return;
		}
		this.gapMode = next;
		if (this.event) {
			this.render(this.event);
		}
	}

	render(event: CursorChangeEvent): void {
		this.event = event;
		if (!this.visible) {
			this.marker.hide();
			this.hideGap();
			return;
		}
		if (
			event.gap &&
			this.gapMode !== 'caret' &&
			this.gapMode !== 'caret-wash'
		) {
			this.renderGap(event.gap);
			return;
		}
		if (event.gap && this.gapMode === 'caret-wash') {
			this.renderGapWash(event.gap);
		} else {
			this.hideGap();
		}
		const rect = event.position.rect;
		// Straddle the onset x so the bar sits on the note it marks, maintaining the system's full height.
		this.marker.show(
			new Rect(rect.x - this.widthPx / 2, rect.y, this.widthPx, rect.h),
			this.color,
		);
	}

	dispose(): void {
		this.marker.dispose();
		this.gapMarkers?.tint.dispose();
		this.gapMarkers?.track.dispose();
		this.gapMarkers?.rail.dispose();
	}

	private renderGapWash(gap: CursorGap): void {
		const { rect, radius, progress } = gap;
		const clamped = Math.max(0, Math.min(1, progress));
		const washW = clamped * rect.w;
		if (washW <= 0) {
			this.hideGap();
			return;
		}
		if (!this.gapMarkers && this.gapMarkerFactory) {
			this.gapMarkers = this.gapMarkerFactory();
		}
		const gapMarkers = this.gapMarkers;
		if (!gapMarkers) {
			return;
		}
		gapMarkers.tint.show(
			new Rect(rect.x, rect.y, washW, rect.h),
			this.gapFillWash,
			{ clip: { rect, radius } },
		);
		gapMarkers.track.hide();
		gapMarkers.rail.hide();
	}

	private renderGap(gap: CursorGap): void {
		const { rect, radius, progress } = gap;
		const railH =
			rect.h <= GAP_CARD_COMPACT_HEIGHT
				? GAP_RAIL_COMPACT_HEIGHT
				: GAP_RAIL_HEIGHT;
		const railY = rect.bottom - railH;
		const clamped = Math.max(0, Math.min(1, progress));
		const railW = clamped * rect.w;
		const clip = { rect, radius };

		if (!this.gapMarkers && this.gapMarkerFactory) {
			this.gapMarkers = this.gapMarkerFactory();
		}
		const gapMarkers = this.gapMarkers;
		// Keep crisp black musical barlines unobstructed on flush mid-score measures (`radius === 0`).
		const activeBorder =
			radius > 0 ? { borderColor: this.gapBorder, borderWidth: 1.5 } : {};
		if (gapMarkers) {
			this.marker.hide();
			if (this.gapMode === 'highlight') {
				gapMarkers.tint.show(rect, this.gapHighlightTint, {
					radius,
					...activeBorder,
				});
				gapMarkers.track.hide();
				gapMarkers.rail.hide();
				return;
			}
			if (this.gapMode === 'fill') {
				if (railW > 0) {
					gapMarkers.tint.show(
						new Rect(rect.x, rect.y, railW, rect.h),
						this.gapFillWash,
						{ clip },
					);
				} else {
					gapMarkers.tint.hide();
				}
				gapMarkers.track.show(
					new Rect(rect.x, railY, rect.w, railH),
					this.gapTrack,
					{ clip },
				);
				if (railW > 0) {
					gapMarkers.rail.show(
						new Rect(rect.x, railY, railW, railH),
						this.color,
						{ clip },
					);
				} else {
					gapMarkers.rail.hide();
				}
				return;
			}
			gapMarkers.tint.show(rect, this.gapTint, {
				radius,
				...activeBorder,
			});
			gapMarkers.track.show(
				new Rect(rect.x, railY, rect.w, railH),
				this.gapTrack,
				{ clip },
			);
			if (railW > 0) {
				gapMarkers.rail.show(
					new Rect(rect.x, railY, railW, railH),
					this.color,
					{ clip },
				);
			} else {
				gapMarkers.rail.hide();
			}
			return;
		}

		// Single-marker fallback when constructed without gap markers.
		if (this.gapMode === 'highlight') {
			this.marker.show(rect, this.gapHighlightTint, {
				radius,
				...activeBorder,
			});
			return;
		}
		if (railW > 0) {
			const fallbackRect =
				this.gapMode === 'fill'
					? new Rect(rect.x, rect.y, railW, rect.h)
					: new Rect(rect.x, railY, railW, railH);
			this.marker.show(
				fallbackRect,
				this.gapMode === 'fill' ? this.gapFillWash : this.color,
				{ clip },
			);
		} else {
			this.marker.hide();
		}
	}

	private hideGap(): void {
		this.gapMarkers?.tint.hide();
		this.gapMarkers?.track.hide();
		this.gapMarkers?.rail.hide();
	}
}
