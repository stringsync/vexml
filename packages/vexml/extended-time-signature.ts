import type { RenderContext, Stave } from 'vexflow/core';
import { Element, TimeSignature } from 'vexflow/core';
import { Ink } from './ink';

/** One stacked meter: a numerator over either digits or a (dotted) note glyph. */
export type TimeFace = {
	beats: string;
	beatType: string;
	/** What stands in for the denominator digits; null prints the digits. */
	note: 'note' | 'dotted-note' | null;
};

/** The second meter of an `<interchangeable>` and how it joins the first. */
export type TimeInterchange = {
	relation: string | null;
	/** One face per beats/beat-type pair, joined by a plus sign. */
	faces: TimeFace[];
};

/** A `<time separator>` other than the default "none": how a face's two numbers are set. */
export type TimeSeparator = 'horizontal' | 'diagonal' | 'vertical' | 'adjacent';

export type ExtendedTimeSpec = {
	/** How each digit face sets its numbers; null stacks them, as vexflow does. */
	separator: TimeSeparator | null;
	/** One face per beats/beat-type pair, joined by a plus sign. */
	faces: TimeFace[];
	interchange: TimeInterchange | null;
};

/*
 * A time signature vexflow's own spec string cannot express: a note glyph as the denominator
 * (symbol="note" / "dotted-note") and a second, interchangeable meter beside the first. Plain
 * signatures keep vexflow's TimeSignature; this subclass only exists so the stave still sees a
 * TimeSignature category (system alignment squares it up with the others).
 */
export class ExtendedTimeSignature extends TimeSignature {
	private readonly pieces: Piece[] = [];
	private readonly rules: Rule[] = [];
	private lineOffset = 0;
	private scaleRatio = 1;
	private tabVerticalBounds: { center: number; halfSpan: number } | null = null;

	constructor(private readonly spec: ExtendedTimeSpec) {
		// The base constructor lays out '4/4'; the pieces below replace that.
		super('4/4');
		this.buildLayout(1);
	}

	/* Center the extended signature vertically on a TAB stave with `center` line and `halfSpan` per notation space. */
	setTabVerticalBounds(center: number, halfSpan: number): void {
		this.tabVerticalBounds = { center, halfSpan };
	}

	/* Scale all glyphs, spacing, and separator geometry by `ratio` (e.g. for `<staff-size>`). */
	applyScale(ratio: number): void {
		if (!Number.isFinite(ratio) || ratio <= 0 || ratio === this.scaleRatio) {
			return;
		}
		this.buildLayout(ratio);
	}

	private buildLayout(ratio: number): void {
		this.scaleRatio = ratio;
		this.pieces.length = 0;
		this.rules.length = 0;
		const gap = GAP * ratio;
		let x = 0;
		let tallest = 0;
		const place = (face: TimeFace) => {
			const column = this.column(face, ratio);
			for (const piece of column.pieces) {
				piece.x += x;
				this.pieces.push(piece);
			}
			for (const rule of column.rules) {
				this.rules.push({ ...rule, x1: rule.x1 + x, x2: rule.x2 + x });
			}
			tallest = Math.max(tallest, column.height);
			x += column.width;
		};
		this.spec.faces.forEach((face, index) => {
			if (index > 0) {
				x += this.add(GLYPH.timeSigPlus, x, 'middle', ratio);
			}
			place(face);
		});
		if (this.spec.interchange) {
			const { relation, faces } = this.spec.interchange;
			const [open, close] = this.joiner(relation);
			x += gap;
			if (open) {
				x += this.add(open, x, 'middle', ratio);
			}
			faces.forEach((face, index) => {
				if (index > 0) {
					x += this.add(GLYPH.timeSigPlus, x, 'middle', ratio);
				}
				place(face);
			});
			if (close) {
				// Mirror the gap after the opening glyph so the face sits centred inside the pair.
				x += gap;
				x += this.add(close, x, 'middle', ratio);
			}
		}
		this.width = x;
		this.lineOffset = tallest > 30 * ratio ? 0.5 : 0;
	}

	// The base constructor calls this before the pieces exist; the base layout is then moot.
	override setTimeSig(timeSpec: string): this {
		if (this.pieces) {
			return this;
		}
		return super.setTimeSig(timeSpec);
	}

	override drawAt(ctx: RenderContext, stave: Stave, x: number): void {
		this.setRendered();
		const staveSpace = stave.getSpacingBetweenLines();
		const unit = SPACE * this.scaleRatio;
		for (const { element, x: dx, line, stem, lift } of this.pieces) {
			const liftUnit = line === 'base' ? unit : staveSpace;
			const y = stave.getYForLine(this.lineOf(line)) - (lift ?? 0) * liftUnit;
			element.renderText(ctx, x + dx, y);
			if (stem) {
				const width = Math.max(1, unit * 0.17);
				const left = x + dx + element.getWidth() - width;
				ctx.save();
				ctx.setFillStyle(Ink.NOTATION);
				ctx.fillRect(left, y - stem * unit, width, stem * unit);
				ctx.restore();
			}
		}
		for (const rule of this.rules) {
			ctx.save();
			ctx.setStrokeStyle(Ink.NOTATION);
			ctx.setLineWidth((rule.width ?? RULE_WIDTH) * unit);
			ctx.beginPath();
			ctx.moveTo(x + rule.x1, stave.getYForLine(rule.line1));
			ctx.lineTo(x + rule.x2, stave.getYForLine(rule.line2));
			ctx.stroke();
			ctx.restore();
		}
	}

