import { describe, expect, it } from 'bun:test';
import { CancellingKeySignature } from './cancelling-key-signature';

const pitches = (sig: CancellingKeySignature) =>
	sig.getAccidentals().map(({ step, alter }) => `${step}${alter}`);

describe('CancellingKeySignature', () => {
	it('draws a theoretical flat key with double flats over the first steps', () => {
		expect(
			pitches(
				new CancellingKeySignature('flats_8', undefined, 'treble', false),
			),
		).toEqual(['B-2', 'E-1', 'A-1', 'D-1', 'G-1', 'C-1', 'F-1']);
	});

	it('draws a theoretical sharp key with double sharps over the first steps', () => {
		expect(
			pitches(
				new CancellingKeySignature('sharps_11', undefined, 'bass', false),
			),
		).toEqual(['F2', 'C2', 'G2', 'D2', 'A1', 'E1', 'B1']);
	});

	it('doubles the key, not the naturals cancelling ahead of it', () => {
		expect(
			pitches(new CancellingKeySignature('flats_9', 'G', 'treble', false)),
		).toEqual(['F0', 'B-2', 'E-2', 'A-1', 'D-1', 'G-1', 'C-1', 'F-1']);
	});

	it('doubles the key when its naturals follow it', () => {
		expect(
			pitches(new CancellingKeySignature('flats_8', 'D', 'treble', true)),
		).toEqual(['B-2', 'E-1', 'A-1', 'D-1', 'G-1', 'C-1', 'F-1', 'F0', 'C0']);
	});

	it('cancels a theoretical key per step, seven naturals', () => {
		expect(
			pitches(new CancellingKeySignature('C', 'sharps_11', 'treble', false)),
		).toEqual(['F0', 'C0', 'G0', 'D0', 'A0', 'E0', 'B0']);
	});
});
