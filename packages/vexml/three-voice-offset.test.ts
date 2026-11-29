import { describe, expect, it } from 'bun:test';
import { Beam, Formatter, StaveNote, Stem, Voice } from 'vexflow/core';
import { offsetAdjacentVoices } from './voice-note-offset';

describe('offsetThreeVoices', () => {
	it('displaces the lower down-stem voice to the right with vertical notehead overlap', () => {
		const v1 = makeNote('e/5', 'h', Stem.UP);
		const v2 = makeNote('b/4', 'h', Stem.DOWN);
		const v3 = makeNote('g/4', 'h', Stem.DOWN);
		formatThree(v1, v2, v3);

		expect(v1.getXShift()).toBe(0);
		expect(v2.getXShift()).toBe(0);
		expect(v3.getXShift()).toBeGreaterThan(3);
		expect(v3.getXShift()).toBeLessThan(v2.getGlyphWidth());
	});

	it('displaces the lower up-stem voice to the right when two voices stem up', () => {
		const v1 = makeNote('e/5', 'h', Stem.UP);
		const v2 = makeNote('c/5', 'h', Stem.UP);
		const v3 = makeNote('f/4', 'h', Stem.DOWN);
		formatThree(v1, v2, v3);

		expect(v1.getXShift()).toBe(0);
		expect(v3.getXShift()).toBe(0);
		expect(v2.getXShift()).toBeGreaterThan(3);
		expect(v2.getXShift()).toBeLessThan(v1.getGlyphWidth());
	});

	it('moves the higher beamed voice to the right clear of the lower plain head', () => {
		const v1 = makeNote('e/5', 'h', Stem.UP);
		const v2a = makeNote('b/4', '8', Stem.DOWN);
		const v2b = makeNote('a/4', '8', Stem.DOWN);
		new Beam([v2a, v2b]);
		const v3 = makeNote('e/4', 'h', Stem.DOWN);

		const voice1 = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([v1]);
		const voice2 = new Voice({ numBeats: 2, beatValue: 4 })
			.setStrict(false)
			.addTickables([v2a, v2b]);
		const voice3 = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([v3]);
		new Formatter().joinVoices([voice1, voice2, voice3]);
		offsetAdjacentVoices([voice1, voice2, voice3]);

		expect(v1.getXShift()).toBe(0);
		expect(v3.getXShift()).toBe(0);
		expect(v2a.getXShift()).toBeGreaterThanOrEqual(v3.getVoiceShiftWidth());
	});

	it('clears the full notehead when the two same-direction voices are a second apart', () => {
		const v1 = makeNote('e/5', 'h', Stem.UP);
		const v2 = makeNote('b/4', 'h', Stem.DOWN);
		const v3 = makeNote('a/4', 'h', Stem.DOWN);
		formatThree(v1, v2, v3);

		expect(v1.getXShift()).toBe(0);
		expect(v2.getXShift()).toBe(0);
		expect(v3.getXShift()).toBeGreaterThanOrEqual(v2.getVoiceShiftWidth());
	});
});

function makeNote(
	key: string,
	duration: string,
	stemDirection: number,
): StaveNote {
	const note = new StaveNote({
		keys: [key],
		duration,
		stemDirection,
	});
	for (const head of note.noteHeads) {
		(head as unknown as { width: number }).width = 10;
	}
	return note;
}

function formatThree(n1: StaveNote, n2: StaveNote, n3: StaveNote): void {
	const v1 = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([n1]);
	const v2 = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([n2]);
	const v3 = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([n3]);
	new Formatter().joinVoices([v1, v2, v3]);
	offsetAdjacentVoices([v1, v2, v3]);
}
