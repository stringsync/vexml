import { describe, expect, it } from 'bun:test';
import { readTempoWord } from './tempo-words';

describe('readTempoWord', () => {
	it.each([
		'rit.',
		'Ritard.',
		'*ritardando...',
		'rall.',
		'rallentando',
		'allargando',
		'poco a poco rit.',
	])('slows for %p', (text) => {
		expect(readTempoWord(text)).toEqual({ type: 'glide', ratio: 0.75 });
	});

	it.each(['accel.', 'accelerando', 'stringendo'])(
		'quickens for %p',
		(text) => {
			expect(readTempoWord(text)).toEqual({ type: 'glide', ratio: 4 / 3 });
		},
	);

	it('changes less for poco and more for molto', () => {
		const ratioOf = (text: string) => {
			const word = readTempoWord(text);
			return word?.type === 'glide' ? word.ratio : null;
		};
		expect(ratioOf('un poco rit.')).toBeCloseTo(0.866, 3);
		expect(ratioOf('molto rit.')).toBeCloseTo(0.5625);
		expect(ratioOf('poco accel.')).toBeCloseTo(1.155, 3);
	});

	it('reads the two ways back', () => {
		expect(readTempoWord('a tempo')).toEqual({ type: 'a-tempo' });
		expect(readTempoWord('Tempo I')).toEqual({ type: 'tempo-primo' });
		expect(readTempoWord('Tempo primo')).toEqual({ type: 'tempo-primo' });
	});

	it.each([
		'dolce',
		'Ritmico',
		'let ring',
		'1st string',
		'senza rit.',
		'Allegro',
		'tempo in 2',
	])('asks nothing of the tempo for %p', (text) => {
		expect(readTempoWord(text)).toBeNull();
	});
});
