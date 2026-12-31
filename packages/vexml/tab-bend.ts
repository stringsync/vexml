import { Rect } from 'core/geometry';
import {
	Bend,
	Element,
	Modifier,
	type StemmableNote,
	TabNote,
} from 'vexflow/core';
import type { TabBendMark, TabBendStage } from './score-reader';

/*
 * <bend-alter> in semitones -> the label drawn above the bend arrow. Guitar bends
 * are notated in whole steps: 2 semitones = "1", 1 = "½", 0.5 = "¼", 1.5 = "¾",
 * 3 = "1½", 3.5 = "1¾", 4 = "2". Non-quarter fractions fall back to a trimmed
 * decimal in whole steps. A bend down (a whammy-bar dip) keeps its sign: -0.5 = "-¼".
 */
const QUARTER_FRACTIONS = ['', '¼', '½', '¾'] as const;

export function bendLabel(semitones: number): string {
	const steps = Math.abs(semitones) / 2;
	const quarters = Math.round(steps * 4);
	let amount: string;
	if (Math.abs(steps * 4 - quarters) < 1e-6) {
		const whole = Math.floor(quarters / 4);
		const frac = QUARTER_FRACTIONS[quarters % 4] ?? '';
		amount = whole > 0 ? `${whole}${frac}` : frac || '0';
	} else {
		amount = String(Number(steps.toFixed(3)));
	}
	return semitones < 0 && amount !== '0' ? `-${amount}` : amount;
}

/* The SMuFL vibrato-bar glyphs a <with-bar> names by its content. */
const BAR_GLYPHS: Record<string, string> = {
	scoop: '\uE830', // guitarVibratoBarScoop
	dip: '\uE831', // guitarVibratoBarDip
};

/* The text a <with-bar> with no glyph of its own prints: its content, else the guitar
 * shorthand for "with the whammy bar". */
const BAR_TEXT = 'w/bar';

/* How far above a fret's center a pre-bend arrow starts, clear of the enlarged digit. */
const PRE_BEND_GAP = 8;

/* The bar glyph's font size: two thirds of the notation font's 30, so a dip stands about
 * a stave space and a half tall, the height of a bend arrow. */
const BAR_GLYPH_SIZE = 20;

/* Half the width of the arrowheads, as vexflow's Bend draws them. */
const ARROW_HALF_WIDTH = 4;

/*
 * A vexflow Bend that also draws what vexflow's leaves out: angled legs, a pre-bend's
 * vertical arrow, multi-stage bend chains (½ -> 1, bend-release-bend, pre-bend-release),
 * and a whammy-bar dip or scoop. It stays a Bend (same category, same phrase and text line)
 * so vexflow's modifier formatter stacks and sizes it as before, and reimplements draw,
 * which vexflow keeps as one closed function, from the same geometry: the arrow tips
 * (textLine + 1) stave spaces above the highest fret, the label just above.
 */
export class TabBend extends Bend {
	private readonly glyph: Element | null;

	private readonly legs: readonly BendLeg[];

	private stretchedWidth: number | null = null;

	private tipLift = 0;

	private preBendXOffset = 0;

	private preBendStartY: number | null = null;

	/*
	 * `label` is the amount printed at the first stage's tip. A <with-bar> naming no glyph
	 * prints its text (or "w/bar") before it. Multi-stage bends read every stage in
	 * `mark.stages` (falling back to `[mark]` for callers constructing a single-stage mark).
	 */
	constructor(
		label: string,
		readonly mark: TabBendMark,
	) {
		const stages = mark.stages.length > 0 ? mark.stages : [mark];
		const code =
			mark.bar !== null && Object.hasOwn(BAR_GLYPHS, mark.bar)
				? BAR_GLYPHS[mark.bar]
				: undefined;
		const legs = buildLegs(stages, label);
		const phrase = legs
			.filter((leg) => leg.kind !== 'pre-bend')
			.map((leg) => ({
				type: leg.kind === 'down' ? Bend.DOWN : Bend.UP,
				text: leg.label,
			}));
		const firstText = legs[0]?.label ?? stageText(mark, label);
		super(
			phrase.length > 0
				? phrase
				: [{ type: mark.semitones < 0 ? Bend.DOWN : Bend.UP, text: firstText }],
		);
		this.legs = legs;
		this.glyph = code
			? new Element().setText(code).setFontSize(BAR_GLYPH_SIZE)
			: null;
	}

