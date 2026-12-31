import { describe, expect, it } from 'bun:test';
import type { Browser } from './browser';
import type { Tab } from './tab';
import { type PageSpec, TabPool } from './tab-pool';
import { TabPools } from './tab-pools';

describe('TabPool', () => {
	it('evicts a crashed tab, retries once on a fresh tab, and never hands out the crashed tab again', async () => {
		const browser = fakeBrowser();
		const pool = new TabPool(browser, SPEC, 1);
		const seen: number[] = [];

		const result = await pool.withTab(async (tab) => {
			const fake = tab as FakeTab;
			seen.push(fake.id);
			if (fake.id === 1) {
				fake.crash();
				throw new Error('page.evaluate: Target crashed');
			}
			return `ok:${fake.id}`;
		});

		expect(result).toBe('ok:2');
		expect(seen).toEqual([1, 2]);
		expect(browser.opened[0]?.disposed).toBe(true);
		expect(browser.opened[1]?.disposed).toBe(false);

		const nextId = await pool.withTab(async (tab) => (tab as FakeTab).id);
		expect(nextId).toBe(2);
		expect(browser.opened).toHaveLength(2);

		await pool.disposeAsync();
	});

	it('discards tabs that crashed while idle before handing them out', async () => {
		const browser = fakeBrowser();
		const pool = new TabPool(browser, SPEC, 1);

		await pool.withTab(async () => {});
		browser.opened[0]?.crash();

		const id = await pool.withTab(async (tab) => (tab as FakeTab).id);
		expect(id).toBe(2);
		expect(browser.opened[0]?.disposed).toBe(true);

		await pool.disposeAsync();
	});

	it('wakes a queued waiter with a fresh tab when an in-flight tab crashes', async () => {
		const browser = fakeBrowser();
		const pool = new TabPool(browser, SPEC, 1);

		let notifyStarted!: () => void;
		const firstStarted = new Promise<void>((resolve) => {
			notifyStarted = resolve;
		});

		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		const first = pool.withTab(async (tab) => {
			const fake = tab as FakeTab;
			if (fake.id === 1) {
				notifyStarted();
				await firstGate;
				fake.crash();
				throw new Error('Target crashed');
			}
			return `first:${fake.id}`;
		});

		await firstStarted;
		const second = pool.withTab(async (tab) => `second:${(tab as FakeTab).id}`);

		releaseFirst();
		const [r1, r2] = await Promise.all([first, second]);
		expect(r1).toMatch(/^first:[23]$/);
		expect(r2).toMatch(/^second:[23]$/);
		expect(browser.opened[0]?.disposed).toBe(true);

		await pool.disposeAsync();
	});

	it('does not retry or discard when the callback throws on an alive tab', async () => {
		const browser = fakeBrowser();
		const pool = new TabPool(browser, SPEC, 1);
		let attempts = 0;

		await expect(
			pool.withTab(async () => {
				attempts++;
				throw new Error('bad musicxml');
			}),
		).rejects.toThrow('bad musicxml');

		expect(attempts).toBe(1);
		expect(browser.opened).toHaveLength(1);
		expect(browser.opened[0]?.disposed).toBe(false);

		const id = await pool.withTab(async (tab) => (tab as FakeTab).id);
		expect(id).toBe(1);

		await pool.disposeAsync();
	});

	it('surfaces the error and discards both tabs when the retry also crashes', async () => {
		const browser = fakeBrowser();
		const pool = new TabPool(browser, SPEC, 1);

		await expect(
			pool.withTab(async (tab) => {
				(tab as FakeTab).crash();
				throw new Error('deterministic crash');
			}),
		).rejects.toThrow('deterministic crash');

		expect(browser.opened).toHaveLength(2);
		expect(browser.opened[0]?.disposed).toBe(true);
		expect(browser.opened[1]?.disposed).toBe(true);

		const id = await pool.withTab(async (tab) => (tab as FakeTab).id);
		expect(id).toBe(3);

		await pool.disposeAsync();
	});

	it('releases the pool slot when opening a tab fails', async () => {
		const browser = fakeBrowser();
		const pool = new TabPool(browser, SPEC, 1);
		browser.failNextOpen = true;

		await expect(pool.withTab(async () => 'never')).rejects.toThrow(
			'open failed',
		);

		const id = await pool.withTab(async (tab) => (tab as FakeTab).id);
		expect(id).toBe(1);

		await pool.disposeAsync();
	});
});

describe('TabPools.configuredPoolSize', () => {
	it('parses positive integers and falls back to 8 for missing or invalid values', () => {
		expect(TabPools.configuredPoolSize(undefined)).toBe(8);
		expect(TabPools.configuredPoolSize('')).toBe(8);
		expect(TabPools.configuredPoolSize('0')).toBe(8);
		expect(TabPools.configuredPoolSize('-3')).toBe(8);
		expect(TabPools.configuredPoolSize('abc')).toBe(8);
		expect(TabPools.configuredPoolSize('4')).toBe(4);
	});
});

const SPEC: PageSpec = {
	html: '<div id="screenshot"></div>',
	scripts: async () => [],
	width: 900,
	height: 600,
};

interface FakeTab extends Tab {
	readonly id: number;
	alive: boolean;
	disposed: boolean;
	crash(): void;
}

function fakeTab(id: number): FakeTab {
	const tab: FakeTab = {
		id,
		alive: true,
		disposed: false,
		crash() {
			tab.alive = false;
		},
		async call<T = void>() {
			return undefined as T;
		},
		async screenshot() {
			return Buffer.alloc(0);
		},
		async resize() {},
		async throttle() {},
		async disposeAsync() {
			tab.alive = false;
			tab.disposed = true;
		},
	};
	return tab;
}

function fakeBrowser(): Browser & { opened: FakeTab[]; failNextOpen: boolean } {
	const browser = {
		opened: [] as FakeTab[],
		failNextOpen: false,
		async open(): Promise<Tab> {
			if (browser.failNextOpen) {
				browser.failNextOpen = false;
				throw new Error('open failed');
			}
			const tab = fakeTab(browser.opened.length + 1);
			browser.opened.push(tab);
			return tab;
		},
		async disposeAsync() {},
	};
	return browser;
}
