import { type Fs, NodeFs } from 'core/system';
import { chromium, type Browser as PlaywrightEngine } from 'playwright';
import type { Browser, OpenOptions } from './browser';
import { FILE_ORIGIN, readServedFile } from './bundle';
import { PlaywrightTab } from './playwright-tab';
import type { Tab } from './tab';

/** The one Browser implementation: Playwright-driven Chromium, launched lazily on the
 * first open(). Nothing outside this package should import playwright. */
export class PlaywrightBrowser implements Browser {
	private engine: Promise<PlaywrightEngine> | null = null;

	constructor(private readonly fs: Fs = new NodeFs()) {}

	async open({ html, scripts = [], width, height }: OpenOptions): Promise<Tab> {
		this.engine ??= chromium.launch();
		const engine = await this.engine;
		const page = await engine.newPage({ viewport: { width, height } });
		// Files a bundled module asks for by import.meta.url (see bundle.ts). CORS-open,
		// since the page's setContent origin differs and fonts are fetched in cors mode.
		await page.route(`${FILE_ORIGIN}/**`, async (route) => {
			const path = decodeURIComponent(new URL(route.request().url()).pathname);
			const { status, contentType, body } = await readServedFile(this.fs, path);
			await route.fulfill({
				status,
				headers: { 'access-control-allow-origin': '*' },
				contentType,
				body,
			});
		});
		// vexml's default text face comes from Google Fonts; refused, so renders use the
		// Source Sans 3 the image installs and never depend on the network.
		await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
			route.abort(),
		);
		await page.setContent(html);
		for (const content of scripts) {
			// addScriptTag resolves after the (classic) script has executed, so a script's
			// globalThis registrations are visible to the next script and to call().
			await page.addScriptTag({ content });
		}
		return new PlaywrightTab(page);
	}

	async disposeAsync(): Promise<void> {
		// Dropped first, so disposing twice shuts the engine down once and a later open()
		// launches a fresh one.
		const engine = this.engine;
		this.engine = null;
		await (await engine)?.close();
	}
}