	/* Whether any leg travels horizontally toward the next note, so stretchBends spans it. */
	travels(): boolean {
		return (
			this.glyph === null && this.legs.some((leg) => leg.kind !== 'pre-bend')
		);
	}

	hasPreBend(): boolean {
		return this.glyph === null && this.legs[0]?.kind === 'pre-bend';
	}

	/* Extra upward lift (px) applied to the tip when multiple bends crowd a tight chord. */
	setTipLift(px: number): void {
		this.tipLift = Math.max(0, px);
	}

	/* Horizontal offset (px) for separating simultaneous pre-bend arrows on one chord. */
	setPreBendXOffset(px: number): void {
		this.preBendXOffset = px;
	}

	/* Ceiling (px) above which a pre-bend arrow must start so it clears technical marks. */
	setPreBendStartY(y: number): void {
		this.preBendStartY = y;
	}

	/* Starting y coordinate of this bend's string/notehead, for ordering chord bends. */
	baseY(note: StemmableNote): number {
		return (
			note.getModifierStartXY(Modifier.Position.RIGHT, this.index ?? 0).y + 0.5
		);
	}

	/* X coordinate where travelling legs begin (the pre-bend tip when preceded by one). */
	travelStartX(note: StemmableNote): number {
		if (this.hasPreBend()) {
			return note.getAbsoluteX() + this.preBendXOffset;
		}
		return this.legStartX(note);
	}

	/*
	 * Spread the travelling legs equally across `width` px. A pure pre-bend or a bar glyph
	 * sits on its fret and keeps its own size.
	 */
	stretch(width: number): void {
		if (!this.travels()) {
			return;
		}
		const travelling = this.legs.filter(
			(leg) => leg.kind !== 'pre-bend',
		).length;
		if (travelling === 0) {
			return;
		}
		this.stretchedWidth = width;
		const perLeg = width / travelling;
		for (const item of this.phrase) {
			item.drawWidth = perLeg;
		}
	}

	/*
	 * The band the bend's ink takes, for the collision resolver: vexflow gives a modifier no
	 * bounding box, so above-stave words placed later would print straight through it.
	 */
	inkRect(): Rect {
		const note = this.checkAttachedNote() as StemmableNote;
		const { tipY, stepRise, ascent, descent } = this.heights(note);
		const maxLevel = Math.max(1, ...this.legs.map((leg) => leg.endLevel));
		const highestTipY = tipY - (maxLevel - 1) * stepRise;
		const top = highestTipY - 4 - ascent - descent - this.getTextHeight();
		const fretY = Math.min(...note.getYs());
		const labelHalf = this.getWidth() / 2;
		const noteX = note.getAbsoluteX();
		let left = noteX;
		let right = noteX;
		if (this.glyph) {
			const startX = this.legStartX(note);
			left = Math.min(left, startX);
			right = Math.max(right, startX + this.glyphWidth() + labelHalf);
		} else {
			if (this.hasPreBend()) {
				const preX = noteX + this.preBendXOffset;
				left = Math.min(left, preX - labelHalf);
				right = Math.max(right, preX + labelHalf);
			}
			if (this.travels()) {
				const startX = this.travelStartX(note);
				const span = this.travelWidth();
				left = Math.min(left, startX);
				right = Math.max(right, startX + span + labelHalf);
			}
		}
		return new Rect(left, top, Math.max(0, right - left), fretY - top);
	}

