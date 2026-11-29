import { describe, expect, it } from 'bun:test';
import { testing } from './setup';
import { layoutOf } from './testing';

// Smoke test for the browser/integration .mxl path (archive inflation, base64 transport, and
// rendering via testing.render). Detailed archive and timewise edge cases live in fast host
// unit tests in packages/vexml/default-score-parser.test.ts.
describe('mxl', () => {
	it.concurrent('renders a compressed .mxl archive end to end', async () => {
		const image = await testing.render('mxl_smoke.mxl');
		expect(image.length).toBeGreaterThan(0);
		expect(image.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

		const layout = layoutOf(image);
		expect(layout?.systems).toHaveLength(1);
		expect(layout?.measures).toHaveLength(1);
		expect(layout?.notes.map((n) => n.pitch)).toEqual([
			'C/4',
			'E/4',
			'G/4',
			'C/5',
		]);
	});
});
