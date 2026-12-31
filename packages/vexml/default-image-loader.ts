import type { MArchive } from '@stringsync/mdom';
import { Duration, SystemTimer, type Timer } from 'core/time';
import {
	type ImageLoader,
	type ImageSourceRef,
	type LoadedImage,
	LoadedImages,
} from './loaded-images';

const DATA_URI_SCHEME = /^data:/i;
const DATA_URI_MIME =
	/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[a-z0-9.+-]+=[a-z0-9.+-]+)*(?:;base64)?,/i;
const SAFE_IMAGE_MIMES = new Set([
	'image/png',
	'image/jpeg',
	'image/jpg',
	'image/gif',
	'image/webp',
	'image/bmp',
	'image/avif',
	'image/x-icon',
	'image/vnd.microsoft.icon',
]);
const URI_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const DEFAULT_IMAGE_TIMEOUT = Duration.ms(5000);
const BASE64_CHUNK_SIZE = 0x8000;

/** The minimal subset of HTMLImageElement DefaultImageLoader drives. */
export interface DecodableImage {
	src: string;
	readonly naturalWidth: number;
	readonly naturalHeight: number;
	addEventListener(type: 'load' | 'error', listener: () => void): void;
	removeEventListener(type: 'load' | 'error', listener: () => void): void;
}

export interface DefaultImageLoaderOptions {
	/** Timer for per-image decode timeouts; defaults to SystemTimer. */
	timer?: Timer;
	/** Max time to wait for one image to decode before skipping it; defaults to 5s. */
	timeout?: Duration;
	/** Image element factory; defaults to `() => new Image()` when available in the host. */
	createImage?: () => DecodableImage;
}

/**
 * Browser image loader: resolves inline `data:` URIs and relative paths bundled in an `.mxl`
 * archive, decoding each into an HTMLImageElement before layout and engraving.
 *
 * ponytail: remote http(s) and other external-scheme image URLs are treated as unavailable
 * without fetching: a cross-origin image without CORS taints the canvas and breaks export
 * (`toBlob`/`toCanvas`). An image that fails to decode or times out is skipped so the score
 * still renders.
 */
export class DefaultImageLoader implements ImageLoader {
	private readonly timer: Timer;
	private readonly timeout: Duration;
	private readonly createImage: (() => DecodableImage) | null;

	constructor(opts: DefaultImageLoaderOptions = {}) {
		this.timer = opts.timer ?? new SystemTimer();
		this.timeout = opts.timeout ?? DEFAULT_IMAGE_TIMEOUT;
		this.createImage =
			opts.createImage ??
			(typeof Image !== 'undefined' ? () => new Image() : null);
	}

	async load(
		sources: readonly ImageSourceRef[],
		archive: MArchive | null,
	): Promise<LoadedImages> {
		if (sources.length === 0 || !this.createImage) {
			return LoadedImages.EMPTY;
		}
		// Deduplicate by trimmed source so repeated icons decode once.
		const unique = new Map<string, string | null>();
		for (const ref of sources) {
			const key = ref.source.trim();
			if (!key) {
				continue;
			}
			const existing = unique.get(key);
			if (existing === undefined || (existing === null && ref.type !== null)) {
				unique.set(key, ref.type);
			}
		}
		const entries = new Map<string, LoadedImage>();
		await Promise.all(
			Array.from(unique.entries(), async ([source, fallbackType]) => {
				const dataUri = this.resolveDataUri(source, fallbackType, archive);
				if (!dataUri) {
					return;
				}
				const loaded = await this.decode(dataUri);
				if (loaded) {
					entries.set(source, loaded);
				}
			}),
		);
		return entries.size > 0 ? new LoadedImages(entries) : LoadedImages.EMPTY;
	}

	async loadDataUris(
		uris: readonly string[],
	): Promise<Array<CanvasImageSource | null>> {
		if (uris.length === 0 || !this.createImage) {
			return uris.map(() => null);
		}
		return Promise.all(
			uris.map(async (uri) => {
				const trimmed = uri.trim();
				if (!isSafeImageDataUri(trimmed)) {
					return null;
				}
				const loaded = await this.decode(trimmed);
				return loaded ? loaded.image : null;
			}),
		);
	}

	private resolveDataUri(
		source: string,
		fallbackType: string | null,
		archive: MArchive | null,
	): string | null {
		if (DATA_URI_SCHEME.test(source)) {
			return isSafeImageDataUri(source) ? source : null;
		}
		// ponytail: external URLs (http/https/protocol-relative/other schemes) are skipped rather
		// than fetched because a cross-origin image without CORS taints the canvas.
		if (URI_SCHEME.test(source) || source.startsWith('//')) {
			return null;
		}
		const entry = archive?.get(source);
		if (!entry) {
			return null;
		}
		const mime = safeImageMime(entry.mimeType) ?? safeImageMime(fallbackType);
		if (!mime) {
			return null;
		}
		return `data:${mime};base64,${encodeBase64(entry.bytes)}`;
	}

	private decode(dataUri: string): Promise<LoadedImage | null> {
		const factory = this.createImage;
		if (!factory) {
			return Promise.resolve(null);
		}
		return new Promise((resolve) => {
			const img = factory();
			let settled = false;
			const onLoad = () => {
				if (img.naturalWidth > 0 && img.naturalHeight > 0) {
					finish({
						image: img as unknown as CanvasImageSource,
						width: img.naturalWidth,
						height: img.naturalHeight,
						dataUri,
					});
				} else {
					finish(null);
				}
			};
			const onError = () => {
				finish(null);
			};
			const finish = (result: LoadedImage | null) => {
				if (settled) {
					return;
				}
				settled = true;
				timeoutHandle.dispose();
				img.removeEventListener('load', onLoad);
				img.removeEventListener('error', onError);
				resolve(result);
			};
			const timeoutHandle = this.timer.setTimeout(() => {
				finish(null);
			}, this.timeout);
			img.addEventListener('load', onLoad);
			img.addEventListener('error', onError);
			try {
				img.src = dataUri;
			} catch {
				finish(null);
			}
		});
	}
}

function safeImageMime(raw: string | null | undefined): string | null {
	const mime = raw?.trim().toLowerCase() ?? '';
	return SAFE_IMAGE_MIMES.has(mime) ? mime : null;
}

function isSafeImageDataUri(uri: string): boolean {
	const match = DATA_URI_MIME.exec(uri);
	const mime = match?.[1]?.toLowerCase();
	return mime !== undefined && SAFE_IMAGE_MIMES.has(mime);
}

function encodeBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
		const slice = bytes.subarray(i, i + BASE64_CHUNK_SIZE);
		binary += String.fromCharCode(...slice);
	}
	return btoa(binary);
}