	override draw(): void {
		const ctx = this.checkContext();
		const note = this.checkAttachedNote() as StemmableNote;
		this.setRendered();
		const { baseY, tipY, labelY, stepRise, descent } = this.heights(note);
		this.applyStyle(ctx, this.getStyleLine());
		ctx.setFont(this.fontInfo);
		const drawLabel = (x: number, y: number, text: string) => {
			if (!text) {
				return;
			}
			ctx.fillText(text, x - ctx.measureText(text).width / 2, y);
		};
		const drawArrow = (x: number, y: number, direction: 1 | -1) => {
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.lineTo(x - ARROW_HALF_WIDTH, y + ARROW_HALF_WIDTH * direction);
			ctx.lineTo(x + ARROW_HALF_WIDTH, y + ARROW_HALF_WIDTH * direction);
			ctx.closePath();
			ctx.fill();
		};
		const yForLevel = (level: number) =>
			level === 0 ? baseY : tipY - (level - 1) * stepRise;

		if (this.glyph) {
			const startX = this.legStartX(note);
			const width = this.glyphWidth();
			// The glyph stands on the arrow tip's height, clear of the stave, with the label
			// lifted over it.
			this.glyph.renderText(ctx, startX, tipY - descent);
			ctx.setFont(this.fontInfo);
			drawLabel(startX + width / 2, labelY, this.legs[0]?.label ?? '');
			return;
		}

		const travellingCount = this.legs.filter(
			(leg) => leg.kind !== 'pre-bend',
		).length;
		const legWidth =
			travellingCount > 0 ? this.travelWidth() / travellingCount : 0;
		let curX = this.travelStartX(note);

		for (const leg of this.legs) {
			if (leg.kind === 'pre-bend') {
				const x = note.getAbsoluteX() + this.preBendXOffset;
				const naturalFrom = Math.min(...note.getYs()) - PRE_BEND_GAP;
				const from =
					this.preBendStartY !== null
						? Math.min(naturalFrom, this.preBendStartY)
						: naturalFrom;
				const endY = yForLevel(leg.endLevel);
				this.leg(x, from, x, endY, leg.shape);
				if (leg.arrow !== 0) {
					drawArrow(x, endY, leg.arrow);
				}
				drawLabel(x, endY - 4, leg.label);
				curX = x;
				continue;
			}
			const nextX = curX + legWidth;
			const startY = yForLevel(leg.startLevel);
			const endY = yForLevel(leg.endLevel);
			this.leg(curX, startY, nextX, endY, leg.shape);
			if (leg.arrow !== 0) {
				drawArrow(nextX, endY, leg.arrow);
			}
			if (leg.label) {
				const textY = leg.kind === 'down' ? startY - 4 : endY - 4;
				drawLabel(nextX, textY, leg.label);
			}
			curX = nextX;
		}
	}

	/*
	 * One leg from (x0, y0) to (x1, y1). Angled is a straight stroke; curved bows the way
	 * vexflow's does, leaving flat and turning up (a bend) or down (a release) into its end.
	 */
	private leg(
		x0: number,
		y0: number,
		x1: number,
		y1: number,
		shape: 'curved' | 'angled',
	): void {
		const ctx = this.checkContext();
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		if (shape === 'angled' || x0 === x1) {
			ctx.lineTo(x1, y1);
		} else {
			ctx.quadraticCurveTo(x1, y0, x1, y1);
		}
		ctx.stroke();
	}

	/* Where the legs start: off the fret's right side, as vexflow's Bend.draw has it. */
	private legStartX(note: StemmableNote): number {
		return (
			note.getModifierStartXY(Modifier.Position.RIGHT, this.index ?? 0).x + 3
		);
	}

	private travelWidth(): number {
		if (this.stretchedWidth !== null) {
			return this.stretchedWidth;
		}
		return this.phrase.reduce((sum, leg) => sum + (leg.drawWidth ?? 0), 0);
	}

	private glyphWidth(): number {
		return this.glyph?.getWidth() ?? 0;
	}

	/* The bar glyph's ink above and below its baseline; nothing when there is no glyph. */
	private glyphInk(): { ascent: number; descent: number } {
		const metrics = this.glyph?.getTextMetrics();
		return {
			ascent: metrics?.actualBoundingBoxAscent ?? 0,
			descent: metrics?.actualBoundingBoxDescent ?? 0,
		};
	}

	/*
	 * The fret/notehead line the legs leave from, the tip they reach (both from vexflow's Bend.draw),
	 * and the label's baseline: just over the tip, or over the bar glyph standing there.
	 * On a standard notation stave, lift the tip clear of the top stave line too.
	 */
	private heights(note: StemmableNote): {
		baseY: number;
		tipY: number;
		labelY: number;
		stepRise: number;
		ascent: number;
		descent: number;
	} {
		const stave = note.checkStave();
		const spacing = stave.getSpacingBetweenLines();
		const lowestY = Math.min(...note.getYs());
		const anchorY =
			note instanceof TabNote
				? lowestY
				: Math.min(lowestY, stave.getYForLine(0));
		const baseY = this.baseY(note);
		let tipBaseY = anchorY - (this.textLine + 1) * spacing + 3;
		if (this.hasPreBend() && this.preBendStartY !== null) {
			const naturalFrom = lowestY - PRE_BEND_GAP;
			const from = Math.min(naturalFrom, this.preBendStartY);
			tipBaseY = Math.min(tipBaseY, from - spacing * PRE_BEND_MIN_RISE);
		}
		const tipY = tipBaseY - this.tipLift;
		const { ascent, descent } = this.glyphInk();
		return {
			baseY,
			tipY,
			labelY: tipY - 4 - ascent - descent,
			stepRise: spacing * PROGRESSIVE_STEP_RATIO,
			ascent,
			descent,
		};
	}
}

