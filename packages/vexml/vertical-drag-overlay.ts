import { Rect } from 'core/geometry';
import { ColorStyle } from './color-style';
import type { VerticalDragPreview } from './vertical-drag-target';

const GLYPH_BOUNDS = new ColorStyle();
const LEDGER_PAD = 4;
const TICK_WIDTH = 6;
const FINGER_CLEARANCE = 20;

/** Paint the origin, guide, and snapped glyph over the engraving. Returns the area to clear. */
export function drawVerticalDrag(
	ctx: CanvasRenderingContext2D,
	preview: VerticalDragPreview,
	color: string,
	paper: string,
): Rect {
	const {
		note,
		staffTop: top,
		staffBottom: bottom,
		lineSpace: space,
		originY,
		y,
		label,
	} = preview;
	const head = note.rect;
	const x = head.x + head.w / 2;
	const dy = y - originY;
	const glyphBounds = GLYPH_BOUNDS.bounds(note);
	ctx.save();
	note.drawHead(ctx, paper);
	ctx.globalAlpha = 0.28;
	note.drawHead(ctx, '#64748b');
	ctx.globalAlpha = 1;

	ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
	ctx.lineWidth = 1;
	ctx.setLineDash([2, 3]);
	ctx.beginPath();
	ctx.moveTo(x, originY);
	ctx.lineTo(x, y);
	ctx.stroke();
	ctx.setLineDash([]);

	ctx.fillStyle = color;
	if (note.isRest()) {
		ctx.fillRect(head.x - TICK_WIDTH, y - 0.75, TICK_WIDTH, 1.5);
		ctx.fillRect(head.right, y - 0.75, TICK_WIDTH, 1.5);
	} else {
		for (let line = top - space; line >= y - 0.01; line -= space) {
			ctx.fillRect(
				head.x - LEDGER_PAD,
				line - 0.65,
				head.w + 2 * LEDGER_PAD,
				1.3,
			);
		}
		for (let line = bottom + space; line <= y + 0.01; line += space) {
			ctx.fillRect(
				head.x - LEDGER_PAD,
				line - 0.65,
				head.w + 2 * LEDGER_PAD,
				1.3,
			);
		}
	}

	ctx.translate(0, dy);
	note.drawHead(ctx, color);
	ctx.translate(0, -dy);

	const scale = note.getBoundingClientRect().width / head.w || 1;
	const fontSize = Math.max(12, 12 / scale);
	const height = fontSize * 1.65;
	ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
	const width = ctx.measureText(label).width + fontSize * 1.2;
	const fingerClearance = FINGER_CLEARANCE / scale;
	const labelY = Math.min(
		preview.labelY,
		(preview.fingerY ?? Infinity) - fingerClearance,
	);
	const pillTop = Math.max(2, labelY - height);
	// Near the top of the score canvas, move the pill beside the finger if it cannot fit above it.
	const besideFinger =
		preview.fingerY !== null &&
		pillTop + height > preview.fingerY - fingerClearance;
	const right = note.getMeasure().getBox().getSystem().rect.right;
	let left = x - width / 2;
	if (besideFinger) {
		left = x + fingerClearance;
		if (left + width > right) {
			left = x - fingerClearance - width;
		}
	}
	const pill = new Rect(
		Math.max(2, Math.min(left, right - width)),
		pillTop,
		width,
		height,
	);
	ctx.fillStyle = '#202124';
	ctx.beginPath();
	ctx.roundRect(pill.x, pill.y, pill.w, pill.h, height / 3);
	ctx.fill();
	ctx.fillStyle = '#fff';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillText(label, pill.x + pill.w / 2, pill.y + pill.h / 2);
	ctx.restore();

	const staffEdge = Math.max(top, Math.min(y, bottom));
	const clearTop = Math.min(y, originY, staffEdge);
	const clearBottom = Math.max(y, originY, staffEdge);
	const guide = new Rect(
		head.x - TICK_WIDTH,
		clearTop,
		head.w + 2 * TICK_WIDTH,
		clearBottom - clearTop,
	);
	return glyphBounds
		.union(glyphBounds.translate(0, dy))
		.union(guide)
		.union(pill);
}
