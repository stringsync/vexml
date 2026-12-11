import type {
	Marker,
	MarkerClip,
	MarkerOptions,
	MarkerRadius,
	MarkerRect,
} from './marker';
import type { Stage } from './stage';

/* Where score space lands inside the container: the base canvas's offset and its CSS scale. */
export interface MarkerFrame {
	left: number;
	top: number;
	sx: number;
	sy: number;
}

/*
 * The production Marker: an absolutely positioned <div> over the base canvas. The Stage hands it
 * the score-to-container frame on every relayout, so show() never reads layout: a per-frame
 * getBoundingClientRect after the page has changed would force a synchronous reflow. Position
 * rides on `transform` so a move is composited without layout; width/height, border and corner
 * radius are only written when they change (a playhead's height changes once per system).
 */
export class ManagedMarker implements Marker {
	private rect: MarkerRect | null = null;
	private color = '';
	private radius: MarkerRadius = 0;
	private borderColor: string | null = null;
	private borderWidth = 0;
	private clip: MarkerClip | null = null;
	private size = '';
	private corners = '';
	private border = '';
	private clipPath = '';

	constructor(
		private readonly el: HTMLDivElement,
		private frame: MarkerFrame,
		private readonly stage: Stage,
		// Where the marker stacks: its z-index (0 when unset) and its creation order, which is its
		// DOM order among the stage's overlays. A loupe paints overlays in the same order.
		readonly zIndex: number,
		readonly order: number,
	) {
		this.el.style.boxSizing = 'border-box';
	}

	show(rect: MarkerRect, color: string, opts?: MarkerOptions): void {
		this.rect = rect;
		this.radius = opts?.radius ?? 0;
		this.borderColor = opts?.borderColor ?? null;
		this.borderWidth = this.borderColor ? (opts?.borderWidth ?? 1) : 0;
		this.clip = opts?.clip ?? null;
		if (color !== this.color) {
			this.color = color;
			this.el.style.backgroundColor = color;
		}
		this.el.style.display = '';
		this.apply();
	}

	hide(): void {
		this.rect = null;
		this.el.style.display = 'none';
	}

	relayout(frame: MarkerFrame): void {
		this.frame = frame;
		if (this.rect) {
			this.apply();
		}
	}

	// Draw the box as it shows, into a context already mapped to score space (a loupe's).
	paint(ctx: CanvasRenderingContext2D): void {
		const rect = this.rect;
		if (!rect) {
			return;
		}
		if (this.clip) {
			ctx.save();
			ctx.beginPath();
			ctx.roundRect(
				this.clip.rect.x,
				this.clip.rect.y,
				this.clip.rect.w,
				this.clip.rect.h,
				this.clip.radius,
			);
			ctx.clip();
		}
		const radii = normalizeRadii(this.radius);
		const rounded = radii.some((r) => r > 0);
		ctx.fillStyle = this.color;
		if (rounded) {
			ctx.beginPath();
			ctx.roundRect(rect.x, rect.y, rect.w, rect.h, [...radii]);
			ctx.fill();
		} else {
			ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
		}
		if (this.borderColor && this.borderWidth > 0) {
			const inset = this.borderWidth / 2;
			ctx.strokeStyle = this.borderColor;
			ctx.lineWidth = this.borderWidth;
			if (rounded) {
				ctx.beginPath();
				ctx.roundRect(
					rect.x + inset,
					rect.y + inset,
					Math.max(0, rect.w - this.borderWidth),
					Math.max(0, rect.h - this.borderWidth),
					radii.map((r) => Math.max(0, r - inset)),
				);
				ctx.stroke();
			} else {
				ctx.strokeRect(
					rect.x + inset,
					rect.y + inset,
					Math.max(0, rect.w - this.borderWidth),
					Math.max(0, rect.h - this.borderWidth),
				);
			}
		}
		if (this.clip) {
			ctx.restore();
		}
	}

	dispose(): void {
		this.el.remove();
		this.stage.forgetMarker(this);
	}

	private apply(): void {
		const rect = this.rect;
		if (!rect) {
			return;
		}
		const { left, top, sx, sy } = this.frame;
		const size = `${rect.w * sx}px ${rect.h * sy}px`;
		if (size !== this.size) {
			this.size = size;
			this.el.style.width = `${rect.w * sx}px`;
			this.el.style.height = `${rect.h * sy}px`;
		}
		// Elliptical in CSS px so a caller CSS-stretching the score still gets the radius it drew.
		const corners = formatCornerRadius(this.radius, sx, sy);
		if (corners !== this.corners) {
			this.corners = corners;
			this.el.style.borderRadius = corners;
		}
		const border =
			this.borderColor && this.borderWidth > 0
				? `${this.borderWidth * ((sx + sy) / 2)}px solid ${this.borderColor}`
				: '';
		if (border !== this.border) {
			this.border = border;
			this.el.style.border = border;
		}
		const clipPath = this.clip ? formatClipPath(rect, this.clip, sx, sy) : '';
		if (clipPath !== this.clipPath) {
			this.clipPath = clipPath;
			this.el.style.clipPath = clipPath;
		}
		this.el.style.transform = `translate(${left + rect.x * sx}px, ${top + rect.y * sy}px)`;
	}
}

function formatClipPath(
	rect: MarkerRect,
	clip: MarkerClip,
	sx: number,
	sy: number,
): string {
	const top = (clip.rect.y - rect.y) * sy;
	const right = (rect.x + rect.w - (clip.rect.x + clip.rect.w)) * sx;
	const bottom = (rect.y + rect.h - (clip.rect.y + clip.rect.h)) * sy;
	const left = (clip.rect.x - rect.x) * sx;
	const round =
		clip.radius > 0
			? ` round ${clip.radius * sx}px / ${clip.radius * sy}px`
			: '';
	return `inset(${top}px ${right}px ${bottom}px ${left}px${round})`;
}

function normalizeRadii(
	radius: MarkerRadius,
): readonly [number, number, number, number] {
	return typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
}

function formatCornerRadius(
	radius: MarkerRadius,
	sx: number,
	sy: number,
): string {
	if (typeof radius === 'number') {
		return radius > 0 ? `${radius * sx}px / ${radius * sy}px` : '';
	}
	const [tl, tr, br, bl] = radius;
	if (tl <= 0 && tr <= 0 && br <= 0 && bl <= 0) {
		return '';
	}
	return `${tl * sx}px ${tr * sx}px ${br * sx}px ${bl * sx}px / ${tl * sy}px ${tr * sy}px ${br * sy}px ${bl * sy}px`;
}
