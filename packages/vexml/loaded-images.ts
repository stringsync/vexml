import type { MArchive } from '@stringsync/mdom';

/** Loads the images a MusicXML document or snapshot names before engraving or replay.
 * Use DefaultImageLoader in the browser, or NoopImageLoader in headless/DOM-less paths. */
export interface ImageLoader {
	/** Decode every supported image named in `sources` (`data:` URIs and relative paths resolved
	 * against `archive`). Failed, timed-out, or remote sources are skipped. */
	load(
		sources: readonly ImageSourceRef[],
		archive: MArchive | null,
	): Promise<LoadedImages>;

	/** Decode a snapshot's embedded `data:` URIs, in index order. Entries that fail or time out
	 * resolve to null so the rest of the snapshot still renders. */
	loadDataUris(
		uris: readonly string[],
	): Promise<Array<CanvasImageSource | null>>;
}

/** One image referenced by a MusicXML `<image>` element. */
export interface ImageSourceRef {
	/** The raw `source` attribute (data URI or archive-relative path). */
	readonly source: string;
	/** The optional MusicXML `type` attribute (MIME type), used when an archive entry has none. */
	readonly type: string | null;
}

/** One decoded image ready for canvas `drawImage`, together with its natural pixel size and a
 * self-contained `data:` URI for snapshot serialization. */
export interface LoadedImage {
	readonly image: CanvasImageSource;
	readonly width: number;
	readonly height: number;
	/** Self-contained `data:` URI representing this image's bytes. */
	readonly dataUri: string;
}

/**
 * Decoded images prepared for one engraving pass, indexed by trimmed MusicXML `source` and
 * reversely indexed by `CanvasImageSource` so snapshot encoding recovers each image's data URI
 * without mutating the image object.
 */
export class LoadedImages {
	static readonly EMPTY = new LoadedImages(new Map());

	private readonly bySource: ReadonlyMap<string, LoadedImage>;
	private readonly dataUriByImage: ReadonlyMap<CanvasImageSource, string>;

	constructor(entries: ReadonlyMap<string, LoadedImage>) {
		this.bySource = entries;
		const byImage = new Map<CanvasImageSource, string>();
		for (const entry of entries.values()) {
			byImage.set(entry.image, entry.dataUri);
		}
		this.dataUriByImage = byImage;
	}

	get size(): number {
		return this.bySource.size;
	}

	get(source: string): LoadedImage | null {
		return this.bySource.get(source.trim()) ?? null;
	}

	dataUriOf(image: CanvasImageSource): string | null {
		return this.dataUriByImage.get(image) ?? null;
	}
}
