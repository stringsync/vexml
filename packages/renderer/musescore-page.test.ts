import { describe, expect, it } from 'bun:test';
import { InkMap } from '../vex/ink-map';
import { bundle } from './bundle';
import type { InkMask } from './ink-mask';
import type { MeasureBox } from './musescore-renderer';
import { tabPools } from './tab-pools';

describe('MuseScore SVG capture', () => {
	it.each([
		{ x: -40, y: -50, viewBox: '0 0 100 100' },
		{ x: -12, y: -12, viewBox: '0 0 100 100' },
		{ x: 120, y: 130, viewBox: '0 0 100 100' },
		{ x: 40, y: 50, viewBox: '20 30 100 100' },
	])('keeps ink and boxes aligned at $x, $y', async ({ x, y, viewBox }) => {
		const pool = tabPools.pool('musescore-capture-test', {
			html: '<body style="margin:0;background:white"><div id="screenshot" style="display:inline-block;overflow:hidden;vertical-align:top"></div></body>',
			scripts: async () => [
				await bundle(`${import.meta.dir}/musescore-page.ts`),
			],
			width: 400,
			height: 400,
		});
		await pool.withTab(async (tab) => {
			await tab.call('mount', {
				svg: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="${viewBox}"><g transform="translate(${x} ${y})"><rect class="Clef" width="24" height="24"/></g></svg>`,
				boxes: [{ x, y, w: 24, h: 24 }],
			});
			const { masks, measures } = await tab.call<{
				masks: InkMask[];
				measures: MeasureBox[];
			}>('evaluate', { fnSrc: 'ctx => ctx' });
			const ink = InkMap.fromPng(await tab.screenshot('#screenshot'));
			const box = measures[0] ?? { x: NaN, y: NaN, w: NaN, h: NaN };
			expect(masks).toHaveLength(1);
			expect(
				masks[0]?.runs.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0),
			).toBeGreaterThan(950);
			expect(
				ink.rowInk(Math.floor(box.y + box.h / 2))?.count,
			).toBeGreaterThanOrEqual(32);
			expect(
				ink.isInk(Math.floor(box.x + box.w / 2), Math.floor(box.y + box.h / 2)),
			).toBe(true);
			expect(box.w).toBeCloseTo(32.5);
			expect(box.h).toBeCloseTo(32.5);
			expect(box.x).toBeGreaterThanOrEqual(10);
			expect(box.y).toBeGreaterThanOrEqual(10);
			expect(box.x + box.w).toBeLessThanOrEqual(ink.width - 10);
			expect(box.y + box.h).toBeLessThanOrEqual(ink.height - 10);
		});
	});

	it('strips scripts, foreignObject, event handlers, and external hrefs when mounting SVG', async () => {
		const pool = tabPools.pool('musescore-sanitize-test', {
			html: '<body style="margin:0;background:white"><div id="screenshot" style="display:inline-block;overflow:hidden;vertical-align:top"></div></body>',
			scripts: async () => [
				await bundle(`${import.meta.dir}/musescore-page.ts`),
			],
			width: 400,
			height: 400,
		});
		await pool.withTab(async (tab) => {
			await tab.call('mount', {
				svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="100" viewBox="0 0 100 100" onload="window.__xss='svg'">
					<defs><rect id="glyph" width="10" height="10"/></defs>
					<script>window.__xss = 'script';</script>
					<foreignObject width="20" height="20"><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="window.__xss='fo'"/></body></foreignObject>
					<rect class="Clef" width="24" height="24" onclick="window.__xss='click'"/>
					<use id="internal" href="#glyph"/>
					<use id="external" href="https://evil.example/a.svg#x" xlink:href="javascript:alert(1)"/>
				</svg>`,
				boxes: [{ x: 0, y: 0, w: 24, h: 24 }],
			});
			const check = await tab.call<{
				xss: unknown;
				scripts: number;
				foreignObjects: number;
				svgOnload: string | null;
				rectOnclick: string | null;
				internalHref: string | null;
				externalHref: string | null;
				externalXlinkHref: string | null;
			}>('evaluate', {
				fnSrc: `() => {
					const svg = document.querySelector('#screenshot svg');
					const rect = svg?.querySelector('rect.Clef');
					const internal = svg?.querySelector('#internal');
					const external = svg?.querySelector('#external');
					return {
						xss: window.__xss ?? null,
						scripts: svg?.querySelectorAll('script').length ?? -1,
						foreignObjects: svg?.querySelectorAll('foreignObject').length ?? -1,
						svgOnload: svg?.getAttribute('onload') ?? null,
						rectOnclick: rect?.getAttribute('onclick') ?? null,
						internalHref: internal?.getAttribute('href') ?? null,
						externalHref: external?.getAttribute('href') ?? null,
						externalXlinkHref: external?.getAttribute('xlink:href') ?? null,
					};
				}`,
			});
			expect(check).toEqual({
				xss: null,
				scripts: 0,
				foreignObjects: 0,
				svgOnload: null,
				rectOnclick: null,
				internalHref: '#glyph',
				externalHref: null,
				externalXlinkHref: null,
			});
		});
	});
});
