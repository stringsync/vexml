import type { Rect } from 'core/geometry';
import type { RenderContext } from 'vexflow/core';
import type { Gap, GapDefaults, GapHatchStyle } from './config';
import {
	GAP_CARD_COMPACT_FONT_SIZE,
	GAP_CARD_COMPACT_SUBLABEL_SIZE,
	GAP_CARD_FONT_SIZE,
	GAP_CARD_FONT_WEIGHT,
	GAP_CARD_SOLO_DURATION_SIZE,
	GAP_CARD_SUBLABEL_SIZE,
	GAP_CARD_TEXT_PAD_X,
	GAP_HATCH_SPACING,
	GAP_LEGACY_FONT_SIZE,
	type GapCardGeometry,
	type ResolvedGapOptions,
	resolveGapOptions,
	resolveGapText,
	wrapGapLines,
} from './gap-card';

export interface GapCardDrawDeps {
	readonly context: RenderContext;
	readonly setAlpha: (alpha: number) => void;
	readonly setLineCap: (cap: CanvasLineCap) => void;
	readonly setLineJoin: (join: CanvasLineJoin) => void;
	readonly setLineDash: (segments: number[]) => void;
	readonly setComposite: (op: GlobalCompositeOperation) => void;
	readonly clip: () => void;
	readonly strokeText: (text: string, x: number, y: number) => void;
	readonly labelFont: string;
	readonly textColor: string;
}

