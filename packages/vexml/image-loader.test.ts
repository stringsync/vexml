import { describe, expect, it } from 'bun:test';
import { MArchive } from '@stringsync/mdom';
import { Duration } from 'core/time';
import { FakeTimer } from 'core/time/testing';
import {
	type DecodableImage,
	DefaultImageLoader,
} from './default-image-loader';
import { LoadedImages } from './loaded-images';
import { NoopImageLoader } from './noop-image-loader';

describe('NoopImageLoader', () => {
	it('returns empty loaded images and nulls for snapshot URIs', async () => {
		const loader = new NoopImageLoader();
		const loaded = await loader.load(
			[{ source: 'data:image/png;base64,AAAA', type: 'image/png' }],
			null,
		);
		expect(loaded).toBe(LoadedImages.EMPTY);
		expect(
			await loader.loadDataUris([
				'data:image/png;base64,AAAA',
				'data:image/gif;base64,BBBB',
			]),
		).toEqual([null, null]);
	});
});

describe('DefaultImageLoader', () => {
	it('loads data: URIs, exposes dimensions and reverse dataUri lookup, and deduplicates', async () => {
		const { createImage, created } = fakeImageFactory(() => ({
			width: 64,
			height: 32,
			outcome: 'load',
		}));
		const loader = new DefaultImageLoader({ createImage });
		const uri = 'data:image/png;base64,AAAA';

		const loaded = await loader.load(
			[
				{ source: uri, type: 'image/png' },
				{ source: `  ${uri}  `, type: 'image/png' },
			],
			null,
		);

		expect(created).toHaveLength(1);
		expect(loaded.size).toBe(1);
		const entry = loaded.get(uri);
		expect(entry).not.toBeNull();
		expect(entry?.width).toBe(64);
		expect(entry?.height).toBe(32);
		expect(entry?.dataUri).toBe(uri);
		expect(entry ? loaded.dataUriOf(entry.image) : null).toBe(uri);
	});

	it('resolves relative paths from an .mxl archive with MIME inference and type fallback', async () => {
		const { createImage, created } = fakeImageFactory(() => ({
			width: 24,
			height: 24,
			outcome: 'load',
		}));
		const archive = new MArchive(
			[
				['images/logo.png', new Uint8Array([1, 2, 3])],
				['images/raw.bin', new Uint8Array([4, 5, 6])],
			],
			'scores/part.musicxml',
		);
		const loader = new DefaultImageLoader({ createImage });

		const loaded = await loader.load(
			[
				{ source: '../images/logo.png', type: null },
				{ source: '../images/raw.bin', type: 'image/webp' },
				{ source: '../images/missing.png', type: 'image/png' },
			],
			archive,
		);

		expect(created).toHaveLength(2);
		expect(loaded.get('../images/logo.png')?.dataUri).toBe(
			`data:image/png;base64,${btoa('\x01\x02\x03')}`,
		);
		expect(loaded.get('../images/raw.bin')?.dataUri).toBe(
			`data:image/webp;base64,${btoa('\x04\x05\x06')}`,
		);
		expect(loaded.get('../images/missing.png')).toBeNull();
	});

	it('skips remote http(s) and protocol-relative URLs without fetching', async () => {
		const { createImage, created } = fakeImageFactory();
		const loader = new DefaultImageLoader({ createImage });

		const loaded = await loader.load(
			[
				{ source: 'https://example.com/a.png', type: 'image/png' },
				{ source: 'http://example.com/b.png', type: 'image/png' },
				{ source: '//cdn.example.com/c.png', type: 'image/png' },
				{ source: 'ftp://example.com/d.png', type: 'image/png' },
			],
			null,
		);

		expect(created).toHaveLength(0);
		expect(loaded.size).toBe(0);
	});

	it('skips images that error or decode with zero dimensions', async () => {
		const { createImage } = fakeImageFactory((src) =>
			src.includes('bad')
				? { outcome: 'error' }
				: { width: 0, height: 0, outcome: 'load' },
		);
		const loader = new DefaultImageLoader({ createImage });

		const loaded = await loader.load(
			[
				{ source: 'data:image/png;base64,bad', type: 'image/png' },
				{ source: 'data:image/png;base64,empty', type: 'image/png' },
			],
			null,
		);

		expect(loaded.size).toBe(0);
	});

	it('skips images that time out without blocking the rest of the render', async () => {
		const timer = new FakeTimer();
		const { createImage } = fakeImageFactory((src) =>
			src.includes('slow')
				? { outcome: 'hang' }
				: { width: 16, height: 16, outcome: 'load' },
		);
		const loader = new DefaultImageLoader({
			createImage,
			timer,
			timeout: Duration.ms(500),
		});

		const pending = loader.load(
			[
				{ source: 'data:image/png;base64,fast', type: 'image/png' },
				{ source: 'data:image/png;base64,slow', type: 'image/png' },
			],
			null,
		);
		await Promise.resolve();
		timer.fireTimeouts();
		const loaded = await pending;

		expect(loaded.size).toBe(1);
		expect(loaded.get('data:image/png;base64,fast')?.width).toBe(16);
		expect(loaded.get('data:image/png;base64,slow')).toBeNull();
	});

	it('decodes embedded snapshot data: URIs in order and skips non-data or failed URIs', async () => {
		const { createImage } = fakeImageFactory((src) =>
			src.endsWith(',good')
				? { width: 20, height: 10, outcome: 'load' }
				: { outcome: 'error' },
		);
		const loader = new DefaultImageLoader({ createImage });

		const decoded = await loader.loadDataUris([
			'data:image/png;base64,good',
			'https://example.com/nope.png',
			'data:image/png;base64,bad',
		]);

		expect(decoded[0]).not.toBeNull();
		expect(decoded[1]).toBeNull();
		expect(decoded[2]).toBeNull();
	});
});

type FakeImageBehavior = {
	width?: number;
	height?: number;
	outcome?: 'load' | 'error' | 'hang';
};

function fakeImageFactory(
	behaviorFor: (src: string) => FakeImageBehavior = () => ({
		width: 40,
		height: 20,
		outcome: 'load',
	}),
) {
	const created: Array<{ src: string }> = [];
	const createImage = (): DecodableImage => {
		let currentSrc = '';
		let width = 0;
		let height = 0;
		const listeners: Record<'load' | 'error', Set<() => void>> = {
			load: new Set(),
			error: new Set(),
		};
		const img: DecodableImage = {
			get src() {
				return currentSrc;
			},
			set src(value: string) {
				currentSrc = value;
				created.push({ src: value });
				const behavior = behaviorFor(value);
				width = behavior.width ?? 40;
				height = behavior.height ?? 20;
				const outcome = behavior.outcome ?? 'load';
				if (outcome === 'hang') {
					return;
				}
				queueMicrotask(() => {
					for (const fn of [...listeners[outcome]]) {
						fn();
					}
				});
			},
			get naturalWidth() {
				return width;
			},
			get naturalHeight() {
				return height;
			},
			addEventListener(type, listener) {
				listeners[type].add(listener);
			},
			removeEventListener(type, listener) {
				listeners[type].delete(listener);
			},
		};
		return img;
	};
	return { createImage, created };
}