	private lineOf(line: Piece['line']): number {
		if (this.tabVerticalBounds) {
			const { center, halfSpan } = this.tabVerticalBounds;
			if (line === 'top') {
				return center - (1 + this.lineOffset) * halfSpan;
			}
			if (line === 'base') {
				return center + 2 * halfSpan;
			}
			return line === 'bottom'
				? center + (1 + this.lineOffset) * halfSpan
				: center;
		}
		if (line === 'top') {
			return this.topLine - this.lineOffset;
		}
		if (line === 'base') {
			// The notehead sits on the bottom line, its stem rising under the numerator.
			return 4;
		}
		return line === 'bottom' ? this.bottomLine + this.lineOffset : 2;
	}

	// The glyphs that open and close the interchangeable meter, by <time-relation>.
	private joiner(relation: string | null): [string | null, string | null] {
		switch (relation) {
			case 'parentheses':
				return [GLYPH.timeSigParensLeft, GLYPH.timeSigParensRight];
			case 'bracket':
				return [GLYPH.timeSigBracketLeft, GLYPH.timeSigBracketRight];
			case 'equals':
				return [GLYPH.timeSigEquals, null];
			case 'slash':
				return [GLYPH.timeSigFractionalSlash, null];
			case 'hyphen':
				return [GLYPH.timeSigMinus, null];
			default:
				return [null, null];
		}
	}

	private add(
		text: string,
		x: number,
		line: Piece['line'],
		ratio: number,
	): number {
		const element = new Element();
		element.setText(text);
		if (ratio !== 1) {
			element.setFontSize(element.fontSizeInPoints * ratio);
		}
		this.pieces.push({ element, x, line });
		return element.getWidth() + GAP * ratio;
	}

	private column(
		face: TimeFace,
		ratio: number,
	): {
		pieces: Piece[];
		rules: Rule[];
		width: number;
		height: number;
	} {
		const top = this.textOf(face.beats, true, ratio);
		const note = face.note ? NOTE_HEADS[face.beatType] : undefined;
		const bottom = note ? this.noteOf(face, note, ratio) : null;
		if (!bottom) {
			const digits = this.textOf(face.beatType, true, ratio);
			if (this.spec.separator) {
				return this.separated(top, digits, this.spec.separator, ratio);
			}
			const width = Math.max(top.getWidth(), digits.getWidth());
			return {
				rules: [],
				pieces: [
					{ element: top, x: (width - top.getWidth()) / 2, line: 'top' },
					{
						element: digits,
						x: (width - digits.getWidth()) / 2,
						line: 'bottom',
					},
				],
				width,
				height: Math.max(top.getHeight(), digits.getHeight()),
			};
		}
		const width = Math.max(top.getWidth(), bottom.width);
		const shift = (width - bottom.width) / 2;
		return {
			rules: [],
			pieces: [
				{ element: top, x: (width - top.getWidth()) / 2, line: 'top' },
				...bottom.pieces.map((piece) => ({ ...piece, x: piece.x + shift })),
			],
			width,
			height: top.getHeight(),
		};
	}

	/*
	 * Beats and beat-type set by a <time separator>. Horizontal parts the stacked numbers half a
	 * space each way to make room for the rule between them; diagonal sets them as a fraction,
	 * the slash rising from lower left to upper right; vertical and adjacent put them side by
	 * side on the middle line, with or without a rule between.
	 */
	private separated(
		top: Element,
		bottom: Element,
		separator: TimeSeparator,
		ratio: number,
	): { pieces: Piece[]; rules: Rule[]; width: number; height: number } {
		const space = SPACE * ratio;
		const height = Math.max(top.getHeight(), bottom.getHeight());
		if (separator === 'horizontal') {
			const width = Math.max(top.getWidth(), bottom.getWidth());
			return {
				pieces: [
					{
						element: top,
						x: (width - top.getWidth()) / 2,
						line: 'top',
						lift: 0.5,
					},
					{
						element: bottom,
						x: (width - bottom.getWidth()) / 2,
						line: 'bottom',
						lift: -0.5,
					},
				],
				rules: [
					{
						x1: -RULE_OVERHANG * space,
						line1: 2,
						x2: width + RULE_OVERHANG * space,
						line2: 2,
						// It lies on the middle staff line, so it is drawn heavy enough to read as more.
						width: HORIZONTAL_RULE_WIDTH,
					},
				],
				width,
				height,
			};
		}
		if (separator === 'diagonal') {
			// The slash runs under the numerator's right edge and over the denominator's left.
			const overlap = 0.4 * space;
			const slash = space;
			const right = top.getWidth() - overlap + slash;
			return {
				pieces: [
					{ element: top, x: 0, line: 'top' },
					{ element: bottom, x: right - overlap, line: 'bottom' },
				],
				rules: [
					{
						x1: top.getWidth() - overlap,
						line1: 4,
						x2: right,
						line2: 0,
					},
				],
				width: right - overlap + bottom.getWidth(),
				height,
			};
		}
		const gap = separator === 'vertical' ? 1.2 * space : 0.4 * space;
		const second = top.getWidth() + gap;
		return {
			pieces: [
				{ element: top, x: 0, line: 'middle' },
				{ element: bottom, x: second, line: 'middle' },
			],
			rules:
				separator === 'vertical'
					? [
							{
								x1: top.getWidth() + gap / 2,
								line1: 0.5,
								x2: top.getWidth() + gap / 2,
								line2: 3.5,
							},
						]
					: [],
			width: second + bottom.getWidth(),
			height,
		};
	}