/** Paint a gap measure according to its resolved preset (`hatch`, `veil`, `card`, `pill`, or `legacy`). */
export function drawGapCard(
	gap: Gap,
	card: GapCardGeometry,
	deps: GapCardDrawDeps,
	defaults?: GapDefaults,
): void {
	const { rect, radius, compact, appearance, placement, spanBounds } = card;
	if (rect.w <= 0 || rect.h <= 0) {
		return;
	}
	const opts = resolveGapOptions(gap, defaults);
	if (appearance === 'legacy') {
		drawLegacyGap(gap, card, deps, opts);
		return;
	}

	const {
		context,
		setAlpha,
		setLineCap,
		setLineJoin,
		setLineDash,
		setComposite,
		clip,
		strokeText,
		labelFont,
		textColor,
	} = deps;
	const isEdge = placement === 'leading' || placement === 'trailing';

	// For a compact centered pill on a tall system, draw a quiet dashed guide in any open wings.
	if (appearance === 'pill' && !compact) {
		const guideY = (spanBounds.top + spanBounds.bottom) / 2;
		const leftX = spanBounds.left + (placement === 'leading' ? 0 : 4);
		const rightX = spanBounds.right - (placement === 'trailing' ? 0 : 4);
		const wingGap = 6;
		const leftEnd = rect.x - wingGap;
		const rightStart = rect.x + rect.w + wingGap;
		if (leftEnd > leftX + 2 || rightX > rightStart + 2) {
			context.save();
			context.setStrokeStyle(textColor);
			setAlpha(0.16);
			context.setLineWidth(1);
			setLineDash([3, 3]);
			context.beginPath();
			if (leftEnd > leftX + 2) {
				context.moveTo(leftX, guideY);
				context.lineTo(leftEnd, guideY);
			}
			if (rightX > rightStart + 2) {
				context.moveTo(rightStart, guideY);
				context.lineTo(rightX, guideY);
			}
			context.stroke();
			context.restore();
		}
	}

	if (appearance === 'hatch') {
		if (opts.style.fill && opts.style.fill !== 'transparent') {
			context.save();
			context.setFillStyle(opts.style.fill);
			traceRoundedRect(context, rect, radius);
			context.fill();
			context.restore();
		}
		if (opts.style.hatch !== false) {
			drawDiagonalHatch(rect, radius, deps, opts.style.hatch);
		}
		const borderStyle = opts.style.border;
		const drawEdgeBorder =
			isEdge && borderStyle !== 'none' && borderStyle !== 'transparent';
		const drawMidCustomBorder =
			!isEdge &&
			borderStyle !== undefined &&
			borderStyle !== 'none' &&
			borderStyle !== 'transparent';
		if (drawEdgeBorder || drawMidCustomBorder) {
			context.save();
			if (borderStyle) {
				context.setStrokeStyle(borderStyle);
			} else {
				context.setStrokeStyle(textColor);
				setAlpha(0.16);
			}
			context.setLineWidth(1);
			traceRoundedRect(
				context,
				{
					x: rect.x + 0.5,
					y: rect.y + 0.5,
					w: Math.max(0, rect.w - 1),
					h: Math.max(0, rect.h - 1),
				},
				Math.max(0, radius - 0.5),
			);
			context.stroke();
			context.restore();
		}
	} else {
		// Surface fill (veil uses a whisper-soft flush wash over faint staves).
		context.save();
		if (opts.style.fill) {
			context.setFillStyle(opts.style.fill);
		} else {
			context.setFillStyle(textColor);
			setAlpha(appearance === 'veil' ? 0.032 : 0.042);
		}
		traceRoundedRect(context, rect, radius);
		context.fill();
		context.restore();

		// Mid-score veil sits flush between crisp black barlines without an extra box border.
		const borderStyle = opts.style.border;
		const showBorder =
			borderStyle !== 'none' &&
			borderStyle !== 'transparent' &&
			(appearance !== 'veil' || isEdge || borderStyle !== undefined);
		if (showBorder) {
			context.save();
			if (borderStyle) {
				context.setStrokeStyle(borderStyle);
			} else {
				context.setStrokeStyle(textColor);
				setAlpha(0.11);
			}
			context.setLineWidth(1);
			traceRoundedRect(
				context,
				{
					x: rect.x + 0.5,
					y: rect.y + 0.5,
					w: Math.max(0, rect.w - 1),
					h: Math.max(0, rect.h - 1),
				},
				Math.max(0, radius - 0.5),
			);
			context.stroke();
			context.restore();
		}
	}

	const useHalo = appearance === 'hatch' || appearance === 'veil';
	const paintText = (text: string, x: number, y: number, haloW: number) => {
		if (useHalo) {
			context.save();
			// Erase a tight glyph-shaped halo out of the hatch/staves so text reads crisply on any paper theme.
			setComposite('destination-out');
			setAlpha(1);
			context.setStrokeStyle('#000000');
			context.setLineWidth(haloW);
			setLineJoin('round');
			strokeText(text, x, y);
			context.restore();
		}
		context.fillText(text, x, y);
	};

	const { label, sublabel } = resolveGapText(gap, defaults);
	const family = opts.style.fontFamily ?? labelFont;
	const cx = rect.x + rect.w / 2;
	const cy = rect.y + rect.h / 2;
	const availW = Math.max(0, rect.w - GAP_CARD_TEXT_PAD_X * 2);

	if (label) {
		const fontSize =
			opts.style.fontSize ??
			(compact ? GAP_CARD_COMPACT_FONT_SIZE : GAP_CARD_FONT_SIZE);
		const fontWeight = String(opts.style.fontWeight ?? GAP_CARD_FONT_WEIGHT);
		context.save();
		// Pass `${fontSize}px` as a CSS string so VexFlow never coerces a numeric size to pt.
		context.setFont(family, `${fontSize}px`, fontWeight);
		const lines = wrapGapLines(
			label,
			availW,
			compact ? 1 : 2,
			(s) => context.measureText(s).width,
		);
		const showSub = sublabel !== null && !compact;
		const lineHeight = fontSize * 1.3;
		const subSize = GAP_CARD_SUBLABEL_SIZE;
		const subGap = 5;
		const totalH = lines.length * lineHeight + (showSub ? subGap + subSize : 0);
		const topText = cy - totalH / 2;

		if (opts.style.fontColor) {
			context.setFillStyle(opts.style.fontColor);
		} else {
			context.setFillStyle(textColor);
			setAlpha(useHalo ? 0.84 : 0.78);
		}
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i] ?? '';
			const tw = context.measureText(line).width;
			const lineCenter = topText + i * lineHeight + lineHeight / 2;
			paintText(line, cx - tw / 2, lineCenter + fontSize * 0.34, 6);
		}
		context.restore();

		if (showSub && sublabel) {
			context.save();
			context.setFont(family, `${subSize}px`, 'normal');
			const fittedSub =
				wrapGapLines(
					sublabel,
					availW,
					1,
					(s) => context.measureText(s).width,
				)[0] ?? '';
			if (fittedSub) {
				if (opts.style.sublabelColor) {
					context.setFillStyle(opts.style.sublabelColor);
				} else {
					context.setFillStyle(textColor);
					setAlpha(0.54);
				}
				const tw = context.measureText(fittedSub).width;
				const subCenter =
					topText + lines.length * lineHeight + subGap + subSize / 2;
				paintText(fittedSub, cx - tw / 2, subCenter + subSize * 0.34, 5);
			}
			context.restore();
		}
		return;
	}

	if (sublabel) {
		const subSize =
			opts.style.fontSize ??
			(compact ? GAP_CARD_COMPACT_SUBLABEL_SIZE : GAP_CARD_SOLO_DURATION_SIZE);
		context.save();
		context.setFont(
			family,
			`${subSize}px`,
			String(opts.style.fontWeight ?? GAP_CARD_FONT_WEIGHT),
		);
		const fitted =
			wrapGapLines(
				sublabel,
				availW,
				1,
				(s) => context.measureText(s).width,
			)[0] ?? '';
		if (fitted) {
			const color = opts.style.sublabelColor ?? opts.style.fontColor;
			if (color) {
				context.setFillStyle(color);
			} else {
				context.setFillStyle(textColor);
				setAlpha(0.58);
			}
			const tw = context.measureText(fitted).width;
			paintText(fitted, cx - tw / 2, cy + subSize * 0.34, 5);
		}
		context.restore();
		return;
	}

	const halfMark = Math.min(10, Math.max(4, availW / 3));
	if (useHalo) {
		context.save();
		setComposite('destination-out');
		setAlpha(1);
		context.setStrokeStyle('#000000');
		context.setLineWidth(7);
		setLineCap('round');
		context.beginPath();
		context.moveTo(cx - halfMark, cy);
		context.lineTo(cx + halfMark, cy);
		context.stroke();
		context.restore();
	}
	context.save();
	context.setStrokeStyle(opts.style.fontColor ?? textColor);
	if (!opts.style.fontColor) {
		setAlpha(0.32);
	}
	context.setLineWidth(1.5);
	setLineCap('round');
	context.beginPath();
	context.moveTo(cx - halfMark, cy);
	context.lineTo(cx + halfMark, cy);
	context.stroke();
	context.restore();
	void clip;
}

