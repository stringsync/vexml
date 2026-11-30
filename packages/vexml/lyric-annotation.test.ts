import { describe, expect, it } from 'bun:test';
import {
	Element,
	type FontInfo,
	type RenderContext,
	Stave,
	StaveNote,
	Stem,
	TickContext,
} from 'vexflow/core';
import { LYRIC_PADDING } from './constants';
import { LyricAnnotation } from './lyric-annotation';

describe('LyricAnnotation', () => {
	it('measures and draws per-span fonts and colors at advancing x positions', () => {
		const prevCanvas = Element.getTextMeasurementCanvas();
		const measuredFonts: string[] = [];
		const fakeMeasureCtx = {
			font: '',
			measureText(text: string) {
				measuredFonts.push(this.font);
				// Make italic/bold/larger fonts measurably wider than plain spans.
				const perChar = this.font.includes('italic') ? 10 : 6;
				return { width: text.length * perChar };
			},
		};
		Element.setTextMeasurementCanvas({
			getContext: () => fakeMeasureCtx,
		} as unknown as HTMLCanvasElement);

		try {
			const lyric = new LyricAnnotation('f\u203Fg\u203Fh', 0, false, {
				color: '#FF0000',
				spans: [
					{ text: 'f', color: '#FF0000' },
					{ text: '\u203F', color: '#00FF00' },
					{ text: 'g', color: '#0000FF', italic: true, scale: 1.5 },
					{ text: '\u203F', color: '#FF0000' },
					{ text: 'h', color: '#FF0000' },
				],
			});

			// 4 non-italic 1-char spans (4 * 6 = 24) + 1 italic 1-char span (10) = 34
			measuredFonts.length = 0;
			expect(lyric.getWidth()).toBe(34 + 2 * LYRIC_PADDING);
			expect(measuredFonts).toHaveLength(5);
			expect(measuredFonts[2]).toContain('italic');

			const note = new StaveNote({
				keys: ['c/5'],
				duration: 'w',
				stemDirection: Stem.DOWN,
			});
			note.setStave(new Stave(0, 0, 200));
			note.addModifier(lyric);
			new TickContext().addTickable(note).preFormat().setX(50);
			lyric.setBaselineY(120);

			const draws: {
				text: string;
				x: number;
				y: number;
				fill: string;
				font: FontInfo | null;
			}[] = [];
			let fill = '#000000';
			let font: FontInfo | null = null;
			const stack: { fill: string; font: FontInfo | null }[] = [];
			const ctx = {
				save() {
					stack.push({ fill, font });
				},
				restore() {
					const top = stack.pop();
					if (top) {
						fill = top.fill;
						font = top.font;
					}
				},
				openGroup() {},
				closeGroup() {},
				setFont(f: FontInfo) {
					font = f;
				},
				setFillStyle(style: string) {
					fill = style;
				},
				measureText(text: string) {
					const perChar = font?.style === 'italic' ? 10 : 6;
					return { width: text.length * perChar };
				},
				fillText(text: string, x: number, y: number) {
					draws.push({ text, x, y, fill, font });
				},
			} as unknown as RenderContext;

			lyric.setContext(ctx);
			lyric.draw();

			expect(draws.map((d) => [d.text, d.fill, d.font?.style])).toEqual([
				['f', '#FF0000', 'normal'],
				['\u203F', '#00FF00', 'normal'],
				['g', '#0000FF', 'italic'],
				['\u203F', '#FF0000', 'normal'],
				['h', '#FF0000', 'normal'],
			]);
			const startX = draws[0]?.x ?? 0;
			expect(draws.map((d) => d.x - startX)).toEqual([0, 6, 12, 22, 28]);
			expect(draws.every((d) => d.y === 120)).toBe(true);
		} finally {
			if (prevCanvas) {
				Element.setTextMeasurementCanvas(prevCanvas);
			}
		}
	});
});
