import { messageOf } from 'core/error';
import { type Fs, NodeFs } from 'core/system';
import {
	chromium,
	type Page,
	type Browser as PlaywrightEngine,
} from 'playwright';
import type { Browser, OpenOptions } from './browser';
import { FILE_ORIGIN, readServedFile } from './bundle';
import { PlaywrightTab } from './playwright-tab';
import type { Tab } from './tab';

const BROWSER_CLOSED_PATTERN =
	/Target page, context or browser has been closed|Browser has been closed|Target closed|Connection closed/i;

/** The one Browser implementation: Playwright-driven Chromium, launched lazily on the
 * first open(). Nothing outside this package should import playwright. */
export class PlaywrightBrowser implements Browser {
	private engine: Promise<PlaywrightEngine> | null = null;

	constructor(
		private readonly fs: Fs = new NodeFs(),
		private readonly launch: () => Promise<PlaywrightEngine> = () =>
			chromium.launch(),
	) {}

	/** @internal Open a raw Playwright page on the managed browser, relaunching if it died. */
	async newPage(
		options?: Parameters<PlaywrightEngine['newPage']>[0],
	): Promise<Page> {
		for (let attempt = 0; ; attempt++) {
			const enginePromise = this.ensureEngine();
			const engine = await enginePromise;
			if (!engine.isConnected()) {
				this.resetEngine(enginePromise);
				if (attempt === 0) {
					continue;
				}
			}
			try {
				return await engine.newPage(options);
			} catch (error) {
				if (
					attempt === 0 &&
					(!engine.isConnected() ||
						BROWSER_CLOSED_PATTERN.test(messageOf(error)))
				) {
					this.resetEngine(enginePromise);
					continue;
				}
				throw error;
			}
		}
	}

	async open({ html, scripts = [], width, height }: OpenOptions): Promise<Tab> {
		const page = await this.newPage({ viewport: { width, height } });
		try {
			// Playwright evaluates routes in reverse registration order, so registering the
			// catch-all abort first blocks all external and localhost egress while letting
			// the allowlisted FILE_ORIGIN route registered below fulfill font assets.
			await page.route('**/*', (route) => route.abort());
			// Files a bundled module asks for by import.meta.url (see bundle.ts). CORS-open,
			// since the page's setContent origin differs and fonts are fetched in cors mode.
			await page.route(`${FILE_ORIGIN}/**`, async (route) => {
				const path = decodeURIComponent(
					new URL(route.request().url()).pathname,
				);
				const { status, contentType, body } = await readServedFile(
					this.fs,
					path,
				);
				await route.fulfill({
					status,
					headers: { 'access-control-allow-origin': '*' },
					contentType,
					body,
				});
			});
			await page.setContent(html);
			for (const content of scripts) {
				// addScriptTag resolves after the (classic) script has executed, so a script's
				// globalThis registrations are visible to the next script and to call().
				await page.addScriptTag({ content });
			}
			return new PlaywrightTab(page);
		} catch (error) {
			await page.close().catch(() => {});
			throw error;
		}
	}

	async disposeAsync(): Promise<void> {
		// Dropped first, so disposing twice shuts the engine down once and a later open()
		// launches a fresh one.
		const engine = this.engine;
		this.engine = null;
		try {
			await (await engine)?.close();
		} catch {
			// Already closed or failed to launch; nothing left to shut down.
		}
	}

	private ensureEngine(): Promise<PlaywrightEngine> {
		if (!this.engine) {
			const launched = this.launch().then(
				(engine) => {
					engine.on('disconnected', () => this.resetEngine(launched));
					return engine;
				},
				(error) => {
					this.resetEngine(launched);
					throw error;
				},
			);
			this.engine = launched;
		}
		return this.engine;
	}

	private resetEngine(expected: Promise<PlaywrightEngine>): void {
		if (this.engine === expected) {
			this.engine = null;
		}
	}
}