/** Trace a rounded rectangle subpath using quadratic curves so every RenderContext supports it. */
export function traceRoundedRect(
	ctx: {
		beginPath(): void;
		moveTo(x: number, y: number): void;
		lineTo(x: number, y: number): void;
		quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
		closePath(): void;
	},
	rect: { x: number; y: number; w: number; h: number },
	radius: number,
): void {
	const r = Math.max(0, Math.min(radius, rect.w / 2, rect.h / 2));
	const right = rect.x + rect.w;
	const bottom = rect.y + rect.h;
	ctx.beginPath();
	ctx.moveTo(rect.x + r, rect.y);
	ctx.lineTo(right - r, rect.y);
	if (r > 0) {
		ctx.quadraticCurveTo(right, rect.y, right, rect.y + r);
	}
	ctx.lineTo(right, bottom - r);
	if (r > 0) {
		ctx.quadraticCurveTo(right, bottom, right - r, bottom);
	}
	ctx.lineTo(rect.x + r, bottom);
	if (r > 0) {
		ctx.quadraticCurveTo(rect.x, bottom, rect.x, bottom - r);
	}
	ctx.lineTo(rect.x, rect.y + r);
	if (r > 0) {
		ctx.quadraticCurveTo(rect.x, rect.y, rect.x + r, rect.y);
	}
	ctx.closePath();
}

