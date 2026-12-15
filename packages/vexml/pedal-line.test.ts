import { describe, expect, it } from 'bun:test';
import type { RenderContext, StaveNote } from 'vexflow/core';
import { Ink } from './ink';
import { PedalLine } from './pedal-line';
import { renderedScore } from './render-harness';

describe('narrow-bar Ped. and * sign clearance', () => {
	it('clamps * past Ped. right edge in narrow bars while leaving wide-bar * placement intact', () => {
		const fakeStave = {
			getYForBottomText: (line: number) => 100 + line * 10,
			getX: () => 0,
			getWidth: () => 200,
		};
		const makeNote = (x: number) =>
			({
				checkStave: () => fakeStave,
				getStave: () => fakeStave,
				getAbsoluteX: () => x,
				getVoice: () => undefined,
			}) as unknown as StaveNote;

		const run = (startX: number, endX: number) => {
			const calls: { text: string; x: number; y: number }[] = [];
			const ctx = {
				save() {},
				restore() {},
				setStrokeStyle() {},
				setFillStyle() {},
				setFont() {},
				setLineWidth() {},
				measureText: (text: string) => ({
					width: text === '\uE650' ? 32 : 16,
				}),
				fillText: (text: string, x: number, y: number) => {
					calls.push({ text, x, y });
				},
			} as unknown as RenderContext;
			const pedal = new PedalLine(makeNote(startX), [], makeNote(endX), {
				line: false,
				sign: true,
				abbreviated: false,
				sostenuto: false,
				resumed: false,
				discontinued: false,
				startX,
				endX,
			});
			pedal.setContext(ctx).draw();
			return calls;
		};

		// Narrow bar: endX=130 would place "*" at 130-16=114, overlapping Ped. (100..132).
		const narrow = run(100, 130);
		const narrowPed = narrow.find((c) => c.text === '\uE650');
		const narrowStar = narrow.find((c) => c.text === '\uE655');
		expect(narrowPed?.x).toBe(100);
		expect(narrowStar?.x).toBeGreaterThanOrEqual(100 + 32 + 2);

		// Control: wide bar leaves "*" at its natural endX - releaseWidth (220 - 16 = 204).
		const wide = run(100, 220);
		const wideStar = wide.find((c) => c.text === '\uE655');
		expect(wideStar?.x).toBe(204);
	});
});

describe('colored spanner canvas state', () => {
	it('restores canvas color after colored pedal and octave-shift spanners across a system break', async () => {
		const { score, stage } = await renderedScore(
			'styling_color_print_object.musicxml',
		);
		const systems = score.getSystems();
		expect(systems.length).toBe(2);
		const secondSystem = systems[1];
		expect(secondSystem).toBeDefined();
		const engraving = stage.engravings.at(-1);
		expect(engraving).toBeDefined();
		if (!secondSystem || !engraving) {
			return;
		}
		const ops = engraving.ops;
		const secondSystemOps = ops.filter(
			(op) =>
				op.bounds !== null &&
				op.bounds.y + engraving.origin.y >= secondSystem.rect.y,
		);
		expect(secondSystemOps.length).toBeGreaterThan(0);
		const leaked = secondSystemOps.filter(
			(op) =>
				op.state.props.strokeStyle === '#B91C1C' ||
				op.state.props.fillStyle === '#B91C1C',
		);
		expect(leaked).toEqual([]);
		const redOctaveText = ops.filter(
			(op) =>
				op.call.kind === 'fillText' &&
				(op.call.text === '8' || op.call.text === 'va') &&
				op.state.props.fillStyle === '#B91C1C',
		);
		expect(redOctaveText.length).toBeGreaterThan(0);
		const secondSystemStaveStroke = secondSystemOps.some(
			(op) =>
				op.call.kind === 'stroke' &&
				op.state.props.strokeStyle === Ink.NOTATION,
		);
		expect(secondSystemStaveStroke).toBe(true);
	});
});
