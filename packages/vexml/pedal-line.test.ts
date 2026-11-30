import { describe, expect, it } from 'bun:test';
import { Ink } from './ink';
import { renderedScore } from './render-harness';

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