function drawDiagonalHatch(
	rect: Rect,
	radius: number,
	deps: GapCardDrawDeps,
	hatch?: GapHatchStyle,
): void {
	const { context, setAlpha, clip, textColor } = deps;
	const pattern = hatch?.pattern ?? 'diagonal';
	const spacing = Math.max(2, hatch?.spacing ?? GAP_HATCH_SPACING);
	const lineWidth = Math.max(0.25, hatch?.lineWidth ?? 1);
	const customColor = hatch?.color;
	const rawOpacity = hatch?.opacity;
	const defaultOpacity = customColor ? 1 : 0.1;
	const opacity =
		rawOpacity !== undefined
			? Math.max(0, Math.min(1, rawOpacity))
			: defaultOpacity;
	if (opacity <= 0) {
		return;
	}
	context.save();
	traceRoundedRect(context, rect, radius);
	clip();
	context.setStrokeStyle(customColor ?? textColor);
	if (opacity < 1) {
		setAlpha(opacity);
	}
	context.setLineWidth(lineWidth);
	context.beginPath();
	const span = rect.w + rect.h;
	if (pattern === 'diagonal' || pattern === 'cross') {
		for (let d = spacing / 2; d < span; d += spacing) {
			const x1 = rect.x + Math.max(0, d - rect.h);
			const y1 = rect.y + Math.min(rect.h, d);
			const x2 = rect.x + Math.min(rect.w, d);
			const y2 = rect.y + Math.max(0, d - rect.w);
			context.moveTo(x1, y1);
			context.lineTo(x2, y2);
		}
	}
	if (pattern === 'reverse' || pattern === 'cross') {
		for (let d = spacing / 2; d < span; d += spacing) {
			const x1 = rect.x + Math.max(0, rect.w - d);
			const y1 = rect.y + Math.max(0, d - rect.w);
			const x2 = rect.x + Math.min(rect.w, rect.w + rect.h - d);
			const y2 = rect.y + Math.min(rect.h, d);
			context.moveTo(x1, y1);
			context.lineTo(x2, y2);
		}
	}
	context.stroke();
	context.restore();
}

function drawLegacyGap(
	gap: Gap,
	card: GapCardGeometry,
	deps: GapCardDrawDeps,
	opts: ResolvedGapOptions,
): void {
	const { rect, placement } = card;
	const { context, labelFont, textColor } = deps;
	const isEdge = placement === 'leading' || placement === 'trailing';

	context.save();
	if (opts.style.fill) {
		context.setFillStyle(opts.style.fill);
		context.fillRect(rect.x, rect.y, rect.w, rect.h);
	}
	if (
		isEdge &&
		opts.style.border &&
		opts.style.border !== 'none' &&
		opts.style.border !== 'transparent'
	) {
		const l = rect.x + 0.5;
		const t = rect.y + 0.5;
		const r = rect.right - 0.5;
		const b = rect.bottom - 0.5;
		context.setStrokeStyle(opts.style.border);
		context.setLineWidth(1);
		context.beginPath();
		if (placement === 'leading') {
			context.moveTo(r, t);
			context.lineTo(l, t);
			context.lineTo(l, b);
			context.lineTo(r, b);
		} else {
			context.rect(l, t, r - l, b - t);
		}
		context.stroke();
	}
	context.restore();

	const text = resolveGapText(gap, { ...opts.style, ...opts });
	const printed = text.label ?? text.sublabel;
	if (!printed) {
		return;
	}
	const fontSize = opts.style.fontSize ?? GAP_LEGACY_FONT_SIZE;
	context.save();
	context.setFont(
		opts.style.fontFamily ?? labelFont,
		`${fontSize}px`,
		opts.style.fontWeight !== undefined
			? String(opts.style.fontWeight)
			: 'normal',
	);
	context.setFillStyle(opts.style.fontColor ?? textColor);
	const tw = context.measureText(printed).width;
	context.fillText(
		printed,
		rect.x + rect.w / 2 - tw / 2,
		rect.y + rect.h / 2 + fontSize * 0.35,
	);
	context.restore();
}
