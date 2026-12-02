import type { MArchive } from '@stringsync/mdom';
import {
	type ImageLoader,
	type ImageSourceRef,
	LoadedImages,
} from './loaded-images';

/** Headless / DOM-less image loader that resolves no images, letting engraving and tests skip
 * `<image>` elements without touching browser globals. */
export class NoopImageLoader implements ImageLoader {
	async load(
		_sources: readonly ImageSourceRef[],
		_archive: MArchive | null,
	): Promise<LoadedImages> {
		return LoadedImages.EMPTY;
	}

	async loadDataUris(
		uris: readonly string[],
	): Promise<Array<CanvasImageSource | null>> {
		return uris.map(() => null);
	}
}
