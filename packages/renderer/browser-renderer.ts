import { messageOf } from 'core/error';
import { PlaywrightTab } from './playwright-tab';
import type { EvalRenderer, Image, RenderResult } from './renderer';
import type { TabPool } from './tab-pool';

/** Render and inspect a score in a browser, with optional mount-only and CPU-profiling diagnostics. */
export abstract class BrowserRenderer<C> implements EvalRenderer<C> {
	/** The pool whose tabs are loaded with this engine's page. */
	protected abstract pool(): TabPool;

	/** What the page's `mount` global expects: structured-cloneable throughout. May
	 * be a promise. */
	protected abstract mountInput(): unknown;

	/** Per-render viewport, or null to keep the pool's default. */
	protected viewport(): { width: number; height: number } | null {
		return null;
	}

	/** The CPU slowdown to render under (see Tab.throttle), or null for full speed. */
	protected cpuThrottle(): number | null {
		return null;
	}

	async render(): Promise<Image> {
		return (await this.run()).image;
	}

	/** @internal Mount without capturing, for opt-in timing diagnostics. */
	async mount(): Promise<void> {
		return this.pool().withTab(async (tab) => {
			const viewport = this.viewport();
			if (viewport) {
				await tab.resize(viewport.width, viewport.height);
			}
			await tab.call('mount', await this.mountInput());
		});
	}

	/** Mount, run `fn` against the live score, and return what it gives back, with no
	 * screenshot: for checks that read the score itself and must work on scores too large to capture. */
	async inspect<T, A = undefined>(
		fn: (ctx: C, arg: A) => T | Promise<T>,
		arg?: A,
	): Promise<T> {
		return this.pool().withTab(async (tab) => {
			const viewport = this.viewport();
			if (viewport) {
				await tab.resize(viewport.width, viewport.height);
			}
			const rate = this.cpuThrottle();
			if (rate !== null) {
				await tab.throttle(rate);
			}
			try {
				await tab.call('mount', await this.mountInput());
				return await tab.call<T>('evaluate', { fnSrc: fn.toString(), arg });
			} finally {
				// The tab goes back to its pool at full speed.
				if (rate !== null && tab.alive) {
					await tab.throttle(1);
				}
			}
		});
	}

	/** @internal Profile mount and PNG capture separately, inspecting the mounted score between them.
	 * Use this opt-in diagnostic to retain mount evidence when a large capture is rejected. */
	async profile<T>(inspect: (ctx: C) => T | Promise<T>) {
		return this.pool().withTab(async (tab) => {
			if (!(tab instanceof PlaywrightTab)) {
				throw new Error('profiling requires a Playwright tab');
			}
			const viewport = this.viewport();
			if (viewport) {
				await tab.resize(viewport.width, viewport.height);
			}
			const input = await this.mountInput();
			const mount = await tab.profile(() => tab.call('mount', input));
			const evidence = await tab.call<T>('evaluate', {
				fnSrc: inspect.toString(),
			});
			try {
				const capture = await tab.profile(() => tab.screenshot('#screenshot'));
				return { mount, evidence, capture, captureError: undefined };
			} catch (error) {
				return {
					mount,
					evidence,
					capture: undefined,
					captureError: messageOf(error),
				};
			}
		});
	}

	async eval<T, A = undefined>(
		fn: (ctx: C, arg: A) => T | Promise<T>,
		arg?: A,
	): Promise<RenderResult<T>> {
		const { image, result } = await this.run(fn.toString(), arg);
		return { image, result: result as T };
	}

	private async run(
		fnSrc?: string,
		arg?: unknown,
	): Promise<{ image: Image; result: unknown }> {
		return this.pool().withTab(async (tab) => {
			const viewport = this.viewport();
			if (viewport) {
				await tab.resize(viewport.width, viewport.height);
			}
			const rate = this.cpuThrottle();
			if (rate !== null) {
				await tab.throttle(rate);
			}
			try {
				await tab.call('mount', await this.mountInput());
				const result = fnSrc
					? await tab.call<unknown>('evaluate', { fnSrc, arg })
					: undefined;
				const image = await tab.screenshot('#screenshot');
				return { image, result };
			} finally {
				// The tab goes back to its pool at full speed.
				if (rate !== null && tab.alive) {
					await tab.throttle(1);
				}
			}
		});
	}
}
