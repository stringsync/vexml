import { beforeEach, describe, expect, test } from 'bun:test';
import { BrowserRenderer } from './browser-renderer';
import type { Tab } from './tab';
import type { TabPool } from './tab-pool';

describe('BrowserRenderer', () => {
	let calls: string[];
	let tab: Tab;

	beforeEach(() => {
		calls = [];
		tab = {
			call: async (name: string, arg?: unknown) => {
				calls.push(
					name === 'evaluate' &&
						typeof arg === 'object' &&
						arg !== null &&
						'arg' in arg &&
						(arg as { arg?: unknown }).arg !== undefined
						? `evaluate:${JSON.stringify((arg as { arg: unknown }).arg)}`
						: name,
				);
				return 'ok';
			},
			throttle: async (rate: number) => {
				calls.push(`throttle:${rate}`);
			},
			screenshot: async () => {
				calls.push('screenshot');
				return Buffer.alloc(0);
			},
		} as unknown as Tab;
	});

	test('mounts repeatedly without capturing', async () => {
		const renderer = new FakeRenderer(tab);
		await renderer.mount();
		await renderer.mount();

		expect(calls).toEqual(['mount', 'mount']);
	});

	test('inspects with an argument and restores CPU throttling without capturing', async () => {
		const throttled = new FakeRenderer(tab, 4);
		const result = await throttled.inspect(
			(_ctx, value: number) => String(value),
			42,
		);

		expect(result).toBe('ok');
		expect(calls).toEqual(['throttle:4', 'mount', 'evaluate:42', 'throttle:1']);
	});
});

class FakeRenderer extends BrowserRenderer<unknown> {
	constructor(
		private readonly tab: Tab,
		private readonly throttleRate: number | null = null,
	) {
		super();
	}

	protected pool(): TabPool {
		return {
			withTab: <T>(fn: (tab: Tab) => Promise<T>) => fn(this.tab),
		} as TabPool;
	}

	protected mountInput(): unknown {
		return 'score';
	}

	protected override cpuThrottle(): number | null {
		return this.throttleRate;
	}
}
