import { describe, expect, it } from 'bun:test';
import { TextWrapper } from './text-wrapper';

describe('TextWrapper', () => {
	const wrapper = new TextWrapper((text) => text.length);

	it('returns a text that fits untouched, spacing included', () => {
		expect(wrapper.wrap('Air  on G', 9)).toEqual(['Air  on G']);
	});

	it('breaks at spaces, filling each line', () => {
		expect(wrapper.wrap('one two three four', 9)).toEqual([
			'one two',
			'three',
			'four',
		]);
	});

	it('breaks inside a word only when it is wider than the line', () => {
		expect(wrapper.wrap('an abcdefghijk end', 5)).toEqual([
			'an',
			'abcde',
			'fghij',
			'k end',
		]);
	});

	it('keeps no-break spaces and combining marks together', () => {
		expect(wrapper.wrap('Op.\u00A027 No.\u00A02', 7)).toEqual([
			'Op.\u00A027',
			'No.\u00A02',
		]);
		expect(wrapper.wrap('abe\u0301d', 3)).toEqual(['ab', 'e\u0301d']);
	});

	it('gives one character a line when even that is too wide', () => {
		expect(wrapper.wrap('abc', 0)).toEqual(['a', 'b', 'c']);
	});
});
