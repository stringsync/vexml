import { describe, expect, it } from 'bun:test';
import { FakeFs } from 'core/system/testing';
import { readServedFile } from './bundle';

describe('readServedFile', () => {
	it('serves allowlisted font extensions inside an allowlisted root', async () => {
		const fs = new FakeFs();
		const root = '/allowed/fonts';
		const fontPath = `${root}/Bravura.woff2`;
		await fs.writeBytes(fontPath, new Uint8Array([1, 2, 3, 4]));

		const res = await readServedFile(fs, fontPath, [root]);
		expect(res.status).toBe(200);
		expect(res.contentType).toBe('font/woff2');
		expect(res.body).toEqual(Buffer.from([1, 2, 3, 4]));
	});

	it('rejects paths outside allowlisted roots and traversal attempts', async () => {
		const fs = new FakeFs();
		const root = '/allowed/fonts';
		await fs.writeBytes('/secret/font.woff2', new Uint8Array([9]));

		expect(
			(await readServedFile(fs, '/secret/font.woff2', [root])).status,
		).toBe(403);
		expect(
			(await readServedFile(fs, `${root}/../../secret/font.woff2`, [root]))
				.status,
		).toBe(403);
		expect(
			(await readServedFile(fs, `${root}/Bravura.woff2\0.txt`, [root])).status,
		).toBe(403);
	});

	it('rejects non-font extensions even inside an allowlisted root', async () => {
		const fs = new FakeFs();
		const root = '/allowed/fonts';
		await fs.writeBytes(`${root}/secret.json`, new Uint8Array([1]));

		expect(
			(await readServedFile(fs, `${root}/secret.json`, [root])).status,
		).toBe(403);
	});

	it('returns 404 for a missing font inside an allowlisted root', async () => {
		const fs = new FakeFs();
		const root = '/allowed/fonts';

		expect(
			(await readServedFile(fs, `${root}/missing.woff2`, [root])).status,
		).toBe(404);
	});
});