	private textOf(digits: string, small: boolean, ratio: number): Element {
		let text = '';
		for (const digit of digits) {
			text += TimeSignature.getTimeSigCode(digit, small);
		}
		const element = new Element();
		element.setText(text);
		if (ratio !== 1) {
			element.setFontSize(element.fontSizeInPoints * ratio);
		}
		return element;
	}

	// A head on the stave's bottom line, a stem rising from it, then its flag and dot.
	private noteOf(
		face: TimeFace,
		note: { head: string; flag: string | null },
		ratio: number,
	): { pieces: Piece[]; width: number } {
		const glyph = (text: string) => {
			const element = new Element();
			element.setText(text);
			const size = element.fontInfo.size;
			element.setFontSize(
				(typeof size === 'number' ? size : Number.parseFloat(size)) *
					NOTE_SCALE *
					ratio,
			);
			return element;
		};
		const head = glyph(note.head);
		const stemmed = face.beatType !== '1';
		const pieces: Piece[] = [
			{
				element: head,
				x: 0,
				line: 'base',
				stem: stemmed ? STEM_SPACES : undefined,
			},
		];
		let width = head.getWidth();
		if (note.flag) {
			const flag = glyph(note.flag);
			pieces.push({
				element: flag,
				x: head.getWidth() - ratio,
				line: 'base',
				lift: STEM_SPACES,
			});
			width = head.getWidth() - ratio + flag.getWidth();
		}
		if (face.note === 'dotted-note') {
			const dot = glyph('\uE1E7');
			pieces.push({
				element: dot,
				x: width + 2 * ratio,
				line: 'base',
				lift: 0.5,
			});
			width += 2 * ratio + dot.getWidth();
		}
		return { pieces, width };
	}
}

// SMuFL code points vexflow's Glyphs enum has but does not export.
const GLYPH = {
	noteWhole: '\uE1D2',
	noteHalfUp: '\uE1D3',
	noteQuarterUp: '\uE1D5',
	noteEighthUp: '\uE1D7',
	note16thUp: '\uE1D9',
	note32ndUp: '\uE1DB',
	augmentationDot: '\uE1E7',
	timeSigParensLeft: '\uE094',
	timeSigParensRight: '\uE095',
	timeSigBracketLeft: '\uEC80',
	timeSigBracketRight: '\uEC81',
	timeSigEquals: '\uE08F',
	timeSigFractionalSlash: '\uE08E',
	timeSigMinus: '\uE090',
	timeSigPlus: '\uE08C',
};

// The denominator note, built from a head, a drawn stem and a flag: the stemmed note glyphs
// are not in the music font vexflow ships, only the heads and flags.
const NOTE_HEADS: Record<string, { head: string; flag: string | null }> = {
	'1': { head: '\uE0A2', flag: null },
	'2': { head: '\uE0A3', flag: null },
	'4': { head: '\uE0A4', flag: null },
	'8': { head: '\uE0A4', flag: '\uE240' },
	'16': { head: '\uE0A4', flag: '\uE242' },
	'32': { head: '\uE0A4', flag: '\uE244' },
};

// The denominator note is drawn smaller than the digits so its stem fits under the numerator.
const NOTE_SCALE = 0.85;
const STEM_SPACES = 1.8;
const GAP = 6;
// vexflow's staff space at full size, in px, which the gaps here are laid out in.
const SPACE = 10;
// A separator rule's thickness and overhang, in staff spaces.
const RULE_WIDTH = 0.16;
const RULE_OVERHANG = 0.3;
const HORIZONTAL_RULE_WIDTH = 0.4;

/** A separator line, its ends in px from the signature's x and in stave lines. */
type Rule = {
	x1: number;
	line1: number;
	x2: number;
	line2: number;
	/** Thickness in staff spaces, RULE_WIDTH when unset. */
	width?: number;
};

type Piece = {
	element: Element;
	x: number;
	line: 'top' | 'bottom' | 'middle' | 'base';
	/** A stem rising from the right edge of this element, in staff spaces. */
	stem?: number;
	/** Raised this many staff spaces above its line. */
	lift?: number;
};
