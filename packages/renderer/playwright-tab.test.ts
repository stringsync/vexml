import { afterAll, expect, it } from 'bun:test';
import { InkMap } from '../vex/ink-map';
import { PlaywrightTab } from './playwright-tab';
import { tabPools } from './tab-pools';

// Awaiting `expect(promise).rejects` on a Playwright call costs seconds in bun, so settle
// the promise first and assert on the error it left.
const rejection = async (promise: Promise<unknown>) => {
	const error = await promise.then(
		() => undefined,
		(e: unknown) => e,
	);
	expect(error).toBeInstanceOf(Error);
	return (error as Error).message;
};

afterAll(async () => {
	// Under `vex test`, setup.ts owns the shared browser's teardown across all files.
	if (process.env.I_AM_RUNNING_TESTS_USING_VEX_TEST !== '1') {
		await tabPools.disposeAsync();
	}
});

it('profiles an operation and releases the sampler after an error', async () => {
	const page = await tabPools.newPage();
	try {
		const tab = new PlaywrightTab(page);
		expect(
			await rejection(
				tab.profile(async () => {
					throw new Error('failed mount');
				}),
			),
		).toContain('failed mount');
		const measured = await tab.profile(() => page.evaluate(() => 42));
		expect(measured.result).toBe(42);
		expect(measured.ms).toBeGreaterThanOrEqual(0);
		expect(measured.profile.nodes.length).toBeGreaterThan(0);
	} finally {
		await page.close();
	}
});

it.each([
	{ width: 64, height: 150022, middle: 75020, end: 150000 },
	{ width: 932, height: 19480, middle: 9740, end: 19450 },
])(
	'captures ink throughout a supported $width x $height SVG',
	async ({ width, height, middle, end }) => {
		const page = await tabPools.newPage({ viewport: { width, height: 200 } });
		try {
			await page.setContent(`<body style="margin:0;background:white"><svg id="score" width="${width}" height="${height}" style="display:block">
<rect x="10" y="10" width="20" height="20"/>
<rect x="10" y="${middle - 10}" width="20" height="20"/>
<rect x="10" y="${end - 10}" width="20" height="20"/>
</svg></body>`);
			const ink = InkMap.fromPng(
				await new PlaywrightTab(page).screenshot('#score'),
			);
			expect(ink.width).toBe(width);
			expect(ink.height).toBe(height);
			expect([
				ink.isInk(20, 20),
				ink.isInk(20, middle),
				ink.isInk(20, end),
			]).toEqual([true, true, true]);
			expect(page.viewportSize()).toEqual({ width, height: 200 });
		} finally {
			await page.close();
		}
	},
);

it.each([
	{ width: 932, height: 150022, scale: 1 },
	{ width: 4096, height: 4097, scale: 2 },
])(
	'rejects oversized captures before growing the viewport ($scale x)',
	async ({ width, height, scale }) => {
		const page = await tabPools.newPage({
			viewport: { width, height: 200 },
			deviceScaleFactor: scale,
		});
		try {
			await page.setContent(
				`<div id="score" style="width:${width}px;height:${height}px"></div>`,
			);
			expect(
				await rejection(new PlaywrightTab(page).screenshot('#score')),
			).toContain('Unsupported capture size:');
			expect(page.viewportSize()).toEqual({ width, height: 200 });
		} finally {
			await page.close();
		}
	},
);

it('bounds the expanded viewport even when the capture itself is narrow', async () => {
	const page = await tabPools.newPage({
		viewport: { width: 932, height: 200 },
	});
	try {
		await page.setContent(
			'<div id="score" style="width:32px;height:150022px"></div>',
		);
		expect(
			await rejection(new PlaywrightTab(page).screenshot('#score')),
		).toContain('expanded viewport exceeds');
		expect(page.viewportSize()).toEqual({ width: 932, height: 200 });
	} finally {
		await page.close();
	}
});

it('restores the viewport when the screenshot times out', async () => {
	const page = await tabPools.newPage({ viewport: { width: 64, height: 200 } });
	try {
		await page.setContent(`<style>
@keyframes move { from { transform:translateX(0) } to { transform:translateX(30px) } }
#score { width:20px; height:1000px; animation:move 1s linear infinite alternate }
</style><div id="score"></div>`);
		page.setDefaultTimeout(500);
		expect(
			await rejection(new PlaywrightTab(page).screenshot('#score')),
		).toContain('Timeout');
		expect(page.viewportSize()).toEqual({ width: 64, height: 200 });
	} finally {
		await page.close();
	}
});

it('marks the tab dead when the Chromium renderer crashes and disposes cleanly', async () => {
	const page = await tabPools.newPage();
	const tab = new PlaywrightTab(page);
	expect(tab.alive).toBe(true);

	const session = await page.context().newCDPSession(page);
	const crashed = new Promise<void>((resolve) =>
		page.once('crash', () => resolve()),
	);
	void session.send('Page.crash').catch(() => {});
	await crashed;

	expect(tab.alive).toBe(false);
	expect(await rejection(tab.call('missing'))).toContain('Target crashed');
	await tab.disposeAsync();
});
