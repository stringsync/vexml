import { describe, expect, it } from 'bun:test';
import type { RenderContext } from 'vexflow/core';
import { ChordDiagramGlyph } from './chord-diagram-glyph';

// Smoke tests only: these exercise the options branches and assert draw() doesn't
// throw. Tests of the actual visual output live in packages/integration/.

describe('ChordDiagramGlyph', () => {
	// A no-op RenderContext; measureText returns a plausible width so the centering math runs.
	const context = new Proxy(
		{},
		{
			get(_target, prop) {
				if (prop === 'measureText') {
					return (msg: string) => ({ width: msg.length * 6 });
				}
				return () => context;
			},
		},
	) as unknown as RenderContext;

	it('draws an open-position chord with markers', () => {
		const diagram = new ChordDiagramGlyph(0, 0, {
			chord: [
				[6, 'x'],
				[5, 3],
				[4, 2],
				[3, 0],
				[2, 1],
				[1, 0],
			],
			title: 'C',
		});
		expect(() => diagram.draw(context)).not.toThrow();
	});

	it('draws a barred chord at a fret position', () => {
		const diagram = new ChordDiagramGlyph(10, 20, {
			chord: [
				[5, 1],
				[4, 3],
				[3, 3],
				[2, 3],
				[1, 1],
			],
			position: 8,
			positionText: 1,
			barres: [{ fromString: 5, toString: 1, fret: 1 }],
			title: 'G♯m7♭5',
		});
		expect(() => diagram.draw(context)).not.toThrow();
	});

	it('honors every option and a custom tuning', () => {
		const diagram = new ChordDiagramGlyph(0, 0, {
			chord: [
				[4, 0],
				[3, 2],
				[2, 2],
				[1, 'x'],
			],
			tuning: ['G', 'C', 'E', 'A'],
			width: 200,
			height: 240,
			circleRadius: 5,
			stringCount: 4,
			fretCount: 7,
			showTuning: true,
			strokeWidth: 2,
			color: '#123456',
			bgColor: '#abcdef',
			fontFamily: 'Times, serif',
			fontSize: 14,
		});
		expect(() => diagram.draw(context)).not.toThrow();
	});

	it('draws with tuning hidden and no title', () => {
		const diagram = new ChordDiagramGlyph(0, 0, {
			chord: [
				[1, 5],
				[2, 5],
			],
			showTuning: false,
		});
		expect(() => diagram.draw(context)).not.toThrow();
	});

	it('top falls back before draw, then reflects the drawn extent', () => {
		const diagram = new ChordDiagramGlyph(0, 100, {
			chord: [[1, 3]],
			title: 'A',
		});
		const before = diagram.top;
		diagram.draw(context);
		// draw() sets drawnTop; the fallback getter no longer applies.
		expect(diagram.top).not.toBe(before);
	});

	it('draws fingering labels below the fretboard aligned under each string', () => {
		const drawn: Array<{ text: string; x: number; y: number }> = [];
		const spy = new Proxy(
			{},
			{
				get(_target, prop) {
					if (prop === 'measureText') {
						return (msg: string) => ({ width: msg.length * 6 });
					}
					if (prop === 'fillText') {
						return (text: string, x: number, y: number) => {
							drawn.push({ text, x, y });
						};
					}
					return () => spy;
				},
			},
		) as unknown as RenderContext;

		const diagram = new ChordDiagramGlyph(0, 0, {
			chord: [
				[6, 'x'],
				[5, 3, '3'],
				[4, 2, '2'],
				[3, 0],
				[2, 1, '1'],
				[1, 0],
			],
			stringCount: 6,
			fretCount: 4,
			width: 88,
			height: 84,
			showTuning: false,
		});
		diagram.draw(spy);

		const fingerTexts = drawn.filter((d) => ['3', '2', '1'].includes(d.text));
		expect(fingerTexts.map((d) => d.text)).toEqual(['3', '2', '1']);
		const [first, second, third] = fingerTexts;
		if (!first || !second || !third) {
			throw new Error('expected three fingering labels');
		}
		// Strings 5, 4, 2 sit left-to-right on the same bottom row.
		expect(first.x).toBeLessThan(second.x);
		expect(second.x).toBeLessThan(third.x);
		expect(first.y).toBe(second.y);
		expect(second.y).toBe(third.y);
	});
});