/* Extra vertical rise (as a share of stave line spacing) for each progressive bend step
 * above the first tip (e.g. ½ -> 1), keeping every tip and label clear of the stave. */
const PROGRESSIVE_STEP_RATIO = 0.9;

/* Minimum vertical rise (in stave spaces) for a pre-bend arrow lifted above technical marks. */
const PRE_BEND_MIN_RISE = 1.6;

type BendLeg = {
	kind: 'pre-bend' | 'up' | 'down';
	label: string;
	shape: 'curved' | 'angled';
	startLevel: number;
	endLevel: number;
	arrow: 1 | -1 | 0;
};

function stageText(stage: TabBendStage, fallbackLabel?: string): string {
	const label = fallbackLabel ?? bendLabel(stage.semitones);
	const code =
		stage.bar !== null && Object.hasOwn(BAR_GLYPHS, stage.bar)
			? BAR_GLYPHS[stage.bar]
			: undefined;
	return stage.bar === null || code
		? label
		: `${stage.bar || BAR_TEXT} ${label}`;
}

function buildLegs(
	stages: readonly TabBendStage[],
	firstLabel: string,
): BendLeg[] {
	type RawOp = {
		kind: 'pre-bend' | 'up' | 'down';
		label: string;
		shape: 'curved' | 'angled';
	};
	const ops: RawOp[] = [];
	if (stages.length === 1) {
		const s = stages[0];
		if (s) {
			const text = stageText(s, firstLabel);
			if (s.preBend) {
				ops.push({ kind: 'pre-bend', label: text, shape: s.shape });
				if (s.release) {
					ops.push({ kind: 'down', label: '', shape: s.shape });
				}
			} else if (s.release && s.semitones > 0) {
				ops.push({ kind: 'up', label: text, shape: s.shape });
				ops.push({ kind: 'down', label: '', shape: s.shape });
			} else if (s.semitones < 0) {
				ops.push({ kind: 'down', label: text, shape: s.shape });
			} else {
				ops.push({ kind: 'up', label: text, shape: s.shape });
			}
		}
	} else {
		for (const [i, s] of stages.entries()) {
			const text = stageText(s, i === 0 ? firstLabel : undefined);
			if (s.preBend) {
				ops.push({ kind: 'pre-bend', label: text, shape: s.shape });
				if (s.release) {
					ops.push({ kind: 'down', label: '', shape: s.shape });
				}
			} else if (s.release) {
				ops.push({ kind: 'down', label: i === 0 ? text : '', shape: s.shape });
			} else if (s.semitones < 0) {
				ops.push({ kind: 'down', label: text, shape: s.shape });
			} else {
				ops.push({ kind: 'up', label: text, shape: s.shape });
			}
		}
	}

	const legs: BendLeg[] = [];
	let level = 0;
	for (const [i, op] of ops.entries()) {
		const next = ops[i + 1];
		if (op.kind === 'pre-bend') {
			legs.push({
				...op,
				startLevel: 0,
				endLevel: 1,
				arrow: 1,
			});
			level = 1;
		} else if (op.kind === 'up') {
			const endLevel = level === 0 ? 1 : level + 1;
			legs.push({
				...op,
				startLevel: level,
				endLevel,
				// Suppress the upward arrowhead when a release immediately follows so the
				// curve flows smoothly over the peak, matching single bend-and-release.
				arrow: next?.kind === 'down' ? 0 : 1,
			});
			level = endLevel;
		} else {
			legs.push({
				...op,
				startLevel: level > 0 ? level : 1,
				endLevel: 0,
				arrow: -1,
			});
			level = 0;
		}
	}
	return legs;
}
