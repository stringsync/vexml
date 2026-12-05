import type { AsyncResource } from 'core/disposable';
import type { Browser } from './browser';
import type { Tab } from './tab';

/** One engine's page: the tab shell its renders mount into, and the classic scripts
 * (see OpenOptions.scripts) that register its mount/evaluate globals. scripts() is
 * async so an engine can bundle lazily, on the first render. */
export interface PageSpec {
	html: string;
	scripts(): Promise<string[]>;
	width: number;
	height: number;
}

// Pool size ~= perf-core count; bump if renders starve waiting for a tab.
const POOL_SIZE = 8;

type Waiter = {
	resolve: (tab: Tab) => void;
	reject: (error: unknown) => void;
};

// Renders are stateless (mount clears the container and re-renders), so a render borrows
// an idle tab instead of paying open() (a fresh page plus a ~2MB bundle parse) itself.
// Pooling (vs. one shared tab) lets concurrent renders run on separate tabs/renderer
// processes in parallel; POOL_SIZE caps how many churn at once.

/**
 * A pool of tabs, each loaded with one engine's page exactly once and reused across
 * renders. Borrow an idle tab for a render and give it back when the render is done.
 */
export class TabPool implements AsyncResource {
	constructor(
		private readonly browser: Browser,
		private readonly spec: PageSpec,
		private readonly poolSize = POOL_SIZE,
	) {}

	private readonly live = new Set<Tab>();
	private readonly idle: Tab[] = [];
	private readonly waiters: Waiter[] = [];
	private created = 0;

	/** Borrow a pooled tab for one render, returning it to the pool afterwards.
	 * If a tab crashes mid-render, it is discarded and the render retries once on a fresh tab. */
	async withTab<T>(fn: (tab: Tab) => Promise<T>): Promise<T> {
		for (let attempt = 0; ; attempt++) {
			const tab = await this.acquire();
			try {
				return await fn(tab);
			} catch (error) {
				if (attempt === 0 && !tab.alive) {
					continue;
				}
				throw error;
			} finally {
				this.release(tab);
			}
		}
	}

	/** Closes every tab this pool opened. The pool is spent afterwards. */
	async disposeAsync(): Promise<void> {
		const tabs = [...this.live];
		this.live.clear();
		this.idle.length = 0;
		this.created = 0;
		for (const tab of tabs) {
			await tab.disposeAsync();
		}
	}

	private async acquire(): Promise<Tab> {
		while (this.idle.length > 0) {
			const free = this.idle.pop();
			if (!free) {
				break;
			}
			if (free.alive) {
				return free;
			}
			this.discard(free);
		}
		if (this.created < this.poolSize) {
			return this.openTab();
		}
		return new Promise((resolve, reject) =>
			this.waiters.push({ resolve, reject }),
		);
	}

	private async openTab(): Promise<Tab> {
		this.created++; // reserve the slot synchronously, before the awaits below yield
		try {
			const tab = await this.browser.open({
				html: this.spec.html,
				scripts: await this.spec.scripts(),
				width: this.spec.width,
				height: this.spec.height,
			});
			this.live.add(tab);
			return tab;
		} catch (error) {
			this.created--;
			throw error;
		}
	}

	private release(tab: Tab): void {
		if (!tab.alive) {
			this.discard(tab);
			return;
		}
		const waiter = this.waiters.shift();
		if (waiter) {
			waiter.resolve(tab);
		} else {
			this.idle.push(tab);
		}
	}

	private discard(tab: Tab): void {
		this.live.delete(tab);
		this.created--;
		void tab.disposeAsync().catch(() => {});
		const waiter = this.waiters.shift();
		if (waiter) {
			this.openTab().then(waiter.resolve, waiter.reject);
		}
	}
}
