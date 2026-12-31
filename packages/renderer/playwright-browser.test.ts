import { describe, expect, it } from 'bun:test';
import { FakeFs } from 'core/system/testing';
import type { Page, Browser as PlaywrightEngine } from 'playwright';
import { PlaywrightBrowser } from './playwright-browser';

describe('PlaywrightBrowser', () => {
	it('relaunches when the browser disconnects before the next open', async () => {
		const engines: FakeEngine[] = [];
		const browser = new PlaywrightBrowser(new FakeFs(), async () => {
			const engine = fakeEngine(engines.length + 1);
			engines.push(engine);
			return engine.asEngine();
		});

		const first = await browser.open(PAGE_OPTS);
		expect(first.alive).toBe(true);
		expect(engines).toHaveLength(1);

		engines[0]?.disconnect();

		const second = await browser.open(PAGE_OPTS);
		expect(second.alive).toBe(true);
		expect(engines).toHaveLength(2);

		await browser.disposeAsync();
		expect(engines[1]?.closed).toBe(true);
	});

	it('relaunches once when newPage rejects with a closed-browser error', async () => {
		const engines: FakeEngine[] = [];
		const browser = new PlaywrightBrowser(new FakeFs(), async () => {
			const engine = fakeEngine(engines.length + 1);
			engines.push(engine);
			return engine.asEngine();
		});

		await browser.open(PAGE_OPTS);
		const first = engines[0];
		expect(first).toBeDefined();
		if (first) {
			first.newPageError = new Error(
				'newPage: Target page, context or browser has been closed',
			);
		}

		const recovered = await browser.open(PAGE_OPTS);
		expect(recovered.alive).toBe(true);
		expect(engines).toHaveLength(2);

		await browser.disposeAsync();
	});

	it('coalesces concurrent recovery onto a single replacement browser', async () => {
		const engines: FakeEngine[] = [];
		const browser = new PlaywrightBrowser(new FakeFs(), async () => {
			const engine = fakeEngine(engines.length + 1);
			engines.push(engine);
			return engine.asEngine();
		});

		await browser.open(PAGE_OPTS);
		const first = engines[0];
		expect(first).toBeDefined();
		if (first) {
			first.newPageError = new Error(
				'newPage: Target page, context or browser has been closed',
			);
		}

		const [a, b] = await Promise.all([
			browser.open(PAGE_OPTS),
			browser.open(PAGE_OPTS),
		]);
		expect(a.alive).toBe(true);
		expect(b.alive).toBe(true);
		expect(engines).toHaveLength(2);

		await browser.disposeAsync();
	});

	it('retries launching after a failed launch', async () => {
		let attempts = 0;
		const browser = new PlaywrightBrowser(new FakeFs(), async () => {
			attempts++;
			if (attempts === 1) {
				throw new Error('launch failed');
			}
			return fakeEngine(attempts).asEngine();
		});

		await expect(browser.open(PAGE_OPTS)).rejects.toThrow('launch failed');

		const tab = await browser.open(PAGE_OPTS);
		expect(tab.alive).toBe(true);
		expect(attempts).toBe(2);

		await browser.disposeAsync();
	});

	it('closes the half-initialized page without discarding the browser when setup fails', async () => {
		const engines: FakeEngine[] = [];
		const browser = new PlaywrightBrowser(new FakeFs(), async () => {
			const engine = fakeEngine(engines.length + 1);
			engines.push(engine);
			return engine.asEngine();
		});

		await browser.open(PAGE_OPTS);
		const first = engines[0];
		expect(first).toBeDefined();
		if (first) {
			first.failSetContent = true;
		}

		await expect(browser.open(PAGE_OPTS)).rejects.toThrow('setContent failed');
		expect(first?.pages[1]?.closed).toBe(true);

		if (first) {
			first.failSetContent = false;
		}
		const next = await browser.open(PAGE_OPTS);
		expect(next.alive).toBe(true);
		expect(engines).toHaveLength(1);

		await browser.disposeAsync();
	});

	it('registers catch-all abort before the FILE_ORIGIN asset route', async () => {
		const engines: FakeEngine[] = [];
		const browser = new PlaywrightBrowser(new FakeFs(), async () => {
			const engine = fakeEngine(engines.length + 1);
			engines.push(engine);
			return engine.asEngine();
		});

		await browser.open(PAGE_OPTS);
		const routes = engines[0]?.pages[0]?.routes ?? [];
		expect(routes).toHaveLength(2);
		expect(routes[0]?.pattern).toBe('**/*');
		expect(routes[1]?.pattern).toBe('https://files.vexml.invalid/**');

		let aborted = false;
		await routes[0]?.handler({
			abort: async () => {
				aborted = true;
			},
		});
		expect(aborted).toBe(true);

		await browser.disposeAsync();
	});
});

const PAGE_OPTS = {
	html: '<div id="screenshot"></div>',
	scripts: ['globalThis.ok = true;'],
	width: 800,
	height: 600,
};

interface FakeRouteRecord {
	pattern: string | RegExp;
	handler: (route: { abort(): Promise<void> }) => Promise<void> | void;
}

interface FakePageRecord {
	closed: boolean;
	routes: FakeRouteRecord[];
}

interface FakeEngine {
	readonly id: number;
	closed: boolean;
	newPageError: Error | null;
	failSetContent: boolean;
	readonly pages: FakePageRecord[];
	disconnect(): void;
	asEngine(): PlaywrightEngine;
}

function fakeEngine(id: number): FakeEngine {
	let connected = true;
	const disconnectListeners: Array<() => void> = [];
	const record: FakeEngine = {
		id,
		closed: false,
		newPageError: null,
		failSetContent: false,
		pages: [],
		disconnect() {
			connected = false;
			for (const listener of disconnectListeners) {
				listener();
			}
		},
		asEngine() {
			return {
				isConnected: () => connected,
				on(event: string, listener: () => void) {
					if (event === 'disconnected') {
						disconnectListeners.push(listener);
					}
				},
				async newPage() {
					if (record.newPageError) {
						throw record.newPageError;
					}
					if (!connected) {
						throw new Error(
							'newPage: Target page, context or browser has been closed',
						);
					}
					const pageRecord: FakePageRecord = { closed: false, routes: [] };
					record.pages.push(pageRecord);
					const page = {
						on() {},
						isClosed: () => pageRecord.closed,
						async route(
							pattern: string | RegExp,
							handler: FakeRouteRecord['handler'],
						) {
							pageRecord.routes.push({ pattern, handler });
						},
						async setContent() {
							if (record.failSetContent) {
								throw new Error('setContent failed');
							}
						},
						async addScriptTag() {},
						async close() {
							pageRecord.closed = true;
						},
					};
					return page as unknown as Page;
				},
				async close() {
					record.closed = true;
					connected = false;
				},
			} as unknown as PlaywrightEngine;
		},
	};
	return record;
}
