import { describe, expect, it } from 'bun:test';
import { bendLabel } from './tab-bend';

describe('bendLabel', () => {
	it('formats whole and half steps', () => {
		expect(bendLabel(0)).toBe('0');
		expect(bendLabel(-0)).toBe('0');
		expect(bendLabel(1)).toBe('½');
		expect(bendLabel(-1)).toBe('-½');
		expect(bendLabel(2)).toBe('1');
		expect(bendLabel(-2)).toBe('-1');
		expect(bendLabel(3)).toBe('1½');
		expect(bendLabel(4)).toBe('2');
	});

	it('formats quarter-step fractions accurately', () => {
		expect(bendLabel(0.5)).toBe('¼');
		expect(bendLabel(-0.5)).toBe('-¼');
		expect(bendLabel(1.5)).toBe('¾');
		expect(bendLabel(-1.5)).toBe('-¾');
		expect(bendLabel(2.5)).toBe('1¼');
		expect(bendLabel(3.5)).toBe('1¾');
		expect(bendLabel(-3.5)).toBe('-1¾');
	});

	it('formats non-quarter fractions as trimmed decimals instead of truncating', () => {
		expect(bendLabel(0.25)).toBe('0.125');
		expect(bendLabel(-0.25)).toBe('-0.125');
		expect(bendLabel(1.2)).toBe('0.6');
		expect(bendLabel(2.4)).toBe('1.2');
	});
});
